// One shared description of how published facts are presented.
//
// The same JSON is sent to the research models and read by the renderer, so a
// natural field name or priority word the model chooses renders with the same
// role and tone instead of needing a bespoke component or a strict type name.
import reference from './render-reference.json'

export const RENDER_REFERENCE = reference

export type RenderRole = keyof typeof reference.roles
export type RenderTone = 'open' | 'soon' | 'shut'

export interface RenderLevelMatch {
  id: string
  label: string
  tone: RenderTone
}

interface LevelEntry {
  id: string
  label: string
  tone: RenderTone
  phrases: string[]
}

function normalizePhrase(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

const LEVEL_ENTRIES: LevelEntry[] = Object.entries(reference.levels)
  .map(([id, level]) => ({
    id,
    label: level.label,
    tone: level.tone as RenderTone,
    phrases: Array.from(
      new Set(
        [id, level.label, ...level.keywords]
          .map((phrase) => normalizePhrase(phrase))
          .filter((phrase) => phrase.length > 0),
      ),
    ),
  }))
  // Longest phrase first so "not required" wins over "required" and
  // "not confirmed" wins over "confirmed".
  .sort((a, b) => {
    const longest = (entry: LevelEntry) =>
      Math.max(...entry.phrases.map((phrase) => phrase.length))
    return longest(b) - longest(a)
  })

/**
 * Resolve a natural priority/status word (for example "needed",
 * "less needed" or "optional") against the shared reference.
 */
export function matchRenderLevel(value: unknown): RenderLevelMatch | null {
  if (typeof value !== 'string') return null
  const text = normalizePhrase(value)
  if (text.length === 0) return null
  let best: { entry: LevelEntry; phraseLength: number } | null = null
  for (const entry of LEVEL_ENTRIES) {
    for (const phrase of entry.phrases) {
      const exact = text === phrase
      const contained =
        !exact &&
        phrase.length >= 3 &&
        new RegExp(`(?:^|\\b)${escapeRegExp(phrase)}(?:\\b|$)`).test(text)
      if (!exact && !contained) continue
      if (best === null || phrase.length > best.phraseLength) {
        best = { entry, phraseLength: phrase.length }
      }
    }
  }
  return best === null
    ? null
    : { id: best.entry.id, label: best.entry.label, tone: best.entry.tone }
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Class name for a role from the shared reference. */
export function roleClass(role: RenderRole): string {
  return reference.roles[role].class
}

/** The reference as compact JSON for inclusion in model prompts. */
export function renderReferenceText(): string {
  return JSON.stringify(reference, null, 2)
}
