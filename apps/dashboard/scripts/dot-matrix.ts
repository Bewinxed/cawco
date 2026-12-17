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
 * next, in a window one frame in size: the strip steps by `transform` from
 * frame to frame (`steps(1, end)` at each stop), a frame a whole number of
 * its grid's pitches, so a frame costs the compositor a move and the page
 * no paint or layout. The strip draws two masks over the element's own ink:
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

const fixed = (v: number, digits = 3) => Number(v.toFixed(digits));
const percent = (v: number) => `${fixed(v * 100, 4)}%`;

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

/** The atlases' width, in cells: a shelf holds a few strips side by side. */
const ATLAS_CELLS = 40;
const MARKS_ATLAS = new SheetAtlas();
const SHARED_ATLAS = new SheetAtlas();

interface StripSpec {
  /** The atlas its masks are drawn in: its stylesheet's. */
  atlas: SheetAtlas;
  /** Dots across and down. */
  cols: number;
  frames: Frame[];
  geometry: Geometry;
  /** Its class, and its keyframes' name. */
  id: string;
  /** Keeps moving under reduced motion. */
  keep?: boolean;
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
 * A strip's rules: its window's size, its masks, its custom properties and
 * its keyframes, each stop a frame's place in the strip, held to the next.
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
  const keyframes: string[] = [];
  if (count > 1) {
    props.push(`  --dm-time: ${fixed(time, 0)}ms;`, `  --dm-anim: ${spec.id};`);
    if (spec.phase) {
      props.push(`  --dm-phase: ${spec.phase};`);
    }
    // A stop that shows the frame the one before it holds says nothing:
    // that one's `steps(1, end)` already holds its frame through to the
    // next stop that moves. Written out, the agent marks' held frames were
    // half of agent-mark.css, which every page's stylesheet carries.
    let t = 0;
    const stops: string[] = [];
    order.forEach((frame, i) => {
      if (i === 0 || frame !== order[i - 1]) {
        stops.push(
          `  ${percent(t / time)} { transform: ${shift(frame)}; animation-timing-function: steps(1, end); }`
        );
      }
      t += spec.frames[i]?.d ?? 0;
    });
    const end = spec.once ? (order.at(-1) ?? 0) : (order[0] ?? 0);
    stops.push(`  100% { transform: ${shift(end)}; }`);
    keyframes.push(`@keyframes ${spec.id} {`, ...stops, "}");
  }
  return {
    css: [`.${spec.id} {`, ...props, "}", ...keyframes],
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

// ───────────────────────────── the effort level

/**
 * A model's effort as a level on the glyphs' 5×5: as many rows lit from the
 * bottom as the level reaches (low one, max all five), the top lit row
 * blinking on the idle cursor's beat; none lit for no level.
 */
const EFFORT_STEPS = [0, 1, 2, 3, 4, 5] as const;
const effortCss = GLYPH_GRIDS.flatMap(({ name, n, geometry }) =>
  EFFORT_STEPS.flatMap((level) => {
    const lit = ones(n * n).map((_, i) =>
      Math.floor(i / n) >= n - level ? 1 : 0
    );
    const top = level
      ? Array.from({ length: n }, (_, c) => (n - level) * n + c)
      : [];
    return take(
      `Effort level ${level}, ${n}×${n} ${name === "5d" ? "dot" : "row"}`,
      strip({
        atlas: SHARED_ATLAS,
        id: `dm-${name}-effort-${level}`,
        cols: n,
        rows: n,
        geometry,
        frames: level ? blink(lit, top) : [{ d: 1, l: lit }],
        shape: ones(n * n),
        rest: lit,
        ramp: true,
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

/**
 * Stretches of one bar, each its own ink (ui/dot-chart `DotLanes`): a
 * stretch runs from the share `--dm-from` to `--dm-to`, both
 * landing on whole columns as the bar's own fill does, so two that meet
 * share no column and leave none unlit between them. One that runs to the
 * bar's end ends on its last square, as the track does, and never a
 * column's gap past it. One shorter than a column still lights the column it
 * starts in: what is there for any time is drawn.
 */
const columnAt = (share: string) =>
  `round(down, calc((100% + ${BAR.pitch - BAR.dot}px) * var(${share}, 0) + 0.5px), ${BAR.pitch}px)`;
const stretchCss = [
  ".dm-bar > .dm-bar-stretch {",
  `  left: min(${columnAt("--dm-from")}, 100% - ${BAR.dot}px);`,
  `  inline-size: max(${BAR.dot}px, min(${columnAt("--dm-to")}, 100%) - ${columnAt("--dm-from")});`,
  "}",
];

// ───────────────────────────── the lanes

/**
 * Lanes of time, one above the next on one grid (ui/dot-chart `DotLanes`),
 * each `--dm-rows` squares tall: a lane is a bar whose stretches are when it
 * is lit. The last row's gap is transparent, so lanes meet on the step.
 */
const laneCss = [
  "/* A box as wide as the whole columns its room holds, so what stands in it",
  "   with a lane ends where the lane's last square does. */",
  ".dm-columns {",
  `  inline-size: calc(round(down, 100% + ${BAR.pitch - BAR.dot}px, ${BAR.pitch}px) - ${BAR.pitch - BAR.dot}px);`,
  "}",
  ".dm-lanes {",
  "  display: block;",
  `  block-size: calc(var(--dm-lanes) * var(--dm-rows) * ${BAR.pitch}px);`,
  "}",
  ".dm-lanes > .dm-bar {",
  "  position: relative;",
  "  display: block;",
  `  block-size: calc(var(--dm-rows) * ${BAR.pitch}px);`,
  "}",
  "/* Where a lane answers the pointer: its own squares and the gap under",
  "   them, the first and the last out to the edges of the row the chart is",
  "   centred in (theme.css `--spacing-runway-row`). */",
  ".dm-lane-hit {",
  "  position: absolute;",
  "  inset-inline: 0;",
  `  top: calc(var(--dm-at) * var(--dm-rows) * ${BAR.pitch}px);`,
  `  bottom: calc(100% - (var(--dm-at) + 1) * var(--dm-rows) * ${BAR.pitch}px);`,
  "}",
  ".dm-lane-hit[data-first] {",
  "  top: min(0px, calc(50% - var(--spacing-runway-row) / 2));",
  "}",
  ".dm-lane-hit[data-last] {",
  "  bottom: min(0px, calc(50% - var(--spacing-runway-row) / 2));",
  "}",
  "/* Lit, but not the one in use: the language's dim level. */",
  ".dm-bar-dim {",
  "  opacity: 0.45;",
  "}",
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
  "/* The strip, stepped by transform; a loop stands where the wall clock",
  "   does in it (`--loop-at`, motion/in-step), at its own phase. A running",
  "   loop has its compositor layer for as long as it runs; one that stands",
  "   still (away, out of view, less motion) is drawn with the page: kept",
  "   on a layer of its own (`will-change`), each still mark put everything",
  "   drawn after it on a layer too. */",
  ".dm-strip {",
  "  position: absolute;",
  "  left: 0;",
  "  top: 0;",
  "  inline-size: 100%;",
  "  block-size: calc(var(--dm-frames) * var(--dm-step));",
  "  animation-name: var(--dm-anim, none);",
  "  animation-duration: var(--dm-time, 0s);",
  "  animation-iteration-count: infinite;",
  "  animation-fill-mode: both;",
  "  animation-delay: calc(var(--loop-at, 0s) - var(--dm-time, 0s) * var(--dm-phase, 0));",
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
  ".dm-once {",
  "  animation-iteration-count: 1;",
  "  animation-delay: 0s;",
  "}",
  "/* Settled: a done or failed mark, once its wave has landed, breathes its",
  "   lit squares on a long beat, quieter than any status at work: opacity",
  "   alone, on the compositor, from the moment the wave ends (the owner's",
  '   pin on the still check and cross: "there should be an animation for',
  '   check and cross too, more subtle"). */',
  ".dm-once::after {",
  "  animation: dm-settled calc(var(--duration-loop) * 3) var(--ease-in-out) var(--dm-time, 0s) infinite alternate both;",
  "}",
  "@keyframes dm-settled {",
  "  to {",
  "    opacity: 0.6;",
  "  }",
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
  "   keeps turning (The Reduced Motion Rule). */",
  "@media (prefers-reduced-motion: reduce) {",
  "  .dm-strip:not(.dm-keep) {",
  "    animation: none;",
  "    transform: var(--dm-rest);",
  "  }",
  "  .dm-once::after {",
  "    animation: none;",
  "  }",
  "}",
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
    ...effortCss,
    ...barCss,
    ...stretchCss,
    ...laneCss,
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
