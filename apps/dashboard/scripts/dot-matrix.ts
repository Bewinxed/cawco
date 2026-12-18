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
 * frame to frame, a frame a whole number of its grid's pitches, so a frame
 * costs the compositor a move and the page no paint, layout or style. Each
 * frame is held between a stop where it starts and one where the next
 * starts (`heldStops`). The strip draws two masks over the element's own ink:
 * the lit squares at their levels, and under them the unlit squares at the
 * ink's `--dot-off` share (theme.css), each frame drawing its own, read from
 * its grid's atlas (lib/dot-matrix/atlas.ts, a PNG in a data URL, so it
 * reaches a shadow root's or a canvas frame's tree).
 *
 * Every grid stands on whole device pixels at any ratio (`deviceGrid`): its
 * step and its gap are the language's, each rounded to the screen's own
 * pixel (`--dpx`, design.css), its squares what is left, and every length
 * the pieces are drawn from (a window, a tile's padding, a frame's step, a
 * cell's place in the atlas) a whole count of them.
 */
import { formatText } from "../../../scripts/fmt";
import {
  AGENT_STATES,
  AGENTS,
  type AgentState,
  agentFrames,
  READER,
} from "./lib/dot-matrix/agents";
import { Atlas, alphaOf } from "./lib/dot-matrix/atlas";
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
  TEMPO,
} from "./lib/dot-matrix/language";
import { N, PATTERNS, STATUSES } from "./lib/dot-matrix/statuses";
import { writeOrCheck } from "./lib/generated";

const OUT = "src/lib/tokens/dot-matrix.css";
const MARKS = "src/lib/tokens/agent-mark.css";

const fixed = (v: number, digits = 3) => Number(v.toFixed(digits));
const percent = (v: number) => `${fixed(v * 100, 4)}%`;

/**
 * How long before the next frame a frame is held to, as a share of the
 * loop: the least step a stop's percentage is written to (`percent`, four
 * places), so the move between two frames is as short as the sheet says.
 */
const HOLD = 0.000_001;

/**
 * A stepped loop's keyframes, all eased `linear`: each frame held by a stop
 * where it starts and a stop where the next one starts, less `HOLD` of the
 * loop, the two between them moving it at once (over a millionth of the
 * loop: two microseconds of a two-second loop, which no frame of the screen
 * lands in), and `end` at 100%. Held by a step easing at each stop
 * (`steps(1, end)`) instead, WebKit ran no mark on its compositor and
 * styled every one in every frame, at rest too: the phone's board, 15
 * marks, took 5.3 to 5.5s of CPU in 20s (iOS 27.2 Simulator, 2026-12-13).
 * A frame the one before it shows is no change, so `changes` lists each
 * frame where it first differs: written out, the agent marks' held frames
 * were half of agent-mark.css, which every page's stylesheet carries.
 */
function heldStops(
  property: string,
  changes: { at: number; value: string }[],
  end: string
): string[] {
  const stops = changes.flatMap(({ at: from, value }, i) => {
    const until = changes[i + 1]?.at ?? 1;
    const start = `  ${percent(from)} { ${property}: ${value}; }`;
    return until === 1 && value === end
      ? [start]
      : [start, `  ${percent(until - HOLD)} { ${property}: ${value}; }`];
  });
  return [...stops, `  100% { ${property}: ${end}; }`];
}

/**
 * A length of the language, in CSS px, as the screen draws it: a whole
 * count of its own pixels (`--dpx`, one device pixel as a CSS length,
 * design.css, kept true at any ratio by platform/device-ratio.svelte.ts),
 * one at the least. Held in CSS px, a 3px step was 3.75 device pixels at
 * 1.25x and 4.8 at 1.6x, and nearest neighbour drew one mark's squares 2
 * and 3 device pixels wide, its gaps 1 and 2 (the owner, 2026-12-18: "why
 * do all the dot matrices look off?").
 */
const device = (px: number) => `max(var(--dpx), round(${px}px, var(--dpx)))`;

