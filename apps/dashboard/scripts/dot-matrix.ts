/**
 * `bun run dot-matrix`: writes src/lib/tokens/dot-matrix.css, every piece
 * of the kit's one dot-matrix language (scripts/lib/dot-matrix/language.ts,
 * the live agent avatars' direction A, the owner's pick on artifact
 * 1bca6125): the agent marks (ui/agent-mark), the reader's mark (Who), the
 * status glyphs (LiveDot, Spinner) and the progress bar. With
 * `--check` (part of `bun run check`) it writes nothing and fails when the
 * committed file is not what the frames make.
 *
 * Each animated piece is a strip of its distinct frames, one under the
 * next, in a window one frame in size, a frame a whole number of its
 * grid's pitches down. What moves it is the one dot clock
 * (motion/dot-clock.ts), never a CSS animation: it reads each strip's
 * timeline from the frame tables written beside the stylesheets
 * (tokens/dot-matrix-frames.ts, tokens/agent-mark-frames.ts), wakes at the
 * next change of any mark on show and writes that mark's frame as its one
 * `transform`, so between changes neither the page nor the compositor does
 * any work. A running CSS loop never rests: the compositor drew every
 * display frame while one ran (Chromium, WebKit's threaded compositor),
 * and where Core Animation can't run a stepped one (iOS) the page restyled
 * it at each step. The strip draws two masks over the element's own ink:
 * the lit squares at their levels, and under them the unlit squares at the
 * ink's `--dot-off` share (theme.css), each frame drawing its own, read from
 * its grid's atlas (lib/dot-matrix/atlas.ts, a PNG in a data URL, so it
 * reaches a shadow root's or a canvas frame's tree). Every square stands on
 * whole CSS pixels, so on whole device pixels at 1x, 2x and 3x.
 */
import { formatText } from "../../../scripts/fmt";
import {
  AGENT_STATES,
  AGENTS,
  type AgentState,
  agentFrames,
  READER,
} from "./lib/dot-matrix/agents";
import { Atlas, alphaOf, gridTile } from "./lib/dot-matrix/atlas";
import {
  at,
  blink,
  type Frame,
  fine,
  GEOMETRY,
  type Geometry,
  type Levels,
  quantise,
  sideOf,
} from "./lib/dot-matrix/language";
import { N, PATTERNS, STATUSES } from "./lib/dot-matrix/statuses";
import { writeOrCheck } from "./lib/generated";

const OUT = "src/lib/tokens/dot-matrix.css";
const MARKS = "src/lib/tokens/agent-mark.css";
const OUT_FRAMES = "src/lib/tokens/dot-matrix-frames.ts";
const MARKS_FRAMES = "src/lib/tokens/agent-mark-frames.ts";

const fixed = (v: number, digits = 3) => Number(v.toFixed(digits));

/**
 * A stylesheet's atlases, one for each grid its strips stand on, and the
 * strips that read each (their classes).
 */
class SheetAtlas {
  readonly #grids = new Map<
    number,
    { atlas: Atlas; dot: number; strips: string[] }
  >();

  /** The atlas of the grid `g`, its strip `id` among its readers. */
  of(g: Geometry, id: string): Atlas {
    let one = this.#grids.get(g.pitch);
    if (!one) {
      one = { atlas: new Atlas(ATLAS_CELLS), dot: g.dot, strips: [] };
      this.#grids.set(g.pitch, one);
    }
    one.strips.push(id);
    return one.atlas;
  }

  /**
   * The sheet's rules drawing its strips, one for each grid: the grid's
   * atlas, and under it the grid's tile, repeated, which cuts each cell's
   * pitch-square block to its dot square. Each written once its strips are
   * placed, each picture named once, in the one rule its strips' masks
   * read it from: carried in a custom property, or beside a `var()` in the
   * declaration, the whole value is parsed again for each element, and a
   * session page's first layout doubled.
   */
  css(): string[] {
    return [...this.#grids].flatMap(([pitch, { atlas, dot, strips }]) => {
      const windows = `:is(${strips.map((id) => `.${id}`).join(", ")})`;
      return [
        `/* The ${pitch}px grid's atlas, a pixel a cell, and its dot tile. */`,
        `${windows} > .dm-strip::before,`,
        `${windows} > .dm-strip::after {`,
        `  mask-image: ${atlas.url()}, ${gridTile(pitch, dot)};`,
        `  mask-size: ${atlas.width * pitch}px ${atlas.height * pitch}px, ${pitch}px ${pitch}px;`,
        "}",
      ];
    });
  }
}

