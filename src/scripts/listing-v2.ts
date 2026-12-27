// Client behaviour for the v2 listing detail page.
//
// The page reads completely without JavaScript. This script only adds the
// on-device conveniences: saving the scholarship to My Applications, keeping
// the document checklist ticked, and making sure share links carry the real
// page address.
import { loadTracker, removeEntry, saveTracker, upsertEntry } from '../lib/tracker'

const DOCS_STORAGE_KEY = 'scholarship-docs:v1'

function readDocs(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(DOCS_STORAGE_KEY)
    if (raw === null) return {}
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
    const result: Record<string, boolean> = {}
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (value === true) result[key] = true
    }
    return result
  } catch {
    return {}
  }
}

function writeDocs(docs: Record<string, boolean>): void {
  try {
    localStorage.setItem(DOCS_STORAGE_KEY, JSON.stringify(docs))
  } catch {
    // Blocked storage only costs the checklist its memory, never the page.
  }
}

function initSave(): void {
  let tracker = loadTracker()

  function isSaved(programId: string): boolean {
    return tracker.entries.some((entry) => entry.programId === programId)
  }

  function paint(): void {
    for (const button of document.querySelectorAll<HTMLButtonElement>('[data-save-id]')) {
      const id = button.dataset.saveId
      if (!id) continue
      const saved = isSaved(id)
      button.setAttribute('aria-pressed', String(saved))
      const text = button.querySelector<HTMLElement>('[data-save-text]')
      if (text) {
        const short = button.dataset.saveShort
        text.textContent = short
          ? saved
            ? 'Saved'
            : short
          : saved
            ? 'Saved to My Applications'
            : 'Save to My Applications'
      }
      const use = button.querySelector('use')
      if (use) use.setAttribute('href', saved ? '#i-bookmark-filled' : '#i-bookmark')
    }
    const navCount = document.getElementById('nav-saved-count')
    if (navCount) {
      const unique = new Set(tracker.entries.map((entry) => entry.programId))
      navCount.textContent = String(unique.size)
    }
  }

  document.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-save-id]')
    if (!button) return
    const programId = button.dataset.saveId
    const cycleId = button.dataset.saveCycle ?? button.dataset.cycleId
    if (!programId || !cycleId) return
    if (isSaved(programId)) {
      for (const entry of tracker.entries.filter((item) => item.programId === programId)) {
        tracker = removeEntry(tracker, entry.programId, entry.cycleId)
      }
    } else {
      tracker = upsertEntry(tracker, {
        programId,
        cycleId,
        status: 'saved',
        note: '',
        updatedAt: new Date().toISOString(),
      })
    }
    saveTracker(tracker)
    paint()
  })

  paint()
}

function initDocuments(): void {
  const checkboxes = Array.from(
    document.querySelectorAll<HTMLInputElement>('input[data-doc-checkbox]'),
  )
  if (checkboxes.length === 0) return

  const docs = readDocs()

  function progressFor(section: Element | null): void {
    if (!section) return
    const all = section.querySelectorAll<HTMLInputElement>('input[data-doc-checkbox]')
    const done = Array.from(all).filter((input) => input.checked).length
    const output = section.querySelector<HTMLElement>('[data-docs-progress]')
    if (output) {
      output.textContent = `${done} of ${all.length} ready`
    }
  }

  for (const checkbox of checkboxes) {
    const key = checkbox.dataset.docKey
    if (!key) continue
    checkbox.checked = docs[key] === true
    const section =
      checkbox.closest('[data-doc-section]') ?? checkbox.closest('section')
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) docs[key] = true
      else delete docs[key]
      writeDocs(docs)
      progressFor(section)
    })
    progressFor(section)
  }
}

function initShare(): void {
  const url = window.location.href.split('#')[0]
  for (const link of document.querySelectorAll<HTMLAnchorElement>('[data-share-link]')) {
    const title = link.dataset.shareTitle
    const message = title ? `${title} — ${url}` : url
    link.href = `https://wa.me/?text=${encodeURIComponent(message)}`
  }
}

initSave()
initDocuments()
initShare()
