// Stable front door. Every request gets one permanent redirect to the host
// that currently serves the site. When the running host changes, only the
// CANONICAL value below moves; shared links keep working.
const CANONICAL = 'https://scholarships-pk.jawadabdul786110.workers.dev'

export default {
  fetch(request: Request): Response {
    const url = new URL(request.url)
    return Response.redirect(`${CANONICAL}${url.pathname}${url.search}`, 301)
  },
}