/**
 * A frame table: each strip's step down its strip and its timeline, by its
 * class, the timelines written once each (a mark's sizes share one), as a
 * module the dot clock reads.
 */
class FrameTable {
  readonly #lines = new Map<string, string>();
  readonly #strips: [string, number, string][] = [];

  /** Strip `id`, a frame `step` px under the last, playing `line`. */
  add(id: string, step: number, line: DotLine): void {
    const text = lineText(line);
    let name = this.#lines.get(text);
    if (name === undefined) {
      name = `L${this.#lines.size}`;
      this.#lines.set(text, name);
    }
    this.#strips.push([id, step, name]);
  }

  ts(extra: string[] = []): string {
    return [
      ...HEAD_TS,
      'import type { DotLine, DotStrip } from "#lib/platform/motion/dot-clock.js";',
      "",
      ...[...this.#lines].map(
        ([text, name]) => `const ${name}: DotLine = ${text};`
      ),
      "",
      ...extra,
      "/** Each strip's step down its strip, in px, and its timeline, by its class. */",
      "export const STRIPS: Readonly<Record<string, DotStrip>> = {",
      ...this.#strips.map(
        ([id, step, name]) => `  "${id}": { step: ${step}, line: ${name} },`
      ),
      "};",
      "",
    ].join("\n");
  }
}

/**
 * A timeline as the dot clock reads it (motion/dot-clock.ts `DotLine`):
 * its loop's length, and from each moment in it (`at`, ms) the value it
 * shows (`v`: a frame's place in its strip, or a level).
 */
interface DotLine {
  at: number[];
  /** Plays once from its start and holds its last value. */
  once?: true;
  /** Where in its loop it starts, as a share of the loop: a list of them never beats in unison. */
  phase?: number;
  t: number;
  v: number[];
}

const lineText = (line: DotLine): string => {
  const parts = [
    `t: ${line.t}`,
    `at: [${line.at.join(", ")}]`,
    `v: [${line.v.join(", ")}]`,
  ];
  if (line.once) {
    parts.push("once: true");
  }
  if (line.phase) {
    parts.push(`phase: ${line.phase}`);
  }
  return `{ ${parts.join(", ")} }`;
};

/** The atlases' width, in cells: a shelf holds a few strips side by side. */
const ATLAS_CELLS = 40;
const MARKS_ATLAS = new SheetAtlas();
const SHARED_ATLAS = new SheetAtlas();
const MARKS_TABLE = new FrameTable();
const SHARED_TABLE = new FrameTable();

interface StripSpec {
  /** The atlas its masks are drawn in: its stylesheet's. */
  atlas: SheetAtlas;
  /** Dots across and down. */
  cols: number;
  frames: Frame[];
  geometry: Geometry;
  /** Its class, and its frame table's key. */
  id: string;
  /** Plays once and holds its last frame. */
  once?: boolean;
  /** Where in its loop it starts, as a share of the loop: a list of them never beats in unison. */
  phase?: number;
  /** The cells it draws at all; every cell when absent. */
  present?: Levels;
  /** Levels stepped in twentieths (a slow ramp), not the language's levels. */
  ramp?: boolean;
  /** The picture it holds under reduced motion. */
  rest: Levels;
  rows: number;
  /** Its silhouette: a cell of it keeps no unlit square under it while it is lit. */
  shape: Levels;
  /** The frame table its timeline is written in: its stylesheet's. */
  table: FrameTable;
  /** Draws its unlit squares (a piece over a track that has its own does not). */
  unlit?: boolean;
}

interface Made {
  css: string[];
  frames: number;
  /** Its frame's size, in px. */
  h: number;
  /** One loop, in ms. */
  time: number;
  w: number;
}

/**
 * A strip's rules (its window's size, its masks, its custom properties)
 * and its timeline in its frame table: from each moment its frame changes,
 * the frame's place in the strip, held to the next.
 */
