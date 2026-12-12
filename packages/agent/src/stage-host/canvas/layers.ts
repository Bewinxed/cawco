/**
 * The floating layers a drawing opens (a popover, a menu, a sheet or a
 * dialog: one its kit portals to the page's body, or places fixed to the
 * window in place), and the frame that holds them: a frame is as big as its
 * drawing and every layer its story opened, so the graph draws each layer
 * whole, the way the app shows it. The layer stays where its kit placed it
 * against its anchor; the frame grows round it, downward, upward or sideways
 * as the layer opens. A layer counts as far as the window shows it, as the
 * app's window does: one pinned to the window's foot (a sheet, a toast)
 * grows the frame to the window's foot and no further, so a window grown for
 * a picture never chases it.
 *
 * On the page the frame grows by its margins below it and past its end
 * ({@link holdLayers}), never its own box: the drawing keeps its frame's
 * origin, so the rings, the guides and Compare, each placed from the frame's
 * start, stand where they stood, and the page scrolls to the layer. Each
 * reading of a frame takes every side in ({@link reachPast}): its picture
 * and the room the window lacks for it (stage.ts), and the report's box,
 * read the same way off a drawing with no frame (ink.ts `drawnBox`, rig.ts).
 */

import { windowHeight, windowWidth } from "./viewport";

/** What a drawing mounts into: the stage's, a column's and the rig's bodies alike. */
const BODY = ".cawco-frame-body";
/** Where the rig reads its drawings, off screen (rig.ts). */
const RIG = ".cawco-rig";
/** The page's own children of its body, none of them a layer: what holds the canvas, the rig, the width probe, scripts and styles. */
const PAGE_OWN =
  "#cawco-canvas, .cawco-rig, [data-cawco-probe], script, style, link, template, noscript";

/** How far a frame's layers reach past each of its sides, px, 0 where they stand inside it. */
export interface Reach {
  bottom: number;
  left: number;
  right: number;
  top: number;
}

const NONE: Reach = { top: 0, right: 0, bottom: 0, left: 0 };

/** A box on screen by its edges. */
interface Edges {
  bottom: number;
  left: number;
  right: number;
  top: number;
}

/**
 * Every floating layer on the page: each child of its body that holds no
 * drawing and is none of the page's own parts. A play's `canvas` searches
 * them beside its drawing (stage.ts, rig.ts).
 */
export const layersOnPage = (): HTMLElement[] =>
  [...document.body.children].filter(
    (one): one is HTMLElement =>
      one instanceof HTMLElement &&
      !one.matches(PAGE_OWN) &&
      !one.querySelector(`#cawco-canvas, ${BODY}`)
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
    for (const trigger of document.querySelectorAll(
      `[aria-controls~="${name}"],[aria-describedby~="${name}"]`
    )) {
      if (!layer.contains(trigger)) {
        return trigger.closest(BODY);
      }
    }
  }
  return null;
}

/** The layers drawing `body` holds in place: each element in it fixed to the window (a popover its kit placed without a portal), outermost first. */
function fixedIn(body: HTMLElement): HTMLElement[] {
  const found: HTMLElement[] = [];
  const walk = (el: Element) => {
    for (const child of el.children) {
      if (
        child instanceof HTMLElement &&
        getComputedStyle(child).position === "fixed"
      ) {
        found.push(child);
      } else {
        walk(child);
      }
    }
  };
  walk(body);
  return found;
}

/**
 * The layers drawing `body` opened: each it holds fixed to the window, each
 * portalled out of it whose trigger stands in it, and, where it is the one
 * drawing shown on the page, each portalled that no trigger names (a dialog
 * its args open).
 */
