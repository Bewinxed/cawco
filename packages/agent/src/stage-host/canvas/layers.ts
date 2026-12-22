/**
 * What a drawing shows past its own box, and the frame that holds it: what
 * its story paints below its body in place (an absolute menu under its
 * button, paint.ts), and the floating layers it opens (a popover, a menu, a sheet or a
 * dialog: one its kit portals to its document's body, or places fixed to
 * the viewport in place). A frame is as big as its drawing, what it
 * paints past it and every layer its story opened, so the graph and a
 * Preview draw each whole, the way the app shows it. A drawing stands in a width's
 * document (frame-doc.ts) whose viewport is its screen's, so a layer is
 * placed there as the app's window places it, and counts as far as that
 * viewport shows it: one pinned to the screen's foot (a sheet, a toast)
 * grows the frame to the screen's foot and no further. What is painted in
 * place below the screen is on the page, which the app scrolls to: the frame
 * grows past the screen for it ({@link belowShown}).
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
import { screenHeight } from "@cawco/core/stage";
import {
  inTop,
  mapped,
  mappingOf,
  rectOf,
} from "@cawco/preview/overlay/frames";
import { arriving, atEnd } from "./page";
import {
  cut,
  type Edges,
  inkWidth,
  paintedIn,
  TOP_LAYER,
  unseen,
} from "./paint";
import { pinnedTall, pinScreen, standInScreen, WINDOW_GREW } from "./screen";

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

/** Each float under `root` (itself left out), at any depth, in the tree's order: an outer one before those inside it. */
function floatsUnder(root: Element): HTMLElement[] {
  const found: HTMLElement[] = [];
  const walk = (el: Element) => {
    for (const child of childElements(el)) {
      if (floats(child)) {
        found.push(child);
      }
      walk(child);
    }
  };
  walk(root);
  return found;
}

/**
 * The layers drawing `body` opened: each it holds fixed to the window, each
 * portalled out of it whose trigger stands in it, and, where it is the one
 * drawing shown on the page, each portalled that no trigger names (a dialog
 * its args open).
 */
export const layersOf = (body: HTMLElement): HTMLElement[] =>
  layersWith(body, paintedIn(body).floats);

