/**
 * The faces and Allo's settings the screen's graph offers on its dials
 * (Shell.stories.ts), each by the name the dial shows: the product's face
 * and the candidate (core house-faces.ts, theme.css `data-face-body`,
 * `data-face-title`), Allo's roundness on its ROND axis and its titles'
 * weight. Code stays in Fragment Mono, the house's one mono face. Beside
 * them, the size of the marks leading the rows.
 */

/** A face a dial puts to the words or the titles, and the value its attribute takes; null: the product's own. */
export const FACES = { "Timeless Sans": null, Allo: "allo" } as const;
export type FaceName = keyof typeof FACES;

/** Allo's roundness, ROND 0 to 100, by its README's names. */
export const ROUNDNESS = { Sharp: 0, Friendly: 50, Round: 100 } as const;
export type Roundness = keyof typeof ROUNDNESS;

/** The weights an Allo title may take, by name. */
export const TITLE_WEIGHTS = { Medium: 500, SemiBold: 600, Bold: 700 } as const;
export type TitleWeight = keyof typeof TITLE_WEIGHTS;

/** The side of the mark leading a list's rows (theme.css `--spacing-mark-tile`), by its pixels: a step of the 4px spacing in halves. */
export const MARK_TILES = { "14px": 3.5, "16px": 4, "18px": 4.5 } as const;
export type MarkTile = keyof typeof MARK_TILES;
