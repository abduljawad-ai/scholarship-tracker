import path from 'node:path'
import { expect, test } from 'vitest'
import { ConfigError, loadConfig } from '../../scripts/pipeline/config'

test('no keys means no providers', () => {
  const config = loadConfig({}, '/srv/app')
  expect(config.providers).toEqual({})
})

test('GEMINI_API_KEY configures only Gemini with the default model', () => {
  const config = loadConfig({ GEMINI_API_KEY: 'test-key' }, '/srv/app')
  expect(Object.keys(config.providers)).toEqual(['gemini'])
  expect(config.providers.gemini).toEqual({
    apiKey: 'test-key',
    model: 'gemini-3.8-flash',
    keys: [{ label: 'gemini:1', apiKey: 'test-key' }],
  })
})

test('GEMINI_MODEL overrides the default model', () => {
  const config = loadConfig(
    { GEMINI_API_KEY: 'test-key', GEMINI_MODEL: 'gemini-3-pro' },
    '/srv/app',
  )
  expect(config.providers.gemini!.model).toBe('gemini-3-pro')
})

test('GROQ_API_KEY configures Groq with a default single key', () => {
  const config = loadConfig({ GROQ_API_KEY: 'g-default' }, '/srv/app')
  expect(config.providers.groq).toEqual({
    apiKey: 'g-default',
    model: 'openai/gpt-oss-120b',
    keys: [{ label: 'groq:1', apiKey: 'g-default' }],
  })
})

test('GROQ_API_KEY_1 through 8 configures a key pool', () => {
  const env: Record<string, string> = {}
  for (let i = 1; i <= 8; i++) {
    env[`GROQ_API_KEY_${i}`] = `groq-key-${i}`
  }
  const config = loadConfig(env, '/srv/app')
  expect(config.providers.groq?.keys).toHaveLength(8)
  expect(config.providers.groq?.keys?.[0]).toEqual({ label: 'groq:1', apiKey: 'groq-key-1' })
  expect(config.providers.groq?.keys?.[7]).toEqual({ label: 'groq:8', apiKey: 'groq-key-8' })
  expect(config.providers.groq?.apiKey).toBe('groq-key-1')
})

test('GROQ_API_KEY deduplicates against GROQ_API_KEY_1', () => {
  const config = loadConfig(
    { GROQ_API_KEY: 'same-key', GROQ_API_KEY_1: 'same-key', GROQ_API_KEY_2: 'key-2' },
    '/srv/app',
  )
  expect(config.providers.groq?.keys).toEqual([
    { label: 'groq:1', apiKey: 'same-key' },
    { label: 'groq:2', apiKey: 'key-2' },
  ])
})

test('GROQ_API_KEYS parses comma-separated keys and adapts to any count', () => {
  const keys = ['key-a', 'key-b', 'key-c', 'key-d', 'key-e', 'key-f', 'key-g', 'key-h', 'key-i', 'key-j']
  const config = loadConfig({ GROQ_API_KEYS: keys.join(',') }, '/srv/app')
  expect(config.providers.groq?.keys).toHaveLength(10)
  expect(config.providers.groq?.keys?.[0]).toEqual({ label: 'groq:1', apiKey: 'key-a' })
  expect(config.providers.groq?.keys?.[9]).toEqual({ label: 'groq:10', apiKey: 'key-j' })
})

test('GROQ_API_KEYS parses newline-separated keys with whitespace', () => {
  const input = `
    key-x
    key-y
    key-z
  `
  const config = loadConfig({ GROQ_API_KEYS: input }, '/srv/app')
  expect(config.providers.groq?.keys).toEqual([
    { label: 'groq:1', apiKey: 'key-x' },
    { label: 'groq:2', apiKey: 'key-y' },
    { label: 'groq:3', apiKey: 'key-z' },
  ])
})

test('GROQ_API_KEY_<number> handles arbitrary high numbers dynamically', () => {
  const config = loadConfig(
    {
      GROQ_API_KEY_100: 'key-100',
      GROQ_API_KEY_5: 'key-5',
      GROQ_API_KEY_25: 'key-25',
    },
    '/srv/app',
  )
  expect(config.providers.groq?.keys).toEqual([
    { label: 'groq:5', apiKey: 'key-5' },
    { label: 'groq:25', apiKey: 'key-25' },
    { label: 'groq:100', apiKey: 'key-100' },
  ])
})

test('Cloudflare needs both the token and the account id', () => {
  expect(
    loadConfig({ CLOUDFLARE_API_TOKEN: 'token' }, '/srv/app').providers.cloudflare,
  ).toBeUndefined()

  const config = loadConfig(
    {
      CLOUDFLARE_API_TOKEN: 'token',
      CLOUDFLARE_ACCOUNT_ID: 'account',
      CLOUDFLARE_MODEL: '@cf/meta/llama-3.1-8b-instruct',
    },
    '/srv/app',
  )
  expect(config.providers.cloudflare).toEqual({
    apiKey: 'token',
    model: '@cf/meta/llama-3.1-8b-instruct',
    accountId: 'account',
    keys: [{ label: 'cloudflare:1', apiKey: 'token' }],
  })
})

test('OpenRouter requires an explicit model', () => {
  expect(
    loadConfig({ OPENROUTER_API_KEY: 'key' }, '/srv/app').providers.openrouter,
  ).toBeUndefined()
})

