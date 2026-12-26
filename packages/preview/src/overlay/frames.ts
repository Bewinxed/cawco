/**
 * Same-origin child frames, as Comment mode reaches into them (Projects spec
 * §5.7): a page whose content stands in a frame of its own origin (a dev
 * server's app hosting its routes in an `<iframe>`) is pointed at element by
 * element, not as one frame. The overlay runs in the top document; every
 * frame's document is read from here, recursively, and its boxes mapped to
 * the top viewport through each frame's content box: its offset, and the
 * scale it is drawn at (a frame shown smaller than its own size, by a
 * transform on it or on what holds it).
 *
 * A frame of another origin cannot be read (the browser's same-origin
 * policy): it stays one element, named by its origin.
 */

import { drawnBy, MutationWatch, observersOf } from "@cawco/core/realm";
import { hitIn } from "./top-layer";
import { allIn, watchTrees } from "./trees";

const FRAME_TAGS = new Set(["iframe", "frame"]);

export type FrameElement = HTMLIFrameElement | HTMLFrameElement;

export const isFrame = (el: Element | null): el is FrameElement =>
  !!el && FRAME_TAGS.has(el.localName);

/** The frames in `doc`. */
export const framesIn = (doc: Document): FrameElement[] =>
  allIn<FrameElement>(doc, "iframe, frame");

/** Whether `nodes` hold an element. */
const holdsElement = (nodes: NodeList): boolean => {
  for (const { nodeType } of nodes) {
    if (nodeType === Node.ELEMENT_NODE) {
      return true;
    }
  }
  return false;
};

/** The windows of every same-origin frame inside `doc`, at any depth. */
export function frameWindows(doc: Document): Window[] {
  return framesIn(doc).flatMap((frame) => {
    const inner = frameDocument(frame);
    return inner?.defaultView
      ? [inner.defaultView, ...frameWindows(inner)]
      : [];
  });
}

/**
 * Whether the address a frame was given is of its document's origin: none
 * (about:blank), `srcdoc`, `about:` and `javascript:` inherit it; a `data:`
 * address is an origin of its own. Decided without touching the frame's
 * document: WebKit says every reach into another origin's frame on the
 * console as an error ("Blocked a frame with origin …"), caught or not.
 */
const ownOrigin = (frame: FrameElement): boolean => {
  const src = frame.getAttribute("src");
  if (frame.hasAttribute("srcdoc") || !src) {
    return true;
  }
  try {
    const url = new URL(src, frame.ownerDocument.baseURI);
    return (
      url.protocol === "about:" ||
      url.protocol === "javascript:" ||
      url.origin === (frame.ownerDocument.defaultView ?? window).origin
    );
  } catch {
    return false;
  }
};

/** A frame's document when it is of this origin; null for another origin's. */
export const frameDocument = (frame: FrameElement): Document | null => {
  if (!ownOrigin(frame)) {
    return null;
  }
  try {
    return frame.contentDocument;
  } catch {
    return null;
  }
};

/**
 * Whether a same-origin frame's document is still on its way: the browser's
 * first empty document before its own loads, or one still parsing.
 */
export const frameLoading = (frame: FrameElement): boolean => {
  const doc = frameDocument(frame);
  if (!doc) {
    return false;
  }
  const src = frame.getAttribute("src");
  return (
    doc.readyState === "loading" ||
    (doc.URL === "about:blank" && !!src && src !== "about:blank")
  );
};

/** The origin a frame of another origin shows, as its hover label names it. */
export const frameOrigin = (frame: FrameElement): string => {
  try {
    return new URL(frame.src, frame.ownerDocument.baseURI).origin;
  } catch {
    return "another origin";
  }
};

/**
 * A frame's viewport in its own document's viewport: where it starts, inside
 * its border and padding, its size there, and the scale its document is drawn
 * at, its drawn box over its layout box (a transform on the frame or on what
 * holds it; 1 where nothing scales it).
 */
