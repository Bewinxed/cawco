/**
 * The alignment guides (core layout-guides.ts): the stage's drawing
 * measured from the live DOM, and the measure drawn over it in a layer of
 * the stage's own, taking no press. The person turns them on from the
 * design graph's head (core `STAGE_GUIDES`); an agent's `artifact_read`
 * with `layout` turns them on for its picture and reads the same numbers
 * (stage.ts `layout`, agent stage-render.ts).
 *
 * What it reads, all in the drawing's own px:
 * - every text line's box from a Range over its text, never its element's
 *   box, so a button's padding stands outside its words; runs that touch on
 *   one line (a bold word and the sentence after it) are one line;
 * - only what a person can see in the frame: an element or a line counts as
 *   far as the frame, its window and every box that clips it let it show
 *   (preview overlay clips.ts), and not at all where none of it shows or it stands
 *   hidden or faded out. An edge is compared where it stands in view: one a
 *   clip cut away stands nowhere, so a line whose start is scrolled off has
 *   no start, and a line cut at its foot keeps its own. A padding or a gap
 *   is read where both its edges stand in view;
 * - what lies under something opaque is out of view as what a box clips is
 *   (opaque.ts): a ground is opaque where a background colour, or a linear
 *   gradient past the stop its fade ends at, paints at full alpha through no
 *   opacity, blend or mask, so a fade, a glass and a tint hide nothing, and
 *   a mask that fades hides only what lies past its clear end;
 * - each surface: an element with a background, a border or a shadow (a
 *   bordered control among them). A surface's content is a group, and its
 *   start and end stand among the text edges of the group it stands in: a
 *   control drawn with no edge of its own is seen by its words alone;
 * - per group, the distinct start x of its text lines (the end or centre
 *   for text set that way) and their baselines;
 * - near-misses: two edges of one kind within core `NEAR_MISS_PX`, in a
 *   group or across the surfaces that stand in it (two baselines or centres
 *   at least core `TEXT_MISS_MIN` apart); and two surfaces side by side in a
 *   row whose tops, middles and bottoms all miss each other, the nearest
 *   within it;
 * - every padding, and every gap between two children that stand one after
 *   another, matched against the page's spacing tokens: the custom
 *   properties its own sheets declare that name a space step
 *   (`--space-*`, `--spacing-space-*`), else every `--spacing*`, each
 *   resolved to px on the page, and whole multiples of `--spacing`, the
 *   unit Tailwind's scale counts in, where the page declares it; a control's padding its mark recipe works
 *   out is on the grid, as is padding that gives back what a text trim took
 *   (`mark-line`), which pads nothing in any list below; a gap handed out
 *   of free room is left out;
 * - where asked, the token that paints each colour of its words, fills and
 *   borders (paints.ts);
 * - how the boxes are built round the words: paddings stacked into one
 *   edge, boxes carrying a radius or isolation they never draw, and text
 *   inside more than core `CHAIN_MOST` padded boxes under its surface.
 *
 * The drawing and the layers it opened are read alike, a popover in the
 * top layer and a menu opened from it among them; each piece is drawn as
 * far as the floats over its element let it show (`drawGuides`). At rest
 * the guides draw what the read finds wrong, each labelled with the number
 * its words carry (core `findingsOf`); with `all`, every edge besides, and
 * the token that gives each value: each token once, and under the pointer
 * every one of that element's.
 *
 * The browser's own grid and flex overlays (the DevTools protocol's Overlay
 * domain) are not used: the person's panel has no DevTools protocol, and
 * one drawing serves him and the agent alike.
 */

import {
  type BoxSide,
  CHAIN_MOST,
  type ChainLink,
  CLIP_PAST_PX,
  CLIPPED_MAX,
  type ClippedEdge,
  type EdgeKind,
  type EdgePart,
  findingBox,
  findingsOf,
  type GuideLine,
  type InertBox,
  type InertPart,
  type LayoutBox,
  type LayoutGroup,
  type LayoutPlace,
  type LayoutRead,
  NEAR_MISS_PX,
  type NearMiss,
  type NumberedFinding,
  type PaddedChain,
  type PaintKind,
  type PaintRead,
  type Past,
  SAME_EDGE,
  type SpacingRead,
  type StackedPadding,
  TEXT_MISS_MIN,
} from "@cawco/core/layout-guides";
import { childElements, isA, styleOf as styleIn } from "@cawco/core/realm";
import { layoutWords } from "@cawco/core/words/layout-guides";
import {
  Clips,
  clipsOf,
  cut as cutTo,
  type Edges,
  inTopLayer,
  paddingBox,
  places,
} from "@cawco/preview/overlay/clips";
import {
  inTop,
  type Mapping,
  mappingOf,
  rectOf,
  unmapped,
} from "@cawco/preview/overlay/frames";
import { seeThrough } from "./ground";
import { windowOf } from "./layers";
import { describe, writtenAt } from "./measure";
import { listed, Opaque } from "./opaque";
import { ColoursWritten, paintsAsked, type TokenAsk, tokensOf } from "./paints";
import { forceable, stateClass } from "./state-class";

const SVG = "http://www.w3.org/2000/svg";

/** A space step's name, its leading `--` off: `space-3`, `spacing-space-3`, `space-md`. */
const SPACE_STEP = /(?:^|-)space(?:-|$)/u;
const SPACING = /^spacing/u;

/** Two text runs on one line this close (a share of their font size) are one run: a word space and a little more. Ours. */
const RUN_JOIN_EM = 0.6;

/**
 * The elements each piece of a read was read off (a group's surface, a
 * spacing's element, a cut edge's, a near-miss's two groups): where it
 * stands among the page's floats, so its guide is drawn as far as what
 * stands over that element lets it show ({@link drawGuides}).
 */
type Owners = WeakMap<object, readonly Element[]>;

/** A padding or gap under this is an optical nudge (a mark's `pe-mark-optical`, 0.81px), never a spacing or a layer of room. Ours. */
const OPTICAL_MOST = 1;

/** A number rounded to a hundredth of a px, as the read says it. */
const px = (value: number): number => Math.round(value * 100) / 100;

const lengthOf = (value: string): number => Number.parseFloat(value) || 0;

/** A box's four sides, as computed style names its borders. */
const SIDES = ["top", "right", "bottom", "left"] as const;

/** Whether an element draws a surface: a background, a visible border or a shadow. */
function isSurface(style: CSSStyleDeclaration): boolean {
  if (!seeThrough(style.backgroundColor) || style.backgroundImage !== "none") {
    return true;
  }
  if (style.boxShadow !== "none") {
    return true;
  }
  return SIDES.some((side) => {
    const width = Number.parseFloat(
      style.getPropertyValue(`border-${side}-width`)
    );
    const line = style.getPropertyValue(`border-${side}-style`);
    return (
      width > 0 &&
      line !== "none" &&
      line !== "hidden" &&
      !seeThrough(style.getPropertyValue(`border-${side}-color`))
    );
  });
}

/** Every custom property name the page's own sheets declare, CawCo's own sheet (`skip`) aside; and how many sheets kept their rules (another origin's). */
function declaredNames(
  doc: Document,
  skip: Node | null
): {
  names: Set<string>;
  unread: number;
} {
  const names = new Set<string>();
  let unread = 0;
  const walk = (rules: CSSRuleList) => {
    for (const rule of rules) {
      // What a rule declares after a rule nested in it stands in a rule of its own.
      if (isA(rule, "CSSStyleRule") || isA(rule, "CSSNestedDeclarations")) {
        for (const name of rule.style) {
          if (name.startsWith("--")) {
            names.add(name);
          }
        }
      }
      if ("cssRules" in rule && isA(rule.cssRules, "CSSRuleList")) {
        walk(rule.cssRules);
      }
    }
  };
  for (const sheet of doc.styleSheets) {
    if (skip && sheet.ownerNode === skip) {
      continue;
    }
    try {
      walk(sheet.cssRules);
    } catch (error) {
      // A sheet of another origin keeps its rules (a SecurityError): its tokens are not read, and the read says so.
      if (!isA(error, "DOMException")) {
        throw error;
      }
      unread += 1;
    }
  }
  return { names, unread };
}

/** The page's spacing tokens, by name, each resolved to px in `host` (a probe stands there for the read), and its colour tokens' names. */
function pageTokens(
  host: Element,
  skip: Node | null
): { colours: string[]; tokens: Record<string, number>; unread: number } {
  const declared = declaredNames(host.ownerDocument, skip);
  const names = [...declared.names];
  const steps = names.filter((name) => SPACE_STEP.test(name.slice(2)));
  const chosen =
    steps.length > 0
      ? steps
      : names.filter((name) => SPACING.test(name.slice(2)));
  const probe = host.ownerDocument.createElement("span");
  probe.style.position = "absolute";
  probe.style.visibility = "hidden";
  host.append(probe);
  const tokens: Record<string, number> = {};
  for (const name of chosen.sort()) {
    probe.style.paddingLeft = `var(${name})`;
    const value = Number.parseFloat(styleIn(probe).paddingLeft);
    if (Number.isFinite(value) && value > 0) {
      tokens[name] = px(value);
    }
  }
  probe.remove();
  return {
    colours: names.filter((name) => name.startsWith("--color-")),
    tokens,
    unread: declared.unread,
  };
}

/** The token a length equals, within {@link SAME_EDGE}, or the whole multiple of the page's `--spacing` unit it is (`--spacing × 3`); null for neither. */
const tokenFor = (
  tokens: Record<string, number>,
  value: number
): string | null => {
  const named = Object.entries(tokens).find(
    ([, one]) => Math.abs(one - value) < SAME_EDGE
  )?.[0];
  if (named) {
    return named;
  }
  if (!("--spacing" in tokens)) {
    return null;
  }
  const unit = tokens["--spacing"];
  const steps = Math.round(value / unit);
  return steps > 0 && Math.abs(steps * unit - value) < SAME_EDGE
    ? `--spacing × ${steps}`
    : null;
};

/** Distinct values: sorted, each within {@link SAME_EDGE} of another kept once. */
function distinct(values: number[]): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  const kept: number[] = [];
  for (const one of sorted) {
    const last = kept.at(-1);
    if (last === undefined || one - last >= SAME_EDGE) {
      kept.push(px(one));
    }
  }
  return kept;
}

/** One edge as a near-miss is found among: where it stands, the surface it belongs to (the group's own, or one standing in it), and its element. */
interface Edge {
  at: number;
  /** The box the edge bounds: a text line's, a surface's. */
  box: LayoutBox;
  owner: number;
  place: LayoutPlace;
}

/** An edge's kind for the near-miss scan: a surface's own edges are read pair by pair ({@link rowMisses}). */
type ScanKind = Exclude<EdgeKind, "surface">;

/** An element as far as a person can see it, in the drawing's px. */
interface Seen {
  /** The part of it in view. */
  box: LayoutBox;
  /** What lets it show. */
  clip: Edges;
  /** Its box as laid out, in view or not. */
  whole: LayoutBox;
}

/** Whether an edge at `at` stands in view, what shows running `from` one place `to` another. */
const standsBetween = (at: number, from: number, to: number): boolean =>
  at > from - SAME_EDGE && at < to + SAME_EDGE;

const seenAcross = (x: number, clip: Edges): boolean =>
  standsBetween(x, clip.left, clip.right);
const seenDown = (y: number, clip: Edges): boolean =>
  standsBetween(y, clip.top, clip.bottom);

const edgesOf = (box: LayoutBox): Edges => ({
  left: box.x,
  top: box.y,
  right: box.x + box.w,
  bottom: box.y + box.h,
});

/** The part of `box` that `clip` lets show; no size where it shows none. */
function partIn(box: LayoutBox, clip: Edges): LayoutBox {
  const { bottom, left, right, top } = cutTo(edgesOf(box), clip);
  return {
    x: px(left),
    y: px(top),
    w: px(Math.max(0, right - left)),
    h: px(Math.max(0, bottom - top)),
  };
}

/** Whether a box is larger than a hairline. */
const stands = ({ h, w }: LayoutBox): boolean => w > 1 && h > 1;

/** The part of `box` in view, a distance `side` measures (a padding, a gap), where both the edges it is measured between stand in `clip`; null otherwise. */
function spanIn(
  box: LayoutBox,
  side: SpacingRead["side"],
  clip: Edges
): LayoutBox | null {
  const { bottom, left, right, top } = edgesOf(box);
  const whole =
    side === "left" || side === "right" || side === "x"
      ? seenAcross(left, clip) && seenAcross(right, clip)
      : seenDown(top, clip) && seenDown(bottom, clip);
  const part = partIn(box, clip);
  return whole && part.w > 0 && part.h > 0 ? part : null;
}

/** Where a line of text stands: what tells whether two runs share one, and whether they touch. */
interface Stretch {
  bottom: number;
  /** What clips it: one object for every run the same boxes clip. */
  by: Edges;
  em: number;
  left: number;
  right: number;
  top: number;
}

/** One text line's run: the part of its box in view, its baseline, and how its text is set. */
interface Run extends Stretch {
  align: Extract<EdgeKind, "start" | "end" | "centre">;
  baseline: number;
  /** What lets it show: what clips it, less what lies over it. */
  clip: Edges;
  /** Which of its ends stand out of view. */
  cutAt: { left: boolean; right: boolean };
  el: Element;
  rtl: boolean;
}

