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
  country: string
  flag: string | null
  logo: { file: string; tone?: string } | null
  levels: string
  funding: string
}

export interface TrackerCycle {
  programId: string
  cycleId: string
  label: string
  status: CycleStatus
  opens: string | null
  deadline: string | null
  /** How many documents the listing's checklist holds. */
  docCount: number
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

const DOCS_STORAGE_KEY = 'scholarship-docs:v1'

/** Deadline within this many days counts as closing soon. */
const CLOSING_SOON_DAYS = 30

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

/** Only the ticked documents matter, so drop everything else. */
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
      return 'Closed'
    case 'archived':
      return 'Archived'
  }
}

type FilterKey = 'all' | 'open' | 'upcoming'

function filterBucket(cycle: TrackerCycle | undefined): FilterKey {
  if (cycle?.status === 'open') return 'open'
  if (cycle?.status === 'upcoming') return 'upcoming'
  return 'all'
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

function providerMark(provider: string): string {
  return provider
    .split(/\s+/)
    .filter((word) => /[A-Za-z]/.test(word))
    .slice(0, 2)
    .map((word) => word[0]!.toUpperCase())
    .join('')
}

function init(): void {
  const list = document.querySelector<HTMLElement>('#tracker-list')
  const empty = document.querySelector<HTMLElement>('[data-testid="tracker-empty"]')
  const bar = document.querySelector<HTMLElement>('[data-tracker-bar]')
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
    !bar ||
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
  let filter: FilterKey = 'all'

  function persist(next: TrackerState): void {
    state = next
    saveTracker(state)
  }

  function paintNavCount(): void {
    const navCount = document.getElementById('nav-saved-count')
    if (!navCount) return
    const unique = new Set(state.entries.map((entry) => entry.programId))
    navCount.textContent = String(unique.size)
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

  function docsFor(
    entry: TrackerEntry,
    cycle: TrackerCycle | undefined,
    docs: Record<string, boolean>,
  ): { ready: number; total: number } {
    const total = cycle?.docCount ?? 0
    if (total === 0) return { ready: 0, total: 0 }
    const prefix = `${entry.programId}:${entry.cycleId}:`
    let ready = 0
    for (const key of Object.keys(docs)) {
      if (!key.startsWith(prefix)) continue
      const index = Number(key.slice(prefix.length))
      if (Number.isInteger(index) && index >= 0 && index < total) ready += 1
    }
    return { ready, total }
  }

  function renderEntry(entry: TrackerEntry, docs: Record<string, boolean>): HTMLElement {
    const program = programs.get(entry.programId)
    const cycle = cycles.get(cycleKey(entry.programId, entry.cycleId))
    const titleId = `tracker-title-${entry.programId}-${entry.cycleId}`
    const statusId = `tracker-status-${entry.programId}-${entry.cycleId}`
    const noteId = `tracker-note-${entry.programId}-${entry.cycleId}`
    const title = program?.title ?? entry.programId

    const article = element('article', 'saved-card')
    article.dataset.testid = 'tracker-entry'
    article.dataset.status = filterBucket(cycle)
    article.setAttribute('aria-labelledby', titleId)

    const head = element('div', 'saved-card__head')
    const identity = element('div', 'saved-card__identity')

    const logoBox = element(
      'span',
      `saved-card__logo${program?.logo?.tone === 'dark' ? ' saved-card__logo--dark' : ''}`,
    )
    logoBox.setAttribute('aria-hidden', 'true')
    if (program?.logo) {
      const image = element('img')
      image.src = program.logo.file
      image.alt = ''
      image.width = 40
      image.height = 40
      image.loading = 'lazy'
      image.decoding = 'async'
      logoBox.append(image)
    } else {
      const mark = element('span', 'saved-card__initials', providerMark(program?.provider ?? ''))
      logoBox.append(mark)
    }
    identity.append(logoBox)

    const identityText = element('div', 'saved-card__identity-text')
    const badges = element('div', 'saved-card__badges')
    if (cycle) {
      const statusTone = cycle.status === 'open' ? 'saved-pill--open' : 'saved-pill--muted'
      const status = element('span', `saved-pill ${statusTone}`)
      if (cycle.status === 'open') {
        status.append(element('span', 'saved-pill__dot'))
      }
      status.append(element('span', undefined, cycleStatusLabel(cycle.status).toUpperCase()))
      badges.append(status)
    }
    const countdown = countdownFor(cycle)
    const countdownPill = element(
      'span',
      `saved-pill saved-pill--count${countdown.tone === 'urgent' ? ' is-urgent' : ''}`,
    )
    countdownPill.dataset.testid = 'tracker-countdown'
    countdownPill.append(element('span', undefined, countdown.text))
    badges.append(countdownPill)
    identityText.append(badges)
    const providerName = element(
      'p',
      'saved-card__provider',
      program?.provider ?? 'Provider not listed',
    )
    providerName.title = program?.provider ?? 'Provider not listed'
    identityText.append(providerName)
    identity.append(identityText)
    head.append(identity)

    const remove = element('button', 'saved-remove')
    remove.type = 'button'
    remove.dataset.testid = 'tracker-remove'
    remove.setAttribute('aria-label', `Remove ${title} from My Applications`)
    const removeDisc = element('span', 'saved-remove__disc')
    removeDisc.append(icon('bookmark-filled', 'icon'))
    remove.append(removeDisc)
    remove.addEventListener('click', () => {
      persist(removeEntry(state, entry.programId, entry.cycleId))
      render()
      if (state.entries.length === 0) empty!.focus()
      else list!.querySelector<HTMLElement>('a')?.focus()
    })
    head.append(remove)
    article.append(head)

    const body = element('div', 'saved-card__body')
    const heading = element('h2', 'saved-card__title')
    heading.id = titleId
    const link = element('a', undefined, title)
    link.href = `/listing/${entry.programId}/`
    heading.append(link)
    body.append(heading)

    const meta = element('div', 'saved-card__meta')
    if (program) {
      if (program.flag) {
        const country = element('span', 'saved-card__country')
        const flag = element('img')
        flag.src = `/flags/${program.flag}.svg`
        flag.alt = ''
        flag.width = 16
        flag.height = 12
        flag.loading = 'lazy'
        flag.decoding = 'async'
        country.append(flag, element('span', undefined, program.country))
        meta.append(country)
      } else {
        meta.append(element('span', undefined, program.country))
      }
      if (program.levels) {
        meta.append(element('span', 'saved-card__sep', '·'))
        meta.append(element('span', undefined, program.levels))
      }
      if (program.funding) {
        meta.append(element('span', 'saved-card__sep', '·'))
        const known = program.funding !== 'Not confirmed'
        meta.append(
          element('span', known ? 'saved-card__funding' : undefined, program.funding),
        )
      }
    }
    body.append(meta)

    const fields = element('div', 'saved-card__fields')
    const statusField = element('label', 'saved-field')
    statusField.append(element('span', 'hy-label', 'Application status'))
    const select = element('select', 'saved-field__input')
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

    const noteField = element('label', 'saved-field')
    noteField.append(element('span', 'hy-label', 'Notes'))
    const note = element('textarea', 'saved-field__input saved-field__textarea')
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
    body.append(fields)

    const docsCount = docsFor(entry, cycle, docs)
    if (docsCount.total > 0) {
      const docBlock = element('div', 'saved-docs')
      const docHead = element('div', 'saved-docs__head')
      docHead.append(element('span', 'hy-label', 'Document readiness'))
      docHead.append(
        element(
          'span',
          `saved-docs__count${docsCount.ready === docsCount.total ? ' is-complete' : ''}`,
          `${docsCount.ready} of ${docsCount.total} ready`,
        ),
      )
      docBlock.append(docHead)
      const track = element('div', 'saved-docs__track')
      const fill = element('span', 'saved-docs__fill')
      fill.style.width = `${Math.round((docsCount.ready / docsCount.total) * 100)}%`
      track.append(fill)
      docBlock.append(track)
      body.append(docBlock)
    }
    article.append(body)

    const foot = element('div', 'saved-card__foot')
    const deadline = element('div', 'saved-card__deadline')
    deadline.append(element('span', 'hy-label', 'Deadline'))
    const deadlineValue = element(
      'span',
      `saved-card__deadline-value${countdown.tone === 'urgent' ? ' is-urgent' : ''}`,
    )
    if (countdown.date !== null) {
      const time = element('time', undefined, formatDate(countdown.date))
      time.dateTime = countdown.date
      deadlineValue.append(time)
    } else {
      deadlineValue.append(element('span', undefined, 'Not listed'))
    }
    deadline.append(deadlineValue)
    foot.append(deadline)

    const continueLink = element('a', 'saved-card__continue')
    continueLink.href = `/listing/${entry.programId}/`
    if (countdown.date === null) {
      continueLink.classList.add('saved-card__continue--quiet')
      continueLink.append(element('span', undefined, 'View details'), icon('arrow-right', 'icon'))
    } else {
      continueLink.append(element('span', undefined, 'Continue'), icon('arrow-right', 'icon'))
    }
    foot.append(continueLink)
    article.append(foot)

    return article
  }

  function paintStats(docs: Record<string, boolean>): void {
    let soon = 0
    let ready = 0
    let total = 0
    const tabs: Record<FilterKey, number> = { all: 0, open: 0, upcoming: 0 }
    for (const entry of state.entries) {
      const cycle = cycles.get(cycleKey(entry.programId, entry.cycleId))
      tabs.all += 1
      const bucket = filterBucket(cycle)
      if (bucket !== 'all') tabs[bucket] += 1
      if (cycle?.status === 'open' && cycle.deadline !== null) {
        const days = daysUntil(cycle.deadline, new Date())
        if (days >= 0 && days <= CLOSING_SOON_DAYS) soon += 1
      }
      const count = docsFor(entry, cycle, docs)
      ready += count.ready
      total += count.total
    }

    const setStat = (name: string, value: string): void => {
      const node = document.querySelector<HTMLElement>(`[data-stat="${name}"]`)
      if (node) node.textContent = value
    }
    setStat('saved', String(state.entries.length))
    setStat('soon', String(soon))
    setStat('docs', total > 0 ? `${ready}/${total}` : '0/0')

    for (const key of ['all', 'open', 'upcoming'] as const) {
      const node = document.querySelector<HTMLElement>(`[data-tab-count="${key}"]`)
      if (node) node.textContent = String(tabs[key])
    }
  }

  function paintFilter(): void {
    for (const button of bar!.querySelectorAll<HTMLButtonElement>('[data-saved-filter]')) {
      const key = button.dataset.savedFilter
      const active = key === filter
      button.classList.toggle('is-active', active)
      button.setAttribute('aria-selected', String(active))
    }
    for (const card of list!.querySelectorAll<HTMLElement>('[data-testid="tracker-entry"]')) {
      card.hidden = filter !== 'all' && card.dataset.status !== filter
    }
  }

  function render(): void {
    const docs = readDocs()
    const sorted = state.entries.slice().sort((a, b) => {
      const aCycle = cycles.get(cycleKey(a.programId, a.cycleId))
      const bCycle = cycles.get(cycleKey(b.programId, b.cycleId))
      const aDeadline =
        aCycle?.status === 'open' && aCycle.deadline !== null ? aCycle.deadline : null
      const bDeadline =
        bCycle?.status === 'open' && bCycle.deadline !== null ? bCycle.deadline : null
      if (aDeadline !== null && bDeadline !== null && aDeadline !== bDeadline) {
        return aDeadline < bDeadline ? -1 : 1
      }
      if (aDeadline !== null && bDeadline === null) return -1
      if (aDeadline === null && bDeadline !== null) return 1
      const aTitle = programs.get(a.programId)?.title ?? a.programId
      const bTitle = programs.get(b.programId)?.title ?? b.programId
      return aTitle.localeCompare(bTitle)
    })
    list!.replaceChildren(...sorted.map((entry) => renderEntry(entry, docs)))
    const isEmpty = sorted.length === 0
    list!.hidden = isEmpty
    empty!.hidden = !isEmpty
    bar!.hidden = isEmpty
    if (
      filter !== 'all' &&
      !sorted.some((entry) => filterBucket(cycles.get(cycleKey(entry.programId, entry.cycleId))) === filter)
    ) {
      filter = 'all'
    }
    paintFilter()
    paintStats(docs)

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

  for (const button of bar.querySelectorAll<HTMLButtonElement>('[data-saved-filter]')) {
    button.addEventListener('click', () => {
      const key = button.dataset.savedFilter
      if (key !== 'all' && key !== 'open' && key !== 'upcoming') return
      filter = key
      paintFilter()
    })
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
