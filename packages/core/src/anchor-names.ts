/**
 * A box that stands on an element of a page stands there by CSS anchor
 * positioning, never at a box measured once: the element takes the box's
 * name (`anchor-name`) and the box's edges are the element's (`anchor()` or
 * `position-area` on its default anchor, `position-anchor`), so the browser
 * lays the box out with the element through every picture and font that
 * loads, every resize and every scroll, the window's and a scroller's of the
 * page's own (css-anchor-position-1 §3.3: a box "compensating for scroll"
 * moves with its default anchor). Two kinds of box stand so: the preview
 * overlay's (a change's ring, overlay/changes.ts; the One Target, page.ts;
 * a row of pins' pills, pins.ts, in the page's document or a same-origin
 * frame's) and the dashboard kit's floating layers (a popover, a menu, a
 * select, a tooltip, a hanging card: components/ui/anchored.svelte.ts).
 *
 * A name is given inline, after the element's own names, and every box's
 * name on one element is held here, so two boxes on it never write over
 * each other. When the page writes the element's style again (a morph, its
 * framework), the names are given back at once; when the last box leaves
 * it, the element has its own `anchor-name` back, and a style attribute it
 * never had goes with it.
 *
 * A box that anchors here is `position: fixed`, so its containing block is
 * the viewport, which holds every element it can anchor to. Absolute, in a
 * layer of its own, the layer would be its containing block with no element
 * of the page inside it ("acceptable anchor element"); and Chromium moved an
 * absolute box with the window's scroll, not with a fixed element it stood
 * on, and Firefox took no fixed element as its anchor.
 *
 * A name is the document's (a tree-scoped name), and so is the rule that
 * reads it: a box in a shadow root takes it through a rule of the
 * document's on its part (`::part`), never through its own sheet, which
 * Chromium, WebKit and Firefox all leave unanchored. Given its
 * `position-anchor` so, it may stand by its own sheet's `anchor()`. The
 * shadow root is one of the document's own elements': through a second one
 * (`exportparts`), Firefox 162 leaves the box unanchored.
 */

/** An element that takes an inline style: what a box can anchor to. */
export type Anchorable = Element & ElementCSSInlineStyle;

/** The namespaces whose elements take an inline style: HTML's, SVG's and MathML's. */
const STYLED = new Set([
  "http://www.w3.org/1999/xhtml",
  "http://www.w3.org/2000/svg",
  "http://www.w3.org/1998/Math/MathML",
]);

/**
 * Whether `el` is an element of `doc` that takes an inline style: what a box
 * of `doc`'s can anchor to. A name is its document's, so a box anchors only
 * in its own document: one of this page's never to a same-origin frame's
 * element; the pins put a frame's pills in that frame's document (pins.ts).
 * Judged by its namespace, never by `instanceof`: Chromium gives a frame's
 * element a wrapper of whichever window's realm reached it first, so it is
 * an instance of the page's classes on one load and the frame's on another.
 */
export const anchorable = (
  el: Element | null,
  doc: Document = document
): el is Anchorable =>
  !!el &&
  el.ownerDocument === doc &&
  STYLED.has(el.namespaceURI ?? "") &&
  "style" in el;

/** Names made since the page loaded: each box's is the next. */
let made = 0;

/**
 * A name no other box has: each kind of box names its own (`kind`), so the
 * overlay's and the kit's never meet on a page that holds both.
 */
export function anchorName(kind = "cawco-anchor"): string {
  made += 1;
  return `--${kind}-${made}`;
}

/** The declarations that stand a fixed box on anchor `name`, its edges `out` px beyond the element's. */
export const onAnchor = (name: string, out = 0): string =>
  `position:fixed;position-anchor:${name};top:calc(anchor(top) - ${out}px);right:calc(anchor(right) - ${out}px);bottom:calc(anchor(bottom) - ${out}px);left:calc(anchor(left) - ${out}px)`;