/** A group as it is read, before it is said. */
interface Reading extends Seen {
  el: Element;
  /** The runs of its text that stand out of view: one that reaches into view carries on from them. */
  gone: Stretch[];
  lines: GuideLine[];
  parent: number | null;
  runs: Run[];
  scan: Map<ScanKind, Edge[]>;
  text: LayoutGroup["text"];
}

const alignOf = (style: CSSStyleDeclaration): Run["align"] => {
  const rtl = style.direction === "rtl";
  switch (style.textAlign) {
    case "center":
    case "-webkit-center":
      return "centre";
    case "end":
      return "end";
    case "right":
      return rtl ? "start" : "end";
    case "left":
      return rtl ? "end" : "start";
    default:
      return "start";
  }
};

/** A run's content area and baseline: the font's ascent and descent, by its font, and how far its letters' own ink reaches over and under the baseline. */
interface FontMetrics {
  ascent: number;
  descent: number;
  ink: { over: number; under: number };
}

/** Whether two runs share a line: they overlap by more than half the shorter's height. */
const shareLine = (one: Stretch, other: Stretch): boolean =>
  Math.min(other.bottom, one.bottom) - Math.max(other.top, one.top) >
  0.5 * Math.min(other.bottom - other.top, one.bottom - one.top);

/** Whether run `next` touches the end of `run`, before it on its line. */
const touches = (run: Stretch, next: Stretch): boolean =>
  next.left - run.right <= RUN_JOIN_EM * next.em;

/** The runs of `runs` that share a line: each shares it with another ({@link shareLine}). */
function linesOf(runs: readonly Run[]): Run[][] {
  const sorted = [...runs].sort((a, b) => a.top - b.top || a.left - b.left);
  const lines: Run[][] = [];
  for (const run of sorted) {
    const line = lines.find((one) =>
      one.some((other) => shareLine(run, other))
    );
    if (line) {
      line.push(run);
    } else {
      lines.push([run]);
    }
  }
  return lines;
}

/** A line's runs joined where they touch: a bold word and the sentence after it are one. */
function chainsOf(runs: readonly Run[]): Run[][] {
  const chains: Run[][] = [];
  for (const run of [...runs].sort((a, b) => a.left - b.left)) {
    const chain = chains.at(-1);
    const last = chain?.at(-1);
    if (chain && last && touches(last, run)) {
      chain.push(run);
    } else {
      chains.push([run]);
    }
  }
  return chains;
}

/** The box round `runs`. */
function boxOfRuns(runs: readonly Run[]): LayoutBox {
  const left = Math.min(...runs.map((run) => run.left));
  const top = Math.min(...runs.map((run) => run.top));
  return {
    x: px(left),
    y: px(top),
    w: px(Math.max(...runs.map((run) => run.right)) - left),
    h: px(Math.max(...runs.map((run) => run.bottom)) - top),
  };
}

/** A group's guide lines as its text is read: each edge once by its kind and place, running over every line that stands on it. */
class Guides {
  readonly #by = new Map<string, GuideLine>();

