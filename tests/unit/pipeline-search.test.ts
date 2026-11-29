import { expect, test } from "vitest"
import { loadConfig } from "../../scripts/pipeline/config"
import { parseKeyPool } from "../../scripts/pipeline/key-pool"
import { createSearchClient } from "../../scripts/pipeline/search/client"
import { braveSearch, exaSearch, tavilySearch } from "../../scripts/pipeline/search/providers"
import { createMemoryStore, emptyState, searchCallsThisMonth, searchMonth } from "../../scripts/pipeline/state"
import type { FetchLike } from "../../scripts/pipeline/http"

const NOW = new Date("2026-11-29T08:00:00.000Z")

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  })
}

test('numbered keys keep their index and the list fills the gaps', () => {
  const keys = parseKeyPool(
    {
      EXA_API_KEY_1: "one",
      EXA_API_KEY_5: "five",
      EXA_API_KEYS: "two;three\nfour",
    },
    {
      listVar: "EXA_API_KEYS",
      numberedPrefix: "EXA_API_KEY_",
      singleVar: "EXA_API_KEY",
      labelPrefix: "exa",
    },
  )

  expect(keys).toEqual([
    { label: "exa:1", apiKey: "one" },
    { label: "exa:5", apiKey: "five" },
    { label: "exa:2", apiKey: "two" },
    { label: "exa:3", apiKey: "three" },
    { label: "exa:4", apiKey: "four" },
  ])
})

test("a legacy single key is labelled default when a pool exists", () => {
  const keys = parseKeyPool(
    { EXA_API_KEY: "legacy", EXA_API_KEY_1: "one" },
    {
      listVar: "EXA_API_KEYS",
      numberedPrefix: "EXA_API_KEY_",
      singleVar: "EXA_API_KEY",
      labelPrefix: "exa",
    },
  )

  expect(keys).toEqual([
    { label: "exa:1", apiKey: "one" },
    { label: "exa:default", apiKey: "legacy" },
  ])
})

test("duplicate keys are dropped before labels are assigned", () => {
  const keys = parseKeyPool(
    { EXA_API_KEYS: "same,same", EXA_API_KEY: "same" },
    {
      listVar: "EXA_API_KEYS",
      numberedPrefix: "EXA_API_KEY_",
      singleVar: "EXA_API_KEY",
      labelPrefix: "exa",
    },
  )

  expect(keys).toEqual([{ label: "exa:1", apiKey: "same" }])
})

test("search providers are configured from the environment", () => {
  const config = loadConfig(
    {
      BRAVE_API_KEY: "brave-key",
      EXA_API_KEYS: "exa-a,exa-b",
      TAVILY_API_KEY: "tavily-key",
    },
    "/srv/app",
  )

  expect(config.search.providers.brave?.keys).toEqual([
    { label: "brave:1", apiKey: "brave-key" },
  ])
  expect(config.search.providers.exa?.keys).toEqual([
    { label: "exa:1", apiKey: "exa-a" },
    { label: "exa:2", apiKey: "exa-b" },
  ])
  expect(config.search.providers.tavily?.keys).toEqual([
    { label: "tavily:1", apiKey: "tavily-key" },
  ])
  expect(config.leadsDir).toBe("/srv/app/src/data/leads")
})

test("Brave results are normalized and non-http entries are dropped", async () => {
  const fetchImpl: FetchLike = async () =>
    jsonResponse({
      web: {
        results: [
          { title: "One", url: "https://example.org/one", description: "First" },
          { title: "Bad", url: "javascript:alert(1)" },
          { title: "One again", url: "https://example.org/one", description: "dupe" },
        ],
      },
    })

  const results = await braveSearch({
    query: "scholarship",
    limit: 10,
    apiKey: "key",
    signal: new AbortController().signal,
    fetchImpl,
  })

  expect(results).toEqual([
    { url: "https://example.org/one", title: "One", snippet: "First", provider: "brave" },
  ])
})

test("Exa and Tavily use their own result fields", async () => {
  const exa: FetchLike = async () =>
    jsonResponse({ results: [{ title: "Exa", url: "https://exa.example/one", text: "Exa text" }] })
  const tavily: FetchLike = async () =>
    jsonResponse({ results: [{ title: "Tavily", url: "https://tavily.example/one", content: "Tavily text" }] })

  const exaResults = await exaSearch({
    query: "q",
    limit: 5,
    apiKey: "k",
    signal: new AbortController().signal,
    fetchImpl: exa,
  })
  const tavilyResults = await tavilySearch({
    query: "q",
    limit: 5,
    apiKey: "k",
    signal: new AbortController().signal,
    fetchImpl: tavily,
  })

  expect(exaResults[0]).toEqual({
    url: "https://exa.example/one",
    title: "Exa",
    snippet: "Exa text",
    provider: "exa",
  })
  expect(tavilyResults[0]).toEqual({
    url: "https://tavily.example/one",
    title: "Tavily",
    snippet: "Tavily text",
    provider: "tavily",
  })
})

test("the client caches a query and does not spend a second call", async () => {
  let calls = 0
  const fetchImpl: FetchLike = async () => {
    calls += 1
    return jsonResponse({
      web: { results: [{ title: "One", url: "https://example.org/one", description: "x" }] },
    })
  }
  const config = loadConfig({ BRAVE_API_KEY: "key" }, "/srv/app")
  const store = createMemoryStore(emptyState())
  const client = createSearchClient({ config, store, now: NOW, fetchImpl, sleep: async () => {} })

  const first = await client.searchAll(["scholarship pakistan"])
  const second = await client.searchAll(["scholarship pakistan"])

  expect(first.hits).toHaveLength(1)
  expect(second.hits).toHaveLength(1)
  expect(calls).toBe(1)
  expect(searchCallsThisMonth(store.get(), "brave", searchMonth(NOW))).toBe(1)
})

test("a 429 cools the key and the next provider is tried", async () => {
  const fetchImpl: FetchLike = async (url) => {
    if (url.includes("brave")) {
      return jsonResponse({ message: "rate limited" }, 429, { "retry-after": "120" })
    }
    return jsonResponse({
      results: [{ title: "Exa", url: "https://exa.example/one", text: "x" }],
    })
  }
  const config = loadConfig(
    { BRAVE_API_KEY: "brave", EXA_API_KEY: "exa" },
    "/srv/app",
  )
  const store = createMemoryStore(emptyState())
  const client = createSearchClient({ config, store, now: NOW, fetchImpl, sleep: async () => {} })

  const run = await client.searchAll(["scholarship"])

  expect(run.errors[0]).toMatch(/brave: rate limited/)
  expect(run.hits[0]?.result.provider).toBe("exa")
  const cooldown = store.get().search?.usage.brave?.keys["brave:1"]?.cooldownUntil
  expect(cooldown).toBe(new Date(NOW.getTime() + 120_000).toISOString())
})

test("the monthly cap stops a provider before it spends another call", async () => {
  let calls = 0
  const fetchImpl: FetchLike = async () => {
    calls += 1
    return jsonResponse({ web: { results: [] } })
  }
  const config = loadConfig({ BRAVE_API_KEY: "key" }, "/srv/app")
  config.search.budgets.monthlyCalls.brave = 1
  const store = createMemoryStore(emptyState())
  const client = createSearchClient({ config, store, now: NOW, fetchImpl, sleep: async () => {} })

  await client.searchAll(["one"])
  const second = await client.searchAll(["two"])

  expect(calls).toBe(1)
  expect(second.skipped.join(" ")).toMatch(/monthly budget/)
})
