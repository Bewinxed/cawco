/**
 * Alignment guides on a design graph's frame (tsk-473): what the stage page
 * measures of its drawing from the live DOM (agent stage-host canvas
 * guides.ts), drawn over the drawing for the person (the graph head's
 * toggle, core stage-graph.ts `STAGE_GUIDES`) and answered to an agent with
 * the overlaid picture (`artifact_read` with `layout`, agent
 * stage-render.ts). One measurement serves both, so what an agent reads is
 * what the person sees drawn.
 *
 * Every position is in the drawing's own CSS px, from its top-left corner,
 * unscaled. A group is one surface's content: an element with a
 * background, a border or a shadow, and the drawing's root, each holding
 * the text and controls whose nearest surface it is.
 */

/** The kinds of edge the guides draw, each in a colour of its own (theme.css `--color-c-guide-*`). */
export const EDGE_KINDS = [
  "start",
  "end",
  "centre",
  "baseline",
  "surface",
] as const;
export type EdgeKind = (typeof EDGE_KINDS)[number];

/** Two edges this far apart or less, and more than {@link SAME_EDGE}, are a near-miss: two edges that should be one. Ours: the "1 to 4px" of the task's ask. */
export const NEAR_MISS_PX = 4;
/** Two edges closer than this are one edge: layout's sub-pixel noise, never a nudge. */
export const SAME_EDGE = 0.5;
/**
 * Two baselines or two centres closer than this are one: a row's title and
 * its meta set in two sizes sit their baselines up to a px apart by their
 * fonts' metrics alone (112 such near-misses 0.73px apart on one read of
 * the session pane, none a misalignment).
 */
export const TEXT_MISS_MIN = 1;

/** An element as the read names it: a selector a person reads, and where it is written (`file:line:column`) where the stage's dev build marks it. */
export interface LayoutPlace {
  el: string;
  source: string | null;
}

/** A box in the drawing's px. */
export interface LayoutBox {
  h: number;
  w: number;
  x: number;
  y: number;
}

/**
 * One guide a group draws: a text edge of `kind` at `at`, running from
 * `from` to `to` over the lines that stand on it (y for a start, end or
 * centre; x for a baseline).
 */
export interface GuideLine {
  at: number;
  from: number;
  kind: Exclude<EdgeKind, "surface">;
  to: number;
}

/**
 * One group: a surface and what stands on it. `text` holds the distinct x
 * of every text line's start (and of those stacked in a column), the end
 * and centre of text set to end or centre, and the distinct y of every
 * line's baseline. A control with an
 * edge of its own is a surface, a group of its own; one with none is read
 * by its words.
 */
export interface LayoutGroup extends LayoutPlace {
  box: LayoutBox;
  /** Its index in `groups`. */
  id: number;
  /** Each of its text edges as the guides draw it, over the lines on it. */
  lines: GuideLine[];
  /** The group it stands in; null for the drawing's root. */
  parent: number | null;
  text: {
    baselines: number[];
    centres: number[];
    ends: number[];
    /**
     * The distinct starts of the lines that stand under one another
     * (sharing some of their width): more than one is text in one column
     * that should share an edge. A row of labels side by side has none.
     */
    stacked: number[];
    starts: number[];
  };
}

/** One side of a near-miss: where its edge stands, the element it is an edge of, and the box that edge bounds (a text line's, a surface's). */
export interface MissSide extends LayoutPlace {
  at: number;
  box: LayoutBox;
}

/**
 * Two edges of one kind within {@link NEAR_MISS_PX} of each other: in one
 * group, or across surfaces standing in one group (`siblings`, `group` the
 * one they stand in). A `surface` near-miss is two surfaces in a row whose
 * tops, middles and bottoms all miss: `a.at` and `b.at` the nearest pair's
 * y. Every other kind's `at` is an x, a baseline's a y.
 */
export interface NearMiss {
  a: MissSide;
  apart: number;
  b: MissSide;
  group: number;
  kind: EdgeKind;
  within: "group" | "siblings";
}

