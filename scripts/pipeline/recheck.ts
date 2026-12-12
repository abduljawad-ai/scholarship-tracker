// Freshness re-check. A published scholarship is skipped only when its key
// pages still hash the same, the session is younger than the re-check window,
// and no deadline is close. Anything else re-runs the full research session.
import { deriveCycleStatus, todayInPakistan } from "../../src/lib/cycle-status"
import type { Cycle, Program } from "../../src/lib/schema"
import { fetchText } from "./fetch"
import type { FetchLike } from "./http"
import type { SessionCheckpoint } from "./types"

const DAY_MS = 24 * 60 * 60_000
const MAX_KEY_PAGES = 4

type CycleState = "open" | "upcoming" | "closed"

function cycleState(cycle: Cycle, today: string): CycleState {
  const derived = deriveCycleStatus({ opens: cycle.dates.opens, deadline: cycle.dates.deadline }, today)
  if (derived !== null) return derived
  return cycle.status === "archived" ? "closed" : cycle.status
}

function isActive(state: CycleState): boolean {
  return state === "open" || state === "upcoming"
}

/** Days from `today` to the nearest active deadline; null when none exists. */
export function nearestDeadlineDays(program: Program, today: string): number | null {
  let nearest: number | null = null
  for (const cycle of program.cycles) {
    if (!isActive(cycleState(cycle, today))) continue
    const deadline = cycle.dates.deadline
    if (deadline === null) continue
    const days = Math.round((Date.parse(deadline) - Date.parse(today)) / DAY_MS)
    if (days < 0) continue
    if (nearest === null || days < nearest) nearest = days
  }
  return nearest
}

/**
 * The pages worth re-fetching before skipping a scholarship: the seed page,
 * the apply page, and up to two supporting sources that rotate by day so the
 * whole source list is covered across runs (at most four fetches).
 */
export function keyPages(program: Program, now: Date, today: string): string[] {
  const urls: string[] = []
  const add = (url: string | null | undefined): void => {
    if (!url || !url.startsWith("https://") || urls.includes(url)) return
    urls.push(url)
  }

  add(program.officialUrl)
  for (const cycle of program.cycles) {
    if (!isActive(cycleState(cycle, today))) continue
    add(cycle.apply.url)
    break
  }

  const rotating = program.sources
    .map((source) => source.url)
    .filter((url) => url.startsWith("https://") && !urls.includes(url))
  if (rotating.length > 0) {
    const start = Math.floor(now.getTime() / DAY_MS) % rotating.length
    for (let i = 0; i < rotating.length && urls.length < MAX_KEY_PAGES; i += 1) {
      urls.push(rotating[(start + i) % rotating.length]!)
    }
  }

  return urls.slice(0, MAX_KEY_PAGES)
}

export interface RecheckInput {
  program: Program
  checkpoint: SessionCheckpoint | null
  now: Date
  /** Re-check window for a program with an open or upcoming cycle. */
  recheckDays: number
  /** The same window for a program whose cycles are all closed or archived. */
  recheckClosedDays?: number
  /** Re-research when the nearest deadline is within this many days. */
  recheckNearDays: number
  force: boolean
  /** Hashes fetched this run, keyed by URL. Omit to skip the hash comparison. */
  currentHashes?: Record<string, string>
  /** Key pages the caller tried to check; a missing hash means the fetch failed. */
  checkedUrls?: string[]
}

export interface RecheckDecision {
  research: boolean
  reason: string
}

/** Pure decision: should this published scholarship be researched again? */
export function shouldResearch(input: RecheckInput): RecheckDecision {
  if (input.force) return { research: true, reason: "forced" }
  if (input.checkpoint === null) return { research: true, reason: "no-checkpoint" }
  if (input.checkpoint.status !== "published") {
    return { research: true, reason: "not-published" }
  }

  const hashes = input.currentHashes ?? {}
  const checked = input.checkedUrls ?? Object.keys(hashes)
  for (const url of checked) {
    const current = hashes[url]
    if (current === undefined) return { research: true, reason: "recheck-failed" }
    const stored = input.checkpoint.sourceHashes[url]
    if (stored === undefined) return { research: true, reason: "untracked-source" }
    if (stored !== current) return { research: true, reason: "source-changed" }
  }

  const today = todayInPakistan(input.now)
  const active = input.program.cycles.some((cycle) => isActive(cycleState(cycle, today)))
  const windowDays = active
    ? input.recheckDays
    : input.recheckClosedDays ?? Math.max(input.recheckDays, 30)

  const last = input.checkpoint.lastResearchedAt
  if (last === null) return { research: true, reason: "never-researched" }
  const ageMs = input.now.getTime() - Date.parse(last)
  if (Number.isNaN(ageMs) || ageMs > windowDays * DAY_MS) {
    return { research: true, reason: "stale" }
  }

  const nearest = nearestDeadlineDays(input.program, today)
  if (nearest !== null && nearest <= input.recheckNearDays) {
    return { research: true, reason: "near-deadline" }
  }

  return { research: false, reason: "fresh" }
}

const RETRY_MAX_DAYS = 30

/**
 * Days to wait before retrying a session that ended `blocked` or `failed`.
 * The first two attempts may repeat daily; after that the wait doubles up to a
 * month, so a host that refuses every read costs one attempt a month instead of
 * one a run. `paused` is a budget stop, not a failure, and is not held.
 */
export function retryHoldDays(status: SessionCheckpoint["status"], attempts: number): number {
  if (status !== "blocked" && status !== "failed") return 0
  if (attempts <= 2) return 0
  return Math.min(RETRY_MAX_DAYS, 2 ** Math.min(attempts - 3, 8))
}

export interface RecheckOptions extends Omit<RecheckInput, "currentHashes" | "checkedUrls"> {
  fetchImpl: FetchLike
  userAgent?: string
}

export interface RecheckResult extends RecheckDecision {
  /** Hashes that were fetched successfully this run. */
  hashes: Record<string, string>
  checked: string[]
  warnings: string[]
}

/**
 * Fetch the key pages and decide. Reading is robots-checked when the session
 * first read the page; this pass only re-hashes pages we already published.
 */
export async function recheckProgram(options: RecheckOptions): Promise<RecheckResult> {
  const base = {
    program: options.program,
    checkpoint: options.checkpoint,
    now: options.now,
    recheckDays: options.recheckDays,
    recheckClosedDays: options.recheckClosedDays,
    recheckNearDays: options.recheckNearDays,
    force: options.force,
  }

  if (options.force) {
    return { research: true, reason: "forced", hashes: {}, checked: [], warnings: [] }
  }
  if (options.checkpoint === null || options.checkpoint.status !== "published") {
    return { ...shouldResearch(base), hashes: {}, checked: [], warnings: [] }
  }

  const today = todayInPakistan(options.now)
  const urls = keyPages(options.program, options.now, today)
  const hashes: Record<string, string> = {}
  const warnings: string[] = []

  for (const url of urls) {
    try {
      const snapshot = await fetchText(url, {
        fetchImpl: options.fetchImpl,
        userAgent: options.userAgent,
        timeoutMs: 20_000,
        maxAttempts: 1,
      })
      hashes[url] = snapshot.hash
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      warnings.push(`Re-check fetch failed for ${url}: ${message}`)
    }
  }

  const decision = shouldResearch({ ...base, currentHashes: hashes, checkedUrls: urls })
  return { ...decision, hashes, checked: Object.keys(hashes), warnings }
}
