/**
 * The task mark (ui/agent-mark `TaskMark`): a list of three lines on the
 * fine grid, each a square bullet and a line of five. The bullets stand lit,
 * so it is a list before anything is done; the lines are the task's
 * progress, lit a square at a time in reading order over the dim rest. At
 * work, a light writes the rest of the line it has come to, lets go and
 * writes again. Needing you or failed, the list turns into the "!" or the
 * cross and back, a line of it at a time from the top; done, it clears the
 * same way and the check is written in its place, once, and stays. Stopped
 * is the list dimmed with its middle line struck through, still.
 */
import type { FigureStrip } from "./figure";
import {
  art,
  FINE,
  type Frame,
  glyphOf,
  type Levels,
  parse,
  TEMPO,
} from "./language";

const LIST = [
  "#.#####",
  ".......",
  ".......",
  "#.#####",
  ".......",
  ".......",
  "#.#####",
];
const STRUCK = [
  "-.-----",
  ".......",
  ".......",
  "#######",
  ".......",
  ".......",
  "-.-----",
];
/** The list turning into the "!", which takes a line's room as the line goes. */
const TO_BANG = [
  ["...#...", "...#...", ".......", "#.#####", ".......", ".......", "#.#####"],
  ["...#...", "...#...", "...#...", "...#...", "...#...", ".......", "#.#####"],
];
const TO_CROSS = [
  ["#.....#", ".#...#.", ".......", "#.#####", ".......", ".......", "#.#####"],
  ["#.....#", ".#...#.", "..#.#..", "...#...", "..#.#..", ".......", "#.#####"],
];
/** The list clearing from the top, and the check written in its place, down to its foot and up. */
const TO_CHECK = [
  [".......", ".......", ".......", "#.#####", ".......", ".......", "#.#####"],
  [".......", ".......", ".......", "#......", ".#.....", ".......", "#.#####"],
  [".......", ".......", ".......", "#......", ".#.#...", "..#....", "......."],
  [".......", ".......", ".....#.", "#...#..", ".#.#...", "..#....", "......."],
];

/** The lines' squares, in reading order: past the bullet and its gap. */
const LINES = parse(LIST).flatMap((v, cell) =>
  v && cell % FINE > 1 ? [cell] : []
);
const A_LINE = LINES.length / 3;
/** A line's square not reached yet, and one the light has just written. */
const TO_COME = 0.45;
const WRITTEN = 0.75;

/** The steps a task's progress is drawn in: a square of its lines each. */
const TASK_STEPS = LINES.length;

/** The list with its first `lit` squares done and the next `written` under the light. */
const listAt = (lit: number, written = 0): Levels =>
  parse(LIST).map((v, cell) => {
    const place = LINES.indexOf(cell);
    if (place < lit) {
      return v;
    }
    return place < lit + written ? WRITTEN : TO_COME;
  });

/** At work with `lit` squares done: its rest frame first, which a task standing still holds. */
function working(lit: number): Frame[] {
  // Every square lit and still at work: the light goes over the last line again.
  const all = lit === TASK_STEPS;
  const from = all ? TASK_STEPS - A_LINE : lit;
  const left = all ? A_LINE : A_LINE - (lit % A_LINE);
  const writes = Array.from({ length: left }, (_, i) => ({
    l: listAt(from, i + 1),
    d: 1.5 * TEMPO.step,
  }));
  const held = writes.at(-1);
  return [
    { l: listAt(lit), d: 8 * TEMPO.step },
    ...writes,
    ...(held ? [{ l: held.l, d: 6 * TEMPO.step }] : []),
  ];
}

/** The frames a turn takes a line of the list. */
const turning = (drawn: string[][]): Frame[] =>
  drawn.map((rows) => ({ l: art(rows), d: 1.5 * TEMPO.step }));

/** The list held, turned into its glyph, held, and turned back. */
const over = (kind: "bang" | "cross", drawn: string[][]): Frame[] => [
  { l: art(LIST), d: TEMPO.hold },
  ...turning(drawn),
  { l: glyphOf(FINE, kind), d: TEMPO.glyph },
  ...turning(drawn).reverse(),
];
/** Where in those the glyph stands. */
const GLYPH_AT = 1 + TO_BANG.length;

/** The list, whole, cleared and checked: it keeps the check. */
const done = (): Frame[] => [
  { l: art(LIST), d: 3 * TEMPO.step },
  ...TO_CHECK.map((rows) => ({ l: art(rows), d: TEMPO.step })),
  { l: glyphOf(FINE, "check"), d: TEMPO.glyph },
];

/** Each strip the mark plays. Waiting and failed rest on their "!" and cross, so no two states differ by ink alone. */
export const TASK_STRIPS: FigureStrip[] = [
  ...Array.from({ length: TASK_STEPS + 1 }, (_, count) => ({
    name: String(count),
    frames: working(count),
    rest: 0,
  })),
  { name: "needs", frames: over("bang", TO_BANG), rest: GLYPH_AT },
  { name: "failed", frames: over("cross", TO_CROSS), rest: GLYPH_AT },
  { name: "done", frames: done(), once: true, rest: done().length - 1 },
  { name: "stopped", frames: [{ l: art(STRUCK), d: TEMPO.beat }], rest: 0 },
];