/**
 * A padding or a gap as laid out: a padding side of an element, or the
 * room between two of its children that stand one after another (`x`
 * across, `y` down), measured between their boxes. `token` names the
 * spacing token it equals (the one its declaration names, on a read that
 * says `paints`), or the mark recipe that worked it out (a control's
 * `mark-h-*`: its height less its line, round its words, on the grid by
 * construction), or `text-trim` for padding that gives back what a text
 * trim took (`mark-line`); null when it is off every one. `count` how many
 * times the same written spacing stands in the drawing (a list's rows);
 * `box` is its first. A gap its container hands out of its free room (an
 * auto margin, `space-between` and its kin) is no written spacing, and is
 * not read.
 */
export interface SpacingRead extends LayoutPlace {
  box: LayoutBox;
  count: number;
  kind: "padding" | "gap";
  px: number;
  side: "top" | "right" | "bottom" | "left" | "x" | "y";
  token: string | null;
}

/** What of an element a colour paints: its words (or its glyph), its fill, or its edge (a border). */
export type PaintKind = "text" | "fill" | "edge";

/**
 * A colour as painted: what of the element it paints, the colour computed,
 * and the token the declaration that wins there names, a custom property the
 * page's root holds (`--color-tx-2`), a component's own property followed to
 * it and a `currentcolor` to what gave the ink it is, or the one that holds
 * the colour itself; null for a colour written by hand. One built from a
 * token says how: its share where it is thinned (`--color-accent / 50%`),
 * `(mixed)` where another colour is mixed in, `(relative)` where its
 * channels are worked out from the token's. A colour a build wrote out in
 * the token's place is told by value, so where several tokens hold it, each
 * is named (`--color-a or --color-b`). `count` how many times the same
 * written colour stands in the drawing; `box` is its first. A shadow's
 * colours aren't read.
 */
export interface PaintRead extends LayoutPlace {
  box: LayoutBox;
  colour: string;
  count: number;
  kind: PaintKind;
  token: string | null;
}

/** What of an element's edge a clip cuts: its ring (a shadow's spread, no blur), a shadow (a blurred layer, soft ones too) or its outline. */
export type EdgePart = "ring" | "shadow" | "outline";

/** How far past each side of a box something reaches, px; 0 where it doesn't. */
export interface Past {
  bottom: number;
  left: number;
  right: number;
  top: number;
}

/** Past this many px a reach is cut; nearer is layout's sub-pixel noise. */
export const CLIP_PAST_PX = 0.5;

/**
 * An element whose ring, shadow or outline reaches past the nearest box
 * that clips it (an `overflow` other than visible, or `contain: paint`),
 * its own box inside that one: the edge is cut at the clip. `past` is how
 * far past each of the clip's sides it reaches; `padded` the clip's
 * nearest ancestor with padding on a cut side, whose padding, moved onto
 * the clip, gives the edge its room inside it.
 */
export interface ClippedEdge extends LayoutPlace {
  box: LayoutBox;
  by: EdgePart[];
  clip: LayoutPlace & { box: LayoutBox };
  padded: LayoutPlace | null;
  past: Past;
}

/** At most this many cut edges are said; the rest are counted in `leftOut.clipped`. */
export const CLIPPED_MAX = 40;

/** A box's side. */
export type BoxSide = "top" | "right" | "bottom" | "left";

/**
 * Two paddings making one edge: a padded box whose children standing on
 * one of its sides (the one there, or each of them) draw no edge of their
 * own and are padded on that side too, so what they hold stands `outer` +
 * `inner` in from the box's edge. `child` is the first such child,
 * `children` how many stand there.
 */
export interface StackedPadding extends LayoutPlace {
  box: LayoutBox;
  child: LayoutPlace;
  children: number;
  /** The edge they make together, px: `outer` + `inner`. */
  edge: number;
  inner: number;
  outer: number;
  sides: BoxSide[];
}

/** What an element carries that only shows on what it draws. */
export type InertPart = "radius" | "isolation" | "padding";

/**
 * A box that carries a radius or an isolation while it draws nothing (no
 * background, border, shadow or outline) and holds nothing that needs it:
 * no clip, no focus ring and no backdrop for a radius, no blend or stacked
 * layer for an isolation. `carries` names those, and its padding where it
 * has some.
 */
export interface InertBox extends LayoutPlace {
  box: LayoutBox;
  carries: InertPart[];
}

