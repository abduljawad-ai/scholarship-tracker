// Client behaviour for the home feed and the archive. The program index arrives
// as embedded JSON; this module stays browser-safe and never loads seed files
// or Node APIs.
import { STUDY_LEVELS, type StudyLevel } from '../lib/constants'
import { studyLevelLabel } from '../lib/format'
import {
  filterIndex,
  sortGrouped,
  sortIndex,
  type FilterState,
  type ProgramIndexEntry,
} from '../lib/filters'

const PAGE_SIZE = 24
const STORAGE_KEY = 'scholarship-level'

type Funding = FilterState['funding']
type DeadlineWindow = FilterState['deadlineWindow']
type Sort = Parameters<typeof sortIndex>[1]

const FUNDING_VALUES: Funding[] = ['all', 'fully', 'stipend', 'tuition', 'partial']
const DEADLINE_VALUES: DeadlineWindow[] = ['all', '30', '90']
const SORT_VALUES: Sort[] = ['newest', 'best-funded', 'deadline']
type TrustFilter = NonNullable<FilterState['trust']>
const TRUST_VALUES: TrustFilter[] = ['all', 'verified', 'provisional', 'unverified']
const TRUST_CHIP_LABELS: Record<Exclude<TrustFilter, 'all'>, string> = {
  verified: 'Verified only',
  provisional: 'Provisional only',
  unverified: 'Unverified only',
}

const FUNDING_CHIP_LABELS: Record<Exclude<Funding, 'all'>, string> = {
  fully: 'Fully funded',
  tuition: 'Tuition covered',
  stipend: 'Stipend',
  partial: 'Partial funding',
}

const DEADLINE_CHIP_LABELS: Record<Exclude<DeadlineWindow, 'all'>, string> = {
  '30': 'Deadline in 30 days',
  '90': 'Deadline in 90 days',
}

interface State extends FilterState {
  sort: Sort
  page: number
}

function isStudyLevel(value: string | null): value is StudyLevel {
  return value !== null && (STUDY_LEVELS as readonly string[]).includes(value)
}

function isOneOf<T extends string>(value: string | null, allowed: readonly T[]): value is T {
  return value !== null && (allowed as readonly string[]).includes(value)
}

function required<T extends Element>(root: ParentNode, selector: string): T {
  const element = root.querySelector<T>(selector)
  if (!element) throw new Error(`Home listing is missing ${selector}`)
  return element
}

function readEntries(): ProgramIndexEntry[] {
  const node = document.getElementById('program-index')
  if (!node) return []
  try {
    const parsed: unknown = JSON.parse(node.textContent ?? '[]')
    return Array.isArray(parsed) ? (parsed as ProgramIndexEntry[]) : []
  } catch {
    return []
  }
}

/** A countdown is only ever drawn from a verified date. */
function countdownLabel(days: number): string {
  if (days < 0) return 'Closed'
  if (days === 0) return 'Closes today'
  if (days === 1) return '1 day left'
  return `${days} days left`
}

function refreshCountdowns(now: Date): void {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  for (const pill of document.querySelectorAll<HTMLElement>('[data-countdown]')) {
    const iso = pill.dataset.deadline
    if (!iso) continue
    const target = new Date(`${iso}T00:00:00Z`).getTime()
    const days = Math.round((target - today) / 86_400_000)
    const text = pill.querySelector<HTMLElement>('[data-countdown-text]')
    if (text) text.textContent = countdownLabel(days)
    pill.classList.toggle('deadline-pill--urgent', days >= 0 && days <= 30)
    pill.classList.toggle('deadline-pill--verified', days > 30)
  }
}

