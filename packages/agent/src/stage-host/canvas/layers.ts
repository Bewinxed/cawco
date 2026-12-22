/**
 * The floating layers a drawing opens (a popover, a menu, a sheet or a
 * dialog: one its kit portals to its document's body, or places fixed to
 * the viewport in place), and the frame that holds them: a frame is as big
 * as its drawing and every layer its story opened, so the graph draws each
 * layer whole, the way the app shows it. A drawing stands in a width's
 * document (frame-doc.ts) whose viewport is its screen's, so a layer is
 * placed there as the app's window places it, and counts as far as that
 * viewport shows it: one pinned to the screen's foot (a sheet, a toast)
 * grows the frame to the screen's foot and no further.
 *
 * The frame grows by its foot and its end ({@link holdLayers}), never its
 * origin: the drawing keeps its frame's start, so the rings, the guides and
 * Compare, each placed from the frame's start, stand where they stood. Its
 * picture and the room the window lacks for it read the frame so grown
 * (stage.ts); the report's box reads the same reach off a drawing with no
 * frame (ink.ts `drawnBox`, rig.ts). Every box is read in the page's
 * viewport, through the overlay's mapping of each frame (preview overlay
 * frames.ts `rectOf`), and written in the frame's own px.
 */

import {
  childElements,
  isA,
  SizeWatch,
  styleOf,
  viewOf,
} from "@cawco/core/realm";
import { inTop, rectOf } from "@cawco/preview/overlay/frames";

/** What a drawing mounts into: the stage's, a build's and the rig's bodies alike. */
const BODY = ".cawco-frame-body";
/** A width's document's own children of its body, none of them a layer: where its drawings stand, the app's empty page beside it, scripts and styles. */
const PAGE_OWN =
  "#cawco-frame, #cawco-canvas, [data-cawco-probe], script, style, link, template, noscript";

/** How far a frame's layers reach past each of its sides, px, 0 where they stand inside it. */
export interface Reach {
  bottom: number;
  left: number;
  right: number;
  top: number;
}

const NONE: Reach = { top: 0, right: 0, bottom: 0, left: 0 };

/** A box on screen by its edges. */
export interface Edges {
  bottom: number;
  left: number;
  right: number;
  top: number;
}

/** The children a width's document's body held as it opened: the app's own page (its shell's markup, a stand-in for keys it keeps for its life), no layer any story opened. */
const shellOwn = new WeakSet<Element>();

/** Every child document `doc`'s body holds now kept as its own page's ({@link shellOwn}): called as a width's document opens, before any story mounts (frame-doc.ts). */
export function keepShell(doc: Document): void {
  for (const one of childElements(doc.body)) {
    shellOwn.add(one);
  }
}

/**
 * Every floating layer in document `doc`: each child of its body that
 * holds no drawing and is none of the document's own parts, nor the app's
 * page it opened with. A play's `canvas` searches them beside its drawing
 * (stage.ts, rig.ts).
 */
export const layersOnPage = (doc: Document): HTMLElement[] =>
  [...childElements(doc.body)].filter(
    (one): one is HTMLElement =>
      isA(one, "HTMLElement") &&
      !shellOwn.has(one) &&
      !one.matches(PAGE_OWN) &&
      !one.querySelector(BODY)
  );

/**
 * The drawing body whose trigger names `layer` (`aria-controls`, a menu's,
 * a popover's or a dialog's trigger; `aria-describedby`, a tooltip's
 * anchor): null where no element outside it names it.
 */
function triggerBody(layer: HTMLElement): Element | null {
  const ids = [layer, ...layer.querySelectorAll("[id]")]
    .map((one) => one.id)
    .filter(Boolean);
  for (const id of ids) {
    const name = CSS.escape(id);
    for (const trigger of layer.ownerDocument.querySelectorAll(
      `[aria-controls~="${name}"],[aria-describedby~="${name}"]`
    )) {
      if (!layer.contains(trigger)) {
        return trigger.closest(BODY);
      }
    }
  }
  return null;
}

/** What the platform puts in a document's top layer, over every z-index of it: a shown popover and a modal dialog. */
const TOP_LAYER = ":popover-open, :modal";

