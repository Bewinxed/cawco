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
 *   part of a shape (`LIT_MIN`); a slow ramp (Idle's blink, a mark's
 *   glyphs) steps in twentieths.
 * - Tempo. One set of durations: a 2s beat, a 2s hold before a glyph, a
 *   1.2s glyph, a 62ms step for a light running round a rim, and the
 *   thinking sparks' uneven steps.
 * - The change. A mark that changes what it shows turns into it a row at a
 *   time from the top, a dark row between the two; a check is written and a
 *   cross grows from its middle. Only what goes out to dark waves out, as an
 *   LED panel clearing: in a diagonal from the top left, 6 steps over 300ms.
 *
 * A frame is each cell's level, 0 to 1, and how long it holds, in ms.
 *
 * Drawing a figure. Each is drawn by hand, a square at a time, as a bitmap
 * in this notation, and held to these rules; `art`, which reads it, refuses
 * one that breaks either of the first two. A mark that bends one on purpose
 * says why where it is drawn (agents.ts `bends`).
 *
 * 1. A line is one square wide. On a diagonal its squares meet at their
 *    corners; one that touches the line by its side and its corner at once
 *    is a double, and comes out. More weight comes from a larger square,
 *    never from a second one beside it.
 * 2. A figure keeps a clear square between it and its frame. Where it goes
 *    through the frame on purpose, the frame opens that clear square on
 *    each side of it.
 * 3. Lines run across, down or at 45°. Another slope is steps of one length
 *    (2-2-2), or lengths that grow or shrink in order (3-2-1).
 * 4. Every square has a reason: where the figure is still itself without
 *    one, that one goes.
 * 5. The figure picks the grid. One with a middle (an "!", a cross) stands
 *    on an odd grid; one that comes out crowded or doubled is on the wrong
 *    grid, and changes grid, not rules.
 * 6. Marks that stand in one column have one outer size, one square and one
 *    margin.
 * 7. A dimmer square says a state (still to come, stepped back). It never
 *    mends a line.
 * 8. A frame of a change is a drawing too, held to every rule here: a
 *    figure turns into the next a stroke or a line of it at a time.
 * 9. It is judged first at its real size, at 1x and 2x, by day and by
 *    night, in a row beside words; then at 12 times, a square at a time.
 *
 * Their sources: PixyPlace, "How to draw clean pixel art lines and curves"
 * (1, 3, 4, 9: pixyplace.com/guides/pixel-art-lines); Pixelarticons and
 * Nucleo's pixel set, each solid squares of 2px on a strict grid with lines
 * one square wide (1, 5, 6); Susan Kare's Macintosh icons and Chicago,
 * drawn on graph paper from upright, level and 45° lines, seen large and at
 * full size side by side (3, 9: smithsonianmag.com).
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
  /** Its squares stand edge to edge, with no gap, at every ratio. */
  solid?: true;
}

/**
 * The sizes every piece is drawn at: a row's (3px squares on a 4px step), a
 * list's (4px on 6px), and a status dot's beside a line of words (2px on
 * 3px, the list's share of square to step), whose 5×5 stands 14px.
 *
 * `fine` is for a figure that is a shape of its own at a status dot's size
 * (a task's list, a to-do's box and its tick): 7×7 of the status dot's own
 * 2px squares, edge to edge, so it stands in the 5×5's 14px with an inside
 * for a figure to be drawn in. A gap would be a pixel at 2x and nothing at
 * 1x, one figure a mesh on a phone and a stroke on a desk; edge to edge it
 * is the same drawing on every screen. Its step is a hair over 2px so that
 * at 1.25x it takes three device pixels, not two.
 */