export const contentBox = (frame: FrameElement) => {
  const r = frame.getBoundingClientRect();
  const sx = frame.offsetWidth > 0 ? r.width / frame.offsetWidth : 1;
  const sy = frame.offsetHeight > 0 ? r.height / frame.offsetHeight : 1;
  const style = (frame.ownerDocument.defaultView ?? window).getComputedStyle(
    frame
  );
  const left = Number.parseFloat(style.paddingLeft) || 0;
  const top = Number.parseFloat(style.paddingTop) || 0;
  const w =
    frame.clientWidth - left - (Number.parseFloat(style.paddingRight) || 0);
  const h =
    frame.clientHeight - top - (Number.parseFloat(style.paddingBottom) || 0);
  return {
    x: r.left + (frame.clientLeft + left) * sx,
    y: r.top + (frame.clientTop + top) * sy,
    w: w * sx,
    h: h * sy,
    sx,
    sy,
  };
};

/**
 * `over`, a box of the overlay's own, laid over `frame`'s content box: beside
 * the frame in what holds it, so it moves and scrolls with it. False, and
 * `over` taken off, once the frame is out of its page.
 */
export const layOver = (frame: FrameElement, over: HTMLElement): boolean => {
  const holder = frame.parentElement;
  if (!(frame.isConnected && holder)) {
    over.remove();
    return false;
  }
  if (over.parentElement !== holder) {
    holder.append(over);
  }
  const box = contentBox(frame);
  const width = `${box.w / box.sx}px`;
  const height = `${box.h / box.sy}px`;
  if (over.style.width !== width) {
    over.style.width = width;
  }
  if (over.style.height !== height) {
    over.style.height = height;
  }
  // Moved by what it lacks: whatever positions it, it stands over the box.
  const now = over.getBoundingClientRect();
  const dx = (box.x - now.x) / box.sx;
  const dy = (box.y - now.y) / box.sy;
  if (Math.abs(dx) > 0.01) {
    over.style.left = `${(Number.parseFloat(over.style.left) || 0) + dx}px`;
  }
  if (Math.abs(dy) > 0.01) {
    over.style.top = `${(Number.parseFloat(over.style.top) || 0) + dy}px`;
  }
  return true;
};

/**
 * How a frame's document maps to the top viewport: a point `p` of its
 * viewport stands at `x + p * sx` (and `y + p * sy`) in the top one.
 */
export interface Mapping {
  sx: number;
  sy: number;
  x: number;
  y: number;
}

const TOP: Mapping = { x: 0, y: 0, sx: 1, sy: 1 };

/** `box`, in the viewport `to` maps, in the top viewport. */
export const mapped = (to: Mapping, box: DOMRect): DOMRect =>
  new DOMRect(
    to.x + box.x * to.sx,
    to.y + box.y * to.sy,
    box.width * to.sx,
    box.height * to.sy
  );

/** The mapping of `frame`'s document, `frame` standing in the document `to` maps. */
export const into = (to: Mapping, frame: FrameElement): Mapping => {
  const box = contentBox(frame);
  return {
    x: to.x + box.x * to.sx,
    y: to.y + box.y * to.sy,
    sx: to.sx * box.sx,
    sy: to.sy * box.sy,
  };
};

/** The frames `el` stands in, outermost first; none for the top document's own. */
export const framesOf = (el: Node): FrameElement[] => {
  const chain: FrameElement[] = [];
  let view = (el.ownerDocument ?? (el as Document)).defaultView;
  while (view && view !== window) {
    let frame: Element | null = null;
    try {
      frame = view.frameElement;
    } catch {
      frame = null;
    }
    if (!isFrame(frame)) {
      break;
    }
    chain.unshift(frame);
    view = frame.ownerDocument.defaultView;
  }
  return chain;
};

