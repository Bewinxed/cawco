/**
 * The surface ladder's grounds and interface greys, by day and by night,
 * written as theme.css token references (`{base-50}`) for the token
 * evaluator: what tokens.ts declares on each rung of tokens.css, and what
 * the contrast check (scripts/token-contrast-check.ts) measures on.
 *
 * By day the ladder is Flexoki's light base run as its roles name it, ink
 * laid over paper (stephango.com/flexoki), its colour removed. Every
 * surface on the page or raised off it is paper, told apart by its level's
 * shadow alone, as Fluid Functionalism's light surfaces are
 * (fluidfunctionalism.com/docs/surfaces: "shadow behind white surfaces to
 * signify elevation"); a recess is one step into the run from what it is
 * cut into (its `depth`: paper, then base-50, then base-100, where the run
 * stops and the sunk shadow carries the step). By night each level is
 * Flexoki's next dark base step, as it ships. A border, its hover and its
 * press stand two, three and four steps into the run from the ground they
 * are drawn on: Flexoki's `ui`, `ui-2` and `ui-3` over paper (the owner's
 * pick, ask_fbd3a1cc).
 *
 * A lifted ink (`liftInkCss`) is worked out here too.
 */

/** The lowest level: a well cut into a recess of the shell's bar. */
export const BOTTOM = -2;

/** A Flexoki base step with its colour removed. */
const grey = (step: string) => `oklch(from {${step}} l 0 h)`;

/** The light base run by day, from paper into ink. */
const DAY_RUN = [
  "base-paper",
  "base-50",
  "base-100",
  "base-150",
  "base-200",
  "base-300",
  "base-400",
].map(grey);

/** How deep a recess goes into the run by day before the shadow alone carries it. */
export const DEPTH = 2;

/**
 * The dark base run by night toward light: the one step under the page
 * (base 1000, a surface under the page, so it still reads a step down in
 * the dark), the ladder's grounds (black at the page to 750 from level 5),
 * and the steps a border and its states take over the lightest of them.
 */
const NIGHT_RUN = [
  "{base-1000}",
  "{base-black}",
  "{base-950}",
  "{base-900}",
  "{base-850}",
  "{base-800}",
  "{base-750}",
  "{base-700}",
  "{base-600}",
  "{base-500}",
  "{base-400}",
];

/** The highest level whose night ground is a step of its own (750). */
const NIGHT_TOP = 5;

/** Where the ground at `level` stands on the night run. */
const nightIndex = (level: number) =>
  level < 0 ? 0 : Math.min(NIGHT_TOP, level) + 1;

/** The interface greys, as steps into the run from the ground they are drawn on. */
export const UI = { ui: 2, "ui-2": 3, "ui-3": 4 } as const;
export type Ui = keyof typeof UI;

const runDepth = (depth: number) => Math.min(DEPTH, Math.max(0, depth));

/** The ground by day at a recess `depth` (0 for paper). */
export const dayCss = (depth: number) => DAY_RUN[runDepth(depth)];
/** The ground by night at `level`. */
export const nightCss = (level: number) => NIGHT_RUN[nightIndex(level)];
/** An interface grey by day on a ground at recess `depth`. */
export const uiDayCss = (role: Ui, depth: number) =>
  DAY_RUN[runDepth(depth) + UI[role]];
/** An interface grey by night on the ground at `level`. */
export const uiNightCss = (role: Ui, level: number) =>
  NIGHT_RUN[nightIndex(level) + UI[role]];

/**
 * The ground at `level` in both schemes, as the contrast check measures on
 * it: a level under the page is a recess that deep by day, any other paper.
 */
export const groundAt = (level: number) =>
  `light-dark(${dayCss(-level)}, ${nightCss(level)})`;

/**
 * A lifted ink of `role` on a piece standing at `level` (theme.css
 * `lift-ink`), as `light-dark()` over its role: by day the role; by night
 * 0.05 lighter and 12% less chroma for each level above the first.
 */
export const liftInkCss = (role: string, level: number) => {
  const ink = `{color.${role}}`;
  const k = Math.max(0, level - 1);
  return k === 0
    ? ink
    : `light-dark(${ink}, oklch(from ${ink} calc(l + ${(0.05 * k).toFixed(2)}) calc(c * ${(1 - 0.12 * k).toFixed(2)}) h))`;
};
