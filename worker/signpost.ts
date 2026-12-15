// Signpost at the old address.
//
// `scholarships-pk.<account>.workers.dev` used to serve a hand-deployed copy of
// the site. It was deleted on 2026-12-15 because it had gone stale, but the
// address lives in old bookmarks, in share cards, and in copies of the door
// page that a browser still has cached. Anyone arriving there saw Cloudflare's
// "there is nothing here yet" page.
//
// This Worker does not serve the site. It forwards to the front door, which
// picks a live copy for the reader's network. Nothing is cached here, so a
// later change to that address takes effect at once.

const DOOR = "https://scholarships-pk.github.io/"

export default {
  fetch(request: Request): Response {
    // A temporary redirect: the door may move again, and a permanent one would
    // be remembered by every browser that ever saw it.
    return new Response(null, {
      status: 302,
      headers: {
        location: DOOR,
        "cache-control": "no-store",
        "referrer-policy": "no-referrer",
        "x-robots-tag": "noindex",
      },
    })
  },
}
