/**
 * The faces and Allo's settings the screen's graph offers on its dials
 * (Shell.stories.ts), each by the name the dial shows: the product's face
 * and the candidate (core house-faces.ts, theme.css `data-face-body`,
 * `data-face-title`), Allo's roundness on its ROND axis and its titles'
 * weight, and the code's face.
 */

/** A face a dial puts to the words or the titles, and the value its attribute takes; null: the product's own. */
export const FACES = {
  "Timeless Sans": null,
  Allo: "allo",
  Inter: "inter",
} as const;
export type FaceName = keyof typeof FACES;

/** A face a dial puts to the code, and the value its attribute takes; null: the product's own. */
export const CODE_FACES = {
  "Fragment Mono": null,
  "JetBrains Mono": "jetbrains",
} as const;
export type CodeFaceName = keyof typeof CODE_FACES;

/** Allo's roundness, ROND 0 to 100, by its README's names. */
export const ROUNDNESS = { Sharp: 0, Friendly: 50, Round: 100 } as const;
export type Roundness = keyof typeof ROUNDNESS;

/** The weights an Allo title may take, by name. */
export const TITLE_WEIGHTS = { Medium: 500, SemiBold: 600, Bold: 700 } as const;
export type TitleWeight = keyof typeof TITLE_WEIGHTS;