/** A box in page or viewport px. */
export interface Box {
  h: number;
  w: number;
  x: number;
  y: number;
}

/** `el`'s box in the top page, px, through any frames it stands in. */
export const pageBox = (el: Element): Box => {
  const r = rectOf(el);
  return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height };
};

/** `box` grown by `by` px on every side (shrunk, for a negative `by`). */
export const grow = (box: Box, by: number): Box => ({
  x: box.x - by,
  y: box.y - by,
  w: box.w + 2 * by,
  h: box.h + 2 * by,
});

/** Whether two boxes overlap. */
export const meets = (a: Box, b: Box): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** The mapping of the document `node` stands in. */
export const mappingOf = (node: Node): Mapping =>
  framesOf(node).reduce(into, TOP);

/** `box`, a box in the viewport of the document `node` stands in, in the top viewport: moved and scaled by each frame that document stands in. */
export const inTop = (node: Node, box: DOMRect): DOMRect =>
  mapped(mappingOf(node), box);

/** `el`'s box in the top viewport: its own, moved and scaled by each frame it stands in. */
export const rectOf = (el: Element): DOMRect =>
  inTop(el, el.getBoundingClientRect());

/** Displays whose box an `overflow` never clips to. */
const UNCLIPPED = new Set(["inline", "contents", "none"]);

/**
 * The boxes in `el`'s own document's viewport that clip it: each ancestor's
 * padding box whose `overflow` is not visible (a scroll container, a
 * transcript, a pane; overflow hidden or clip), up to the first fixed one,
 * which stands in the viewport, not in them. The root's overflow is the
 * viewport's, and so is the body's while the root's is visible.
 */
const clipsIn = (el: Element, own = false): DOMRect[] => {
  const doc = el.ownerDocument;
  const view = doc.defaultView ?? window;
  const root = doc.documentElement;
  const clips = (of: CSSStyleDeclaration) =>
    !UNCLIPPED.has(of.display) &&
    (of.overflowX !== "visible" || of.overflowY !== "visible");
  const bodyIsViewport = !clips(view.getComputedStyle(root));
  const boxes: DOMRect[] = [];
  let style = view.getComputedStyle(el);
  for (
    let up = own ? el : drawnBy(el);
    up && up !== root && (up === el || style.position !== "fixed");
    up = drawnBy(up)
  ) {
    style = view.getComputedStyle(up);
    if (!(up === doc.body && bodyIsViewport) && clips(style)) {
      const r = up.getBoundingClientRect();
      boxes.push(
        new DOMRect(
          r.left + up.clientLeft,
          r.top + up.clientTop,
          up.clientWidth,
          up.clientHeight
        )
      );
    }
  }
  return boxes;
};

/**
 * The part of the top viewport where a mark on `el` may be seen: each
 * frame's viewport and each box clipping it in its own document (an inner
 * scroll container), mapped to the top one, intersected; with `own`, `el`'s
 * own box too (a mark on what `el` itself scrolls). Null for an element of the
 * top document nothing clips, which the whole page shows.
 */
export const clipOf = (el: Element, own = false): DOMRect | null => {
  const boxes: DOMRect[] = [];
  let to = TOP;
  for (const frame of framesOf(el)) {
    boxes.push(...clipsIn(frame).map((clip) => mapped(to, clip)));
    const box = contentBox(frame);
    boxes.push(mapped(to, new DOMRect(box.x, box.y, box.w, box.h)));
    to = into(to, frame);
  }
  boxes.push(...clipsIn(el, own).map((clip) => mapped(to, clip)));
  if (boxes.length === 0) {
    return null;
  }
  let left = Number.NEGATIVE_INFINITY;
  let top = Number.NEGATIVE_INFINITY;
  let right = Number.POSITIVE_INFINITY;
  let bottom = Number.POSITIVE_INFINITY;
  for (const box of boxes) {
    left = Math.max(left, box.left);
    top = Math.max(top, box.top);
    right = Math.min(right, box.right);
    bottom = Math.min(bottom, box.bottom);
  }
  return new DOMRect(
    left,
    top,
    Math.max(0, right - left),
    Math.max(0, bottom - top)
  );
};

