// The complete icon vocabulary. Every icon is an inline SVG path drawn on a
// 24-unit grid with a 1.75 stroke, so no icon font, sprite request or emoji is
// needed. Components pass a name; `Icon.astro` owns the markup.
export const ICON_NAMES = [
  "search",
  "sliders",
  "calendar",
  "check",
  "check-circle",
  "wallet",
  "document",
  "pin",
  "info",
  "source",
  "external",
  "arrow-right",
  "bookmark",
  "bookmark-filled",
  "share",
  "download",
  "shield",
  "clock",
  "grid",
  "list",
  "chevron-left",
  "chevron-right",
  "chevron-down",
  "close",
  "building",
  "globe",
  "layers",
] as const

export type IconName = (typeof ICON_NAMES)[number]

export const ICON_PATHS: Record<IconName, string> = {
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM20 20l-4-4",
  sliders: "M4 7h9M17 7h3M4 17h3M11 17h9M15 4v6M7 14v6",
  calendar:
    "M5 6h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1ZM4 10h16M8 3v4M16 3v4",
  check: "M4.5 12.5 9.5 17.5 19.5 6.5",
  "check-circle": "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM8 12.2l2.8 2.8L16 9.4",
  wallet:
    "M4 7.5A2.5 2.5 0 0 1 6.5 5H18a1 1 0 0 1 1 1v2M4 7.5V18a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V9a1 1 0 0 0-1-1H6.5M16 13.5h.01",
  document:
    "M6 3h7l5 5v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM13 3v5h5M8.5 13h7M8.5 17h4.5",
  pin: "M12 21s6.5-5.6 6.5-10.2A6.5 6.5 0 0 0 5.5 10.8C5.5 15.4 12 21 12 21ZM12 12a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4Z",
  info: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 11v5.5M12 7.6h.01",
  source:
    "M4 5.5h7v14H4a1 1 0 0 1-1-1v-12a1 1 0 0 1 1-1ZM11 5.5h7a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-7M6.5 9h2M6.5 12h2M14 9h2M14 12h2",
  external: "M14 4h6v6M20 4l-8.5 8.5M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
  "arrow-right": "M4 12h15M13 5.5 19.5 12 13 18.5",
  bookmark: "M7 3.5h10a1 1 0 0 1 1 1V21l-6-3.6L6 21V4.5a1 1 0 0 1 1-1Z",
  "bookmark-filled": "M7 3.5h10a1 1 0 0 1 1 1V21l-6-3.6L6 21V4.5a1 1 0 0 1 1-1Z",
  share:
    "M17 3a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5ZM7 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5ZM17 16a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5ZM9.2 11.2l5.6-2.6M9.2 12.8l5.6 2.6",
  download: "M12 4v10M8 10.5l4 4 4-4M5 19.5h14",
  shield: "M12 3 5 6v5.5c0 4.3 2.9 7.9 7 9.5 4.1-1.6 7-5.2 7-9.5V6l-7-3ZM8.8 11.8l2.3 2.3 4.1-4.3",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 7.5V12l3 1.8",
  grid: "M4.5 4.5h6v6h-6zM13.5 4.5h6v6h-6zM4.5 13.5h6v6h-6zM13.5 13.5h6v6h-6z",
  list: "M8.5 6.5h11M8.5 12h11M8.5 17.5h11M4.6 6.5h.01M4.6 12h.01M4.6 17.5h.01",
  "chevron-left": "M14.5 5.5 8 12l6.5 6.5",
  "chevron-right": "M9.5 5.5 16 12l-6.5 6.5",
  "chevron-down": "M6 9.5 12 15.5 18 9.5",
  close: "M6 6l12 12M18 6 6 18",
  building:
    "M4 20.5h16M6 20.5V5.5a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v15M14 10h3.5a1 1 0 0 1 1 1v9.5M9 8.5h2M9 12h2M9 15.5h2",
  globe:
    "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3 12h18M12 3c2.4 2.5 3.6 5.5 3.6 9s-1.2 6.5-3.6 9c-2.4-2.5-3.6-5.5-3.6-9S9.6 5.5 12 3ZM4.7 7.5h14.6M4.7 16.5h14.6",
  layers:
    "m12 3 9 4.2-9 4.2-9-4.2L12 3ZM3.7 11.5l8.3 3.9 8.3-3.9 1 .5-9.3 4.3-9.3-4.3 1-.5ZM3.7 16.6l8.3 3.9 8.3-3.9 1 .5-9.3 4.3-9.3-4.3 1-.5Z",
}
