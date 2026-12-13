// Client behaviour for the home filter panel.
//
// The panel stages a draft: toggling a box updates counts and the summary but
// never touches the feed. Apply commits the draft, re-renders, and closes.
// The URL is the one codec in lib/filters, so a shared link means exactly what
// the reader sees. Browser-safe only: no seed loader and no node:* imports.
import {
  activeFilterCount,
  EMPTY_FILTERS,
  feedGroup,
  filterIndex,
  filtersFromParams,
  filtersToParams,
  sortGrouped,
  type CycleFilter,
  type FilterState,
  type FundingFilter,
  type IndexSort,
  type ClientIndexEntry,
  type TrustFilter,
} from '../lib/filters'
import { STUDY_LEVELS, type StudyLevel } from '../lib/constants'
import { studyLevelLabel } from '../lib/format'

const PAGE_SIZE = 24
const STORAGE_KEY = 'scholarship-level'

type Funding = FundingFilter
type Sort = IndexSort

const FUNDING_VALUES: readonly Funding[] = [
  'fully',
  'tuition',
  'stipend',
  'partial',
  'unknown',
]
const SORT_VALUES: readonly Sort[] = ['newest', 'best-funded', 'deadline', 'name']
const CYCLE_VALUES: readonly CycleFilter[] = ['open', 'upcoming', 'closed']
const TRUST_VALUES: readonly TrustFilter[] = ['verified', 'unverified']

function isStudyLevel(value: string | null): value is StudyLevel {
  return value !== null && (STUDY_LEVELS as readonly string[]).includes(value)
}

