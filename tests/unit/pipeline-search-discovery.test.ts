import { expect, test } from "vitest"
import { loadConfig } from "../../scripts/pipeline/config"
import type { FetchLike } from "../../scripts/pipeline/http"
import { runSearchDiscovery } from "../../scripts/pipeline/search/discover"
import { createMemoryStore, emptyState } from "../../scripts/pipeline/state"
import type { Router, SourceConfig } from "../../scripts/pipeline/types"

const NOW = new Date("2026-11-29T08:00:00.000Z")
const OFFICIAL_URL = "https://www.hec.gov.pk/scholarships/overseas-2027"
const AGGREGATOR_URL = "https://www.scholarships.com/hec-overseas-2027"
const OFFICIAL_TEXT = [
  "The Higher Education Commission invites applications for the Overseas Scholarship 2027.",
  "Applications for the 2027 intake close on 3 March 2027.",
  "Apply at https://www.hec.gov.pk/apply before the deadline.",
  "Applicants must submit two reference letters, a transcript, and a valid passport.",
  "The scholarship covers tuition and a monthly stipend for the full duration of study.",
].join(" ")

const OFFICIAL_HTML = `<!doctype html><html><head><title>Overseas Scholarship 2027</title></head><body><p>${OFFICIAL_TEXT}</p></body></html>`

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  })
}

function pageResponse(html: string): Response {
  return new Response(html, {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8" },
  })
}

function braveResults(results: Array<{ title: string; url: string; description?: string }>) {
  return jsonResponse({ web: { results } })
}

function searchConfig() {
  const config = loadConfig({ BRAVE_API_KEY: "brave-key" }, "/srv/app")
  config.promptsDir = new URL("../../pipeline/prompts", import.meta.url).pathname
  return config
}

function discoverRouter(): Router {
  return {
    available: (task) => (task === "discover" ? ["groq"] : []),
    complete: async () => ({
      text: JSON.stringify([
        {
          url: OFFICIAL_URL,
          isScholarship: true,
          title: "HEC Overseas Scholarship 2027",
          provider: "Higher Education Commission",
          country: "Pakistan",
          deadline: "2027-03-03",
          applyUrl: "https://www.hec.gov.pk/apply",
          evidence: [
            {
              field: "deadline",
              quote: "Applications for the 2027 intake close on 3 March 2027.",
              sourceUrl: OFFICIAL_URL,
            },
            {
              field: "applyUrl",
              quote: "Apply at https://www.hec.gov.pk/apply before the deadline.",
              sourceUrl: OFFICIAL_URL,
            },
          ],
        },
      ]),
      providerId: "groq",
      model: "test",
    }),
  }
}

const SOURCE: SourceConfig = {
  sourceId: "hec",
  programId: null,
  provider: "Higher Education Commission",
  officialHosts: ["hec.gov.pk"],
  pageUrls: [],
  indexUrls: [],
  discovery: true,
  archived: false,
  mode: "extract",
}

test("no configured search provider stops the pass before any call", async () => {
  const store = createMemoryStore()
  const config = loadConfig({}, "/srv/app")

  const result = await runSearchDiscovery({
    config,
    router: discoverRouter(),
    store,
    sources: [SOURCE],
    now: NOW,
  })

  expect(result.stopReason).toBe("no-provider")
  expect(result.calls).toBe(0)
  expect(result.candidates).toEqual([])
  expect(store.get().discovery.lastSearchAt).toBeNull()
})

test("the 20-hour guard skips a second pass on the same day", async () => {
  const initial = emptyState()
  initial.discovery.lastSearchAt = "2026-11-29T04:00:00.000Z"
  const store = createMemoryStore(initial)

  const result = await runSearchDiscovery({
    config: searchConfig(),
    router: discoverRouter(),
    store,
    sources: [SOURCE],
    now: NOW,
  })

  expect(result.stopReason).toBe("frequency")
  expect(result.calls).toBe(0)
  expect(store.get().discovery.lastSearchAt).toBe("2026-11-29T04:00:00.000Z")
})

