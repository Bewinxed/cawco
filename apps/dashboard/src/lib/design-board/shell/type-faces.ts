/**
 * The font sets the screen's graph offers on its one Font set dial
 * (Shell.stories.ts), in the order the font-pairs research ranks them
 * (project assets 906ef023/font-pairs-research.md), each named by its
 * faces and the designers who ship it: a face for the words, one for the
 * titles and one for the code, put together (theme.css `data-face-body`,
 * `data-face-title`, `data-face-code`; each candidate's weights and
 * features are its own there). A face's value is its attribute's; null is
 * the product's own. The research's paid sets whose files need a sign-up
 * (Berkeley Mono, PP Neue Montreal, Söhne) are not here.
 */
export const FONT_SETS = {
  "Inter + JetBrains Mono · Brian Lovin": {
    body: "inter",
    title: "inter",
    code: "jetbrains",
  },
  "Inter + Fragment Mono · Dan Mall": {
    body: "inter",
    title: "inter",
    code: null,
  },
  "Allo + Fragment Mono · Allo is Josh Puckett's; the mono is the research's suggestion":
    { body: "allo", title: "allo", code: null },
  "Inter + Departure Mono · Maxime Heckel": {
    body: "inter",
    title: "inter",
    code: "departure",
  },
  "Inter + Commit Mono · the research's free neutral mono": {
    body: "inter",
    title: "inter",
    code: "commit",
  },
  "Timeless Sans + Fragment Mono · today's set": {
    body: null,
    title: null,
    code: null,
  },
} as const;
export type FontSet = keyof typeof FONT_SETS;
