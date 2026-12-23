// Pipeline configuration from the environment. Every path resolves against a
// root so tests and dry runs never touch the real repository.
import path from "node:path"
import { DEFAULT_DISCOVERY_BUDGETS } from "./discover"
import { parseKeyPool } from "./key-pool"
import { loadLimits } from "./limits"
import type {
  AiTask,
  DiscoveryBudgets,
  PipelineConfig,
  PipelineEngine,
  PipelineProfile,
  ProviderId,
  ProviderSettings,
  SearchBudgets,
  SearchProviderId,
  SearchProviderSettings,
} from "./types"

export type { PipelineProfile }

export class ConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ConfigError"
  }
}

export const USER_AGENT =
  "ScholarshipTrackerBot/1.0 (+https://github.com/abduljawad-ai/scholarship-tracker)"

const DEFAULT_GEMINI_MODEL = "gemini-3.8-flash"
const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b"

/**
 * Monthly caps keep the free search credits predictable even when the
 * workflow runs several segments in one day. Brave's $5 credit is about
 * 1,000 queries; Exa's $10 credit covers search plus page text; Tavily is a
 * fallback, not a second primary.
 */
export const DEFAULT_SEARCH_BUDGETS: SearchBudgets = {
  maxQueriesPerRun: 12,
  resultsPerQuery: 10,
  maxFetchesPerRun: 20,
  monthlyCalls: { brave: 900, exa: 300, tavily: 300 },
  minIntervalMs: 20 * 60 * 60_000,
  retryBackoffMs: 2 * 60 * 60_000,
}

function singleKey(apiKey: string, label: string) {
  return {
    apiKey,
    keys: [{ label, apiKey }],
  }
}

/**
 * Local safety caps, not vendor quotas. Boost raises how much a single manual
 * run may do; it never changes a provider's own rate limit and it never
 * extends the 45-minute workflow job.
 */
const PROFILE_OVERRIDES: Record<
  PipelineProfile,
  {
    dailyCallLimit: number
    leaseWaitMs: number
    discovery: Partial<DiscoveryBudgets>
    search: Partial<Pick<SearchBudgets, "maxQueriesPerRun" | "maxFetchesPerRun">>
  }
> = {
  steady: { dailyCallLimit: 180, leaseWaitMs: 15 * 60_000, discovery: {}, search: {} },
  boost: {
    dailyCallLimit: 300,
    leaseWaitMs: 5 * 60_000,
    discovery: {
      maxRounds: 5,
      maxQueriesPerRun: 30,
      maxFetchesPerRun: 60,
      maxCandidatesPerRun: 16,
      maxClassifyCalls: 40,
    },
    search: { maxQueriesPerRun: 20, maxFetchesPerRun: 30 },
  },
}

function readProfile(value: string | undefined): PipelineProfile {
  if (value === undefined || value === "") return "steady"
  if (value === "steady" || value === "boost") return value
  throw new ConfigError(`PIPELINE_PROFILE must be steady or boost, not "${value}"`)
}

function readEngine(value: string | undefined): PipelineEngine {
  // Single-pass is the default after the 2026-12-03 10-seed shadow: 10/10
  // published, 39 calls, zero sessions above four. Set PIPELINE_ENGINE=loop to
  // roll back without touching data.
  if (value === undefined || value === "") return "single-pass"
  if (value === "loop" || value === "single-pass") return value
  throw new ConfigError(`PIPELINE_ENGINE must be loop or single-pass, not "${value}"`)
}

function readScrapers(value: string | undefined): boolean {
  // Direct scrapers replace the extraction model for known official sites.
  // On by default; set PIPELINE_SCRAPERS=off to roll back to the model path.
  if (value === undefined || value.trim() === "") return true
  const normalized = value.trim().toLowerCase()
  if (["off", "false", "0", "no"].includes(normalized)) return false
  if (["on", "true", "1", "yes"].includes(normalized)) return true
  throw new ConfigError(`PIPELINE_SCRAPERS must be on or off, not "${value}"`)
}

