/**
 * The dot-matrix status glyphs' frames (the owner's pick on artifact
 * 5b3d81ce, B · Micro-glyph), as the dot-matrix generator plays them: a
 * frame is each cell's level, 0 to 1, and how long it holds, in ms. A 4×4
 * grid draws a real mark (a check, a cross, an exclamation with its dot,
 * gears, a queue filling) at 16px and up; at 12px the 3×3 grid keeps every
 * dot legible. Ported from the preview's generator (patterns.ts there).
 */

interface Frame {
  d: number;
  l: number[];
}

export interface Pattern {
  frames: Frame[];
  /** Keeps moving under reduced motion: an indeterminate spinner keeps turning. */
  keep?: boolean;
  n: number;
  /** Plays once and holds its last frame. */
  once?: boolean;
  /** The frame shown still under reduced motion. */
  rest: number;
}

/** The 3×3 grid's rim, clockwise from the top left. */
const P3 = [0, 1, 2, 5, 8, 7, 6, 3];
/** The 4×4 grid's rim, clockwise from the top left. */
const P4 = [0, 1, 2, 3, 7, 11, 15, 14, 13, 12, 8, 4];

type Levels = Record<number, number>;

const blank = (n: number): number[] => new Array<number>(n * n).fill(0);

const fr = (n: number, d: number, sparse: Levels): Frame => {
  const l = blank(n);
  for (const [cell, level] of Object.entries(sparse)) {
    l[Number(cell)] = level;
  }
  return { l, d };
};

const set = (cells: number[], v: number): Levels =>
  Object.fromEntries(cells.map((c) => [c, v]));

const merge = (...parts: Levels[]): Levels => {
  const out: Levels = {};
  for (const part of parts) {
    for (const [cell, level] of Object.entries(part)) {
      const at = Number(cell);
      out[at] = Math.max(out[at] ?? 0, level);
    }
  }
  return out;
};

const quantise = (v: number, steps: number) => Math.round(v * steps) / steps;

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
const lcm = (a: number, b: number) => (a * b) / gcd(a, b);

const at = (list: number[], index: number): number => list[index] ?? 0;

/**
 * An elastic comet round the rim: the head surges and brakes once a lap;
 * the tail is a fixed time behind it, so it stretches to about four cells
 * at speed and shrinks to about one and a half as the head brakes. With
 * `core`, the centre warms with speed.
 */
function comet(
  n: number,
  rim: number[],
  o: {
    core?: boolean;
    laps?: number;
    quant: number;
    samples: number;
    T: number;
  }
): Frame[] {
  const count = rim.length;
  const laps = o.laps ?? 2;
  const a = 0.72;
  const w = 2 * Math.PI * laps;
  const frames: Frame[] = [];
  for (let s = 0; s < o.samples; s += 1) {
    const u = s / o.samples;
    const head = count * laps * (u + (a / w) * Math.sin(w * u));
    const v = 1 + a * Math.cos(w * u);
    const speed = (v - (1 - a)) / (2 * a);
    const tail = 1.4 + 2.8 * speed;
    const l = blank(n);
    for (let j = 0; j < count; j += 1) {
      const behind = (((head - j) % count) + count) % count;
      let level = 0;
      if (behind < 1) {
        level = 1;
      } else if (behind < tail + 1) {
        level = (1 - (behind - 1) / tail) ** 1.25;
      }
      level = quantise(level, o.quant);
      const cell = at(rim, j);
      l[cell] = Math.max(at(l, cell), level);
    }
    if (o.core) {
      const core = n === 3 ? [4] : [5, 6, 9, 10];
      const warm = quantise(0.42 * speed ** 1.6, o.quant);
      for (const c of core) {
        l[c] = Math.max(at(l, c), warm);
      }
    }
    frames.push({ l, d: o.T / o.samples });
  }
  return frames;
}

/**
 * Agents walking adjacent cells on paths of different lengths, each leaving
 * a short afterglow: a cluster that migrates and regroups, never in step.
 */
function agents(
  n: number,
  paths: number[][],
  levels: number[],
  durations: number[],
  glow = 0.28
): Frame[] {
  const count = paths.map((p) => p.length).reduce(lcm, 1);
  const frames: Frame[] = [];
  for (let t = 0; t < count; t += 1) {
    const l = blank(n);
    paths.forEach((path, i) => {
      const cur = at(path, t % path.length);
      const prev = at(path, (t - 1 + path.length) % path.length);
      const level = at(levels, i);
      l[prev] = Math.max(at(l, prev), glow * level);
      l[cur] = Math.max(at(l, cur), level);
    });
    frames.push({ l, d: at(durations, t % durations.length) });
  }
  return frames;
}

const IRREGULAR = [130, 95, 160, 105, 85, 180, 115, 100, 150, 90, 170, 110];

const wrap8 = (i: number) => ((i % 8) + 8) % 8;

// ───────────────────────────── 3×3, at 12px