  add(kind: GuideLine["kind"], at: number, from: number, to: number): void {
    const known = [...this.#by.values()].find(
      (one) => one.kind === kind && Math.abs(one.at - at) < SAME_EDGE
    );
    if (known) {
      known.from = Math.min(known.from, px(from));
      known.to = Math.max(known.to, px(to));
      return;
    }
    this.#by.set(`${kind}|${px(at)}`, {
      kind,
      at: px(at),
      from: px(from),
      to: px(to),
    });
  }

  lines(): GuideLine[] {
    return [...this.#by.values()];
  }

  /** The distinct places of `kind`'s edges. */
  ats(kind: GuideLine["kind"]): number[] {
    return distinct(
      [...this.#by.values()]
        .filter((one) => one.kind === kind)
        .map((one) => one.at)
    );
  }
}

/** A text line's span and its start, by the line it stands on. */
interface Span {
  left: number;
  line: number;
  right: number;
  start: number;
}

/** The distinct starts of the lines that stand under one another, sharing some of their width: a row of labels side by side has none. */
function stackedStarts(spans: readonly Span[]): number[] {
  return distinct(
    spans
      .filter((one) =>
        spans.some(
          (other) =>
            other.line !== one.line &&
            Math.min(one.right, other.right) - Math.max(one.left, other.left) >
              0
        )
      )
      .map((one) => one.start)
  );
}

/**
 * A chain's edge as its text is set: its centre, its end, or its start (the
 * left, or the right in a right-to-left run); null where that edge is out
 * of view: cut away, or in one of the group's runs that are `gone` and the
 * chain carries on from. A centre is of both ends, so it takes both.
 */
function chainEdge(
  chain: readonly Run[],
  gone: readonly Stretch[]
): { at: number; first: Run } | null {
  const [first] = chain;
  const last = chain.at(-1);
  if (!(first && last)) {
    return null;
  }
  const { left } = first;
  const { right } = last;
  const onLine = (one: Stretch, run: Run) =>
    one.by === run.by && shareLine(one, run);
  const seen = {
    left: !(
      first.cutAt.left ||
      gone.some(
        (one) => one.left < left && onLine(one, first) && touches(one, first)
      )
    ),
    right: !(
      last.cutAt.right ||
      gone.some(
        (one) => one.right > right && onLine(one, last) && touches(last, one)
      )
    ),
  };
  if (first.align === "centre") {
    return seen.left && seen.right ? { at: (left + right) / 2, first } : null;
  }
  const side = (first.align === "end") === first.rtl ? "left" : "right";
  return seen[side] ? { at: side === "left" ? left : right, first } : null;
}

/**
 * One read of a drawing's layout (core layout-guides.ts): its groups, their
 * text, their near-misses and its spacing, every position in the drawing's
 * px from the frame's corner, at the frame's zoom.
 */
class LayoutReader {
  readonly #boxes = new Map<Element, Seen>();
  /** A clip in the drawing's px, by the same one in its document's: one object each, so runs one clip cuts share it. */
  readonly #clipsIn = new Map<Edges, Edges>();
  /** What the frame and the drawing's window let show of each element, in its document's px. */
  readonly #clips: Clips;
  /** Every element of the drawing and of its layers. */
  readonly elements: readonly Element[];
  /** What opaque grounds and masks hide, in the drawing's px. */
  readonly #opaque: Opaque;
  readonly #drawing: HTMLElement;
  readonly #groupOf = new Map<Element, number>();
  /** The layers the drawing opened that stand outside it (a popover portalled to its document's body): read with it. */
  readonly #layers: readonly HTMLElement[];
  readonly #metrics = new Map<string, FontMetrics>();
  readonly #origin: DOMRect;
  readonly owners: Owners = new WeakMap();
  /** A canvas of the drawing's own document, whose faces it measures text in. */
  readonly #pen: CanvasRenderingContext2D | null;
  readonly #places = new Map<Element, LayoutPlace>();
  readonly #readings: Reading[] = [];
  readonly #root: string;
  readonly #styles = new Map<Element, CSSStyleDeclaration>();
  /** How the drawing's document stands in the page. */
  readonly #to: Mapping;
  readonly #trims: TrimRooms;
  /** Each element's box as laid out ({@link wholeOf}). */
  readonly #wholes = new Map<Element, LayoutBox | null>();
  readonly #zoomed: number;

  constructor(
    frame: HTMLElement,
    drawing: HTMLElement,
    layers: readonly HTMLElement[],
    root: string
  ) {
    this.#drawing = drawing;
    this.#layers = layers;
    this.#pen = drawing.ownerDocument.createElement("canvas").getContext("2d");
    this.#root = root;
    this.#trims = new TrimRooms(drawing, this.styleOf);
    this.#zoomed = Number(frame.style.zoom) || 1;
    this.#origin = frame.getBoundingClientRect();
    this.#to = mappingOf(drawing);
    const window = cutTo(windowOf(drawing), unmapped(this.#to, this.#origin));
    this.#clips = new Clips(window, this.styleOf);
    this.elements = [
      ...drawing.querySelectorAll("*"),
      ...layers.flatMap((layer) => [layer, ...layer.querySelectorAll("*")]),
    ];
    this.#opaque = new Opaque({
      clips: this.#clips,
      doc: drawing.ownerDocument,
      elements: this.elements,
      from: this.#fromDrawing,
      styleOf: this.styleOf,
      to: this.#toDrawing,
    });
    const box = this.drawn();
    this.#groupOf.set(
      drawing,
      this.#newReading(drawing, null, {
        box,
        clip: this.#clipIn(window),
        whole: box,
      })
    );
  }

  /** `edges`, in the page's px, in the drawing's. */
  readonly edgesIn = ({ bottom, left, right, top }: Edges): Edges => ({
    left: (left - this.#origin.left) / this.#zoomed,
    top: (top - this.#origin.top) / this.#zoomed,
    right: (right - this.#origin.left) / this.#zoomed,
    bottom: (bottom - this.#origin.top) / this.#zoomed,
  });

  /** `box`, in its document's px, in the drawing's. */
  readonly #toDrawing = (box: Edges): Edges => {
    const { sx, sy, x, y } = this.#to;
    return this.edgesIn({
      left: x + box.left * sx,
      top: y + box.top * sy,
      right: x + box.right * sx,
      bottom: y + box.bottom * sy,
    });
  };

  /** A point in the drawing's px, in its document's. */
  readonly #fromDrawing = (point: { x: number; y: number }) => {
    const { sx, sy, x, y } = this.#to;
    return {
      x: (point.x * this.#zoomed + this.#origin.left - x) / sx,
      y: (point.y * this.#zoomed + this.#origin.top - y) / sy,
    };
  };

  /** `clip`, in its document's px, in the drawing's. */
  #clipIn(clip: Edges): Edges {
    let known = this.#clipsIn.get(clip);
    if (!known) {
      known = this.#toDrawing(clip);
      this.#clipsIn.set(clip, known);
    }
    return known;
  }

  /** What lets `el` show, its own clip with it, in the drawing's px. */
  readonly clipOn = (el: Element): Edges => this.#clipIn(this.#clips.on(el));

  /** What lets the text and the children laid out in `el` show, in the drawing's px. */
  readonly clipWithin = (el: Element): Edges =>
    this.#clipIn(this.#clips.within(el));

  /** What is left in view of `box`, `el`'s own or a strip of it, that `clip` lets show: less what lies under something opaque. */
  readonly inView = (el: Element, box: LayoutBox, clip: Edges): Edges =>
    this.#opaque.leaves({ box: edgesOf(box), clip, el, words: false });

  /** The read is done: the document stands as it did. */
  release(): void {
    this.#opaque.release();
  }

  readonly boxIn = (box: DOMRect | DOMRectReadOnly): LayoutBox => ({
    x: px((box.left - this.#origin.left) / this.#zoomed),
    y: px((box.top - this.#origin.top) / this.#zoomed),
    w: px(box.width / this.#zoomed),
    h: px(box.height / this.#zoomed),
  });

  /** An element as the read names it: its selector, and where the project writes it (measure.ts `writtenAt`). */
  readonly placeOf = (el: Element): LayoutPlace => {
    let place = this.#places.get(el);
    if (!place) {
      place = { el: describe(el), source: writtenAt(el, this.#root) };
      this.#places.set(el, place);
    }
    return place;
  };

  readonly styleOf = (el: Element): CSSStyleDeclaration => {
    let style = this.#styles.get(el);
    if (!style) {
      style = styleIn(el);
      this.#styles.set(el, style);
    }
    return style;
  };

  /** Where `el` is written, else what it is: two that share it are one component's, a list's rows. */
  readonly writtenOf = (el: Element): string => {
    const { el: named, source } = this.placeOf(el);
    return source ?? named;
  };

  /** Whether `el`'s padding on `side` only gives back what its text trim took there. */
  readonly givesBack = (el: Element, side: SpacingRead["side"]): boolean =>
    this.#trims.givesBack(el, side);

  /** `el`'s paddings that hold room of their own: one that gives back its text trim is 0. */
  readonly roomOf = (el: Element): ChainLink["padding"] => {
    const [top, right, bottom, left] = paddingOf(this.styleOf(el));
    return [
      this.givesBack(el, "top") ? 0 : top,
      right,
      this.givesBack(el, "bottom") ? 0 : bottom,
      left,
    ];
  };

  /** Each element a person can see some of. */
  get boxes(): ReadonlyMap<Element, Seen> {
    return this.#boxes;
  }

  get readings(): readonly Reading[] {
    return this.#readings;
  }

  #newReading(el: Element, parent: number | null, seen: Seen): number {
    this.#readings.push({
      ...seen,
      el,
      gone: [],
      lines: [],
      parent,
      runs: [],
      scan: new Map(),
      text: { starts: [], stacked: [], ends: [], centres: [], baselines: [] },
    });
    return this.#readings.length - 1;
  }

  /** Group `group`'s edges of `kind`, as the near-miss scan reads them. */
  readonly scanOf = (group: number, kind: ScanKind): Edge[] => {
    const reading = this.#readings[group];
    if (!reading) {
      return [];
    }
    let edges = reading.scan.get(kind);
    if (!edges) {
      edges = [];
      reading.scan.set(kind, edges);
    }
    return edges;
  };

  /** The group whose content `el` is: its nearest surface, itself included. */
  #contentGroup(el: Element): number {
    const known = this.#groupOf.get(el);
    if (known !== undefined) {
      return known;
    }
    const parent = el.parentElement;
    return parent && this.#reads(parent) ? this.#contentGroup(parent) : 0;
  }

  /** Whether `el` stands in what is read: the drawing or a layer of it outside it. */
  #reads(el: Element): boolean {
    return (
      this.#drawing.contains(el) ||
      this.#layers.some((layer) => layer.contains(el))
    );
  }

  /** `el`'s box as laid out, in view or not, when it is larger than a hairline. */
  readonly wholeOf = (el: Element): LayoutBox | null => {
    let whole = this.#wholes.get(el);
    if (whole === undefined) {
      const box = this.boxIn(rectOf(el));
      whole = stands(box) ? box : null;
      this.#wholes.set(el, whole);
    }
    return whole;
  };

  /** Whether `el` is drawn at all, wherever it stands: laid out, neither hidden nor faded out whole. */
  #isDrawn(el: Element): boolean {
    return (
      this.wholeOf(el) !== null &&
      el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    );
  }

  /** `el` as far as a person can see it; null where they see none of it, or no more than a hairline. */
  #seen(el: Element): Seen | null {
    const whole = this.wholeOf(el);
    if (!(whole && this.#isDrawn(el))) {
      return null;
    }
    const clip = this.inView(el, whole, this.clipOn(el));
    const box = partIn(whole, clip);
    return stands(box) ? { box, clip, whole } : null;
  }

  /**
   * Each element a person can see, and each surface of them a group of its
   * own: its start and end, where they stand in view, among the edges of the
   * group it stands in, so a card's edge and a bordered control's are
   * scanned with the words beside them.
   */
  readSurfaces(): void {
    for (const el of this.elements) {
      const seen = this.#seen(el);
      if (!seen) {
        continue;
      }
      this.#boxes.set(el, seen);
      const style = this.styleOf(el);
      if (!isSurface(style)) {
        continue;
      }
      const outer = el.parentElement ? this.#contentGroup(el.parentElement) : 0;
      const id = this.#newReading(el, outer, seen);
      this.#groupOf.set(el, id);
      const place = this.placeOf(el);
      const { box, clip, whole } = seen;
      const { left, right } = edgesOf(whole);
      const rtl = style.direction === "rtl";
      for (const [kind, at] of [
        ["start", rtl ? right : left],
        ["end", rtl ? left : right],
      ] as const) {
        if (seenAcross(at, clip)) {
          this.scanOf(outer, kind).push({ at, box, owner: id, place });
        }
      }
    }
  }

  /** A font's ascent and descent, measured once by a canvas; a share of its size where none can be. */
  #fontOf(style: CSSStyleDeclaration): FontMetrics {
    const font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const known = this.#metrics.get(font);
    if (known) {
      return known;
    }
    const size = Number.parseFloat(style.fontSize) || 16;
    let read: FontMetrics = {
      ascent: size * 0.8,
      descent: size * 0.2,
      ink: { over: size * 0.7, under: size * 0.2 },
    };
    if (this.#pen) {
      this.#pen.font = font;
      const measured = this.#pen.measureText("Hg");
      if (measured.fontBoundingBoxAscent > 0) {
        read = {
          ascent: measured.fontBoundingBoxAscent,
          descent: measured.fontBoundingBoxDescent,
          ink: {
            over: measured.actualBoundingBoxAscent,
            under: measured.actualBoundingBoxDescent,
          },
        };
      }
    }
    this.#metrics.set(font, read);
    return read;
  }

  /** Every text line's runs, by a Range over each text node of the drawing and its layers, each in its group. */
  readText(): void {
    const doc = this.#drawing.ownerDocument;
    const range = doc.createRange();
    for (const root of [this.#drawing, ...this.#layers]) {
      const texts = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = texts.nextNode(); node; node = texts.nextNode()) {
        const parent = node.parentElement;
        if (parent && node.textContent?.trim() && this.#isDrawn(parent)) {
          range.selectNodeContents(node);
          this.#runsOf(
            parent,
            [...range.getClientRects()].map((rect) => inTop(node, rect))
          );
        }
      }
    }
  }

  /** The runs of one text node under `parent`, a rect a line, each as far as it shows: one whose letters are all out of view, the room over and under them in it or not, is `gone`. */
  #runsOf(parent: Element, rects: readonly DOMRect[]): void {
    const reading = this.#readings[this.#contentGroup(parent)];
    if (!reading) {
      return;
    }
    const style = this.styleOf(parent);
    const { ascent, descent, ink } = this.#fontOf(style);
    const em = Number.parseFloat(style.fontSize) || 16;
    const by = this.clipWithin(parent);
    // The run's content area centred in its box: its baseline the font's ascent down from the area's top.
    const area = (ascent + descent) / this.#zoomed;
    for (const rect of rects) {
      const whole = this.boxIn(rect);
      if (!stands(whole)) {
        continue;
      }
      const baseline = whole.y + (whole.h - area) / 2 + ascent / this.#zoomed;
      const letters = {
        ...whole,
        y: baseline - ink.over / this.#zoomed,
        h: (ink.over + ink.under) / this.#zoomed,
      };
      const clip = this.#opaque.leaves({
        box: edgesOf(letters),
        clip: by,
        el: parent,
        words: true,
      });
      if (!stands(partIn(letters, clip))) {
        reading.gone.push({ ...edgesOf(whole), by, em });
        continue;
      }
      const { left, right } = edgesOf(whole);
      reading.runs.push({
        ...edgesOf(partIn(whole, clip)),
        align: alignOf(style),
        baseline: px(baseline),
        by,
        clip,
        cutAt: {
          left: !seenAcross(left, clip),
          right: !seenAcross(right, clip),
        },
        el: parent,
        em,
        rtl: style.direction === "rtl",
      });
    }
  }

  /**
   * Group `id`'s runs joined into lines, each line's start, end or centre
   * and baselines kept as its text is set. Its text edges are said to the
   * group it stands in too, and its first baseline, so the surfaces standing
   * there are scanned against each other: not where lines stand over the
   * first in view, which is then wherever the scroll left it.
   */
  lineEdges(id: number): void {
    const reading = this.#readings[id];
    if (!reading) {
      return;
    }
    const outer = reading.parent;
    const guides = new Guides();
    const lines = linesOf(reading.runs);
    const spans: Span[] = [];
    for (const [index, line] of lines.entries()) {
      for (const chain of chainsOf(line)) {
        const span = this.#chainSaid(id, outer, chain, reading.gone, guides);
        if (span) {
          spans.push({ ...span, line: index });
        }
      }
      this.#baselinesSaid(id, line, guides);
    }
    reading.lines = guides.lines();
    reading.text = {
      starts: guides.ats("start"),
      stacked: stackedStarts(spans),
      ends: guides.ats("end"),
      centres: guides.ats("centre"),
      baselines: guides.ats("baseline"),
    };
    const [firstLine] = lines;
    const first = firstLine?.[0];
    if (
      firstLine &&
      first &&
      outer !== null &&
      seenDown(first.baseline, first.clip) &&
      !reading.gone.some((one) => one.top < first.top)
    ) {
      this.scanOf(outer, "baseline").push({
        at: first.baseline,
        box: boxOfRuns(firstLine),
        owner: id,
        place: this.placeOf(first.el),
      });
    }
  }

  /** A chain's edge kept in `edges` and said to its group and the one it stands in; its span when it starts a line. Nothing where that edge is out of view. */
  #chainSaid(
    id: number,
    outer: number | null,
    chain: readonly Run[],
    gone: readonly Stretch[],
    guides: Guides
  ): Omit<Span, "line"> | null {
    const edge = chainEdge(chain, gone);
    if (!edge) {
      return null;
    }
    const kind = edge.first.align;
    const box = boxOfRuns(chain);
    const said = {
      at: edge.at,
      box,
      owner: id,
      place: this.placeOf(edge.first.el),
    };
    guides.add(kind, edge.at, box.y, box.y + box.h);
    this.scanOf(id, kind).push(said);
    if (outer !== null) {
      this.scanOf(outer, kind).push(said);
    }
    return kind === "start"
      ? {
          left: edge.first.left,
          right: chain.at(-1)?.right ?? edge.first.right,
          start: edge.at,
        }
      : null;
  }

  /** A line's distinct baselines kept in `edges` and said to its group: two a near-miss apart are runs that should sit on one. */
  #baselinesSaid(id: number, runs: readonly Run[], guides: Guides): void {
    const line = runs.filter((run) => seenDown(run.baseline, run.clip));
    for (const at of distinct(line.map((run) => run.baseline))) {
      const on = line.filter((one) => Math.abs(one.baseline - at) < SAME_EDGE);
      const [run] = on;
      if (run) {
        const box = boxOfRuns(on);
        guides.add("baseline", at, box.x, box.x + box.w);
        this.scanOf(id, "baseline").push({
          at,
          box,
          owner: id,
          place: this.placeOf(run.el),
        });
      }
    }
  }

  /** Every near-miss: each group's edges scanned, and the surfaces standing in it read pair by pair. */
  nearMisses(): NearMiss[] {
    const misses: NearMiss[] = [];
    const seen = new Set<string>();
    const keep: KeepMiss = (miss, groups) => {
      misses.push(miss);
      this.owners.set(
        miss,
        groups.flatMap((group) => this.#readings[group]?.el ?? [])
      );
    };
    for (const [id, reading] of this.#readings.entries()) {
      for (const [kind, edges] of reading.scan) {
        nearMisses(kind, edges, id, keep, seen);
      }
      rowMisses(
        id,
        this.#readings.flatMap((one, at) => (one.parent === id ? [at] : [])),
        this.#readings,
        this.placeOf,
        keep
      );
    }
    return misses;
  }

  /** The drawing's own box. */
  drawn(): LayoutBox {
    return this.boxIn(rectOf(this.#drawing));
  }

  /** The element at the document's root, which holds the page's tokens. */
  get pageRoot(): Element {
    return this.#drawing.ownerDocument.documentElement;
  }

  /** Every colour its words, fills and borders are painted in, no token named yet. */
  painted(): Painted[] {
    return paintsAsked(this.#boxes.keys(), this.styleOf, ownWords).map(
      (one) => ({
        ...one,
        colour: this.styleOf(one.el).getPropertyValue(one.property),
        token: null,
      })
    );
  }

  /** Every text line's box, as read. */
  texts(): LayoutBox[] {
    return this.#readings.flatMap((reading) =>
      reading.runs.map((run) => ({
        x: run.left,
        y: run.top,
        w: run.right - run.left,
        h: run.bottom - run.top,
      }))
    );
  }

  /**
   * The text standing inside more than core `CHAIN_MOST` padded boxes
   * between it and its nearest surface: per group, each run's elements up
   * to (not with) the group's surface, every padded one a link; runs under
   * one chain of elements said once, their lines counted.
   */
  chains(): PaddedChain[] {
    const said = new Map<string, PaddedChain>();
    const ids = new Map<Element, number>();
    const idOf = (el: Element) => {
      let id = ids.get(el);
      if (id === undefined) {
        id = ids.size;
        ids.set(el, id);
      }
      return id;
    };
    for (const reading of this.#readings) {
      for (const run of reading.runs) {
        const links: Element[] = [];
        for (
          let at: Element | null = run.el;
          at && at !== reading.el && this.#reads(at);
          at = at.parentElement
        ) {
          if (this.roomOf(at).some((one) => one >= SAME_EDGE)) {
            links.unshift(at);
          }
        }
        if (links.length <= CHAIN_MOST) {
          continue;
        }
        const key = links.map(idOf).join(">");
        const known = said.get(key);
        if (known) {
          known.lines += 1;
          continue;
        }
        const chain: PaddedChain = {
          ...this.placeOf(run.el),
          box: {
            x: run.left,
            y: run.top,
            w: run.right - run.left,
            h: run.bottom - run.top,
          },
          chain: links.map((el): ChainLink => ({
            ...this.placeOf(el),
            padding: this.roomOf(el),
          })),
          lines: 1,
          surface: this.placeOf(reading.el),
        };
        said.set(key, chain);
        this.owners.set(chain, [run.el]);
      }
    }
    return [...said.values()];
  }
}

/** One value of an element a read names the token of: the piece of the read it is, and its own box. */
interface ValueStood {
  box: LayoutBox;
  of: PaintRead | SpacingRead;
}

/** Each element's values, by the element: its colours, its paddings and its gaps. */
type ValuesStood = Map<Element, ValueStood[]>;

/** A read, the elements each of its pieces was read off, the box of every text line it read (what a label keeps off), and each element's values. */
export interface LayoutReadOwned {
  owners: Owners;
  read: LayoutRead;
  texts: LayoutBox[];
  values: ValuesStood;
}

/**
 * Reads the layout of `drawing`, standing in `frame` (the box every
 * position is read from, at the frame's zoom), and of each of `layers`,
 * the layers it opened outside it (a popover portalled to its document's
 * body; one shown in place stands in the drawing and is read with it):
 * `host` holds the token probe, `own` is CawCo's own sheet (its tokens are
 * not the page's), `root` the toolchain root sources are said from. The
 * read comes with the elements each of its pieces was read off, and its
 * text lines' boxes. `named`: the colours are read too, each by the token
 * that paints it, and each spacing by the token its declaration names
 * (paints.ts).
 */
export function readLayout(
  frame: HTMLElement,
  drawing: HTMLElement,
  layers: readonly HTMLElement[],
  host: Element,
  own: Node | null,
  root: string,
  named: boolean
): LayoutReadOwned {
  const reader = new LayoutReader(frame, drawing, layers, root);
  try {
    return readBy(reader, drawing, host, own, named);
  } finally {
    reader.release();
  }
}

/** {@link readLayout}, by `reader`. */
function readBy(
  reader: LayoutReader,
  drawing: HTMLElement,
  host: Element,
  own: Node | null,
  named: boolean
): LayoutReadOwned {
  const { elements, owners } = reader;
  const { colours, tokens, unread: sheetsUnread } = pageTokens(host, own);
  const recipe = markRecipe(host, reader.styleOf);
  reader.readSurfaces();
  reader.readText();
  for (const id of reader.readings.keys()) {
    reader.lineEdges(id);
  }
  const misses = reader.nearMisses();
  const spaced = spacedOf(elements, reader, tokens, (el, side, value) =>
    reader.givesBack(el, side) ? "text-trim" : recipe.recipeOf(el, side, value)
  );
  recipe.release();
  const stacked = stackedOf(elements, reader);
  const inert = inertOf(elements, reader);
  const chains = reader.chains();
  const groups: LayoutGroup[] = reader.readings.map((reading, id) => {
    const group = {
      id,
      ...reader.placeOf(reading.el),
      box: reading.box,
      lines: reading.lines,
      parent: reading.parent,
      text: reading.text,
    };
    owners.set(group, [reading.el]);
    return group;
  });
  const values: ValuesStood = new Map();
  const painted = named ? reader.painted() : [];
  if (named) {
    nameTokens(
      painted,
      spaced,
      { colours: new ColoursWritten(host, colours), tokens },
      reader
    );
  }
  const paints = named ? paintReads(painted, reader, values) : null;
  const spacing = spacingReads(spaced, reader, values);
  const drawn = reader.drawn();
  const cut = clippedEdges(elements, drawing, reader);
  const leftOut =
    sheetsUnread > 0 || cut.past > 0
      ? {
          ...(sheetsUnread > 0 ? { sheets: sheetsUnread } : {}),
          ...(cut.past > 0 ? { clipped: cut.past } : {}),
        }
      : undefined;
  return {
    owners,
    texts: reader.texts(),
    values,
    read: {
      width: drawn.w,
      height: drawn.h,
      tokens,
      groups,
      nearMisses: misses,
      clipped: cut.said,
      stacked,
      inert,
      chains,
      ...(paints ? { paints } : {}),
      // Off-token first: what a reader acts on.
      spacing: [...spacing].sort(
        (a, b) => Number(a.token !== null) - Number(b.token !== null)
      ),
      ...(leftOut ? { leftOut } : {}),
    },
  };
}

/** One value of `el`'s, standing in `box`, kept in `values`. */
function valueKept(values: ValuesStood, el: Element, one: ValueStood): void {
  const kept = values.get(el) ?? [];
  kept.push(one);
  values.set(el, kept);
}

/** A colour of the drawing as it is read, before the same written one is folded. */
interface Painted {
  colour: string;
  el: Element;
  kind: PaintKind;
  property: string;
  token: string | null;
}

/** What `values` share when one written value gives them all (a list's rows' colour), grouped so its token is asked once. */
const byWritten = <T>(
  values: readonly T[],
  keyOf: (one: T) => string
): [T, ...T[]][] =>
  [...Map.groupBy(values, keyOf).values()].filter(
    (group): group is [T, ...T[]] => group.length > 0
  );

const paintKey = (
  { colour, el, kind }: Painted,
  { writtenOf }: LayoutReader
): string => `${writtenOf(el)}|${kind}|${colour}`;

/**
 * The token that gives each colour of `painted` and each spacing of
 * `spaced` that equals one, asked together (paints.ts `tokensOf`). A
 * spacing keeps the token its declaration names where that is the px it
 * stands at; one whose declaration names none is so many of the page's
 * unit, where it has one, never a token that only happens to be as long.
 */
function nameTokens(
  painted: readonly Painted[],
  spaced: readonly Spaced[],
  {
    colours: written,
    tokens,
  }: { colours: ColoursWritten; tokens: Readonly<Record<string, number>> },
  reader: LayoutReader
): void {
  const { pageRoot, styleOf } = reader;
  const colours = byWritten(painted, (one) => paintKey(one, reader));
  const spacings = byWritten(
    spaced.filter((one) => one.token?.startsWith("--")),
    (one) => spacedKey(one, reader)
  ).map((group) => ({ group, property: writtenBy(group[0], styleOf) }));
  const asks: TokenAsk[] = [
    // A colour's token is one the page's root holds: a surface that sets one anew for what stands on it leaves its name.
    ...colours.map(([{ el, property }]) => ({
      el,
      isToken: (name: string) =>
        styleOf(pageRoot).getPropertyValue(name) !== "",
      property,
      written: written.tokenOf,
    })),
    ...spacings.flatMap(({ group, property }) =>
      property
        ? [
            {
              el: group[0].el,
              isToken: (name: string) => Object.hasOwn(tokens, name),
              property,
            },
          ]
        : []
    ),
  ];
  const named = tokensOf(asks, styleOf);
  for (const group of colours) {
    const token = named.shift() ?? null;
    for (const one of group) {
      one.token = token;
    }
  }
  const { "--spacing": unit } = tokens;
  for (const { group, property } of spacings) {
    const name = property ? named.shift() : null;
    const [{ value }] = group;
    const token =
      (name ? tokenFor({ [name]: tokens[name] ?? 0 }, value) : null) ??
      (unit ? tokenFor({ "--spacing": unit }, value) : null);
    for (const one of group) {
      one.token = token ?? one.token;
    }
  }
}

/** `painted` each written one once, counted; each element's kept in `values`. */
function paintReads(
  painted: readonly Painted[],
  reader: LayoutReader,
  values: ValuesStood
): PaintRead[] {
  const kept = new Map<string, PaintRead>();
  for (const one of painted) {
    const { colour, el, kind, token } = one;
    const box = reader.boxes.get(el)?.box;
    if (!box) {
      continue;
    }
    const key = paintKey(one, reader);
    let read = kept.get(key);
    if (read) {
      read.count += 1;
    } else {
      read = { ...reader.placeOf(el), box, colour, count: 1, kind, token };
      kept.set(key, read);
      reader.owners.set(read, [el]);
    }
    valueKept(values, el, { box, of: read });
  }
  return [...kept.values()];
}

/** A box's four sides, as `Past` names them. */
const PAST_SIDES = ["top", "right", "bottom", "left"] as const;

/** A colour function or name inside a shadow layer: `rgb(…)`, `oklch(…)`, `color(…)`, `transparent`. */
const COLOUR = /[a-z-]+\([^()]*\)|\btransparent\b|\bcurrentcolor\b/giu;
/** An inset shadow layer's keyword. */
const INSET = /\binset\b/u;
/** A length in a computed shadow layer. */
const LENGTH = /-?[\d.]+px/gu;

/** How far one layer of a computed `box-shadow` reaches past its box on each side, and what it is; null for an inset or unseen layer. */
function layerReach(layer: string): { part: EdgePart; past: Past } | null {
  if (INSET.test(layer)) {
    return null;
  }
  const colour = layer.match(COLOUR)?.[0] ?? "";
  if (colour && seeThrough(colour)) {
    return null;
  }
  const [x = 0, y = 0, blur = 0, spread = 0] = (
    layer.replace(COLOUR, " ").match(LENGTH) ?? []
  ).map(Number.parseFloat);
  const out = blur + spread;
  if (out <= 0 && x === 0 && y === 0) {
    return null;
  }
  return {
    part: blur > 0 ? "shadow" : "ring",
    past: { top: out - y, right: out + x, bottom: out + y, left: out - x },
  };
}

/** How far `style`'s rings, shadows and outline reach past its box on each side, and which of them do; null where none does. */
function edgeReach(
  style: CSSStyleDeclaration
): { by: EdgePart[]; past: Past } | null {
  const past: Past = { top: 0, right: 0, bottom: 0, left: 0 };
  const by = new Set<EdgePart>();
  const take = (part: EdgePart, reach: Past) => {
    for (const side of PAST_SIDES) {
      if (reach[side] > past[side]) {
        past[side] = reach[side];
        by.add(part);
      }
    }
  };
  for (const layer of listed(style.boxShadow)) {
    const reach = layerReach(layer);
    if (reach) {
      take(reach.part, reach.past);
    }
  }
  const outline = lengthOf(style.outlineWidth);
  if (style.outlineStyle !== "none" && outline > 0) {
    const out = outline + lengthOf(style.outlineOffset);
    take("outline", { top: out, right: out, bottom: out, left: out });
  }
  return by.size > 0 ? { by: [...by], past } : null;
}

/**
 * The nearest ancestor of `el` that clips it, up to the drawing, and the
 * axes it clips; null where none does. A box in the top layer (a float the
 * kit shows in place) escapes every ancestor's clip: none past it clips;
 * one placed `absolute`, those of the ancestors it isn't placed against.
 */
function clipOf(
  el: Element,
  drawing: HTMLElement,
  reader: LayoutReader
): { clip: Element; clips: { x: boolean; y: boolean } } | null {
  let below: Element = el;
  let clip: Element | null = el.parentElement;
  let escapes = false;
  while (clip && !inTopLayer(below)) {
    const style = reader.styleOf(clip);
    escapes ||= reader.styleOf(below).position === "absolute";
    escapes &&= !places(style);
    const clips = clipsOf(style);
    if (!escapes && (clips.x || clips.y)) {
      return { clip, clips };
    }
    below = clip;
    clip = clip === drawing ? null : clip.parentElement;
  }
  return null;
}

/** Whether `rect` stands inside `inner`: a box that runs past its clip is scrolled or overflowing. */
const standsIn = (rect: DOMRect, inner: Edges): boolean =>
  rect.top >= inner.top - CLIP_PAST_PX &&
  rect.bottom <= inner.bottom + CLIP_PAST_PX &&
  rect.left >= inner.left - CLIP_PAST_PX &&
  rect.right <= inner.right + CLIP_PAST_PX;

/** How far `reach` past `rect` runs past `inner` on each side its clip clips, rounded; 0 where it is cut by no more than core `CLIP_PAST_PX`. */
function cutOf(
  rect: DOMRect,
  reach: Past,
  inner: Edges,
  clips: { x: boolean; y: boolean }
): Past {
  const past: Past = {
    top: clips.y ? inner.top - (rect.top - reach.top) : 0,
    right: clips.x ? rect.right + reach.right - inner.right : 0,
    bottom: clips.y ? rect.bottom + reach.bottom - inner.bottom : 0,
    left: clips.x ? inner.left - (rect.left - reach.left) : 0,
  };
  for (const side of PAST_SIDES) {
    past[side] = past[side] > CLIP_PAST_PX ? px(past[side]) : 0;
  }
  return past;
}

/** The clip's nearest ancestor with padding on a side in `cut`, up to the drawing: the padding that, moved onto the clip, holds the edge inside it. */
function paddedOf(
  clip: Element,
  cut: Past,
  drawing: HTMLElement,
  reader: LayoutReader
): Element | null {
  const sides = PAST_SIDES.filter((side) => cut[side] > 0);
  let padded: Element | null = clip === drawing ? null : clip.parentElement;
  while (padded) {
    const [top, right, bottom, left] = reader.roomOf(padded);
    const of: Past = { top, right, bottom, left };
    if (sides.some((side) => of[side] > 0)) {
      return padded;
    }
    padded = padded === drawing ? null : padded.parentElement;
  }
  return null;
}

/**
 * `reach` past `rect`, cut to the border box of each element from `el` up
 * to (not including) `clip` that draws under a mask: a mask paints nothing
 * past its own box (`mask-clip`, the border box unless it says
 * `no-clip`), so what reaches past it was cut there on purpose, never by
 * the clip (a folder tab's cast, masked to the tab's own box).
 */
function maskedReach(
  el: Element,
  clip: Element,
  rect: DOMRect,
  reach: Past,
  reader: LayoutReader
): Past {
  const cut: Past = { ...reach };
  let at: Element | null = el;
  while (at && at !== clip) {
    const style = reader.styleOf(at);
    if (style.maskImage !== "none" && !style.maskClip.includes("no-clip")) {
      const box = rectOf(at);
      cut.top = Math.min(cut.top, Math.max(0, rect.top - box.top));
      cut.right = Math.min(cut.right, Math.max(0, box.right - rect.right));
      cut.bottom = Math.min(cut.bottom, Math.max(0, box.bottom - rect.bottom));
      cut.left = Math.min(cut.left, Math.max(0, rect.left - box.left));
    }
    at = at.parentElement;
  }
  return cut;
}

/** `el`'s cut edge, when a clip cuts its ring, shadow or outline and its own box stands inside that clip, on the sides where a person sees the cut; null otherwise. */
function clippedEdgeOf(
  el: Element,
  drawing: HTMLElement,
  reader: LayoutReader
): ClippedEdge | null {
  const seen = reader.boxes.get(el);
  const reach = seen ? edgeReach(reader.styleOf(el)) : null;
  const held = reach ? clipOf(el, drawing, reader) : null;
  if (!(seen && reach && held)) {
    return null;
  }
  const rect = rectOf(el);
  const inner = paddingBox(reader.styleOf(held.clip), rectOf(held.clip));
  if (!standsIn(rect, inner)) {
    return null;
  }
  const past = cutOf(
    rect,
    maskedReach(el, held.clip, rect, reach.past, reader),
    inner,
    held.clips
  );
  const cutAt = reader.edgesIn(inner);
  const shows = reader.clipOn(held.clip);
  for (const side of PAST_SIDES) {
    const inView = side === "top" || side === "bottom" ? seenDown : seenAcross;
    // The cut seen, and the side of its own box it is cut on.
    if (!(
      inView(cutAt[side], shows) && inView(edgesOf(seen.whole)[side], seen.clip)
    )) {
      past[side] = 0;
    }
  }
  if (PAST_SIDES.every((side) => past[side] === 0)) {
    return null;
  }
  const padded = paddedOf(held.clip, past, drawing, reader);
  return {
    ...reader.placeOf(el),
    box: seen.box,
    by: reach.by,
    clip: {
      ...reader.placeOf(held.clip),
      box: reader.boxIn(rectOf(held.clip)),
    },
    padded: padded ? reader.placeOf(padded) : null,
    past,
  };
}

/**
 * Every element in `elements` whose ring, shadow or outline reaches past
 * the nearest box that clips it by more than core `CLIP_PAST_PX`, its own
 * box inside that one, once for each element's source and its clip's: the
 * first core `CLIPPED_MAX` said, the rest counted. Each names its clip and
 * the clip's nearest ancestor padded on a cut side, the padding to move
 * onto the clip.
 */
function clippedEdges(
  elements: readonly Element[],
  drawing: HTMLElement,
  reader: LayoutReader
): { past: number; said: ClippedEdge[] } {
  const { owners } = reader;
  const said: ClippedEdge[] = [];
  const seen = new Set<string>();
  let past = 0;
  for (const el of elements) {
    const edge = clippedEdgeOf(el, drawing, reader);
    const key = edge
      ? `${edge.source ?? edge.el}|${edge.clip.source ?? edge.clip.el}`
      : "";
    if (!edge || seen.has(key)) {
      continue;
    }
    seen.add(key);
    if (said.length < CLIPPED_MAX) {
      said.push(edge);
      owners.set(edge, [el]);
    } else {
      past += 1;
    }
  }
  return { past, said };
}

/** A near-miss kept, with the groups its two sides were read in. */
type KeepMiss = (miss: NearMiss, groups: readonly number[]) => void;

/** The near-misses among `edges` of `kind` in group `group`: neighbours apart by more than one edge and no more than {@link NEAR_MISS_PX}. */
function nearMisses(
  kind: ScanKind,
  edges: Edge[],
  group: number,
  keep: KeepMiss,
  seen: Set<string>
): void {
  const sorted = [...edges].sort((a, b) => a.at - b.at);
  for (let at = 1; at < sorted.length; at += 1) {
    const a = sorted[at - 1];
    const b = sorted[at];
    if (!(a && b)) {
      continue;
    }
    const apart = b.at - a.at;
    // Two edges of one surface standing in this group are scanned in its own.
    const oneOther = a.owner === b.owner && a.owner !== group;
    // Two baselines or centres within a px are their fonts' metrics, never a nudge.
    const floor =
      kind === "baseline" || kind === "centre" ? TEXT_MISS_MIN : SAME_EDGE;
    if (apart < floor || apart > NEAR_MISS_PX || oneOther) {
      continue;
    }
    const key = `${kind}|${px(a.at)}|${px(b.at)}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    keep(
      {
        kind,
        apart: px(apart),
        within: a.owner === b.owner ? "group" : "siblings",
        group,
        a: { at: px(a.at), box: a.box, ...a.place },
        b: { at: px(b.at), box: b.box, ...b.place },
      },
      [a.owner, b.owner]
    );
  }
}

/** The most surfaces standing in one group whose rows are read pair by pair. Ours: a screen's tiles, a list's first rows. */
const ROW_PAIRS_MAX = 60;

/**
 * The near-misses among the surfaces standing side by side in group
 * `group`: two whose boxes share some of a row stand aligned when their
 * tops, middles or bottoms meet, in view or not; when none meets and the
 * nearest pair of one kind in view is within {@link NEAR_MISS_PX}, that pair
 * is a near-miss. A middle is of both ends, so it takes both in view.
 */
function rowMisses(
  group: number,
  ids: number[],
  readings: readonly Reading[],
  placeOf: (el: Element) => LayoutPlace,
  keep: KeepMiss
): void {
  const ends = (box: LayoutBox) => [box.y, box.y + box.h / 2, box.y + box.h];
  const inView = ({ clip, whole }: Reading) => {
    const { bottom, top } = edgesOf(whole);
    const [over, under] = [seenDown(top, clip), seenDown(bottom, clip)];
    return [over, over && under, under];
  };
  const kept = ids.slice(0, ROW_PAIRS_MAX);
  for (const [at, one] of kept.entries()) {
    for (const other of kept.slice(at + 1)) {
      const a = readings[one];
      const b = readings[other];
      if (!(a && b)) {
        continue;
      }
      const shared =
        Math.min(a.box.y + a.box.h, b.box.y + b.box.h) -
        Math.max(a.box.y, b.box.y);
      if (shared <= 0) {
        continue;
      }
      const mine = ends(a.whole);
      const theirs = ends(b.whole);
      const apart = mine.map((y, kind) => Math.abs(y - (theirs[kind] ?? y)));
      if (apart.some((each) => each < SAME_EDGE)) {
        continue;
      }
      const [seenA, seenB] = [inView(a), inView(b)];
      const shown = apart.map((each, kind) =>
        seenA[kind] && seenB[kind] ? each : Number.POSITIVE_INFINITY
      );
      const gap = Math.min(...shown);
      const nearest = shown.indexOf(gap);
      if (gap > NEAR_MISS_PX) {
        continue;
      }
      keep(
        {
          kind: "surface",
          apart: px(gap),
          within: "siblings",
          group,
          a: { at: px(mine[nearest] ?? 0), box: a.box, ...placeOf(a.el) },
          b: { at: px(theirs[nearest] ?? 0), box: b.box, ...placeOf(b.el) },
        },
        [one, other]
      );
    }
  }
}

/** Children of `el` that lay out as boxes: `display: contents` opened to its own, plain inline runs and placed layers left out. */
function laidChildren(
  el: Element,
  styleOf: (el: Element) => CSSStyleDeclaration
): Element[] {
  const out: Element[] = [];
  for (const child of childElements(el)) {
    const style = styleOf(child);
    if (style.display === "contents") {
      out.push(...laidChildren(child, styleOf));
    } else if (
      style.display !== "none" &&
      style.display !== "inline" &&
      style.position !== "absolute" &&
      style.position !== "fixed"
    ) {
      out.push(child);
    }
  }
  return out;
}

/** Keeps a spacing as it is read. */
type Keep = (
  el: Element,
  kind: SpacingRead["kind"],
  side: SpacingRead["side"],
  value: number,
  box: LayoutBox
) => void;

/** The strip of `box` `deep` px in from its edge on `side`. */
const stripOf = (box: LayoutBox, side: BoxSide, deep: number): LayoutBox =>
  ({
    top: { ...box, h: deep },
    bottom: { ...box, y: box.y + box.h - deep, h: deep },
    left: { ...box, w: deep },
    right: { ...box, x: box.x + box.w - deep, w: deep },
  })[side];

/** `el`'s four paddings, each a strip inside its border. */
function paddingsOf(
  el: Element,
  box: LayoutBox,
  style: CSSStyleDeclaration,
  keep: Keep
): void {
  const { bottom, left, right, top } = paddingBox(style, edgesOf(box));
  const inner = { x: left, y: top, w: right - left, h: bottom - top };
  for (const [index, value] of paddingOf(style).entries()) {
    const side = SIDES[index];
    if (side) {
      keep(el, "padding", side, value, stripOf(inner, side, value));
    }
  }
}

/** How much of two boxes' spans along one axis they share; 0 or less where none. */
const sharedAcross = (a: LayoutBox, b: LayoutBox): number =>
  Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
const sharedDown = (a: LayoutBox, b: LayoutBox): number =>
  Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);

/** A child as its container's gaps are read: its element, its box as laid out, and whether a person sees any of it. */
interface Child {
  box: LayoutBox;
  el: Element;
  seen: boolean;
}

/** Of the children `before` one, the nearest above it sharing some of its width, and the nearest beside it sharing some of its height (to its left, or its right in a right-to-left row); null for one unseen, and for an unseen one's own. */
function neighboursOf(
  { box, seen }: Child,
  before: readonly Child[]
): { above: Child | null; beside: Child | null } {
  if (!seen) {
    return { above: null, beside: null };
  }
  let above: Child | null = null;
  let beside: Child | null = null;
  const nearer = (b: LayoutBox, now: Child | null) =>
    !now || Math.abs(b.x - box.x) < Math.abs(now.box.x - box.x);
  for (const one of before) {
    const b = one.box;
    if (sharedAcross(b, box) > 0 && b.y + b.h <= box.y + SAME_EDGE) {
      above = !above || b.y + b.h > above.box.y + above.box.h ? one : above;
    } else if (
      sharedDown(b, box) > 0 &&
      sharedAcross(b, box) <= SAME_EDGE &&
      nearer(b, beside)
    ) {
      beside = one;
    }
  }
  return {
    above: above?.seen ? above : null,
    beside: beside?.seen ? beside : null,
  };
}

/** Distributed room: `space-between`, `space-around`, `space-evenly`. */
const SPREAD = /^space-/u;

/** Whether `el`'s margin on `side` is `auto`, as its computed value says (a used value hides it); never where the browser has no typed style. */
const autoMargin = (el: Element, side: string): boolean =>
  "computedStyleMap" in el &&
  el.computedStyleMap().get(side)?.toString() === "auto";

/**
 * Whether the room between two children along `axis` (`pair`, the first
 * before the second along it) is handed out of their container's free
 * room rather than written as a length: the container spreads its items
 * along it, either child's margin on that axis is `auto`, or, in a flex or
 * grid container, the room `measured` runs past what is written there (the
 * container's gap on that axis and the two margins facing each other): the
 * rest came of a track's size or a line's stretch, no length to fix.
 */
function freeRoom(
  container: CSSStyleDeclaration,
  axis: "x" | "y",
  pair: readonly [Element, Element],
  measured: number,
  styleOf: (el: Element) => CSSStyleDeclaration
): boolean {
  const flex = container.display.includes("flex");
  const grid = container.display.includes("grid");
  const main = container.flexDirection.startsWith("row") ? "x" : "y";
  const spread =
    (flex && axis === main) || grid
      ? SPREAD.test(
          axis === "x" || flex
            ? container.justifyContent
            : container.alignContent
        )
      : false;
  const sides =
    axis === "x"
      ? ["margin-left", "margin-right"]
      : ["margin-top", "margin-bottom"];
  if (spread || pair.some((el) => sides.some((side) => autoMargin(el, side)))) {
    return true;
  }
  if (!(flex || grid)) {
    return false;
  }
  const [first, second] = pair;
  const written =
    lengthOf(axis === "x" ? container.columnGap : container.rowGap) +
    lengthOf(
      axis === "x" ? styleOf(first).marginRight : styleOf(first).marginBottom
    ) +
    lengthOf(
      axis === "x" ? styleOf(second).marginLeft : styleOf(second).marginTop
    );
  return measured - written >= SAME_EDGE;
}

/** The gaps between `el`'s children: each child to the nearest one before it above and beside it, a gap its container hands out of its free room left out (no written spacing to fix). */
function gapsOf(
  el: Element,
  children: readonly Child[],
  keep: Keep,
  styleOf: (el: Element) => CSSStyleDeclaration
): void {
  const style = styleOf(el);
  for (const [at, one] of children.entries()) {
    const { box, el: child } = one;
    const { above, beside } = neighboursOf(one, children.slice(0, at));
    if (above) {
      const from = above.box.y + above.box.h;
      const x = Math.max(above.box.x, box.x);
      if (!freeRoom(style, "y", [above.el, child], box.y - from, styleOf)) {
        keep(el, "gap", "y", box.y - from, {
          x: px(x),
          y: px(from),
          w: px(Math.min(above.box.x + above.box.w, box.x + box.w) - x),
          h: px(box.y - from),
        });
      }
    }
    if (beside) {
      const b = beside.box;
      const leftOf = b.x + b.w <= box.x + SAME_EDGE;
      const from = leftOf ? b.x + b.w : box.x + box.w;
      const to = leftOf ? box.x : b.x;
      const y = Math.max(b.y, box.y);
      const pair: [Element, Element] = leftOf
        ? [beside.el, child]
        : [child, beside.el];
      if (!freeRoom(style, "x", pair, to - from, styleOf)) {
        keep(el, "gap", "x", to - from, {
          x: px(from),
          y: px(y),
          w: px(to - from),
          h: px(Math.min(b.y + b.h, box.y + box.h) - y),
        });
      }
    }
  }
}

/** The most children of one element whose gaps are read, from the first in view. Ours: a long list's first screenfuls. */
const CHILDREN_READ = 200;

/** A spacing as it is read, before the same written one is folded. */
interface Spaced {
  box: LayoutBox;
  el: Element;
  kind: SpacingRead["kind"];
  side: SpacingRead["side"];
  token: string | null;
  value: number;
}

/** The property a spacing is written by on its element: a padding's side, or the container's gap where that is all the room there. */
const writtenBy = (
  { el, kind, side, value }: Spaced,
  styleOf: (el: Element) => CSSStyleDeclaration
): string | null => {
  if (kind === "padding") {
    return `padding-${side}`;
  }
  const property = side === "x" ? "column-gap" : "row-gap";
  const gap = lengthOf(styleOf(el).getPropertyValue(property));
  return Math.abs(gap - value) < SAME_EDGE ? property : null;
};

/** What two spacings share when one written spacing gives both: a list's rows' paddings. */
const spacedKey = (
  { el, kind, side, value }: Spaced,
  { writtenOf }: LayoutReader
): string => `${writtenOf(el)}|${kind}|${side}|${px(value)}`;

/**
 * Every padding side and every gap in view: a gap the room between a child
 * and the nearest one before it that stands above it (down) or beside it
 * (across), sharing some of its span. A child that holds its place unseen (a
 * button faded out until a hover) has no gaps read, and the ones beside it
 * none across it.
 */
function spacedOf(
  walked: readonly Element[],
  reader: LayoutReader,
  tokens: Record<string, number>,
  recipeOf: Recipe
): Spaced[] {
  const { boxes, styleOf } = reader;
  const spaced: Spaced[] = [];
  const keep: Keep = (el, kind, side, value, whole) => {
    const box =
      value >= OPTICAL_MOST
        ? spanIn(
            whole,
            side,
            reader.inView(
              el,
              whole,
              kind === "padding" ? reader.clipOn(el) : reader.clipWithin(el)
            )
          )
        : null;
    if (box) {
      const token =
        (kind === "padding" ? recipeOf(el, side, value) : null) ??
        tokenFor(tokens, value);
      spaced.push({ box, el, kind, side, token, value });
    }
  };
  for (const el of walked) {
    const seen = boxes.get(el);
    if (!seen) {
      continue;
    }
    paddingsOf(el, seen.whole, styleOf(el), keep);
    const laid = laidChildren(el, styleOf).flatMap((child) => {
      const box = reader.wholeOf(child);
      return box ? [{ el: child, box, seen: boxes.has(child) }] : [];
    });
    const from = laid.findIndex((child) => child.seen);
    if (from !== -1) {
      const children = laid.slice(from, from + CHILDREN_READ);
      gapsOf(el, children, keep, styleOf);
    }
  }
  return spaced;
}

/** `spaced` each written one once, counted; each element's kept in `values`. */
function spacingReads(
  spaced: readonly Spaced[],
  reader: LayoutReader,
  values: ValuesStood
): SpacingRead[] {
  const kept = new Map<string, SpacingRead>();
  for (const one of spaced) {
    const { box, el, kind, side, token, value } = one;
    const key = `${spacedKey(one, reader)}|${token}`;
    let read = kept.get(key);
    if (read) {
      read.count += 1;
    } else {
      read = {
        ...reader.placeOf(el),
        kind,
        side,
        px: px(value),
        token,
        box,
        count: 1,
      };
      kept.set(key, read);
      reader.owners.set(read, [el]);
    }
    valueKept(values, el, { box, of: read });
  }
  return [...kept.values()];
}

/* --- How the boxes are built ---------------------------------------------- */

/** An element's paddings, px: top, right, bottom, left. */
const paddingOf = (style: CSSStyleDeclaration): ChainLink["padding"] => [
  lengthOf(style.paddingTop),
  lengthOf(style.paddingRight),
  lengthOf(style.paddingBottom),
  lengthOf(style.paddingLeft),
];

/** A `text-box-edge` whose trim leaves a band from the alphabetic baseline up one font unit: that unit. */
const TRIM_BAND = /^(ex|cap) alphabetic$/u;
/** A block container, the one box a text trim reaches or runs on through (CSS Inline 3); a flex, grid or table box keeps its whole line. */
const BLOCK_FLOW = /^(?:block|inline-block|list-item|flow-root|table-cell)$/u;
/** The font properties `1lh`, `1ex` and `1cap` are measured from. */
const FACE = [
  "font-family",
  "font-size",
  "font-size-adjust",
  "font-stretch",
  "font-style",
  "font-variation-settings",
  "font-weight",
  "line-height",
] as const;

/**
 * The room text trims took and their padding gives back (design.css
 * `mark-text`, `mark-line`, `mark-cap`): a run trimmed to its x-height or
 * capitals (`text-box: trim-both`) is padded by `(1lh - 1ex) / 2` (`1cap`)
 * on each block side, so its box stands as tall as its line and its
 * letters' middle is the box's. Such a padding is the trim's other half, no
 * spacing. The band is read off the element's own computed `text-box-edge`,
 * and the px resolved by the browser in the element's own face and line.
 */
class TrimRooms {
  readonly #host: Element;
  readonly #rooms = new Map<string, number>();
  readonly #styleOf: (el: Element) => CSSStyleDeclaration;

  constructor(host: Element, styleOf: (el: Element) => CSSStyleDeclaration) {
    this.#host = host;
    this.#styleOf = styleOf;
  }

  /** Whether `el`'s padding on `side` is what its trim took there: the recipe's own length, on a side the trim reaches. */
  givesBack(el: Element, side: SpacingRead["side"]): boolean {
    if (side !== "top" && side !== "bottom") {
      return false;
    }
    const style = this.#styleOf(el);
    const band =
      style.getPropertyValue("text-box-trim") === "trim-both"
        ? TRIM_BAND.exec(style.getPropertyValue("text-box-edge"))?.[1]
        : undefined;
    if (!band) {
      return false;
    }
    const padding = lengthOf(
      side === "top" ? style.paddingTop : style.paddingBottom
    );
    return (
      padding > 0 &&
      Math.abs(this.#roomOf(style, band) - padding) < SAME_EDGE &&
      BLOCK_FLOW.test(style.display) &&
      this.#endsInLine(el, side) === true
    );
  }

  /** `(1lh - 1<band>) / 2` in `style`'s face and line, px; each face resolved once in a probe. */
  #roomOf(style: CSSStyleDeclaration, band: string): number {
    const face = FACE.map((name) => [name, style.getPropertyValue(name)]);
    const key = JSON.stringify([band, face]);
    let room = this.#rooms.get(key);
    if (room === undefined) {
      const probe = this.#host.ownerDocument.createElement("span");
      for (const [name = "", value = ""] of face) {
        probe.style.setProperty(name, value);
      }
      probe.style.position = "absolute";
      probe.style.visibility = "hidden";
      probe.style.paddingLeft = `calc((1lh - 1${band}) / 2)`;
      this.#host.append(probe);
      room = lengthOf(styleIn(probe).paddingLeft);
      probe.remove();
      this.#rooms.set(key, room);
    }
    return room;
  }

  /**
   * Whether what `el` holds first (`top`) or last (`bottom`) in its flow is
   * a line, its own or that of a block no padding or border stands before:
   * where a trim reaches. Null when it holds nothing in flow.
   */
  #endsInLine(el: Element, side: "top" | "bottom"): boolean | null {
    const nodes = [...el.childNodes];
    for (const node of side === "top" ? nodes : nodes.reverse()) {
      if (isA(node, "Element")) {
        const ends = this.#lineAt(node, side);
        if (ends !== null) {
          return ends;
        }
      } else if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) {
        return true;
      }
    }
    return null;
  }

  /** {@link #endsInLine} for one child: true for an inline one, null for one out of flow or empty. */
  #lineAt(child: Element, side: "top" | "bottom"): boolean | null {
    const style = this.#styleOf(child);
    const { display } = style;
    if (
      display === "none" ||
      style.position === "absolute" ||
      style.position === "fixed" ||
      style.cssFloat !== "none"
    ) {
      return null;
    }
    if (display === "contents") {
      return this.#endsInLine(child, side);
    }
    if (display.startsWith("inline")) {
      return true;
    }
    const before =
      side === "top"
        ? lengthOf(style.paddingTop) + lengthOf(style.borderTopWidth)
        : lengthOf(style.paddingBottom) + lengthOf(style.borderBottomWidth);
    return BLOCK_FLOW.test(display) && !child.matches(REPLACED) && before === 0
      ? this.#endsInLine(child, side)
      : false;
  }
}

/** A padding side a recipe worked out: the mark recipe's class, or `text-trim` for one that gives back its text trim ({@link TrimRooms}); null for one written by hand. */
type Recipe = (
  el: Element,
  side: SpacingRead["side"],
  value: number
) => string | null;

/** A class that sizes a mark box to a control's height (design.css `mark-h-*`), under any variant: its step. */
const MARK_H = /(?:^|:)mark-h-([\w.-]+)$/u;
/** The mark box itself (design.css `mark-box`), under any variant. */
const MARK_BOX = /(?:^|:)mark-box$/u;
/** A step on Tailwind's number scale (`mark-h-8`), not a named token's (`mark-h-control-md`). */
const NUMBER_STEP = /^\d+(?:\.\d+)?$/u;
/** A line's height where its style says `normal`: the share of its font size browsers lay a line at. Ours, CSS 2's suggested 1.0 to 1.2. */
const NORMAL_LEADING = 1.2;

/**
 * The mark recipe's paddings (design.css `mark-box`, `mark-h-*`): a box
 * sized to a control's height `H` pads its block sides by what that height
 * leaves round its line less its edge, `(H − 1lh) / 2 − edge`, and its
 * inline sides by that and half of what the line has over the cap height,
 * `+ (1lh − 1cap) / 2`, unless it sets `--box-px` (a capsule's own step,
 * a token); a mark box with no height (an icon button's) pads its inline
 * sides by that half over its block padding alike. A padding so worked out is on the grid by construction (a
 * chip's 7px, a button's 9.72px); one a box was given by hand (a chip at
 * 3px) is not, and is read against the tokens. Each `mark-h-*` step is
 * resolved once in a probe in `host`, released after the read.
 */
function markRecipe(
  host: Element,
  styleOf: (el: Element) => CSSStyleDeclaration
): { recipeOf: Recipe; release: () => void } {
  const doc = host.ownerDocument;
  const probe = doc.createElement("span");
  probe.style.position = "absolute";
  probe.style.visibility = "hidden";
  const pen = doc.createElement("canvas").getContext("2d");
  const heights = new Map<string, number | null>();
  const heightOf = (step: string): number | null => {
    if (!heights.has(step)) {
      if (!probe.isConnected) {
        host.append(probe);
      }
      probe.style.paddingLeft = NUMBER_STEP.test(step)
        ? `calc(var(--spacing) * ${step})`
        : `var(--spacing-${step})`;
      const value = Number.parseFloat(styleIn(probe).paddingLeft);
      heights.set(step, Number.isFinite(value) && value > 0 ? value : null);
    }
    return heights.get(step) ?? null;
  };
  const capOf = (style: CSSStyleDeclaration, size: number): number => {
    if (!pen) {
      return size * 0.7;
    }
    pen.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    return pen.measureText("H").actualBoundingBoxAscent || size * 0.7;
  };
  const recipeOf: Recipe = (el, side, value) => {
    const classes = [...el.classList];
    const steps = classes.flatMap((one) => {
      const step = MARK_H.exec(one)?.[1];
      return step ? [step] : [];
    });
    const boxed = classes.some((one) => MARK_BOX.test(one));
    if (!(boxed || steps.length > 0)) {
      return null;
    }
    const style = styleOf(el);
    const size = Number.parseFloat(style.fontSize) || 16;
    const line = Number.parseFloat(style.lineHeight) || size * NORMAL_LEADING;
    if (side === "top" || side === "bottom") {
      const edge = lengthOf(style.borderTopWidth);
      const step = steps.find((one) => {
        const height = heightOf(one);
        return (
          height !== null &&
          Math.abs((height - line) / 2 - edge - value) < SAME_EDGE
        );
      });
      return step ? `mark-h-${step}` : null;
    }
    // Inline: the block padding, whatever set it, and half the line over the cap height; a capsule's `--box-px` is a token of its own.
    if (
      (side !== "left" && side !== "right") ||
      style.getPropertyValue("--box-px").trim()
    ) {
      return null;
    }
    const over = (line - capOf(style, size)) / 2;
    const even =
      Math.abs(lengthOf(style.paddingTop) + over - value) < SAME_EDGE;
    if (!even) {
      return null;
    }
    return steps[0] ? `mark-h-${steps[0]}` : "mark-box";
  };
  return { recipeOf, release: () => probe.remove() };
}

/** Whether `el` holds words of its own, beside its children. */
const ownWords = (el: Element): boolean =>
  [...el.childNodes].some(
    (node) => node.nodeType === Node.TEXT_NODE && !!node.textContent?.trim()
  );

/** A laid child and its box. */
interface Kid {
  box: LayoutBox;
  el: Element;
}

/** Where `box`'s edge on `side` stands, in the drawing's px. */
const edgeOf = (box: LayoutBox, side: BoxSide): number =>
  ({
    top: box.y,
    right: box.x + box.w,
    bottom: box.y + box.h,
    left: box.x,
  })[side];

/** The interaction states a control shows a fill in that it draws none of at rest (a ghost button's hover, a segment's press). */
const FILL_STATES = ["hover", "active", "focus-visible"] as const;

/** Whether `el` or one of its generated boxes draws a surface in `style`'s state. */
const drawsIn = (el: Element, style: CSSStyleDeclaration): boolean =>
  isSurface(style) || pseudosOf(el).some((one) => isSurface(one));

/**
 * Whether `el` stands in a state that paints a surface, though its own
 * resting style paints none: forced into each of {@link FILL_STATES} by
 * the class the stage's rewrite of the page's sheets answers to
 * (pseudo.ts `stateClass`), with its transitions held still so the state's
 * own value is read, never a transition's first frame, and put back as it
 * stood.
 */
function fillsInState(el: Element): boolean {
  if (!isA(el, "HTMLElement")) {
    return false;
  }
  const held = el.style.getPropertyValue("transition");
  const heldWeight = el.style.getPropertyPriority("transition");
  forceable(el.ownerDocument);
  el.style.setProperty("transition", "none", "important");
  try {
    return FILL_STATES.some((state) => {
      const named = stateClass(state);
      if (el.classList.contains(named)) {
        return false;
      }
      el.classList.add(named);
      const fills = drawsIn(el, styleIn(el));
      el.classList.remove(named);
      return fills;
    });
  } finally {
    // Its resting style read with its transitions still held, so putting
    // them back starts none from the forced state.
    styleIn(el).getPropertyValue("background-color");
    if (held) {
      el.style.setProperty("transition", held, heldWeight);
    } else {
      el.style.removeProperty("transition");
    }
  }
}

/**
 * Whether a layer of its parent's (out of flow) paints a surface over
 * `kid`'s own box: a segmented control's lens on its picked segment.
 */
function coveredBy(kid: Kid, parent: Element, reader: LayoutReader): boolean {
  const own = rectOf(kid.el);
  return [...childElements(parent)].some((other) => {
    if (other === kid.el) {
      return false;
    }
    const style = reader.styleOf(other);
    if (style.position !== "absolute" && style.position !== "fixed") {
      return false;
    }
    const box = rectOf(other);
    return (
      Math.abs(box.left - own.left) < SAME_EDGE &&
      Math.abs(box.top - own.top) < SAME_EDGE &&
      Math.abs(box.right - own.right) < SAME_EDGE &&
      Math.abs(box.bottom - own.bottom) < SAME_EDGE &&
      drawsIn(other, style)
    );
  });
}

/**
 * Whether `kid` paints a surface its padding stands inside: in its own
 * styles, on a generated box (a glass's fill on its `::before`), in an
 * interaction state (a ghost button's hover fill), or by a layer of
 * `parent`'s standing on its box.
 */
const paintsSurface = (
  kid: Kid,
  parent: Element,
  reader: LayoutReader
): boolean =>
  drawsIn(kid.el, reader.styleOf(kid.el)) ||
  coveredBy(kid, parent, reader) ||
  fillsInState(kid.el);

/**
 * The children standing on `side` of `parent`, whose content's edge there
 * is `content`, when each paints no surface of its own ({@link
 * paintsSurface}) and is padded on that side by the same px: that px, the
 * first of them and how many; null otherwise.
 */
function stackOn(
  parent: Element,
  kids: readonly Kid[],
  side: BoxSide,
  content: number,
  reader: LayoutReader
): { first: Element; inner: number; on: number } | null {
  const on = kids.filter(
    (kid) => Math.abs(edgeOf(kid.box, side) - content) < SAME_EDGE
  );
  const [first] = on;
  if (!first || on.some((kid) => paintsSurface(kid, parent, reader))) {
    return null;
  }
  const index = SIDES.indexOf(side);
  const inners = on.map((kid) => reader.roomOf(kid.el)[index] ?? 0);
  const [inner = 0] = inners;
  const even = inners.every((one) => Math.abs(one - inner) < SAME_EDGE);
  return inner >= OPTICAL_MOST && even
    ? { first: first.el, inner, on: on.length }
    : null;
}

/**
 * Paddings stacked into one edge: each padded box whose children standing
 * on a padded side of it (their edge on its content's, within core
 * `SAME_EDGE`) draw no edge of their own and are each padded on that side
 * by the same px ({@link stackOn}); the sides with one outer and inner
 * padding said together. Padding that gives back a text trim
 * ({@link TrimRooms}) is none. A child that draws an edge pads inside that edge,
 * which is no stack; children padded apart are read by their starts. A box
 * with words of its own beside its children is left out.
 */
function stackedOf(
  elements: readonly Element[],
  reader: LayoutReader
): StackedPadding[] {
  const said: StackedPadding[] = [];
  for (const el of elements) {
    const seen = reader.boxes.get(el);
    const style = reader.styleOf(el);
    const [top, right, bottom, left] = reader.roomOf(el);
    const outer: Record<BoxSide, number> = { top, right, bottom, left };
    if (
      !seen ||
      ownWords(el) ||
      !SIDES.some((side) => outer[side] >= SAME_EDGE)
    ) {
      continue;
    }
    const inner = paddingBox(style, edgesOf(seen.whole));
    const content: Record<BoxSide, number> = {
      top: inner.top + top,
      right: inner.right - right,
      bottom: inner.bottom - bottom,
      left: inner.left + left,
    };
    const kids = laidChildren(el, reader.styleOf).flatMap((child) => {
      const one = reader.boxes.get(child);
      return one ? [{ el: child, box: one.whole }] : [];
    });
    const bySides = new Map<string, StackedPadding>();
    for (const side of SIDES) {
      const stack =
        outer[side] >= SAME_EDGE
          ? stackOn(el, kids, side, content[side], reader)
          : null;
      const strip = stripOf(
        seen.whole,
        side,
        outer[side] + (stack?.inner ?? 0)
      );
      if (!(
        stack && spanIn(strip, side, reader.inView(el, strip, seen.clip))
      )) {
        continue;
      }
      const key = `${px(outer[side])}|${px(stack.inner)}`;
      const known = bySides.get(key);
      if (known) {
        known.sides.push(side);
        continue;
      }
      const stacked: StackedPadding = {
        ...reader.placeOf(el),
        box: seen.box,
        child: reader.placeOf(stack.first),
        children: stack.on,
        edge: px(outer[side] + stack.inner),
        inner: px(stack.inner),
        outer: px(outer[side]),
        sides: [side],
      };
      bySides.set(key, stacked);
      reader.owners.set(stacked, [el]);
    }
    said.push(...bySides.values());
  }
  return said;
}

/** What may take focus, whose focus ring follows its radius. */
const FOCUSABLE =
  "a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex='-1']), [contenteditable='true']";
/** What draws its own content, a radius rounding it. */
const REPLACED = "img, video, canvas, svg, iframe, picture, object, embed";
/** The corners a radius is computed on. */
const CORNERS = [
  "borderTopLeftRadius",
  "borderTopRightRadius",
  "borderBottomRightRadius",
  "borderBottomLeftRadius",
] as const;

/** The pseudo-elements a box may paint through (a glass's `::before`, a tab's `::after`). */
const PSEUDOS = ["::before", "::after"] as const;

/** `el`'s generated boxes that stand: each with content. */
const pseudosOf = (el: Element): CSSStyleDeclaration[] =>
  PSEUDOS.map((pseudo) => styleIn(el, pseudo)).filter(
    (style) => style.content !== "none" && style.content !== "normal"
  );

/** Whether `el` draws an outline. */
const outlined = (style: CSSStyleDeclaration): boolean =>
  style.outlineStyle !== "none" && lengthOf(style.outlineWidth) > 0;

/** The radius each corner of a box is drawn at, px. */
const radiiOf = (style: CSSStyleDeclaration): number[] =>
  CORNERS.map((corner) => lengthOf(style[corner]));

/**
 * Whether a radius on `el` shows on anything: it clips, takes focus, draws
 * its own content, blurs a backdrop, paints through a pseudo-element (its
 * `rounded-inherit` drawing it there), or hands it to a child at the same
 * radius (a child's `rounded-inherit`, judged as it draws).
 */
function radiusShows(
  el: Element,
  style: CSSStyleDeclaration,
  styleOf: (el: Element) => CSSStyleDeclaration
): boolean {
  const clips = clipsOf(style);
  const radii = radiiOf(style).join(" ");
  return (
    clips.x ||
    clips.y ||
    style.clipPath !== "none" ||
    style.backdropFilter !== "none" ||
    el.matches(FOCUSABLE) ||
    el.matches(REPLACED) ||
    pseudosOf(el).some((one) => isSurface(one)) ||
    [...childElements(el)].some(
      (child) => radiiOf(styleOf(child)).join(" ") === radii
    )
  );
}

/** Whether an isolation on `el` holds anything: a blend or a stacked layer inside it, a pseudo-element of its own or any box under it. */
function isolationHolds(
  el: Element,
  styleOf: (el: Element) => CSSStyleDeclaration
): boolean {
  const layered = (style: CSSStyleDeclaration) =>
    style.mixBlendMode !== "normal" ||
    style.backdropFilter !== "none" ||
    (style.position !== "static" && style.zIndex !== "auto");
  if (pseudosOf(el).some(layered)) {
    return true;
  }
  for (const inner of el.querySelectorAll("*")) {
    const style = styleOf(inner);
    if (pseudosOf(inner).some(layered)) {
      return true;
    }
    if (
      style.mixBlendMode !== "normal" ||
      style.backdropFilter !== "none" ||
      (style.position !== "static" && style.zIndex !== "auto")
    ) {
      return true;
    }
  }
  return false;
}

/**
 * The boxes that carry a radius or an isolation they never show: each that
 * draws nothing (no background, border, shadow or outline) and holds
 * nothing that needs it ({@link radiusShows}, {@link isolationHolds}). Its
 * padding is said with it where it has some; padding alone lays its
 * children out and is no finding.
 */
function inertOf(
  elements: readonly Element[],
  reader: LayoutReader
): InertBox[] {
  const said: InertBox[] = [];
  for (const el of elements) {
    const box = reader.boxes.get(el)?.box;
    const style = reader.styleOf(el);
    if (!box || isSurface(style) || outlined(style)) {
      continue;
    }
    const carries: InertPart[] = [];
    if (
      radiiOf(style).some((one) => one > 0) &&
      !radiusShows(el, style, reader.styleOf)
    ) {
      carries.push("radius");
    }
    if (style.isolation === "isolate" && !isolationHolds(el, reader.styleOf)) {
      carries.push("isolation");
    }
    if (carries.length === 0) {
      continue;
    }
    if (reader.roomOf(el).some((one) => one >= SAME_EDGE)) {
      carries.push("padding");
    }
    const inert: InertBox = { ...reader.placeOf(el), box, carries };
    said.push(inert);
    reader.owners.set(inert, [el]);
  }
  return said;
}

/* --- The drawing of it ---------------------------------------------------- */

const svgLine = (
  kind: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): SVGLineElement => {
  const one = document.createElementNS(SVG, "line");
  one.setAttribute("x1", String(x1));
  one.setAttribute("y1", String(y1));
  one.setAttribute("x2", String(x2));
  one.setAttribute("y2", String(y2));
  one.dataset.kind = kind;
  return one;
};

const svgRect = (kind: string, box: LayoutBox): SVGRectElement => {
  const one = document.createElementNS(SVG, "rect");
  one.setAttribute("x", String(box.x));
  one.setAttribute("y", String(box.y));
  one.setAttribute("width", String(Math.max(0, box.w)));
  one.setAttribute("height", String(Math.max(0, box.h)));
  one.dataset.kind = kind;
  return one;
};

const svgLabel = (words: string, x: number, y: number): SVGTextElement => {
  const one = document.createElementNS(SVG, "text");
  one.setAttribute("x", String(x));
  one.setAttribute("y", String(y));
  one.textContent = words;
  return one;
};

/** A group's guides: its surface's edge, and each text edge over the lines that stand on it (a baseline across its line). */
function groupGuides(group: LayoutGroup): SVGElement[] {
  return [
    ...(group.parent === null ? [] : [svgRect("surface", group.box)]),
    ...group.lines.map((one) =>
      one.kind === "baseline"
        ? svgLine(one.kind, one.from, one.at, one.to, one.at)
        : svgLine(one.kind, one.at, one.from, one.at, one.to)
    ),
  ];
}

/** A near-miss's two edges in red over both boxes they bound. */
function missLines(miss: NearMiss): SVGLineElement[] {
  const { a, b } = miss;
  // A baseline's and a row's are y; every other kind's is x.
  const across = miss.kind === "baseline" || miss.kind === "surface";
  const from = across ? Math.min(a.box.x, b.box.x) : Math.min(a.box.y, b.box.y);
  const to = across
    ? Math.max(a.box.x + a.box.w, b.box.x + b.box.w)
    : Math.max(a.box.y + a.box.h, b.box.y + b.box.h);
  return [a.at, b.at].map((at) =>
    across
      ? svgLine("miss", from, at, to, at)
      : svgLine("miss", at, from, at, to)
  );
}

/** A stack's edge on each of its sides: a strip from the box's edge in by the edge the two paddings make. */
function stackStrips(stack: StackedPadding): SVGRectElement[] {
  const { box, edge } = stack;
  return stack.sides.map((side) =>
    svgRect("stacked", stripOf(box, side, edge))
  );
}

/** What a finding marks on the drawing: the box, edge or strip its numbers measure. */
function findingMarks(one: NumberedFinding): SVGElement[] {
  switch (one.kind) {
    case "clipped":
      return [svgRect("clipped", one.of.box)];
    case "stacked":
      return stackStrips(one.of);
    case "inert":
      return [svgRect("inert", one.of.box)];
    case "chain":
      return [svgRect("chain", one.of.box)];
    case "starts":
      return one.of.lines
        .filter(
          (line) =>
            line.kind === "start" &&
            one.of.text.stacked.some((at) => Math.abs(at - line.at) < SAME_EDGE)
        )
        .map((line) => svgLine("starts", line.at, line.from, line.at, line.to));
    case "miss":
      return missLines(one.of);
    case "spacing":
      return [svgRect("off-token", one.of.box)];
    default: {
      const never: never = one;
      return never;
    }
  }
}

/* --- Labels: each finding's number and numbers, and each value's token, beside what they measure --- */

/** A label's mono face, the share of its size one character takes across. Ours: the mono faces the kit sets (Geist Mono, JetBrains Mono) are 0.6em, a little over. */
const MONO_ADVANCE = 0.62;
/** A label's height, in its size: one line and its pad. */
const LABEL_LEADING = 1.5;
/** A label's inline pad, in its size. */
const LABEL_PAD = 0.4;
/** How many steps along each side a label is tried at before it settles where it overlaps least. Ours: a screenful of a dense form. */
const LABEL_TRIES = 12;

/** How much two boxes overlap, as an area; 0 where they don't. */
function overlap(a: LayoutBox, b: LayoutBox): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** The point of `box` nearest `to`. */
const nearestIn = (box: LayoutBox, to: { x: number; y: number }) => ({
  x: Math.min(Math.max(to.x, box.x), box.x + box.w),
  y: Math.min(Math.max(to.y, box.y), box.y + box.h),
});

/** A label placed: its box, and the leader from it to what it measures where it stands apart from it. */
interface Placed {
  box: LayoutBox;
  leader: { x1: number; y1: number; x2: number; y2: number } | null;
}

/**
 * Each finding's label placed beside the box it measures: tried on the
 * box's end, start, top and foot, then a step further along each, the
 * first that overlaps no label placed before it, no text line and stands
 * inside the drawing taken; where none does, the try that overlaps least.
 * One that stands apart from its box gets a leader to the box's nearest
 * point. `size` is the labels' type size in the drawing's px.
 */
function placeLabels(
  labels: readonly Pick<Label, "anchor" | "words">[],
  texts: readonly LayoutBox[],
  bounds: LayoutBox,
  size: number
): Placed[] {
  const gap = size * LABEL_PAD;
  const h = size * LABEL_LEADING;
  const taken: LayoutBox[] = [];
  return labels.map(({ anchor: a, words }) => {
    const w = (words.length * MONO_ADVANCE + 2 * LABEL_PAD) * size;
    const tries: LayoutBox[] = [];
    for (let step = 0; step < LABEL_TRIES; step += 1) {
      const along = step * (h + gap);
      const out = Math.floor(step / 4) * gap;
      tries.push(
        { x: a.x + a.w + gap + out, y: a.y + along, w, h },
        { x: a.x - gap - w - out, y: a.y + along, w, h },
        { x: a.x + along * 2, y: a.y - gap - h - out, w, h },
        { x: a.x + along * 2, y: a.y + a.h + gap + out, w, h }
      );
    }
    const cost = (box: LayoutBox) => {
      const outside =
        box.x < bounds.x ||
        box.y < bounds.y ||
        box.x + box.w > bounds.x + bounds.w ||
        box.y + box.h > bounds.y + bounds.h;
      return (
        (outside ? w * h : 0) +
        taken.reduce((sum, one) => sum + overlap(one, box) * 4, 0) +
        texts.reduce((sum, one) => sum + overlap(one, box), 0)
      );
    };
    let best = tries[0] ?? { x: a.x, y: a.y, w, h };
    let least = Number.POSITIVE_INFINITY;
    for (const box of tries) {
      const one = cost(box);
      if (one < least) {
        least = one;
        best = box;
      }
      if (one === 0) {
        break;
      }
    }
    taken.push(best);
    const centre = { x: best.x + best.w / 2, y: best.y + best.h / 2 };
    const at = nearestIn(a, centre);
    const from = nearestIn(best, at);
    const apart = Math.hypot(at.x - from.x, at.y - from.y);
    return {
      box: best,
      leader:
        apart > gap * 1.5
          ? { x1: from.x, y1: from.y, x2: at.x, y2: at.y }
          : null,
    };
  });
}

/** A label: what it says, the box it stands beside, the piece of the read it is of, and whether it says a finding or the token a value has. */
interface Label {
  anchor: LayoutBox;
  kind: "finding" | "token";
  of: object;
  words: string;
}

/** A label drawn: its pill and its words, and its leader where it has one. */
function labelGuides(
  placed: Placed,
  { kind, words }: Label,
  size: number
): SVGElement[] {
  const pill = document.createElementNS(SVG, "g");
  pill.dataset.kind = kind;
  pill.setAttribute("font-size", String(size));
  const back = svgRect(`${kind}-back`, placed.box);
  back.setAttribute("rx", String(size * 0.3));
  const text = svgLabel(
    words,
    placed.box.x + size * LABEL_PAD,
    placed.box.y + placed.box.h / 2
  );
  pill.append(back, text);
  const { leader } = placed;
  return leader
    ? [
        svgLine(`${kind}-leader`, leader.x1, leader.y1, leader.x2, leader.y2),
        pill,
      ]
    : [pill];
}

/** The token of one value, labelled beside its box; a spacing off the grid or one a recipe works out has none to say. */
const tokenLabel = ({ box, of }: ValueStood): Label[] =>
  "px" in of && !of.token?.startsWith("--")
    ? []
    : [{ anchor: box, kind: "token", of, words: layoutWords.token(of) }];

/** The values an element has, or the nearest round it that has some, up to `drawing`. */
function valuesAt(
  { drawing, values }: Pick<GuidesDrawn, "drawing" | "values">,
  pointed: Element
): readonly ValueStood[] {
  for (
    let at: Element | null = pointed;
    at && at !== drawing;
    at = at.parentElement
  ) {
    const stood = values.get(at);
    if (stood) {
      return stood;
    }
  }
  return [];
}

/**
 * The tokens a read labels: those of the element pointed at; with none
 * pointed at, each token once, where it first stands, so a dense drawing's
 * labels stay fewer than its values.
 */
function tokenLabels(drawn: GuidesDrawn): Label[] {
  const { pointed, read } = drawn;
  if (pointed) {
    return valuesAt(drawn, pointed).flatMap(tokenLabel);
  }
  const said = new Set<string>();
  return [...(read.paints ?? []), ...read.spacing]
    .flatMap((of) => tokenLabel({ box: of.box, of }))
    .filter(({ words }) => !said.has(words) && said.add(words));
}

/** What stands over an element on the page: the box each float over it paints (one the drawing opened, or one opened inside that), in the frame's px; none where nothing floats over it. */
export type Covers = (el: Element) => readonly LayoutBox[];

/** The guides of the pieces the same floats stand over, drawn as far as those floats let them show. */
interface Level {
  covers: readonly LayoutBox[];
  drawn: SVGElement[];
  labels: SVGElement[];
}

/** The masks made so far in this page: each one's id its own. */
let masks = 0;

/** As far as the eye reaches past the frame, in its px: a mask's room. Ours: past any screen a drawing stands on. */
const MASK_REACH = 1e5;

/**
 * A mask that shows everything but `covers`: white over the whole reach,
 * each cover black. A mask, not a clip: a clip holds what its paths join,
 * so it cannot leave out where two covers overlap (a menu over its popover).
 */
function coverMask(covers: readonly LayoutBox[]): SVGMaskElement {
  const mask = document.createElementNS(SVG, "mask");
  masks += 1;
  mask.id = `cawco-guides-cut-${masks}`;
  mask.setAttribute("maskUnits", "userSpaceOnUse");
  const reach: LayoutBox = {
    x: -MASK_REACH,
    y: -MASK_REACH,
    w: 2 * MASK_REACH,
    h: 2 * MASK_REACH,
  };
  mask.setAttribute("x", String(reach.x));
  mask.setAttribute("y", String(reach.y));
  mask.setAttribute("width", String(reach.w));
  mask.setAttribute("height", String(reach.h));
  const painted = (box: LayoutBox, fill: string) => {
    const rect = document.createElementNS(SVG, "rect");
    rect.setAttribute("x", String(box.x));
    rect.setAttribute("y", String(box.y));
    rect.setAttribute("width", String(Math.max(0, box.w)));
    rect.setAttribute("height", String(Math.max(0, box.h)));
    rect.setAttribute("fill", fill);
    return rect;
  };
  mask.append(
    painted(reach, "white"),
    ...covers.map((one) => painted(one, "black"))
  );
  return mask;
}

/** One level's guides: what it draws, then its labels over them; under a float, masked where the floats over it stand. */
function levelGuides(level: Level): SVGElement[] {
  const drawn = [...level.drawn, ...level.labels];
  if (level.covers.length === 0) {
    return drawn;
  }
  const mask = coverMask(level.covers);
  const under = document.createElementNS(SVG, "g");
  under.setAttribute("mask", `url(#${mask.id})`);
  under.append(...drawn);
  return [mask, under];
}

/** What a drawing of the guides is drawn from. */
export interface GuidesDrawn {
  /** Every edge, baseline and spacing besides what is wrong, and the tokens (the head's Every guide). */
  all: boolean;
  /** What stands over each element. */
  covers: Covers;
  drawing: HTMLElement;
  /** The elements each piece of the read was read off. */
  owners: Owners;
  /** The element whose values' tokens are labelled in place of each token once: the one under the pointer; null for none. */
  pointed: Element | null;
  read: LayoutRead;
  /** Every text line's box: what a label keeps off. */
  texts: readonly LayoutBox[];
  /** Each element's values. */
  values: ValuesStood;
  /** The frame's zoom: labels stand at their own size on screen whatever it is. */
  zoom: number;
}

/**
 * The guides drawn for a read in `svg`, sized to the frame. At rest, what
 * the read finds wrong (core `findingsOf`): each finding's mark (a cut
 * edge's box, a stack's strips, an inert box, the line deep in its chain,
 * the starts that differ, a near-miss's two edges, an off-grid spacing's
 * box) and its label, its number and its numbers in the mono face, the
 * number its line in the words carries. With `all`, every spacing washed
 * (on the grid green, off it red), every group's surface edge and text
 * edges and every near-miss besides, and tokens labelled ({@link tokenLabels}). Each piece is drawn as far as what
 * floats over the elements it was read off lets it show (`covers`): what a
 * popover covers draws no guide over it, and the popover's own guides, and
 * those of a menu opened from it, draw over it. The levels are drawn from
 * the page's own up, so a float's guides stand over those under it.
 */
export function drawGuides(svg: SVGSVGElement, drawn: GuidesDrawn): void {
  const { read, owners, covers, texts, all, zoom } = drawn;
  const levels = new Map<string, Level>();
  const levelOf = (piece: object): Level => {
    // Of a piece's elements, the one fewest floats stand over: the topmost.
    let over: readonly LayoutBox[] | null = null;
    for (const el of owners.get(piece) ?? []) {
      const one = covers(el);
      if (over === null || one.length < over.length) {
        over = one;
      }
    }
    const kept = over ?? [];
    const key = kept
      .map((box) => `${box.x},${box.y},${box.w},${box.h}`)
      .join(" ");
    let level = levels.get(key);
    if (!level) {
      level = { covers: kept, drawn: [], labels: [] };
      levels.set(key, level);
    }
    return level;
  };
  if (all) {
    for (const one of read.spacing) {
      levelOf(one).drawn.push(
        svgRect(one.token ? "on-token" : "off-token", one.box)
      );
    }
    for (const one of read.groups) {
      levelOf(one).drawn.push(...groupGuides(one));
    }
    for (const one of read.nearMisses) {
      levelOf(one).drawn.push(...missLines(one));
    }
  }
  const { numbered } = findingsOf(read);
  for (const one of numbered) {
    levelOf(one.of).drawn.push(...findingMarks(one));
  }
  const size =
    (Number.parseFloat(getComputedStyle(svg).fontSize) || 12) / (zoom || 1);
  const labels: Label[] = [
    ...numbered.map((one) => ({
      anchor: findingBox(one),
      kind: "finding" as const,
      of: one.of,
      words: layoutWords.label(one),
    })),
    ...(all ? tokenLabels(drawn) : []),
  ];
  const placed = placeLabels(
    labels,
    texts,
    { x: 0, y: 0, w: read.width, h: read.height },
    size
  );
  for (const [at, one] of labels.entries()) {
    const spot = placed[at];
    if (spot) {
      levelOf(one.of).labels.push(...labelGuides(spot, one, size));
    }
  }
  svg.replaceChildren(
    ...[...levels.values()]
      .sort((a, b) => b.covers.length - a.covers.length)
      .flatMap(levelGuides)
  );
}
