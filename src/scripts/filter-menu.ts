// Compact popup listboxes for the home filter pills.
//
// The native <select> stays in the form and remains the no-JS fallback, but
// the platform picker is a tall full-screen list on phones. With JavaScript
// each pill opens its own small, height-capped, scrollable panel instead.

type FilterMenu = {
  close: (focus?: boolean) => void
}

let activeMenu: FilterMenu | null = null

function enhance(select: HTMLSelectElement): void {
  const filter = select.closest<HTMLElement>('.lp-filter')!
  if (!filter) return

  const label = filter.querySelector<HTMLElement>('[data-select-label]')
  const menu = document.createElement('div')
  menu.className = 'lp-filter__menu'
  menu.id = `${select.id || 'filter'}-menu`
  menu.setAttribute('role', 'listbox')
  menu.tabIndex = -1
  menu.hidden = true
  // Fixed positioning must be relative to the viewport. Appending to body keeps
  // it out of any transformed/clipped ancestor (a hover lift on the pill would
  // otherwise turn the menu into an absolutely positioned panel).
  document.body.append(menu)

  const options = [...select.options].map((option) => {
    const item = document.createElement('button')
    item.type = 'button'
    item.className = 'lp-filter__option'
    item.setAttribute('role', 'option')
    item.dataset.value = option.value
    item.textContent = option.textContent
    item.tabIndex = -1
    item.addEventListener('click', () => choose(option.value))
    menu.append(item)
    return item
  })

  filter.setAttribute('role', 'button')
  filter.tabIndex = 0
  filter.setAttribute('aria-haspopup', 'listbox')
  filter.setAttribute('aria-expanded', 'false')
  filter.setAttribute('aria-controls', menu.id)
  // The accessible name is the filter name plus the live value span. Using
  // aria-labelledby (not a fixed aria-label) keeps it correct when home.ts
  // swaps the visible value on phone layouts.
  const name = filter.dataset.shortLabel || select.labels?.[0]?.textContent?.trim() || 'Filter'
  const nameEl = document.createElement('span')
  nameEl.className = 'sr-only'
  nameEl.id = `${menu.id}-name`
  nameEl.textContent = name
  filter.prepend(nameEl)
  if (label && !label.id) label.id = `${menu.id}-value`
  filter.setAttribute('aria-labelledby', label ? `${nameEl.id} ${label.id}` : nameEl.id)
  // The native select is the no-JS fallback and still carries the form value,
  // but it must not live inside the role=button trigger: nested interactive
  // controls are invalid and get focusable despite aria-hidden. Move it (and
  // its label) beside the trigger and hide it accessibly.
  const nativeLabel = filter.querySelector<HTMLLabelElement>(`label[for="${select.id}"]`)
  filter.insertAdjacentElement('afterend', select)
  select.classList.add('sr-only')
  if (nativeLabel) select.insertAdjacentElement('afterend', nativeLabel)
  select.tabIndex = -1
  select.setAttribute('aria-hidden', 'true')
  select.style.pointerEvents = 'none'

  function syncSelection(): void {
    for (const item of options) {
      item.setAttribute('aria-selected', item.dataset.value === select.value ? 'true' : 'false')
    }
  }

  function position(): void {
    const rect = filter.getBoundingClientRect()
    const margin = 12
    const phone = window.matchMedia('(max-width: 699px)').matches
    const width = phone
      ? window.innerWidth - margin * 2
      : Math.min(Math.max(rect.width, 240), window.innerWidth - margin * 2)
    const left = phone
      ? margin
      : Math.min(Math.max(margin, rect.left), window.innerWidth - width - margin)

    const below = window.innerHeight - rect.bottom - margin
    const above = rect.top - margin
    const openUp = below < 220 && above > below
    const space = Math.max(openUp ? above : below, 160)
    const height = Math.min(260, space)
    const top = openUp ? rect.top - height - 8 : rect.bottom + 8

    menu.style.top = `${Math.round(top)}px`
    menu.style.left = `${Math.round(left)}px`
    menu.style.width = `${Math.round(width)}px`
    menu.style.maxHeight = `${Math.round(height)}px`
  }

  let open = false

  function close(focus = true): void {
    if (!open) return
    open = false
    menu.hidden = true
    filter.setAttribute('aria-expanded', 'false')
    if (activeMenu?.close === close) activeMenu = null
    if (focus) filter.focus()
  }

  /** Focus without letting the browser scroll the page to the fixed menu; only
   * the menu itself may scroll. Without preventScroll a click on a pill can
   * jump the document on some browsers. */
  function focusOption(item: HTMLElement): void {
    item.focus({ preventScroll: true })
    const top = item.offsetTop
    const bottom = top + item.offsetHeight
    if (top < menu.scrollTop) {
      menu.scrollTop = top - 6
    } else if (bottom > menu.scrollTop + menu.clientHeight) {
      menu.scrollTop = bottom - menu.clientHeight + 6
    }
  }

  function openMenu(): void {
    if (open) return
    activeMenu?.close(false)
    syncSelection()
    open = true
    menu.hidden = false
    filter.setAttribute('aria-expanded', 'true')
    activeMenu = { close }
    position()
    const selected = options.find((item) => item.dataset.value === select.value) ?? options[0]
    if (selected) focusOption(selected)
  }

  function choose(value: string): void {
    if (select.value !== value) {
      select.value = value
      select.dispatchEvent(new Event('change', { bubbles: true }))
    }
    syncSelection()
    close()
  }

  function moveFocus(step: number): void {
    const index = options.indexOf(document.activeElement as (typeof options)[number])
    const next = Math.min(Math.max(index + step, 0), options.length - 1)
    const target = options[next]
    if (target) focusOption(target)
  }

  filter.addEventListener('click', (event) => {
    if ((event.target as Element).closest('.lp-filter__menu')) return
    event.preventDefault()
    if (open) close()
    else openMenu()
  })

  filter.addEventListener('keydown', (event) => {
    if (event.target !== filter) return
    if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown') {
      event.preventDefault()
      openMenu()
    }
  })

  menu.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      moveFocus(1)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      moveFocus(-1)
    } else if (event.key === 'Home') {
      event.preventDefault()
      const first = options[0]
      if (first) focusOption(first)
    } else if (event.key === 'End') {
      event.preventDefault()
      const last = options.at(-1)
      if (last) focusOption(last)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      close()
    } else if (event.key === 'Tab') {
      close(false)
    }
  })

  document.addEventListener('click', (event) => {
    const target = event.target as Node
    if (open && !filter.contains(target) && !menu.contains(target)) close(false)
  })

  window.addEventListener('resize', () => {
    if (open) position()
  })

  window.addEventListener(
    'scroll',
    () => {
      if (open) position()
    },
    { passive: true },
  )

  // Programmatic state changes (URL, history, clear buttons) update the
  // native select without firing change, so refresh on every open as well.
  select.addEventListener('change', syncSelection)
  syncSelection()
}

export function initFilterMenus(root: ParentNode = document): void {
  for (const select of root.querySelectorAll<HTMLSelectElement>('.lp-filter select')) {
    enhance(select)
  }
}