/** The layers drawing `body` opened ({@link layersOf}), those it holds in place already read (`held`). */
function layersWith(body: HTMLElement, held: HTMLElement[]): HTMLElement[] {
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
  layersOf(body).flatMap((layer) => [layer, ...floatsUnder(layer)]);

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

/** Whether drawing `body` stands at the canvas page's own window (the design graph's Adapt, runtime.ts `sizeBody`), whose height is the room the person gives it and grows for nothing. */
const atWindow = (body: HTMLElement): boolean =>
  body.style.inlineSize.endsWith("%");

/**
 * How tall the window of drawing `body`'s document stands with nothing
 * painted past a drawing's foot: its screen, or the drawings in it where they
 * are taller. A window grown to show what is painted below them (a menu at
 * the foot of a tall page) is taller; a layer pinned to its foot counts as
 * far as this one, else it would hold the window at that height once the
 * menu has closed.
 */
function ownWindowTall(body: HTMLElement): number {
  const { innerHeight, innerWidth } = viewOf(body);
  if (atWindow(body)) {
    return innerHeight;
  }
  const feet = [...body.ownerDocument.querySelectorAll(BODY)].map(
    (one) => one.getBoundingClientRect().bottom
  );
  return Math.min(innerHeight, Math.max(screenHeight(innerWidth), ...feet));
}

/** The viewport drawing `body`'s layers stand in, its width's document's, in the page's viewport. */
export function windowOf(body: HTMLElement): Edges {
  const box = inTop(
    body,
    new DOMRect(0, 0, viewOf(body).innerWidth, ownWindowTall(body))
  );
  return {
    left: box.left,
    top: box.top,
    right: box.right,
    bottom: box.bottom,
  };
}

/**
 * How far past its foot a frame grows for what drawing `body` paints
 * `below` it, in its own px: all of it, for the page scrolls to it in the
 * app. None where the drawing is its screen, exactly as tall (`100dvh`): the
 * app's window ends there, and a window grown for it would grow the drawing
 * too. At the page's own window ({@link atWindow}), as far as that shows.
 */
export function belowShown(body: HTMLElement, below: number): number {
  if (below <= 0.5) {
    return 0;
  }
  const { innerHeight, innerWidth } = viewOf(body);
  const tall = body.offsetHeight;
  if (atWindow(body)) {
    return Math.max(0, Math.min(Math.ceil(below), innerHeight - tall));
  }
  return tall === screenHeight(innerWidth) ? 0 : Math.ceil(below);
}

/** Whether box `a` holds all of `b`. */
const holds = (a: Edges, b: Edges): boolean =>
  b.left >= a.left &&
  b.top >= a.top &&
  b.right <= a.right &&
  b.bottom <= a.bottom;

/** One box round `a` and `b`. */
const round = (a: Edges, b: Edges): Edges => ({
  left: Math.min(a.left, b.left),
  top: Math.min(a.top, b.top),
  right: Math.max(a.right, b.right),
  bottom: Math.max(a.bottom, b.bottom),
});

/**
 * What `layer` paints in window `view`, as one box on screen; null where it
 * paints nothing there. Each element shown counts as far as its clipping
 * ancestors in the layer and the window let it show (a long list scrolled
 * inside its popover counts as the popover's height); one a person can't
 * see (paint.ts `unseen`) counts for nothing. A box over the whole
 * window is a backdrop, which stands over the window in the app too: it
 * counts for nothing, what it holds does.
 */
export function paintedBox(layer: HTMLElement, view: Edges): Edges | null {
  let box: Edges | null = null;
  const take = (edges: Edges) => {
    if (edges.right - edges.left <= 0 || edges.bottom - edges.top <= 0) {
      return;
    }
    box = box ? round(box, edges) : edges;
  };
  const page = mappingOf(layer);
  const walk = (el: Element, clip: Edges) => {
    const own = el.getBoundingClientRect();
    const rect = mapped(page, own);
    // An empty one inside what is read so far (most of a layer's: its icons' strokes) adds nothing: no style of its is read.
    if (!el.firstElementChild && box && holds(box, rect)) {
      return;
    }
    const style = styleOf(el);
    if (style.display === "contents") {
      into(el, clip);
      return;
    }
    if (style.display === "none" || unseen(el, style, own)) {
      return;
    }
    // A fixed box escapes its ancestors' clips; never the window's.
    const within = style.position === "fixed" ? view : clip;
    const backdrop = holds(rect, view);
    if (!backdrop && style.visibility === "visible") {
      take(cut(rect, within));
    }
    if (style.contentVisibility !== "hidden") {
      const clips =
        style.overflowX !== "visible" || style.overflowY !== "visible";
      into(el, clips ? cut(rect, within) : within);
    }
  };
  function into(el: Element, clip: Edges): void {
    for (const child of childElements(el)) {
      walk(child, clip);
    }
  }
  if (layer.checkVisibility()) {
    walk(layer, view);
  }
  return box;
}

/** What `layers` paint in window `view`, one box round them all ({@link paintedBox}); null where they paint nothing there. */
export function layersBox(
  layers: readonly HTMLElement[],
  view: Edges
): Edges | null {
  let all: Edges | null = null;
  for (const layer of layers) {
    const box = paintedBox(layer, view);
    if (box) {
      all = all ? round(all, box) : box;
    }
  }
  return all;
}

/** How far box `painted` reaches past `box` on each side. */
export const reachPast = (box: Edges, painted: Edges | null): Reach =>
  painted
    ? {
        top: Math.max(0, box.top - painted.top),
        right: Math.max(0, painted.right - box.right),
        bottom: Math.max(0, painted.bottom - box.bottom),
        left: Math.max(0, box.left - painted.left),
      }
    : NONE;

/** How far a frame stands grown past its foot and its end for what its drawing shows there, in its own px: the sides growing which moves nothing it holds. */
export interface Grown {
  bottom: number;
  right: number;
}

const UNGROWN: Grown = { bottom: 0, right: 0 };

/** The margins each frame stands grown by, by its frame: none for one that shows nothing past it. */
const grown = new WeakMap<HTMLElement, Grown>();

/** How far frame `frame` stands grown past its foot and its end, in its own px ({@link holdLayers}). */
export const grownBy = (frame: HTMLElement): Grown =>
  grown.get(frame) ?? UNGROWN;

/** A frame held round what its drawing shows: measured again now, or let go. */
export interface LayersHeld {
  /** How wide the drawing and its layers are, px from the body's start, as last measured (ink.ts `drawnWidth`). */
  across: () => number;
  /**
   * How much of the height the drawing and what it shows stand at came of
   * its window alone, px, as last measured. A drawing taller than its screen
   * is shown whole in a window as tall as it, and one that sizes itself by
   * its window's height (two sections of `100dvh`) grows as that does: to
   * twice its height in every frame, unless what the window added is taken
   * off. Such a drawing stands as tall as it does in its screen.
   */
  added: () => number;
  /** Measured and grown now, as a reading of the frame wants it whole (a picture, the room it lacks). */
  now: () => void;
  release: () => void;
}

/** What else may move what a drawing shows, each heard as it is captured in its document: a popover shown or hidden and a disclosure (`toggle`), a picture's size come, what CSS alone opens under the pointer, the focus or a checked box, and a motion that starts, which writes nothing to the tree. */
const MOVES = [
  "animationstart",
  "change",
  "focusin",
  "focusout",
  "load",
  "pointerout",
  "pointerover",
  "toggle",
  "transitionrun",
] as const;

/** A drawing and its document watched for what may move what it shows ({@link watchLayers}). */
interface LayersWatched {
  /** As a measurement starts: the finite animations running in the drawing and its layers now, the end of each heard from here on: its own end is said by the animation alone, one a script started among them. */
  moving: () => Animation[];
  release: () => void;
}

/**
 * `heard` called whenever drawing `body` or a layer of its document may
 * have moved: the drawing or a layer resized, changed in the tree, came or
 * went, or its viewport resized; one of {@link MOVES}; its faces came; or a
 * motion ended that a measurement read ({@link LayersWatched.moving}).
 * `itself` where the drawing did it: a size or a viewport heard alone may be
 * its window's doing.
 */
export function watchLayers(
  body: HTMLElement,
  heard: (itself: boolean) => void
): LayersWatched {
  const doc = body.ownerDocument;
  const view = viewOf(body);
  const resized = () => heard(false);
  const moved = () => heard(true);
  /** One of {@link MOVES}, where the page's body holds what it happened to: a sheet's load, in its head, moves no drawing of itself. */
  const happened = ({ target }: Event) => {
    if (doc.body.contains(target as Node | null)) {
      moved();
    }
  };
  const sizes = new SizeWatch(resized);
  // What marks the drawing's body (its scheme, its state) is the page's writing, not its story's.
  const changes = new MutationObserver((records) =>
    heard(
      records.some((one) => one.target !== body || one.type !== "attributes")
    )
  );
  const comings = new MutationObserver(() => {
    watch();
    moved();
  });
  /** The drawing and each layer of its document watched for their moves and sizes; the document's body for the layers that come and go. */
  function watch(): void {
    sizes.disconnect();
    changes.disconnect();
    for (const one of [body, ...layersOnPage(doc)]) {
      sizes.observe(one);
      changes.observe(one, {
        attributes: true,
        characterData: true,
        childList: true,
        subtree: true,
      });
    }
  }
  watch();
  comings.observe(doc.body, { childList: true });
  view.addEventListener("resize", resized);
  view.addEventListener(WINDOW_GREW, resized);
  doc.fonts.addEventListener("loadingdone", moved);
  for (const type of MOVES) {
    doc.addEventListener(type, happened, true);
  }
  const followed = new WeakSet<Animation>();
  return {
    moving: () => {
      // What changed up to now is in what is measured next: heard after it, it would read as news.
      changes.takeRecords();
      if (comings.takeRecords().length > 0) {
        watch();
      }
      const runs = [body, ...layersOnPage(doc)]
        .flatMap((one) => one.getAnimations({ subtree: true }))
        .filter(arriving);
      for (const run of runs) {
        if (!followed.has(run)) {
          followed.add(run);
          run.finished.then(moved, moved);
        }
      }
      return runs;
    },
    release: () => {
      sizes.disconnect();
      changes.disconnect();
      comings.disconnect();
      view.removeEventListener("resize", resized);
      view.removeEventListener(WINDOW_GREW, resized);
      doc.fonts.removeEventListener("loadingdone", moved);
      for (const type of MOVES) {
        doc.removeEventListener(type, happened, true);
      }
    },
  };
}

/** The data attribute a frame cut to its story's crop carries (ink.ts `holdCrop`): its cut holds its layers on every side, so it is never grown for them here. */
export const CUT_FRAME = "cawcoCut";

/** Each float drawing `body` and its document hold stood in the screen the document is pinned to (screen.ts): each of them, read over the whole tree, for one that adds nothing to the drawing's size (paint.ts passes an empty box over) stands on the window all the same. */
function standOnScreen(body: HTMLElement): void {
  const view = viewOf(body);
  if (pinnedTall(view) !== null) {
    const layers = layersOnPage(body.ownerDocument);
    standInScreen(view, [
      ...floatsUnder(body),
      ...layers,
      ...layers.flatMap(floatsUnder),
    ]);
  }
}

/** What a frame is held at: how far it grows, and how wide its drawing and layers are. */
interface Measured extends Grown {
  across: number;
}

/** What the holder of a frame hears and says of its drawing ({@link holdLayers}). */
export interface Holding {
  /** Hears each measurement. */
  measured?: () => void;
  /** Whether the drawing has come to rest once; unsaid as true. */
  rested?: () => boolean;
}

/**
 * Frame `frame` grown at its foot and its end to hold everything drawing
 * `body` shows past it: what it paints below its foot in place
 * ({@link belowShown}), and every layer it opened ({@link layersOf}) below
 * it and past its end, as far as its width's document's viewport shows
 * each. The page scrolls to it, a picture holds it, and the view holding a
 * build's page sizes to it. Measured now and
 * again in the next animation frame after anything of it may have moved
 * ({@link watchLayers}), `measured` hearing each; and as its holder lays the
 * frame out anew (`now`).
 * While something in it moves to an end of its own, it is held at what
 * that shows now and at its end both, so a menu growing or fading in stands
 * whole from its first frame and one leaving stays whole to its last. Until
 * it has `rested`, that end alone counts: an entrance passes through sizes
 * the drawing never rests at.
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
export function holdLayers(
  frame: HTMLElement,
  body: HTMLElement,
  { measured, rested }: Holding = {}
): LayersHeld {
  let asked = 0;
  let across = 0;
  /** How tall the drawing's document must be to draw all it shows (page-style.ts `.cawco-width-frame`), as last written; 0 where its window's own height does. */
  let drawnTall = 0;
  function writeTall(tall: number): void {
    if (tall !== drawnTall) {
      drawnTall = tall;
      // Its window is to be as tall: laid out in its screen from here on.
      const { innerWidth } = viewOf(body);
      if (tall > screenHeight(innerWidth)) {
        pinScreen(viewOf(body), innerWidth);
      }
      frame.style.setProperty("--drawn-h", tall ? `${tall}px` : "");
    }
  }
  function write(next: Grown): void {
    writeTall(
      next.bottom && !atWindow(body)
        ? body.offsetHeight + next.bottom - added
        : 0
    );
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

  /** The drawing itself moved since it was last measured: what it stands at now is not its window's doing alone. */
  let itself = true;
  /** How tall the drawing and what it shows stood as last measured, and in what window. */
  let last = { across: 0, tall: 0, window: 0 };
  let added = 0;
  /** What the window has added ({@link LayersHeld.added}), the drawing standing `tall` px with what it shows: none in a window no taller than its screen, or one the person sizes. */
  function windowAdds(tall: number): void {
    const { innerHeight, innerWidth } = viewOf(body);
    if (
      atWindow(body) ||
      innerWidth !== last.across ||
      innerHeight <= screenHeight(innerWidth)
    ) {
      added = 0;
    } else if (innerHeight !== last.window && !itself) {
      added = Math.max(0, added + tall - last.tall);
    }
    last = { across: innerWidth, tall, window: innerHeight };
    itself = false;
  }

  function measure(): Measured {
    const rect = rectOf(frame);
    const at = rectOf(body);
    // Page px to the drawing's own: its frame's zoom.
    const scale = body.offsetWidth > 0 ? at.width / body.offsetWidth || 1 : 1;
    const was = grownBy(frame);
    // Its own box: as it stands, less what it is grown by now.
    const box = {
      left: rect.left,
      top: rect.top,
      right: rect.right - was.right * scale,
      bottom: rect.bottom - was.bottom * scale,
    };
    const painted = paintedIn(body);
    const ink = inkWidth(body, painted);
    const shown = layersBox(layersWith(body, painted.floats), windowOf(body));
    const reach = reachPast(box, shown);
    const px = (page: number) => (page > 0.5 ? Math.ceil(page / scale) : 0);
    return {
      across: Math.max(ink, shown ? px(shown.right - at.left) : 0),
      bottom: Math.max(px(reach.bottom), belowShown(body, painted.below)),
      right: px(reach.right),
    };
  }

  function now(): void {
    cancelAnimationFrame(asked);
    asked = 0;
    standOnScreen(body);
    if (
      !(frame.isConnected && frame.checkVisibility()) ||
      CUT_FRAME in frame.dataset
    ) {
      added = 0;
      write(UNGROWN);
      return;
    }
    // At a new width it is read in that width's screen first, as it was mounted.
    if (viewOf(body).innerWidth !== last.across) {
      writeTall(0);
    }
    const runs = watch.moving();
    let next = runs.length > 0 ? atEnd(runs, measure) : measure();
    if (runs.length > 0 && rested?.() !== false) {
      const shown = measure();
      next = {
        across: Math.max(next.across, shown.across),
        bottom: Math.max(next.bottom, shown.bottom),
        right: Math.max(next.right, shown.right),
      };
    }
    ({ across } = next);
    itself ||= runs.length > 0;
    windowAdds(body.offsetHeight + next.bottom);
    write(next);
    measured?.();
  }
  function soon(moved: boolean): void {
    itself ||= moved;
    asked ||= requestAnimationFrame(now);
  }
  const watch = watchLayers(body, soon);
  now();
  return {
    across: () => across,
    added: () => added,
    now,
    release: () => {
      cancelAnimationFrame(asked);
      watch.release();
      write(UNGROWN);
    },
  };
}