function working3(): Frame[] {
  const frames: Frame[] = [
    fr(3, 170, { 4: 1 }),
    fr(3, 85, merge(set([1, 3, 5, 7], 1), { 4: 0.35 })),
    fr(3, 85, set(P3, 1)),
    fr(3, 95, merge(set([0, 2, 6, 8], 1), set([1, 3, 5, 7], 0.3))),
  ];
  // Twin counter-rotating streams: one clockwise from the top left, one
  // anticlockwise from the bottom right; the centre fires where they cross.
  for (let i = 1; i <= 8; i += 1) {
    const a = at(P3, i % 8);
    const ap = at(P3, (i - 1) % 8);
    const b = at(P3, wrap8(4 - i));
    const bp = at(P3, wrap8(4 - i + 1));
    frames.push(
      fr(
        3,
        70,
        merge(
          { [ap]: 0.35, [bp]: 0.35 },
          { [a]: 1, [b]: 1 },
          a === b ? { 4: 1 } : {}
        )
      )
    );
  }
  frames.push(
    fr(3, 90, merge(set([0, 2, 6, 8], 0.3), set([1, 3, 5, 7], 0.65), { 4: 1 }))
  );
  return frames;
}

const thinking3 = (): Frame[] =>
  agents(
    3,
    [
      [4, 1, 2, 5, 8, 7, 3, 0],
      [8, 4, 6, 3, 1, 5],
      [2, 5, 4, 3, 6, 7, 4, 1, 0, 3, 4, 1],
    ],
    [1, 0.7, 0.45],
    IRREGULAR
  );

function connecting3(): Frame[] {
  const hand = (a: number, b: number, a2: number, b2: number): Frame[] => [
    fr(3, 130, { [a]: 1, [b]: 1 }),
    fr(3, 100, { [a]: 0.3, [b]: 0.3, [a2]: 1, [b2]: 1 }),
    fr(3, 80, { [a2]: 0.3, [b2]: 0.3, 4: 1 }),
    fr(3, 200, { 4: 1 }),
    fr(3, 90, merge(set([1, 3, 5, 7], 0.6), { 4: 0.45 })),
    fr(3, 90, merge(set([0, 2, 6, 8], 0.3), set([1, 3, 5, 7], 0.15))),
    fr(3, 170, {}),
  ];
  return [...hand(0, 8, 1, 7), ...hand(2, 6, 5, 3)];
}

function needs3(): Frame[] {
  const ping: Frame[] = [
    fr(3, 80, merge({ 4: 1 }, set([1, 3, 5, 7], 0.75))),
    fr(3, 80, merge({ 4: 1 }, set([1, 3, 5, 7], 0.3), set([0, 2, 6, 8], 0.55))),
    fr(3, 80, merge({ 4: 1 }, set([0, 2, 6, 8], 0.2))),
  ];
  return [
    fr(3, 160, { 4: 1 }),
    ...ping,
    fr(3, 110, { 4: 1 }),
    fr(3, 90, { 4: 0.25 }),
    fr(3, 80, { 4: 1 }),
    ...ping,
    fr(3, 620, { 4: 1 }),
  ];
}

const queued3 = (): Frame[] => [
  fr(3, 460, { 6: 0.55 }),
  fr(3, 460, { 6: 0.55, 7: 0.55 }),
  fr(3, 460, { 6: 0.55, 7: 0.55, 8: 0.55 }),
  fr(3, 620, {}),
];

const done3 = (): Frame[] => [
  fr(3, 380, {}),
  fr(3, 75, { 3: 1 }),
  fr(3, 75, { 3: 0.8, 7: 1 }),
  fr(3, 75, { 3: 0.8, 7: 0.8, 5: 1 }),
  fr(3, 90, { 3: 0.8, 7: 0.8, 5: 0.8, 2: 1 }),
  fr(3, 100, set([3, 7, 5, 2], 1)),
];

const failed3 = (): Frame[] => [
  fr(3, 380, {}),
  fr(3, 65, { 0: 1 }),
  fr(3, 65, { 0: 0.8, 4: 1 }),
  fr(3, 110, { 0: 0.8, 4: 0.8, 8: 1 }),
  fr(3, 65, merge(set([0, 4, 8], 0.8), { 2: 1 })),
  fr(3, 90, merge(set([0, 4, 8, 2], 0.8), { 6: 1 })),
  fr(3, 100, set([0, 4, 8, 2, 6], 1)),
];

// ───────────────────────────── 4×4, at 16 and 24px

function working4(): Frame[] {
  // Gears: a comet clockwise round the rim, the core turning the other way.
  const core = [5, 9, 10, 6];
  const frames: Frame[] = [];
  for (let i = 0; i < 12; i += 1) {
    const c = Math.floor(i / 3);
    const levels: Levels = {
      [at(P4, (i + 10) % 12)]: 0.2,
      [at(P4, (i + 11) % 12)]: 0.5,
      [at(P4, i)]: 1,
    };
    levels[at(core, (c + 3) % 4)] = 0.3;
    levels[at(core, c)] = 1;
    frames.push({ l: fr(4, 0, levels).l, d: 75 });
  }
  return frames;
}