function readPositiveInt(
  env: Record<string, string | undefined>,
  name: string,
  fallback: number,
): number {
  const raw = env[name]
  if (raw === undefined || raw.trim() === "") return fallback
  if (!/^\d+$/.test(raw.trim())) {
    throw new ConfigError(`${name} must be a whole number greater than zero, not "${raw}"`)
  }
  const value = Number(raw)
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new ConfigError(`${name} must be a whole number greater than zero, not "${raw}"`)
  }
  return value
}

export function loadConfig(
  env: Record<string, string | undefined>,
  root: string = process.cwd(),
): PipelineConfig {
  const providers: Partial<Record<ProviderId, ProviderSettings>> = {}

  const geminiKeys = parseKeyPool(env, {
    listVar: "GEMINI_API_KEYS",
    numberedPrefix: "GEMINI_API_KEY_",
    singleVar: "GEMINI_API_KEY",
    labelPrefix: "gemini",
  })
  if (geminiKeys.length > 0) {
    providers.gemini = {
      apiKey: geminiKeys[0]!.apiKey,
      model: env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
      keys: geminiKeys,
    }
  }

  const groqKeys = parseKeyPool(env, {
    listVar: "GROQ_API_KEYS",
    numberedPrefix: "GROQ_API_KEY_",
    singleVar: "GROQ_API_KEY",
    labelPrefix: "groq",
  })
  if (groqKeys.length > 0) {
    providers.groq = {
      apiKey: groqKeys[0]!.apiKey,
      model: env.GROQ_MODEL || DEFAULT_GROQ_MODEL,
      keys: groqKeys,
    }
  }

  // Cloudflare and OpenRouter have no safe default model: an id that does not
  // exist fails every call, so both are configured only when named explicitly.
  if (env.CLOUDFLARE_API_TOKEN && env.CLOUDFLARE_ACCOUNT_ID && env.CLOUDFLARE_MODEL) {
    providers.cloudflare = {
      apiKey: env.CLOUDFLARE_API_TOKEN,
      model: env.CLOUDFLARE_MODEL,
      accountId: env.CLOUDFLARE_ACCOUNT_ID,
      keys: [{ label: "cloudflare:1", apiKey: env.CLOUDFLARE_API_TOKEN }],
    }
  }

  if (env.OPENROUTER_API_KEY && env.OPENROUTER_MODEL) {
    providers.openrouter = {
      apiKey: env.OPENROUTER_API_KEY,
      model: env.OPENROUTER_MODEL,
      keys: [{ label: "openrouter:1", apiKey: env.OPENROUTER_API_KEY }],
    }
  }

  const searchProviders: Partial<Record<SearchProviderId, SearchProviderSettings>> = {}

  // Brave and Tavily are deliberately single-account. Exa accepts the same
  // pool forms as the AI providers because the operator supplies one key per
  // consenting account, each used within its own limit.
  if (env.BRAVE_API_KEY) {
    searchProviders.brave = singleKey(env.BRAVE_API_KEY, "brave:1")
  }

  const exaKeys = parseKeyPool(env, {
    listVar: "EXA_API_KEYS",
    numberedPrefix: "EXA_API_KEY_",
    singleVar: "EXA_API_KEY",
    labelPrefix: "exa",
  })
  if (exaKeys.length > 0) {
    searchProviders.exa = {
      apiKey: exaKeys[0]!.apiKey,
      keys: exaKeys,
    }
  }

  if (env.TAVILY_API_KEY) {
    searchProviders.tavily = singleKey(env.TAVILY_API_KEY, "tavily:1")
  }

  const resolve = (relative: string): string => path.resolve(root, relative)
  const profile = readProfile(env.PIPELINE_PROFILE)
  const overrides = PROFILE_OVERRIDES[profile]

  const discovery: DiscoveryBudgets = {
    ...DEFAULT_DISCOVERY_BUDGETS,
    ...overrides.discovery,
  }
  discovery.maxRounds = readPositiveInt(
    env,
    "PIPELINE_DISCOVERY_ROUNDS",
    discovery.maxRounds,
  )
  discovery.maxQueriesPerRun = readPositiveInt(
    env,
    "PIPELINE_DISCOVERY_QUERIES",
    discovery.maxQueriesPerRun,
  )
  discovery.maxFetchesPerRun = readPositiveInt(
    env,
    "PIPELINE_DISCOVERY_FETCHES",
    discovery.maxFetchesPerRun,
  )
  discovery.maxCandidatesPerRun = readPositiveInt(
    env,
    "PIPELINE_DISCOVERY_CANDIDATES",
    discovery.maxCandidatesPerRun,
  )

  const searchBudgets: SearchBudgets = {
    ...DEFAULT_SEARCH_BUDGETS,
    ...overrides.search,
  }
  searchBudgets.maxQueriesPerRun = readPositiveInt(
    env,
    "PIPELINE_SEARCH_QUERIES",
    searchBudgets.maxQueriesPerRun,
  )
  searchBudgets.maxFetchesPerRun = readPositiveInt(
    env,
    "PIPELINE_SEARCH_FETCHES",
    searchBudgets.maxFetchesPerRun,
  )

  const routing: Record<AiTask, ProviderId[]> = {
    // Gemini-first: it is the more reliable reasoning model and has a far
    // larger free TPM/TPD per key than Groq's shared-org cap. Groq is the
    // overflow research lane. Verification never includes Groq (it must not
    // check its own work).
    extract: ["gemini", "groq"],
    // Cloudflare is an independent vendor and a safer long-page fallback.
    // Verification never includes Groq: it is the primary extractor and must
    // not check its own work. The scheduler enforces each provider's limits.
    "extract-long": ["gemini", "cloudflare"],
    // Vision tasks need a model that accepts images. Gemini is the only
    // configured provider with a free vision tier; Cloudflare is a fallback
    // when an explicit vision model is set.
    "extract-image": ["gemini", "cloudflare"],
    verify: ["gemini", "cloudflare"],
    discover: ["groq", "gemini"],
  }

  return {
    dataDir: resolve("src/data/programs"),
    leadsDir: resolve("src/data/leads"),
    statePath: resolve("pipeline/state.json"),
    registryPath: resolve("pipeline/sources.json"),
    discoveredSourcesPath: resolve("pipeline/discovered-sources.json"),
    candidatesPath: resolve("pipeline/candidates.json"),
    runStatusPath: resolve("src/data/run-status.json"),
    reportsDir: resolve("pipeline/runs"),
    promptsDir: resolve("pipeline/prompts"),
    profile,
    engine: readEngine(env.PIPELINE_ENGINE),
    scrapers: readScrapers(env.PIPELINE_SCRAPERS),
    singlePass: {
      maxCandidates: 8,
      maxFetches: 4,
      packChars: 8_000,
      pageChars: 2_000,
    },
    providers,
    search: {
      providers: searchProviders,
      budgets: searchBudgets,
    },
    discovery,
    routing,
    limits: loadLimits(env),
    dailyCallLimit: readPositiveInt(
      env,
      "PIPELINE_DAILY_CALL_LIMIT",
      overrides.dailyCallLimit,
    ),
    leaseWaitMs: readPositiveInt(env, "PIPELINE_LEASE_WAIT_MS", overrides.leaseWaitMs),
    recheckDays: readPositiveInt(env, "PIPELINE_RECHECK_DAYS", 7),
    recheckClosedDays: readPositiveInt(env, "PIPELINE_RECHECK_CLOSED_DAYS", 30),
    recheckNearDays: readPositiveInt(env, "PIPELINE_RECHECK_NEAR_DAYS", 30),
    maxAttempts: 3,
    requestTimeoutMs: 60_000,
    userAgent: USER_AGENT,
  }
}
