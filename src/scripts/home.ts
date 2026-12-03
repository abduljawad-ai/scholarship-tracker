// Client entry for the home feed and the archive.
//
// The filter architecture lives in ./filter-panel: one multi-select panel with
// a staged draft and an Apply button. This module only boots it and keeps the
// phone search placeholder in step with the viewport.
import { initHome } from './filter-panel'

function init(): void {
  const search = document.querySelector<HTMLInputElement>('[data-home-search]')
  const phone = window.matchMedia('(max-width: 699px)')

  if (search) {
    const wide = search.getAttribute('data-wide-placeholder') ?? search.getAttribute('placeholder') ?? ''
    const syncPlaceholder = (): void => {
      search.placeholder = phone.matches ? 'Search scholarships...' : wide
    }
    syncPlaceholder()
    if (phone.addEventListener) phone.addEventListener('change', syncPlaceholder)
  }

  // The search field is the page's primary action: never a dead click.
  document.querySelector<HTMLFormElement>('[data-search-form]')?.addEventListener('submit', (event) => {
    event.preventDefault()
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    document.getElementById('listing-grid')?.scrollIntoView({
      block: 'start',
      behavior: reduceMotion ? 'auto' : 'smooth',
    })
  })

  initHome()

  // The first pass is done: retire the skeleton and show the real feed.
  document.documentElement.classList.add('lp-ready')
}

init()