export const GEOMETRY = {
  fine: { pitch: 2.1, dot: 2.1, solid: true },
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
  /** A mark holds this long before it turns into a glyph. */
  hold: 2000,
  /** A glyph (an "!", a cross) holds this long before it turns back. */
  glyph: 1200,
  /** A light running round a rim moves one dot a step, and a turn a row. */
  step: 62,
  /** The wave out to dark, and its steps. */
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

/** The levels the notation's characters stand for. */
const NOTATION: Record<string, number> = { "#": 1, "+": 0.6, "-": 0.45 };

/**
 * A bitmap's levels: '#' full ink, '+' a softer square of the figure, '-'
 * one still to come, '.' none. Nothing is asked of it: a figure is read by
 * `art`, and one that bends the rules on purpose says why where it is drawn.
 */
export const parse = (rows: readonly string[]): Levels =>
  [...rows.join("")].map((ch) => NOTATION[ch] ?? 0);

/**
 * A drawn figure's levels, `parse`'s and 'o' for the frame it stands in, at
 * `frame`. It throws on a doubled square (one of four that close a block, or
 * a turn of the line with an arm shorter than three, which would meet at its
 * corners without it) and on a line that touches its frame.
 */
export function art(rows: readonly string[], frame = 0.45): Levels {
  const has = (x: number, y: number, kinds: string) =>
    kinds.includes(rows[y]?.[x] || " ");
  const lit = (x: number, y: number) => has(x, y, "#+");
  /** How far the line runs through a square, along one axis. */
  const run = (x: number, y: number, dx: number, dy: number) => {
    let length = 1;
    for (const way of [-1, 1]) {
      let k = way;
      while (lit(x + k * dx, y + k * dy)) {
        length += 1;
        k += way;
      }
    }
    return length;
  };
  const wrong = (what: string, x: number, y: number) =>
    new Error(
      `${what} at column ${x + 1}, row ${y + 1} of\n${rows.join("\n")}`
    );
  return rows.flatMap((row, y) =>
    [...row].map((ch, x) => {
      if (ch === "o") {
        return frame;
      }
      if (lit(x, y)) {
        const across = run(x, y, 1, 0);
        const down = run(x, y, 0, 1);
        const block = lit(x + 1, y) && lit(x, y + 1) && lit(x + 1, y + 1);
        if (block || (across > 1 && down > 1 && Math.min(across, down) < 3)) {
          throw wrong("A doubled square", x, y);
        }
        const near = [-1, 0, 1];
        if (near.some((dy) => near.some((dx) => has(x + dx, y + dy, "o")))) {
          throw wrong("A line against its frame", x, y);
        }
      }
      return NOTATION[ch] ?? 0;
    })
  );
}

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
 * the top left, as a panel refreshing, each cell at its own moment, the
 * last step the whole of the next.
 */
export function wave(c: Ctx, from: Levels, to: Levels): Frame[] {
  const span = 2 * (c.n - 1);
  const S = TEMPO.waveSteps;
  return Array.from({ length: S }, (_, s) => {
    const front = ((s + 1) / S) * span;
    return {
      d: TEMPO.wave / S,
      l: from.map((v, i) => (c.x(i) + c.y(i) <= front ? at(to, i) : v)),
    };
  });
}

/**
 * The turn: one picture gives way to the next a row at a time from the top,
 * a dark row between the two, so neither touches the other. Its last step
 * is still short of the next picture's last row.
 */
const turn = (c: Ctx, from: Levels, to: Levels): Frame[] =>
  Array.from({ length: c.n }, (_, dark) => ({
    d: TEMPO.step,
    l: from.map((v, i) => {
      const row = c.y(i);
      if (row === dark) {
        return 0;
      }
      return row < dark ? at(to, i) : v;
    }),
  }));

/**
 * A picture alternating with a glyph in its own LEDs: the picture holds,
 * turns into the glyph, the glyph holds, and it turns back.
 */
export const alternate = (c: Ctx, picture: Levels, glyph: Levels): Frame[] => [
  { l: picture, d: TEMPO.hold },
  ...turn(c, picture, glyph),
  { l: glyph, d: TEMPO.glyph },
  ...turn(c, glyph, picture),
];

/** The side of the fine grid (`GEOMETRY.fine`). */
export const FINE = 7;

/**
 * The kit's check, "!" and cross, one drawing each in two cuts, as a letter
 * has one for each size: on the 5×5 every glyph and agent's mark is drawn
 * on, and on the fine 7×7. The check comes down at 45° to its foot and goes
 * up at 45° twice as far or more; the "!" is a stem, a gap and a dot; the
 * cross is its two diagonals. The 5×5's check and "!" are also the ones a
 * to-do's box holds (todos.ts).
 */
const GLYPHS = {
  check: {
    5: [".....", "....#", "...#.", "#.#..", ".#..."],
    7: [
      ".......",
      "......#",
      ".....#.",
      "#...#..",
      ".#.#...",
      "..#....",
      ".......",
    ],
  },
  bang: {
    5: ["..#..", "..#..", "..#..", ".....", "..#.."],
    7: [
      "...#...",
      "...#...",
      "...#...",
      "...#...",
      "...#...",
      ".......",
      "...#...",
    ],
  },
  cross: {
    5: ["#...#", ".#.#.", "..#..", ".#.#.", "#...#"],
    7: [
      "#.....#",
      ".#...#.",
      "..#.#..",
      "...#...",
      "..#.#..",
      ".#...#.",
      "#.....#",
    ],
  },
} as const;

/** A glyph's picture on the `n` grid, at full ink. */
export const glyphOf = (n: 5 | 7, kind: keyof typeof GLYPHS): Levels =>
  art(GLYPHS[kind][n]);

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
