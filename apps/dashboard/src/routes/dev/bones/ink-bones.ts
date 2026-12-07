/**
 * The capture's measure: boneyard's `snapshotBones`, with every run of words
 * boned at its ink instead of at its box, every bone cut to what the piece
 * shows, and nothing boned where the piece shows nothing.
 *
 * boneyard bones each leaf at `getBoundingClientRect()`, its border box. For
 * an element of words that box is its line boxes: the whole line height
 * (the leading above the capitals and below the baseline included) and, for
 * a block, the whole width of its column. Lines set solid, as the type roles
 * set them (`type-label` 14px on a 20px line, `type-meta` 12px on 16px, no
 * gap between), give boxes that touch, so a row's name and its meta were
 * one 36px bar where the words stand 9px apart. Here each run of words
 * (skeleton/bones/ink.ts: the words a box lays out in its own lines) is
 * boned once per line it sets in sight: from its capitals' top down to its
 * baseline, across its words, cut to the boxes that clip it. A run of words
 * alone is left out of boneyard's walk, its surface (a pill of words) boned
 * as a container under it; a run that also holds parts laid out as boxes (a
 * heading's words beside its count, a button's words beside its icon) is a
 * section, its words' inline holders alone left out.
 *
 * boneyard also bones a leaf at its whole box where a box round it clips it
 * (a status glyph's strip of frames, scrolled through its window by an
 * animation; an output cut at 96px with every line under the cut), and a
 * button as one box whatever it holds. So each box that clips what it holds,
 * each button, and each run holding boxes is a section: left out of the walk
 * that holds it and walked on its own, its own surface boned where it has
 * one and what it holds cut to what it shows.
 *
 * What the piece does not show is left out: what is hidden from sight
 * (`sr-only`, clipped to a px), and a leaf that paints nothing (an empty
 * field whose placeholder is generated content, a dot whose colour is
 * unset, a button laid over a row to take its clicks). And what boneyard
 * cannot see is added (`edgeBones`): an edge drawn on fewer than four sides
 * (a hairline divider) as a rule on each side; an outline with square
 * corners or drawn as a ring (a box shadow) as a container; a surface drawn
 * by a `::before` or `::after` laid over its element (a message's well); a
 * list item's marker as a mark.
 *
 * The capture on /dev/bones (capture.ts) reads every piece with it, and
 * learns from it which bones are which run's lines.
 */

import type { Bone, SkeletonResult, SnapshotConfig } from "boneyard-js";
import { normalizeBone, snapshotBones } from "boneyard-js";
import {
  boxed,
  Clips,
  capitalOf,
  clipsAway,
  findRuns,
  holdsBox,
  inkLines,
  isBox,
  meet,
  ownTexts,
  type Rect,
  shown,
  surfaced,
} from "#lib/components/ui/skeleton/bones/ink.js";

/** What marks a run's words while boneyard walks past them. */
const RUN = "data-ink-run";
/** What marks a section while the walk that holds it passes it. */
const SECTION = "data-ink-section";
/** What marks a part hidden from sight while the walk passes it. */
const HIDDEN = "data-ink-hidden";

/** boneyard's leaf tags: one bone while all they hold is inline. */
const LEAF_TAGS: ReadonlySet<string> = new Set([
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "li",
  "td",
  "th",
]);

const MEDIA: ReadonlySet<string> = new Set(["img", "svg", "video", "canvas"]);
const CLEAR = new Set(["rgba(0, 0, 0, 0)", "transparent"]);
const SIDES = ["Top", "Right", "Bottom", "Left"] as const;
type Side = (typeof SIDES)[number];

/** Where one run's line bones stand in the result's bones. */
export interface RunBones {
  /** How many lines it sets. */
  count: number;
  /** Its first line's index in `bones`. */
  first: number;
  /** The run's element. */
  run: Element;
}

