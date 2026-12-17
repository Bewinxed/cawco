/**
 * The font sets a person picks among (the rail's Font menu), as a browser
 * reads them: each a sans for the words, titles and small text and its
 * foundry's mono for the code, paths and IDs. Source is the house's, drawn
 * with no pick (the owner's picks on the font-set board, 2026-12-06). Their
 * files and how each surface serves them are house-faces.ts's, which a
 * browser cannot load.
 */
export const FONT_SETS = ["source", "plex", "atkinson"] as const;
export type FontSet = (typeof FONT_SETS)[number];
export const HOUSE_SET: FontSet = "source";

/** Whether `value` names a font set. */
export const isFontSet = (value: unknown): value is FontSet =>
  FONT_SETS.some((set) => set === value);

/**
 * The family every font set's faces are served under, by role: each set's
 * sheet names its sans and mono so, and the tokens' stacks name these
 * alone, so turning to another set is linking its sheet in place of the
 * last one, nothing on the page restyled for it. Each set's fallbacks are
 * named after them too (`<family> Fallback`), sized to that set's faces.
 */
export const SET_FAMILY = {
  sans: "CawCo Sans",
  mono: "CawCo Mono",
} as const satisfies Record<"sans" | "mono", string>;

/**
 * The family a key's symbols are served under (house-faces.ts `keysPiece`):
 * the house sans's, whatever set the person picked, since IBM Plex Sans and
 * Atkinson Hyperlegible Next draw none of them.
 */
export const KEYS_FAMILY = "CawCo Keys";