function strip(spec: StripSpec): Made {
  const { cols, rows, geometry: g } = spec;
  const q = (v: number) => (spec.ramp ? fine(v) : quantise(v));
  const key = (l: Levels) => l.map(q).join(",");
  const distinct: Levels[] = [];
  const index = new Map<string, number>();
  const add = (l: Levels) => {
    const k = key(l);
    const known = index.get(k);
    if (known !== undefined) {
      return known;
    }
    index.set(k, distinct.length);
    distinct.push(l.map(q));
    return distinct.length - 1;
  };
  const order = spec.frames.map((f) => add(f.l));
  const rest = add(spec.rest);
  const count = distinct.length;
  const w = sideOf(cols, g);
  const h = sideOf(rows, g);
  /** One frame's step down the strip: its rows at the pitch, the last row's gap included. */
  const step = rows * g.pitch;
  const byLevel = new Map<number, [number, number][]>();
  const unlit: [number, number][] = [];
  distinct.forEach((l, fi) => {
    for (let c = 0; c < cols * rows; c += 1) {
      if (spec.present && !at(spec.present, c)) {
        continue;
      }
      const x = c % cols;
      const y = fi * rows + Math.floor(c / cols);
      const v = at(l, c);
      // a cell outside the shape keeps its unlit square under whatever
      // lights it for a moment, so it brightens from the grid's dot
      if (spec.unlit !== false && (v <= 0 || at(spec.shape, c) <= 0)) {
        unlit.push([x, y]);
      }
      if (v > 0) {
        byLevel.set(v, [...(byLevel.get(v) ?? []), [x, y]]);
      }
    }
  });
  const lit = [...byLevel].map(([v, cells]) => ({ alpha: alphaOf(v), cells }));
  const atlas = spec.atlas.of(g, spec.id);
  /** A region's place in the atlas, as the mask's position: its cells at the pitch. */
  const placed = ([x, y]: [number, number]) =>
    `${-x * g.pitch}px ${-y * g.pitch}px`;
  const time = spec.frames.reduce((sum, f) => sum + f.d, 0);
  const shift = (frame: number) => `translateY(${-frame * step}px)`;
  const props = [
    `  --dm-w: ${w}px;`,
    `  --dm-h: ${h}px;`,
    `  --dm-frames: ${count};`,
    `  --dm-rest: ${shift(rest)};`,
    `  --dm-step: ${step}px;`,
    `  --dm-lit-at: ${placed(atlas.place(cols, rows * count, lit))};`,
  ];
  if (spec.unlit !== false) {
    props.push(
      `  --dm-unlit-at: ${placed(atlas.place(cols, rows * count, [{ alpha: 255, cells: unlit }]))};`
    );
  }
  if (count > 1) {
    // A moment that shows the frame the one before it holds says nothing:
    // the clock holds a frame until the next moment that changes it.
    let t = 0;
    const moments: number[] = [];
    const v: number[] = [];
    order.forEach((frame, i) => {
      if (i === 0 || frame !== order[i - 1]) {
        moments.push(fixed(t, 3));
        v.push(frame);
      }
      t += spec.frames[i]?.d ?? 0;
    });
    const line: DotLine = { t: fixed(time, 3), at: moments, v };
    if (spec.once) {
      // Played once, it holds its last frame from the loop's end on.
      const last = order.at(-1) ?? 0;
      if (v.at(-1) !== last) {
        moments.push(fixed(time, 3));
        v.push(last);
      }
      line.once = true;
    }
    if (spec.phase) {
      line.phase = spec.phase;
    }
    spec.table.add(spec.id, step, line);
  }
  return {
    css: [`.${spec.id} {`, ...props, "}"],
    frames: count,
    time: count > 1 ? fixed(time, 0) : 0,
    w,
    h,
  };
}

const made: { piece: string; size: string; frames: number; time: number }[] =
  [];
const take = (piece: string, m: Made) => {
  made.push({ piece, size: `${m.w}×${m.h}px`, frames: m.frames, time: m.time });
  return m.css;
};
const ones = (n: number) => new Array<number>(n).fill(1);

// ───────────────────────────── the agent marks

/**
 * The mark's padding and corner in its tile, per size. The dot tile is the
 * icon scale's 16 step (theme.css `--spacing-icon-16`), the lead column it
 * stands in beside a list row's words: its 14px mark a pixel in.
 */
