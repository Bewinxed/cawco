/**
 * The font sets the screen's graph offers on its one Font set dial
 * (Shell.stories.ts), each by the name the dial shows: a face for the
 * words, one for the titles and one for the code, put together (theme.css
 * `data-face-body`, `data-face-title`, `data-face-code`; each candidate's
 * weights and features are its own there). A face's value is its
 * attribute's; null is the product's own.
 */
export const FONT_SETS = {
  "Inter + JetBrains Mono": {
    body: "inter",
    title: "inter",
    code: "jetbrains",
  },
  "Inter + Fragment Mono": { body: "inter", title: "inter", code: null },
  "Allo + Fragment Mono": { body: "allo", title: "allo", code: null },
  "Timeless Sans + Fragment Mono": { body: null, title: null, code: null },
} as const;
export type FontSet = keyof typeof FONT_SETS;