/** A list of anchor names, as `anchor-name` computes one, between its names. */
const NAME_LIST = /\s*,\s*/u;

/** An element boxes stand on: what it had before them, the names it has of its own, the boxes', and the value it was last given. */
interface Hold {
  /** Whether it had a style attribute before. */
  attribute: boolean;
  given: string;
  /** Its own inline `anchor-name` before. */
  inline: string;
  names: Set<string>;
  own: string[];
}

const held = new Map<Anchorable, Hold>();

/** `el`'s `anchor-name` written: its own names, then its boxes'. */
function give(el: Anchorable, hold: Hold) {
  el.style.setProperty("anchor-name", [...hold.own, ...hold.names].join(", "));
  hold.given = el.style.getPropertyValue("anchor-name");
}

/**
 * The page wrote the element's style again: its boxes' names are given back
 * at once. Made on the first hold, in the browser: this module is loaded by
 * the server's render too, which has no MutationObserver.
 */
let restyled: MutationObserver | undefined;
function restyledWatch(): MutationObserver {
  if (!restyled) {
    restyled = new MutationObserver((records) => {
      for (const { target } of records) {
        const el = target as Anchorable;
        const hold = held.get(el);
        if (hold && el.style.getPropertyValue("anchor-name") !== hold.given) {
          give(el, hold);
        }
      }
    });
  }
  return restyled;
}

/** `el`'s own anchor names, as its style computes them. */
function ownNamesOf(el: Anchorable): string[] {
  const own = getComputedStyle(el).getPropertyValue("anchor-name").trim();
  return own === "" || own === "none" ? [] : own.split(NAME_LIST);
}

/** Own names read ahead of `nameOn` ({@link readOwnNames}), each taken by the naming it was read for. */
const readAhead = new WeakMap<Anchorable, string[]>();

/**
 * `el`'s own anchor names read now, for the `nameOn` that follows to take
 * without reading. A site that names its anchors among other writes (a
 * kit layer, placed inside a ResizeObserver delivery) reads them with its
 * other reads, on the layout the frame has just done: read in `nameOn`,
 * after the writes before it, each naming laid the page out again (the
 * design board's open layers: ten in one delivery, 66ms at 1x). An element
 * boxes already stand on keeps the names it was first read with.
 */
export function readOwnNames(el: Anchorable): void {
  if (!held.has(el)) {
    readAhead.set(el, ownNamesOf(el));
  }
}

/** The box named `name` stands on `el`. */
export function nameOn(el: Anchorable, name: string): void {
  let hold = held.get(el);
  if (!hold) {
    const own = readAhead.get(el) ?? ownNamesOf(el);
    readAhead.delete(el);
    hold = {
      attribute: el.hasAttribute("style"),
      given: "",
      inline: el.style.getPropertyValue("anchor-name"),
      names: new Set(),
      own,
    };
    held.set(el, hold);
    restyledWatch().observe(el, {
      attributes: true,
      attributeFilter: ["style"],
    });
  }
  hold.names.add(name);
  give(el, hold);
}

/** The box named `name` stands on `el` no more; with none left, `el` is as it was. */
export function nameOff(el: Anchorable, name: string): void {
  const hold = held.get(el);
  if (!hold?.names.delete(name)) {
    return;
  }
  if (hold.names.size > 0) {
    give(el, hold);
    return;
  }
  held.delete(el);
  if (hold.inline) {
    el.style.setProperty("anchor-name", hold.inline);
  } else {
    el.style.removeProperty("anchor-name");
  }
  if (!hold.attribute && el.getAttribute("style") === "") {
    el.removeAttribute("style");
  }
}

/** Whether a box on an anchor must be moved by its anchor's transforms, as measured once ({@link needsShifts}). */
let shifting: boolean | null = null;

