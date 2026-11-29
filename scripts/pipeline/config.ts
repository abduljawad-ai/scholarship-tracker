// Pipeline configuration from the environment. Every path resolves against a
// root so tests and dry runs never touch the real repository.
import path from "node:path"
import { parseKeyPool } from "./key-pool"
import type {
  AiTask,
  PipelineConfig,
  ProviderId,
  ProviderSettings,
  SearchBudgets,
  SearchProviderId,
  SearchProviderSettings,
} from "./types"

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
  const routing: Record<AiTask, ProviderId[]> = {
    extract: ["groq", "gemini"],
    // Cloudflare is an independent vendor and a safer long-page fallback.
    // Verification never includes Groq: it is the primary extractor and must
    // not check its own work. See docs/research/2026-11-28-free-ai-provider-limits.md.
    "extract-long": ["gemini", "cloudflare"],
    // Vision tasks need a model that accepts images. Gemini is the only
    // configured provider with a free vision tier; Cloudflare is a fallback
    // when an explicit vision model is set.
    "extract-image": ["gemini", "cloudflare"],
    verify: ["gemini", "cloudflare"],
    "verify-image": ["gemini", "cloudflare"],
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
    providers,
    search: {
      providers: searchProviders,
      budgets: DEFAULT_SEARCH_BUDGETS,
    },
    routing,
    dailyCallLimit: 180,
    maxAttempts: 3,
    requestTimeoutMs: 60_000,
    userAgent: USER_AGENT,
  }
}