const TILE = {
  dot: { pad: 1, radius: 3 },
  row: { pad: 3, radius: 3 },
  list: { pad: 4, radius: 5 },
} as const;

/** Idle's blink at its own point in the beat for each agent. */
const phaseOf = (i: number) => fixed((i * 0.29) % 1, 2);

/** Each size's tile round the mark: the mark at its padding, its corner. */
const tileCss = (["dot", "row", "list"] as const).flatMap((size) => {
  const tile = sideOf(5, GEOMETRY[size]) + 2 * TILE[size].pad;
  return [
    `.dm-tile-${size} {`,
    `  inline-size: ${tile}px;`,
    `  block-size: ${tile}px;`,
    `  border-radius: ${TILE[size].radius}px;`,
    "}",
    `.dm-tile-${size} > .dm-win {`,
    `  left: ${TILE[size].pad}px;`,
    `  top: ${TILE[size].pad}px;`,
    "}",
  ];
});

/**
 * A bare glyph's box at a grid's own side (LiveDot `lg`), so its ink is its
 * box: a box larger than the grid by an odd count of pixels can't centre it
 * on a whole pixel, and the room round its ink reads one pixel apart on its
 * two sides (the owner's pin 50 on the design system board: the 19px grid
 * in a 24px box stood 2px in at its start and 3px in at its foot).
 */
const fitCss = (["dot", "row"] as const).flatMap((size) => {
  const side = sideOf(5, GEOMETRY[size]);
  return [
    `.dm-fit-${size} {`,
    `  inline-size: ${side}px;`,
    `  block-size: ${side}px;`,
    "}",
  ];
});

/** The picture a mark holds under reduced motion: Thinking's dimmed first frame, Away's dimmed silhouette, else the mark whole. */
const restOf = (state: AgentState, frames: Frame[], shape: Levels): Levels =>
  state === "thinking" || state === "away" ? (frames[0]?.l ?? shape) : shape;

const agentCss = (["dot", "row", "list"] as const).flatMap((size) =>
  AGENTS.flatMap((agent, i) =>
    AGENT_STATES.flatMap((state: AgentState) => {
      const { frames, shape } = agentFrames(agent, state);
      return take(
        `Agent mark, ${size}, ${agent.key}, ${state}`,
        strip({
          atlas: MARKS_ATLAS,
          table: MARKS_TABLE,
          id: `dm-a-${size}-${agent.key}-${state}`,
          cols: 5,
          rows: 5,
          geometry: GEOMETRY[size],
          frames,
          shape,
          ramp:
            state === "idle" ||
            state === "needs" ||
            state === "done" ||
            state === "failed",
          once: state === "done",
          rest: restOf(state, frames, shape),
          phase: state === "idle" ? phaseOf(i) : undefined,
        })
      );
    })
  )
);

/** The reader's mark (Who): one still frame, at a speaker's line's size, on the dot tile. */
const readerCss = take(
  "Reader mark, dot",
  strip({
    atlas: MARKS_ATLAS,
    table: MARKS_TABLE,
    id: "dm-you-dot",
    cols: 5,
    rows: 5,
    geometry: GEOMETRY.dot,
    frames: [{ l: READER, d: 0 }],
    shape: READER,
    rest: READER,
  })
);

// ───────────────────────────── the status glyphs

/**
 * Each glyph grid a box can draw, smallest first: the agent marks' 5×5 at a
 * status dot's size (14px) and at a row's (19px), drawn from the least box
 * it fits.
 */
const GLYPH_GRIDS = [
  { name: "5d", n: N, geometry: GEOMETRY.dot },
  { name: "5", n: N, geometry: GEOMETRY.row },
] as const;

const glyphCss = GLYPH_GRIDS.flatMap(({ name, n, geometry }) =>
  STATUSES.flatMap((status) => {
    const p = PATTERNS[status];
    return take(
      `Status glyph, ${n}×${n} ${name === "5d" ? "dot" : "row"}, ${status}`,
      strip({
        atlas: SHARED_ATLAS,
        table: SHARED_TABLE,
        id: `dm-${name}-${status}`,
        cols: n,
        rows: n,
        geometry,
        frames: p.frames,
        shape: ones(n * n),
        rest: p.frames[p.rest]?.l ?? [],
        once: p.once,
        ramp: status === "needs" || status === "done" || status === "failed",
      })
    );
  })
);

