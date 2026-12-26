/**
 * The agent marks (the live dot-matrix avatars, direction A, the owner's
 * pick on artifact 1bca6125, from its generator's emblems.ts): each agent's
 * 5×5 bitmap, the square its Idle blink lives in, and the frames each state
 * plays. Working is each agent's own motion, derived from its shape (angle,
 * distance, stroke order, rim); Thinking, Needs you, Done and Failed are
 * the language's shared rules played on each agent's own dots, and Away
 * holds its silhouette dimmed and still.
 */
import {
  alternate,
  art,
  at,
  blink,
  type Ctx,
  clamp,
  ctx,
  type Frame,
  glyphOf,
  type Levels,
  LIT_MIN,
  parse,
  sample,
  TAU,
  TEMPO,
  tail,
  thinking,
} from "./language";

const N = 5;

/** The states an agent's mark says, as the kit names them. */
export const AGENT_STATES = [
  "idle",
  "working",
  "thinking",
  "needs",
  "done",
  "failed",
  "away",
] as const;
export type AgentState = (typeof AGENT_STATES)[number];

interface Agent {
  /** Why it is drawn against a rule (language.ts), when it is: its bitmap is then read unchecked. */
  bends?: string;
  bmp: string[];
  /** The square Idle blinks, as [x, y]: the eye or the core. */
  heart: [number, number];
  key: string;
  /** Moves dots (a nod, a cursor) instead of light, so no floor is laid under it. */
  posed?: boolean;
  seed: number;
  work: (c: Ctx) => Frame[];
}

/** The spark spins: a light sweeps clockwise round the rays, the core holds. */
function spin(c: Ctx): Frame[] {
  return sample(16, 1280, (t) => {
    const head = TAU * t;
    return c.R.map((r, i) => {
      if (!r) {
        return 0;
      }
      if (c.dist(i) < 0.8) {
        return 1;
      }
      const behind = (((head - c.ang(i)) % TAU) + TAU) % TAU;
      return r * (0.4 + 0.6 * Math.exp(-behind / 1.05));
    });
  });
}

/** The star twinkles: a ripple leaves the core and flares at the tips. */
function ripple(c: Ctx): Frame[] {
  return sample(14, 1120, (t) => {
    const w = t * (c.maxd + 1.6) - 0.6;
    return c.R.map((r, i) => {
      if (!r) {
        return 0;
      }
      const d = c.dist(i);
      if (d < 0.8) {
        return 0.55 + 0.45 * Math.cos(TAU * t) ** 2;
      }
      const crest = Math.exp(-((d - w) ** 2) / 0.55);
      return clamp(r * 0.4 + crest * (0.4 + 0.6 * (d / c.maxd)));
    });
  });
}

/**
 * The frame orbits: a comet runs clockwise round the outer square, a step
 * a dot, while the core breathes against it.
 */
export function orbit(c: Ctx, floor = 0.4): Frame[] {
  const { n } = c;
  const rim = c.lit
    .filter(
      (i) =>
        c.x(i) === 0 || c.y(i) === 0 || c.x(i) === n - 1 || c.y(i) === n - 1
    )
    .sort((a, b) => c.ang(a) - c.ang(b));
  const core = c.lit.filter((i) => !rim.includes(i));
  const count = rim.length;
  return sample(count, count * TEMPO.step, (t) => {
    const h = t * count;
    const l = c.R.map(() => 0);
    rim.forEach((cell, j) => {
      const behind = (((h - j) % count) + count) % count;
      l[cell] = Math.max(at(c.R, cell) * floor, tail(behind));
    });
    // peaks as the head turns a corner
    const corner = Math.cos(TAU * 4 * t);
    for (const cell of core) {
      l[cell] = at(c.R, cell) * (0.5 + 0.5 * corner);
    }
    return l;
  });
}