export function layersOf(body: HTMLElement): HTMLElement[] {
  const held = fixedIn(body);
  const out = layersOnPage();
  if (out.length === 0) {
    return held;
  }
  const shown = [...document.querySelectorAll(BODY)].filter((one) =>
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
 * The window drawing `body`'s layers stand in, on screen: the page's own,
 * moved across with the rig for a drawing read there (its floating layers
 * placed against their anchors off screen with it).
 */
export function windowOf(body: HTMLElement): Edges {
  const left = body.closest(RIG)?.getBoundingClientRect().left ?? 0;
  return {
    left,
    top: 0,
    right: left + windowWidth(),
    bottom: windowHeight(),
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
function paintedBy(layer: HTMLElement, view: Edges): Edges | null {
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
    const style = getComputedStyle(el);
    if (style.display === "contents") {
      for (const child of el.children) {
        walk(child, clip);
      }
      return;
    }
    if (!el.checkVisibility({ visibilityProperty: true })) {
      return;
    }
    // A fixed box escapes its ancestors' clips; never the window's.
    const within = style.position === "fixed" ? view : clip;
    const rect = el.getBoundingClientRect();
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
    for (const child of el.children) {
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
    const painted = paintedBy(layer, view);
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
 * Frame `frame` grown by its margins on the page to hold every layer
 * drawing `body` opened ({@link layersOf}) below it and past its end: the
 * page scrolls to it, and a Preview's holder sizes to it. Measured now and
 * again in the next animation frame after a layer comes or goes, moves,
 * resizes or ends its motion, the drawing resizes, or the window does. The
 * reach is read against the frame's own box, which those margins never
 * move, so growing it moves neither the drawing nor a layer placed against
 * it, and a layer read before its kit placed it is read again where it
 * lands. A layer above it or before its start is no margin's: one there
 * would move the drawing, and a layer its kit places against the window
 * stays behind, the two chasing each other; it stands in the window above
 * or beside the frame, where each reading of it takes it in ({@link
 * reachPast}). A frame scaled on screen (Fit's zoom, a map card's column)
 * is grown in its own px. The release lets the margins go.
 */
export function holdLayers(frame: HTMLElement, body: HTMLElement): LayersHeld {
  let asked = 0;
  const sizes = new ResizeObserver(() => soon());
  const changes = new MutationObserver(() => soon());
  const comings = new MutationObserver(() => {
    watch();
    soon();
  });
  /** The drawing and each layer on the page watched for their moves and sizes; the page's body for the layers that come and go. */
  function watch(): void {
    sizes.disconnect();
    changes.disconnect();
    sizes.observe(body);
    sizes.observe(frame);
    // A layer held in place moves as its kit writes its style.
    changes.observe(body, {
      attributes: true,
      attributeFilter: ["style", "class", "hidden", "open", "data-state"],
      childList: true,
      subtree: true,
    });
    for (const layer of layersOnPage()) {
      sizes.observe(layer);
      changes.observe(layer, {
        attributes: true,
        childList: true,
        subtree: true,
        characterData: true,
      });
    }
  }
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
    if (!(frame.isConnected && frame.checkVisibility())) {
      write(UNGROWN);
      return;
    }
    const rect = frame.getBoundingClientRect();
    const own = Number.parseFloat(getComputedStyle(frame).width) || 0;
    // Screen px to the frame's own: its zoom, or its column's transform.
    const scale = own > 0 && rect.width > 0 ? rect.width / own : 1;
    const reach = reachPast(rect, layersOf(body), windowOf(body));
    const px = (screen: number) =>
      screen > 0.5 ? Math.ceil(screen / scale) : 0;
    write({ bottom: px(reach.bottom), right: px(reach.right) });
  }
  function soon(): void {
    asked ||= requestAnimationFrame(now);
  }
  const ended = () => soon();
  watch();
  comings.observe(document.body, { childList: true });
  window.addEventListener("resize", ended);
  document.addEventListener("animationend", ended, true);
  document.addEventListener("transitionend", ended, true);
  now();
  return {
    now,
    release: () => {
      cancelAnimationFrame(asked);
      sizes.disconnect();
      changes.disconnect();
      comings.disconnect();
      window.removeEventListener("resize", ended);
      document.removeEventListener("animationend", ended, true);
      document.removeEventListener("transitionend", ended, true);
      write(UNGROWN);
    },
  };
}
