/**
 * The kit's one dot-matrix language (the live avatars' direction A, the
 * owner's pick on artifact 1bca6125, board pin 80), shared by every piece
 * the generator draws: the agent marks, the status glyphs (LiveDot,
 * Spinner) and the progress bar.
 *
 * - Geometry. Every dot is a square on whole device pixels, lit and unlit
 *   the same size and place, told apart by ink alone: the unlit dot is the
 *   ink at `--dot-off` (theme.css: 16% by day, 20% by night). A row-size
 *   piece steps 4px with 3px squares; a list-size piece 6px with 4px
 *   squares; at a ratio where those are not whole device pixels, the step
 *   and the gap are each rounded to the screen's pixel (dot-matrix.ts
 *   `deviceGrid`).
 * - Levels. A lit dot stands at 1, .75 or .45, never under .4 while it is
 *   part of a shape (`LIT_MIN`); a slow ramp (Idle's blink, the wave's
 *   glyphs) steps in twentieths.
 * - Tempo. One set of durations: a 2s beat, a 2s hold before a glyph, a
 *   1.2s glyph, a 62ms step for a light running round a rim, and the
 *   thinking sparks' uneven steps.
 * - The wave. A piece that changes what it shows does it as an LED panel
 *   refreshing: each cell flips at its own moment in a diagonal from the
 *   top left, in 6 steps over 300ms.
 *
 * A frame is each cell's level, 0 to 1, and how long it holds, in ms.
 */

export type Levels = number[];
export interface Frame {
  d: number;
  l: Levels;
}

/** A square's side and the step between squares, in CSS px at 1x. */
export interface Geometry {
  dot: number;
  pitch: number;
}

/**
 * The sizes every piece is drawn at: a row's (3px squares on a 4px step), a
 * list's (4px on 6px), and a status dot's beside a line of words (2px on
 * 3px, the list's share of square to step), whose 5×5 stands 14px.
 */
export const GEOMETRY = {
  dot: { pitch: 3, dot: 2 },
  row: { pitch: 4, dot: 3 },
  list: { pitch: 6, dot: 4 },
} as const satisfies Record<string, Geometry>;

/** The levels a stepped piece draws a lit dot at. */
export const LEVELS = [0, 0.45, 0.75, 1];

/** The dimmest a dot of a shape shows while it is lit. */
export const LIT_MIN = 0.4;

/** The language's durations, in ms. */
export const TEMPO = {
  /** Idle's blink: one square toggles once a beat. */
  beat: 2000,
  /** A mark holds this long before it waves over to a glyph. */
  hold: 2000,
  /** A glyph (an "!", a cross) holds this long before it waves back. */
  glyph: 1200,
  /** A light running round a rim moves one dot a step. */
  step: 62,
  /** The wave from one picture to the next, and its steps. */
  wave: 300,
  waveSteps: 6,
  /** The thinking sparks' steps, never in time with each other. */
  think: [130, 95, 160, 105, 85, 180, 115, 100, 150, 90, 170, 110],
} as const;

/** The side of an `n`-dot run at a geometry, in px. */
export const sideOf = (n: number, g: Geometry): number =>
  (n - 1) * g.pitch + g.dot;

export const TAU = Math.PI * 2;
export const clamp = (v: number, a = 0, b = 1): number =>
  Math.min(b, Math.max(a, v));
export const at = (list: readonly number[], i: number): number => list[i] ?? 0;

/** A level snapped to the stepped levels. */
export const quantise = (v: number): number =>
  LEVELS.reduce(
    (best, level) => (Math.abs(level - v) < Math.abs(best - v) ? level : best),
    0
  );
/** A level snapped to twentieths, for a slow ramp. */
export const fine = (v: number): number => Math.round(v * 20) / 20;

/** A grid's bitmap: '#' full, '+' .6, '-' .4, '.' unlit. */
export const parse = (rows: string[]): Levels =>
  [...rows.join("")].map((ch) => {
    if (ch === "#") {
      return 1;
    }
    if (ch === "+") {
      return 0.6;
    }
    return ch === "-" ? 0.4 : 0;
  });