// ───────────────────────────── the progress bar

const BAR = GEOMETRY.row;
const BAR_H = sideOf(2, BAR);
const barCss = [
  "/* A bar as wide as its steps (ui/progress `steps`): one column each, the",
  "   last ending on a square, its width its content's. */",
  ".dm-bar-steps {",
  `  inline-size: calc(var(--dm-steps) * ${BAR.pitch}px - ${BAR.pitch - BAR.dot}px);`,
  "}",
  "/* The bar: two rows of squares as wide as its box allows whole columns,",
  "   the last ending on a square. Its fill lights whole columns, as many as",
  "   the share done covers (`--dm-share`, 0 to 1). */",
  ".dm-bar {",
  "  position: absolute;",
  "  left: 0;",
  "  top: 0;",
  `  block-size: ${BAR_H}px;`,
  `  inline-size: calc(round(down, 100% + ${BAR.pitch - BAR.dot}px, ${BAR.pitch}px) - ${BAR.pitch - BAR.dot}px);`,
  `  --dm-lit-w: round(down, calc((100% + ${BAR.pitch - BAR.dot}px) * var(--dm-share, 0) + 0.5px), ${BAR.pitch}px);`,
  "}",
  ".dm-bar-track,",
  ".dm-bar-lit {",
  "  position: absolute;",
  "  left: 0;",
  "  top: 0;",
  "  block-size: 100%;",
  "  /* Its grid's tile, a dot a pitch, repeated down its two rows. */",
  `  mask-image: ${gridTile(BAR.pitch, BAR.dot)};`,
  `  mask-size: ${BAR.pitch}px ${BAR.pitch}px;`,
  "  mask-repeat: repeat;",
  "  image-rendering: pixelated;",
  "}",
  ".dm-bar-track {",
  "  inline-size: 100%;",
  "  background-color: color-mix(in oklab, currentColor var(--dot-off), transparent);",
  "}",
  ".dm-bar-lit {",
  "  inline-size: var(--dm-lit-w);",
  "  background-color: currentColor;",
  "}",
  "/* Its leading edge, the column after the fill, blinks like an idle",
  "   mark's cursor; the track draws its unlit squares. */",
  ".dm-bar > .dm-win {",
  "  left: var(--dm-lit-w);",
  "  top: 0;",
  "}",
  ".dm-bar .dm-strip::before {",
  "  content: none;",
  "}",
  ...take(
    "Progress bar's leading edge",
    strip({
      atlas: SHARED_ATLAS,
      table: SHARED_TABLE,
      id: "dm-bar-edge",
      cols: 1,
      rows: 2,
      geometry: BAR,
      frames: blink([0, 0], [0, 1]),
      shape: [0, 0],
      rest: [0, 0],
      ramp: true,
      unlit: false,
    })
  ),
];

// ───────────────────────────── shared rules