/** The snapshot, and where each run's lines stand in it. */
export function snapshotRuns(
  root: Element,
  name = "component",
  config?: SnapshotConfig
): { result: SkeletonResult; runs: RunBones[] } {
  const clips = new Clips(root);
  const runs = findRuns(root, config);
  const isRun = new Set(runs);
  const sections: Element[] = [];
  const hidden: Element[] = [];
  for (const child of root.children) {
    findSections(child, config, isRun, sections, hidden);
  }
  const isSection = new Set(sections);
  // A run of words alone is left out whole; a run that is a section leaves
  // out only the inline parts that hold its words.
  const words = runs.flatMap((run) =>
    isSection.has(run) ? wordHolders(run) : [run]
  );
  for (const part of hidden) {
    part.setAttribute(HIDDEN, "");
  }
  for (const part of words) {
    part.setAttribute(RUN, "");
  }
  for (const section of sections) {
    section.setAttribute(SECTION, "");
  }
  try {
    const walk: SnapshotConfig = {
      ...config,
      excludeSelectors: [
        ...(config?.excludeSelectors ?? []),
        `[${RUN}]`,
        `[${SECTION}]`,
        `[${HIDDEN}]`,
      ],
    };
    const result = snapshotBones(root, name, walk);
    const frame = root.getBoundingClientRect();
    for (const section of sections) {
      result.bones.push(...sectionBones(section, frame, clips, walk, name));
    }
    for (const child of root.children) {
      edgeBones(child, frame, clips, result.bones);
    }
    const placed: RunBones[] = [];
    for (const run of runs) {
      const { surface, lines } = runBones(run, frame, clips);
      if (surface && !isSection.has(run)) {
        result.bones.push(surface);
      }
      placed.push({ run, first: result.bones.length, count: lines.length });
      result.bones.push(...lines);
    }
    return { result, runs: placed };
  } finally {
    for (const part of words) {
      part.removeAttribute(RUN);
    }
    for (const section of sections) {
      section.removeAttribute(SECTION);
    }
    for (const part of hidden) {
      part.removeAttribute(HIDDEN);
    }
  }
}

/** The inline parts of a run that hold its words and no box: what boneyard would bone as leaves. */
function wordHolders(run: Element): Element[] {
  const out: Element[] = [];
  const visit = (node: Element) => {
    for (const child of node.children) {
      if (!shown(child) || boxed(child)) {
        continue;
      }
      if (holdsBox(child)) {
        visit(child);
      } else {
        out.push(child);
      }
    }
  };
  visit(run);
  return out;
}

/** A visible edge on `side`: a width, a style, a colour. */
function edged(style: CSSStyleDeclaration, side: Side): boolean {
  return (
    (Number.parseFloat(style[`border${side}Width`]) || 0) > 0 &&
    style[`border${side}Style`] !== "none" &&
    style[`border${side}Style`] !== "hidden" &&
    !CLEAR.has(style[`border${side}Color`])
  );
}

