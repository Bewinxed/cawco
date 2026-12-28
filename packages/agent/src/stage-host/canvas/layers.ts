/**
 * What a drawing shows past its own box, and the frame that holds it: what
 * its story paints past its body in place (an absolute menu under or over
 * its button, a count on its corner, paint.ts), and the floating layers it opens (a popover, a menu, a sheet or a
 * dialog: one its kit portals to its document's body, or places fixed to
 * the viewport in place). A frame is as big as its drawing, what it
 * paints past it and every layer its story opened, so the graph and a
 * Preview draw each whole, the way the app shows it. A drawing stands in a width's
 * document (frame-doc.ts) whose viewport is its screen's, so a layer is
 * placed there as the app's window places it, and counts as far as that
 * viewport shows it: one pinned to the screen's foot (a sheet, a toast)
 * grows the frame to the screen's foot and no further. What is painted in
 * place below the screen is on the page, which the app scrolls to: the frame
 * grows past the screen for it ({@link pastShown}).
 *
 * The frame grows on every side ({@link holdLayers}). Over its top and
 * before its start its body moves in by what it paints there, for a document
 * paints nothing past its own corner; the frame grows as much, so whatever
 * is placed from the frame's corner by where things stand (the rings, the
 * guides) stands on them still. Its picture and the room the window lacks for it read
 * the frame so grown (stage.ts); the report's box reads the same reach off a
 * drawing with no frame (ink.ts `drawnBox`, rig.ts). Every box is read in
 * the page's viewport, through the overlay's mapping of each frame (preview
 * overlay frames.ts `rectOf`), and written in the frame's own px.
 */

import {
  childElements,
  isA,
  MutationWatch,
  SizeWatch,
  styleOf,
  viewOf,
} from "@cawco/core/realm";
import {
  inTop,
  mapped,
  mappingOf,
  rectOf,
} from "@cawco/preview/overlay/frames";
import { arriving, atEnd } from "./page";
import {
  clippedAway,
  cut,
  type Edges,
  inks,
  inkWidth,
  type Painted,
  paintedIn,
  type Reach,
  unseen,
} from "./paint";
import {
  letScreen,
  pinned,
  pinScreen,
  type StoryScreen,
  sameScreen,
  screenOf,
  standInScreen,
  TOP_LAYER,
  WINDOW_GREW,
} from "./screen";

/** What a drawing mounts into: the stage's, a build's and the rig's bodies alike. */
const BODY = ".cawco-frame-body";
/** A width's document's own children of its body, none of them a layer: where its drawings stand, the app's empty page beside it, scripts and styles. */
const PAGE_OWN =
  "#cawco-frame, #cawco-canvas, [data-cawco-probe], script, style, link, template, noscript";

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

/** Whether drawing `body` stands at the canvas page's own window (the design graph's Adapt, runtime.ts `sizeBody`), whose width and height are the room the person gives it: its document is that room's own until the drawing stands taller. */
const atWindow = (body: HTMLElement): boolean =>
  body.style.inlineSize.endsWith("%");

/** The screen drawing `body` is laid out in: at the canvas page's own window ({@link atWindow}), the room the person gives it, which is its document's own window until it is held to it (screen.ts). */
function screenIn(body: HTMLElement): StoryScreen {
  const view = viewOf(body);
  return atWindow(body) && !pinned(view)
    ? { tall: view.innerHeight, wide: view.innerWidth }
    : screenOf(view);
}

/**
 * The window of drawing `body`'s document with nothing painted past a
 * drawing: its screen, or as far as the drawings in it reach where that is
 * further. A window grown to show what is painted past them (a menu at the
 * foot of a tall page) is bigger; a layer pinned to its foot or its end
 * counts as far as this one, else it would hold the window at that size once
 * the menu has closed.
 */
function ownWindow(body: HTMLElement): StoryScreen {
  const view = viewOf(body);
  const { tall, wide } = screenIn(body);
  if (atWindow(body) && !pinned(view)) {
    return { tall, wide };
  }
  const { innerHeight, innerWidth } = view;
  const boxes = [...body.ownerDocument.querySelectorAll(BODY)].map((one) =>
    one.getBoundingClientRect()
  );
  return {
    tall: Math.min(
      innerHeight,
      Math.max(tall, ...boxes.map((one) => one.bottom))
    ),
    wide: Math.min(
      innerWidth,
      Math.max(wide, ...boxes.map((one) => one.right))
    ),
  };
}

