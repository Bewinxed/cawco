/**
 * One hover ghost and one selection pill for a list, the finish the
 * new-session dialog set (its follow-hover ghost, PORT-SPEC §2.4), as an
 * attachment on the list's container:
 *
 *   <nav {@attach highlight({ rows: "a", selected: '[aria-current="page"]' })}>
 *
 * - The ghost slides to the row the pointer is on, or between rows the
 *   nearest one (--duration-fast, --ease-out), and fades in place when the pointer
 *   leaves, or, with
 *   `hovered`, follows the row carrying that attribute (a menu's
 *   `data-highlighted`, set by pointer and arrow keys alike). Keyboard focus
 *   on a row is the focus ring's (app.css), never the ghost's. Where
 *   nothing hovers (touch), it never shows (app.css) and a touch never
 *   aims it.
 * - The pill sits under the selected row and glides to the next one
 *   (120ms, --ease-drawer). A row picked with the pointer is already under
 *   the ghost: there the pill takes the ghost's place at once and the old
 *   selection fades where it was, so hover becomes selection with no frame
 *   of both and none of neither.
 *
 * All three layers are drawn under the rows (the container isolates in its
 * own markup, they sit at z-index -1), measured from the rows' own rects and radii, and each
 * is one rounded box with its row's own corners, so a fill never has a seam
 * to show. It moves by `translate` and shows by its `opacity`: a glide
 * between rows of one size and a fade run on the compositor, however busy
 * the page's main thread is (`draw`). They stand in a shadow root of their
 * own, on the container's last child (`layersOf`): a `highlight-layers`
 * element that draws no box (`contents`), so the layers are placed in the
 * container's own frame and take no part in its layout, and a rule or walk
 * that names a tag (`> div`, `> li`) never meets it. The container is no
 * shadow host: drawn through a `<slot>` there, every child the list put in
 * or took out had WebKit before 326507@main (Safari 27.0.1, iOS 27.2;
 * bugs.webkit.org 328882) throw away and rebuild the renderers and the
 * style of the whole list, 60-110 ms for the rail's lists at their fixture
 * size, a second at 400 extra rows. Nothing observes the list's own box
 * for size (its frame line), so a list whose height is written from inside
 * a ResizeObserver loops none.
 *
 * Rows can move under a pointer that stays still — one closes and the rest
 * slide over. The browser says so with a `pointerover` on whatever is under
 * the pointer now, a scroll the reader did not make (a list that got shorter
 * at its scroll end) says so too, and a list that measures its own rows
 * (`laidOut`) says so every time it re-measures. The ghost never travels to
 * a row that is still on its way: it steps aside while the rows move, and
 * once they stand still it shows, in place, on the row the pointer is on
 * (`settle`).
 */

import { untrack } from "svelte";
import { frameObserver } from "#lib/platform/frame-observer.js";
import { animate } from "#lib/platform/motion/animate.js";
import { dur, ease } from "#lib/platform/motion/curves.svelte.js";
import { watchRendered } from "#lib/platform/rendered.js";

/**
 * The layers' recipe, the sheet every container's shadow root adopts (one
 * sheet, shared). Every layer is drawn under the rows (the list isolates, the
 * layers sit at -1, so a row's text and icons are always above them) and
 * placed from measured client rects, which are physical: each anchors to the
 * physical top-left corner the measurements are taken from. A layer is one
 * box, placed by its `translate`, sized by its `width` and `height`, rounded
 * by its `border-radius` (`draw`), and shown by its `opacity`. Its fill is
 * the layer's own colour, translucent as the tokens are, with nothing under
 * it but what is under the list. Written as CSS over the tokens: the page's
 * utilities do not reach into a shadow root, and the tokens' custom
 * properties do.
 *
 * The ghost and the pill are on the compositor from the moment they mount
 * (`will-change`): an element lifted onto a layer of its own as its
 * transition or animation starts is drawn once before that layer is painted,
 * and the rows over it went missing for that frame (6ecede8b5). Held there,
 * the page's layers are the same at rest, mid-glide and after. What holding
 * them costs, and is kept for: in WebKit a hover that restyles a row (a row's
 * own hover reveal) makes every row of the list its pill stands in pay for
 * the promoted layers under them, 8.8 to 10 ms of style a hover with 400
 * extra rows in the list against 2.9 with the pill and trail unpromoted, and
 * 1.7 at the fixture's size (Linux WebKit, 2026-12-17); a frame's budget,
 * and 400 rows are only mounted after a long scroll, where a missing row is
 * a fault anyone sees. A surface
 * that does not yet stand in view (a sheet resting or on its way in, ui/sheet
 * SheetFrame `data-layers-held`) says `--layers-held` on each host, which
 * the layers read by a style query on the host: lifted while the sheet slid in from off
 * screen, the layers, and the rows above them that WebKit lifts with them,
 * were painted only at a later commit, and the phone's sidebar slid in
 * with its Recent rows missing for 6 to 8 frames (iOS 27.2 Simulator,
 * 2026-12-05). The sheet stands still before they are lifted.
 *
 * - The ghost is the one hover fill: `surface-hover`, or the container's
 *   `--ghost` where its ground is that colour (a segmented groove). Where nothing hovers (a touch screen:
 *   a tap fires a synthetic mousemove and no mouseleave, so a ghost would
 *   park on the last tap as a second selection) there is none, unless the
 *   rows' own highlight drives it (`data-follow`). It fades in place over
 *   --duration-fast; gliding (`GLIDES.ghost`), it moves --duration-fast on
 *   --ease-out, fastest as it sets off: the pointer drives it, and each row
 *   the pointer enters retargets it from where it stands. On --ease-in-out
 *   every retarget set off from standing, so a sweep down the sidebar kept
 *   the ghost speeding up from nothing, a row behind the pointer (the
 *   owner's trace, 2026-12-12: "the hovering highlight on the sidebar is
 *   very slow").
 *   Unseen (`data-unseen`), it still marks the row it is on (`data-ghosted`)
 *   and is not drawn: flat tabs draw their own hover.
 * - The pill is the selection, the wash its row's selected ink stands on;
 *   gliding, it moves 320ms on the house's spring (--ease-spring), as
 *   Apple's selection indicators settle: at 120ms on --ease-drawer it had
 *   covered three quarters of a row's hop in 40ms and read as a jump (the
 *   owner's pin on the option group, "the morph here is too fast"). The trail is the old selection
 *   fading where it was (`data-fade`), and never glides. With less motion a
 *   selection that moves cross-fades (`data-swap`) over --duration-base.
 * - The bases (`bases`) are each row's own ground (its `--control-ground`,
 *   theme.css `control`), drawn under every other layer, for rows that
 *   stand clear so the pill shows through them (a gliding option group's
 *   options, `control-glide`): each row reads its step up, and the pill
 *   glides over their grounds under their content. They never move on
 *   their own; each stands on its row's box, at the row's opacity.
 * - `card` (the host's `data-highlight`, its pill and trail's `data-card`):
 *   a set of cards or options (an option group, the icon cards), whose pill
 *   is the picked one's frame: the ground one level above the surface the
 *   set stands in (`--ground-up`, the ground an option stands on), and the
 *   coral ring where the card's own ring stands (the edge rule's, outside
 *   its box), at the card's own radius, drawn over the card's ring and fill
 *   and under its face. A gliding option keeps its own lift over it
 *   (theme.css `control-glide`). Never a recess: picked is marked by the
 *   ring, not by sinking (the owner, 2026-12-09: "the frame around it
 *   supposed to be level up but it's level down").
 *
 * A host that steps (a menu, a select's list) holds its own rung, so the
 * layers, which inherit from it as the rows do, stand on the float's
 * rung, as what stands in a float does (theme.css `surface`).
 */
const LAYERS = `
[data-slot^="highlight-"] {
  pointer-events: none;
  position: absolute;
  top: 0;
  left: 0;
  z-index: -1;
  box-sizing: border-box;
  opacity: 0;
  will-change: opacity;
  background-color: var(--color-ui);
}
:is([data-slot="highlight-ghost"], [data-slot="highlight-pill"]) {
  will-change: opacity, translate;
}
@container style(--layers-held: held) {
  [data-slot^="highlight-"],
  :is([data-slot="highlight-ghost"], [data-slot="highlight-pill"]) {
    will-change: auto;
  }
}
[data-slot="highlight-ghost"] {
  display: none;
  background-color: var(--ghost, var(--color-ui));
  transition: opacity var(--duration-fast) var(--ease-out);
}
@media (hover: hover) {
  [data-slot="highlight-ghost"] {
    display: block;
  }
}
[data-slot="highlight-ghost"][data-follow] {
  display: block;
}
[data-slot="highlight-ghost"][data-unseen] {
  display: none;
}
[data-slot="highlight-pill"][data-swap] {
  transition: opacity var(--duration-base) var(--ease-out);
}
[data-slot="highlight-trail"][data-fade] {
  transition: opacity var(--duration-fast) var(--ease-out);
}
[data-slot="highlight-trail"][data-fade][data-swap] {
  transition: opacity var(--duration-base) var(--ease-out);
}
[data-highlight-bases] {
  display: contents;
}
[data-slot="highlight-base"] {
  will-change: auto;
}
[data-highlight-frame] {
  pointer-events: none;
  position: absolute;
  top: 0;
  inset-inline: 0;
  height: 1px;
}
/* A card's layers are marked on themselves (\`data-card\`), never by the
   host's \`data-highlight\`: a rule keyed on the host's attribute made its
   write, as the list's highlight attached, restyle every row under it
   (Blink invalidates across the shadow boundary for it), the rail's 579
   elements in the task that hydrates it. */
:is([data-slot="highlight-pill"], [data-slot="highlight-trail"])[data-card] {
  z-index: 1;
  /* The picked card's frame: the ground a step up off the set's surface,
     its ring in coral where the card's own (the edge rule's, outside its
     box) stands. */
  box-shadow: 0 0 0 var(--ring-w) var(--color-accent);
  background-color: var(--ground-up);
}
`;