/** A colour with no alpha left: `rgba(…, 0)`, `oklch(… / 0)`. */
const SEE_THROUGH = /(?:,|\/)\s*0\)$/u;
const SPACES = /\s+/u;
/** One shadow of a `box-shadow` list: its colour, then its lengths. */
const SHADOW =
  /([a-z-]+\([^()]*\)|#[\da-f]+|[a-z]+)\s+((?:-?[\d.]+px\s*){2,4})(inset)?/giu;

/**
 * A box shadow that draws something: a ring or a shadow in a colour that
 * shows, spread or blurred or offset. A shadow list held at nothing (the
 * kit's controls keep one, every colour clear, to ease to on hover) is none.
 */
function ringed(style: CSSStyleDeclaration): boolean {
  if (style.boxShadow === "none") {
    return false;
  }
  for (const [, color = "", lengths = ""] of style.boxShadow.matchAll(SHADOW)) {
    const drawn = lengths
      .trim()
      .split(SPACES)
      .some((n) => Number.parseFloat(n) !== 0);
    if (drawn && !CLEAR.has(color) && !SEE_THROUGH.test(color)) {
      return true;
    }
  }
  return false;
}

/** It paints something of its own: a fill, an image, an edge, a ring. */
function paints(style: CSSStyleDeclaration): boolean {
  return (
    !CLEAR.has(style.backgroundColor) ||
    style.backgroundImage !== "none" ||
    ringed(style) ||
    SIDES.some((side) => edged(style, side))
  );
}

/** What a part is to boneyard's walk. */
type Role =
  /** Left alone: not in sight, or left out by the caller. */
  | "out"
  /** Shows nothing: left out of every walk. */
  | "hidden"
  /** Boned at its whole box, or left out as a run of words alone. */
  | "whole"
  /** Walked on its own (`sectionBones`). */
  | "section"
  /** Walked into. */
  | "through";

const flows = (node: Element): boolean => {
  const { display } = getComputedStyle(node);
  return display === "inline" || display === "contents";
};

const excluded = (node: Element, config: SnapshotConfig | undefined) =>
  config?.excludeTags?.includes(node.tagName.toLowerCase()) ||
  config?.excludeSelectors?.some((selector) => node.matches(selector));

function roleOf(
  node: Element,
  config: SnapshotConfig | undefined,
  isRun: ReadonlySet<Element>
): Role {
  if (!shown(node) || excluded(node, config)) {
    return "out";
  }
  const style = getComputedStyle(node);
  const tag = node.tagName.toLowerCase();
  if (clipsAway(node)) {
    return "hidden";
  }
  if (isBox(node)) {
    // A form control drawn with no surface of its own shows no box.
    return MEDIA.has(tag) || paints(style) ? "whole" : "hidden";
  }
  const mixed = isRun.has(node) && holdsBox(node);
  if (isRun.has(node) && !mixed) {
    return "whole";
  }
  const children = [...node.children].filter(shown);
  if (children.length === 0) {
    // A leaf boneyard would bone at its whole box, holding no words in
    // sight: where it paints nothing, it shows nothing.
    return paints(style) ? "whole" : "hidden";
  }
  const leaf = LEAF_TAGS.has(tag) && children.every(flows);
  if (leaf && !mixed && !holdsBox(node)) {
    return "whole";
  }
  const clips = style.overflowX !== "visible" || style.overflowY !== "visible";
  return clips || tag === "button" || mixed || leaf ? "section" : "through";
}

/**
 * The sections under `node`, in document order, walked as boneyard walks:
 * past what it leaves out and the leaves it bones whole; and the parts
 * hidden from sight on the way, each leaf that paints nothing among them.
 */
function findSections(
  node: Element,
  config: SnapshotConfig | undefined,
  isRun: ReadonlySet<Element>,
  out: Element[],
  hidden: Element[]
): void {
  const role = roleOf(node, config, isRun);
  if (role === "hidden") {
    hidden.push(node);
  } else if (role === "section") {
    out.push(node);
  }
  if (role === "section" || role === "through") {
    for (const child of node.children) {
      findSections(child, config, isRun, out, hidden);
    }
  }
}

/** A section's own surface, where it has one, then what it holds, each cut to what it shows. */
function sectionBones(
  section: Element,
  frame: DOMRect,
  clips: Clips,
  walk: SnapshotConfig,
  name: string
): Bone[] {
  const out: Bone[] = [];
  const box = section.getBoundingClientRect();
  if (surfaced(getComputedStyle(section))) {
    const own = cut(
      {
        left: box.left,
        top: box.top,
        right: box.right,
        bottom: box.bottom,
      },
      clips.of(section)
    );
    if (own) {
      out.push(bone(frame, own, radiusOf(section), true));
    }
  }
  const clip = clips.inside(section);
  for (const any of snapshotBones(section, name, walk).bones) {
    const b = normalizeBone(any);
    const left = box.left + (b.x * box.width) / 100;
    const top = box.top + b.y;
    const seen = cut(
      {
        left,
        top,
        right: left + (b.w * box.width) / 100,
        bottom: top + b.h,
      },
      clip
    );
    if (seen) {
      out.push(bone(frame, seen, b.r, b.c === true));
    }
  }
  return out;
}

/** A box cut to a clip; null where under a px of it shows, as boneyard drops a box under a px. */
function cut(box: Rect, clip: Rect | null): Rect | null {
  const seen = meet(clip, box) ?? box;
  return seen.right - seen.left >= 1 && seen.bottom - seen.top >= 1
    ? seen
    : null;
}

/** A container's corner as boneyard reads it: its top left radius, px. */
function radiusOf(node: Element): number {
  return Number.parseFloat(getComputedStyle(node).borderTopLeftRadius) || 8;
}

/** The run's surface, when it has one, and one bone per line it sets in sight. */
function runBones(
  run: Element,
  frame: DOMRect,
  clips: Clips
): { surface: Bone | null; lines: Bone[] } {
  const box = run.getBoundingClientRect();
  const style = getComputedStyle(run);
  const seen = surfaced(style)
    ? cut(
        { left: box.left, top: box.top, right: box.right, bottom: box.bottom },
        clips.of(run)
      )
    : null;
  const surface = seen ? bone(frame, seen, 8, true) : null;
  const lines = inkLines(run, clips).map((line) =>
    bone(
      frame,
      { left: line.left, top: line.top, right: line.right, bottom: line.base },
      8,
      false
    )
  );
  return { surface, lines };
}

/** A bone in boneyard's units: x and width in % of the frame, y and height in px. */
function bone(
  frame: DOMRect,
  box: Rect,
  r: Bone["r"],
  container: boolean
): Bone {
  const { width } = frame;
  return {
    x: width > 0 ? +(((box.left - frame.left) / width) * 100).toFixed(4) : 0,
    y: Math.round(box.top - frame.top),
    w: width > 0 ? +(((box.right - box.left) / width) * 100).toFixed(4) : 0,
    h: Math.max(1, Math.round(box.bottom - box.top)),
    r,
    ...(container ? { c: true } : {}),
  };
}

/**
 * Whether boneyard bones `node` at its whole box: a leaf of the walk that
 * holds it (no part in sight, media, a form control, a leaf tag holding only
 * inline parts), left out of no walk.
 */
function bonedWhole(node: Element): boolean {
  if (node.closest(`[${RUN}], [${HIDDEN}]`) || node.hasAttribute(SECTION)) {
    return false;
  }
  const children = [...node.children].filter(shown);
  return (
    children.length === 0 ||
    isBox(node) ||
    (LEAF_TAGS.has(node.tagName.toLowerCase()) &&
      children.every((child) => !boxed(child)))
  );
}

/** A box to bone, before it is cut to what clips it. */
interface Laid {
  box: Rect;
  container: boolean;
  r: Bone["r"];
}

/**
 * What boneyard cannot see under `node`, in document order, pushed onto
 * `out`: each box's edge drawn on fewer than four sides as a rule per side;
 * an outline with square corners, or a ring drawn as a box shadow, as a
 * container; a surface a `::before` or `::after` lays over its element as a
 * container; a list item's marker as a mark. Each cut to what clips it.
 */
function edgeBones(
  node: Element,
  frame: DOMRect,
  clips: Clips,
  out: SkeletonResult["bones"]
): void {
  if (!shown(node) || node.hasAttribute(HIDDEN)) {
    return;
  }
  const clip = clips.of(node);
  for (const { box, container, r } of ownEdges(node)) {
    const seen = cut(box, clip);
    if (seen) {
      out.push(bone(frame, seen, r, container));
    }
  }
  if (!isBox(node)) {
    for (const child of node.children) {
      edgeBones(child, frame, clips, out);
    }
  }
}

/** What `node` itself draws that boneyard cannot see (`edgeBones`). */
function ownEdges(node: Element): Laid[] {
  const style = getComputedStyle(node);
  // A leaf boneyard bones whole stands for what is laid over it and its
  // edges alike.
  const whole = bonedWhole(node);
  const out: Laid[] = [];
  if (!whole) {
    for (const which of ["::before", "::after"] as const) {
      const laid = pseudoBox(node, which);
      if (laid) {
        out.push({ ...laid, container: true });
      }
    }
  }
  if (!(whole || surfaced(style) || flows(node))) {
    out.push(...edgesOf(node, style));
  }
  const marker = markerBox(node, style);
  if (marker) {
    out.push({ box: marker, container: false, r: "50%" });
  }
  return out;
}

/** A box's own edges: an outline where all four sides or a ring show, else a rule per side that shows. */
function edgesOf(node: Element, style: CSSStyleDeclaration): Laid[] {
  const r = node.getBoundingClientRect();
  const sides = SIDES.filter((side) => edged(style, side));
  if (sides.length === 4 || ringed(style)) {
    return [
      {
        box: { left: r.left, top: r.top, right: r.right, bottom: r.bottom },
        container: true,
        r: radiusOf(node),
      },
    ];
  }
  return sides.map((side) => ({
    box: rule(r, side, style),
    container: false,
    r: 0,
  }));
}

/** The edge on `side` of the box `r`, as thick as its border there. */
function rule(r: DOMRect, side: Side, style: CSSStyleDeclaration): Rect {
  const w = Number.parseFloat(style[`border${side}Width`]) || 0;
  switch (side) {
    case "Top":
      return { left: r.left, right: r.right, top: r.top, bottom: r.top + w };
    case "Bottom":
      return {
        left: r.left,
        right: r.right,
        top: r.bottom - w,
        bottom: r.bottom,
      };
    case "Left":
      return { left: r.left, right: r.left + w, top: r.top, bottom: r.bottom };
    case "Right":
      return {
        left: r.right - w,
        right: r.right,
        top: r.top,
        bottom: r.bottom,
      };
  }
}

/** A length a computed style gives, px; null where it is `auto`. */
const length = (value: string): number | null =>
  value === "auto" ? null : Number.parseFloat(value);

/**
 * The box a `::before` or `::after` paints a surface in (a fill, an edge, a
 * ring), where it is laid over its positioned element: placed in that
 * element's padding box by its insets and its used size. An image (a fade
 * laid over a clipped end) is no surface, nor a fill cut to a mask's shape
 * (a glyph's frames).
 */
function pseudoBox(
  node: Element,
  which: "::before" | "::after"
): { box: Rect; r: number } | null {
  const style = getComputedStyle(node, which);
  if (
    style.content === "none" ||
    style.content === "normal" ||
    style.display === "none" ||
    style.visibility === "hidden" ||
    style.opacity === "0" ||
    style.position !== "absolute" ||
    style.maskImage !== "none" ||
    getComputedStyle(node).position === "static"
  ) {
    return null;
  }
  const painted =
    !CLEAR.has(style.backgroundColor) ||
    ringed(style) ||
    SIDES.some((side) => edged(style, side));
  const width = length(style.width);
  const height = length(style.height);
  if (!(painted && width !== null && height !== null)) {
    return null;
  }
  const r = node.getBoundingClientRect();
  const left = r.left + node.clientLeft;
  const top = r.top + node.clientTop;
  const x =
    length(style.left) ??
    node.clientWidth - (length(style.right) ?? Number.NaN) - width;
  const y =
    length(style.top) ??
    node.clientHeight - (length(style.bottom) ?? Number.NaN) - height;
  if (!(Number.isFinite(x) && Number.isFinite(y)) || width < 1 || height < 1) {
    return null;
  }
  return {
    box: {
      left: left + x,
      top: top + y,
      right: left + x + width,
      bottom: top + y + height,
    },
    r: Number.parseFloat(style.borderTopLeftRadius) || 0,
  };
}

/** Each marker glyph a list draws for its type; a counted list's is its numeral. */
const MARKERS: Record<string, string> = {
  // golar-ignore-next-line house/no-separator-glyph -- the glyph a disc list draws, measured as Chrome draws it
  disc: "\u2022",
  circle: "\u25E6",
  square: "\u25AA",
};

/** Chrome's padding beside an outside bullet, px (list_marker.cc `kCMarkerPaddingPx`). */
const MARKER_PADDING = 7;

/** One canvas measures every marker. */
let measure: CanvasRenderingContext2D | null = null;

/**
 * Where a list item's marker inks: its glyph set on the item's first line.
 * Inside, it starts where the item's content starts. Outside, it stands
 * before the item's box as Chrome places it (list_marker.cc
 * `InlineMarginsForOutside`): a bullet two thirds of its face's ascent and
 * 8px before it, a numeral its own width before it.
 */
function markerBox(node: Element, style: CSSStyleDeclaration): Rect | null {
  if (
    style.display !== "list-item" ||
    style.listStyleType === "none" ||
    style.listStyleImage !== "none"
  ) {
    return null;
  }
  const [first] = ownTexts(node);
  const holder = first?.parentElement;
  const capital = holder ? capitalOf(holder) : null;
  if (!(first && capital)) {
    return null;
  }
  const range = document.createRange();
  range.selectNodeContents(first);
  const [line] = range.getClientRects();
  measure ??= document.createElement("canvas").getContext("2d");
  if (!(line && measure)) {
    return null;
  }
  const marker = getComputedStyle(node, "::marker");
  measure.font = `${marker.fontStyle} ${marker.fontWeight} ${marker.fontSize} ${marker.fontFamily}`;
  const items = [...(node.parentElement?.children ?? [])].filter(
    (item) => getComputedStyle(item).display === "list-item"
  );
  const glyph = MARKERS[style.listStyleType] ?? `${items.indexOf(node) + 1}.`;
  const ink = measure.measureText(glyph);
  const r = node.getBoundingClientRect();
  const bullet = MARKERS[style.listStyleType] !== undefined;
  const ascent = Math.round(ink.fontBoundingBoxAscent);
  const start =
    style.listStylePosition === "inside"
      ? r.left + node.clientLeft + (Number.parseFloat(style.paddingLeft) || 0)
      : r.left -
        (bullet
          ? Math.floor((ascent * 2) / 3) + MARKER_PADDING + 1
          : measure.measureText(`${glyph} `).width);
  const base = line.top + capital.ascent;
  return {
    left: start - ink.actualBoundingBoxLeft,
    right: start + ink.actualBoundingBoxRight,
    top: base - ink.actualBoundingBoxAscent,
    bottom: base + ink.actualBoundingBoxDescent,
  };
}