/**
 * Whether `el` floats over what it stands in: fixed to the window, or shown
 * in its document's top layer (the dashboard kit shows every float of its
 * there in place, kit top-layer.ts), where it stands whatever its position.
 */
const floats = (el: Element): el is HTMLElement =>
  isA(el, "HTMLElement") &&
  (styleOf(el).position === "fixed" || el.matches(TOP_LAYER));

/** Whether `el` stands in its document's top layer, whose box escapes every ancestor's clip. */
export const inTopLayer = (el: Element): boolean => el.matches(TOP_LAYER);

/** The floats under `root` (itself left out): each outermost one, and with `nested`, each inside it too, in the tree's order (an outer one before those inside it). */
function floatsUnder(root: Element, nested: boolean): HTMLElement[] {
  const found: HTMLElement[] = [];
  const walk = (el: Element) => {
    for (const child of childElements(el)) {
      const float = floats(child);
      if (float) {
        found.push(child);
      }
      if (nested || !float) {
        walk(child);
      }
    }
  };
  walk(root);
  return found;
}

/** The layers drawing `body` holds in place: each element in it that floats (a popover its kit shows in place, one fixed without a portal), outermost first. */
const fixedIn = (body: HTMLElement): HTMLElement[] => floatsUnder(body, false);

/**
 * The layers drawing `body` opened: each it holds fixed to the window, each
 * portalled out of it whose trigger stands in it, and, where it is the one
 * drawing shown on the page, each portalled that no trigger names (a dialog
 * its args open).
 */
export function layersOf(body: HTMLElement): HTMLElement[] {
  const held = fixedIn(body);
  const out = layersOnPage(body.ownerDocument);
  if (out.length === 0) {
    return held;
  }
  const shown = [...body.ownerDocument.querySelectorAll(BODY)].filter((one) =>
    one.checkVisibility()
  );
  const alone = shown.length === 1 && shown[0] === body;
  return [
    ...held,
    ...out.filter((layer) => {
      const from = triggerBody(layer);
      return from ? from === body : alone;
    }),
  ];
}

/**
 * Every float drawing `body` opened, outermost first: each of its layers
 * ({@link layersOf}) and every float inside one at any depth (a menu opened
 * from its popover), each after the float it stands in.
 */
export const floatsOf = (body: HTMLElement): HTMLElement[] =>
  layersOf(body).flatMap((layer) => [layer, ...floatsUnder(layer, true)]);

/**
 * Whether float `float` stands over float `under`, two of one document: one
 * opened inside another stands over it (the kit shows it again over the
 * float it opened in, kit top-layer.ts `show`); of two apart, the one the
 * browser hits first where their boxes meet, as it paints them; where they
 * never meet, or neither is hit there, the later in the tree.
 */
export function standsOver(float: Element, under: Element): boolean {
  if (under.contains(float)) {
    return true;
  }
  if (float.contains(under)) {
    return false;
  }
  const a = float.getBoundingClientRect();
  const b = under.getBoundingClientRect();
  const left = Math.max(a.left, b.left);
  const top = Math.max(a.top, b.top);
  const right = Math.min(a.right, b.right);
  const bottom = Math.min(a.bottom, b.bottom);
  if (right > left && bottom > top) {
    const hit = float.ownerDocument
      .elementsFromPoint((left + right) / 2, (top + bottom) / 2)
      .find((one) => float.contains(one) || under.contains(one));
    if (hit) {
      return float.contains(hit);
    }
  }
  return (
    // biome-ignore lint/suspicious/noBitwiseOperators: compareDocumentPosition answers a bitmask
    (under.compareDocumentPosition(float) &
      Node.DOCUMENT_POSITION_FOLLOWING) !==
    0
  );
}

/** The viewport drawing `body`'s layers stand in, its width's document's, in the page's viewport. */
export function windowOf(body: HTMLElement): Edges {
  const view = viewOf(body);
  const box = inTop(body, new DOMRect(0, 0, view.innerWidth, view.innerHeight));
  return {
    left: box.left,
    top: box.top,
    right: box.right,
    bottom: box.bottom,
  };
}