/** `S` frames over `T` ms, each the picture at its point in the loop. */
export const sample = (
  S: number,
  T: number,
  f: (t: number) => Levels
): Frame[] => Array.from({ length: S }, (_, s) => ({ l: f(s / S), d: T / S }));

/**
 * A seeded generator, so every build draws the same frames: a linear
 * congruential one modulo 2^32, exact in a double (its largest product
 * stays under 2^53).
 */
function rng(seed: number): () => number {
  let s = seed % 2 ** 32;
  return () => {
    s = (s * 1_664_525 + 1_013_904_223) % 2 ** 32;
    return s / 2 ** 32;
  };
}

/** A square grid's geometry, for motions derived from a shape. */
export interface Ctx {
  ang: (c: number) => number;
  cx: number;
  cy: number;
  dist: (c: number) => number;
  lit: number[];
  maxd: number;
  n: number;
  R: Levels;
  x: (c: number) => number;
  y: (c: number) => number;
}

export function ctx(n: number, R: Levels): Ctx {
  const cx = (n - 1) / 2;
  const cy = (n - 1) / 2;
  const x = (c: number) => c % n;
  const y = (c: number) => Math.floor(c / n);
  const dist = (c: number) => Math.hypot(x(c) - cx, y(c) - cy);
  // clockwise on screen, 0 at twelve o'clock
  const ang = (c: number) => (Math.atan2(x(c) - cx, -(y(c) - cy)) + TAU) % TAU;
  const lit = R.flatMap((v, i) => (v > 0 ? [i] : []));
  const maxd = Math.max(...lit.map(dist));
  return { n, R, x, y, cx, cy, dist, ang, maxd, lit };
}

/** A grid's rim, clockwise from the top left. */
export function rimOf(n: number): number[] {
  const top = Array.from({ length: n }, (_, i) => i);
  const right = Array.from({ length: n - 2 }, (_, i) => (i + 1) * n + n - 1);
  const bottom = Array.from({ length: n }, (_, i) => n * n - 1 - i);
  const left = Array.from({ length: n - 2 }, (_, i) => (n - 2 - i) * n);
  return [...top, ...right, ...bottom, ...left];
}

/**
 * A comet's level by how many dots it is behind the head: the head two
 * dots bright, then a tail fading over the next three.
 */
export const tail = (behind: number): number => {
  if (behind < 1) {
    return 1;
  }
  return behind < 4.5 ? 1 - (behind - 1) / 3.5 : 0;
};

/**
 * Sparks wander the given cells: a few walk to a neighbour each step, each
 * leaving an afterglow, never in step, over the shape dimmed to `floor`.
 */
export function thinking(
  c: Ctx,
  seed: number,
  o: { floor: number; glow: number; walkers?: number; steps?: number }
): Frame[] {
  const rnd = rng(seed);
  const near = (i: number) =>
    c.lit.filter(
      (j) =>
        j !== i &&
        Math.abs(c.x(j) - c.x(i)) <= 1 &&
        Math.abs(c.y(j) - c.y(i)) <= 1
    );
  const pick = (list: number[]) => at(list, Math.floor(rnd() * list.length));
  const count = o.walkers ?? 3;
  let pos = Array.from({ length: count }, () => pick(c.lit));
  let prev = [...pos];
  const lv = [1, 0.8, 0.6];
  const steps = o.steps ?? 24;
  const frames: Frame[] = [];
  for (let s = 0; s < steps; s += 1) {
    const l = c.R.map((r) => r * o.floor);
    pos.forEach((p, k) => {
      const q = at(prev, k);
      l[q] = Math.max(at(l, q), o.glow * at(lv, k));
      l[p] = Math.max(at(l, p), at(lv, k));
    });
    frames.push({ l, d: at(TEMPO.think, s % TEMPO.think.length) });
    prev = [...pos];
    pos = pos.map((p) => {
      const nb = near(p);
      return nb.length > 0 ? pick(nb) : p;
    });
  }
  return frames;
}

