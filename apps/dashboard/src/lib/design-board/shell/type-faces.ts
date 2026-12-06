/**
 * The font sets the screen's graph offers as directions of one pick, each
 * the `fontSet` it sets over FontSets.stories.ts, in the order the
 * free-font research ranks them (project assets
 * a78780bf/font-pairs-free.md), each named by its
 * faces and who ships them ("pairing ours" where the research paired them
 * itself): a face for the words, labels and small text, one for the titles
 * and one for the code (theme.css `data-face-body`, `data-face-title`,
 * `data-face-code`; a mono-led set's small text is its mono,
 * `data-face-meta`). A face's value is its attribute's; null is the
 * product's own.
 */
export const FONT_SETS = {
  "IBM Plex Sans + IBM Plex Mono · Zed, Carbon": {
    body: "plex",
    title: "plex",
    code: "plex",
    meta: null,
  },
  "Source Sans 3 + Source Code Pro · Zulip": {
    body: "source",
    title: "source",
    code: "source",
    meta: null,
  },
  "Red Hat Text + Red Hat Mono · PatternFly": {
    body: "redhat",
    title: "redhat",
    code: "redhat",
    meta: null,
  },
  "Rubik + Roboto Mono · Sentry": {
    body: "rubik",
    title: "rubik",
    code: "roboto",
    meta: null,
  },
  "Lato + JetBrains Mono · Metabase's sans, pairing ours": {
    body: "lato",
    title: "lato",
    code: "jetbrains",
    meta: null,
  },
  "Atkinson Hyperlegible Next + Atkinson Hyperlegible Mono · its foundry's pair":
    { body: "atkinson", title: "atkinson", code: "atkinson", meta: null },
  "Manrope + Source Code Pro · Supabase Studio's headings, pairing ours": {
    body: "manrope",
    title: "manrope",
    code: "source",
    meta: null,
  },
  "Public Sans + Roboto Mono · USWDS": {
    body: "public",
    title: "public",
    code: "roboto",
    meta: null,
  },
  "Hanken Grotesk + JetBrains Mono · pairing ours, mono-led": {
    body: "hanken",
    title: "hanken",
    code: "jetbrains",
    meta: "mono",
  },
  "Timeless Sans + Fragment Mono · today's set": {
    body: null,
    title: null,
    code: null,
    meta: null,
  },
} as const;
export type FontSet = keyof typeof FONT_SETS;
