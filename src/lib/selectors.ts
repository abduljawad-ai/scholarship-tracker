import type { Cycle, Program } from "./schema"

/** A cycle is "live" when its status is open or upcoming. */
function isLiveCycle(cycle: Cycle): boolean {
  return cycle.status === "open" || cycle.status === "upcoming"
}

/** A program is active when any of its cycles is open or upcoming. */
export function isActive(program: Program): boolean {
  return program.cycles.some(isLiveCycle)
}

/**
 * The next cycle to act on. An open cycle always beats an upcoming one: a
 * student can apply now, and the card must say Open rather than collapse the
 * two states. Within the chosen pool, the cycle with the earliest non-null
 * deadline wins; cycles with a null deadline sort after dated ones. If every
 * cycle in the pool has a null deadline, returns the first one. Returns
 * undefined when there is no open|upcoming cycle.
 *
 * Pure and status-driven — no wall clock.
 */
export function nextCycle(program: Program): Cycle | undefined {
  const live = program.cycles.filter(isLiveCycle)
  const open = live.filter((cycle) => cycle.status === "open")
  const pool =
    open.length > 0 ? open : live.filter((cycle) => cycle.status === "upcoming")
  const dated = pool.filter((c) => c.dates.deadline !== null)
  if (dated.length > 0) {
    return dated.reduce((best, c) =>
      c.dates.deadline! < best.dates.deadline! ? c : best,
    )
  }
  return pool[0]
}

/**
 * The most recent cycle of a program that is no longer live: among closed or
 * archived cycles, the one with the latest deadline. Cycles with a null
 * deadline sort last; if every closed cycle has a null deadline, returns the
 * last one in array order. Returns undefined when the program has no closed
 * cycle.
 *
 * An archived program still carries a real cycle with real sources, so the
 * archive card reads its source count and last-checked date from here rather
 * than claiming no source exists.
 */
export function latestClosedCycle(program: Program): Cycle | undefined {
  const closed = program.cycles.filter((cycle) => !isLiveCycle(cycle))
  const dated = closed.filter((cycle) => cycle.dates.deadline !== null)
  if (dated.length > 0) {
    return dated.reduce((best, cycle) =>
      cycle.dates.deadline! > best.dates.deadline! ? cycle : best,
    )
  }
  return closed.at(-1)
}

function byTitle(a: Program, b: Program): number {
  return a.title.localeCompare(b.title)
}

/** Programs with at least one open|upcoming cycle, sorted by title. */
export function activePrograms(programs: Program[]): Program[] {
  return programs.filter(isActive).sort(byTitle)
}

/** Programs with no open|upcoming cycle (closed/archived), sorted by title. */
export function archivedPrograms(programs: Program[]): Program[] {
  return programs.filter((p) => !isActive(p)).sort(byTitle)
}
