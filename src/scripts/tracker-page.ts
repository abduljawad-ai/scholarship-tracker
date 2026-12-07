// Client behaviour for My Applications. Browser-safe only: the tracker state
// lives in localStorage and the listing data is embedded in the page by the
// build. Never imports seed files or Node APIs.
import type { CycleStatus } from '../lib/constants'
import { daysUntil, formatDate } from '../lib/format'
import {
  TrackerImportError,
  exportTracker,
  importTracker,
  loadTracker,
  removeEntry,
  saveTracker,
  upsertEntry,
  type TrackerEntry,
  type TrackerState,
  type TrackerStatus,
} from '../lib/tracker'

export interface TrackerProgram {
  programId: string
  title: string
  provider: string
}

export interface TrackerCycle {
  programId: string
  cycleId: string
  label: string
  status: CycleStatus
  opens: string | null
  deadline: string | null
}

export interface TrackerData {
  programs: TrackerProgram[]
  cycles: TrackerCycle[]
}

const STATUSES: readonly TrackerStatus[] = [
  'saved',
  'applied',
  'interview',
  'offer',
  'rejected',
]

const STATUS_LABELS: Record<TrackerStatus, string> = {
  saved: 'Saved',
  applied: 'Applied',
  interview: 'Interview',
  offer: 'Offer',
  rejected: 'Rejected',
}

function isStatus(value: string): value is TrackerStatus {
  return (STATUSES as readonly string[]).includes(value)
}

function readData(): TrackerData {
  const node = document.getElementById('tracker-data')
  if (!node) return { programs: [], cycles: [] }
  try {
    const parsed: unknown = JSON.parse(node.textContent ?? '')
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      Array.isArray((parsed as TrackerData).programs) &&
      Array.isArray((parsed as TrackerData).cycles)
    ) {
      return parsed as TrackerData
    }
  } catch {
    // A malformed embedded index must not break the page.
  }
  return { programs: [], cycles: [] }
}

function cycleKey(programId: string, cycleId: string): string {
  return `${programId}:${cycleId}`
}

interface Countdown {
  text: string
  date: string | null
  tone: 'normal' | 'urgent' | 'muted'
}

function countdownFor(cycle: TrackerCycle | undefined): Countdown {
  if (!cycle) {
    return { text: 'Cycle details unavailable — open the listing', date: null, tone: 'muted' }
  }
  if (cycle.status === 'archived') {
    return { text: 'Archived — for reference', date: null, tone: 'muted' }
  }
  if (cycle.status === 'closed') {
    return { text: 'Cycle closed — for reference', date: null, tone: 'muted' }
  }
  if (cycle.status === 'upcoming') {
    return cycle.opens === null
      ? { text: 'Applications not open yet', date: null, tone: 'muted' }
      : { text: 'Applications open', date: cycle.opens, tone: 'normal' }
  }
  if (cycle.deadline === null) {
    return { text: 'Not listed', date: null, tone: 'muted' }
  }
  const days = daysUntil(cycle.deadline, new Date())
  if (days < 0) return { text: 'Deadline passed', date: cycle.deadline, tone: 'urgent' }
  if (days === 0) return { text: 'Deadline today', date: cycle.deadline, tone: 'urgent' }
  return {
    text: `${days} day${days === 1 ? '' : 's'} left`,
    date: cycle.deadline,
    tone: days <= 14 ? 'urgent' : 'normal',
  }
}

function cycleStatusLabel(status: CycleStatus): string {
  switch (status) {
    case 'open':
      return 'Open'
    case 'upcoming':
      return 'Upcoming'
    case 'closed':
      return 'Closed — for reference'
    case 'archived':
      return 'Archived — for reference'
  }
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

/** A sprite icon, built without any interpolated content. */
function icon(name: string, className = 'icon'): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('class', className)
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('focusable', 'false')
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use')
  use.setAttribute('href', `#i-${name}`)
  svg.append(use)
  return svg
}