/** The layers' one sheet, made the first time a list asks for it. */
let layersSheet: CSSStyleSheet | null = null;
const sheetOfLayers = (): CSSStyleSheet => {
  if (!layersSheet) {
    layersSheet = new CSSStyleSheet();
    layersSheet.replaceSync(LAYERS);
  }
  return layersSheet;
};

/** The element a list's layers stand in. */
const LAYERS_HOST = "highlight-layers";

/**
 * The shadow root a list's layers stand in, on its own element at the end
 * of the container: no box of its own (`contents`, important, over any
 * `> *` rule of the list's), nothing a reflow or morph round the list
 * measures (`data-in-place`), and nothing read out. It stays once made: a
 * list attached again (its options changed) finds its own.
 */
const layersOf = (container: HTMLElement): ShadowRoot => {
  let host = [...container.children].find(
    (child) => child.localName === LAYERS_HOST
  );
  if (!host) {
    host = document.createElement(LAYERS_HOST);
    host.setAttribute("style", "display: contents !important");
    host.setAttribute("aria-hidden", "true");
    host.setAttribute("data-in-place", "");
    container.append(host);
  }
  const root = host.shadowRoot ?? host.attachShadow({ mode: "open" });
  if (!root.adoptedStyleSheets.includes(sheetOfLayers())) {
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheetOfLayers()];
  }
  return root;
};

type Axis = "x" | "y" | "xy";

/** How far past a row's edge, along the list's axis, the pointer still counts as on it. */
const REACH = 8;
/** What a pointer presses: one that is no row's answers for itself, however near a row stands. */
const CONTROL = "a[href], button, input, select, textarea";
/** How far a row is drawn from where it lands before it counts as on its way. */
const CARRIED = 0.5;
/** Frames the rows stand still before a pointer that never moved is aimed again. */
const STILL = 3;
/** A scroll this soon (ms) after a wheel, a key or a touch is the reader's own. */
const OWN_SCROLL = 200;
/** How long (ms) a scroll stands still before the ghost is aimed in full again. */
const SCROLL_END = 100;
/** An ancestor's move ending, on a transition or an animation (a sheet's `sheet-in`). */
const SETTLES = [
  "transitionend",
  "transitioncancel",
  "animationend",
  "animationcancel",
];

/** A row's box in the container's own coordinates. */
interface LaidOut {
  height: number;
  left: number;
  top: number;
  width: number;
}

export interface HighlightOptions {
  /** How nearness to the pointer is measured: `xy` for a grid. */
  axis?: Axis;
  /**
   * Each row's own ground drawn under the layers (`--control-ground`), for
   * rows that stand clear so the pill shows through them (`control-glide`).
   */
  bases?: boolean;
  /**
   * Rows whose own surface covers the ghost — a chosen tab's sheet. The
   * ghost glides beneath one and fades there, instead of showing through
   * its anti-aliased edge, and glides back out from under it.
   */
  covered?: string;
  /**
   * `false` for a pill alone, under a list that an outer ghost covers;
   * `"unseen"` for a ghost that marks its row (`data-ghosted`) and is not
   * drawn, under rows that draw their own hover (flat tabs).
   */
  ghost?: boolean | "unseen";
  /** A row attribute that says which row is hovered, instead of the pointer. */
  hovered?: string;
  /**
   * Where each row is laid out, for a list that measures its rows itself
   * (the tabs' TabRects), read reactively. The layers are placed from these
   * boxes rather than from what is drawn, so a row a FLIP is still carrying
   * is aimed at where it lands, and they follow the rows each time the list
   * re-measures. Only rows with a box here are rows.
   */
  laidOut?: () => ReadonlyMap<Element, LaidOut>;
  /** `card`: a grid of icon cards, its pill the channel card's frame. */
  look?: "card";
  /** The rows the ghost and the pill stand under. */
  rows: string;
  /** The selected row. */
  selected?: string;
}

/** One corner's radii, across and down (px). */
type Radius = readonly [number, number];
/** A row's four corners, top-left, top-right, bottom-right, bottom-left, as drawn (`cornersOf`). */
type Radii = readonly [Radius, Radius, Radius, Radius];

interface Box {
  h: number;
  r: Radii;
  w: number;
  x: number;
  y: number;
}

/** How far `at` is from the middle of `box`, along `axis`. */
function distanceTo(
  axis: Axis,
  at: { x: number; y: number },
  box: Omit<Box, "r">
): number {
  const dx = at.x - (box.x + box.w / 2);
  const dy = at.y - (box.y + box.h / 2);
  return { x: Math.abs(dx), y: Math.abs(dy), xy: Math.hypot(dx, dy) }[axis];
}

/** A computed radius length, `8px` or `50%` of `of`. */
/** Where a box is drawn along a list's axis (down, for `xy`), in the list's frame. */
interface Span {
  from: number;
  to: number;
}

/** A box's span, none for one that draws no box of its own. */
type SpanOf = (box: Element) => Span | undefined;

/** Below this many children a box's children are read whole: halving saves nothing. */
const HALVES_PAST = 16;

/** The span of the child at `index`, none past the end or for one that draws no box. */
const spanAt = (children: HTMLCollection, index: number, spanOf: SpanOf) => {
  const child = children[index];
  return child ? spanOf(child) : undefined;
};

/**
 * The child drawn nearest `point` along the axis, found by halving the
 * children, which stand in the order they are drawn. None for a short run
 * of them, or where a child met draws no box of its own.
 */
function nearestChild(
  children: HTMLCollection,
  point: number,
  spanOf: SpanOf
): Element | null {
  if (children.length < HALVES_PAST) {
    return null;
  }
  let low = 0;
  let high = children.length - 1;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    const span = spanAt(children, middle, spanOf);
    if (!span) {
      return null;
    }
    if (span.to < point) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return children[low] ?? null;
}

/** Where the reach of a point ends either way along the axis, and the box it is searched from. */
interface Reach {
  high: number;
  low: number;
  own: Span;
}

/**
 * The boxes beside `searched` one way (`step`), as far as the first one
 * drawn past the reach. None where one stands on its other side: the
 * order cannot say where to stop.
 */
function walkOut(
  searched: Element,
  step: "previousElementSibling" | "nextElementSibling",
  { own, low, high }: Reach,
  spanOf: SpanOf
): Element[] | null {
  const forward = step === "nextElementSibling";
  const near: Element[] = [];
  for (let box = searched[step]; box; box = box[step]) {
    near.push(box);
    const span = spanOf(box);
    if (!span) {
      continue;
    }
    if (forward ? span.to <= own.from : span.from >= own.to) {
      return null;
    }
    if (forward ? span.from > high : span.to < low) {
      break;
    }
  }
  return near;
}

/**
 * The boxes beside `searched` that its parent draws within a row's reach of
 * `point` along the axis: out from it each way, as far as the first one
 * drawn past the reach. Every child read instead, a pointer between two
 * rows of a long list read each row's rect (912 in the rail at 400 extra
 * rows). None where the order cannot say where to stop (`searched` draws no
 * box, or a box beside it stands on its other side): every child is read
 * then.
 */
function besideReach(
  searched: Element,
  point: number,
  spanOf: SpanOf
): Element[] | null {
  const own = spanOf(searched);
  if (!own) {
    return null;
  }
  const reach = { own, low: point - REACH - 1, high: point + REACH + 1 };
  const before = walkOut(searched, "previousElementSibling", reach, spanOf);
  const after =
    before && walkOut(searched, "nextElementSibling", reach, spanOf);
  return before && after ? [...before, ...after] : null;
}

const lengthOf = (value: string, of: number): number =>
  value.endsWith("%")
    ? (Number.parseFloat(value) / 100) * of
    : Number.parseFloat(value) || 0;

/**
 * A row's four corners, each its own (The Concentric Rule): a row
 * concentric in its container (tailwind-super-corners' `sc-concentric-*`) takes the
 * container's radius less its inset at each corner, and a row opened at an
 * edge is square there, so the ghost and the pill drawn from it take the
 * row's contour. Read corner by corner, never from the shorthand, which an
 * engine may serialise as one value; resolved against the row's size and
 * scaled down where they overlap, as the engine draws them (CSS Backgrounds
 * 3 §5.5: a capsule's 999px is half its height).
 */
const cornersOf = (style: CSSStyleDeclaration, w: number, h: number): Radii => {
  const radius = (corner: string): Radius => {
    const [x = "0px", y = x] = corner.split(" ");
    return [lengthOf(x, w), lengthOf(y, h)];
  };
  const tl = radius(style.borderTopLeftRadius);
  const tr = radius(style.borderTopRightRadius);
  const br = radius(style.borderBottomRightRadius);
  const bl = radius(style.borderBottomLeftRadius);
  const fit = (size: number, a: number, b: number) =>
    a + b > size ? size / (a + b) : 1;
  const f = Math.min(
    fit(w, tl[0], tr[0]),
    fit(w, bl[0], br[0]),
    fit(h, tl[1], bl[1]),
    fit(h, tr[1], br[1])
  );
  const scaled = ([x, y]: Radius): Radius => [x * f, y * f];
  return [scaled(tl), scaled(tr), scaled(br), scaled(bl)];
};

/** A layer, and the glide it is on (`draw`). */
interface Layer {
  /** Where it stands now: the box last drawn. */
  drawn: Box | null;
  el: HTMLElement;
  run: Run | null;
}
/**
 * A glide under way: its move, first, and its change of size and corners
 * where it has one, on one clock.
 */
interface Run {
  anims: Animation[];
  /** The reversing shortening factor this run began with (CSS Transitions 1 §3.1). */
  factor: number;
  from: Box;
  /** The box a glide back to undoes this one (its reversing-adjusted start value). */
  start: Box;
  to: Box;
}
/** How a layer glides to its next box: the motion tokens' names. */
interface Glide {
  duration: `--duration-${string}`;
  easing: `--ease-${string}`;
}
/** The ghost's glide and the pill's (the sheet's head says which is which). */
const GLIDES = {
  ghost: { duration: "--duration-fast", easing: "--ease-out" },
  pill: { duration: "--duration-slow", easing: "--ease-spring" },
} as const satisfies Record<string, Glide>;

