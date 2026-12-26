/**
 * The status glyphs (LiveDot, and Spinner's loading) in the agent marks'
 * language (language.ts), on the marks' own 5×5 grid: square LEDs, lit and
 * unlit the same size, at a status dot's size (2px on 3px, 14px) beside a
 * line of words and at a row's (3px on 4px, 19px) from 19px, the owner's
 * pin on the board: "why don't these match the agent marks". Each status
 * plays on the language's levels and tempo: the core's square blinking
 * once a beat (idle, as a mark at rest), gears turning (working), sparks
 * wandering (thinking), a comet round the rim (loading), an arrow flying
 * up through the grid and in again from its foot (sending), hands meeting
 * (connecting), a queue filling (queued); away holds a hollow ring, still;
 * needs you holds its "!" and blinks its dot; done, the core's square goes
 * and a check is written once, and failed, it grows once into a cross, and
 * each holds.
 */
import { orbit } from "./agents";
import {
  art,
  at,
  blink,
  ctx,
  type Frame,
  glyphOf,
  type Levels,
  lightUp,
  rimOf,
  TEMPO,
  tail,
  thinking,
  wave,
} from "./language";

export interface Pattern {
  frames: Frame[];
  /** Keeps moving under reduced motion: an indeterminate spinner keeps turning. */
  keep?: boolean;
  /** Plays once and holds its last frame. */
  once?: boolean;
  /** The frame shown still under reduced motion. */
  rest: number;
}

/** The statuses a glyph says, in the order the board shows them. */
export const STATUSES = [
  "idle",
  "away",
  "working",
  "thinking",
  "loading",
  "sending",
  "connecting",
  "needs",
  "queued",
  "done",
  "failed",
] as const;
export type Status = (typeof STATUSES)[number];

/** The grid's side: the agent marks' 5×5. */
export const N = 5;
const CELLS = N * N;

const blank = (): Levels => new Array<number>(CELLS).fill(0);
const litWith = (lit: [number, number][]): Levels => {
  const l = blank();
  for (const [cell, level] of lit) {
    l[cell] = Math.max(at(l, cell), level);
  }
  return l;
};
const whole = () => ctx(N, new Array<number>(CELLS).fill(1));

/** The core's square, the one a resting glyph keeps lit. */
const HEART = 12;
/** The ring inside the rim, clockwise from its top left. */
const INNER = [6, 7, 8, 13, 18, 17, 16, 11];
const RIM = rimOf(N);

/**
 * Gears: a comet runs the rim clockwise while a light turns the inner ring
 * the other way, a step for every two. The two lights touch, against the
 * language's rule of a clear square: without the inner one it is hard to
 * tell from Loading, and the second light is what says work.
 */
function working(): Frame[] {
  const count = RIM.length;
  return Array.from({ length: count }, (_, i) => {
    const lit: [number, number][] = [];
    for (let k = 0; k < 4; k += 1) {
      lit.push([at(RIM, (i - k + count) % count), tail(k)]);
    }
    const turn = (INNER.length - Math.floor(i / 2)) % INNER.length;
    lit.push(
      [at(INNER, turn), 1],
      [at(INNER, (turn + 1) % INNER.length), 0.45],
      [HEART, 0.45]
    );
    return { l: litWith(lit), d: TEMPO.step };
  });
}

/** Loading: the comet round the rim, nothing inside it. */
const loading = (): Frame[] => orbit(ctx(N, lightUp(N, RIM)), 0);

/** An arrow pointing up: its open head over a stem, clear of its tip. */
const ARROW = art(["..#..", ".#.#.", "#.#.#", "..#..", "..#.."]);

/** Sending: the arrow flies up out of the grid a row a step and comes in again from the foot, as a send goes out. */
const sending = (): Frame[] =>
  Array.from({ length: 2 * N }, (_, step) => ({
    // from under the foot, up past the top
    l: ARROW.map((_level, i) => at(ARROW, i - (N - step) * N)),
    d: 2 * TEMPO.step,
  }));

/** Thinking: sparks wander the whole grid, each leaving an afterglow. */
const thinkingOf = (): Frame[] =>
  thinking(whole(), 17, { floor: 0, glow: 0.75 });