/** π is written: the bar draws left to right, both legs drop, it holds, then lets go. */
function write(c: Ctx): Frame[] {
  const top = Math.min(...c.lit.map(c.y));
  const bot = Math.max(...c.lit.map(c.y));
  const xs = c.lit.filter((i) => c.y(i) === top).map(c.x);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const stroke = (i: number) =>
    c.y(i) === top
      ? ((c.x(i) - x0) / (x1 - x0)) * 0.45
      : 0.45 + ((c.y(i) - top) / (bot - top)) * 0.55;
  return sample(20, 1700, (t) => {
    const h = (t / 0.66) * 1.12;
    return c.R.map((r, i) => {
      if (!r) {
        return 0;
      }
      if (t > 0.9) {
        return r * 0.35;
      }
      const k = stroke(i);
      if (k > h) {
        return r * 0.35;
      }
      return h - k < 0.16 ? 1 : r * 0.8;
    });
  });
}

/** The prompt types: the cursor fills, blinks, the chevron kicks right as the line is entered, and the line clears. */
function prompt(c: Ctx): Frame[] {
  const { n } = c;
  const bot = Math.max(...c.lit.map(c.y));
  const under = c.lit
    .filter((i) => c.y(i) === bot && c.x(i) > 1)
    .sort((a, b) => c.x(a) - c.x(b));
  const chev = c.lit.filter((i) => !under.includes(i));
  const base = () => {
    const l = c.R.map(() => 0);
    for (const i of chev) {
      l[i] = at(c.R, i);
    }
    return l;
  };
  const full = () => {
    const l = base();
    for (const cell of under) {
      l[cell] = 1;
    }
    return l;
  };
  const frames: Frame[] = [{ l: base(), d: 220 }];
  under.forEach((_, k) => {
    const l = base();
    under.slice(0, k + 1).forEach((cell, j) => {
      l[cell] = j === k ? 1 : 0.6;
    });
    frames.push({ l, d: 120 });
  });
  frames.push(
    { l: full(), d: 180 },
    { l: base(), d: 130 },
    { l: full(), d: 180 }
  );
  const kicked = c.R.map(() => 0);
  for (const i of chev) {
    kicked[i + 1 < (c.y(i) + 1) * n ? i + 1 : i] = 1;
  }
  frames.push({ l: kicked, d: 90 }, { l: base(), d: 110 });
  return frames;
}

/** The crow nods twice as if pecking, then opens his beak and caws twice. */
function crow(rest: Levels, nod: Levels, caw: Levels): Frame[] {
  return [
    { l: rest, d: 300 },
    { l: nod, d: 110 },
    { l: rest, d: 110 },
    { l: nod, d: 110 },
    { l: rest, d: 300 },
    { l: caw, d: 170 },
    { l: rest, d: 100 },
    { l: caw, d: 170 },
    { l: rest, d: 480 },
  ];
}

const CAW = [".##..", "####.", "#.###", "###+.", "##..."];