/**
 * Each top-document element's computed `position` as last read. A scroll
 * changes no element's style, so what the page's scroll asks of it on every
 * frame (the marks on what stays in view) is read once
 * per element and kept until the page's style may have changed:
 * {@link forgetPositions}.
 */
let positions = new WeakMap<Element, string>();

/** `el`'s computed `position`, `el` of the top document, read once while the page's style stands ({@link positions}). */
export const positionOf = (el: Element): string => {
  let position = positions.get(el);
  if (position === undefined) {
    ({ position } = getComputedStyle(el));
    positions.set(el, position);
  }
  return position;
};

/** Every kept {@link positionOf} let go: an attribute, an element or a stylesheet changed, or the viewport's size. */
export const forgetPositions = () => {
  positions = new WeakMap();
};

/** Whether `el`, of the top document, stands where the page's scroll leaves it: fixed or sticky. */
export const pinnedToView = (el: Element): boolean => {
  const position = positionOf(el);
  return position === "fixed" || position === "sticky";
};

/**
 * Whether the top page's scroll leaves `el` where it stands in the viewport
 * while it carries the marks' layers on: it, or what holds it in the top
 * document (its outermost frame's), is fixed or sticky. A frame's own fixed
 * box moves with the frame.
 */
export const staysInView = (el: Element): boolean => {
  for (let at: Element | null = framesOf(el)[0] ?? el; at; at = drawnBy(at)) {
    if (pinnedToView(at)) {
      return true;
    }
  }
  return false;
};

/**
 * The deepest element at the top viewport's `x`, `y`, starting from `hit`
 * (the top document's own): into each same-origin frame it lands on, the
 * point moved and scaled into that frame's viewport. A frame of another origin, or one
 * whose point lands on nothing, is the element.
 */
export const deepElementAt = (
  hit: Element | null,
  x: number,
  y: number
): Element | null => {
  let el = hit;
  let px = x;
  let py = y;
  while (isFrame(el)) {
    const doc = frameDocument(el);
    if (!doc) {
      return el;
    }
    const box = contentBox(el);
    px = (px - box.x) / box.sx;
    py = (py - box.y) / box.sy;
    const inner = hitIn(doc, px, py);
    if (!inner || inner.closest("cawco-overlay")) {
      return el;
    }
    el = inner;
  }
  return el;
};

/** `doc`'s own window, its observers' constructors among its globals; null for a document with no window. */
const windowOf = (doc: Document) =>
  doc.defaultView as (Window & typeof globalThis) | null;

/** Each document's ResizeObserver, by what it calls. */
const sizeObservers = new WeakMap<Document, Map<() => void, ResizeObserver>>();

/**
 * A ResizeObserver of `doc`'s own window calling `changed`, one per
 * document and caller: an element in a frame (an ink group's anchor) is
 * observed from its own window, never the top one. Null for a document
 * with no window.
 */
export function sizesIn(
  doc: Document,
  changed: () => void
): ResizeObserver | null {
  const view = windowOf(doc);
  if (!view) {
    return null;
  }
  const own = sizeObservers.get(doc) ?? new Map<() => void, ResizeObserver>();
  sizeObservers.set(doc, own);
  const known = own.get(changed);
  if (known) {
    return known;
  }
  const made = new (observersOf(view).ResizeObserver)(() => changed());
  own.set(changed, made);
  return made;
}

/** Each document's IntersectionObserver, by what it calls. */
const seenObservers = new WeakMap<
  Document,
  Map<() => void, IntersectionObserver>
>();