/** One padded box of a {@link PaddedChain}: its place and its paddings (top, right, bottom, left), px. */
export interface ChainLink extends LayoutPlace {
  padding: [number, number, number, number];
}

/**
 * Text that stands inside more than {@link CHAIN_MOST} padded boxes between
 * it and its nearest surface: each a layer of its own room round the same
 * words. `chain` the padded boxes, outermost first; `surface` the group it
 * is read in; `lines` how many text lines stand under the same chain; `box`
 * the first line's.
 */
export interface PaddedChain extends LayoutPlace {
  box: LayoutBox;
  chain: ChainLink[];
  lines: number;
  surface: LayoutPlace;
}

/** Up to this many padded boxes between text and its surface are one room laid out; past it, a chain. The owner's ask: "report a chain over two". */
export const CHAIN_MOST = 2;

/**
 * The layout of a drawing as the guides measure it: its size, the spacing
 * tokens it was matched against (by name, px), every group, every
 * near-miss, every padding and gap, every edge a clip cuts, and what is
 * built wrong round the words: paddings stacked into one edge, boxes that
 * carry what they never draw, and text deep in padded boxes.
 * `leftOut` counts style sheets whose rules the page couldn't read
 * (cross-origin) and cut edges past {@link CLIPPED_MAX}.
 */
export interface LayoutRead {
  chains: PaddedChain[];
  clipped: ClippedEdge[];
  groups: LayoutGroup[];
  height: number;
  inert: InertBox[];
  leftOut?: {
    /** Cut edges past the ones said. */
    clipped?: number;
    /** Style sheets of another origin, whose rules (and so their tokens) the page can't read. */
    sheets?: number;
  };
  nearMisses: NearMiss[];
  /** Every colour its words, fills and edges are painted in; absent where no guide says one (the panel's guides at rest). */
  paints?: PaintRead[];
  spacing: SpacingRead[];
  stacked: StackedPadding[];
  tokens: Record<string, number>;
  width: number;
}

/* --- Findings: what a read says is wrong, numbered ------------------------ */

/** The kinds of finding, in the order a read ranks them: what is cut, how the boxes are built, lines one under another on more than one start, edges that miss, spacing off the grid. */
const FINDING_KINDS = [
  "clipped",
  "stacked",
  "inert",
  "chain",
  "starts",
  "miss",
  "spacing",
] as const;
export type FindingKind = (typeof FINDING_KINDS)[number];

/** At most this many findings of one kind are numbered; the rest are counted. Ours: seven kinds of five fit one screen of words, and one picture's labels. */
const FINDINGS_PER_KIND = 5;

/** One finding, of its kind's read: what it is, and how many times the same rule on the same element stands in the drawing. */
export type Finding =
  | { count: number; kind: "clipped"; of: ClippedEdge }
  | { count: number; kind: "stacked"; of: StackedPadding }
  | { count: number; kind: "inert"; of: InertBox }
  | { count: number; kind: "chain"; of: PaddedChain }
  | { count: number; kind: "starts"; of: LayoutGroup }
  | { count: number; kind: "miss"; of: NearMiss }
  | { count: number; kind: "spacing"; of: SpacingRead };

/** A finding as a read numbers it: its number, from 1, the picture's label and the words' line alike; and what names it across reads. */
export type NumberedFinding = Finding & { key: string; n: number };

/** The findings a read numbers, ranked, and how many of each kind stand past {@link FINDINGS_PER_KIND}. */
export interface Findings {
  more: Partial<Record<FindingKind, number>>;
  numbered: NumberedFinding[];
}

/** Where an element is written, else its selector: two of one source are one component's. */
const sourced = (one: LayoutPlace): string => one.source ?? one.el;