function init(): void {
  const list = document.querySelector<HTMLElement>('#tracker-list')
  const empty = document.querySelector<HTMLElement>('[data-testid="tracker-empty"]')
  const exportButton = document.querySelector<HTMLButtonElement>('[data-testid="export-tracker"]')
  const exportOutput = document.querySelector<HTMLElement>('[data-testid="export-output"]')
  const exportCode = document.querySelector<HTMLTextAreaElement>('[data-testid="export-code"]')
  const importCode = document.querySelector<HTMLTextAreaElement>('[data-testid="import-code"]')
  const importButton = document.querySelector<HTMLButtonElement>('[data-testid="import-tracker"]')
  const importError = document.querySelector<HTMLElement>('[data-testid="import-error"]')
  const importSuccess = document.querySelector<HTMLElement>('[data-testid="import-success"]')
  if (
    !list ||
    !empty ||
    !exportButton ||
    !exportOutput ||
    !exportCode ||
    !importCode ||
    !importButton ||
    !importError ||
    !importSuccess
  ) {
    return
  }

  const data = readData()
  const programs = new Map(data.programs.map((program) => [program.programId, program]))
  const cycles = new Map(
    data.cycles.map((cycle) => [cycleKey(cycle.programId, cycle.cycleId), cycle]),
  )
  let state: TrackerState = loadTracker()

  function persist(next: TrackerState): void {
    state = next
    saveTracker(state)
  }

  function paintNavCount(): void {
    const navCount = document.getElementById('nav-saved-count')
    if (!navCount) return
    const unique = new Set(state.entries.map((entry) => entry.programId))
    navCount.textContent = String(unique.size)
    navCount.hidden = unique.size === 0
  }

  function updateEntry(
    programId: string,
    cycleId: string,
    change: (entry: TrackerEntry) => TrackerEntry,
  ): void {
    const existing = state.entries.find(
      (entry) => entry.programId === programId && entry.cycleId === cycleId,
    )
    if (!existing) return
    persist(upsertEntry(state, change(existing)))
  }

  function renderEntry(entry: TrackerEntry): HTMLElement {
    const program = programs.get(entry.programId)
    const cycle = cycles.get(cycleKey(entry.programId, entry.cycleId))
    const titleId = `tracker-title-${entry.programId}-${entry.cycleId}`
    const statusId = `tracker-status-${entry.programId}-${entry.cycleId}`
    const noteId = `tracker-note-${entry.programId}-${entry.cycleId}`
    const title = program?.title ?? entry.programId

    const article = element(
      'article',
      'bg-light-surface-container-lowest border border-light-outline-variant rounded-xl p-5 flex flex-col gap-3.5',
    )
    article.dataset.testid = 'tracker-entry'
    article.setAttribute('aria-labelledby', titleId)

    const head = element('div', 'flex items-start justify-between gap-2')
    const headingWrap = element('div', 'min-w-0 flex flex-col gap-0.5')
    const heading = element('h3', 'font-title text-title-md text-light-on-surface')
    heading.id = titleId
    const link = element('a', 'hover:text-light-primary', title)
    link.href = `/listing/${entry.programId}/`
    heading.append(link)
    headingWrap.append(heading)
    if (program) {
      headingWrap.append(
        element('p', 'font-body text-body-sm text-light-on-surface-variant', program.provider),
      )
    }
    head.append(headingWrap)

    const removeIcon = element(
      'button',
      'min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-light-on-surface-variant hover:text-light-error rounded-md shrink-0',
    )
    removeIcon.type = 'button'
    removeIcon.dataset.testid = 'tracker-remove'
    removeIcon.setAttribute('aria-label', `Remove ${title} from My Applications`)
    removeIcon.append(icon('trash', 'icon text-[18px]'))
    removeIcon.addEventListener('click', () => {
      persist(removeEntry(state, entry.programId, entry.cycleId))
      render()
      if (state.entries.length === 0) empty!.focus()
      else list!.querySelector<HTMLElement>('a')?.focus()
    })
    head.append(removeIcon)
    article.append(head)

    const meta = element('div', 'flex flex-wrap items-center gap-1.5')
    meta.append(
      element(
        'span',
        'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-light-surface-container-low border border-light-outline-variant font-label text-label-sm text-light-on-surface',
        cycle?.label ?? 'Cycle details unavailable',
      ),
    )
    if (cycle) {
      const badge = element(
        'span',
        `inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-label text-label-sm ${
          cycle.status === 'open'
            ? 'bg-light-surface-variant text-light-primary'
            : cycle.status === 'upcoming'
              ? 'bg-light-surface-container-high text-light-on-surface'
              : 'bg-light-surface-container text-light-on-surface-variant'
        }`,
      )
      badge.dataset.status = cycle.status
      badge.textContent = cycleStatusLabel(cycle.status)
      meta.append(badge)
    }
    article.append(meta)

    const countdown = countdownFor(cycle)
    const countdownNode = element(
      'p',
      `font-mono text-mono-sm tabular-nums ${
        countdown.tone === 'urgent'
          ? 'text-light-error'
          : countdown.tone === 'muted'
            ? 'text-light-on-surface-variant'
            : 'text-light-primary'
      }`,
    )
    countdownNode.dataset.testid = 'tracker-countdown'
    countdownNode.append(element('span', undefined, countdown.text))
    if (countdown.date !== null) {
      const time = element('time', undefined, formatDate(countdown.date))
      time.dateTime = countdown.date
      countdownNode.append(document.createTextNode(' · '), time)
    }
    article.append(countdownNode)

    const fields = element('div', 'grid grid-cols-1 sm:grid-cols-2 gap-3')

    const statusField = element('label', 'flex flex-col gap-1 min-w-0')
    statusField.append(
      element('span', 'font-label text-label-sm text-light-on-surface-variant', 'Application status'),
    )
    const select = element(
      'select',
      'min-h-[44px] w-full rounded-lg border-light-outline bg-light-surface-container-lowest font-body text-body-md text-light-on-surface',
    )
    select.id = statusId
    select.dataset.testid = 'tracker-status'
    select.setAttribute('aria-label', `Application status for ${title}`)
    for (const status of STATUSES) {
      const option = element('option', undefined, STATUS_LABELS[status])
      option.value = status
      select.append(option)
    }
    select.value = entry.status
    select.addEventListener('change', () => {
      const value = select.value
      if (!isStatus(value)) return
      updateEntry(entry.programId, entry.cycleId, (current) => ({
        ...current,
        status: value,
        updatedAt: new Date().toISOString(),
      }))
    })
    statusField.append(select)

    const noteField = element('label', 'flex flex-col gap-1 min-w-0')
    noteField.append(element('span', 'font-label text-label-sm text-light-on-surface-variant', 'Notes'))
    const note = element(
      'textarea',
      'w-full rounded-lg border-light-outline bg-light-surface-container-lowest font-body text-body-sm text-light-on-surface',
    )
    note.id = noteId
    note.rows = 2
    note.dataset.testid = 'tracker-note'
    note.setAttribute('aria-label', `Notes for ${title}`)
    note.value = entry.note
    note.addEventListener('input', () => {
      updateEntry(entry.programId, entry.cycleId, (current) => ({
        ...current,
        note: note.value,
        updatedAt: new Date().toISOString(),
      }))
    })
    noteField.append(note)

    fields.append(statusField, noteField)
    article.append(fields)

    return article
  }

  function render(): void {
    const sorted = state.entries.slice().sort((a, b) => {
      const aTitle = programs.get(a.programId)?.title ?? a.programId
      const bTitle = programs.get(b.programId)?.title ?? b.programId
      return aTitle.localeCompare(bTitle)
    })
    list!.replaceChildren(...sorted.map(renderEntry))
    const isEmpty = sorted.length === 0
    list!.hidden = isEmpty
    empty!.hidden = !isEmpty

    // While the file is empty, export is a quiet, disabled secondary action.
    // Once an entry exists, it becomes the page's one primary action.
    exportButton!.disabled = isEmpty
    exportButton!.classList.toggle('bg-light-primary', !isEmpty)
    exportButton!.classList.toggle('text-light-on-primary', !isEmpty)
    exportButton!.classList.toggle('hover:bg-light-primary-container', !isEmpty)
    exportButton!.classList.toggle('border', isEmpty)
    exportButton!.classList.toggle('border-light-outline', isEmpty)
    exportButton!.classList.toggle('text-light-on-surface', isEmpty)
    if (isEmpty) exportOutput!.hidden = true

    paintNavCount()
  }

  exportButton.addEventListener('click', () => {
    exportCode.value = exportTracker(state)
    exportOutput.hidden = false
    exportCode.focus()
    exportCode.select()
  })

  importCode.addEventListener('input', () => {
    importError.hidden = true
    importSuccess.hidden = true
  })

  importButton.addEventListener('click', () => {
    try {
      const imported = importTracker(importCode.value)
      persist(imported)
      render()
      importError.hidden = true
      importSuccess.hidden = false
      importCode.value = ''
    } catch (error) {
      if (!(error instanceof TrackerImportError)) throw error
      importError.textContent =
        'That backup code is not valid. Paste the full code exactly as exported.'
      importError.hidden = false
      importSuccess.hidden = true
    }
  })

  render()
}

init()