/**
 * Whether this browser lays a box on its anchor where the anchor is laid
 * out before its transforms (Firefox, Safari 26), so the box must be moved
 * by them, not where they draw it (Chromium, Safari 27). Measured once, in
 * `into` (a layer of the caller's own, so the page hears nothing): a fixed
 * anchor moved 100px by a transform, and a box standing on its left edge.
 *
 * A browser with no anchor positioning (Safari before 26) stands no box on
 * an anchor, so none is moved: its probe, at no anchor, read a shift that
 * meant nothing, and a layer written with it was placed again on every
 * frame (iOS 18.5 Simulator, 2026-12-13: an idle conversation drew 2.4
 * frames a second, each probe in the body restyling the whole page).
 */
function needsShifts(into: Element): boolean {
  if (shifting !== null) {
    return shifting;
  }
  if (!CSS.supports("anchor-name", "--probe")) {
    shifting = false;
    return shifting;
  }
  const doc = into.ownerDocument;
  const name = anchorName();
  const hidden =
    "position:fixed;top:0;left:0;width:10px;height:10px;visibility:hidden;pointer-events:none;margin:0";
  const anchor = doc.createElement("div");
  anchor.style.cssText = `${hidden};transform:translateX(100px);anchor-name:${name}`;
  const box = doc.createElement("div");
  box.style.cssText = `${hidden};position-anchor:${name};left:anchor(left)`;
  into.append(anchor, box);
  shifting =
    Math.abs(
      box.getBoundingClientRect().left - anchor.getBoundingClientRect().left
    ) >= 1;
  anchor.remove();
  box.remove();
  return shifting;
}

/** A point on an anchor's box, as fractions of its width from its left and its height from its top. */
export interface AnchorPoint {
  x: number;
  y: number;
}

/** How far a box must move to stand where its anchor's transforms draw it. */
export interface AnchorShift {
  x: number;
  y: number;
}

/** Where `name` lays its box out: the anchor's box before its transforms. */
const probeStyle = (name: string): string =>
  `all:initial;position:fixed;position-anchor:${name};inset:anchor(inside);visibility:hidden;pointer-events:none`;

/**
 * In a browser whose anchors stand where their element is laid out, not
 * where its transforms draw it ({@link needsShifts}), how far
 * each element's transforms move its `point`: the box standing on it moves
 * by as much. A probe on each name reads where its element is laid out, all
 * in one layout, beside where the element is drawn; every probe is gone
 * again before it returns. Every other browser needs no move, and reads
 * nothing: each shift is zero. `into` holds the probes: a layer of the
 * caller's in the element's document, where the page hears nothing.
 */
export function transformShifts(
  stands: readonly { anchor: Element; name: string; point: AnchorPoint }[],
  into: (anchor: Element) => Element
): AnchorShift[] {
  if (stands.length === 0 || !needsShifts(into(stands[0].anchor))) {
    return stands.map(() => ({ x: 0, y: 0 }));
  }
  const probes = stands.map(({ anchor, name }) => {
    const probe = anchor.ownerDocument.createElement("div");
    probe.style.cssText = probeStyle(name);
    // In a shadow root, the document's rule for the box it stands in for names its anchor.
    probe.part.add(name);
    into(anchor).append(probe);
    return probe;
  });
  const shifts = stands.map(({ anchor, point }, i) => {
    const laid = probes[i].getBoundingClientRect();
    const drawn = anchor.getBoundingClientRect();
    return {
      x: drawn.x + point.x * drawn.width - (laid.x + point.x * laid.width),
      y: drawn.y + point.y * drawn.height - (laid.y + point.y * laid.height),
    };
  });
  for (const probe of probes) {
    probe.remove();
  }
  return shifts;
}

/** A shift as a `translate`, none under half a pixel. */
export const shiftTranslate = ({ x, y }: AnchorShift): string =>
  Math.abs(x) < 0.5 && Math.abs(y) < 0.5 ? "" : `${x}px ${y}px`;

/** Whether a math function round `anchor()` reads its anchor's scrollers unscrolled, as measured once ({@link needsUnscroll}). */
let unscrolling: boolean | null = null;