/** `a` cut to `b`. */
const cut = (a: Edges, b: Edges): Edges => ({
  left: Math.max(a.left, b.left),
  top: Math.max(a.top, b.top),
  right: Math.min(a.right, b.right),
  bottom: Math.min(a.bottom, b.bottom),
});

/**
 * What `layer` paints in window `view`, as one box on screen; null where it
 * paints nothing there. Each element shown counts as far as its clipping
 * ancestors in the layer and the window let it show (a long list scrolled
 * inside its popover counts as the popover's height). A box over the whole
 * window is a backdrop, which stands over the window in the app too: it
 * counts for nothing, what it holds does.
 */
export function paintedBox(layer: HTMLElement, view: Edges): Edges | null {
  let box: Edges | null = null;
  const take = (edges: Edges) => {
    if (edges.right - edges.left <= 0 || edges.bottom - edges.top <= 0) {
      return;
    }
    box = box
      ? {
          left: Math.min(box.left, edges.left),
          top: Math.min(box.top, edges.top),
          right: Math.max(box.right, edges.right),
          bottom: Math.max(box.bottom, edges.bottom),
        }
      : edges;
  };
  const walk = (el: Element, clip: Edges) => {
    const style = styleOf(el);
    if (style.display === "contents") {
      for (const child of childElements(el)) {
        walk(child, clip);
      }
      return;
    }
    if (!el.checkVisibility({ visibilityProperty: true })) {
      return;
    }
    // A fixed box escapes its ancestors' clips; never the window's.
    const within = style.position === "fixed" ? view : clip;
    const rect = rectOf(el);
    const backdrop =
      rect.left <= view.left &&
      rect.top <= view.top &&
      rect.right >= view.right &&
      rect.bottom >= view.bottom;
    if (!backdrop) {
      take(cut(rect, within));
    }
    const clips =
      style.overflowX !== "visible" || style.overflowY !== "visible";
    for (const child of childElements(el)) {
      walk(child, clips ? cut(rect, within) : within);
    }
  };
  walk(layer, view);
  return box;
}

/** How far what `layers` paint in window `view` reaches past `box` (on screen) on each side, screen px. */
export function reachPast(
  box: Edges,
  layers: readonly HTMLElement[],
  view: Edges
): Reach {
  const reach = { ...NONE };
  for (const layer of layers) {
    const painted = paintedBox(layer, view);
    if (painted) {
      reach.top = Math.max(reach.top, box.top - painted.top);
      reach.right = Math.max(reach.right, painted.right - box.right);
      reach.bottom = Math.max(reach.bottom, painted.bottom - box.bottom);
      reach.left = Math.max(reach.left, box.left - painted.left);
    }
  }
  return reach;
}

/** How far a frame stands grown past its foot and its end for its layers, in its own px: the sides growing which moves nothing it holds. */
export interface Grown {
  bottom: number;
  right: number;
}

const UNGROWN: Grown = { bottom: 0, right: 0 };

/** The margins each frame stands grown by, by its frame: none for one with no layer past it. */
const grown = new WeakMap<HTMLElement, Grown>();

/** How far frame `frame` stands grown past its foot and its end for its layers, in its own px ({@link holdLayers}). */
export const grownBy = (frame: HTMLElement): Grown =>
  grown.get(frame) ?? UNGROWN;

/** A frame held round its drawing's layers: measured again now, or let go. */
export interface LayersHeld {
  /** Measured and grown now, as a reading of the frame wants it whole (a picture, the room it lacks). */
  now: () => void;
  release: () => void;
}

/**
 * `heard` called whenever drawing `body` or a layer of its document may
 * have moved: the drawing or a layer resized, moved (its kit writes its
 * style), came or went, or ended its motion, or its viewport resized; or a
 * popover shown or hidden, which writes nothing to the tree and is said by
 * its `toggle` alone (it doesn't bubble: heard as it is captured).
 * Answers the watch's end.
 */