/**
 * The wave: the LEDs switch from one picture to the next in a diagonal from
 * the top left, as a panel refreshing, each cell at its own moment.
 */
export function wave(c: Ctx, from: Levels, to: Levels): Frame[] {
  const span = 2 * (c.n - 1);
  const S = TEMPO.waveSteps;
  return Array.from({ length: S }, (_, s) => {
    const front = ((s + 1) / S) * span;
    return {
      d: TEMPO.wave / S,
      l: from.map((v, i) => (c.x(i) + c.y(i) < front ? at(to, i) : v)),
    };
  });
}

/**
 * A picture alternating with a glyph in its own LEDs: the picture holds,
 * the LEDs wave over to the glyph, the glyph holds, and they wave back.
 */
export function alternate(
  c: Ctx,
  picture: Levels,
  glyph: Levels,
  o: { hold?: number; glyph?: number } = {}
): Frame[] {
  return [
    { l: picture, d: o.hold ?? TEMPO.hold },
    ...wave(c, picture, glyph),
    { l: glyph, d: o.glyph ?? TEMPO.glyph },
    ...wave(c, glyph, picture),
  ];
}

/** The cells of a glyph on an `n` grid, drawn in the grid's own LEDs. */
export function glyphCells(
  n: number,
  kind: "bang" | "cross" | "check"
): number[] {
  const cell = (x: number, y: number) => y * n + x;
  if (kind === "cross") {
    const d = Array.from({ length: n }, (_, k) => k);
    return [
      ...new Set([
        ...d.map((k) => cell(k, k)),
        ...d.map((k) => cell(n - 1 - k, k)),
      ]),
    ];
  }
  if (kind === "check") {
    // the short stroke down to the foot's dot, the long one up to the far corner
    if (n === 5) {
      return [cell(0, 3), cell(1, 4), cell(2, 3), cell(3, 2), cell(4, 1)];
    }
    return n === 3
      ? [cell(0, 1), cell(1, 2), cell(2, 1), cell(2, 0)]
      : [cell(0, 2), cell(1, 3), cell(2, 2), cell(3, 1)];
  }
  if (n === 4) {
    // two dots wide, so it stands in the grid's middle: a stem of two rows, a gap, a dot
    return [
      cell(1, 0),
      cell(2, 0),
      cell(1, 1),
      cell(2, 1),
      cell(1, 3),
      cell(2, 3),
    ];
  }
  const mid = Math.floor((n - 1) / 2);
  // on 5×5 a stem of three rows, a gap and a dot; on 3×3 a dot, a gap and a dot
  const stem = n === 5 ? [0, 1, 2] : [0];
  return [...stem.map((y) => cell(mid, y)), cell(mid, n - 1)];
}

/** A picture of `n × n` cells with the given cells at a level. */
export const lightUp = (n: number, cells: number[], level = 1): Levels =>
  Array.from({ length: n * n }, (_, i) => (cells.includes(i) ? level : 0));

/**
 * Idle's blink: a square toggles like a cursor (a lit square goes dark, a
 * dark or dim one lights) once a beat: on for 60% of it, a 4% edge,
 * toggled for 32%, a 4% edge back. Every one of `cells` blinks together.
 */
export function blink(R: Levels, cells: number[], S = 40): Frame[] {
  const k = (t: number) => {
    if (t < 0.6) {
      return 0;
    }
    if (t < 0.64) {
      return (t - 0.6) / 0.04;
    }
    return t < 0.96 ? 1 : 1 - (t - 0.96) / 0.04;
  };
  return sample(S, TEMPO.beat, (t) =>
    R.map((v, i) => {
      if (!cells.includes(i)) {
        return v;
      }
      const to = v >= 1 ? 0 : 1;
      return v + (to - v) * k(t);
    })
  );
}
