// Client filter for the v2 providers directory. The full list is already in the
// DOM, so the page reads without JavaScript and this only narrows it.
type ProviderFilter = 'all' | 'pakistan' | 'international' | 'verified'

function init(): void {
  const search = document.querySelector<HTMLInputElement>('[data-provider-search]')
  const grid = document.querySelector<HTMLElement>('[data-provider-grid]')
  const summary = document.querySelector<HTMLElement>('[data-provider-summary]')
  const empty = document.querySelector<HTMLElement>('[data-provider-empty]')
  if (!search || !grid || !summary) return

  const cards = Array.from(grid.querySelectorAll<HTMLElement>('[data-provider-card]'))
  const total = cards.length
  let filter: ProviderFilter = 'all'

  function matchesFilter(card: HTMLElement): boolean {
    switch (filter) {
      case 'pakistan':
        return card.dataset.providerCountry === 'pakistan'
      case 'international':
        return card.dataset.providerCountry === 'international'
      case 'verified':
        return card.dataset.providerVerified === 'true'
      default:
        return true
    }
  }

  function render(): void {
    const query = search!.value.trim().toLowerCase()
    let visible = 0
    for (const card of cards) {
      const haystack = `${card.dataset.providerName ?? ''} ${card.dataset.providerMeta ?? ''}`
      const matches =
        matchesFilter(card) && (query === '' || haystack.includes(query))
      card.hidden = !matches
      if (matches) visible += 1
    }
    summary!.textContent = `${visible} ${visible === 1 ? 'provider' : 'providers'}`
    if (visible === 0) summary!.textContent = `0 of ${total} providers`
    if (empty) empty.hidden = visible !== 0
  }

  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-provider-filter]')) {
    button.addEventListener('click', () => {
      const value = button.dataset.providerFilter
      if (value !== 'all' && value !== 'pakistan' && value !== 'international' && value !== 'verified') {
        return
      }
      filter = value
      for (const item of document.querySelectorAll<HTMLButtonElement>('[data-provider-filter]')) {
        const isActive = item.dataset.providerFilter === value
        item.classList.toggle('is-active', isActive)
        item.setAttribute('aria-pressed', String(isActive))
      }
      render()
    })
  }

  search.addEventListener('input', render)
  render()
}

init()
