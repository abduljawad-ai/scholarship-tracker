// Client behaviour for the v2 directory.
//
// Every card is already in the DOM. This script only narrows, sorts and saves
// them, so the directory still reads with JavaScript disabled.
import { loadTracker, removeEntry, saveTracker, upsertEntry } from '../lib/tracker'

type FacetName = 'cycle' | 'trust' | 'level' | 'funding' | 'country'

const RAW_LEVEL_GROUPS: Record<string, string> = {
  'grade-1': 'grade-1-5',
  'grade-2': 'grade-1-5',
  'grade-3': 'grade-1-5',
  'grade-4': 'grade-1-5',
  'grade-5': 'grade-1-5',
  'grade-6': 'grade-6-8',
  'grade-7': 'grade-6-8',
  'grade-8': 'grade-6-8',
  matric: 'matric-inter',
  intermediate: 'matric-inter',
  bachelor: 'bachelors',
  master: 'masters-phd',
  phd: 'masters-phd',
}

function groupFor(value: string): string {
  return RAW_LEVEL_GROUPS[value] ?? value
}

function init(): void {
  const grid = document.getElementById('listing-grid')
  const panel = document.querySelector<HTMLElement>('[data-filter-panel]')
  const openButton = document.querySelector<HTMLButtonElement>('[data-filter-open]')
  const applyButton = document.querySelector<HTMLButtonElement>('[data-filter-apply]')
  const resetButtons = document.querySelectorAll<HTMLButtonElement>(
    '[data-filter-reset], [data-filter-reset-empty]',
  )
  const search = document.getElementById('hero-search-input') as HTMLInputElement | null
  const level = document.getElementById('hero-level-select') as HTMLSelectElement | null
  const sort = document.getElementById('filter-sort') as HTMLSelectElement | null
  const countryFind = document.getElementById('country-filter-input') as HTMLInputElement | null
  const summary = document.querySelector<HTMLElement>('[data-filter-summary]')
  const countBadge = document.querySelector<HTMLElement>('[data-filter-count]')
  const empty = document.getElementById('listings-empty')

  if (!grid || !panel || !openButton || !applyButton || !search || !level || !sort) return

  const cards = Array.from(grid.querySelectorAll<HTMLElement>('article[data-provider-card]'))
  const facets = Array.from(panel.querySelectorAll<HTMLInputElement>('input[data-facet]'))
  let tracker = loadTracker()

  // --- saved applications --------------------------------------------------

  function isSaved(programId: string): boolean {
    return tracker.entries.some((entry) => entry.programId === programId)
  }

  function paintSaved(): void {
    for (const button of document.querySelectorAll<HTMLButtonElement>('[data-save-id]')) {
      const id = button.dataset.saveId
      if (!id) continue
      const saved = isSaved(id)
      button.setAttribute('aria-pressed', String(saved))
      button.classList.toggle('text-light-primary', saved)
      button.classList.toggle('text-light-on-surface-variant', !saved)
      const use = button.querySelector('use')
      if (use) use.setAttribute('href', saved ? '#i-bookmark-filled' : '#i-bookmark')
    }
    const navCount = document.getElementById('nav-saved-count')
    if (navCount) {
      const unique = new Set(tracker.entries.map((entry) => entry.programId))
      navCount.textContent = String(unique.size)
      navCount.hidden = unique.size === 0
    }
  }

  document.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-save-id]')
    if (!button) return
    const programId = button.dataset.saveId
    const cycleId = button.dataset.cycleId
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
    paintSaved()
  })

  // --- countdown -----------------------------------------------------------

  function daysUntil(iso: string): number {
    const target = new Date(iso + 'T00:00:00Z').getTime()
    const now = new Date()
    const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
    return Math.round((target - today) / 86_400_000)
  }

  function paintCountdowns(): void {
    for (const card of cards) {
      const iso = card.dataset.deadline
      const note = card.querySelector<HTMLElement>('[data-countdown-note]')
      if (!iso || !note) continue
      const state = card.dataset.deadlineState
      const days = daysUntil(iso)
      if (state === 'upcoming') {
        note.textContent = days <= 0 ? 'Opens today' : `${days} ${days === 1 ? 'day' : 'days'} to opening`
        note.className = 'pl-3.5 text-light-on-surface-variant'
      } else if (state === 'open') {
        note.textContent =
          days < 0 ? 'Past the deadline' : days === 0 ? 'Due today' : `${days} ${days === 1 ? 'day' : 'days'} left`
        note.className = `pl-3.5 ${days < 0 ? 'text-light-error' : 'text-light-primary'}`
      }
    }
  }

  // --- chips ---------------------------------------------------------------

  document.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-chip-more]')
    if (!button) return
    const container = button.closest<HTMLElement>('.eligibility-chips')
    if (!container) return
    const expanded = button.getAttribute('aria-expanded') === 'true'
    for (const chip of container.querySelectorAll<HTMLElement>('[data-chip-extra]')) {
      chip.hidden = expanded
    }
    button.setAttribute('aria-expanded', String(!expanded))
    button.textContent = expanded ? `+${container.querySelectorAll('[data-chip-extra]').length}` : 'Less'
  })

  // --- filters -------------------------------------------------------------

  function checked(name: FacetName): string[] {
    return facets
      .filter((input) => input.dataset.facet === name && input.checked)
      .map((input) => input.value)
  }

  function setChecked(name: FacetName, values: string[]): void {
    const wanted = new Set(values.map(groupFor))
    for (const input of facets) {
      if (input.dataset.facet !== name) continue
      input.checked = wanted.has(input.value)
    }
  }

  function readUrl(): URLSearchParams {
    return new URLSearchParams(window.location.search)
  }

  function applyUrlState(): void {
    const params = readUrl()
    search!.value = params.get('q') ?? params.get('query') ?? ''
    level!.value = params.get('level') ? groupFor(params.get('level')!) : ''
    sort!.value = params.get('sort') ?? 'added'
    setChecked('cycle', params.getAll('cycle'))
    setChecked('trust', params.getAll('trust'))
    setChecked('level', params.getAll('level'))
    setChecked('funding', params.getAll('funding'))
    setChecked('country', params.getAll('country'))
  }

  function writeUrl(): void {
    const params = new URLSearchParams()
    if (search!.value.trim() !== '') params.set('q', search!.value.trim())
    if (level!.value !== '') params.set('level', level!.value)
    if (sort!.value !== 'added') params.set('sort', sort!.value)
    for (const name of ['cycle', 'trust', 'level', 'funding', 'country'] as const) {
      for (const value of checked(name)) params.append(name, value)
    }
    const url = new URL(window.location.href)
    url.search = params.toString()
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
  }

  function setStat(name: string, value: number): void {
    const node = document.querySelector<HTMLElement>(`[data-stat="${name}"]`)
    if (node) node.textContent = String(value)
  }

  function render(): void {
    const query = search!.value.trim().toLowerCase()
    const chosenLevel = level!.value
    const active = {
      cycle: checked('cycle'),
      trust: checked('trust'),
      level: checked('level').map(groupFor),
      funding: checked('funding'),
      country: checked('country'),
    }

    let visible = 0
    const counts = { open: 0, upcoming: 0, closed: 0, verified: 0 }
    for (const card of cards) {
      const state = card.dataset.cycle ?? ''
      const trust = card.dataset.trust ?? ''
      const groups = (card.dataset.levelGroups ?? '').split(' ').filter(Boolean)
      const funding = card.dataset.funding ?? ''
      const country = card.dataset.country ?? ''
      const matches =
        (active.cycle.length === 0 || active.cycle.includes(state)) &&
        (active.trust.length === 0 || active.trust.includes(trust)) &&
        (active.level.length === 0 || groups.some((group) => active.level.includes(group))) &&
        (active.funding.length === 0 || active.funding.includes(funding)) &&
        (active.country.length === 0 || active.country.includes(country)) &&
        (chosenLevel === '' || groups.includes(chosenLevel)) &&
        (query === '' || (card.textContent ?? '').toLowerCase().includes(query))
      card.hidden = !matches
      if (!matches) continue
      visible += 1
      if (state === 'open') counts.open += 1
      if (state === 'upcoming') counts.upcoming += 1
      if (state === 'closed') counts.closed += 1
      if (trust === 'verified') counts.verified += 1
    }

    const sortBy = sort!.value
    const ordered = cards.slice().sort((a, b) => {
      if (sortBy === 'deadline') {
        const aDate = a.dataset.deadline || '9999-12-31'
        const bDate = b.dataset.deadline || '9999-12-31'
        return aDate.localeCompare(bDate) || (a.dataset.name ?? '').localeCompare(b.dataset.name ?? '')
      }
      if (sortBy === 'name') return (a.dataset.name ?? '').localeCompare(b.dataset.name ?? '')
      if (sortBy === 'funding') {
        return Number(a.dataset.fundingRank) - Number(b.dataset.fundingRank)
      }
      return Number(b.dataset.added) - Number(a.dataset.added)
    })
    for (const card of ordered) grid!.append(card)

    const activeCount = Object.values(active).reduce((sum, list) => sum + list.length, 0)
    if (countBadge) {
      countBadge.textContent = String(activeCount)
      countBadge.hidden = activeCount === 0
    }
    if (summary) {
      summary.textContent = `${visible} ${visible === 1 ? 'scholarship' : 'scholarships'}`
    }
    if (empty) {
      empty.hidden = visible !== 0
      empty.classList.toggle('flex', visible === 0)
    }
    setStat('total', visible)
    setStat('open', counts.open)
    setStat('upcoming', counts.upcoming)
    setStat('closed', counts.closed)
    setStat('verified', counts.verified)
    setStat('unverified', visible - counts.verified)
    writeUrl()
  }

  function clearAll(): void {
    search!.value = ''
    level!.value = ''
    sort!.value = 'added'
    for (const input of facets) input.checked = false
    if (countryFind) countryFind.value = ''
    for (const option of panel!.querySelectorAll<HTMLElement>('[data-country-option]')) {
      option.hidden = false
    }
  }

  function openPanel(): void {
    panel!.hidden = false
    panel!.classList.add('flex')
    openButton!.setAttribute('aria-expanded', 'true')
    panel!.querySelector<HTMLElement>('input, button')?.focus({ preventScroll: true })
  }

  function closePanel(): void {
    panel!.hidden = true
    panel!.classList.remove('flex')
    openButton!.setAttribute('aria-expanded', 'false')
  }

  openButton.addEventListener('click', () => {
    if (panel.hidden) openPanel()
    else closePanel()
  })

  applyButton.addEventListener('click', () => {
    render()
    closePanel()
  })

  for (const reset of resetButtons) {
    reset.addEventListener('click', () => {
      clearAll()
      render()
      closePanel()
    })
  }

  for (const input of facets) input.addEventListener('change', render)
  search.addEventListener('input', render)
  level.addEventListener('change', render)
  sort.addEventListener('change', render)

  countryFind?.addEventListener('input', () => {
    const query = countryFind.value.trim().toLowerCase()
    for (const option of panel.querySelectorAll<HTMLElement>('[data-country-option]')) {
      const name = option.dataset.countryOption ?? ''
      option.hidden = query !== '' && !name.includes(query)
    }
  })

  document.addEventListener('click', (event) => {
    if (panel.hidden) return
    const target = event.target as Node
    if (panel.contains(target) || openButton.contains(target)) return
    closePanel()
  })

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !panel.hidden) closePanel()
  })

  document.getElementById('hero-search-form')?.addEventListener('submit', (event) => {
    event.preventDefault()
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    grid.scrollIntoView({ block: 'start', behavior: reduceMotion ? 'auto' : 'smooth' })
  })

  window.addEventListener('popstate', () => {
    applyUrlState()
    render()
  })

  applyUrlState()
  paintSaved()
  paintCountdowns()
  render()
}

init()