export function watchLayers(body: HTMLElement, heard: () => void): () => void {
  const doc = body.ownerDocument;
  const view = viewOf(body);
  const sizes = new SizeWatch(heard);
  const changes = new MutationObserver(heard);
  const comings = new MutationObserver(() => {
    watch();
    heard();
  });
  /** The drawing and each layer of its document watched for their moves and sizes; the document's body for the layers that come and go. */
  function watch(): void {
    sizes.disconnect();
    changes.disconnect();
    sizes.observe(body);
    // A layer held in place moves as its kit writes its style.
    changes.observe(body, {
      attributes: true,
      attributeFilter: ["style", "class", "hidden", "open", "data-state"],
      childList: true,
      subtree: true,
    });
    for (const layer of layersOnPage(doc)) {
      sizes.observe(layer);
      changes.observe(layer, {
        attributes: true,
        childList: true,
        subtree: true,
        characterData: true,
      });
    }
  }
  watch();
  comings.observe(doc.body, { childList: true });
  view.addEventListener("resize", heard);
  doc.addEventListener("animationend", heard, true);
  doc.addEventListener("transitionend", heard, true);
  doc.addEventListener("toggle", heard, true);
  return () => {
    sizes.disconnect();
    changes.disconnect();
    comings.disconnect();
    view.removeEventListener("resize", heard);
    doc.removeEventListener("animationend", heard, true);
    doc.removeEventListener("transitionend", heard, true);
    doc.removeEventListener("toggle", heard, true);
  };
}

/** The data attribute a frame cut to its story's crop carries (ink.ts `holdCrop`): its cut holds its layers on every side, so it is never grown for them here. */
export const CUT_FRAME = "cawcoCut";

/**
 * Frame `frame` grown at its foot and its end to hold every layer drawing
 * `body` opened ({@link layersOf}) below it and past its end, as far as
 * its width's document's viewport shows each: the page scrolls to it, a
 * picture holds it, and the view holding a build's page sizes to it. Measured now and
 * again in the next animation frame after a layer comes or goes, moves,
 * resizes or ends its motion, the drawing resizes, or its viewport does
 * ({@link watchLayers}); and as its holder lays the frame out anew (`now`).
 * The frame is never watched itself: its growth would be heard as its own
 * resize. The reach is read against the frame's own box, the size it
 * stands at before it grows, so growing it moves neither the drawing nor a
 * layer placed against it, and a layer read before its kit placed it is
 * read again where it lands. An uncut drawing stands at its viewport's
 * start, so no layer stands above it or before its start; a frame cut to
 * its crop holds its layers in its cut (ink.ts `holdCrop`) and is not grown
 * here. A frame scaled on screen (Fit's zoom) is grown
 * in its own px. The release lets it go.
 */
export function holdLayers(frame: HTMLElement, body: HTMLElement): LayersHeld {
  let asked = 0;
  function write(next: Grown): void {
    const was = grownBy(frame);
    if (next.bottom === was.bottom && next.right === was.right) {
      return;
    }
    if (next.bottom || next.right) {
      grown.set(frame, next);
    } else {
      grown.delete(frame);
    }
    frame.style.setProperty(
      "--layers-bottom",
      next.bottom ? `${next.bottom}px` : ""
    );
    frame.style.setProperty(
      "--layers-right",
      next.right ? `${next.right}px` : ""
    );
  }
  function now(): void {
    cancelAnimationFrame(asked);
    asked = 0;
    if (
      !(frame.isConnected && frame.checkVisibility()) ||
      CUT_FRAME in frame.dataset
    ) {
      write(UNGROWN);
      return;
    }
    const rect = rectOf(frame);
    // Page px to the drawing's own: its frame's zoom.
    const scale =
      body.offsetWidth > 0 ? rectOf(body).width / body.offsetWidth || 1 : 1;
    const was = grownBy(frame);
    // Its own box: as it stands, less what it is grown by now.
    const box = {
      left: rect.left,
      top: rect.top,
      right: rect.right - was.right * scale,
      bottom: rect.bottom - was.bottom * scale,
    };
    const reach = reachPast(box, layersOf(body), windowOf(body));
    const px = (page: number) => (page > 0.5 ? Math.ceil(page / scale) : 0);
    write({ bottom: px(reach.bottom), right: px(reach.right) });
  }
  function soon(): void {
    asked ||= requestAnimationFrame(now);
  }
  const unwatch = watchLayers(body, soon);
  now();
  return {
    now,
    release: () => {
      cancelAnimationFrame(asked);
      unwatch();
      write(UNGROWN);
    },
  };
}
