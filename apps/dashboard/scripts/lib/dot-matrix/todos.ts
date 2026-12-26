/**
 * The to-do mark (ui/agent-mark `TodoMark`): a checkbox on the fine grid,
 * one figure from start to end, every frame of it drawn. Open, the box is
 * empty. At work, a light writes the tick inside it, down to the foot and a
 * square up, then lets go of it from where it began and writes again: the
 * box stays shut and the long arm unwritten, so it is never a tick.
 * Standing still, it rests with that square up still dim: lit, the stroke
 * is a "v" in the middle of a box, which says a menu. Done,
 * the same stroke goes on, the wall opens ahead of it, it runs out by the
 * corner, and the box steps back behind it. Needing you, the "!" stands in
 * the box, which opens over it. The tick and the "!" are the kit's (language.ts
 * `glyphOf`), in their 5×5 cut.
 */
import type { FigureStrip } from "./figure";
import { art, blink, FINE, type Frame, TEMPO } from "./language";

/** The box with nothing in it, which is the whole of the mark. */
const EMPTY = 0.6;
/** The box once it is ticked, behind its tick. */
const SPENT = 0.3;

const BOX = [
  "ooooooo",
  "o.....o",
  "o.....o",
  "o.....o",
  "o.....o",
  "o.....o",
  "ooooooo",
];

/**
 * The stroke as it is written inside the shut box: down to its foot, the
 * next square coming up dim, then lit.
 */
const WRITTEN = [
  ["ooooooo", "o.....o", "o.....o", "o.#...o", "o.....o", "o.....o", "ooooooo"],
  ["ooooooo", "o.....o", "o.....o", "o.#...o", "o..#..o", "o.....o", "ooooooo"],
  ["ooooooo", "o.....o", "o.....o", "o.#.-.o", "o..#..o", "o.....o", "ooooooo"],
  ["ooooooo", "o.....o", "o.....o", "o.#.#.o", "o..#..o", "o.....o", "ooooooo"],
];
/** The stroke let go, from where it began. */
const LET_GO = [
  ["ooooooo", "o.....o", "o.....o", "o...#.o", "o..#..o", "o.....o", "ooooooo"],
  ["ooooooo", "o.....o", "o.....o", "o...#.o", "o.....o", "o.....o", "ooooooo"],
];
/** The stroke going on up: the wall opens before it reaches it. */
const THROUGH = [
  "ooooooo",
  "o......",
  "o....#.",
  "o.#.#..",
  "o..#..o",
  "o.....o",
  "ooooooo",
];
const TICKED = [
  "ooooo..",
  "o.....#",
  "o....#.",
  "o.#.#..",
  "o..#..o",
  "o.....o",
  "ooooooo",
];
const ASKING = [
  "oo.#.oo",
  "o..#..o",
  "o..#..o",
  "o.....o",
  "o..#..o",
  "o.....o",
  "ooooooo",
];
/** The "!"'s dot, which blinks as the needs glyph's does (statuses.ts). */
const DOT = 4 * FINE + 3;

/** Where at work it rests: its foot written, the square up still to come. */
const HALF = 3;

/** At work: the stroke begun, held past its foot, let go. */
const working = (): Frame[] => [
  { l: art(BOX), d: 4 * TEMPO.step },
  ...WRITTEN.map((rows, i) => ({
    l: art(rows),
    d: (i === WRITTEN.length - 1 ? 6 : 2) * TEMPO.step,
  })),
  ...LET_GO.map((rows) => ({ l: art(rows), d: 2 * TEMPO.step })),
];

/** The change to done: the light writes the same stroke and does not stop. */
const done = (): Frame[] => [
  ...[...WRITTEN, THROUGH].map((rows) => ({
    l: art(rows),
    d: 0.75 * TEMPO.step,
  })),
  { l: art(TICKED), d: 2 * TEMPO.step },
  { l: art(TICKED, SPENT), d: TEMPO.glyph },
];

/** Each strip the mark plays. */
export const TODO_STRIPS: FigureStrip[] = [
  { name: "open", frames: [{ l: art(BOX, EMPTY), d: TEMPO.beat }], rest: 0 },
  { name: "working", frames: working(), rest: HALF },
  { name: "needs", frames: blink(art(ASKING), [DOT]), rest: 0 },
  { name: "done", frames: done(), once: true, rest: done().length - 1 },
];