/** A grid's step and gap on whole device pixels, its squares what is left: every grid's two custom properties. */
const deviceGrid = (g: Geometry) => [
  `  --dm-pitch: ${device(g.pitch)};`,
  `  --dm-gap: ${device(g.pitch - g.dot)};`,
];
const PITCH = "var(--dm-pitch)";
const GAP = "var(--dm-gap)";
/** The side of an `n`-dot run on the grid in force: `sideOf` on whole device pixels. */
const across = (n: number) =>
  n === 1 ? `calc(${PITCH} - ${GAP})` : `calc(${n} * ${PITCH} - ${GAP})`;
/** `n` steps of the grid in force. */
const steps = (n: number) => (n === 0 ? "0px" : `calc(${n} * ${PITCH})`);

/**
 * A stylesheet's atlases, one for each grid its strips stand on, and the
 * strips that read each (their classes).
 */
class SheetAtlas {
  readonly #grids = new Map<
    number,
    { atlas: Atlas; geometry: Geometry; strips: string[] }
  >();

  /** The atlas of the grid `g`, its strip `id` among its readers. */
  of(g: Geometry, id: string): Atlas {
    let one = this.#grids.get(g.pitch);
    if (!one) {
      one = { atlas: new Atlas(ATLAS_CELLS), geometry: g, strips: [] };
      this.#grids.set(g.pitch, one);
    }
    one.strips.push(id);
    return one.atlas;
  }

