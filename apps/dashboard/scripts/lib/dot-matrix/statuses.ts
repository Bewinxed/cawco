/**
 * The status glyphs (LiveDot, and Spinner's loading) in the agent marks'
 * language (language.ts): a 3×3 grid for a 12px box, a 4×4 for 16px and up.
 * Each status keeps the motion it had, played on square dots at the
 * language's levels and tempo: gears turning (working), sparks wandering
 * (thinking), a comet round the rim (loading), hands meeting (connecting),
 * an "!" that waves out and back (needs you), a queue filling (queued),
 * and a check or a cross waved in once (done, failed).
 */
import { orbit } from "./agents";
import {
  at,
  ctx,
  type Frame,
  glyphCells,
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
  "working",
  "thinking",
  "loading",
  "connecting",
  "needs",
  "queued",
  "done",
  "failed",
] as const;
export type Status = (typeof STATUSES)[number];

const blank = (n: number): Levels => new Array<number>(n * n).fill(0);
const litWith = (n: number, lit: [number, number][]): Levels => {
  const l = blank(n);
  for (const [cell, level] of lit) {
    l[cell] = Math.max(at(l, cell), level);
  }
  return l;
};
const coreOf = (n: number) => (n === 3 ? [4] : [5, 6, 10, 9]);

/** Gears: on 3×3 two lights turn against each other round the rim and the axle fires where they cross; on 4×4 a comet runs the rim while the core turns the other way. */
function working(n: number): Frame[] {
  const rim = rimOf(n);
  const count = rim.length;
  const core = coreOf(n);
  return Array.from({ length: count }, (_, i) => {
    const lit: [number, number][] = [];
    if (n === 3) {
      const ahead = at(rim, i);
      const back = at(rim, (count / 2 - i + count) % count);
      lit.push([ahead, 1], [at(rim, (i - 1 + count) % count), 0.45]);
      lit.push([back, 1], [at(rim, (count / 2 - i + 1 + count) % count), 0.45]);
      if (back === ahead) {
        lit.push([4, 1]);
      }
    } else {
      for (let k = 0; k < 4; k += 1) {
        lit.push([at(rim, (i - k + count) % count), tail(k)]);
      }
      const turn = (4 - Math.floor(i / 3)) % 4;
      lit.push([at(core, turn), 1], [at(core, (turn + 1) % 4), 0.45]);
    }
    return { l: litWith(n, lit), d: TEMPO.step };
  });
}

/** Loading: the comet round the rim, the core breathing as it turns each corner. */
const loading = (n: number): Frame[] =>
  orbit(ctx(n, lightUp(n, [...rimOf(n), ...coreOf(n)])), 0);

/** Thinking: sparks wander the whole grid, each leaving an afterglow. */
const thinkingOf = (n: number): Frame[] =>
  thinking(ctx(n, new Array<number>(n * n).fill(1)), n === 3 ? 7 : 13, {
    floor: 0,
    glow: 0.75,
  });

/** Two hands from opposite corners step in and meet at the core, which waves out; then the other diagonal. */
function connecting(n: number): Frame[] {
  const c = ctx(n, new Array<number>(n * n).fill(1));
  const core = coreOf(n);
  const hand = (a: number, b: number, a2: number, b2: number): Frame[] => {
    const met = lightUp(n, core);
    return [
      {
        l: litWith(n, [
          [a, 1],
          [b, 1],
        ]),
        d: 2 * TEMPO.step,
      },
      {
        l: litWith(n, [
          [a, 0.45],
          [b, 0.45],
          [a2, 1],
          [b2, 1],
        ]),
        d: 2 * TEMPO.step,
      },
      { l: met, d: 4 * TEMPO.step },
      ...wave(c, met, blank(n)),
      { l: blank(n), d: 2 * TEMPO.step },
    ];
  };
  return n === 3
    ? [...hand(0, 8, 1, 7), ...hand(2, 6, 5, 3)]
    : [...hand(0, 15, 5, 10), ...hand(3, 12, 6, 9)];
}

/** Needs you: the "!" holds, the LEDs wave it out and back in. */
function needs(n: number): Frame[] {
  const c = ctx(n, new Array<number>(n * n).fill(1));
  const bang = lightUp(n, glyphCells(n, "bang"));
  return [
    { l: bang, d: TEMPO.hold },
    ...wave(c, bang, blank(n)),
    ...wave(c, blank(n), bang),
  ];
}

/** Queued: one dot at a time drops down its column and joins the line at the foot, then the line waves out. */
function queued(n: number): Frame[] {
  const c = ctx(n, new Array<number>(n * n).fill(1));
  const level = 0.75;
  const foot = (count: number): [number, number][] =>
    Array.from({ length: count }, (_, i) => [n * (n - 1) + i, level]);
  const frames: Frame[] = [];
  for (let col = 0; col < n; col += 1) {
    for (let row = 0; row < n; row += 1) {
      frames.push({
        l: litWith(n, [...foot(col), [row * n + col, level]]),
        d: row === n - 1 ? 6 * TEMPO.step : 2 * TEMPO.step,
      });
    }
  }
  const line = litWith(n, foot(n));
  frames.push(...wave(c, line, blank(n)), { l: blank(n), d: 4 * TEMPO.step });
  return frames;
}

/** Done or failed: a held dark grid, then the mark waves in once and holds. */
function drawn(n: number, kind: "check" | "cross"): Frame[] {
  const c = ctx(n, new Array<number>(n * n).fill(1));
  const mark = lightUp(n, glyphCells(n, kind));
  return [
    { l: blank(n), d: 6 * TEMPO.step },
    ...wave(c, blank(n), mark),
    { l: mark, d: TEMPO.glyph },
  ];
}

const patterns = (n: number): Record<Status, Pattern> => {
  const q = queued(n);
  return {
    working: { frames: working(n), rest: 0 },
    thinking: { frames: thinkingOf(n), rest: 2 },
    loading: { frames: loading(n), rest: 0, keep: true },
    connecting: { frames: connecting(n), rest: 2 },
    needs: { frames: needs(n), rest: 0 },
    // the line full, as the wave starts to take it
    queued: { frames: q, rest: n * n - 1 },
    done: { frames: drawn(n, "check"), rest: 7, once: true },
    failed: { frames: drawn(n, "cross"), rest: 7, once: true },
  };
};

/** Every status's pattern on each grid. */
export const PATTERNS: Record<3 | 4, Record<Status, Pattern>> = {
  3: patterns(3),
  4: patterns(4),
};