const SHARED = [
  "/* A window one frame of its strip in size. */",
  ".dm-win {",
  "  position: absolute;",
  "  inline-size: var(--dm-w);",
  "  block-size: var(--dm-h);",
  "  overflow: hidden;",
  "  contain: strict;",
  "}",
  "/* A glyph's box (LiveDot, Spinner): a container choosing its grid by its",
  "   width, the grid's window centred in it on a whole pixel. A 12px box",
  "   holds the 14px grid a pixel past each side, as a glyph's ink may stand",
  "   past its box: it lays out at its box and paints its whole grid. Its",
  "   size is its own (`contain: size`); the grid asks only its width. */",
  ".dm {",
  "  position: relative;",
  "  display: inline-block;",
  "  flex: none;",
  "  contain: size layout style;",
  "  container-type: inline-size;",
  "}",
  ".dm > .dm-win {",
  "  left: round(down, calc((100% - var(--dm-w)) / 2), 1px);",
  "  top: round(down, calc((100% - var(--dm-h)) / 2), 1px);",
  "}",
  "/* An agent's tile: the mark's window at the tile's padding. */",
  ".dm-tile {",
  "  position: relative;",
  "  flex: none;",
  "}",
  "/* The strip, its frame chosen by the dot clock (motion/dot-clock.ts)",
  "   as its own `transform`, written only when its frame changes (in",
  "   WebKit on a layer of its own while it moves: the clock's `LAYERED`). */",
  ".dm-strip {",
  "  position: absolute;",
  "  left: 0;",
  "  top: 0;",
  "  inline-size: 100%;",
  "  block-size: calc(var(--dm-frames) * var(--dm-step));",
  "}",
  ".dm-strip::before,",
  ".dm-strip::after {",
  '  content: "";',
  "  position: absolute;",
  "  inset: 0;",
  "  /* Its region of its grid's atlas, a cell a pitch-square block at its",
  "     level, cut to the cell's dot square by the grid's tile; both",
  "     unsmoothed, so each square stands on whole device pixels. */",
  "  mask-repeat: no-repeat, repeat;",
  "  mask-composite: intersect;",
  "  image-rendering: pixelated;",
  "}",
  "/* The unlit squares, at the ink's off share; the lit ones over them. */",
  ".dm-strip::before {",
  "  background-color: color-mix(in oklab, currentColor var(--dot-off), transparent);",
  "  mask-position: var(--dm-unlit-at), 0 0;",
  "}",
  ".dm-strip::after {",
  "  background-color: currentColor;",
  "  mask-position: var(--dm-lit-at), 0 0;",
  "}",
  "/* Settled: a done or failed mark, once its wave has landed, breathes its",
  "   lit squares on a long beat, quieter than any status at work (the",
  "   owner's pin on the still check and cross: \"there should be an",
  '   animation for check and cross too, more subtle"): their opacity, the',
  "   dot clock's `--dm-breath` on the strip, in the language's twentieths",
  "   (the frame tables' `SETTLED`). */",
  ".dm-once::after {",
  "  opacity: var(--dm-breath, 1);",
  "}",
  "/* Each grid from the least box it fits in. */",
  ...GLYPH_GRIDS.flatMap((grid, i) => {
    const fits = (k: number) => {
      const one = GLYPH_GRIDS[k];
      return one ? sideOf(one.n, one.geometry) : null;
    };
    const from = i === 0 ? null : fits(i);
    const to = fits(i + 1);
    const query = [
      from === null ? "" : `${from}px <= width`,
      to === null ? "" : `width < ${to}px`,
    ]
      .filter(Boolean)
      .join(" and ");
    const others = GLYPH_GRIDS.filter((one) => one !== grid)
      .map((one) => `.dm-at-${one.name}`)
      .join(", ");
    return [
      `@container (${query.replace(" and ", ") and (")}) {`,
      `  ${others} {`,
      "    display: none;",
      "  }",
      "}",
    ];
  }),
  "/* Less motion: each holds its rest frame, but an indeterminate spinner",
  "   keeps turning (The Reduced Motion Rule): the clock leaves a still",
  "   one's strip to this rule. */",
  "@media (prefers-reduced-motion: reduce) {",
  "  .dm-strip:not(.dm-keep) {",
  "    transform: var(--dm-rest);",
  "  }",
  "}",
];

// ───────────────────────────── the settled breath

/** A theme token's value, as theme.css writes it. */
async function token(name: string): Promise<string> {
  const theme = await Bun.file(
    `${import.meta.dir}/../src/lib/tokens/theme.css`
  ).text();
  const found = theme.match(new RegExp(`${name}:\\s*([^;]+);`, "u"));
  if (!found?.[1]) {
    throw new Error(`theme.css has no ${name}`);
  }
  return found[1].trim();
}

/** A `cubic-bezier()`'s progress at time share `x`, solved by bisection. */
const CUBIC_BEZIER = /cubic-bezier\(([^)]+)\)/u;

function bezier(curve: string): (x: number) => number {
  const n = curve.match(CUBIC_BEZIER)?.[1]?.split(",").map(Number);
  if (n?.length !== 4) {
    throw new Error(`not a cubic-bezier: ${curve}`);
  }
  const [x1 = 0, y1 = 0, x2 = 1, y2 = 1] = n;
  const point = (a: number, b: number, u: number) =>
    3 * a * u * (1 - u) ** 2 + 3 * b * u ** 2 * (1 - u) + u ** 3;
  return (x) => {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 60; i += 1) {
      const mid = (lo + hi) / 2;
      if (point(x1, x2, mid) < x) {
        lo = mid;
      } else {
        hi = mid;
      }
    }
    return point(y1, y2, (lo + hi) / 2);
  };
}