/** The viewport drawing `body`'s layers stand in, its width's document's, in the page's viewport. */
export function windowOf(body: HTMLElement): Edges {
  const { tall, wide } = ownWindow(body);
  const box = inTop(body, new DOMRect(0, 0, wide, tall));
  return {
    left: box.left,
    top: box.top,
    right: box.right,
    bottom: box.bottom,
  };
}

/**
 * How far past each side a frame grows for what drawing `body` paints there
 * in place (`painted`), in its own px: all of it. Below, the page scrolls to
 * it in the app; none where the drawing is its screen, exactly as tall
 * (`100dvh`), for the app's window ends there. Over its top and past its
 * start and its end none where the drawing covers its screen, both ways: it
 * is a page, whose edges are the app's window's (a skip link parked over
 * it). `lead`: how far in from its frame's own corner the body stands already (a
 * margin of the story's first box, out through the body).
 */
export function pastShown(
  body: HTMLElement,
  painted: Painted,
  lead = { left: 0, top: 0 }
): Reach {
  const { past } = painted;
  const { tall: screenTall } = screenIn(body);
  const tall = body.offsetHeight;
  const px = (far: number) => (far > 0.5 ? Math.ceil(far) : 0);
  const page =
    tall >= screenTall && inkWidth(body, painted) === body.offsetWidth;
  const sides = page
    ? NONE
    : {
        top: px(past.top - lead.top),
        right: px(past.right),
        bottom: 0,
        left: px(past.left - lead.left),
      };
  return {
    ...sides,
    bottom: tall === screenTall ? 0 : px(past.bottom),
  };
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

/** The most a box may measure both ways and show nothing: the pixel a word meant for a reader alone is laid out in. */
const PIXEL = 1;

/** Whether an element says something of its own: a word directly in it, or one its style writes before or after it. */
const speaks = (el: Element): boolean =>
  [...el.childNodes].some(
    (one) => one.nodeType === Node.TEXT_NODE && !!one.textContent?.trim()
  ) ||
  ["::before", "::after"].some(
    (pseudo) =>
      !["none", "normal"].includes(
        viewOf(el).getComputedStyle(el, pseudo).content
      )
  );

/** Whether a box that shows `left` of itself stands there: more than a {@link PIXEL} of it. */
const standsAt = (style: CSSStyleDeclaration, left: Edges): boolean => {
  const wide = left.right - left.left;
  const tall = left.bottom - left.top;
  return (
    style.display !== "contents" &&
    style.visibility === "visible" &&
    wide > 0 &&
    tall > 0 &&
    (wide > PIXEL || tall > PIXEL)
  );
};

/** Whether what `style`'s box holds is cut at its edges. */
const cuts = (style: CSSStyleDeclaration): boolean =>
  style.display !== "contents" &&
  (style.overflowX !== "visible" ||
    style.overflowY !== "visible" ||
    style.clipPath !== "none");

/** Whether element `el`, not hidden itself, puts anything on the page: ink on a box that `stands`, or words. */
const puts = (
  el: Element,
  style: CSSStyleDeclaration,
  stands: boolean
): boolean =>
  (stands && inks(el, style)) ||
  ((stands ||
    (style.display === "contents" && style.visibility === "visible")) &&
    speaks(el));

/** Whether a box `box` that stands takes a press: at opacity 0 it does still; clipped away it takes none. */
const takesPress = (style: CSSStyleDeclaration, box: DOMRect): boolean =>
  style.pointerEvents !== "none" && !clippedAway(style, box);

/**
 * What the person meets of `layer` in window `view`: whether something of
 * it shows there, and whether it takes a press there. An app keeps layers
 * that stand empty until it needs one (a toast region, a live region, a
 * portal's container, a field kept for the browser's own form), each placed
 * by the window: one shows nothing where all it holds is clipped away, past
 * the window, a pixel or less, or puts no ink on its box. A sheet with no
 * ink that takes presses is met all the same: it stands over what is under
 * it.
 */
function metIn(
  layer: HTMLElement,
  view: Edges
): { pressed: boolean; shown: boolean } {
  const met = { pressed: false, shown: false };
  const page = mappingOf(layer);
  const walk = (el: Element, clip: Edges, seen: boolean): void => {
    const style = styleOf(el);
    if (style.display === "none") {
      return;
    }
    const own = el.getBoundingClientRect();
    const within = style.position === "fixed" ? view : clip;
    const left = cut(mapped(page, own), within);
    const shows = seen && !unseen(el, style, own);
    const stands = standsAt(style, left);
    met.shown ||= shows && puts(el, style, stands);
    met.pressed ||= stands && takesPress(style, own);
    if (style.contentVisibility !== "hidden") {
      for (const child of childElements(el)) {
        walk(child, cuts(style) ? left : within, shows);
      }
    }
  };
  if (layer.checkVisibility()) {
    walk(layer, view, true);
  }
  return met;
}

/** Whether drawing `body` opened a layer the person meets ({@link metIn}): what stands over the page wherever the drawing does. */
export const standsOverPage = (body: HTMLElement): boolean => {
  const view = windowOf(body);
  return layersOf(body).some((layer) => {
    const { pressed, shown } = metIn(layer, view);
    return pressed || shown;
  });
};

/** What `layers` paint in window `view`, one box round them all ({@link paintedBox}); null where they paint nothing there. One that shows nothing ({@link metIn}) counts for nothing, however big it stands. */
export function layersBox(
  layers: readonly HTMLElement[],
  view: Edges
): Edges | null {
  let all: Edges | null = null;
  for (const layer of layers) {
    const box = metIn(layer, view).shown ? paintedBox(layer, view) : null;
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

/** How far each frame stands grown past its own box on each side, in its own px, by its frame: none for one that shows nothing past it. */
const grown = new WeakMap<HTMLElement, Reach>();

/** How far frame `frame` stands grown past its own box on each side, in its own px ({@link holdLayers}). */
export const grownBy = (frame: HTMLElement): Reach => grown.get(frame) ?? NONE;

/** How far in from its frame's corner a drawing stands, px. */
interface Inset {
  left: number;
  top: number;
}

/** A frame held round what its drawing shows: measured again now, or let go. */
export interface LayersHeld {
  /** How wide the drawing and its layers are, px from its frame's start, as last measured (ink.ts `drawnWidth`). */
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
  /** Its body stood in from its frame's corner by no less than `room` from now on, px: what a picture laid over it stands in by (stage.ts `compare`). */
  inset: (room: Inset) => void;
  /** Measured and grown now, as a reading of the frame wants it whole (a picture, the room it lacks). */
  now: () => void;
  release: () => void;
  /** How wide the drawing itself draws, as last measured. */
  wide: () => InkRead;
}

/** How wide a drawing draws, and the width it was laid out at as that was measured: its document may stand at another by now, or not yet at the one its page has. */
export interface InkRead {
  /** Its body's width, px. */
  at: number;
  /** How wide it draws, px from its body's start (paint.ts `inkWidth`), no layer nor what it paints past its body with it; null where it fills its width. */
  ink: number | null;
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
  /** Whether the drawing or a layer changed in the tree since it was last asked, or heard. */
  changed: () => boolean;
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
 * its window's doing. `beside`: its page draws other things beside it, whose
 * floats and moves are none of its own, so the drawing alone is watched.
 */
export function watchLayers(
  body: HTMLElement,
  heard: (itself: boolean) => void,
  beside = false
): LayersWatched {
  const doc = body.ownerDocument;
  const layers = () => (beside ? [] : layersOnPage(doc));
  const view = viewOf(body);
  const resized = () => heard(false);
  const moved = () => heard(true);
  /** One of {@link MOVES}, where the page's body holds what it happened to: a sheet's load, in its head, moves no drawing of itself. */
  const happened = ({ target }: Event) => {
    if ((beside ? body : doc.body).contains(target as Node | null)) {
      moved();
    }
  };
  const sizes = new SizeWatch(resized);
  // What marks the drawing's body (its scheme, its state) is the page's writing, not its story's.
  const itsOwn = (records: MutationRecord[]): boolean =>
    records.some((one) => one.target !== body || one.type !== "attributes");
  const changes = new MutationWatch((records) => heard(itsOwn(records)));
  const comings = new MutationWatch(() => {
    watch();
    moved();
  });
  /** The drawing and each layer of its document watched for their moves and sizes; the document's body for the layers that come and go. */
  function watch(): void {
    sizes.disconnect();
    changes.disconnect();
    for (const one of [body, ...layers()]) {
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
  if (!beside) {
    comings.observe(doc.body, { childList: true });
  }
  view.addEventListener("resize", resized);
  view.addEventListener(WINDOW_GREW, resized);
  doc.fonts.addEventListener("loadingdone", moved);
  for (const type of MOVES) {
    doc.addEventListener(type, happened, true);
  }
  const followed = new WeakSet<Animation>();
  return {
    changed: () => {
      const records = changes.takeRecords();
      const came = comings.takeRecords().length > 0;
      if (came) {
        watch();
      }
      return came || itsOwn(records);
    },
    moving: () => {
      const runs = [body, ...layers()]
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

const SIDES = ["top", "right", "bottom", "left"] as const;

/** Element `el` told how far a frame stands grown past each side (body.ts, page-style.ts); written only where it changes, for a write is a change of the tree. */
function grow(el: HTMLElement, by: Reach): void {
  for (const side of SIDES) {
    const next = by[side] ? `${by[side]}px` : "";
    if (el.style.getPropertyValue(`--layers-${side}`) !== next) {
      el.style.setProperty(`--layers-${side}`, next);
    }
  }
}

/** The data attribute a frame cut to its story's crop carries (ink.ts `holdCrop`): its cut holds its layers on every side, so it is never grown for them here. */
export const CUT_FRAME = "cawcoCut";

/** Every float drawing `body` and its document hold, read over the whole tree: one that adds nothing to the drawing's size (paint.ts passes an empty box over) stands on the window all the same. */
function floatsHeld(body: HTMLElement): HTMLElement[] {
  const layers = layersOnPage(body.ownerDocument);
  return [...floatsUnder(body), ...layers, ...layers.flatMap(floatsUnder)];
}

/** What a frame is held at: how far it grows, and how wide its drawing and layers are from the body's start. */
interface Measured extends Reach {
  across: number;
  /** How much of what it grows by at its end the drawing paints there in place: its body gives that way where its width is its window's ({@link atWindow}). */
  ends: number;
  /** How wide the drawing itself is ({@link LayersHeld.wide}). */
  ink: number | null;
}
const AT_REST: Measured = { ...NONE, across: 0, ends: 0, ink: null };

/** What the holder of a frame hears and says of its drawing ({@link holdLayers}). */
export interface Holding {
  /** Hears each measurement. */
  measured?: () => void;
  /** Hears the drawing stand elsewhere in its frame: further in, or less, by what it paints over and before itself. */
  moved?: () => void;
  /** Whether the drawing has come to rest once; unsaid as true. */
  rested?: () => boolean;
  /** The room the canvas page's own window gives the drawing, px, where it stands at it ({@link atWindow}). */
  room?: () => StoryScreen;
}

/**
 * Frame `frame` grown to hold everything drawing `body` shows past it: what
 * it paints in place past each side ({@link pastShown}), and every layer it
 * opened ({@link layersOf}) below it and past its end, as far as its
 * width's document's viewport shows each. The page scrolls to it, a picture holds it, and the view holding a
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
 * start, but for what it paints over or before itself, so no layer grows it
 * there; a frame cut to
 * its crop holds its layers in its cut (ink.ts `holdCrop`) and is not grown
 * here. A frame scaled on screen (Fit's zoom) is grown
 * in its own px. `beside`: its page draws other things beside it, and the
 * layers it opens stand over them: the frame holds what it paints in place
 * alone ({@link watchLayers}). The release lets it go.
 */
export function holdLayers(
  frame: HTMLElement,
  body: HTMLElement,
  { measured, moved: stoodElsewhere, rested, room }: Holding = {},
  beside = false
): LayersHeld {
  let asked = 0;
  let across = 0;
  let inkRead: InkRead = { at: 0, ink: null };
  /** What holds the body in from its frame's corner: the frame itself, or where it stands in its width's document (body.ts). */
  const within = frame.contains(body) ? frame : body.parentElement;
  /** What a picture laid over it stands in by ({@link LayersHeld.inset}). */
  let least: Inset = { left: 0, top: 0 };
  /** How big the drawing's document must be to draw all it shows (page-style.ts `.cawco-width-frame`), as last written; 0 where its window's own size does. */
  const drawn = { tall: 0, wide: 0 };
  function writeDrawn(tall: number, wide: number): void {
    if (tall === drawn.tall && wide === drawn.wide) {
      return;
    }
    Object.assign(drawn, { tall, wide });
    // Its window is to be as big: laid out in its screen from here on.
    const view = viewOf(body);
    const screen = screenIn(body);
    const wider = wide > screen.wide;
    if (tall > screen.tall || wider) {
      pinScreen(view, screen, wider);
    }
    frame.style.setProperty("--drawn-h", tall ? `${tall}px` : "");
    frame.style.setProperty("--drawn-w", wide ? `${wide}px` : "");
  }
  function write(next: Measured): void {
    const { bottom, left, right, top } = next;
    const past = SIDES.some((side) => next[side] > 0);
    const tall = top + body.offsetHeight + bottom - added;
    if (atWindow(body)) {
      // No wider than the room; its document is the room's own again once it fits it.
      const fits = tall <= screenIn(body).tall;
      writeDrawn(fits ? 0 : tall, 0);
      if (fits) {
        letScreen(viewOf(body));
      }
    } else if (past) {
      writeDrawn(tall, left + next.across);
    } else {
      writeDrawn(0, 0);
    }
    const was = grownBy(frame);
    // Its own document inherits nothing of the frame's.
    if (within && within !== frame) {
      grow(within, { top, left, right: next.ends, bottom: 0 });
    }
    if (SIDES.every((side) => next[side] === was[side])) {
      return;
    }
    if (past) {
      grown.set(frame, { top, right, bottom, left });
    } else {
      grown.delete(frame);
    }
    grow(frame, next);
    if (top !== was.top || left !== was.left) {
      stoodElsewhere?.();
    }
  }

  /** The drawing itself moved since it was last measured: what it stands at now is not its window's doing alone. */
  let itself = true;
  /** How tall the drawing and what it shows stood as last measured, and in what window. */
  let last: { screen: StoryScreen | null; tall: number; window: number } = {
    screen: null,
    tall: 0,
    window: 0,
  };
  let added = 0;
  /** What the window has added ({@link LayersHeld.added}), the drawing standing `tall` px with what it shows: none in a window no taller than its screen. */
  function windowAdds(tall: number): void {
    const view = viewOf(body);
    const { innerHeight } = view;
    const screen = screenIn(body);
    if (!sameScreen(screen, last.screen) || innerHeight <= screen.tall) {
      added = 0;
    } else if (innerHeight !== last.window && !itself) {
      added = Math.max(0, added + tall - last.tall);
    }
    last = { screen, tall, window: innerHeight };
    itself = false;
  }

  /** At the page's own window, what the drawing paints past its end stood by the body giving way, as last measured ({@link endsGiven}). */
  let given = { over: 0, vain: false, wide: 0, window: 0 };
  /**
   * How far the body gives way at its end for the `over` px it paints past
   * it, where its width is its window's: that far, but not for what follows
   * the window and never the body (a bar of `100vw`). That reaches further
   * past by as much as the body gave, so it was given in vain, and the
   * window cuts it as the app's does.
   */
  function endsGiven(over: number): number {
    if (!atWindow(body)) {
      return over;
    }
    const window = viewOf(body).innerWidth;
    const wide = body.offsetWidth;
    const less = window === given.window ? given.wide - wide : 0;
    given = {
      over,
      vain:
        window === given.window &&
        (given.vain || (less > 0 && over - given.over >= less - 1)),
      wide,
      window,
    };
    return given.vain ? 0 : over;
  }

  function measure(): Measured {
    const rect = rectOf(frame);
    const at = rectOf(body);
    // Page px to the drawing's own: its frame's zoom.
    const scale = body.offsetWidth > 0 ? at.width / body.offsetWidth || 1 : 1;
    const was = grownBy(frame);
    // Its own box: as it stands, less what it is grown by now.
    const box = {
      left: rect.left + was.left * scale,
      top: rect.top + was.top * scale,
      right: rect.right - was.right * scale,
      bottom: rect.bottom - was.bottom * scale,
    };
    const painted = paintedIn(body);
    const ink = inkWidth(body, painted);
    const shown = beside
      ? null
      : layersBox(layersWith(body, painted.floats), windowOf(body));
    const reach = reachPast(box, shown);
    const px = (page: number) => (page > 0.5 ? Math.ceil(page / scale) : 0);
    const past = pastShown(body, painted, {
      left: (at.left - box.left) / scale,
      top: (at.top - box.top) / scale,
    });
    const ends = endsGiven(past.right);
    return {
      across: Math.max(
        ink,
        ends && body.offsetWidth + ends,
        shown ? px(shown.right - at.left) : 0
      ),
      bottom: Math.max(px(reach.bottom), past.bottom),
      ends,
      ink: ink < body.offsetWidth ? ink : null,
      left: Math.max(past.left, least.left),
      right: Math.max(px(reach.right), ends),
      top: Math.max(past.top, least.top),
    };
  }

  /** What the frame is held at while `runs` move in it: at what they show now and at their end both, or their end alone until it has rested. */
  function held(runs: readonly Animation[]): Measured {
    if (runs.length === 0) {
      return measure();
    }
    const end = atEnd(runs, measure);
    if (rested?.() === false) {
      return end;
    }
    const shown = measure();
    return {
      across: Math.max(end.across, shown.across),
      bottom: Math.max(end.bottom, shown.bottom),
      ends: Math.max(end.ends, shown.ends),
      ink:
        end.ink === null || shown.ink === null
          ? null
          : Math.max(end.ink, shown.ink),
      left: Math.max(end.left, shown.left),
      right: Math.max(end.right, shown.right),
      top: Math.max(end.top, shown.top),
    };
  }

  /** The drawing's floats as last read, the screen they stand in, and the width they were read at: read again once the drawing changes itself, for a walk of its tree costs what a measurement does. */
  let standing: HTMLElement[] | null = null;
  let stoodIn: StoryScreen | null = null;
  /** Each float stood in the screen the document is held to (screen.ts), where it is held to one. */
  function standFloats(): void {
    const view = viewOf(body);
    if (!pinned(view)) {
      standing = null;
      stoodIn = null;
      return;
    }
    const screen = screenOf(view);
    if (itself || !standing || screen.wide !== stoodIn?.wide) {
      standing = floatsHeld(body);
    }
    standInScreen(view, standing);
    stoodIn = screen;
    // The marks it stands them by are no change of the story's.
    watch.changed();
  }

  /** The size the drawing and its window stood at as last measured. */
  let seen = "";
  const sizeNow = (): string => {
    const { innerHeight, innerWidth } = viewOf(body);
    return [body.offsetWidth, body.offsetHeight, innerWidth, innerHeight].join(
      " "
    );
  };

  function now(): void {
    const view = viewOf(body);
    if (room && atWindow(body) && pinned(view)) {
      // Held to the room as it stands now: the person may have given it another.
      pinScreen(view, room());
    }
    if (
      !(frame.isConnected && frame.checkVisibility()) ||
      CUT_FRAME in frame.dataset
    ) {
      cancelAnimationFrame(asked);
      asked = 0;
      standFloats();
      added = 0;
      write(AT_REST);
      return;
    }
    if (!atWindow(body) && screenIn(body).wide !== last.screen?.wide) {
      // At a new width it is read in that width's screen first, as it was mounted.
      writeDrawn(0, 0);
    }
    // What changed up to now, and what a new screen just told the story, is in what is measured next.
    itself = watch.changed() || itself;
    cancelAnimationFrame(asked);
    asked = 0;
    standFloats();
    const runs = watch.moving();
    const next = held(runs);
    across = next.left + next.across;
    inkRead = { at: body.offsetWidth, ink: next.ink };
    itself ||= runs.length > 0;
    windowAdds(body.offsetHeight + next.bottom);
    write(next);
    if (pinned(view) && !stoodIn) {
      standFloats();
    }
    seen = sizeNow();
    measured?.();
  }
  function soon(moved: boolean): void {
    // A size heard of what was measured at it already, with no layer on the page whose own it may be.
    if (
      !moved &&
      seen === sizeNow() &&
      (beside || layersOnPage(body.ownerDocument).length === 0)
    ) {
      return;
    }
    itself ||= moved;
    asked ||= requestAnimationFrame(now);
  }
  const watch = watchLayers(body, soon, beside);
  now();
  return {
    across: () => across,
    added: () => added,
    inset: (by) => {
      if (by.left !== least.left || by.top !== least.top) {
        least = by;
        now();
      }
    },
    now,
    release: () => {
      cancelAnimationFrame(asked);
      watch.release();
      write(AT_REST);
      writeDrawn(0, 0);
      if (atWindow(body)) {
        letScreen(viewOf(body));
      }
    },
    wide: () => inkRead,
  };
}
