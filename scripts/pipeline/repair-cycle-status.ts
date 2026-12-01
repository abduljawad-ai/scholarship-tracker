// Repair cycle statuses that were written before mergeCycles re-derived them.
//
// publishDraft used to derive a cycle's status from the *incoming* dates
// before mergeCycles restored the dates already on file. A draft that named no
// dates therefore kept an old deadline but took a fresh "upcoming" status, so
// an expired cycle could still show Apply.
//
// This recomputes each status from the published dates with the same rule the
// publisher uses (an explicit closure stays closed; otherwise dates decide).
// It never changes a fact, only the derived label. Idempotent and safe to run
// after the publisher fix.
import { readdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { todayInPakistan } from "../../src/lib/cycle-status"
import { deriveCycleStatus } from "../../src/lib/cycle-status"
import { parseProgram } from "../../src/lib/schema"

const dir = process.argv[2] ?? "src/data/programs"
const today = todayInPakistan(new Date())
let changed = 0

for (const file of readdirSync(dir).filter((name) => name.endsWith(".json")).sort()) {
  const filePath = path.join(dir, file)
  const program = parseProgram(JSON.parse(readFileSync(filePath, "utf8")))
  let dirty = false

  for (const cycle of program.cycles) {
    if (cycle.status === "archived" || cycle.status === "closed") continue
    const derived = deriveCycleStatus(cycle.dates, today)
    if (derived === null || derived === cycle.status) continue
    console.log(
      `${program.programId} ${cycle.cycleId}: ${cycle.status} -> ${derived} ` +
        `(opens ${cycle.dates.opens ?? "null"}, deadline ${cycle.dates.deadline ?? "null"})`,
    )
    cycle.status = derived
    dirty = true
  }

  if (dirty) {
    const parsed = parseProgram(program)
    writeFileSync(filePath, `${JSON.stringify(parsed, null, 2)}\n`, "utf8")
    changed += 1
  }
}

console.log(`${changed} program file(s) updated for ${today}.`)