/**
 * A settled mark's breath: its lit squares from whole down to 0.6 and back,
 * each leg three loops long (`--duration-loop`) on `--ease-in-out`, the
 * way back on the curve run backwards (an `alternate` loop), its level in
 * the language's twentieths, so it changes a few times a second.
 */
const SETTLED = await (async (): Promise<DotLine> => {
  const leg = 3 * Number.parseFloat(await token("--duration-loop"));
  const ease = bezier(await token("--ease-in-out"));
  const FLOOR = 0.6;
  const level = (t: number) => {
    const p = t < leg ? ease(t / leg) : ease(1 - (t - leg) / leg);
    return fine(1 - (1 - FLOOR) * p);
  };
  // Each change found to a hundredth of a millisecond.
  const moments: number[] = [0];
  const v: number[] = [level(0)];
  const STEP = 0.01;
  for (let t = STEP; t < 2 * leg; t += STEP) {
    const now = level(t);
    if (now !== v.at(-1)) {
      moments.push(fixed(t, 2));
      v.push(now);
    }
  }
  return { t: 2 * leg, at: moments, v };
})();

const HEAD_TS = [
  "/* Generated by `bun run dot-matrix` (scripts/dot-matrix.ts) from the",
  "   language's frames: each strip's timeline, as the dot clock",
  "   (motion/dot-clock.ts) plays it. Do not edit: change the frames, or the",
  "   script, and rebuild. */",
  "",
];

const HEAD = [
  "/* Generated by `bun run dot-matrix` (scripts/dot-matrix.ts) from the",
  "   language's frames. Do not edit: change the frames, or the script, and",
  "   rebuild. */",
  "",
];

/** The shared rules, the reader's mark, the glyphs, the ring and the bar: every page's. */
const shared = await formatText(
  OUT,
  [
    ...HEAD,
    "@layer components {",
    ...SHARED,
    ...SHARED_ATLAS.css(),
    ...tileCss,
    ...fitCss,
    ...readerCss,
    ...glyphCss,
    ...barCss,
    "}",
    "",
  ].join("\n")
);
/** The agent marks: loaded with the component that draws them. */
const marks = await formatText(
  MARKS,
  [
    ...HEAD,
    "@layer components {",
    ...MARKS_ATLAS.css(),
    ...agentCss,
    "}",
    "",
  ].join("\n")
);

const HEAD_FRAMES_EXTRA = [
  "/** A settled mark's breath (dot-matrix.css `.dm-once::after`): its lit squares' opacity, from the end of its wave. */",
  `export const SETTLED: DotLine = ${lineText(SETTLED)};`,
  "",
];
const sharedFrames = await formatText(
  OUT_FRAMES,
  SHARED_TABLE.ts(HEAD_FRAMES_EXTRA)
);
const marksFrames = await formatText(MARKS_FRAMES, MARKS_TABLE.ts());

if (process.argv.includes("--table")) {
  for (const one of made) {
    console.log(
      `${one.piece}\t${one.size}\t${one.frames} frames\t${one.time}ms`
    );
  }
}

await writeOrCheck({
  made: shared,
  name: "dot-matrix",
  out: OUT,
  standing: `the glyphs', the ring's and the bar's strips, as the language's frames make them`,
  stale: "is unlike what the frames make",
});
await writeOrCheck({
  made: marks,
  name: "dot-matrix",
  out: MARKS,
  standing: `the agent marks' strips, as the language's frames make them (${made.length} strips in all)`,
  stale: "is unlike what the frames make",
});
await writeOrCheck({
  made: sharedFrames,
  name: "dot-matrix",
  out: OUT_FRAMES,
  standing:
    "the glyphs' and the bar's timelines, as the language's frames make them",
  stale: "is unlike what the frames make",
});
await writeOrCheck({
  made: marksFrames,
  name: "dot-matrix",
  out: MARKS_FRAMES,
  standing: "the agent marks' timelines, as the language's frames make them",
  stale: "is unlike what the frames make",
});