/**
 * An IntersectionObserver of `doc`'s own window calling `changed` whenever
 * an element it watches comes into its viewport or leaves it, one per
 * document and caller, as {@link sizesIn} is. An element its page stops or
 * starts drawing with no box changing size (a `content-visibility: hidden`
 * section shown or skipped at a size it keeps) changes whether it
 * intersects, where a ResizeObserver hears nothing; one off screen is heard
 * as it scrolls in. Null for a document with no window.
 */
export function seenIn(
  doc: Document,
  changed: () => void
): IntersectionObserver | null {
  const view = windowOf(doc);
  if (!view) {
    return null;
  }
  const own =
    seenObservers.get(doc) ?? new Map<() => void, IntersectionObserver>();
  seenObservers.set(doc, own);
  const known = own.get(changed);
  if (known) {
    return known;
  }
  const made = new (observersOf(view).IntersectionObserver)(() => changed());
  own.set(changed, made);
  return made;
}

/**
 * Calls `scrolled` whenever a same-origin frame's document scrolls, and
 * `changed` whenever it resizes, goes back or forward, ends a transition or an animation, or loads
 * something (an image, its fonts, the frame itself on a navigation, a frame
 * added later), at any depth: the marks standing in it are placed again.
 * The top document's own scroll and size are the overlay's, and so is every
 * document's content changing (ink.ts). A frame's root is never observed
 * for its size: observed from either window, Chrome skipped its report on
 * every frame at rest ("ResizeObserver loop completed with undelivered
 * notifications", 60 a second, the probe's b2), and a document with no root
 * yet (a navigation before its first bytes, `document.open()`) threw
 * "parameter 1 is not of type 'Element'". `each` is handed every window as it
 * comes: this one, and each such frame's, whose overlay stood down (overlay.ts).
 */
export function watchFrames(
  changed: () => void,
  scrolled: () => void,
  each: (view: Window) => void
): void {
  const docs = new WeakSet<Document>();
  const frames = new WeakSet<Element>();

  const watchFrame = (frame: FrameElement) => {
    if (!frames.has(frame)) {
      frames.add(frame);
      frame.addEventListener("load", () => {
        const doc = frameDocument(frame);
        if (doc) {
          watchDoc(doc);
        }
        changed();
      });
    }
    const doc = frameDocument(frame);
    if (doc) {
      watchDoc(doc);
    }
  };

  function watchDoc(doc: Document) {
    for (const frame of framesIn(doc)) {
      watchFrame(frame);
    }
    const view = doc.defaultView;
    if (docs.has(doc)) {
      return;
    }
    docs.add(doc);
    if (view) {
      each(view);
    }
    if (doc !== document && view) {
      view.addEventListener("scroll", scrolled, {
        capture: true,
        passive: true,
      });
      view.addEventListener("resize", changed);
      // Its history moving it in place; its pushes are told through its mark (boot.ts).
      view.addEventListener("popstate", changed);
      view.addEventListener("hashchange", changed);
      // A transition or an animation in it ended: what it moved stands where it ends.
      view.addEventListener("transitionend", changed, { capture: true });
      view.addEventListener("animationend", changed, { capture: true });
      // Something in it loaded (an image, a frame's page) or its fonts did: what that pushed stands where it is now.
      view.addEventListener("load", changed, { capture: true });
      doc.fonts?.addEventListener("loadingdone", changed);
    }
    // A frame added after load (a route that mounts one) is watched as it comes. The document is asked for its frames, once a batch that puts an element in: a dashboard's hydration is one of 17,401 nodes, and each asked for the frames in it was 7 to 15 ms of a task in WebKit, the document 0.1.
    const comes = new MutationWatch((records) => {
      if (
        records.some(({ addedNodes }) => holdsElement(addedNodes)) &&
        framesIn(doc).some((frame) => !frames.has(frame))
      ) {
        watchDoc(doc);
        changed();
      }
    });
    watchTrees(comes, doc, { childList: true, subtree: true });
  }

  watchDoc(document);
}