/** Two hands from opposite corners step in and meet at the core, which waves out; then the other diagonal. */
function connecting(): Frame[] {
  const c = whole();
  const met = lightUp(N, [HEART]);
  const hand = (a: number, b: number, a2: number, b2: number): Frame[] => [
    {
      l: litWith([
        [a, 1],
        [b, 1],
      ]),
      d: 2 * TEMPO.step,
    },
    {
      l: litWith([
        [a, 0.45],
        [b, 0.45],
        [a2, 1],
        [b2, 1],
      ]),
      d: 2 * TEMPO.step,
    },
    { l: met, d: 4 * TEMPO.step },
    ...wave(c, met, blank()),
    { l: blank(), d: 2 * TEMPO.step },
  ];
  return [...hand(0, 24, 6, 18), ...hand(4, 20, 8, 16)];
}

/** Queued: one dot at a time drops down its column and joins the line at the foot, then the line waves out. */
function queued(): Frame[] {
  const c = whole();
  const level = 0.75;
  const foot = (count: number): [number, number][] =>
    Array.from({ length: count }, (_, i) => [N * (N - 1) + i, level]);
  const frames: Frame[] = [];
  for (let col = 0; col < N; col += 1) {
    for (let row = 0; row < N; row += 1) {
      frames.push({
        l: litWith([...foot(col), [row * N + col, level]]),
        d: row === N - 1 ? 6 * TEMPO.step : 2 * TEMPO.step,
      });
    }
  }
  const line = litWith(foot(N));
  frames.push(...wave(c, line, blank()), { l: blank(), d: 4 * TEMPO.step });
  return frames;
}

/** The core's one square, as a mark at rest holds its own picture. */
const heart = (): Levels => lightUp(N, [HEART]);

/** The "!"'s dot: the foot of its column, under the gap. */
const BANG_DOT = (N - 1) * N + Math.floor((N - 1) / 2);

/** Needs you: the "!" stands lit and only its dot blinks, once a beat (the owner's word on the row badges, 2026-11-30). */
const needs = (): Frame[] => blink(glyphOf(N, "bang"), [BANG_DOT]);

/** Done or failed: the core's square holds, then the mark is drawn a step at a time, once, and it holds. */
const drawn = (steps: Levels[], step: number, mark: Levels): Frame[] => [
  { l: heart(), d: 6 * TEMPO.step },
  ...steps.map((l) => ({ l, d: step })),
  { l: mark, d: TEMPO.glyph },
];

/** Done: the check is written, down to its foot and up, as a hand writes it. */
const done = (): Frame[] =>
  drawn(
    [
      art([".....", ".....", ".....", "#....", "....."]),
      art([".....", ".....", ".....", "#....", ".#..."]),
      art([".....", ".....", ".....", "#.#..", ".#..."]),
      art([".....", ".....", "...#.", "#.#..", ".#..."]),
    ],
    TEMPO.step,
    glyphOf(N, "check")
  );

/** Failed: the core's square is the cross's middle, and its arms grow out of it. */
const failed = (): Frame[] =>
  drawn(
    [art([".....", ".#.#.", "..#..", ".#.#.", "....."])],
    1.5 * TEMPO.step,
    glyphOf(N, "cross")
  );

/**
 * Away: the machine is not there to answer, so nothing moves. The ring
 * inside the rim stands lit and still round a dark core: an empty seat, as
 * a person's away dot is a hollow ring (PresenceMenu) and Slack's and
 * Discord's offline marks are. Idle's core is there and blinks like a
 * cursor; away holds no core and no beat, the quietest glyph a row shows
 * (the owner on the ping it replaces: "this away sounds even more busy
 * than idle").
 */
const away = (): Frame[] => [{ l: lightUp(N, INNER, 0.75), d: TEMPO.beat }];

/** Every status's pattern on the 5×5 grid. */
export const PATTERNS: Record<Status, Pattern> = {
  // idle: the core's one square blinks like a cursor once a beat, as an
  // agent's mark at rest blinks its own
  idle: { frames: blink(heart(), [HEART]), rest: 0 },
  // away: an empty seat, held still (the owner: "away and idle have the
  // same animation? miss")
  away: { frames: away(), rest: 0 },
  working: { frames: working(), rest: 0 },
  thinking: { frames: thinkingOf(), rest: 2 },
  loading: { frames: loading(), rest: 0, keep: true },
  // the arrow whole in the grid, as it stands at rest
  sending: { frames: sending(), rest: N, keep: true },
  connecting: { frames: connecting(), rest: 2 },
  // the "!" whole, its dot lit
  needs: { frames: needs(), rest: 0 },
  // the line full, as the wave starts to take it
  queued: { frames: queued(), rest: CELLS - 1 },
  // each whole, as its last frame holds it
  done: { frames: done(), rest: done().length - 1, once: true },
  failed: { frames: failed(), rest: failed().length - 1, once: true },
};