const layerOf = (slot: string): Layer => {
  const span = document.createElement("span");
  span.dataset.slot = slot;
  span.setAttribute("aria-hidden", "true");
  return { el: span, drawn: null, run: null };
};

/** A box `p` of the way from `a` to `b`, its corners too. */
const between = (a: Box, b: Box, p: number): Box => {
  const radius = (i: number): Radius => [
    a.r[i][0] + (b.r[i][0] - a.r[i][0]) * p,
    a.r[i][1] + (b.r[i][1] - a.r[i][1]) * p,
  ];
  return {
    x: a.x + (b.x - a.x) * p,
    y: a.y + (b.y - a.y) * p,
    w: a.w + (b.w - a.w) * p,
    h: a.h + (b.h - a.h) * p,
    r: [radius(0), radius(1), radius(2), radius(3)],
  };
};

/** Where a glide stands now: its eased progress on the box it moves (no style is read). */
const nowOf = (run: Run): { box: Box; p: number } => {
  const p = run.anims[0]?.effect?.getComputedTiming().progress;
  return p === null || p === undefined
    ? { box: run.to, p: 1 }
    : { box: between(run.from, run.to, p), p };
};

/** A box's place, the one thing the compositor moves. */
const placeStyle = (box: Box) => ({ translate: `${box.x}px ${box.y}px` });
/** A box's size and its four corners, each its own across and down. */
const shapeStyle = ({ w, h, r: [tl, tr, br, bl] }: Box) => ({
  width: `${w}px`,
  height: `${h}px`,
  borderRadius: `${tl[0]}px ${tr[0]}px ${br[0]}px ${bl[0]}px / ${tl[1]}px ${tr[1]}px ${br[1]}px ${bl[1]}px`,
});
/**
 * `box` cut out of the box `frame` it stands in, its four corners its own,
 * `out` px past it on every side (a card's ring, drawn outside its box): an
 * `inset()` shape.
 */
const insetIn = (
  frame: Box,
  { x, y, w, h, r: [tl, tr, br, bl] }: Box,
  out: number
) =>
  `inset(${y - frame.y - out}px ${frame.x + frame.w - x - w - out}px ${frame.y + frame.h - y - h - out}px ${x - frame.x - out}px round ${tl[0] + out}px ${tr[0] + out}px ${br[0] + out}px ${bl[0] + out}px / ${tl[1] + out}px ${tr[1] + out}px ${br[1] + out}px ${bl[1] + out}px)`;
/** The least box holding both `a` and `b`, square-cornered. */
const hull = (a: Box, b: Box): Box => {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    w: Math.max(a.x + a.w, b.x + b.w) - x,
    h: Math.max(a.y + a.h, b.y + b.h) - y,
    r: [
      [0, 0],
      [0, 0],
      [0, 0],
      [0, 0],
    ],
  };
};
/** Whether two boxes differ in size or in any corner. */
const reshaped = (a: Box, b: Box) =>
  Math.abs(a.w - b.w) > 0.001 ||
  Math.abs(a.h - b.h) > 0.001 ||
  a.r.some(
    ([x, y], i) =>
      Math.abs(x - b.r[i][0]) > 0.001 || Math.abs(y - b.r[i][1]) > 0.001
  );

/**
 * A layer onto `box`: at once, or gliding there on `glide` from wherever it
 * stands now (mid-glide, where that glide has taken it). The box's place,
 * size and corners are written at once, as its inline style, so nothing
 * holds once a glide ends. A glide between boxes of one size and corners
 * is one Web Animation of `translate`, which the compositor runs. Where the
 * size or a corner changes, the layer stands as the least box holding both
 * for the glide, and the glide is its `clip-path` cutting the one box out
 * of it, then the other, corners and all: a cut is drawn, never laid out,
 * and the compositor runs it where it can. Its own `width`, `height` and
 * `border-radius` animated instead, the glide laid the page out every
 * frame on the main thread (a desk's rail sweep at 4x). Once it has run,
 * the box is written plainly again. Its corners turn from the box it leaves
 * to the box it reaches over the glide (owner, 2026-11-24: the highlight
 * "lose[s] its rounded top immediately before moving"). A glide back to
 * where a glide caught mid-way began is as much shorter as that glide had
 * gone (CSS Transitions 1 §3.1, the reversing shortening factor), as the
 * CSS transitions it replaced were. It reads nothing from the page: the
 * motion tokens are read with each box (`boxOf`), before any write.
 */
const draw = (layer: Layer, box: Box, glide: Glide | null = null) => {
  const was = layer.run;
  const now = was ? nowOf(was) : null;
  const from = now?.box ?? layer.drawn;
  for (const run of was?.anims ?? []) {
    run.cancel();
  }
  layer.run = null;
  const { style } = layer.el;
  /** The box written plainly: its place, size and corners, uncut. */
  const plain = (at: Box) => {
    const shape = shapeStyle(at);
    style.translate = placeStyle(at).translate;
    style.width = shape.width;
    style.height = shape.height;
    style.borderRadius = shape.borderRadius;
    layer.el.style.clipPath = "";
  };
  layer.drawn = box;
  if (!(glide && from && moved(from, box))) {
    plain(box);
    return;
  }
  // Back to where the glide it cuts short set out from: as much shorter
  // as that glide had come.
  const back = was && now && same(box, was.start);
  const factor = back
    ? Math.min(1, Math.max(0, now.p * was.factor + (1 - was.factor)))
    : 1;
  const timing = {
    duration: dur(glide.duration) * factor,
    easing: ease(glide.easing),
  };
  let anims: Animation[];
  let land: () => void = () => undefined;
  if (reshaped(from, box)) {
    const frame = hull(from, box);
    // A card's pill draws its ring 1px outside its box (LAYERS).
    const out = layer.el.hasAttribute("data-card") ? 1 : 0;
    const shape = shapeStyle(frame);
    style.translate = placeStyle(frame).translate;
    style.width = shape.width;
    style.height = shape.height;
    style.borderRadius = "0";
    layer.el.style.clipPath = insetIn(frame, box, out);
    anims = [
      animate(
        layer.el,
        [
          { clipPath: insetIn(frame, from, out) },
          { clipPath: insetIn(frame, box, out) },
        ],
        timing
      ),
    ];
    land = () => plain(box);
  } else {
    plain(box);
    anims = [animate(layer.el, [placeStyle(from), placeStyle(box)], timing)];
  }
  // `finish` fires on landing alone, never on a glide cut short.
  anims[0].onfinish = () => {
    if (layer.run?.anims === anims) {
      layer.run = null;
      land();
    }
  };
  layer.run = {
    anims,
    factor,
    from,
    start: back ? was.to : from,
    to: box,
  };
};

const show = (layer: Layer, on: boolean) => {
  layer.el.style.opacity = on ? "1" : "0";
};

/**
 * How far a row is drawn from where it is laid out: the translation its own
 * and its ancestors' transforms carry, up to the container (a FLIP sliding
 * it, on `transform` or `translate`). Taken off its drawn rect, what is left
 * is where it lands, to the subpixel.
 */
const slideOf = (
  row: HTMLElement,
  container: HTMLElement,
  /**
   * Each ancestor's own share, kept across the rows of one pass: rows share
   * their ancestors, and read again for every row, a list of sixty rows read
   * five hundred styles each time the pointer was re-aimed.
   */
  shares = new Map<HTMLElement, { x: number; y: number }>()
) => {
  let x = 0;
  let y = 0;
  for (
    let at: HTMLElement | null = row;
    at && at !== container;
    at = at.parentElement
  ) {
    let share = shares.get(at);
    if (!share) {
      share = { x: 0, y: 0 };
      const styles = getComputedStyle(at);
      if (styles.transform !== "none") {
        const matrix = new DOMMatrixReadOnly(styles.transform);
        share.x += matrix.e;
        share.y += matrix.f;
      }
      if (styles.translate !== "none") {
        const [tx = "0", ty = "0"] = styles.translate.split(" ");
        share.x += Number.parseFloat(tx);
        share.y += Number.parseFloat(ty);
      }
      shares.set(at, share);
    }
    x += share.x;
    y += share.y;
  }
  return { x, y };
};

/** Whether a box is anywhere else at all: a follow places the layer exactly. */
const moved = (a: Box, b: Box) =>
  Math.abs(a.x - b.x) > 0.001 ||
  Math.abs(a.y - b.y) > 0.001 ||
  Math.abs(a.w - b.w) > 0.001 ||
  Math.abs(a.h - b.h) > 0.001;

const same = (a: Box | null, b: Box | null) =>
  a !== null &&
  b !== null &&
  Math.abs(a.x - b.x) < 0.5 &&
  Math.abs(a.y - b.y) < 0.5 &&
  Math.abs(a.w - b.w) < 0.5 &&
  Math.abs(a.h - b.h) < 0.5;

