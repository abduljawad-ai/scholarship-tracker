// The site lives at https://scholarships.is-a.dev on GitHub Pages. The older
// hostnames still point at this Worker: the workers.dev address that replaced
// pages.dev, and the pages.dev link itself, which was shared with officials,
// universities and schools before the move.
//
// Every request gets one permanent redirect to the canonical origin. Nothing is
// served from here, which is what keeps an old address from becoming a second
// copy of the site in search results.
const CANONICAL = 'https://scholarships.is-a.dev'

export default {
  fetch(request: Request): Response {
    const url = new URL(request.url)
    return Response.redirect(`${CANONICAL}${url.pathname}${url.search}`, 301)
  },
}