/** What makes a finding the same one: its rule and its elements' sources, so a list's rows fold into one and a read after an edit finds it again. */
function keyOf(one: Finding): string {
  switch (one.kind) {
    case "clipped":
      return `clipped|${sourced(one.of)}|${sourced(one.of.clip)}|${one.of.by.join("+")}`;
    case "stacked":
      return `stacked|${sourced(one.of)}|${sourced(one.of.child)}|${one.of.sides.join("+")}|${one.of.outer}+${one.of.inner}`;
    case "inert":
      return `inert|${sourced(one.of)}|${one.of.carries.join("+")}`;
    case "chain":
      return `chain|${sourced(one.of.surface)}|${one.of.chain.map(sourced).join(">")}`;
    case "starts":
      return `starts|${sourced(one.of)}|${one.of.text.stacked.join(",")}`;
    case "miss":
      return `miss|${one.of.kind}|${sourced(one.of.a)}|${sourced(one.of.b)}|${one.of.apart}`;
    case "spacing":
      return `spacing|${sourced(one.of)}|${one.of.kind}|${one.of.side}|${one.of.px}`;
    default: {
      const never: never = one;
      return never;
    }
  }
}

/** How much one finding of a kind weighs among its kind: the larger first. */
function weightOf(one: Finding): number {
  switch (one.kind) {
    case "clipped":
      return Math.max(...Object.values(one.of.past));
    case "stacked":
      return one.of.edge;
    case "inert":
      return one.of.carries.length;
    case "chain":
      return one.of.chain.length;
    case "starts":
      return one.of.text.stacked.length;
    case "miss":
      return one.of.apart;
    case "spacing":
      return one.count;
    default: {
      const never: never = one;
      return never;
    }
  }
}

/**
 * What `read` says is wrong, ranked and numbered: every cut edge, stacked
 * padding, inert box and padded chain, every near-miss, and every spacing
 * off the grid; the same rule on one component folded into one with its
 * count; each kind in {@link FINDING_KINDS}' order, its heaviest first, at
 * most {@link FINDINGS_PER_KIND} of it numbered and the rest counted. The
 * picture labels and the words list each by the same number.
 */
export function findingsOf(read: LayoutRead): Findings {
  // Each counted as often as it stands: a spacing its repeats, a chain the lines under it.
  const raw: Finding[] = [
    ...read.clipped.map((of) => ({ count: 1, kind: "clipped" as const, of })),
    ...read.stacked.map((of) => ({ count: 1, kind: "stacked" as const, of })),
    ...read.inert.map((of) => ({ count: 1, kind: "inert" as const, of })),
    ...read.chains.map((of) => ({
      count: of.lines,
      kind: "chain" as const,
      of,
    })),
    ...read.groups
      .filter((of) => of.text.stacked.length > 1)
      .map((of) => ({ count: 1, kind: "starts" as const, of })),
    ...read.nearMisses.map((of) => ({ count: 1, kind: "miss" as const, of })),
    ...read.spacing
      .filter((of) => of.token === null)
      .map((of) => ({ count: of.count, kind: "spacing" as const, of })),
  ];
  const folded = new Map<string, Finding>();
  for (const one of raw) {
    const key = keyOf(one);
    const held = folded.get(key);
    if (held) {
      held.count += one.count;
    } else {
      folded.set(key, { ...one });
    }
  }
  const numbered: NumberedFinding[] = [];
  const more: Findings["more"] = {};
  for (const kind of FINDING_KINDS) {
    const ofKind = [...folded.entries()]
      .filter(([, one]) => one.kind === kind)
      .sort(([, a], [, b]) => weightOf(b) - weightOf(a));
    for (const [key, one] of ofKind.slice(0, FINDINGS_PER_KIND)) {
      numbered.push({ ...one, key, n: numbered.length + 1 });
    }
    if (ofKind.length > FINDINGS_PER_KIND) {
      more[kind] = ofKind.length - FINDINGS_PER_KIND;
    }
  }
  return { numbered, more };
}

/** Where a finding stands on the drawing: the box its label is drawn beside. */
export function findingBox(one: Finding): LayoutBox {
  switch (one.kind) {
    case "clipped":
    case "stacked":
    case "inert":
    case "chain":
    case "starts":
    case "spacing":
      return one.of.box;
    case "miss": {
      const { a, b } = one.of;
      const x = Math.min(a.box.x, b.box.x);
      const y = Math.min(a.box.y, b.box.y);
      return {
        x,
        y,
        w: Math.max(a.box.x + a.box.w, b.box.x + b.box.w) - x,
        h: Math.max(a.box.y + a.box.h, b.box.y + b.box.h) - y,
      };
    }
    default: {
      const never: never = one;
      return never;
    }
  }
}