  /**
   * The sheet's rules drawing its strips, one for each grid: the grid's
   * step and gap on its windows, and its atlas, scaled a step a cell, so a
   * cell is a block of whole device pixels at its level. Each written once
   * its strips are placed, each picture named once, in the one rule its
   * strips' masks read it from and with no `var()` beside it: carried in a
   * custom property, or beside a `var()` in the declaration, the whole
   * value is parsed again for each element, and a session page's first
   * layout doubled.
   */
  css(): string[] {
    return [...this.#grids].flatMap(([pitch, { atlas, geometry, strips }]) => {
      const windows = `:is(${strips.map((id) => `.${id}`).join(", ")})`;
      return [
        `/* The ${pitch}px grid, on whole device pixels, and its atlas, a pixel a cell. */`,
        `${windows} {`,
        ...deviceGrid(geometry),
        "}",
        `${windows} > .dm-strip::before,`,
        `${windows} > .dm-strip::after {`,
        `  mask-image: ${atlas.url()};`,
        `  mask-size: ${steps(atlas.width)} ${steps(atlas.height)};`,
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
  const placed = ([x, y]: [number, number]) => `${steps(-x)} ${steps(-y)}`;
  const time = spec.frames.reduce((sum, f) => sum + f.d, 0);
  /**
   * A frame's place: its share of the strip's own height, which is a whole
   * count of frames. Written through `var(--dm-step)`, a loop running on
   * Chromium's compositor kept the step its keyframes were first resolved
   * with when `--dpx` changed under it at the same zoom, and drew each
   * frame off its squares (css_animations.cc takes a transform loop's
   * lengths again on a change of zoom alone, `transform_zoom_changed`); a
   * share of the strip's height is worked out again as the strip's size
   * changes.
   */
  const shift = (frame: number) =>
    frame === 0
      ? "translateY(0%)"
      : `translateY(${fixed((-frame / count) * 100, 8)}%)`;
  const props = [
    `  --dm-w: ${across(cols)};`,
    `  --dm-h: ${across(rows)};`,
    `  --dm-frames: ${count};`,
    `  --dm-rest: ${shift(rest)};`,
    // One frame's step down the strip: its rows at the pitch, the last row's gap included.
    `  --dm-step: ${steps(rows)};`,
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
    let t = 0;
    const changes: { at: number; value: string }[] = [];
    order.forEach((frame, i) => {
      if (i === 0 || frame !== order[i - 1]) {
        changes.push({ at: t / time, value: shift(frame) });
      }
      t += spec.frames[i]?.d ?? 0;
    });
    const end = spec.once ? (order.at(-1) ?? 0) : (order[0] ?? 0);
    keyframes.push(
      `@keyframes ${spec.id} {`,
      ...heldStops("transform", changes, shift(end)),
      "}"
    );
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

/**
 * Each size's tile round the mark: the mark at its padding, its corner,
 * each on whole device pixels, so the mark stands the same room in from
 * every side.
 */
const tileCss = (["dot", "row", "list"] as const).flatMap((size) => {
  const tile = `calc(5 * ${PITCH} - ${GAP} + 2 * var(--dm-pad))`;
  return [
    `.dm-tile-${size} {`,
    ...deviceGrid(GEOMETRY[size]),
    `  --dm-pad: ${device(TILE[size].pad)};`,
    `  inline-size: ${tile};`,
    `  block-size: ${tile};`,
    `  border-radius: ${TILE[size].radius}px;`,
    "}",
    `.dm-tile-${size} > .dm-win {`,
    "  left: var(--dm-pad);",
    "  top: var(--dm-pad);",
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
const fitCss = (["dot", "row"] as const).flatMap((size) => [
  `.dm-fit-${size} {`,
  ...deviceGrid(GEOMETRY[size]),
  `  inline-size: ${across(5)};`,
  `  block-size: ${across(5)};`,
  "}",
]);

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

/** The ratios a screen may draw at, for the bounds below: 1x to 4x by twentieths. */
const RATIOS = Array.from({ length: 61 }, (_, i) => 1 + i * 0.05);
/** The least side, in CSS px, an `n`-dot run at `g` takes on whole device pixels (`device`) at any of them. */
const leastSide = (n: number, g: Geometry) =>
  Math.min(
    ...RATIOS.map((r) => {
      const pitch = Math.max(1, Math.round(g.pitch * r));
      const gap = Math.max(1, Math.round((g.pitch - g.dot) * r));
      return (n * pitch - gap) / r;
    })
  );
/** The box every glyph cell takes beside words (theme.css `--spacing-icon-16`), in CSS px. */
const ICON_BOX = 16;
/**
 * The row grid's least box: past the icon box, which draws the dot grid,
 * and short of the least the row grid's side rounds to, so a box the row
 * grid's own size (`dm-fit-row`) draws it at every ratio. At 19px, its side
 * in CSS px, a 1.6x screen laid that box out 18.99px wide, and neither grid
 * was drawn.
 */
const ROW_FROM = fixed((ICON_BOX + leastSide(N, GEOMETRY.row)) / 2, 2);
if (!(ICON_BOX < ROW_FROM && ROW_FROM < leastSide(N, GEOMETRY.row))) {
  throw new Error(
    `The row grid's least box (${ROW_FROM}px) no longer stands between the icon box (${ICON_BOX}px) and the row grid's least side (${leastSide(N, GEOMETRY.row)}px)`
  );
}

/**
 * Each glyph grid a box can draw, smallest first, and the least box that
 * draws it: the agent marks' 5×5 at a status dot's size (14px at 1x) and at
 * a row's (19px).
 */
const GLYPH_GRIDS = [
  { name: "5d", n: N, geometry: GEOMETRY.dot, from: null },
  { name: "5", n: N, geometry: GEOMETRY.row, from: ROW_FROM },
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

// ───────────────────────────── the bars and the lanes

const BAR = GEOMETRY.row;
/** The fill's leading edge: the language's blink, as one block's opacity. */
const EDGE = blink([0], [0]);
const EDGE_MS = EDGE.reduce((sum, f) => sum + f.d, 0);
const edgeLevel = (f: Frame | undefined) => fine(at(f?.l ?? [0], 0));
const edgeStops = heldStops(
  "opacity",
  EDGE.flatMap((f, i) =>
    i > 0 && edgeLevel(f) === edgeLevel(EDGE[i - 1])
      ? []
      : [
          {
            at: EDGE.slice(0, i).reduce((sum, one) => sum + one.d, 0) / EDGE_MS,
            value: String(edgeLevel(f)),
          },
        ]
  ),
  String(edgeLevel(EDGE[0]))
);
/**
 * The bars' and the lanes' grid, the row's, on whole device pixels
 * (`deviceGrid`): held at 4 CSS px, a step was 6.4 device pixels at 1.6x,
 * and nearest neighbour drew squares of 4 and 5 and gaps of 1 and 2 in one
 * row (the owner, 2026-12-17: "some gaps are bigger than others"). One mask
 * is laid over everything a bar draws, and what it draws changes ink only
 * inside a gap, so no edge of a stretch can cut a square.
 */
const stepsCss = [
  "/* The bars' and the lanes' step and gap, whole device pixels each. */",
  ".dm-bar,",
  ".dm-bar-box,",
  ".dm-bar-steps,",
  ".dm-columns,",
  ".dm-lanes {",
  ...deviceGrid(BAR),
  "}",
];
/** The grid's mask: hard stops on whole device pixels, drawn with no picture to scale. */
const gridMask = (more = "") => [
  "  mask-image:",
  `    repeating-linear-gradient(to right, #000 0 calc(${PITCH} - ${GAP}), #0000 0 ${PITCH}),`,
  `    repeating-linear-gradient(#000 0 calc(${PITCH} - ${GAP}), #0000 0 ${PITCH})${more};`,
  "  mask-composite: intersect;",
];
/** The whole columns a box holds, as a width that ends on the last one's square. */
const wholeColumns = `calc(round(down, 100% + ${GAP}, ${PITCH}) - ${GAP})`;
/** Where the column a share lands on starts, less the gap before it: ink changes in a gap. */
const columnAt = (share: string) =>
  `calc(round(down, calc((100% + ${GAP}) * var(${share}, 0) + 0.5px), ${PITCH}) - ${GAP})`;
const barCss = [
  ...stepsCss,
  "/* A bar's own box (ui/progress): as tall as its two rows. */",
  ".dm-bar-box {",
  `  block-size: calc(2 * ${PITCH} - ${GAP});`,
  "}",
  "/* A bar as wide as its steps (ui/progress `steps`): one column each, the",
  "   last ending on a square, its width its content's. */",
  ".dm-bar-steps {",
  `  inline-size: calc(var(--dm-steps) * ${PITCH} - ${GAP});`,
  "}",
  "/* The bar: two rows of squares as wide as its box allows whole columns,",
  "   the last ending on a square, its unlit squares its own ground. Its fill",
  "   lights whole columns, as many as the share done covers (`--dm-share`,",
  "   0 to 1). */",
  ".dm-bar {",
  "  position: absolute;",
  "  left: 0;",
  "  top: 0;",
  `  block-size: calc(2 * ${PITCH} - ${GAP});`,
  `  inline-size: ${wholeColumns};`,
  "  background-color: color-mix(in oklab, currentColor var(--dot-off), transparent);",
  ...gridMask(),
  "}",
  ".dm-bar-lit,",
  ".dm-bar-edge {",
  "  position: absolute;",
  "  left: 0;",
  "  top: 0;",
  "  block-size: 100%;",
  "  background-color: currentColor;",
  "}",
  ".dm-bar-lit {",
  `  inline-size: max(0px, ${columnAt("--dm-share")});`,
  "}",
  "/* Its leading edge, the column after the fill, blinks like an idle",
  "   mark's cursor, over its unlit squares. */",
  ".dm-bar-edge {",
  `  left: ${columnAt("--dm-share")};`,
  `  inline-size: ${PITCH};`,
  "  opacity: 0;",
  `  animation: dm-bar-edge ${EDGE_MS}ms linear infinite both;`,
  "  animation-delay: var(--loop-at, 0s);",
  "}",
  "@keyframes dm-bar-edge {",
  ...edgeStops,
  "}",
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
const stretchCss = [
  ".dm-bar > .dm-bar-stretch {",
  `  left: min(${columnAt("--dm-from")}, 100% - ${PITCH});`,
  `  inline-size: max(${PITCH}, ${columnAt("--dm-to")} - ${columnAt("--dm-from")});`,
  "}",
];

/**
 * Lanes of time, one above the next on one grid (ui/dot-chart `DotLanes`),
 * each `--dm-rows` squares tall: a lane is a bar whose stretches are when it
 * is lit. The last row's gap is transparent, so lanes meet on the step.
 */
const laneCss = [
  "/* A box as wide as the whole columns its room holds, so what stands in it",
  "   with a lane ends where the lane's last square does. */",
  ".dm-columns {",
  `  inline-size: ${wholeColumns};`,
  "}",
  ".dm-lanes {",
  "  display: block;",
  `  block-size: calc(var(--dm-lanes) * var(--dm-rows) * ${PITCH});`,
  "}",
  ".dm-lanes > .dm-bar {",
  "  position: relative;",
  "  display: block;",
  `  block-size: calc(var(--dm-rows) * ${PITCH});`,
  "}",
  "/* Where a lane answers the pointer: its own squares and the gap under",
  "   them, the first and the last out to the edges of the row the chart is",
  "   centred in (theme.css `--spacing-runway-row`). */",
  ".dm-lane-hit {",
  "  position: absolute;",
  "  inset-inline: 0;",
  "  top: calc(var(--dm-at) * 100% / var(--dm-lanes));",
  "  bottom: calc(100% - (var(--dm-at) + 1) * 100% / var(--dm-lanes));",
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

/** A spent bar's flicker: the thinking sparks' steps, lit and at the language's dim level by turns. */
const USE_MS = TEMPO.think.reduce((sum, d) => sum + d, 0);
const useStops = heldStops(
  "opacity",
  TEMPO.think.map((_, i) => ({
    at: TEMPO.think.slice(0, i).reduce((sum, d) => sum + d, 0) / USE_MS,
    value: i % 2 === 0 ? "1" : "0.45",
  })),
  "1"
);

/**
 * One lane drawn whole in one element (ui/dot-chart `DotLane`),
 * `--dm-rows` squares tall: its ink is one gradient, given by the
 * component, under the grid's one mask, so it costs the same few
 * elements whatever it shows and however wide it is. `--dm-across` is its
 * columns and their gaps as a length, which a gradient's stops are worked
 * from; `--dm-levels`, its stretches' levels, one more mask: whole, or the
 * language's dim.
 */
const oneLaneCss = [
  ".dm-lane {",
  "  position: relative;",
  "  display: block;",
  "  container-type: inline-size;",
  `  block-size: calc(var(--dm-rows) * ${PITCH} - ${GAP});`,
  "}",
  ".dm-lane-ink {",
  "  position: absolute;",
  "  inset-block: 0;",
  "  left: 0;",
  `  --dm-across: round(down, calc(100cqi + ${GAP}), ${PITCH});`,
  `  inline-size: calc(var(--dm-across) - ${GAP});`,
  "  background-color: color-mix(in oklab, currentColor var(--dot-off), transparent);",
  "  background-image: var(--dm-ink);",
  "  --dm-full: #000;",
  "  --dm-dim: rgb(0 0 0 / 0.45);",
  ...gridMask(", var(--dm-levels)"),
  "}",
  "/* The column pointed at (`--dm-column`), where the lane's tip stands, and",
  "   the one area that answers a pointer: the whole lane, as tall as the row",
  "   it is centred in (theme.css `--spacing-runway-row`). */",
  ".dm-lane-column {",
  "  position: absolute;",
  "  inset-block: 0;",
  `  left: calc(var(--dm-column) * ${PITCH});`,
  `  inline-size: calc(${PITCH} - ${GAP});`,
  "}",
  "/* A stretch's last column while it is spent now: lit and dim on the",
  "   thinking sparks' steps, at its own phase (`dm-meter-use`). */",
  ".dm-lane-use {",
  "  position: absolute;",
  "  inset-block: 0;",
  `  left: calc(var(--dm-end) + ${GAP} - ${PITCH});`,
  `  inline-size: ${PITCH};`,
  "  background-color: var(--c);",
  `  animation: dm-meter-use ${USE_MS}ms linear infinite both;`,
  `  animation-delay: calc(var(--loop-at, 0s) - ${USE_MS}ms * var(--dm-phase, 0));`,
  "}",
  ".dm-lane-column > .dm-lane-reach {",
  "  position: absolute;",
  "  inset-block: min(0px, calc(50% - var(--spacing-runway-row) / 2));",
  `  left: calc(-1 * var(--dm-column) * ${PITCH});`,
  "  inline-size: 100cqi;",
  "}",
];

/** A meter bar's grid: its columns and rows. */
const METER_BAR = { cols: 2, rows: 7 } as const;
const SMALL = GEOMETRY.dot;
/**
 * A meter bar (cawco/usage RunwayBars): `METER_BAR` squares, lit from its
 * foot in its ink (`--c`) as many rows as `--dm-lit` says, its unlit squares
 * the ink's off share. Among many it stands on the smaller grid. It is faint
 * while it takes no new sessions.
 */
const meterBarCss = [
  ".dm-lane,",
  ".dm-meter-bar,",
  ".dm-meter-cell {",
  ...deviceGrid(BAR),
  "}",
  "[data-many] :is(.dm-meter-bar, .dm-meter-cell) {",
  ...deviceGrid(SMALL),
  "}",
  ".dm-meter-bar {",
  "  position: relative;",
  `  --dm-cols: ${METER_BAR.cols};`,
  `  inline-size: calc(var(--dm-cols) * ${PITCH} - ${GAP});`,
  `  block-size: calc(${METER_BAR.rows} * ${PITCH} - ${GAP});`,
  "  background-color: color-mix(in oklab, currentColor var(--dot-off), transparent);",
  `  background-image: linear-gradient(transparent calc((${METER_BAR.rows} - var(--dm-lit, 0)) * ${PITCH}), var(--c) 0);`,
  ...gridMask(),
  "}",
  "/* The one new sessions go to stands a column wider. */",
  ".dm-meter-bar[data-carrying] {",
  `  --dm-cols: ${METER_BAR.cols + 1};`,
  "}",
  "/* Its top lit row while sessions spend it: lit and dim on the thinking",
  "   sparks' steps, at its own phase. */",
  ".dm-meter-use {",
  "  position: absolute;",
  "  inset-inline: 0;",
  `  top: calc((${METER_BAR.rows} - var(--dm-top)) * ${PITCH});`,
  `  block-size: ${PITCH};`,
  "  background-color: var(--c);",
  `  animation: dm-meter-use ${USE_MS}ms linear infinite both;`,
  `  animation-delay: calc(var(--loop-at, 0s) - ${USE_MS}ms * var(--dm-phase, 0));`,
  "}",
  "@keyframes dm-meter-use {",
  ...useStops,
  "}",
  "@media (prefers-reduced-motion: reduce) {",
  "  .dm-meter-use,",
  "  .dm-lane-use {",
  "    animation: none;",
  "  }",
  "}",
  ".dm-meter-bar[data-held] {",
  "  opacity: 0.45;",
  "}",
  "/* A bar of another harness than the one before it stands a column further on. */",
  ".dm-meter-cell[data-apart] {",
  `  margin-inline-start: ${PITCH};`,
  "}",
  "/* A bar's cell: its bar, and a column's room after it. */",
  ".dm-meter-cell {",
  `  inline-size: calc(${METER_BAR.cols + 1} * ${PITCH});`,
  "}",
  ".dm-meter-cell:has([data-carrying]) {",
  `  inline-size: calc(${METER_BAR.cols + 2} * ${PITCH});`,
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
  "  left: round(down, calc((100% - var(--dm-w)) / 2), var(--dpx));",
  "  top: round(down, calc((100% - var(--dm-h)) / 2), var(--dpx));",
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
  "  animation-timing-function: linear;",
  "  animation-delay: calc(var(--loop-at, 0s) - var(--dm-time, 0s) * var(--dm-phase, 0));",
  "}",
  ".dm-strip::before,",
  ".dm-strip::after {",
  '  content: "";',
  "  position: absolute;",
  "  inset: 0;",
  "  /* The grid's squares in its ink, one at the top left of each step,",
  "     drawn with no picture to scale: a quarter of a conic gradient whose",
  "     edges stand on whole device pixels. */",
  `  background-image: conic-gradient(from 90deg at ${across(1)} ${across(1)}, #0000 50%, var(--dm-ink) 0 75%, #0000 0);`,
  `  background-size: ${PITCH} ${PITCH};`,
  "  /* Its region of its grid's atlas, a cell a step-square block at its",
  "     level, unsmoothed, so a square takes its cell's level whole. */",
  "  mask-repeat: no-repeat;",
  "  image-rendering: pixelated;",
  "}",
  "/* The unlit squares, at the ink's off share; the lit ones over them. */",
  ".dm-strip::before {",
  "  --dm-ink: color-mix(in oklab, currentColor var(--dot-off), transparent);",
  "  mask-position: var(--dm-unlit-at);",
  "}",
  ".dm-strip::after {",
  "  --dm-ink: currentColor;",
  "  mask-position: var(--dm-lit-at);",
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
  "/* Each grid from its least box. */",
  ...GLYPH_GRIDS.flatMap((grid, i) => {
    const { from } = grid;
    const to = GLYPH_GRIDS[i + 1]?.from ?? null;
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
    ...oneLaneCss,
    ...meterBarCss,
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
