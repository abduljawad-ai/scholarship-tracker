// Client filter for the v2 providers directory. The full list is already in the
// DOM, so the page reads without JavaScript and this only narrows it.
function init(): void {
  const search = document.querySelector<HTMLInputElement>('[data-provider-search]')
  const grid = document.querySelector<HTMLElement>('[data-provider-grid]')
  const summary = document.querySelector<HTMLElement>('[data-provider-summary]')
  const empty = document.querySelector<HTMLElement>('[data-provider-empty]')
  if (!search || !grid || !summary) return

  const cards = Array.from(grid.querySelectorAll<HTMLElement>('[data-provider-card]'))
  const total = cards.length

  function render(): void {
    const query = search!.value.trim().toLowerCase()
    let visible = 0
    for (const card of cards) {
      const haystack = `${card.dataset.providerName ?? ''} ${card.dataset.providerMeta ?? ''}`
      const matches = query === '' || haystack.includes(query)
      card.hidden = !matches
      if (matches) visible += 1
    }
    summary!.textContent = `${visible} ${visible === 1 ? 'provider' : 'providers'}`
    if (empty) empty.hidden = visible !== 0
    if (visible === 0) summary!.textContent = `0 of ${total} providers`
  }

  search.addEventListener('input', render)
  render()
}

init()