test('paths resolve under the given root', () => {
  const config = loadConfig({}, '/srv/app')
  expect(config.dataDir).toBe(path.resolve('/srv/app/src/data/programs'))
  expect(config.statePath).toBe(path.resolve('/srv/app/pipeline/state.json'))
  expect(config.registryPath).toBe(path.resolve('/srv/app/pipeline/sources.json'))
  expect(config.candidatesPath).toBe(path.resolve('/srv/app/pipeline/candidates.json'))
  expect(config.runStatusPath).toBe(path.resolve('/srv/app/src/data/run-status.json'))
  expect(config.reportsDir).toBe(path.resolve('/srv/app/pipeline/runs'))
  expect(config.promptsDir).toBe(path.resolve('/srv/app/pipeline/prompts'))
})

test('defaults are stable', () => {
  const config = loadConfig({}, '/srv/app')
  expect(config.dailyCallLimit).toBe(180)
  expect(config.maxAttempts).toBe(3)
  expect(config.requestTimeoutMs).toBe(60_000)
})

test('routing prefers the free model order for each task', () => {
  const config = loadConfig({}, '/srv/app')
  expect(config.routing.extract).toEqual(['gemini', 'groq'])
  expect(config.routing['extract-long']).toEqual(['gemini', 'cloudflare'])
  expect(config.routing.verify).toEqual(['gemini', 'cloudflare'])
  expect(config.routing.discover).toEqual(['groq', 'gemini'])
})


test('the default profile is the lean steady profile', () => {
  const config = loadConfig({}, '/srv/app')
  expect(config.profile).toBe('steady')
  expect(config.dailyCallLimit).toBe(180)
  expect(config.discovery.maxRounds).toBe(3)
  expect(config.discovery.maxQueriesPerRun).toBe(18)
  expect(config.discovery.maxFetchesPerRun).toBe(40)
  expect(config.search.budgets.maxQueriesPerRun).toBe(12)
})

test('boost raises the local budgets without changing vendor quotas', () => {
  const config = loadConfig({ PIPELINE_PROFILE: 'boost' }, '/srv/app')
  expect(config.profile).toBe('boost')
  expect(config.dailyCallLimit).toBe(300)
  expect(config.discovery.maxRounds).toBe(5)
  expect(config.discovery.maxQueriesPerRun).toBe(30)
  expect(config.discovery.maxFetchesPerRun).toBe(60)
  expect(config.search.budgets.maxQueriesPerRun).toBe(20)
})

test('environment values override the profile', () => {
  const config = loadConfig(
    {
      PIPELINE_PROFILE: 'boost',
      PIPELINE_DAILY_CALL_LIMIT: '50',
      PIPELINE_DISCOVERY_ROUNDS: '1',
      PIPELINE_SEARCH_FETCHES: '5',
    },
    '/srv/app',
  )
  expect(config.dailyCallLimit).toBe(50)
  expect(config.discovery.maxRounds).toBe(1)
  expect(config.search.budgets.maxFetchesPerRun).toBe(5)
})

test('an empty profile from a scheduled workflow means steady', () => {
  expect(loadConfig({ PIPELINE_PROFILE: '' }, '/srv/app').profile).toBe('steady')
})

test('an unknown profile and a non-positive override fail fast', () => {
  expect(() => loadConfig({ PIPELINE_PROFILE: 'turbo' }, '/srv/app')).toThrow(ConfigError)
  expect(() => loadConfig({ PIPELINE_DAILY_CALL_LIMIT: '0' }, '/srv/app')).toThrow(ConfigError)
  expect(() => loadConfig({ PIPELINE_DISCOVERY_ROUNDS: 'many' }, '/srv/app')).toThrow(ConfigError)
})

test('the research engine defaults to single-pass and accepts the loop rollback', () => {
  expect(loadConfig({}, '/srv/app').engine).toBe('single-pass')
  expect(loadConfig({ PIPELINE_ENGINE: '' }, '/srv/app').engine).toBe('single-pass')
  expect(loadConfig({ PIPELINE_ENGINE: 'loop' }, '/srv/app').engine).toBe('loop')
  expect(loadConfig({ PIPELINE_ENGINE: 'single-pass' }, '/srv/app').engine).toBe('single-pass')
  expect(() => loadConfig({ PIPELINE_ENGINE: 'turbo' }, '/srv/app')).toThrow(ConfigError)
})

test('scrapers are on by default and PIPELINE_SCRAPERS=off disables them', () => {
  expect(loadConfig({}, '/srv/app').scrapers).toBe(true)
  expect(loadConfig({ PIPELINE_SCRAPERS: '' }, '/srv/app').scrapers).toBe(true)
  expect(loadConfig({ PIPELINE_SCRAPERS: 'on' }, '/srv/app').scrapers).toBe(true)
  expect(loadConfig({ PIPELINE_SCRAPERS: 'off' }, '/srv/app').scrapers).toBe(false)
  expect(loadConfig({ PIPELINE_SCRAPERS: 'false' }, '/srv/app').scrapers).toBe(false)
  expect(loadConfig({ PIPELINE_SCRAPERS: '0' }, '/srv/app').scrapers).toBe(false)
  expect(() => loadConfig({ PIPELINE_SCRAPERS: 'turbo' }, '/srv/app')).toThrow(ConfigError)
})

test('the single-pass limits keep the four-page, 8k pack defaults', () => {
  expect(loadConfig({}, '/srv/app').singlePass).toEqual({
    maxCandidates: 8,
    maxFetches: 4,
    packChars: 8000,
    pageChars: 2000,
  })
})