/**
 * Whether this browser resolves a box's `anchor()` against its default
 * anchor as though every scroller round the anchor stood at its initial
 * scroll, then moves the box by their scroll after layout (Firefox 159,
 * which keeps no remembered scroll offset: Bugzilla 2087555). A plain
 * `anchor()` lands right either way; one inside a math function (a
 * `clamp()` keeping the box in the viewport) is clamped at the unscrolled
 * place, then moved: a seat on a tab scrolled 300px along its strip stood
 * 300px left of the tab, 0px wide. CSS Anchor Positioning 1, "Taking
 * Scroll Into Account", adds the remembered scroll offset to every anchor
 * reference (Chromium, Safari). Measured once, in `into`: an anchor 100px
 * along a scroller scrolled 50px, and a box clamped short of the unscrolled
 * place on it.
 */
function needsUnscroll(into: Element): boolean {
  if (unscrolling !== null) {
    return unscrolling;
  }
  if (!CSS.supports("anchor-name", "--probe")) {
    unscrolling = false;
    return unscrolling;
  }
  const doc = into.ownerDocument;
  const name = anchorName();
  const hidden = "visibility:hidden;pointer-events:none;margin:0";
  const scroller = doc.createElement("div");
  scroller.style.cssText = `all:initial;position:fixed;top:0;left:0;width:10px;height:10px;overflow:hidden;display:block;${hidden}`;
  const anchor = doc.createElement("div");
  anchor.style.cssText = `all:initial;display:block;width:10px;height:10px;margin-left:100px;margin-right:100px;anchor-name:${name}`;
  scroller.append(anchor);
  into.append(scroller);
  scroller.scrollLeft = 50;
  const box = doc.createElement("div");
  box.style.cssText = `all:initial;position:fixed;top:0;width:1px;height:1px;${hidden};position-anchor:${name};left:clamp(-100000px, anchor(left), 60px)`;
  into.append(box);
  unscrolling =
    Math.abs(
      box.getBoundingClientRect().left - anchor.getBoundingClientRect().left
    ) >= 1;
  scroller.remove();
  box.remove();
  return unscrolling;
}

/**
 * In a browser that clamps an anchor at its unscrolled place
 * ({@link needsUnscroll}), how far each anchor's unscrolled place stands
 * from its scrolled one: a box clamped by `clamp(lo, anchor(left), hi)`
 * stands right with its bounds moved by as much (`lo + gap`, `hi + gap`;
 * the far edges' by minus as much). A probe on the anchor's name with no
 * default anchor reads the unscrolled place, which no scroll moves after,
 * beside one on it as its default anchor, which the scroll moves. Every
 * other browser reads nothing: each gap is zero. `into` holds the probes,
 * as for {@link transformShifts}.
 */
export function scrollGaps(
  stands: readonly { anchor: Element; name: string }[],
  into: (anchor: Element) => Element
): AnchorShift[] {
  if (stands.length === 0 || !needsUnscroll(into(stands[0].anchor))) {
    return stands.map(() => ({ x: 0, y: 0 }));
  }
  const probes = stands.map(({ anchor, name }) => {
    const scrolled = anchor.ownerDocument.createElement("div");
    scrolled.style.cssText = probeStyle(name);
    const still = anchor.ownerDocument.createElement("div");
    still.style.cssText = `all:initial;position:fixed;left:anchor(${name} left);top:anchor(${name} top);width:0;height:0;visibility:hidden;pointer-events:none`;
    into(anchor).append(scrolled, still);
    return { scrolled, still };
  });
  const gaps = probes.map(({ scrolled, still }) => {
    const at = scrolled.getBoundingClientRect();
    const was = still.getBoundingClientRect();
    return { x: was.left - at.left, y: was.top - at.top };
  });
  for (const { scrolled, still } of probes) {
    scrolled.remove();
    still.remove();
  }
  return gaps;
}