/** Every agent with a mark of its own, in the order the board shows them. */
export const AGENTS: Agent[] = [
  {
    key: "caw",
    // a crow's head in profile, facing right: a round crown, the eye a gap,
    // a strong beak jutting two dots past the head with a dim wedge under
    // its base, cut off at the neck
    bends: "a filled shape, not a line",
    bmp: CAW,
    heart: [1, 2],
    seed: 67,
    posed: true,
    work: () =>
      crow(
        parse(CAW),
        // the head dips, the beak drops a row
        parse([".##..", "####.", "#.#..", "#####", "##.+."]),
        // the beak opens: the upper mandible up a row, the lower down
        parse([".##..", "#####", "#.#..", "#####", "##..."])
      ),
  },
  {
    key: "claude",
    // bright diagonals crossing at one core dot, dim rays on the axes between
    bends:
      "its dim squares close the middle; without them it is a cross, which says failed",
    bmp: ["#.+.#", ".#+#.", "++#++", ".#+#.", "#.+.#"],
    heart: [2, 2],
    seed: 11,
    work: spin,
  },
  {
    key: "codex",
    // `>_`, a clear square between the two signs
    bmp: ["#....", ".#...", "..#..", ".#...", "#..##"],
    heart: [4, 4],
    seed: 23,
    posed: true,
    work: prompt,
  },
  {
    key: "opencode",
    // its logo: a frame, its lower two rows filled dim, the row over them open
    bends: "its core is a fill against the frame, as its logo's is",
    bmp: ["#####", "#...#", "#+++#", "#+++#", "#####"],
    heart: [2, 2],
    seed: 37,
    work: (c) => orbit(c),
  },
  {
    key: "pi",
    // π, the bar overhanging both legs, the left foot curled out
    bmp: ["#####", ".#.#.", ".#.#.", ".#.#.", "#..#."],
    heart: [4, 0],
    seed: 41,
    work: write,
  },
  {
    key: "gemini",
    // a bright core with dim tips
    bends:
      "its dim squares round it to a star; without them it is a plus sign, which says add",
    bmp: ["..+..", ".+#+.", "+###+", ".+#+.", "..+.."],
    heart: [2, 2],
    seed: 53,
    work: ripple,
  },
  {
    key: "other",
    // any other agent: a ring round a core, in the neutral ink
    bmp: [".###.", "#...#", "#.#.#", "#...#", ".###."],
    heart: [2, 2],
    seed: 79,
    work: (c) => orbit(c),
  },
];

/**
 * The reader's own mark on their turns (Who), on an agent mark's tile at
 * its dot size: a person's head over their shoulders, the shoulders' ends
 * dim so they slope (the owner's pick on the parts page's calls,
 * 2026-12-04: "pixelated same style icon of the person"). A filled shape,
 * not a line, so read unchecked. It stands still: the reader's turns are
 * said, never at work.
 */
export const READER = parse([".###.", ".###.", ".....", "+###+", "#####"]);

/** Thinking's dimmed silhouette and its sparks' afterglow; Working's floor under a moving light. */
const THINK = { floor: 0.45, glow: 0.75 };
const WORK_FLOOR = 0.45;
/**
 * Away's silhouette: the machine is not there to answer, so nothing moves
 * and the mark stands dimmed, the quietest an agent's mark is (the status
 * glyph's away, an empty seat held still: statuses.ts `away`).
 */
const AWAY_LEVEL = 0.45;

/** The frames an agent's mark plays in a state, and its silhouette. */
export function agentFrames(
  agent: Agent,
  state: AgentState
): { frames: Frame[]; shape: Levels } {
  const R = agent.bends ? parse(agent.bmp) : art(agent.bmp);
  const c = ctx(N, R);
  const raw = ((): Frame[] => {
    switch (state) {
      case "idle":
        return blink(R, [agent.heart[1] * N + agent.heart[0]]);
      case "working":
        return agent.work(c).map((f) => ({
          d: f.d,
          l: agent.posed
            ? f.l
            : f.l.map((v, i) =>
                at(R, i) ? Math.max(v, at(R, i) * WORK_FLOOR) : v
              ),
        }));
      case "thinking":
        return thinking(c, agent.seed, THINK);
      case "needs":
        return alternate(c, R, glyphOf(N, "bang"));
      // finished: it turns into a check and back, once, and rests whole
      // (dot-matrix.ts plays it once, `dm-once`)
      case "done":
        return [
          ...alternate(c, R, glyphOf(N, "check")),
          { l: R, d: TEMPO.step },
        ];
      case "away":
        return [{ l: R.map((v) => v * AWAY_LEVEL), d: TEMPO.beat }];
      case "failed":
        return alternate(c, R, glyphOf(N, "cross"));
    }
  })();
  // a dot of the shape that is lit stays at LIT_MIN or more; a dot outside
  // it (a glyph's) ramps from dark freely
  return {
    shape: R,
    frames: raw.map((f) => ({
      d: f.d,
      l: f.l.map((v, i) => (at(R, i) && v > 0 ? Math.max(v, LIT_MIN) : v)),
    })),
  };
}
