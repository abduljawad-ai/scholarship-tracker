// Keeps a card's chips on a single line.
//
// A card lists funded levels and the funding type as chips. On a phone that row
// wraps to a second line and pushes the deadline down. This clamps it: whatever
// does not fit is replaced by a "+N" chip that reveals the rest when pressed.
//
// Without JavaScript the chips simply wrap, so nothing is ever hidden from a
// reader whose browser does not run scripts.

const GAP = 6

function chips(list: HTMLElement): HTMLElement[] {
  return [...list.querySelectorAll<HTMLElement>('.lp-tag--level, .lp-tag--funding')]
}

function clamp(list: HTMLElement): void {
  if (list.dataset.expanded === 'true') return

  const more = list.querySelector<HTMLElement>('.lp-card__tags-more')
  const button = more?.querySelector<HTMLButtonElement>('.lp-tag--more')
  const count = more?.querySelector<HTMLElement>('[data-tags-more-count]')
  if (!more || !button || !count) return

  const items = chips(list)
  if (items.length === 0) return

  for (const item of items) item.hidden = false
  more.hidden = true

  // A card that is filtered out has no width to measure against.
  const available = list.clientWidth
  if (available === 0) return

  // Reserve the room the "+N" chip will need before deciding what fits.
  more.hidden = false
  const reserve = more.getBoundingClientRect().width + GAP
  more.hidden = true

  let used = 0
  let hidden = 0
  for (let index = 0; index < items.length; index += 1) {
    const width = items[index]!.getBoundingClientRect().width + (index === 0 ? 0 : GAP)
    if (used + width + reserve > available + 0.5) {
      hidden = items.length - index
      break
    }
    used += width
  }

  if (hidden === 0) return

  for (let index = items.length - hidden; index < items.length; index += 1) {
    items[index]!.hidden = true
  }
  count.textContent = `+${hidden}`
  button.setAttribute('aria-label', `Show ${hidden} more scholarship detail${hidden === 1 ? '' : 's'}`)
  more.hidden = false
}

function expand(list: HTMLElement): void {
  list.dataset.expanded = 'true'
  for (const item of chips(list)) item.hidden = false
  const more = list.querySelector<HTMLElement>('.lp-card__tags-more')
  if (more) more.hidden = true
}

export function initCardTags(): void {
  const lists = [...document.querySelectorAll<HTMLElement>('.lp-card__tags')]
  if (lists.length === 0) return

  for (const list of lists) {
    list.querySelector<HTMLButtonElement>('.lp-tag--more')?.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      expand(list)
    })

    clamp(list)

    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(() => clamp(list)).observe(list)
    }
  }
}