const thinking4 = (): Frame[] =>
  agents(
    4,
    [
      [5, 1, 2, 6, 11, 15, 10, 9],
      [12, 8, 4, 9, 14, 13],
      [3, 2, 6, 10, 14, 13, 9, 8, 4, 5, 6, 7],
      [15, 14, 10, 11],
    ],
    [1, 0.75, 0.5, 0.3],
    IRREGULAR,
    0.25
  );

function connecting4(): Frame[] {
  const core = [5, 6, 9, 10];
  const hand = (a: number, b: number, a2: number, b2: number): Frame[] => [
    fr(4, 130, { [a]: 1, [b]: 1 }),
    fr(4, 100, { [a]: 0.3, [b]: 0.3, [a2]: 1, [b2]: 1 }),
    fr(4, 220, set(core, 1)),
    fr(4, 90, merge(set(core, 0.4), set(P4, 0.7))),
    fr(4, 90, set(P4, 0.25)),
    fr(4, 180, {}),
  ];
  return [...hand(0, 15, 5, 10), ...hand(3, 12, 6, 9)];
}

function needs4(): Frame[] {
  const bang = [1, 2, 5, 6, 13, 14];
  const rim = [0, 3, 4, 7, 8, 11, 12, 15];
  return [
    fr(4, 90, set([1, 2], 1)),
    fr(4, 90, set([1, 2, 5, 6], 1)),
    fr(4, 140, merge(set([1, 2, 5, 6], 1), set([13, 14], 1))),
    fr(4, 90, merge(set(bang, 1), set(rim, 0.5))),
    fr(4, 90, merge(set(bang, 1), set(rim, 0.18))),
    fr(4, 520, set(bang, 1)),
    fr(4, 110, set(bang, 0.3)),
    fr(4, 520, set(bang, 1)),
    fr(4, 260, {}),
  ];
}

function queued4(): Frame[] {
  // One dot at a time drops down its column and joins the line at the foot.
  const frames: Frame[] = [];
  const v = 0.55;
  for (let c = 0; c < 4; c += 1) {
    const stacked = set(
      Array.from({ length: c }, (_, i) => 12 + i),
      v
    );
    for (let r = 0; r < 4; r += 1) {
      frames.push(
        fr(4, r === 3 ? 360 : 150, merge(stacked, { [r * 4 + c]: v }))
      );
    }
  }
  frames.push(fr(4, 200, set([12, 13, 14, 15], 0.3)));
  frames.push(fr(4, 360, {}));
  return frames;
}

const done4 = (): Frame[] => [
  fr(4, 380, {}),
  fr(4, 75, { 8: 1 }),
  fr(4, 75, { 8: 0.8, 13: 1 }),
  fr(4, 75, { 8: 0.8, 13: 0.8, 10: 1 }),
  fr(4, 90, { 8: 0.8, 13: 0.8, 10: 0.8, 7: 1 }),
  fr(4, 100, set([8, 13, 10, 7], 1)),
];

function failed4(): Frame[] {
  const d1 = [0, 5, 10, 15];
  const d2 = [3, 6, 9, 12];
  const frames: Frame[] = [fr(4, 380, {})];
  d1.forEach((c, i) => {
    frames.push(
      fr(4, i === 3 ? 110 : 55, merge(set(d1.slice(0, i), 0.8), { [c]: 1 }))
    );
  });
  d2.forEach((c, i) => {
    frames.push(
      fr(4, 55, merge(set(d1, 0.8), set(d2.slice(0, i), 0.8), { [c]: 1 }))
    );
  });
  frames.push(fr(4, 100, set([...d1, ...d2], 1)));
  return frames;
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

/** Every status's pattern on each grid, as B · Micro-glyph plays them. */
export const PATTERNS: Record<3 | 4, Record<Status, Pattern>> = {
  3: {
    working: { n: 3, frames: working3(), rest: 0 },
    thinking: { n: 3, frames: thinking3(), rest: 3 },
    loading: {
      n: 3,
      frames: comet(3, P3, { samples: 24, T: 1500, quant: 3, core: true }),
      rest: 6,
      keep: true,
    },
    connecting: { n: 3, frames: connecting3(), rest: 3 },
    needs: { n: 3, frames: needs3(), rest: 1 },
    queued: { n: 3, frames: queued3(), rest: 2 },
    done: { n: 3, frames: done3(), rest: 5, once: true },
    failed: { n: 3, frames: failed3(), rest: 6, once: true },
  },
  4: {
    working: { n: 4, frames: working4(), rest: 0 },
    thinking: { n: 4, frames: thinking4(), rest: 2 },
    loading: {
      n: 4,
      frames: comet(4, P4, { samples: 30, T: 1600, quant: 3, core: true }),
      rest: 8,
      keep: true,
    },
    connecting: { n: 4, frames: connecting4(), rest: 2 },
    needs: { n: 4, frames: needs4(), rest: 5 },
    queued: { n: 4, frames: queued4(), rest: 15 },
    done: { n: 4, frames: done4(), rest: 5, once: true },
    failed: { n: 4, frames: failed4(), rest: 9, once: true },
  },
};