function readStoredLevel(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

interface Elements {
  trigger: HTMLButtonElement | null
  panel: HTMLElement | null
  form: HTMLFormElement | null
  reset: HTMLButtonElement | null
  summary: HTMLElement | null
  count: HTMLElement | null
  countryFind: HTMLInputElement | null
  search: HTMLInputElement | null
  backdrop: HTMLElement | null
  grid: HTMLElement
  empty: HTMLElement
  chips: HTMLElement | null
  pagination: HTMLElement | null
  stats: HTMLElement | null
  resultsSummary: HTMLElement | null
}

function required<T extends Element>(root: ParentNode, selector: string): T {
  const found = root.querySelector<T>(selector)
  if (!found) throw new Error(`Missing required element: ${selector}`)
  return found
}

export function initHome(): void {
  const grid = required<HTMLElement>(document, '#listing-grid')
  const elements: Elements = {
    trigger: document.querySelector<HTMLButtonElement>('[data-filter-open]'),
    panel: document.querySelector<HTMLElement>('[data-filter-panel]'),
    form: document.querySelector<HTMLFormElement>('[data-filter-form]'),
    reset: document.querySelector<HTMLButtonElement>('[data-filter-reset]'),
    summary: document.querySelector<HTMLElement>('[data-filter-summary]'),
    count: document.querySelector<HTMLElement>('[data-filter-count]'),
    countryFind: document.querySelector<HTMLInputElement>('[data-country-find]'),
    search: document.querySelector<HTMLInputElement>('[data-home-search]'),
    backdrop: document.querySelector<HTMLElement>('[data-filter-backdrop]'),
    grid,
    empty: required<HTMLElement>(document, '.empty-state'),
    chips: document.querySelector<HTMLElement>('[data-active-filters]'),
    pagination: document.querySelector<HTMLElement>('[data-testid="pagination"]'),
    stats: document.querySelector<HTMLElement>('[data-results-stats]'),
    resultsSummary: document.querySelector<HTMLElement>('[data-results-summary]'),
  }

  const cards = new Map<string, HTMLElement>()
  for (const card of grid.querySelectorAll<HTMLElement>('[data-testid="listing-card"]')) {
    if (card.dataset.programId) cards.set(card.dataset.programId, card)
  }

  const headings = new Map<string, HTMLElement>()
  for (const heading of grid.querySelectorAll<HTMLElement>('[data-feed-group]')) {
    const key = heading.dataset.feedGroup
    if (key) headings.set(key, heading)
  }

  // The embedded index is the same data the server rendered, so filtering and
  // counting never re-reads a seed file.
  const entries = readEntries()
  const knownCountries = [...new Set(entries.map((entry) => entry.country))].sort((a, b) =>
    a.localeCompare(b),
  )

  let applied: FilterState = initialState()
  let draft: FilterState = applied
  let page = 1

  function readEntries(): ClientIndexEntry[] {
    const node = document.getElementById('program-index')
    if (!node?.textContent) return []
    return JSON.parse(node.textContent) as ClientIndexEntry[]
  }

  function initialState(): FilterState {
    const params = new URLSearchParams(window.location.search)
    const stored = readStoredLevel()
    const fromUrl = filtersFromParams(params)
    return {
      ...fromUrl,
      currentLevel: fromUrl.currentLevel === 'none' && isStudyLevel(stored) ? stored : fromUrl.currentLevel,
    }
  }

  // --- draft helpers -------------------------------------------------------

  function toggleValue<T extends string>(list: T[], value: T): T[] {
    return list.includes(value) ? list.filter((item) => item !== value) : [...list, value]
  }

  function readDraftFromForm(): FilterState {
    const form = elements.form
    if (!form) return { ...EMPTY_FILTERS }
    const data = new FormData(form)
    return {
      query: applied.query,
      levels: data.getAll('level').map(String).filter(isStudyLevel) as StudyLevel[],
      countries: data.getAll('country').map(String),
      cycles: data.getAll('cycle').filter((value): value is CycleFilter =>
        isOneOf(String(value), CYCLE_VALUES),
      ),
      trust: data.getAll('trust').filter((value): value is TrustFilter =>
        isOneOf(String(value), TRUST_VALUES),
      ),
      funding: data.getAll('funding').filter((value): value is Funding =>
        isOneOf(String(value), FUNDING_VALUES),
      ),
      currentLevel: applied.currentLevel,
      eligibleOnly: applied.eligibleOnly,
      sort: isOneOf(String(data.get('sort') ?? ''), SORT_VALUES)
        ? (String(data.get('sort')) as Sort)
        : 'newest',
    }
  }

  function isOneOf<T extends string>(value: string, allowed: readonly T[]): value is T {
    return (allowed as readonly string[]).includes(value)
  }

  /** Write the draft back into the real inputs, so the form and the state agree. */
  function paintForm(state: FilterState): void {
    const form = elements.form
    if (!form) return
    const query = form.querySelector<HTMLInputElement>('[data-filter="q"]')
    if (query) query.value = state.query
    if (elements.search) elements.search.value = state.query
    paintDrop('cycle', state)
    paintDrop('trust', state)
    paintDrop('funding', state)
    paintDrop('level', state)
    paintDrop('country', state)
    paintDrop('sort', state)
  }

  type DropName = 'cycle' | 'trust' | 'funding' | 'level' | 'country' | 'sort'

  function dropValues(state: FilterState, name: DropName): string[] {
    if (name === 'cycle') return state.cycles
    if (name === 'trust') return state.trust
    if (name === 'funding') return state.funding
    if (name === 'level') return state.levels
    if (name === 'country') return state.countries
    return [state.sort]
  }

  function dropLabel(name: DropName, values: string[]): string {
    if (name === 'sort') return SORT_LABELS[(values[0] ?? 'newest') as Sort]
    if (values.length === 0) {
      if (name === 'cycle') return 'Any cycle'
      if (name === 'trust') return 'Any trust'
      if (name === 'funding') return 'Any funding'
      if (name === 'level') return 'All levels'
      return 'All countries'
    }
    if (values.length === 1) return valueLabel(name, values[0]!)
    if (name === 'cycle') return `${values.length} cycles`
    if (name === 'trust') return `${values.length} trust levels`
    if (name === 'funding') return `${values.length} types`
    if (name === 'level') return `${values.length} levels`
    return `${values.length} countries`
  }

  function valueLabel(name: DropName, value: string): string {
    if (name === 'cycle') return CYCLE_LABELS[value as CycleFilter]
    if (name === 'trust') return TRUST_LABELS[value as TrustFilter]
    if (name === 'funding') return FUNDING_LABELS[value as Funding]
    if (name === 'level') return studyLevelLabel(value as StudyLevel)
    if (name === 'sort') return SORT_LABELS[value as Sort]
    return value
  }

  /** Sync one dropdown's label, pressed states, selected chips and hidden inputs. */
  function paintDrop(name: DropName, state: FilterState): void {
    const root = elements.form?.querySelector<HTMLElement>(`[data-drop-name="${name}"]`)
    if (!root) return
    const values = dropValues(state, name)
    const label = root.querySelector<HTMLElement>('[data-drop-label]')
    if (label) label.textContent = dropLabel(name, values)
    for (const option of root.querySelectorAll<HTMLElement>('[data-drop-value]')) {
      const selected = values.includes(option.dataset.dropValue ?? '')
      option.setAttribute('aria-pressed', selected ? 'true' : 'false')
    }
    const selectedBox = root.querySelector<HTMLElement>('[data-drop-selected]')
    if (selectedBox) {
      selectedBox.replaceChildren()
      // Sort always has a value, so it needs no removable chip.
      const removable = name === 'sort' ? [] : values
      for (const value of removable) {
        const chip = document.createElement('button')
        chip.type = 'button'
        chip.className = 'lp-drop__chip'
        chip.dataset.dropRemove = value
        chip.setAttribute('aria-label', `Remove ${valueLabel(name, value)}`)
        const text = document.createElement('span')
        text.textContent = valueLabel(name, value)
        const x = document.createElement('span')
        x.className = 'lp-drop__chip-x'
        x.setAttribute('aria-hidden', 'true')
        x.textContent = '×'
        chip.append(text, x)
        selectedBox.append(chip)
      }
      selectedBox.hidden = removable.length === 0
    }
    const hidden = root.querySelector<HTMLElement>('[data-drop-hidden]')
    if (hidden) {
      hidden.replaceChildren()
      for (const value of values) {
        const input = document.createElement('input')
        input.type = 'hidden'
        input.name = name
        input.value = value
        hidden.append(input)
      }
    }
  }

  function toggleDropValue(name: DropName, value: string): void {
    if (name === 'sort') {
      draft = { ...draft, sort: value as Sort }
    } else if (name === 'cycle') {
      draft = { ...draft, cycles: toggleValue(draft.cycles, value as CycleFilter) }
    } else if (name === 'trust') {
      draft = { ...draft, trust: toggleValue(draft.trust, value as TrustFilter) }
    } else if (name === 'country') {
      draft = { ...draft, countries: toggleValue(draft.countries, value) }
    } else if (name === 'level') {
      draft = { ...draft, levels: toggleValue(draft.levels, value as StudyLevel) }
    } else {
      draft = { ...draft, funding: toggleValue(draft.funding, value as Funding) }
    }
  }

  function closeDropMenus(except?: HTMLElement): void {
    if (!elements.form) return
    for (const menu of elements.form.querySelectorAll<HTMLElement>('[data-drop-menu]')) {
      if (menu === except) continue
      menu.hidden = true
      menu.closest('[data-drop-name]')?.querySelector('[data-drop-toggle]')?.setAttribute('aria-expanded', 'false')
    }
  }

  /** Float the open list beside its toggle, in a fixed-size scrollable window. */
  function positionDropMenu(menu: HTMLElement, toggle: HTMLElement): void {
    const rect = toggle.getBoundingClientRect()
    const maxH = Math.min(240, window.innerHeight - 24)
    menu.style.position = 'fixed'
    menu.style.width = `${rect.width}px`
    menu.style.left = `${rect.left}px`
    menu.style.top = `${rect.bottom + 6}px`
    menu.style.maxHeight = `${maxH}px`
    // Flip above the toggle when there is not enough room below.
    const height = menu.offsetHeight
    if (rect.bottom + 6 + height > window.innerHeight - 8) {
      menu.style.top = `${Math.max(8, rect.top - height - 6)}px`
    }
  }

  function repositionOpenDrop(): void {
    const menu = elements.form?.querySelector<HTMLElement>('[data-drop-menu]:not([hidden])')
    if (!menu) return
    const toggle = menu
      .closest('[data-drop-name]')
      ?.querySelector<HTMLElement>('[data-drop-toggle]')
    if (toggle) positionDropMenu(menu, toggle)
  }

  // --- counts --------------------------------------------------------------

  function paintSummary(): void {
    const total = filterIndex(entries, draft).length
    if (elements.summary) {
      elements.summary.textContent =
        total === 1 ? '1 scholarship' : `${total} scholarships`
    }
    if (elements.count) {
      const n = activeFilterCount(draft)
      elements.count.textContent = String(n)
      elements.count.hidden = n === 0
    }
    if (elements.trigger) {
      elements.trigger.toggleAttribute('data-active', activeFilterCount(draft) > 0)
    }
  }

  // --- chips ---------------------------------------------------------------

  interface Chip {
    label: string
    clear: (state: FilterState) => FilterState
  }

  function chipsFor(state: FilterState): Chip[] {
    const list: Chip[] = []
    for (const level of state.levels) {
      list.push({
        label: studyLevelLabel(level),
        clear: (s) => ({ ...s, levels: s.levels.filter((l) => l !== level) }),
      })
    }
    for (const country of state.countries) {
      list.push({
        label: country,
        clear: (s) => ({ ...s, countries: s.countries.filter((c) => c !== country) }),
      })
    }
    for (const cycle of state.cycles) {
      list.push({
        label: cycle.charAt(0).toUpperCase() + cycle.slice(1),
        clear: (s) => ({ ...s, cycles: s.cycles.filter((c) => c !== cycle) }),
      })
    }
    for (const tier of state.trust) {
      list.push({
        label: tier.charAt(0).toUpperCase() + tier.slice(1),
        clear: (s) => ({ ...s, trust: s.trust.filter((t) => t !== tier) }),
      })
    }
    for (const type of state.funding) {
      const label = FUNDING_LABELS[type]
      list.push({
        label,
        clear: (s) => ({ ...s, funding: s.funding.filter((f) => f !== type) }),
      })
    }
    return list
  }

  const FUNDING_LABELS: Record<Funding, string> = {
    fully: 'Fully funded',
    tuition: 'Tuition covered',
    stipend: 'Stipend',
    partial: 'Partial funding',
    unknown: 'Not confirmed',
  }

  const CYCLE_LABELS: Record<CycleFilter, string> = {
    open: 'Open',
    upcoming: 'Upcoming',
    closed: 'Closed',
  }

  const TRUST_LABELS: Record<TrustFilter, string> = {
    verified: 'Verified',
    unverified: 'Unverified',
  }

  const SORT_LABELS: Record<Sort, string> = {
    newest: 'Newly added first',
    deadline: 'Closest deadline',
    name: 'Name (A–Z)',
    'best-funded': 'Best funded',
  }

  function renderChips(): void {
    if (!elements.chips) return
    const list = chipsFor(applied)
    elements.chips.replaceChildren()
    for (const chip of list) {
      const li = document.createElement('li')
      li.className = 'active-filter'
      const remove = document.createElement('button')
      remove.type = 'button'
      remove.className = 'active-filter__remove'
      remove.setAttribute('aria-label', `Remove ${chip.label} filter`)
      const label = document.createElement('span')
      label.className = 'active-filter__label'
      label.textContent = chip.label
      const x = document.createElement('span')
      x.className = 'active-filter__x'
      x.setAttribute('aria-hidden', 'true')
      x.textContent = '×'
      remove.append(label, x)
      remove.addEventListener('click', () => {
        applied = chip.clear(applied)
        draft = applied
        page = 1
        paintForm(draft)
        commit()
      })
      li.append(remove)
      elements.chips.append(li)
    }
    elements.chips.hidden = list.length === 0
  }

  // --- render --------------------------------------------------------------

  function render(): void {
    const filtered = sortGrouped(filterIndex(entries, applied), applied.sort)
    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
    page = Math.min(Math.max(page, 1), totalPages)
    const visible = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

    const nodes: HTMLElement[] = []
    const pageCounts = new Map<string, number>()
    for (const entry of visible) {
      const group = feedGroup(entry)
      pageCounts.set(group, (pageCounts.get(group) ?? 0) + 1)
    }

    let currentGroup: string | null = null
    for (const entry of visible) {
      const card = cards.get(entry.programId)
      if (!card) continue
      const group = feedGroup(entry)
      if (group !== currentGroup) {
        const heading = headings.get(group)
        if (heading) {
          const count = heading.querySelector<HTMLElement>('[data-group-count]')
          if (count) count.textContent = String(pageCounts.get(group) ?? 0)
          nodes.push(heading)
        }
        currentGroup = group
      }
      nodes.push(card)
    }
    grid.replaceChildren(...nodes)
    paintEligibility(visible)

    if (elements.empty) elements.empty.hidden = filtered.length !== 0
    if (elements.pagination) {
      elements.pagination.hidden = totalPages <= 1
      const status = elements.pagination.querySelector<HTMLElement>('[data-testid="page-status"]')
      if (status) status.textContent = `Page ${page} of ${totalPages}`
      const prev = elements.pagination.querySelector<HTMLButtonElement>('[data-testid="prev-page"]')
      const next = elements.pagination.querySelector<HTMLButtonElement>('[data-testid="next-page"]')
      if (prev) prev.disabled = page <= 1
      if (next) next.disabled = page >= totalPages
    }
    paintStats(filtered)
    if (elements.resultsSummary) {
      const openCount = filtered.filter((e) => feedGroup(e) === 'open').length
      const noun =
        filtered.length > 0 && openCount === filtered.length ? 'open scholarships' : 'scholarships'
      elements.resultsSummary.textContent = `Showing ${visible.length} of ${filtered.length} ${noun}`
    }
    renderChips()
    syncUrl()
  }

  function paintEligibility(visible: ClientIndexEntry[]): void {
    for (const entry of visible) {
      const pill = cards.get(entry.programId)?.querySelector<HTMLElement>('[data-eligible-pill]')
      if (!pill) continue
      const level = applied.currentLevel
      pill.hidden = level === 'none' || !entry.likelyEligibleFor.includes(level)
    }
  }

  function paintStats(filtered: ClientIndexEntry[]): void {
    if (!elements.stats) return
    const set = (name: string, value: number) => {
      const node = elements.stats!.querySelector<HTMLElement>(`[data-stat="${name}"]`)
      if (node) node.textContent = String(value)
    }
    set('total', filtered.length)
    set('open', filtered.filter((e) => feedGroup(e) === 'open').length)
    set('upcoming', filtered.filter((e) => feedGroup(e) === 'upcoming').length)
    set('verified', filtered.filter((e) => e.verification === 'verified').length)
    set('unverified', filtered.filter((e) => e.verification === 'unverified').length)
  }

  function syncUrl(): void {
    const params = filtersToParams(applied)
    if (applied.currentLevel !== 'none' && !params.has('current')) {
      params.set('current', applied.currentLevel)
    }
    const url = new URL(window.location.href)
    url.search = params.toString()
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
  }

  // --- panel ---------------------------------------------------------------

  function openPanel(): void {
    if (!elements.panel || !elements.trigger) return
    draft = applied
    paintForm(draft)
    paintSummary()
    elements.panel.hidden = false
    if (elements.backdrop) elements.backdrop.hidden = false
    document.documentElement.classList.add('lp-modal-open')
    closeDropMenus()
    elements.trigger.setAttribute('aria-expanded', 'true')
    const first = elements.panel.querySelector<HTMLElement>('input, button')
    first?.focus({ preventScroll: true })
  }

  function closePanel(focus = true): void {
    if (!elements.panel || !elements.trigger) return
    elements.panel.hidden = true
    if (elements.backdrop) elements.backdrop.hidden = true
    document.documentElement.classList.remove('lp-modal-open')
    closeDropMenus()
    elements.trigger.setAttribute('aria-expanded', 'false')
    draft = applied
    if (focus) elements.trigger.focus({ preventScroll: true })
  }

  function commit(): void {
    applied = draft
    page = 1
    render()
  }

  elements.trigger?.addEventListener('click', () => {
    if (elements.panel?.hidden) openPanel()
    else closePanel()
  })

  elements.form?.addEventListener('change', (event) => {
    const target = event.target as HTMLElement
    if (target.matches('[data-country-find]')) return
    draft = readDraftFromForm()
    paintSummary()
  })

  elements.form?.addEventListener('input', (event) => {
    const target = event.target as HTMLElement
    if (!target.matches('[data-country-find]')) return
    const query = (target as HTMLInputElement).value.trim().toLowerCase()
    for (const option of elements.form!.querySelectorAll<HTMLElement>('[data-country-option]')) {
      const match = option.dataset.countryOption?.includes(query) ?? false
      option.hidden = query !== '' && !match
    }
  })

  elements.form?.addEventListener('click', (event) => {
    const target = event.target as HTMLElement
    const toggle = target.closest<HTMLElement>('[data-drop-toggle]')
    if (toggle) {
      const menu = toggle
        .closest('[data-drop-name]')
        ?.querySelector<HTMLElement>('[data-drop-menu]')
      if (!menu) return
      const willOpen = menu.hidden
      closeDropMenus()
      menu.hidden = !willOpen
      toggle.setAttribute('aria-expanded', willOpen ? 'true' : 'false')
      if (willOpen) positionDropMenu(menu, toggle)
      return
    }
    const remove = target.closest<HTMLElement>('[data-drop-remove]')
    if (remove) {
      const name = remove
        .closest('[data-drop-name]')
        ?.getAttribute('data-drop-name') as DropName | null
      if (!name) return
      toggleDropValue(name, remove.dataset.dropRemove ?? '')
      paintDrop(name, draft)
      paintSummary()
      return
    }
    const option = target.closest<HTMLElement>('[data-drop-value]')
    if (option) {
      const name = option
        .closest('[data-drop-name]')
        ?.getAttribute('data-drop-name') as DropName | null
      if (!name) return
      toggleDropValue(name, option.dataset.dropValue ?? '')
      paintDrop(name, draft)
      paintSummary()
      // Sort is a single choice, so choosing one finishes the interaction.
      if (name === 'sort') {
        const root = option.closest<HTMLElement>('[data-drop-name]')
        const menu = root?.querySelector<HTMLElement>('[data-drop-menu]')
        if (menu) menu.hidden = true
        root?.querySelector('[data-drop-toggle]')?.setAttribute('aria-expanded', 'false')
      }
    }
  })

  // A click outside an open dropdown closes it, without closing the panel.
  document.addEventListener('click', (event) => {
    const target = event.target as Node
    for (const menu of elements.form?.querySelectorAll<HTMLElement>('[data-drop-menu]') ?? []) {
      if (menu.hidden) continue
      const root = menu.closest('[data-drop-name]')
      if (root && !root.contains(target)) {
        menu.hidden = true
        root.querySelector('[data-drop-toggle]')?.setAttribute('aria-expanded', 'false')
      }
    }
  })

  elements.form?.addEventListener('submit', (event) => {
    event.preventDefault()
    draft = readDraftFromForm()
    commit()
    closePanel()
  })

  // The search field lives outside the filter form, so it filters live.
  elements.search?.addEventListener('input', () => {
    applied = { ...applied, query: elements.search!.value }
    draft = applied
    page = 1
    render()
  })

  elements.search?.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    document.getElementById('listing-grid')?.scrollIntoView({
      block: 'start',
      behavior: reduceMotion ? 'auto' : 'smooth',
    })
  })

  document.querySelector<HTMLButtonElement>('[data-find-submit]')?.addEventListener('click', () => {
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    document.getElementById('listing-grid')?.scrollIntoView({
      block: 'start',
      behavior: reduceMotion ? 'auto' : 'smooth',
    })
  })

  elements.reset?.addEventListener('click', () => {
    draft = { ...EMPTY_FILTERS, currentLevel: applied.currentLevel }
    paintForm(draft)
    paintSummary()
  })

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return
    if (elements.panel && !elements.panel.hidden) closePanel()
  })

  document.addEventListener('click', (event) => {
    if (!elements.panel || elements.panel.hidden) return
    const target = event.target as Node
    if (elements.panel.contains(target) || elements.trigger?.contains(target)) return
    closePanel(false)
  })

  elements.pagination
    ?.querySelector<HTMLButtonElement>('[data-testid="prev-page"]')
    ?.addEventListener('click', () => {
      page -= 1
      render()
      document.getElementById('scholarships')?.scrollIntoView({ block: 'start' })
    })

  elements.pagination
    ?.querySelector<HTMLButtonElement>('[data-testid="next-page"]')
    ?.addEventListener('click', () => {
      page += 1
      render()
      document.getElementById('scholarships')?.scrollIntoView({ block: 'start' })
    })

  // The search field is the page's primary action: it brings results into view.
  document.querySelector<HTMLFormElement>('[data-search-form]')?.addEventListener('submit', () => {
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    document.getElementById('listing-grid')?.scrollIntoView({
      block: 'start',
      behavior: reduceMotion ? 'auto' : 'smooth',
    })
  })

  window.addEventListener('popstate', () => {
    applied = initialState()
    draft = applied
    page = 1
    paintForm(draft)
    render()
  })

  // The compact pill menus are gone with the pill row.
  void knownCountries

  window.addEventListener('resize', repositionOpenDrop)
  elements.panel?.addEventListener('scroll', repositionOpenDrop, { passive: true })

  paintForm(applied)
  render()
}