test("an official search result is fetched and classified into a candidate", async () => {
  const store = createMemoryStore()
  const fetchImpl: FetchLike = async (url) => {
    const target = String(url)
    if (target.startsWith("https://api.search.brave.com/")) {
      return braveResults([{ title: "Overseas Scholarship 2027", url: OFFICIAL_URL }])
    }
    if (target.endsWith("/robots.txt")) return new Response("", { status: 404 })
    if (target === OFFICIAL_URL) return pageResponse(OFFICIAL_HTML)
    return new Response("", { status: 404 })
  }

  const result = await runSearchDiscovery({
    config: searchConfig(),
    router: discoverRouter(),
    store,
    sources: [SOURCE],
    now: NOW,
    fetchImpl,
    sleep: async () => {},
  })

  expect(result.stopReason).toBe("done")
  expect(result.candidates).toHaveLength(1)
  const candidate = result.candidates[0]!
  expect(candidate.officialUrl).toBe(OFFICIAL_URL)
  expect(candidate.provider).toBe("Higher Education Commission")
  expect(candidate.discoveredVia).toBe("search")
  expect(candidate.searchProvider).toBe("brave")
  expect(candidate.deadline).toBe("2027-03-03")
  expect(result.pages.get(OFFICIAL_URL)?.text).toContain("Overseas Scholarship 2027")
  expect(store.get().discovery.lastSearchAt).toBe(NOW.toISOString())
  expect(store.get().discovery.lastSearchAttemptAt).toBe(NOW.toISOString())
})

test("a failed pass records the attempt but not a success", async () => {
  const store = createMemoryStore()
  const fetchImpl: FetchLike = async (url) => {
    const target = String(url)
    if (target.startsWith("https://api.search.brave.com/")) {
      return new Response("upstream error", { status: 500 })
    }
    return new Response("", { status: 404 })
  }

  const result = await runSearchDiscovery({
    config: searchConfig(),
    router: discoverRouter(),
    store,
    sources: [SOURCE],
    now: NOW,
    fetchImpl,
    sleep: async () => {},
  })

  expect(result.errors.length).toBeGreaterThan(0)
  // The failure must not count as a successful pass: otherwise one bad run
  // silences search for the full 20-hour interval.
  expect(store.get().discovery.lastSearchAt).toBeNull()
  expect(store.get().discovery.lastSearchAttemptAt).toBe(NOW.toISOString())
})

test("a recently failed pass waits for the short backoff, not 20 hours", async () => {
  const initial = emptyState()
  initial.discovery.lastSearchAttemptAt = "2026-11-29T06:30:00.000Z" // 90 minutes ago
  const store = createMemoryStore(initial)

  const result = await runSearchDiscovery({
    config: searchConfig(),
    router: discoverRouter(),
    store,
    sources: [SOURCE],
    now: NOW,
  })

  expect(result.stopReason).toBe("retry-backoff")
  expect(result.calls).toBe(0)
  expect(store.get().discovery.lastSearchAt).toBeNull()
})

test("an aggregator is followed to the official page it links to", async () => {
  const store = createMemoryStore()
  const fetchImpl: FetchLike = async (url) => {
    const target = String(url)
    if (target.startsWith("https://api.search.brave.com/")) {
      return braveResults([{ title: "Scholarship list", url: AGGREGATOR_URL }])
    }
    if (target.endsWith("/robots.txt")) return new Response("", { status: 404 })
    if (target === AGGREGATOR_URL) {
      return pageResponse(
        `<html><body><a href="${OFFICIAL_URL}">Official page</a></body></html>`,
      )
    }
    if (target === OFFICIAL_URL) return pageResponse(OFFICIAL_HTML)
    return new Response("", { status: 404 })
  }

  const result = await runSearchDiscovery({
    config: searchConfig(),
    router: discoverRouter(),
    store,
    sources: [SOURCE],
    now: NOW,
    fetchImpl,
    sleep: async () => {},
  })

  expect(result.fetched).toBe(2)
  expect(result.candidates).toHaveLength(1)
  expect(result.candidates[0]?.officialUrl).toBe(OFFICIAL_URL)
  // The aggregator itself is never a candidate or a source.
  expect(result.candidates.some((item) => item.officialUrl === AGGREGATOR_URL)).toBe(false)
})

test("a recognised body becomes a pointer candidate without an AI call", async () => {
  const store = createMemoryStore()
  const fetchImpl: FetchLike = async (url) => {
    const target = String(url)
    if (target.startsWith("https://api.search.brave.com/")) {
      return braveResults([
        {
          title: "Chevening Scholarships 2027 | Chevening",
          url: "https://www.chevening.org/scholarships/",
          description: "Applications open soon.",
        },
      ])
    }
    if (target.endsWith("/robots.txt")) return new Response("", { status: 404 })
    return new Response("", { status: 404 })
  }

  let classifyCalls = 0
  const router: Router = {
    available: () => ["groq"],
    complete: async () => {
      classifyCalls += 1
      return { text: "[]", providerId: "groq", model: "test" }
    },
  }

  const result = await runSearchDiscovery({
    config: searchConfig(),
    router,
    store,
    sources: [SOURCE],
    now: NOW,
    fetchImpl,
    sleep: async () => {},
  })

  expect(classifyCalls).toBe(0)
  expect(result.candidates).toHaveLength(1)
  expect(result.candidates[0]?.officialUrl).toBe("https://www.chevening.org/scholarships/")
  expect(result.candidates[0]?.discoveredVia).toBe("search")
})
