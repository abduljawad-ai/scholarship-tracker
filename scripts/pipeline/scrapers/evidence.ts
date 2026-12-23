// Support-fact collector for the scrapers. A fact enters only when its quote
// appears verbatim on the page it cites; the engine's quote gate runs again
// after this, so a scraper cannot publish an unsupported value.
import { quoteAppearsIn } from "../text"
import type { Observation, SupportFact } from "../agent/types"

export class Evidence {
  private readonly text = new Map<string, string>()
  private readonly facts: SupportFact[] = []

  constructor(pages: Observation[]) {
    for (const page of pages) this.addPage(page)
  }

  addPage(page: Observation): void {
    this.text.set(page.finalUrl, page.text)
    this.text.set(page.url, page.text)
  }

  /** Record one supported fact. Returns false when the quote is not on the page. */
  add(page: Observation | string, field: string, value: unknown, quote: string): boolean {
    const url = typeof page === "string" ? page : page.finalUrl
    const source = this.text.get(url) ?? this.text.get(typeof page === "string" ? page : page.url)
    if (source === undefined) return false
    const trimmed = quote.trim()
    if (trimmed.length === 0 || !quoteAppearsIn(trimmed, source)) return false
    if (this.facts.some((fact) => fact.field === field && fact.quote === trimmed && fact.sourceUrl === url)) {
      return true
    }
    this.facts.push({ field, value, sourceUrl: url, quote: trimmed })
    return true
  }

  has(field: string): boolean {
    return this.facts.some((fact) => fact.field === field)
  }

  list(): SupportFact[] {
    return [...this.facts]
  }
}