export function highlight(options: HighlightOptions) {
  return (container: HTMLElement) => {
    const {
      rows,
      hovered,
      selected,
      covered,
      laidOut,
      axis = "y",
      ghost: withGhost = true,
      look,
      bases = false,
    } = options;
    // The list isolates in its own markup (`isolate`, held by the lint rule
    // house/highlight-isolates), so the layers at -1 stand under its rows
    // and over nothing outside it, from the server's paint on. Unpositioned,
    // it is the layers' containing block by the sheet's own default for
    // `[data-highlight]` (design.css), which a list's own position outranks:
    // read here as it mounted, its computed style restyled the page between
    // the writes of the flush that mounted it.
    container.dataset.highlight = look ?? "";
    const ghost = layerOf("highlight-ghost");
    const trail = layerOf("highlight-trail");
    const pill = layerOf("highlight-pill");
    if (look === "card") {
      trail.el.dataset.card = "";
      pill.el.dataset.card = "";
    }
    // A ghost the rows' own highlight drives (a menu's arrow keys) shows on
    // a touch screen too; a ghost the pointer drives does not.
    if (hovered) {
      ghost.el.dataset.follow = "";
    }
    if (withGhost === "unseen") {
      ghost.el.dataset.unseen = "";
    }
    /** Less motion asked for: nothing glides, and a selection cross-fades (`swap`). */
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    /**
     * The ghost onto its box: gliding there, or at once (`glide` false). An
     * unseen ghost is drawn by nobody, and never glides.
     */
    const drawGhost = (box: Box, glide: boolean) =>
      draw(
        ghost,
        box,
        glide && withGhost === true && !reduced.matches ? GLIDES.ghost : null
      );
    /**
     * What the highlight hears the list's size and rendering by: a line as
     * wide as the list and 1px tall, in its shadow root. Never the list's
     * own box: a list whose height is written from inside a ResizeObserver
     * (virtua writes the transcript's from its own) resizes an observed
     * ancestor after its depth was delivered, and WebKit reports a
     * "ResizeObserver loop". The line's size moves only with the list's
     * width, or as the list is rendered or skipped.
     */
    const line = document.createElement("span");
    line.dataset.highlightFrame = "";
    line.setAttribute("aria-hidden", "true");
    /** The rows' grounds (`bases`), before every other layer: drawn under them. */
    const baseHost = document.createElement("span");
    baseHost.dataset.highlightBases = "";
    baseHost.setAttribute("aria-hidden", "true");
    // Drawn under the rows by their z-index (-1, the list isolating).
    const layers = layersOf(container);
    /**
     * Put back where the list took it: an `{#each}` that is its element's
     * only child empties the element whole as its last item goes (Svelte's
     * `clear_text_content`), and the layers' element with it. Its shadow
     * root, and the layers in it, go back with it.
     */
    const keepLayers = new MutationObserver(() => {
      if (layers.host.parentNode !== container) {
        container.append(layers.host);
      }
    });
    keepLayers.observe(container, { childList: true });
    layers.prepend(
      line,
      ...(bases ? [baseHost] : []),
      ...(withGhost ? [ghost.el] : []),
      trail.el,
      pill.el
    );

    /**
     * A point on screen in the container's padding box, scroll included, in
     * the container's own untransformed pixels: a list inside a popover that
     * is still scaling in is measured at its real size, not its drawn one.
     */
    const frameOf = () => {
      const frame = container.getBoundingClientRect();
      // Drawn size over laid-out size; the laid-out size is the resolved
      // one, fractional, so an untransformed list is exactly 1.
      const styles = getComputedStyle(container);
      const across = (drawn: number, laid: string) => {
        const size = Number.parseFloat(laid);
        return size > 0 && Math.abs(drawn - size) > 0.01 ? drawn / size : 1;
      };
      return {
        left: frame.left,
        top: frame.top,
        borderLeft: container.clientLeft,
        borderTop: container.clientTop,
        sx: across(frame.width, styles.width),
        sy: across(frame.height, styles.height),
      };
    };
    /** A point in the frame `frameOf` measured, at the list's scroll now. */
    const inFrame = (
      frame: ReturnType<typeof frameOf>,
      clientX: number,
      clientY: number
    ) => ({
      x:
        (clientX - frame.left) / frame.sx -
        frame.borderLeft +
        container.scrollLeft,
      y:
        (clientY - frame.top) / frame.sy -
        frame.borderTop +
        container.scrollTop,
      sx: frame.sx,
      sy: frame.sy,
    });
    /**
     * A row's box in the same space: where the list laid it out, when it
     * says, or else where the page laid it out, transforms ignored. A row a
     * FLIP is still carrying (reflow sliding the rows under a list that just
     * opened) is aimed at where it lands, not where it is drawn mid-slide:
     * measured there, the pill stayed a row off once the slide ended, with
     * nothing left to move it. Undefined for a row not laid out. A pass
     * over every row hands in the list's frame it measured once (`frame`):
     * measured again for each row, the list's rect and computed style were
     * read once a row on every aim between rows, most of the highlight's
     * script in a sweep down the sidebar (the owner's trace, 2026-12-12).
     */
    const placeOf = (
      row: HTMLElement,
      shares?: Map<HTMLElement, { x: number; y: number }>,
      frame: ReturnType<typeof frameOf> = frameOf()
    ): Omit<Box, "r"> | undefined => {
      if (laidOut) {
        const at = laidOut().get(row);
        return at && { x: at.left, y: at.top, w: at.width, h: at.height };
      }
      const rect = row.getBoundingClientRect();
      const slid = slideOf(row, container, shares);
      // On the device-pixel grid, as the row's own box is painted: a layer
      // placed by a fractional translate draws its 1px edge across two
      // pixels, a soft line beside the row's crisp one (a card at x 1026.3
      // drew the frame's brand edge at 73%). Each edge snaps to the nearest
      // device pixel, half up, as the engine snaps a box it paints (its
      // start rounded, its end rounded): so the layer stands on exactly the
      // pixels the row does. Taken outward instead, a row at y 327.95 (a
      // popover placed on a fraction) had its ghost start a whole pixel
      // above it, over the row before, a hard line along its top (owner,
      // pin 55); a row on a half pixel moves a pixel whole, width kept.
      const ratio = window.devicePixelRatio;
      const start = (v: number) => Math.round(v * ratio) / ratio;
      const end = start;
      const left = start(rect.left - slid.x);
      const top = start(rect.top - slid.y);
      const at = inFrame(frame, left, top);
      return {
        x: at.x,
        y: at.y,
        w: (end(rect.right - slid.x) - left) / at.sx,
        h: (end(rect.bottom - slid.y) - top) / at.sy,
      };
    };
    /**
     * A row's box and corners. The glides' motion tokens are read here too
     * (`dur`, `ease`: off the root once, and again after a theme change),
     * so a layer drawn from the box reads nothing between its writes.
     */
    const boxOf = (row: HTMLElement): Box | undefined => {
      const at = placeOf(row);
      if (!at) {
        return;
      }
      for (const glide of Object.values(GLIDES)) {
        dur(glide.duration);
        ease(glide.easing);
      }
      const box = { ...at, r: cornersOf(getComputedStyle(row), at.w, at.h) };
      if (!laidOut) {
        stands.set(box, standOf(row));
      }
      return box;
    };
    /**
     * Where a row stands in the list by its rect and the list's alone, the
     * scroll taken out, and where it falls on the device-pixel grid: while
     * this is what it was when a box was measured from it, the box is the
     * row's still (`placeOf` would answer it again), and `realign` reads
     * nothing more. A scroll leaves it as it is; a slide, a resize, a move
     * within the list or of the list's own size change it. Two rects, where
     * a box reads every ancestor's style up to the list (`slideOf`), the
     * list's and the row's own: realigned on every frame a virtual list
     * puts rows in or writes their `top`, that was the highlight's whole
     * cost of a scroll.
     */
    const standOf = (row: HTMLElement): string => {
      const rect = row.getBoundingClientRect();
      const frame = container.getBoundingClientRect();
      const ratio = window.devicePixelRatio;
      return [
        rect.left - frame.left + container.scrollLeft,
        rect.top - frame.top + container.scrollTop,
        rect.width,
        rect.height,
        frame.width,
        frame.height,
        (rect.left * ratio) % 1,
        (rect.top * ratio) % 1,
      ].join(" ");
    };
    /** Where each box's row stood as it was measured (`standOf`). */
    const stands = new WeakMap<Box, string>();
    /** Whether `row` stands where it did when `box` was measured from it. */
    const standsStill = (row: HTMLElement, box: Box | null) =>
      box !== null && stands.get(box) === standOf(row);
    /** A row's box, if it is shown at all. */
    const shownBoxOf = (row: HTMLElement) =>
      row.offsetParent === null ? undefined : boxOf(row);
    const rowsNow = () =>
      [...container.querySelectorAll<HTMLElement>(rows)].filter(isRow);
    /** The list is not rendered (`watchRendered`): nothing measures it. */
    let skipped = false;
    /**
     * Nothing measures it either in a kept sheet at rest (`data-rest`),
     * whose content is skipped (`content-visibility: hidden`) from the frame
     * it rests in, before `watchRendered` hears it: a row's box read there
     * laid the resting sheet's whole content out (the phone's sidebar, 176
     * elements, 39ms at 4x CPU in Chromium, as it came to rest under New
     * Session's slide). Its rows are read again as it is shown
     * (`watchRendered`, `onResize`).
     */
    const unseen = () => skipped || container.closest("[data-rest]") !== null;
    let ghostBox: Box | null = null;
    let ghostRow: HTMLElement | null = null;
    let pendingHide = 0;
    let pillBox: Box | null = null;
    let pillRow: HTMLElement | null = null;
    /** The rows the layers stand on, watched for their own size (set below, with its observer). */
    let watchRows: () => void = () => undefined;
    /** The rows' grounds, watched and read again (`bases`; set below, with its observer). */
    let watchBases: () => void = () => undefined;

    /**
     * The ghost stands shown, or not: on its layer, and on the container as
     * `data-ghost-shown` for what dims beside it (a fluid track's segment,
     * `beside-ghost`). Said by the container, not found by what it holds:
     * as a `:has()` over its rows, each row chosen scheduled the container's
     * children to restyle. Written only when it changes: a `reflow` around
     * the list hears each attribute write as a change to re-place every row.
     */
    const showGhostLayer = (on: boolean) => {
      show(ghost, on);
      if (container.hasAttribute("data-ghost-shown") !== on) {
        container.toggleAttribute("data-ghost-shown", on);
      }
    };
    const showOrCover = () => {
      showGhostLayer(!(covered && ghostRow?.matches(covered)));
    };
    /**
     * What the layers read next, by what asked (`readSoon`): each read runs
     * in the next frame's delivery, on the layout that frame has just done,
     * and answers its write, which runs once every site there has read. Read
     * where it was asked instead (a pointer crossing rows as a wheel moves
     * them, in the wheel's own task after the list's writes), each hit test
     * and each box laid the page out there. Asked again before then under
     * the same name, a read runs once, as last asked.
     */
    const reads = new Map<string, () => (() => void) | undefined>();
    const readSite = frameObserver(null, {
      inside: () => {
        const due = [...reads.values()];
        reads.clear();
        if (unseen()) {
          return;
        }
        const writes = due.map((read) => read());
        return () => {
          for (const write of writes) {
            write?.();
          }
        };
      },
    });
    const readSoon = (name: string, read: () => (() => void) | undefined) => {
      reads.set(name, read);
      readSite.readNext();
    };
    /**
     * The ghost onto `row` at `box` (read with it), or off the list with
     * none. Every read is the caller's: this only writes.
     */
    const placeGhost = (row: HTMLElement | null, box: Box | undefined) => {
      if (!withGhost || skipped) {
        return;
      }
      // The row under the ghost says so, for a pill in a nested list (a
      // sidebar's) that has no ghost of its own to take over from.
      if (ghostRow !== row) {
        ghostRow?.removeAttribute("data-ghosted");
        row?.setAttribute("data-ghosted", "");
      }
      if (!(row && box)) {
        followed += 1;
        row?.removeAttribute("data-ghosted");
        showGhostLayer(false);
        // A ghost that has faded holds no place: it fades where it is, and
        // its next showing lands without a glide (`ghostRow` is null).
        ghostBox = null;
        ghostRow = null;
        watchRows();
        return;
      }
      // Out of view, the ghost lands where it is going without a glide;
      // from under a covering row it glides out as it would from view.
      drawGhost(box, ghostRow !== null);
      ghostBox = box;
      ghostRow = row;
      watchRows();
      showOrCover();
      follow();
      afterMoves();
    };
    /** The ghost onto `row`, measured where it is asked: a list resized, a pointer leaving. */
    const showGhost = (row: HTMLElement | null) =>
      placeGhost(row, row ? boxOf(row) : undefined);
    /**
     * A placement taken while the list was moving (its content shifting
     * under a still pointer, a panel above it folding) is the list's place
     * at that moment, and a list that moves on without resizing sets nothing
     * measuring it again: the ghost stood off its row by however far the
     * list went on (the spawn sheet's model list, 0.45px). So the ghost
     * follows its row, without a glide, until the row has stood still for
     * `STILL` frames. On a list that is not moving the first check finds the
     * box the ghost already has. A scroll is `aimScrolling`'s: the rows do
     * not move in the list's own space while it scrolls.
     */
    /** Which following is current: a later one, or the ghost let go, ends the one before. */
    let followed = 0;
    const follow = () => {
      followed += 1;
      const mine = followed;
      // Each check read in a frame's delivery, a frame apart.
      const check = (still: number) =>
        readSoon("follow", () => {
          const row = ghostRow;
          if (
            mine !== followed ||
            !(row?.isConnected && ghostBox) ||
            scrolling ||
            skipped
          ) {
            return;
          }
          const box = boxOf(row);
          return () => {
            if (mine !== followed || ghostRow !== row || !ghostBox) {
              return;
            }
            let next = still + 1;
            if (box && moved(box, ghostBox)) {
              drawGhost(box, false);
              ghostBox = box;
              next = 0;
            }
            if (next < STILL) {
              check(next);
            }
          };
        });
      check(0);
    };

    /** The pill onto the selected row: from the ghost, or gliding. */
    /** The selected row and its box, read: where `placePill` puts the pill. */
    const selectedPill = () => {
      if (!selected) {
        return null;
      }
      const row = container.querySelector<HTMLElement>(selected);
      return { row, box: row && shownBoxOf(row) };
    };
    const placePill = (glide: boolean, at = selectedPill()) => {
      if (!at) {
        return;
      }
      const { row, box } = at;
      if (!(row && box)) {
        show(pill, false);
        pillBox = null;
        pillRow = null;
        watchRows();
        return;
      }
      if (row === pillRow && same(box, pillBox)) {
        return;
      }
      const fromGhost =
        row !== pillRow &&
        ((row === ghostRow && same(box, ghostBox)) ||
          row.hasAttribute("data-ghosted"));
      // In a surface nobody sees (motion/rest `data-offscreen`: a kept sheet
      // resting, a card kept shut) it lands at once: nothing animates that
      // nobody can see.
      const seen = !container.closest("[data-offscreen]");
      if (fromGhost && pillBox && seen) {
        fadeTrail(pillBox);
      }
      movePill(
        box,
        seen && glide && !fromGhost && pillBox !== null && row !== pillRow
      );
      pillBox = box;
      pillRow = row;
      watchRows();
      afterMoves();
    };
    /** Hover becomes selection: the old selection fades where it was. */
    const fadeTrail = (from: Box) => {
      trail.el.removeAttribute("data-fade");
      trail.el.removeAttribute("data-swap");
      draw(trail, from);
      show(trail, true);
      requestAnimationFrame(() => {
        // With less motion the fade is the whole move: --duration-base (`swap`).
        trail.el.toggleAttribute("data-fade", true);
        trail.el.toggleAttribute("data-swap", reduced.matches);
        show(trail, false);
      });
    };
    /**
     * The pill to its box: gliding when it moves to another row, or, with
     * less motion, cross-fading there (`swap`); landing at once otherwise.
     */
    const movePill = (box: Box, move: boolean) => {
      if (move && pillBox && reduced.matches) {
        swap(pillBox, box);
        return;
      }
      pill.el.removeAttribute("data-swap");
      draw(pill, box, move ? GLIDES.pill : null);
      show(pill, true);
    };
    /** A selection that moves under less motion: a cross-fade, never a glide. */
    const swap = (from: Box, to: Box) => {
      // Both land at once, transitions off: the trail where the selection
      // was, the pill hidden where it is going.
      trail.el.removeAttribute("data-fade");
      trail.el.removeAttribute("data-swap");
      draw(trail, from);
      show(trail, true);
      pill.el.removeAttribute("data-swap");
      draw(pill, to);
      show(pill, false);
      // Then the fades, from the frame those were drawn in.
      requestAnimationFrame(() => {
        trail.el.toggleAttribute("data-fade", true);
        trail.el.toggleAttribute("data-swap", true);
        pill.el.toggleAttribute("data-swap", true);
        show(trail, false);
        show(pill, true);
      });
    };
    const syncPill = (glide: boolean) => {
      if (!skipped) {
        placePill(glide);
      }
    };

    /** Whether `at` lies on the row at `box`, the gaps along the axis bridged. */
    const reaches = (
      box: { x: number; y: number; w: number; h: number },
      at: { x: number; y: number }
    ): boolean => {
      const growX = axis === "y" ? 0 : REACH;
      const growY = axis === "x" ? 0 : REACH;
      return (
        at.x >= box.x - growX &&
        at.x <= box.x + box.w + growX &&
        at.y >= box.y - growY &&
        at.y <= box.y + box.h + growY
      );
    };

    /** Whether a row is one of the list's own, shown and in reach. */
    const isRow = (row: HTMLElement) =>
      container.contains(row) &&
      !("disabled" in row && row.disabled) &&
      row.offsetParent !== null &&
      (!laidOut || laidOut().has(row));
    /**
     * Whether a row is drawn where the pointer could reach it: what is on
     * screen at the row's own point nearest the pointer is the row's. A row
     * scrolled out under the list's edge, or under another surface, has a
     * box there and nothing drawn.
     */
    const drawnNear = (row: HTMLElement, x: number, y: number): boolean => {
      const rect = row.getBoundingClientRect();
      const inX = Math.min(REACH, rect.width / 2);
      const inY = Math.min(1, rect.height / 2);
      const seen = document.elementFromPoint(
        Math.min(rect.right - inX, Math.max(rect.left + inX, x)),
        Math.min(rect.bottom - inY, Math.max(rect.top + inY, y))
      );
      return seen !== null && rowOf(seen) === row;
    };
    /**
     * The row an element belongs to: the row it is in, or the one row whose
     * own box (its parent) it stands in. A control that stands beside its
     * row there (a session row's Peek or Archive) is that row's; the box of
     * a parent and the rows under it is nobody's, and so is a wider box that
     * holds one row and other controls (the rail's foot: the avatar is its
     * only row, beside the usage meter and the settings).
     */
    const rowOf = (element: Element): HTMLElement | null => {
      const inside = element.closest<HTMLElement>(rows);
      if (inside) {
        return inside;
      }
      for (
        let at: Element | null = element;
        at && at !== container;
        at = at.parentElement
      ) {
        const held = onlyRowIn(at);
        if (held !== undefined) {
          return held?.parentElement === at ? held : null;
        }
      }
      return null;
    };
    /**
     * The one row `box` holds: undefined when it holds none, null when it
     * holds more than one. Found by the first row and whether any other
     * follows it inside the box, never by every row it holds: the pointer
     * in a gap between a tree's rows is on the tree itself, and gathering
     * all its rows there (`querySelectorAll`) matched the whole tree on
     * every aim between rows.
     */
    const onlyRowIn = (box: Element): HTMLElement | null | undefined => {
      const first = box.querySelector<HTMLElement>(rows);
      if (!first) {
        return;
      }
      if (first.querySelector(rows)) {
        return null;
      }
      for (
        let at: Element | null = first;
        at && at !== box;
        at = at.parentElement
      ) {
        for (
          let next = at.nextElementSibling;
          next;
          next = next.nextElementSibling
        ) {
          if (next.matches(rows) || next.querySelector(rows)) {
            return null;
          }
        }
      }
      return first;
    };

    /**
     * The row a point on screen is on. What is drawn under the point says
     * so first: a row whose anything is under it (its mark, a control that
     * hangs outside its box or stands beside it, `rowOf`) is that row,
     * whatever boxes lie there. Measured
     * by boxes alone, a pointer on the rail's footer was on the session row
     * scrolled out of sight behind it, nearer by its centre. A row a slide
     * is still carrying is not counted this way: the ghost is aimed at where
     * rows land. Between rows, the nearest of those the pointer can reach: a
     * row counts only when its box, grown by its reach along the list's axis
     * (enough to bridge the gaps between rows), holds the point, and it is
     * drawn there. Over a control that is no row's, a header, a seam, the
     * list's own chrome or anything that lies over the list there is none,
     * and the ghost fades rather than jumping to whatever row is closest.
     */
    const nearest = (
      clientX: number,
      clientY: number,
      hit: Element | null = null
    ) => {
      const under = hit?.isConnected
        ? hit
        : document.elementFromPoint(clientX, clientY);
      if (!(under && container.contains(under))) {
        return null;
      }
      const shares = new Map<HTMLElement, { x: number; y: number }>();
      const on = rowOf(under);
      const shown = on && isRow(on) ? on : null;
      if (shown && !carried(slideOf(shown, container, shares))) {
        return shown;
      }
      if (!on && inControl(under)) {
        return null;
      }
      return reachedRow(under, clientX, clientY, shares, shown !== null);
    };
    /** Whether an element stands in a control of the list's. */
    const inControl = (element: Element): boolean => {
      const control = element.closest(CONTROL);
      return (
        control !== null && control !== container && container.contains(control)
      );
    };
    /** Whether a row's slide still carries it off where it lands. */
    const carried = (slid: { x: number; y: number }) =>
      Math.abs(slid.x) > CARRIED || Math.abs(slid.y) > CARRIED;
    /**
     * Whether a box (a row, or one holding rows) is drawn within a row's
     * reach of `at`, a point in the list's frame (`inFrame`): its rect
     * alone, a pixel beside it for the device pixel grid a landing place is
     * put on (`placeOf`). Undefined for a box that draws none of its own.
     */
    const drawnWithin = (
      box: Element,
      frame: ReturnType<typeof frameOf>,
      at: { x: number; y: number }
    ): boolean | undefined => {
      const rect = box.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        return;
      }
      const start = inFrame(frame, rect.left, rect.top);
      return reaches(
        {
          x: start.x - 1,
          y: start.y - 1,
          w: rect.width / frame.sx + 2,
          h: rect.height / frame.sy + 2,
        },
        at
      );
    };
    /**
     * The rows drawn within reach of `at`, found by where boxes are drawn,
     * from `under` (what is drawn at the point: the box whose gap it is in)
     * down into the children drawn within reach, and out to the boxes
     * beside it while the reach crosses its edge. A box that draws none of
     * its own (`display: contents`) is looked into, not passed by. A few
     * rects read, the boxes round the point and theirs, never every row.
     */
    const rowsAround = (
      under: Element,
      frame: ReturnType<typeof frameOf>,
      at: { x: number; y: number }
    ): HTMLElement[] => {
      const found: HTMLElement[] = [];
      const point = axis === "x" ? at.x : at.y;
      const spanOf = (box: Element): Span | undefined => {
        const rect = box.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) {
          return;
        }
        const start = inFrame(frame, rect.left, rect.top);
        return axis === "x"
          ? { from: start.x, to: start.x + rect.width / frame.sx }
          : { from: start.y, to: start.y + rect.height / frame.sy };
      };
      /**
       * The children of `box` that can reach the point: out from the one
       * searched (or, the point in the gap between a long list's rows, from
       * the one drawn nearest it) as far as the reach goes, else all.
       */
      const nearBy = (box: Element, searched: Element | null): Element[] => {
        const anchor =
          searched ??
          (box === under ? nearestChild(box.children, point, spanOf) : null);
        const beside = anchor ? besideReach(anchor, point, spanOf) : null;
        if (!beside) {
          return [...box.children].filter((child) => child !== searched);
        }
        return anchor && !searched ? [anchor, ...beside] : beside;
      };
      const visit = (child: Element) => {
        const within = drawnWithin(child, frame, at);
        if (
          within === true ||
          (within === undefined &&
            getComputedStyle(child).display === "contents")
        ) {
          take(child, null);
        }
      };
      const take = (box: Element, searched: Element | null) => {
        if (box instanceof HTMLElement && box.matches(rows)) {
          found.push(box);
          return;
        }
        for (const child of nearBy(box, searched)) {
          visit(child);
        }
      };
      let inner: Element | null = null;
      for (
        let box: Element | null = under;
        box && container.contains(box);
        box = box.parentElement
      ) {
        take(box, inner);
        if (box === container || holdsReach(box, frame, at)) {
          break;
        }
        inner = box;
      }
      return found;
    };
    /** Whether `box` holds the whole of `at`'s reach: no row past its edges can reach the point. */
    const holdsReach = (
      box: Element,
      frame: ReturnType<typeof frameOf>,
      at: { x: number; y: number }
    ) => {
      const rect = box.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        return false;
      }
      const start = inFrame(frame, rect.left, rect.top);
      const growX = axis === "y" ? 0 : REACH;
      const growY = axis === "x" ? 0 : REACH;
      return (
        at.x - growX - 1 >= start.x &&
        at.x + growX + 1 <= start.x + rect.width / frame.sx &&
        at.y - growY - 1 >= start.y &&
        at.y + growY + 1 <= start.y + rect.height / frame.sy
      );
    };
    /**
     * The nearest row whose grown box holds the point, drawn there. The rows
     * asked are those drawn within reach of it (`rowsAround`): while they
     * stand where they land, nothing drawn further off can reach. Measured
     * whole instead, every aim between two rows read each row's landing
     * place (its rect, and the style of every ancestor up to the list:
     * `slideOf`) and whether it is shown: 56 rows in the rail, 6-8ms of the
     * delivery at 4x CPU, more with each session it lists. While a slide
     * carries the row under the pointer, or one drawn by it, rows are aimed
     * at where they land, read whole: what is drawn there then is not what
     * lands there. One the slide is bringing from further off, past rows
     * standing still, is met at the next aim once it stands (`settle`).
     */
    const reachedRow = (
      under: Element,
      clientX: number,
      clientY: number,
      shares: Map<HTMLElement, { x: number; y: number }>,
      sliding: boolean
    ) => {
      const frame = frameOf();
      const at = inFrame(frame, clientX, clientY);
      const near = sliding ? [] : rowsAround(under, frame, at).filter(isRow);
      const asked =
        sliding || near.some((row) => carried(slideOf(row, container, shares)))
          ? rowsNow()
          : near;
      const reached: { distance: number; row: HTMLElement }[] = [];
      for (const row of asked) {
        const box = placeOf(row, shares, frame);
        // A row the pointer cannot reach — one on its way out — is not
        // under it, wherever it is still drawn: asked of the rows whose box
        // holds the point, the one or two of them, not of every row.
        if (
          !(box && reaches(box, at)) ||
          getComputedStyle(row).pointerEvents === "none"
        ) {
          continue;
        }
        reached.push({ distance: distanceTo(axis, at, box), row });
      }
      reached.sort((a, b) => a.distance - b.distance);
      return (
        reached.find(({ row }) => drawnNear(row, clientX, clientY))?.row ?? null
      );
    };

    /**
     * Where the pointer last was, to re-aim when a list scrolls under it,
     * and what the browser found under it then (the pointer event's own
     * target): an aim on the move reads that, never a hit test of its own,
     * which brought the whole page's layout, paint and layers up to date on
     * every frame of a sweep (most of a 4x-CPU sweep's main thread down the
     * rail). A re-aim with no move under it tests the point afresh.
     */
    let pointer: { x: number; y: number; hit: Element | null } | null = null;
    /** Which wait for the rows to stand still is current (`settle`): a move ends it. */
    let waits = 0;
    /** The next aim places the ghost even on the row it is on (`again`). */
    let aimAgain = false;
    /**
     * The ghost to the row the pointer is on, aimed in the next delivery:
     * however many moves come before that frame, one hit test and one box,
     * on the frame's own layout.
     */
    const onMove = (
      event: { clientX: number; clientY: number; target?: EventTarget | null },
      again = false
    ) => {
      if (hovered) {
        return;
      }
      waits += 1;
      pointer = {
        x: event.clientX,
        y: event.clientY,
        hit: event.target instanceof Element ? event.target : null,
      };
      aimAgain ||= again;
      readSoon("pointer", () => {
        const at = pointer;
        const force = aimAgain;
        aimAgain = false;
        if (hovered || !at) {
          return;
        }
        const best = nearest(at.x, at.y, at.hit);
        if (!(force || best !== ghostRow)) {
          return;
        }
        const box = best ? boxOf(best) : undefined;
        return () => {
          if (pointer === at) {
            placeGhost(best, box);
          }
        };
      });
    };

    /** Whether any row is drawn off its place: a slide is carrying it. */
    const rowsMoving = (): boolean => {
      const shares = new Map<HTMLElement, { x: number; y: number }>();
      return rowsNow().some((row) => carried(slideOf(row, container, shares)));
    };
    /**
     * The rows moved and the pointer did not: a tree folded and the rows
     * under it slid up, or the list got shorter at its scroll end and
     * everything stepped down. The row the ghost was on is on its way
     * somewhere else, and so is whatever will end up under the pointer. The
     * ghost steps aside, and once every row has stood still for `STILL`
     * frames it shows on the row the pointer is on, in place. Aimed at once,
     * at where the rows would land, it glided to a row still sliding in: a
     * project folded at the rail's end sent it to the "N older" row of the
     * project above, a row the pointer was not on yet.
     */
    const settle = () => {
      const at = pointer;
      if (hovered || !at) {
        return;
      }
      waits += 1;
      const mine = waits;
      // Read in the next delivery, and each check a frame apart after it.
      readSoon("pointer", () => {
        if (pointer !== at || mine !== waits) {
          return;
        }
        if (nearest(at.x, at.y) === ghostRow && !rowsMoving()) {
          // Nothing left its place: the ghost follows its own row.
          const row = ghostRow;
          const box = row ? boxOf(row) : undefined;
          return () => {
            if (row && ghostRow === row) {
              placeGhost(row, box);
            }
          };
        }
        return () => {
          placeGhost(null, undefined);
          stillFor(at, mine, 0);
        };
      });
    };
    /** Once the rows have stood still for `STILL` frames, the ghost onto the row the pointer is on. */
    const stillFor = (
      at: { x: number; y: number },
      mine: number,
      still: number
    ): void =>
      readSoon("pointer", () => {
        if (pointer !== at || mine !== waits) {
          return;
        }
        const next = rowsMoving() ? 0 : still + 1;
        if (next < STILL) {
          return () => {
            stillFor(at, mine, next);
          };
        }
        // From out of view, so it lands without a glide.
        const best = nearest(at.x, at.y);
        const box = best ? boxOf(best) : undefined;
        return () => {
          if (pointer === at && mine === waits) {
            placeGhost(best, box);
          }
        };
      });

    /**
     * A hovering pointer only. A touch has nothing to hover, and a tap's
     * compatibility mousemove would leave the ghost aimed at the tapped row
     * with no mouseleave to end it — every later scroll of the list, a
     * swipe's tab strip following the gesture frame by frame, re-measured
     * the rows for a ghost that is never shown.
     */
    const onPointer = (event: PointerEvent) => {
      if (event.pointerType !== "touch") {
        onMove(event);
      }
    };
    /** Sent with a move, and with none when the rows shift under a still pointer. */
    const onOver = (event: PointerEvent) => {
      if (event.pointerType === "touch") {
        return;
      }
      if (pointer?.x === event.clientX && pointer.y === event.clientY) {
        settle();
      } else {
        onMove(event);
      }
    };
    const onLeave = () => {
      waits += 1;
      forgetScroll();
      pointer = null;
      if (!hovered) {
        // It fades from now, where its row stands. Placed as the list's
        // content moved under a still pointer (a `pointerover` the list had
        // not seen the pointer for), the place was the list's at that
        // moment; the list moving on without resizing, with the same row
        // under the pointer, set nothing measuring it again, and the ghost
        // faded, and stayed, off its row by as much (the spawn sheet's model
        // list, 142.469px or 142.016px down by the race). So the row is
        // measured in the next delivery, on that frame's layout, and the
        // fading ghost put on it there: measured here, in the pointer's own
        // event, its box styled the page again (2.8ms at 4x CPU).
        const row = ghostRow;
        placeGhost(null, undefined);
        if (row && withGhost) {
          readSoon("leave", () => {
            const box = row.isConnected && !skipped ? boxOf(row) : undefined;
            return () => {
              if (box && ghostRow === null) {
                drawGhost(box, false);
              }
            };
          });
        }
      }
    };
    /** When the reader last scrolled by hand: a wheel, a key, a touch. */
    let lastInput = Number.NEGATIVE_INFINITY;
    const onInput = () => {
      lastInput = performance.now();
    };
    /**
     * A scroll the reader makes carries the rows under a still pointer, and
     * the ghost follows to the row the pointer is on, frame by frame. The
     * rows do not move in the list's own space while it scrolls, so their
     * boxes are measured once, when the scroll begins, with the list's
     * frame; each scroll frame then reads only the scroll offset and checks
     * the pointer against those boxes, and the ghost is placed again only
     * when the row under the pointer changes. Re-aimed in full every frame
     * (`nearest`: what is drawn under the pointer, every row's style and
     * box), the tab track's scroll spent half its script here. Once the
     * scroll has stood still for `SCROLL_END`, the pointer is aimed in full
     * (a row covered by another surface is not the pointer's), and the
     * boxes are let go: anything that moves the rows (`laidOut`, a resize)
     * lets them go too.
     */
    let scrolling: {
      frame: ReturnType<typeof frameOf>;
      rows: { box: Omit<Box, "r">; row: HTMLElement }[];
    } | null = null;
    let scrollEnd: ReturnType<typeof setTimeout> | undefined;
    const forgetScroll = () => {
      clearTimeout(scrollEnd);
      scrolling = null;
    };
    /** The row whose box, as the scroll began, holds the pointer now: the scroll offset its only read. */
    const scrolledOnto = (
      at: { x: number; y: number },
      held: NonNullable<typeof scrolling>
    ): HTMLElement | null => {
      const local = inFrame(held.frame, at.x, at.y);
      let best: HTMLElement | null = null;
      let bestDistance = Number.POSITIVE_INFINITY;
      for (const { row, box } of held.rows) {
        if (!reaches(box, local)) {
          continue;
        }
        const distance = distanceTo(axis, local, box);
        if (distance < bestDistance) {
          best = row;
          bestDistance = distance;
        }
      }
      return best;
    };
    /** Read in the next delivery, whatever the scroll's own writes laid out. */
    const aimScrolling = () => {
      readSoon("pointer", () => {
        const at = pointer;
        if (!(at && ghostRow) || hovered) {
          return;
        }
        if (!scrolling) {
          const shares = new Map<HTMLElement, { x: number; y: number }>();
          const frame = frameOf();
          scrolling = {
            frame,
            rows: rowsNow().flatMap((row) => {
              const box =
                getComputedStyle(row).pointerEvents === "none"
                  ? undefined
                  : placeOf(row, shares, frame);
              return box ? [{ row, box }] : [];
            }),
          };
        }
        const best = scrolledOnto(at, scrolling);
        if (best === ghostRow) {
          return;
        }
        const box = best ? boxOf(best) : undefined;
        return () => {
          if (pointer === at) {
            placeGhost(best, box);
          }
        };
      });
      clearTimeout(scrollEnd);
      scrollEnd = setTimeout(() => {
        scrolling = null;
        if (pointer && ghostRow) {
          onMove({ clientX: pointer.x, clientY: pointer.y }, true);
        }
      }, SCROLL_END);
    };
    const onScroll = () => {
      if (!pointer) {
        return;
      }
      if (performance.now() - lastInput < OWN_SCROLL) {
        if (ghostRow && !hovered) {
          waits += 1;
          aimScrolling();
        }
        return;
      }
      // Nobody scrolled: the list moved itself under the pointer.
      forgetScroll();
      settle();
    };
    container.addEventListener("pointermove", onPointer);
    container.addEventListener("pointerover", onOver);
    container.addEventListener("pointerleave", onLeave);
    const passive = { capture: true, passive: true } as const;
    container.addEventListener("wheel", onInput, passive);
    container.addEventListener("touchmove", onInput, passive);
    container.addEventListener("keydown", onInput, passive);
    container.addEventListener("scroll", onScroll, passive);

    /**
     * The ghost to the row carrying `hovered` (a menu's `data-highlighted`),
     * after a change in the list.
     */
    const aimHovered = (selector: string) => {
      const row = container.querySelector<HTMLElement>(selector);
      cancelAnimationFrame(pendingHide);
      if (row && row === ghostRow) {
        // Still the ghost's row: the change moved the ghost to no other
        // row, and the ghost follows its own only where the row moved
        // (`realign`, without a glide). Aimed again in full on every
        // change, a virtual list's scroll (rows put in and taken out
        // every frame) measured the row, drew the ghost, followed it
        // three frames and walked the list's ancestors' animations, every
        // frame: with `realign`'s full measure, about 400ms of script over
        // a fling through find's 2,009 places at 4x CPU (`standOf`).
        toRealign();
      } else if (row) {
        // Measured in the next delivery, as a pointer's aim is.
        readSoon("pointer", () => {
          const box = boxOf(row);
          return () => {
            if (row.matches(selector)) {
              placeGhost(row, box);
            }
          };
        });
      } else {
        // A highlight moving from one row to the next can clear the old
        // row a task before it marks the new one: wait a frame before
        // taking the ghost away, so it glides instead of blinking.
        pendingHide = requestAnimationFrame(() => {
          if (!container.querySelector(selector)) {
            placeGhost(null, undefined);
          }
        });
      }
    };
    const watch = new MutationObserver((records) => {
      // A row the layers stand on, taken out (a virtual list scrolling it
      // away), is let go of here, in the task that took it out (`watchRows`).
      watchRows();
      // Rows that came, went or changed: their grounds are read again.
      watchBases();
      // A row moved without a size of its own changing: a list's padding, or
      // a virtual list's rows placed by their inline style (virtua's `top`).
      // The layers follow, without a glide, in the next frame.
      if (records.some((record) => record.attributeName === "style")) {
        toRealign();
      }
      // A row under the ghost can come to cover it (a tab chosen under
      // the pointer), or stop covering it.
      if (covered && ghostRow) {
        showOrCover();
      }
      if (hovered) {
        aimHovered(hovered);
      }
      // The pill follows in the next frame's delivery, on the layout that
      // frame has just done. Placed from here, in the microtask after the
      // change that moved the selection (a tab switch showing another
      // conversation), measuring the row laid the whole page out a second
      // time before the change could paint; measured in the frame's
      // callbacks, it laid out whatever the updates since the last frame
      // had changed, which on a page at rest is every hub message's. A list
      // with no selection has no pill to aim.
      if (selected) {
        pillAim.readNext();
      }
    });
    /** The pill to the selected row, read in a delivery (`readNext`). */
    const pillAim = frameObserver(null, {
      inside: () => {
        if (unseen()) {
          return;
        }
        const at = selectedPill();
        return () => {
          if (!skipped) {
            placePill(true, at);
          }
        };
      },
    });
    watch.observe(container, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: [
        "aria-current",
        "aria-pressed",
        "aria-selected",
        "aria-checked",
        "data-state",
        "data-active",
        "data-highlighted",
        "data-selected",
        "style",
      ],
    });
    // A resize moves every row at once (heard on the frame line, as wide as
    // the list): the layers follow without a glide,
    // on the next frame, so placing them (which can toggle a scrollbar on a
    // scrolling list) never resizes the list inside its own observer.
    // Its first report places the pill, inside the delivery: the frame the
    // list mounts in has laid it out and not painted, so the selected row is
    // read there at no layout of its own and the pill is in that frame's
    // paint. The pill is an absolute layer under the rows: placing it
    // resizes nothing an observer watches.
    const sizes = frameObserver(() => onResize(), {
      // Read with every site's reads, placed after them (frameObserver).
      first: () => {
        if (unseen()) {
          return;
        }
        const pillRead = selectedPill();
        return () => {
          if (!skipped) {
            placePill(false, pillRead);
          }
        };
      },
    });
    const onResize = () => {
      forgetScroll();
      if (unseen()) {
        return;
      }
      pillRow = null;
      pillBox = null;
      syncPill(false);
      watchBases();
      const box = ghostRow?.isConnected ? boxOf(ghostRow) : undefined;
      if (box) {
        drawGhost(box, false);
        ghostBox = box;
      }
    };
    sizes.observe(line);
    /**
     * Each layer onto its row's box as it stands now, where that is anywhere
     * else at all (`moved`: a residue under `same`'s half pixel is still a
     * place the layer is not), without a glide. A layer already on its row's
     * box is left as it is, so a glide on its way there runs on. Read in a
     * delivery, on the frame's own layout, and written once every site
     * there has read; a layer whose row changed in between (the pill
     * placed on another row in the same delivery) is left to that row.
     */
    const realign = () => {
      if (unseen()) {
        return;
      }
      const pillOn = pillRow;
      const ghostOn = ghostRow;
      // A layer whose row stands where it did is on it still.
      const pillAt =
        pillOn?.isConnected && !standsStill(pillOn, pillBox)
          ? shownBoxOf(pillOn)
          : undefined;
      const ghostAt =
        ghostOn?.isConnected && !standsStill(ghostOn, ghostBox)
          ? boxOf(ghostOn)
          : undefined;
      return () => {
        if (skipped) {
          return;
        }
        if (pillRow === pillOn && pillAt && pillBox && moved(pillAt, pillBox)) {
          draw(pill, pillAt);
          pillBox = pillAt;
        }
        if (
          ghostRow === ghostOn &&
          ghostAt &&
          ghostBox &&
          moved(ghostAt, ghostBox)
        ) {
          drawGhost(ghostAt, false);
          ghostBox = ghostAt;
        }
      };
    };
    /**
     * The rows the layers stand on, watched beside the list. A row's own box
     * can change while the list keeps its size: a tree's inset, measured
     * after the pill was placed (motion/branch `measureNests`), sets its rows
     * a step in and a step narrower, and a row whose edge is drawn
     * (`data-flip="box"`) travels to that width frame by frame (motion/rows
     * `spanOf`). Nothing else here heard it: placed while the width was on
     * its way, the rail's pill stood at the row's old width for good (198px
     * on a 185px row). A row's first report aims the layers once more too:
     * the box they were measured at may have moved on before it. A row that
     * has left the page is let go of, though a layer still names it until
     * its next aim, and observed again if it comes back: held, a row a
     * virtual list takes out in the flush after a delivery reports
     * shallower than that delivery reached, and the page reports a
     * ResizeObserver loop (frame-observer).
     */
    /**
     * Each row's ground under it (`bases`): its `--control-ground` on its
     * box and corners, at its opacity. Read in a delivery, on the layout the
     * frame has just done, as a row reports a size of its own, the list
     * resizes or settles, or its rows change, and written once every site
     * there has read. A row of a list nested in this one is that list's.
     */
    const baseEls: HTMLElement[] = [];
    const baseRows = () =>
      [...container.querySelectorAll<HTMLElement>(rows)].filter(
        (row) => row.closest("[data-highlight]") === container
      );
    const readBases = () => {
      if (unseen()) {
        return;
      }
      const grounds = baseRows().map((row) => {
        const box = shownBoxOf(row);
        if (!box) {
          return null;
        }
        const style = getComputedStyle(row);
        return {
          box,
          fill: style.getPropertyValue("--control-ground").trim(),
          opacity: style.opacity,
        };
      });
      return () => {
        if (skipped) {
          return;
        }
        while (baseEls.length < grounds.length) {
          const el = document.createElement("span");
          el.dataset.slot = "highlight-base";
          baseHost.append(el);
          baseEls.push(el);
        }
        for (const el of baseEls.splice(grounds.length)) {
          el.remove();
        }
        grounds.forEach((ground, at) => {
          const el = baseEls[at];
          if (!el) {
            return;
          }
          if (!ground) {
            el.style.opacity = "0";
            return;
          }
          const shape = shapeStyle(ground.box);
          el.style.translate = placeStyle(ground.box).translate;
          el.style.width = shape.width;
          el.style.height = shape.height;
          el.style.borderRadius = shape.borderRadius;
          el.style.backgroundColor = ground.fill || "transparent";
          el.style.opacity = ground.opacity;
        });
      };
    };
    const baseWatch = frameObserver(null, { inside: readBases });
    /** The rows whose grounds are drawn, each watched for its own size. */
    const baseWatched = new Set<Element>();
    watchBases = () => {
      if (!bases) {
        return;
      }
      const now = new Set<Element>(baseRows());
      for (const row of baseWatched) {
        if (!now.has(row)) {
          baseWatch.unobserve(row);
          baseWatched.delete(row);
        }
      }
      for (const row of now) {
        if (!baseWatched.has(row)) {
          baseWatched.add(row);
          baseWatch.observe(row, { box: "border-box" });
        }
      }
      baseWatch.readNext();
    };
    watchBases();
    const watchedRows = new Set<Element>();
    // A watched row's report, and a move heard without one, aim the layers
    // in a delivery, on the layout the frame has just done.
    const rowWatch = frameObserver(null, { inside: realign });
    const toRealign = () => {
      rowWatch.readNext();
      watchBases();
    };
    watchRows = () => {
      for (const row of watchedRows) {
        if ((row !== pillRow && row !== ghostRow) || !row.isConnected) {
          rowWatch.unobserve(row);
          watchedRows.delete(row);
        }
      }
      for (const row of [pillRow, ghostRow]) {
        if (row?.isConnected && !watchedRows.has(row)) {
          watchedRows.add(row);
          rowWatch.observe(row, { box: "border-box" });
        }
      }
    };
    watchRows();
    // An ancestor that moves the list (a popover scaling in, a sheet sliding
    // up on `sheet-in`) leaves a residue in what was measured mid-move: a
    // row's edges are put on the device-pixel grid where it is drawn, and a
    // move is no resize, so nothing measured them again. The rail's pill in
    // a tablet's sheet stood 0.37px off its row. Once an ancestor's
    // transition or animation ends, whatever it moved, the layers are aimed
    // again at where their rows stand.
    const settled = (event: Event) => {
      const { target } = event;
      if (
        target instanceof Element &&
        target !== container &&
        target.contains(container)
      ) {
        toRealign();
      }
    };
    for (const type of SETTLES) {
      document.addEventListener(type, settled, true);
    }
    // A picture in the list that loads takes its own height then, moving
    // the rows under it without resizing them or the list's width, and no
    // style or child changes: a reply's Pick of pictures, answered, kept
    // its pill on the row's place before its pictures came in. `load` does
    // not bubble; it is heard on the way down.
    container.addEventListener("load", toRealign, true);
    /**
     * A move on the Web Animations API sends none of those events: a Svelte
     * transition (an `in:` or `out:` scaling the list), on the list itself
     * or round it. Placed while one runs, the layers keep its residue (the
     * Project select's ghost, its row's edges on the device-pixel grid of a
     * list still scaling, drew another antialiasing on each walk of
     * usage/project-pick-many). Each placement waits on every animation then
     * running on the list or round it, and once it finishes the layers are
     * aimed again at where their rows stand. Asked in the next delivery,
     * whose style is the frame's own: asked where the layer was placed,
     * after its writes, `getAnimations` styled the page again there.
     */
    const awaited = new WeakSet<Animation>();
    const afterMoves = () =>
      readSoon("moves", () => {
        for (let at: Element | null = container; at; at = at.parentElement) {
          for (const run of at.getAnimations()) {
            if (run.playState !== "finished" && !awaited.has(run)) {
              awaited.add(run);
              run.finished.then(toRealign, () => undefined);
            }
          }
        }
      });
    // A list an ancestor skips (the home board put away under a
    // conversation) has no layout to measure, and measuring it would lay it
    // out: the layers wait, and are placed afresh, without a glide, the
    // frame it is rendered again. A list laid out and unseen (the phone's
    // sidebar resting in its closed sheet) is measured as it stands, so its
    // pill is on its row the frame the sheet is first seen.
    const watching = watchRendered(
      line,
      (on) => {
        skipped = !on;
        onResize();
        // Rendered again, a ghost the rows drive stands on the row that
        // carries the mark now, shown as in a list just built: a mark
        // given while the list was skipped (a kept menu's first row, chosen
        // as it was built away) was never drawn, and the row stood as the
        // ghost's, so the next change on it showed nothing.
        if (on && hovered) {
          ghostRow?.removeAttribute("data-ghosted");
          ghostRow = null;
          ghostBox = null;
          aimHovered(hovered);
        }
      },
      { seen: false }
    );

    // A list that measures its rows moves the layers each time it does: the
    // ghost glides to the row under the pointer now (or its own row, or
    // away if its row has gone), and the pill onto the selected row. Read
    // here, in the update that moved them, so the layers move in the frame
    // the rows do: the list measured them on that frame's layout. A ghost
    // not shown has nothing to move: the pointer's own aim places it, read
    // on the delivery's layout (`onMove`), and a row the move brings under
    // a pointer standing still is the browser's next `pointerover`
    // (`settle`). Hit-tested here instead, a list mounting under a resting
    // pointer laid the whole page out in the middle of its first render
    // (twice on the session screen, 145ms at 4x CPU).
    if (laidOut) {
      $effect(() => {
        laidOut();
        untrack(() => {
          forgetScroll();
          if (ghostRow && pointer && !hovered) {
            waits += 1;
            showGhost(nearest(pointer.x, pointer.y));
          } else if (ghostRow) {
            showGhost(ghostRow.isConnected ? ghostRow : null);
          }
          syncPill(true);
        });
      });
    }

    return () => {
      forgetScroll();
      cancelAnimationFrame(pendingHide);
      pillAim.disconnect();
      readSite.disconnect();
      waits += 1;
      followed += 1;
      container.removeEventListener("pointermove", onPointer);
      container.removeEventListener("pointerover", onOver);
      container.removeEventListener("pointerleave", onLeave);
      container.removeEventListener("wheel", onInput, { capture: true });
      container.removeEventListener("touchmove", onInput, { capture: true });
      container.removeEventListener("keydown", onInput, { capture: true });
      container.removeEventListener("scroll", onScroll, { capture: true });
      for (const type of SETTLES) {
        document.removeEventListener(type, settled, true);
      }
      container.removeEventListener("load", toRealign, true);
      rowWatch.disconnect();
      baseWatch.disconnect();
      baseHost.remove();
      keepLayers.disconnect();
      watch.disconnect();
      sizes.disconnect();
      watching.stop();
      ghostRow?.removeAttribute("data-ghosted");
      line.remove();
      for (const one of [ghost, trail, pill]) {
        for (const run of one.run?.anims ?? []) {
          run.cancel();
        }
        one.el.remove();
      }
      delete container.dataset.highlight;
      container.removeAttribute("data-ghost-shown");
    };
  };
}
