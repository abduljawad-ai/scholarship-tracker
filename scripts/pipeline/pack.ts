// Deadline-first evidence packing. A scholarship page can be 60k characters,
// but the closing date usually sits in one paragraph. Head truncation loses it;
// this module keeps windows around the terms that decide a fact and puts the
// deadline window first. The same pack feeds research, finalize and verify.
export interface PackPageInput {
  url: string
  text: string
}

export interface PackOptions {
  /** Hard cap on the joined output, including URL headers. */
  totalChars: number
  /** Hard cap on one page's body. */
  pageChars: number
}

export interface PackedPage {
  url: string
  chars: number
  windows: number
  deadline: boolean
}

export interface PackResult {
  text: string
  pages: PackedPage[]
  /** True when the first page kept a deadline/apply window. */
  deadlineFirst: boolean
}

interface Window {
  start: number
  end: number
  rank: number
}

interface Group {
  rank: number
  terms: string[]
}

// Rank 0 must stay first: the closing date is the fact most often lost.
const GROUPS: Group[] = [
  {
    rank: 0,
    terms: [
      "deadline",
      "last date",
      "last day",
      "apply by",
      "apply before",
      "closing date",
      "closing",
      "close",
      "closes",
      "submission",
    ],
  },
  {
    rank: 1,
    terms: ["how to apply", "apply online", "apply now", "application form", "application"],
  },
  {
    rank: 2,
    terms: ["eligib", "who can apply", "requirements", "qualification"],
  },
  {
    rank: 3,
    terms: ["stipend", "benefit", "funding", "amount", "financial", "fee"],
  },
  {
    rank: 4,
    terms: ["required document", "documents required", "attachments", "bring"],
  },
]

const WINDOW_BEFORE = 200
const WINDOW_AFTER = 1_000
const MAX_WINDOWS_PER_GROUP = 3
const OMISSION = "\n...\n"

function findWindows(text: string): Window[] {
  const haystack = text.toLowerCase()
  const windows: Window[] = []

  for (const group of GROUPS) {
    let found = 0
    for (const term of group.terms) {
      if (found >= MAX_WINDOWS_PER_GROUP) break
      let at = haystack.indexOf(term)
      while (at !== -1 && found < MAX_WINDOWS_PER_GROUP) {
        windows.push({
          start: Math.max(0, at - WINDOW_BEFORE),
          end: Math.min(text.length, at + term.length + WINDOW_AFTER),
          rank: group.rank,
        })
        found += 1
        at = haystack.indexOf(term, at + term.length)
      }
    }
  }

  return mergeWindows(windows)
}

function mergeWindows(windows: Window[]): Window[] {
  if (windows.length === 0) return []
  const sorted = [...windows].sort((a, b) => a.start - b.start || a.end - b.end)
  const merged: Window[] = []
  for (const window of sorted) {
    const last = merged[merged.length - 1]
    if (last && window.start <= last.end) {
      last.end = Math.max(last.end, window.end)
      last.rank = Math.min(last.rank, window.rank)
    } else {
      merged.push({ ...window })
    }
  }
  return merged
}

/** Keep the highest-priority windows that fit in `limit` characters. */
function fitWindows(windows: Window[], limit: number): Window[] {
  const ranked = [...windows].sort((a, b) => a.rank - b.rank || a.start - b.start)
  const kept: Window[] = []
  let used = 0
  for (const window of ranked) {
    const length = window.end - window.start
    if (kept.length > 0 && used + length > limit) continue
    kept.push(window)
    used += length
  }
  return kept.sort((a, b) => a.rank - b.rank || a.start - b.start)
}

export function packText(
  text: string,
  pageChars: number,
): { text: string; windows: number; deadline: boolean } {
  if (text.length <= pageChars) {
    const windows = findWindows(text)
    return {
      text,
      windows: windows.length,
      deadline: windows.some((window) => window.rank === 0),
    }
  }

  const windows = findWindows(text)
  if (windows.length === 0) {
    return { text: text.slice(0, pageChars), windows: 0, deadline: false }
  }

  const kept = fitWindows(windows, pageChars)
  const parts: string[] = []
  let used = 0
  for (const window of kept) {
    const slice = text.slice(window.start, window.end)
    const remaining = pageChars - used
    if (remaining <= 0) break
    const body = slice.length <= remaining ? slice : slice.slice(0, remaining)
    parts.push(body)
    used += body.length + OMISSION.length
  }

  return {
    text: parts.join(OMISSION).slice(0, pageChars),
    windows: kept.length,
    deadline: kept.some((window) => window.rank === 0),
  }
}

/**
 * Pack pages for one model call. Pages with a deadline window come first, then
 * apply/eligibility pages; within a page the deadline window is first.
 */
export function packPages(pages: PackPageInput[], options: PackOptions): PackResult {
  const packed = pages
    .filter((page) => page.text.trim() !== "")
    .map((page, index) => {
      const body = packText(page.text, options.pageChars)
      return { ...page, ...body, index, bestRank: body.deadline ? 0 : 9 }
    })

  // A page with no deadline still needs a rank for ordering. Recompute it from
  // the body's first window so eligibility pages beat a plain head slice.
  for (const page of packed) {
    if (page.bestRank !== 0) {
      const lower = page.text.toLowerCase()
      page.bestRank = GROUPS.find((group) => group.terms.some((term) => lower.includes(term)))?.rank ?? 9
    }
  }

  const ordered = packed.sort(
    (a, b) => a.bestRank - b.bestRank || b.windows - a.windows || a.index - b.index,
  )

  const blocks: string[] = []
  const kept: PackedPage[] = []
  let used = 0
  for (const page of ordered) {
    const header = `--- ${page.url} ---\n`
    const separator = blocks.length > 0 ? "\n\n" : ""
    const remaining = options.totalChars - used - separator.length - header.length
    if (remaining <= 0) break
    const body = page.text.length <= remaining ? page.text : page.text.slice(0, remaining)
    if (body.trim() === "") continue
    blocks.push(`${header}${body}`)
    used += separator.length + header.length + body.length
    kept.push({ url: page.url, chars: body.length, windows: page.windows, deadline: page.deadline })
    if (used >= options.totalChars) break
  }

  return {
    text: blocks.join("\n\n"),
    pages: kept,
    deadlineFirst: kept.length > 0 && kept[0].deadline,
  }
}