function init(): void {
  const grid = document.querySelector<HTMLElement>('#listing-grid')
  const form = document.querySelector<HTMLFormElement>('[data-filter-form]')
  const count = document.querySelector<HTMLElement>('[data-testid="results-count"]')
  const note = document.querySelector<HTMLElement>('[data-testid="eligible-note"]')
  const empty = document.querySelector<HTMLElement>('[data-testid="empty-state"]')
  const pagination = document.querySelector<HTMLElement>('[data-testid="pagination"]')
  const pageStatus = document.querySelector<HTMLElement>('[data-testid="page-status"]')
  if (!grid || !form || !count || !empty || !pagination || !pageStatus) return

  const search = required<HTMLInputElement>(form, '[data-filter="q"]')
  // Home uses compact <select>s; the archive keeps its radio groups. Support
  // both so one script drives both pages.
  const levelControl = required<HTMLElement>(form, '[data-filter="level"]')
  const levelSelect = levelControl instanceof HTMLSelectElement ? levelControl : null
  const current = form.querySelector<HTMLSelectElement>('[data-filter="current"]')
  const country = required<HTMLSelectElement>(form, '[data-filter="country"]')
  const fundingControl = required<HTMLElement>(form, '[data-filter="funding"]')
  const fundingSelect = fundingControl instanceof HTMLSelectElement ? fundingControl : null
  const trust = form.querySelector<HTMLSelectElement>('[data-filter="trust"]')
  const deadlineGroup = form.querySelector<HTMLElement>('[data-filter="deadline"]')
  const eligible = form.querySelector<HTMLInputElement>('[data-filter="eligible"]')
  const sort = required<HTMLSelectElement>(document, '[data-filter="sort"]')
  const sortRow = document.querySelector<HTMLElement>('[data-sort-row]')
  const prev = required<HTMLButtonElement>(pagination, '[data-testid="prev-page"]')
  const next = required<HTMLButtonElement>(pagination, '[data-testid="next-page"]')
  const clearButtons = document.querySelectorAll<HTMLButtonElement>('[data-clear-filters]')

  const panel = document.querySelector<HTMLElement>('[data-filter-panel]')
  const panelToggle = document.querySelector<HTMLButtonElement>('[data-filter-toggle]')
  const chips = document.querySelector<HTMLElement>('[data-active-filters]')
  const ribbon = document.querySelector<HTMLElement>('[data-quick-ribbon]')
  const viewToggle = document.querySelector<HTMLElement>('[data-view-toggle]')

  const levelInputs = levelSelect
    ? []
    : [...levelControl.querySelectorAll<HTMLInputElement>('input[type="radio"]')]
  const fundingInputs = fundingSelect
    ? []
    : [...fundingControl.querySelectorAll<HTMLInputElement>('input[type="radio"]')]
  const deadlineInputs = deadlineGroup
    ? [...deadlineGroup.querySelectorAll<HTMLInputElement>('input[type="radio"]')]
    : []

  const listStatus: FilterState['status'] =
    grid.dataset.listStatus === 'archived'
      ? 'archived'
      : grid.dataset.listStatus === 'all'
        ? 'all'
        : 'active'
  const sortOptions = [...sort.options].map((option) => option.value)

  function sortFrom(value: string | null): Sort {
    return (
      SORT_VALUES.find(
        (candidate) => value !== null && candidate === value && sortOptions.includes(value),
      ) ?? 'newest'
    )
  }

  const entries = readEntries()
  const knownCountries = new Set(entries.map((entry) => entry.country))
  const cards = new Map<string, HTMLElement>()
  for (const card of grid.querySelectorAll<HTMLElement>('[data-testid="listing-card"]')) {
    if (card.dataset.programId) cards.set(card.dataset.programId, card)
  }

  // Fixed group order for the unified feed. The headings are server-rendered
  // and reused after every filter, so the order stays visible, never a mystery.
  type GroupKey = 'active' | 'unknown' | 'closed'
  const groupOf = (entry: ProgramIndexEntry): GroupKey =>
    entry.kind === 'lead' ? 'unknown' : entry.lifecycle === 'active' ? 'active' : 'closed'
  const headings = new Map<GroupKey, HTMLElement>()
  for (const heading of grid.querySelectorAll<HTMLElement>('[data-feed-group]')) {
    const key = heading.dataset.feedGroup
    if (key === 'active' || key === 'unknown' || key === 'closed') headings.set(key, heading)
  }

  function readStoredLevel(): string | null {
    try {
      return localStorage.getItem(STORAGE_KEY)
    } catch {
      return null
    }
  }

  function initialState(): State {
    const params = new URLSearchParams(window.location.search)
    const urlCurrent = params.get('current')
    const storedCurrent = readStoredLevel()
    const countryParam = params.get('country')
    const fundingParam = params.get('funding')
    const deadlineParam = params.get('deadline')
    const sortParam = params.get('sort')
    const pageParam = Number.parseInt(params.get('page') ?? '1', 10)

    return {
      query: params.get('q') ?? '',
      level: isStudyLevel(params.get('level')) ? (params.get('level') as StudyLevel) : 'all',
      currentLevel: isStudyLevel(urlCurrent)
        ? urlCurrent
        : isStudyLevel(storedCurrent)
          ? storedCurrent
          : 'none',
      country:
        countryParam && countryParam !== 'all' && knownCountries.has(countryParam)
          ? countryParam
          : 'all',
      funding: isOneOf(fundingParam, FUNDING_VALUES) ? fundingParam : 'all',
      trust: isOneOf(params.get('trust'), TRUST_VALUES) ? (params.get('trust') as TrustFilter) : 'all',
      deadlineWindow:
        listStatus === 'active' && isOneOf(deadlineParam, DEADLINE_VALUES) ? deadlineParam : 'all',
      sort: sortFrom(sortParam),
      eligibleOnly: listStatus === 'archived' ? false : params.get('eligible') === '1',
      status: listStatus,
      page: Number.isFinite(pageParam) && pageParam > 0 ? pageParam : 1,
    }
  }

  const state = initialState()

  function checkRadio(inputs: HTMLInputElement[], value: string): void {
    for (const input of inputs) input.checked = input.value === value
  }

  /** Reads a filter control whether it is a <select> (home) or radios (archive). */
  function controlValue(
    select: HTMLSelectElement | null,
    inputs: HTMLInputElement[],
    fallback: string,
  ): string {
    if (select) return select.value
    const checked = inputs.find((input) => input.checked)
    return checked ? checked.value : fallback
  }

  function syncSortRow(): void {
    if (!sortRow) return
    // Reveal the sort control only once a study level is chosen; compact by default.
    sortRow.hidden = state.level === 'all'
  }

  function syncControls(): void {
    search.value = state.query
    if (levelSelect) levelSelect.value = state.level
    else checkRadio(levelInputs, state.level)
    if (current) current.value = state.currentLevel
    country.value = state.country ?? 'all'
    if (fundingSelect) fundingSelect.value = state.funding
    else checkRadio(fundingInputs, state.funding)
    if (trust) trust.value = state.trust ?? 'all'
    checkRadio(deadlineInputs, state.deadlineWindow)
    sort.value = state.sort
    if (eligible) eligible.checked = state.eligibleOnly
    syncSortRow()
  }

  function syncUrl(): void {
    const params = new URLSearchParams()
    if (state.query.trim() !== '') params.set('q', state.query.trim())
    if (state.level !== 'all') params.set('level', state.level)
    if (current && state.currentLevel !== 'none') params.set('current', state.currentLevel)
    if (state.country && state.country !== 'all') params.set('country', state.country)
    if (state.funding !== 'all') params.set('funding', state.funding)
    if (state.trust && state.trust !== 'all') params.set('trust', state.trust)
    if (deadlineGroup && state.deadlineWindow !== 'all')
      params.set('deadline', state.deadlineWindow)
    if (state.sort !== 'newest') params.set('sort', state.sort)
    if (eligible && state.eligibleOnly) params.set('eligible', '1')
    if (state.page !== 1) params.set('page', String(state.page))

    const url = new URL(window.location.href)
    url.search = params.toString()
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
  }

  function updatePills(visible: ProgramIndexEntry[]): void {
    for (const entry of visible) {
      const pill = cards.get(entry.programId)?.querySelector<HTMLElement>('[data-eligible-pill]')
      // With no stage chosen, no "Likely eligible" pill is shown (no trap).
      if (pill) pill.hidden = state.currentLevel === 'none' || !entry.likelyEligibleFor.includes(state.currentLevel)
    }
  }

  interface ActiveFilter {
    label: string
    clear: () => void
  }

  function activeFilters(): ActiveFilter[] {
    const list: ActiveFilter[] = []
    if (state.query.trim() !== '') {
      list.push({ label: `“${state.query.trim()}”`, clear: () => { state.query = '' } })
    }
    if (state.level !== 'all') {
      const level = state.level
      list.push({
        label: studyLevelLabel(level),
        clear: () => { state.level = 'all' },
      })
    }
    if (state.country && state.country !== 'all') {
      const chosen = state.country
      list.push({ label: chosen, clear: () => { state.country = 'all' } })
    }
    if (state.funding !== 'all') {
      const funding = state.funding
      list.push({
        label: FUNDING_CHIP_LABELS[funding as Exclude<Funding, 'all'>],
        clear: () => { state.funding = 'all' },
      })
    }
    if (state.trust && state.trust !== 'all') {
      const trustValue = state.trust
      list.push({
        label: TRUST_CHIP_LABELS[trustValue as Exclude<TrustFilter, 'all'>],
        clear: () => { state.trust = 'all' },
      })
    }
    if (deadlineGroup && state.deadlineWindow !== 'all') {
      const horizon = state.deadlineWindow
      list.push({
        label: DEADLINE_CHIP_LABELS[horizon as Exclude<DeadlineWindow, 'all'>],
        clear: () => { state.deadlineWindow = 'all' },
      })
    }
    if (eligible && state.eligibleOnly) {
      list.push({ label: 'Likely eligible', clear: () => { state.eligibleOnly = false } })
    }
    return list
  }

  function renderChips(list: ActiveFilter[]): void {
    if (chips) {
      chips.replaceChildren(
        ...list.map((item) => {
          const li = document.createElement('li')
          li.className = 'active-filter'
          const text = document.createElement('span')
          text.textContent = item.label
          const remove = document.createElement('button')
          remove.type = 'button'
          remove.className = 'active-filter__remove'
          remove.setAttribute('aria-label', `Remove filter: ${item.label}`)
          remove.textContent = '×'
          remove.addEventListener('click', () => {
            item.clear()
            state.page = 1
            syncControls()
            render()
          })
          li.append(text, remove)
          return li
        }),
      )
    }

    const total = list.length
    for (const badge of document.querySelectorAll<HTMLElement>('[data-filter-count]')) {
      badge.textContent = String(total)
      badge.hidden = total === 0
    }
  }

  function syncRibbon(): void {
    if (!ribbon) return
    for (const chip of ribbon.querySelectorAll<HTMLButtonElement>('[data-ribbon]')) {
      const preset = chip.dataset.ribbon
      const pressed =
        preset === 'all'
          ? activeFilters().length === 0
          : preset === 'eligible'
            ? state.eligibleOnly
            : preset === 'fully'
              ? state.funding === 'fully'
              : preset === 'deadline30'
                ? state.deadlineWindow === '30'
                : preset === 'bachelor'
                  ? state.level === 'bachelor'
                  : preset === 'master'
                    ? state.level === 'master'
                    : false
      chip.setAttribute('aria-pressed', pressed ? 'true' : 'false')
    }
  }

  function render(): void {
    const filtered = sortGrouped(filterIndex(entries, { ...state }, new Date()), state.sort)
    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
    state.page = Math.min(Math.max(state.page, 1), totalPages)
    const visible = filtered.slice((state.page - 1) * PAGE_SIZE, state.page * PAGE_SIZE)

    const nodes: HTMLElement[] = []
    const pageCounts: Record<GroupKey, number> = { active: 0, unknown: 0, closed: 0 }
    for (const entry of visible) pageCounts[groupOf(entry)] += 1

    // Insert a heading whenever the lifecycle group changes within the page.
    let currentGroup: GroupKey | null = null
    for (const entry of visible) {
      const card = cards.get(entry.programId)
      if (!card) continue
      const group = groupOf(entry)
      if (group !== currentGroup) {
        const heading = headings.get(group)
        if (heading) {
          const count = heading.querySelector<HTMLElement>('[data-group-count]')
          if (count) count.textContent = String(pageCounts[group])
          nodes.push(heading)
        }
        currentGroup = group
      }
      nodes.push(card)
    }
    grid!.replaceChildren(...nodes)
    updatePills(visible)

    count!.textContent = `Showing ${visible.length} of ${filtered.length} ${
      filtered.length === 1 ? 'scholarship' : 'scholarships'
    }`
    if (note) note.hidden = !state.eligibleOnly
    empty!.hidden = filtered.length !== 0
    pagination!.hidden = totalPages <= 1
    prev!.disabled = state.page <= 1
    next!.disabled = state.page >= totalPages
    pageStatus!.textContent = `Page ${state.page} of ${totalPages}`

    renderChips(activeFilters())
    syncRibbon()
    syncUrl()
  }

  function changed(): void {
    state.page = 1
    render()
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault()
    // The primary action never dead-ends: it brings the results into view.
    // Honour reduced-motion: the CSS scroll-behavior override cannot reach a
    // JS-driven scroll, so the media query is checked here.
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    document.getElementById('listing-grid')?.scrollIntoView({
      block: 'start',
      behavior: reduceMotion ? 'auto' : 'smooth',
    })
  })
  search.addEventListener('input', () => {
    state.query = search.value
    changed()
  })
  levelControl.addEventListener('change', () => {
    const value = controlValue(levelSelect, levelInputs, 'all')
    state.level = isStudyLevel(value) ? value : 'all'
    syncSortRow()
    changed()
  })
  current?.addEventListener('change', () => {
    if (current.value === 'none') {
      state.currentLevel = 'none'
      // Forgetting the stage must also forget it for the next visit, or the
      // old level silently returns and traps the student again.
      try {
        localStorage.removeItem(STORAGE_KEY)
      } catch {
        // Storage can be blocked; the selection still applies for this visit.
      }
      changed()
      return
    }
    if (!isStudyLevel(current.value)) return
    state.currentLevel = current.value
    // Choosing a stage sets eligibility only. It must NOT force a study-level
    // filter — that was the trap that hid every other scholarship.
    try {
      localStorage.setItem(STORAGE_KEY, state.currentLevel)
    } catch {
      // Storage can be blocked; the selection still applies for this visit.
    }
    changed()
  })
  country.addEventListener('change', () => {
    state.country = country.value === 'all' ? 'all' : country.value
    changed()
  })
  fundingControl.addEventListener('change', () => {
    const value = controlValue(fundingSelect, fundingInputs, 'all')
    state.funding = isOneOf(value, FUNDING_VALUES) ? value : 'all'
    changed()
  })
  trust?.addEventListener('change', () => {
    state.trust = isOneOf(trust.value, TRUST_VALUES) ? trust.value : 'all'
    changed()
  })
  deadlineGroup?.addEventListener('change', () => {
    const checked = deadlineInputs.find((input) => input.checked)
    state.deadlineWindow =
      checked && isOneOf(checked.value, DEADLINE_VALUES) ? checked.value : 'all'
    changed()
  })
  sort.addEventListener('change', () => {
    state.sort = sortFrom(sort.value)
    changed()
  })
  eligible?.addEventListener('change', () => {
    state.eligibleOnly = eligible.checked
    changed()
  })
  prev.addEventListener('click', () => {
    state.page -= 1
    render()
  })
  next.addEventListener('click', () => {
    state.page += 1
    render()
  })

  for (const button of clearButtons) {
    button.addEventListener('click', () => {
      state.query = ''
      state.level = 'all'
      if (current) state.currentLevel = 'none'
      try {
        localStorage.removeItem(STORAGE_KEY)
      } catch {
        // Storage can be blocked; the reset still applies for this visit.
      }
      state.country = 'all'
      state.funding = 'all'
      state.trust = 'all'
      state.deadlineWindow = 'all'
      state.sort = 'newest'
      state.eligibleOnly = false
      state.page = 1
      syncControls()
      render()
    })
  }

  // Quick ribbon: each chip sets one filter, so it stays a shortcut and never
  // becomes a second, hidden filter model.
  ribbon?.addEventListener('click', (event) => {
    const target = event.target
    if (!(target instanceof Element)) return
    const chip = target.closest<HTMLButtonElement>('[data-ribbon]')
    if (!chip) return
    const preset = chip.dataset.ribbon
    if (preset === 'all') {
      state.query = ''
      state.level = 'all'
      state.country = 'all'
      state.funding = 'all'
      state.trust = 'all'
      state.deadlineWindow = 'all'
      state.eligibleOnly = false
    } else if (preset === 'eligible') {
      state.eligibleOnly = true
    } else if (preset === 'fully') {
      state.funding = 'fully'
    } else if (preset === 'deadline30') {
      state.deadlineWindow = '30'
    } else if (preset === 'bachelor' || preset === 'master') {
      state.level = preset
    }
    syncControls()
    changed()
  })

  panelToggle?.addEventListener('click', () => {
    if (!panel) return
    const open = panel.hasAttribute('data-open')
    panel.toggleAttribute('data-open', !open)
    panelToggle.setAttribute('aria-expanded', open ? 'false' : 'true')
  })

  viewToggle?.addEventListener('click', (event) => {
    const target = event.target
    if (!(target instanceof Element)) return
    const button = target.closest<HTMLButtonElement>('[data-view]')
    if (!button) return
    const view = button.dataset.view === 'list' ? 'list' : 'grid'
    grid.dataset.view = view
    for (const other of viewToggle.querySelectorAll<HTMLButtonElement>('[data-view]')) {
      other.setAttribute('aria-pressed', other.dataset.view === view ? 'true' : 'false')
    }
  })

  refreshCountdowns(new Date())
  syncControls()
  render()
}

init()
