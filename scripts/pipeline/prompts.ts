// Prompt files are versioned in the repository. Loading them at runtime keeps
// prompt changes reviewable in git instead of buried in code.
import { readFileSync } from "node:fs"
import path from "node:path"

export function loadPrompt(name: string, dir: string): string {
  const filename = name.endsWith(".md") ? name : `${name}.md`
  const raw = readFileSync(path.join(dir, filename), "utf8")
  // Prompt files carry YAML frontmatter for humans and tooling. It is not part
  // of the instruction the model should read, so strip it before sending.
  return raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "")
}

/** Replace every {{name}} placeholder; a missing variable is a bug, not a blank. */
export function renderPrompt(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_match, key: string) => {
    const value = vars[key]
    if (value === undefined) {
      throw new Error(`Missing prompt variable "${key}"`)
    }
    return value
  })
}
