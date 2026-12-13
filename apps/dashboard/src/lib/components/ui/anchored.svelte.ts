/**
 * Where a kit floating layer stands (a popover, a dropdown or context menu
 * and their submenus, a select's list, a tooltip, a hanging card): on the
 * element it opens from, by CSS anchor positioning (core anchor-names.ts).
 * No script places it, so a scroll, a resize or a font arriving moves it
 * with its anchor and runs nothing here. bits-ui draws each layer through
 * its static part (`ContentStatic`), which keeps its focus, Escape, a press
 * outside, nesting and ARIA, and places nothing.
 *
 * The layer is a fixed box round the surface (`data-kit-layer`), its anchor
 * the element named for it: the site's (`customAnchor`), the pointer's
 * point for a context menu (`atPointer`), else the control bits-ui points
 * at the surface while it is open (`aria-controls`, a tooltip's
 * `aria-describedby`). It stands on that anchor's part inside its room
 * (`makeSeat`), so an anchor half out of the viewport never carries the
 * layer out with it. It stands on its preferred side
 * (`position-area`), `sideOffset` off its anchor and `collisionPadding`
 * clear of the viewport's edges, as margins; where that does not hold it,
 * it turns to the other side, then the other end, in that order
 * (`position-try-fallbacks`, design.css's `@position-try` rules: the
 * platform's own order), and where neither holds it whole it stands on
 * that side centred on its anchor and kept inside the viewport, its height
 * capped there and what it holds scrolling (`--kit-span-block`). A submenu
 * that fits on neither side of its row hangs from the row's foot
 * (`below`).
 *
 * Once at each open, after the browser has placed it, the side it took is
 * read and written on the surface as `data-side` (with `data-align`, its
 * `transform-origin` at its anchor as `--kit-origin`, and where an arrow
 * meets the anchor's centre as `--kit-arrow-at`), so the pop motion rises
 * from the side it opened on: the surface stands in its closed look while
 * it is placed (`data-placing`, popover-content.svelte's `popMotion`) and
 * opens from there with the side known. In a browser whose anchors stand
 * where their element is laid out rather than where its transforms draw it
 * (core `needsShifts`: Firefox, Safari 26), the layer is moved
 * by the anchor's transform then too, never on a frame of its own.
 */

import {
  type Anchorable,
  anchorable,
  anchorName,
  nameOff,
  nameOn,
  readOwnNames,
  shiftTranslate,
  transformShifts,
} from "@cawco/core/anchor-names";
import { bringIntoView } from "@cawco/core/bring-into-view";
import { untrack } from "svelte";
import type { Attachment } from "svelte/attachments";
import { createAttachmentKey } from "svelte/attachments";
import type { HTMLAttributes } from "svelte/elements";
import { frameObserver } from "#lib/platform/frame-observer.js";
import { PLACED, type Placed } from "#lib/platform/layer-placed.js";
import { dur, ease, motionOk } from "#lib/platform/motion/curves.svelte.js";
import { browser } from "$app/env";
import { held, ownPresses, raise, topLayer } from "./top-layer.js";

type LayerSide = "top" | "right" | "bottom" | "left";
type LayerAlign = "start" | "center" | "end";

/** A box whose left and width are one element's, its top and height another's. */
export interface AnchorPair {
  x: Element | string;
  y: Element | string;
}

/**
 * A box inside an element that is no element of its own (a caret in a
 * field): where it stands now (`rect`), kept at that offset from the
 * element's corner as the element moves.
 */
export interface AnchorSpot {
  rect: () => DOMRect;
  within: Element;
}

/** How a layer stands on its anchor. */
export interface Placement {
  /**
   * Its anchor stands in the screen's lower half, so the room above it is
   * the larger: where neither side holds it whole, it stands above its
   * anchor first, capped there (read at each placing, never set by a site).
   */
  above?: boolean;
  /** Its end on the anchor's side: the start, the centre or the end. */
  align?: LayerAlign;
  /** Along that side, off its aligned end. */
  alignOffset?: number;
  /** It opens at the pointer's point (a context menu). */
  atPointer?: boolean;
  /** Where neither side holds it, it hangs from its anchor's foot (a submenu on a phone). */
  below?: boolean;
  /**
   * Where its own side does not hold it, it stands beside what it points
   * at (`pointsAt`, else its anchor), at its end side then its start, its
   * top on that element's top, before it turns to its anchor's other side
   * (design.css `--kit-beside-end`, `--kit-beside-start`): a question about
   * an element, whose page above the element is what is judged with it.
   */
  beside?: boolean;
  /** How far it keeps clear of the viewport's edges. */
  collisionPadding?: number;
  /**
   * What it stands on, when not the control that opens it: an element, a
   * selector (none, or null, for its trigger); or a box across one element
   * and along another
   * (`x` its left and width, `y` its top and height: a usage cell's row).
   */
  customAnchor?: Element | string | AnchorPair | AnchorSpot | null;
  /** It never turns to its anchor's other side (a card that hangs from its anchor), only along it, capped where it runs past the screen. */
  fixedSide?: boolean;
  /**
   * With an arrow: what the arrow points at, when not its anchor's centre:
   * an element inside the anchor it stands beside (a badge in the card the
   * float stands clear of), by element or selector.
   */
  pointsAt?: Element | string;
  /** The side of its anchor it would stand on. */
  side?: LayerSide;
  /** How far off its anchor it stands. */
  sideOffset?: number;
  /**
   * It spans the room it stands in across, less `collisionPadding` each
   * side, above or below its anchor: a popover under the phone line
   * (DESIGN.md, Breakpoints). The room is its containing block: the
   * viewport, or the box that holds a layer drawn in place.
   */
  spans?: boolean;
}

/** What a kit content takes from its site of where its layer stands. */
export type LayerPlacement = Pick<
  Placement,
  | "align"
  | "alignOffset"
  | "collisionPadding"
  | "customAnchor"
  | "beside"
  | "fixedSide"
  | "pointsAt"
  | "side"
  | "sideOffset"
  | "spans"
>;

/** Every layer's anchor names are its own kind's (core anchor-names `anchorName`). */
const KIND = "kit-anchor";

/** A surface's `data-state` while it is open (a tooltip's says how it opened). */
const OPEN_STATES = new Set(["open", "delayed-open", "instant-open"]);

const isOpen = (el: Element | null): boolean =>
  !!el && OPEN_STATES.has(el.getAttribute("data-state") ?? "");

/** The surface a layer holds: bits-ui's element, which says its state. */
const surfaceOf = (layer: HTMLElement): HTMLElement | null =>
  layer.querySelector<HTMLElement>(":scope > [data-state]");

/**
 * The control bits-ui points at an open surface: a popover's, a menu's, a
 * submenu's and a select's trigger name it (`aria-controls`), a tooltip's
 * trigger is described by it (`aria-describedby`).
 */
function triggerOf(surface: HTMLElement): Element | null {
  if (!surface.id) {
    return null;
  }
  const id = CSS.escape(surface.id);
  return surface.ownerDocument.querySelector(
    `[aria-controls~="${id}"], [aria-describedby~="${id}"]`
  );
}

/* ----------------------------------------------------- the pointer's point */

/**
 * Where the last context menu was asked for: a right press or the menu key
 * (`contextmenu`), or a finger or pen pressed on a context menu's trigger,
 * where bits-ui's long press opens it if the press is held
 * (`ContextMenuTriggerState`, patches/bits-ui). A menu takes it as it
 * opens (`seek`). A `contextmenu` while a menu stands open asks it again
 * (a second right press moves it there); a press asks nothing of a menu
 * already open, so a finger's tap on an open menu's item leaves the menu
 * standing where it opened.
 */
let pointer: { x: number; y: number } | null = null;
/** Every open-at-the-pointer layer's point, moved with each `contextmenu`. */
const points = new Set<HTMLElement>();
let heard = false;

function hearPointer(): void {
  if (heard) {
    return;
  }
  heard = true;
  const options = { capture: true, passive: true } as const;
  document.addEventListener(
    "contextmenu",
    (event) => {
      pointer = { x: event.clientX, y: event.clientY };
      for (const point of points) {
        setPoint(point);
      }
    },
    options
  );
  document.addEventListener(
    "pointerdown",
    (event) => {
      if (
        event.pointerType !== "mouse" &&
        event.target instanceof Element &&
        event.target.closest("[data-context-menu-trigger]")
      ) {
        pointer = { x: event.clientX, y: event.clientY };
      }
    },
    options
  );
}

function setPoint(point: HTMLElement): void {
  point.style.left = `${pointer?.x ?? 0}px`;
  point.style.top = `${pointer?.y ?? 0}px`;
}

/**
 * A 0×0 box at the pointer's point, for a context menu to stand on: just
 * before the layer, so it is laid out before it (a fixed anchor of a fixed
 * box comes first in tree order).
 *
 * It and the boxes a spot or a pair stands (`makeSpot`, `makeProxy`) draw
 * nothing of their own, and stay visible: an anchor box with `visibility:
 * hidden` counts as not visible, and Chromium hides a layer whose anchor is
 * not visible (`position-visibility`'s initial `anchors-visible`). Hidden,
 * every context menu opened and stood open, unseen and taking no press
 * (measured on Chrome 159: the menu's item read `elementFromPoint` as the
 * row under it until the point was made visible). A point is fixed, so no
 * scroll takes it out of sight (`inSight`).
 */
function makePoint(layer: HTMLElement): HTMLElement {
  hearPointer();
  const point = document.createElement("div");
  point.dataset.kitPoint = "";
  point.style.cssText = "position:fixed;width:0;height:0;pointer-events:none";
  setPoint(point);
  layer.before(point);
  points.add(point);
  return point;
}

/**
 * A box at `spot`'s place inside its element, standing on the element by
 * anchor positioning at that offset from its corner, for a layer to stand
 * on: just before the layer, as a point is. `move` sets it where the spot
 * is now.
 */
function makeSpot(
  layer: HTMLElement,
  within: Anchorable
): { box: HTMLElement; drop: () => void; move: (spot: AnchorSpot) => void } {
  const name = anchorName(KIND);
  nameOn(within, name);
  const box = document.createElement("div");
  box.dataset.kitPoint = "";
  layer.before(box);
  return {
    box,
    move: (spot) => {
      const at = spot.rect();
      const of = within.getBoundingClientRect();
      box.style.cssText = `position:fixed;pointer-events:none;margin:0;left:calc(anchor(${name} left) + ${at.left - of.left}px);top:calc(anchor(${name} top) + ${at.top - of.top}px);width:${at.width}px;height:${at.height}px`;
    },
    drop: () => {
      box.remove();
      nameOff(within, name);
    },
  };
}

/**
 * A box across `x` and along `y` (an `AnchorPair`), standing on both by
 * anchor positioning, for a layer to stand on: just before the layer, as a
 * point is.
 */
function makeProxy(
  layer: HTMLElement,
  x: Anchorable,
  y: Anchorable
): { box: HTMLElement; drop: () => void } {
  const across = anchorName(KIND);
  const along = anchorName(KIND);
  nameOn(x, across);
  nameOn(y, along);
  const box = document.createElement("div");
  box.dataset.kitPoint = "";
  box.style.cssText = `position:fixed;pointer-events:none;margin:0;left:anchor(${across} left);right:anchor(${across} right);top:anchor(${along} top);bottom:anchor(${along} bottom)`;
  layer.before(box);
  return {
    box,
    drop: () => {
      box.remove();
      nameOff(x, across);
      nameOff(y, along);
    },
  };
}

/**
 * The box a layer stands on: its anchor's part inside the layer's room (the
 * viewport, or the frame that holds it), `gutter` in from each edge, by
 * anchor positioning on the anchor named `of`; named `name` itself, for the
 * layer to stand on. It stands in the kit's own box (`seatsIn`), or just
 * before a layer a frame holds (`seatFor`).
 *
 * The position-area grid runs to its anchor's edge where the anchor runs
 * past its room (CSS Anchor Positioning 1, "Resolving the Position Area
 * Grid"), so a layer on an anchor half out of the viewport had an area half
 * out of it too, never overflowed it, and tried none of its fallbacks: a
 * session tab scrolled half past the phone's right edge opened its menu
 * 57px past it (iOS 27.2, 402px wide). On the part kept inside, its area
 * ends at the room's edge, and a layer too wide for it turns.
 *
 * It stands on its anchor as a layer does, so where the engine hides a box
 * whose anchor is out of sight (`position-visibility`, Chromium) it hides
 * the seat, and the layer with it (`makePoint`). Every engine's layer is
 * hidden by the kit then too (`inSight`).
 */
function makeSeat(
  layer: HTMLElement,
  of: string,
  name: string
): { box: HTMLElement; keep: (gutter: number) => void } {
  const box = layer.ownerDocument.createElement("div");
  box.dataset.kitPoint = "";
  return {
    box,
    keep: (gutter) => {
      const kept = (edge: LayerSide) =>
        `${edge}:clamp(${gutter}px, anchor(${edge}), calc(100% - ${gutter}px))`;
      box.style.cssText = `position:fixed;pointer-events:none;margin:0;position-anchor:${of};anchor-name:${name};${kept("top")};${kept("right")};${kept("bottom")};${kept("left")}`;
    },
  };
}

/** The box every seat of a layer in the top layer stands in ({@link seatsIn}). */
let seats: HTMLElement | null = null;

/**
 * Where a layer's seat stands: one empty box of the kit's own at the body's
 * end, so a seat put back in it as its anchor scrolls (`follow`) restyles
 * that box alone. A child put in the body or taken from it restyled the
 * whole page: about 200ms apiece in Mobile Safari on a conversation of
 * 4,650 elements, 2ms inside a button (iOS 18.5 Simulator, 2026-12-13).
 * Seen, as a seat must be (`makePoint`), and no containing block of its
 * own (no transform, no `contain`), so a seat in it is fixed to the
 * viewport. A layer in the top layer is laid out after the whole page, so
 * a seat here, after the layer in the tree, is laid out before it.
 */
function seatsIn(doc: Document): HTMLElement {
  if (seats?.isConnected && seats.ownerDocument === doc) {
    return seats;
  }
  seats = doc.createElement("div");
  seats.dataset.kitSeats = "";
  seats.style.cssText =
    "all:initial;position:fixed;top:0;left:0;width:0;height:0;pointer-events:none";
  doc.body.append(seats);
  return seats;
}

/**
 * Its seat put where it stands, laid out before the layer: in the kit's box
 * (`seatsIn`), or, for a layer a frame holds in the page (top-layer.ts
 * `held`, a states file's frame), just before the layer, after a point, a
 * spot or a pair it stands on, as a fixed anchor of a fixed box in one
 * layer must come before it in the tree; and in the frame's room, clamped
 * to it. `again`: taken out and put back, so it is laid out on its anchor
 * where it is now.
 */
function seatFor(layer: HTMLElement, box: HTMLElement, again = false): void {
  if (again) {
    box.remove();
  }
  if (held(layer)) {
    if (box.nextElementSibling !== layer) {
      layer.before(box);
    }
    return;
  }
  const home = seatsIn(layer.ownerDocument);
  if (box.parentElement !== home) {
    home.append(box);
  }
}

/**
 * Whether a seat drawn at `drawn` stands elsewhere than a layout now would
 * put it: on its anchor's box `at`, each edge kept `gutter` inside the
 * viewport. A scroll moves a seat by the offset its anchor took at its last
 * layout, which is where a layout would put it while its anchor stands
 * inside the room; only an anchor running past the room's edge has a clamp
 * the shift leaves behind.
 */
function seatStale(drawn: DOMRect, at: DOMRect, gutter: number): boolean {
  const room = document.documentElement;
  const keep = (v: number, size: number) =>
    Math.min(Math.max(v, gutter), size - gutter);
  const left = keep(at.left, room.clientWidth);
  const top = keep(at.top, room.clientHeight);
  const width = Math.max(0, keep(at.right, room.clientWidth) - left);
  const height = Math.max(0, keep(at.bottom, room.clientHeight) - top);
  return [
    drawn.left - left,
    drawn.top - top,
    drawn.width - width,
    drawn.height - height,
  ].some((off) => Math.abs(off) > 0.5);
}

/* ----------------------------------------------------------- the CSS side */

const BLOCK = new Set<LayerSide>(["top", "bottom"]);
const OPPOSITE: Record<LayerSide, LayerSide> = {
  top: "bottom",
  bottom: "top",
  left: "right",
  right: "left",
};

/** Its margins: `sideOffset` toward the anchor, `collisionPadding` toward the viewport, `alignOffset` along its aligned end. */
function marginsOf(place: Placement): Record<LayerSide, number> {
  const side = place.side ?? "bottom";
  const align = place.align ?? "center";
  const gutter = place.collisionPadding ?? 0;
  const shift = place.alignOffset ?? 0;
  const margin: Record<LayerSide, number> = {
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  };
  margin[OPPOSITE[side]] = place.sideOffset ?? 0;
  margin[side] = gutter;
  const [crossStart, crossEnd]: LayerSide[] = BLOCK.has(side)
    ? ["left", "right"]
    : ["top", "bottom"];
  margin[crossStart] = align === "start" ? shift : gutter;
  margin[crossEnd] = align === "end" ? shift : gutter;
  return margin;
}

/**
 * Where it may stand when its own place does not hold it, at most five
 * (Chromium tries no more: a sixth never stood). Beside the anchor: its
 * other side and its other end; then spanning the viewport across, centred
 * on the anchor and kept inside it, its height capped (the rule's bottom,
 * flipped for the top). A capped span always fits, so the first one tried
 * is where it stands: the side with more room (`above`, read at each
 * placing), as Floating UI's flip falls back to the placement that fits
 * best. Tried on its own side first, a layer whose anchor stood near the
 * screen's foot opened under it squeezed to the strip left there, with the
 * screen's room above it (New Session's permission chip on a phone: 183px
 * of its 300, Auto and Full Send cut off, 580px free above).
 */
function blockFallbacks(place: Placement, side: LayerSide): string[] {
  const below = "--kit-span-block";
  const over = `${below} flip-block`;
  const centred = (place.align ?? "center") === "center";
  if (place.fixedSide) {
    return [
      ...(centred ? [] : ["flip-inline"]),
      side === "bottom" ? below : over,
    ];
  }
  return [
    "flip-block",
    ...(centred ? [] : ["flip-inline", "flip-block flip-inline"]),
    ...((place.above ?? side === "top") ? [over, below] : [below, over]),
  ];
}

/**
 * Beside the anchor across (a submenu, a tooltip at its side): its other
 * side; then centred along the anchor and kept inside the viewport, its
 * height capped, on either side; where neither side holds it, below its
 * anchor or above it (`above`), spanning the viewport across.
 */
function inlineFallbacks(place: Placement, side: LayerSide): string[] {
  const span = "--kit-span-inline";
  const near = side === "right" ? span : `${span} flip-inline`;
  const far = side === "right" ? `${span} flip-inline` : span;
  const below = ["--kit-below", "--kit-below flip-block"];
  return [
    ...(place.fixedSide ? [] : ["flip-inline"]),
    near,
    ...(place.fixedSide ? [] : [far]),
    ...(place.below && place.above ? below.reverse() : []),
    ...(place.below && !place.above ? below : []),
  ];
}

/**
 * The layer's own placement, as inline style: its area beside the anchor,
 * its margins and the fallbacks it tries, in order. The `@position-try`
 * rules are design.css's; they read `--kit-offset` and `--kit-gutter`.
 */
function placeStyle(given: Placement): Record<string, string> {
  // Spanning its room, it stands centred above or below its anchor.
  const place: Placement = given.spans
    ? {
        ...given,
        align: "center",
        side: BLOCK.has(given.side ?? "bottom") ? given.side : "bottom",
      }
    : given;
  const side = place.side ?? "bottom";
  const align = place.align ?? "center";
  const block = BLOCK.has(side);
  // The other axis: a start-aligned layer spans from the anchor's start on
  // (its start on the anchor's), an end-aligned one to its end.
  const span = block
    ? { start: "span-right", center: "span-all", end: "span-left" }[align]
    : { start: "span-bottom", center: "span-all", end: "span-top" }[align];
  const margin = marginsOf(place);
  const fallbacks = block
    ? blockFallbacks(place, side)
    : inlineFallbacks(place, side);
  // Beside what it points at before its anchor's other side, within the
  // five tries Chromium makes: a side that holds it whole always takes it,
  // so over its anchor is only where neither side does.
  const tried =
    place.beside && side === "bottom"
      ? [
          "--kit-beside-end",
          "--kit-beside-end-kept",
          "--kit-beside-start",
          "--kit-beside-start-kept",
          "flip-block",
        ]
      : fallbacks;
  return {
    "position-area": `${side} ${span}`,
    "margin-top": `${margin.top}px`,
    "margin-right": `${margin.right}px`,
    "margin-bottom": `${margin.bottom}px`,
    "margin-left": `${margin.left}px`,
    // Tried in the order written, its own place first: the platform's own
    // rule (CSS Anchor Positioning, `position-try-order: normal`), as
    // Floating UI's flip and the OS menus do. The owner, 2026-12-01, asked
    // whether a primitive already decides this: it does, and the kit had
    // overridden it with `most-block-size`, which sorts the base side in
    // too, so a top tooltip in the screen's upper half opened below.
    "position-try-fallbacks": tried.join(", "),
    // Its room's width (its area's, which spans it), less its margins.
    "inline-size": place.spans
      ? `calc(100% - ${margin.left + margin.right}px)`
      : "",
    "--kit-offset": `${place.sideOffset ?? 0}px`,
    "--kit-gutter": `${place.collisionPadding ?? 0}px`,
  };
}

/* ------------------------------------------------------- read at an open */

/**
 * The field a layer holds with the focus, brought into sight inside it (its
 * surface scrolls what it holds) once it is placed: placed again on less
 * room, its height capped, the field the person types in stayed under the
 * cap.
 */
function focusInSight(layer: HTMLElement): void {
  const focused = document.activeElement;
  if (focused instanceof HTMLElement && layer.contains(focused)) {
    bringIntoView(focused);
  }
}

/**
 * Every open layer's answer to the window resizing (`anchored`'s
 * `resized`), told whether the window's width changed with it (the phone
 * turned).
 */
const resizes = new Set<(turned: boolean) => void>();
let hearsResize = false;

/** The window's resize heard once, for every open layer. */
function hearResize(): void {
  if (hearsResize) {
    return;
  }
  hearsResize = true;
  let width = innerWidth;
  addEventListener(
    "resize",
    () => {
      const turned = innerWidth !== width;
      width = innerWidth;
      for (const one of resizes) {
        one(turned);
      }
    },
    { passive: true }
  );
}

/** An open layer's answer to a scroll: whether it moved its anchor, and its placing again. */
interface Follower {
  follow: () => void;
  moves: (target: Node) => boolean;
}

/** Every open layer, placed again when a scroll moves its anchor (`anchored`'s `follow`). */
const followers = new Set<Follower>();
/** The open layers a scroll moved since the last frame. */
const moved = new Set<Follower>();
let followFrame = 0;
let hearsScroll = false;

/** Each layer a scroll moved, placed again once, in the next frame's callbacks. */
function followMoved(): void {
  followFrame = 0;
  const now = [...moved];
  moved.clear();
  for (const one of now) {
    one.follow();
  }
}

/**
 * Every scroll heard once, for every open layer: a layer whose anchor it
 * moved is placed again in the next frame, however many scroll events came
 * in that frame. The scroll event's target is all it reads.
 */
function hearScroll(): void {
  if (hearsScroll) {
    return;
  }
  hearsScroll = true;
  document.addEventListener(
    "scroll",
    (event) => {
      const { target } = event;
      if (!(target instanceof Node)) {
        return;
      }
      for (const one of followers) {
        if (one.moves(target)) {
          moved.add(one);
        }
      }
      if (moved.size > 0 && followFrame === 0) {
        followFrame = requestAnimationFrame(followMoved);
      }
    },
    { capture: true, passive: true }
  );
}

/**
 * Whether what a layer stands on is in sight: each element the observer
 * last reported, by whether it intersects the viewport through every box
 * that clips it. A layer is in sight while all of them are.
 */
const allSeen = (seen: Map<Element, boolean>): boolean =>
  [...seen.values()].every(Boolean);

/** An `overflow` that scrolls what the box holds. */
const SCROLLS = /auto|scroll/u;

/**
 * Each box in `layer` that scrolls what it holds, made again by the
 * browser: held unscrollable (`data-scroll-renew`, design.css) for two
 * frames, then let go.
 *
 * Mobile Safari (iOS 27.2) leaves a layer's scrolling contents unpainted
 * after the phone turns while the layer is hidden for its anchor (by the
 * engine, `position-visibility`, and the kit, `inSight`): the turn's first layout, before any script,
 * lays the window out at its new size with the anchor out of sight in what
 * scrolls it (New Session's chips, past the foot of a landscape sheet), so
 * the layer is hidden; brought back into sight (`resized`), the layer draws
 * its surface and none of its rows, in landscape and again turned back,
 * until it is shut and opened again, while the rows stand laid out, opaque
 * and pressable. A scroller held unscrollable is no scroller for WebKit,
 * which takes its scrolling layer down; let go, it builds it again, and
 * paints the rows into it.
 */
function renewScrollers(layer: HTMLElement): void {
  const scrollers = [layer, ...layer.querySelectorAll<HTMLElement>("*")].filter(
    (box) => SCROLLS.test(getComputedStyle(box).overflowY)
  );
  for (const box of scrollers) {
    box.setAttribute("data-scroll-renew", "");
  }
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      for (const box of scrollers) {
        box.removeAttribute("data-scroll-renew");
      }
    })
  );
}

/**
 * The side the drawn layer stands on of its drawn anchor, the axis of the
 * one it would take looked at first (a 0×0 point is clear of a layer on
 * two sides at once); its preferred one where it overlaps.
 */
function sideOf(layer: DOMRect, anchor: DOMRect, wanted: LayerSide): LayerSide {
  const near = 1;
  const clear: Record<LayerSide, boolean> = {
    bottom: layer.top >= anchor.bottom - near,
    top: layer.bottom <= anchor.top + near,
    right: layer.left >= anchor.right - near,
    left: layer.right <= anchor.left + near,
  };
  const order: LayerSide[] = BLOCK.has(wanted)
    ? ["bottom", "top", "right", "left"]
    : ["right", "left", "bottom", "top"];
  return order.find((one) => clear[one]) ?? wanted;
}

/** Which of its ends the drawn layer lines up with its anchor's, along the side it stands on. */
function alignOf(layer: DOMRect, anchor: DOMRect, side: LayerSide): LayerAlign {
  const near = 1;
  const block = BLOCK.has(side);
  const [ls, le, as, ae] = block
    ? [layer.left, layer.right, anchor.left, anchor.right]
    : [layer.top, layer.bottom, anchor.top, anchor.bottom];
  if (Math.abs(ls - as) <= near) {
    return "start";
  }
  if (Math.abs(le - ae) <= near) {
    return "end";
  }
  return "center";
}

/** The anchor's centre, on the layer's edge that faces it, in the layer's own box (px), within it. */
function meetOf(layer: DOMRect, anchor: DOMRect, side: LayerSide) {
  const clamp = (v: number, max: number) => Math.min(Math.max(v, 0), max);
  const x = clamp(anchor.left + anchor.width / 2 - layer.left, layer.width);
  const y = clamp(anchor.top + anchor.height / 2 - layer.top, layer.height);
  switch (side) {
    case "bottom":
      return { x, y: 0, along: x };
    case "top":
      return { x, y: layer.height, along: x };
    case "right":
      return { x: 0, y, along: y };
    case "left":
      return { x: layer.width, y, along: y };
  }
}

/** Where it meets its anchor, written on the surface: its transform-origin and its arrow's place. */
function meetAt(
  surface: HTMLElement,
  meet: { along: number; x: number; y: number }
): void {
  surface.style.setProperty("--kit-origin", `${meet.x}px ${meet.y}px`);
  surface.style.setProperty("--kit-arrow-at", `${meet.along}px`);
}

/** The point of the anchor its layer stands on: the middle of the side it faces. */
const facing: Record<LayerSide, { x: number; y: number }> = {
  bottom: { x: 0.5, y: 1 },
  top: { x: 0.5, y: 0 },
  right: { x: 1, y: 0.5 },
  left: { x: 0, y: 0.5 },
};

/** A layer's glide to a new anchor, by its animation's id. */
const GLIDE = "kit-anchor-glide";

/** The box moved to a new anchor, gliding there from where it was drawn, on the compositor. */
function glideFrom(layer: HTMLElement, from: DOMRect): void {
  const to = layer.getBoundingClientRect();
  const x = from.left - to.left;
  const y = from.top - to.top;
  if (Math.abs(x) >= 0.5 || Math.abs(y) >= 0.5) {
    layer.animate(
      [{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }],
      {
        id: GLIDE,
        duration: dur("--duration-slow"),
        easing: ease("--ease-drawer"),
      }
    );
  }
}

/**
 * The layer's box where it stands, not where its glide draws it on the way
 * there: a side read mid-glide, from where it was drawn, read the side it
 * left (a float gliding down past its next anchor read itself above it).
 */
function landedBox(layer: HTMLElement): DOMRect {
  const box = layer.getBoundingClientRect();
  if (!layer.getAnimations().some((one) => one.id === GLIDE)) {
    return box;
  }
  const drawn = new DOMMatrixReadOnly(getComputedStyle(layer).transform);
  return new DOMRect(box.x - drawn.e, box.y - drawn.f, box.width, box.height);
}

/**
 * Layers placed at their open, waiting for their closed look to take the
 * side they opened on before they let go of it: their style is taken once,
 * for all of them, after the writes of every layer placed in the same
 * delivery, then each lets go of its closed look (`data-placing`) and says
 * where it stands. Each read on its own restyled the page under the writes
 * of the layers before it (the design board's mount: 17 restyles, 85ms).
 */
const opening: {
  detail: Placed;
  layer: HTMLElement;
  surface: HTMLElement;
}[] = [];

/** Lets go of every layer waiting in `opening`, after one style pass. */
function letGoOpening(): void {
  const now = opening.splice(0);
  const [first] = now;
  if (!first) {
    return;
  }
  // Its closed look takes the side before it opens from it: one read styles
  // the whole page, every waiting surface with it.
  getComputedStyle(first.surface).getPropertyValue("translate");
  for (const { layer, detail } of now) {
    delete layer.dataset.placing;
    layer.dispatchEvent(new CustomEvent<Placed>(PLACED, { detail }));
  }
}

/** `layer` lets go of its closed look once the delivery's layers are all written. */
function letGoOnceStyled(
  layer: HTMLElement,
  surface: HTMLElement,
  detail: Placed
): void {
  opening.push({ layer, surface, detail });
  if (opening.length === 1) {
    queueMicrotask(letGoOpening);
  }
}

/** The name moved from one anchor to the next. */
function rename(
  from: Anchorable | null,
  to: Anchorable | null,
  name: string
): void {
  if (from) {
    nameOff(from, name);
  }
  if (to) {
    nameOn(to, name);
  }
}

/** An element a site names: a selector is looked up. */
const found = (at: Element | string): Element | null =>
  typeof at === "string" ? document.querySelector(at) : at;

/** What a layer's arrow meets: the element its site points it at, else its anchor. */
const aimOf = (place: Placement, anchor: DOMRect): DOMRect =>
  (place.pointsAt && found(place.pointsAt)?.getBoundingClientRect()) || anchor;

/** The box a placing's probes stand in ({@link probesIn}). */
let probes: HTMLElement | null = null;

/**
 * Where a placing's probes stand (core `transformShifts`): one empty fixed
 * box of the kit's own, so a probe added and taken away restyles that box
 * alone. Added to the body and taken from it, each probe restyled the whole
 * page: about 200ms apiece in Mobile Safari on an idle conversation of
 * 4,650 elements, 2ms inside a button (iOS 18.5 Simulator, 2026-12-13).
 */
function probesIn(doc: Document): HTMLElement {
  if (probes?.isConnected && probes.ownerDocument === doc) {
    return probes;
  }
  probes = doc.createElement("div");
  probes.dataset.anchorProbes = "";
  probes.style.cssText =
    "all:initial;position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;pointer-events:none";
  doc.body.append(probes);
  return probes;
}

/**
 * The layer's attachment, on its fixed box round the surface: names its
 * anchor, writes where it stands, and reads the side it took at each open.
 * A layer that glides between anchors while open (`data-anchor-glide` on
 * the box, the session card between tabs) moves to the new one from where
 * it was drawn, on the compositor.
 */
function anchored(placement: () => Placement): Attachment<HTMLElement> {
  return (layer) => {
    // Its anchor's name, and the name of the box it stands on: its
    // anchor's part inside its room (`makeSeat`).
    const name = anchorName(KIND);
    const seated = anchorName(KIND);
    layer.style.setProperty("position-anchor", seated);
    // What it points at, named for the tries that stand beside it
    // (`beside`, design.css `--kit-beside-*`); where it points at no other
    // element, what it stands on.
    const aim = anchorName(KIND);
    layer.style.setProperty("--kit-aim", seated);
    $effect(() => {
      const at = placement().pointsAt;
      const el = at ? found(at) : null;
      if (!(el && anchorable(el))) {
        return;
      }
      nameOn(el, aim);
      layer.style.setProperty("--kit-aim", aim);
      return () => {
        nameOff(el, aim);
        layer.style.setProperty("--kit-aim", seated);
      };
    });
    let anchor: Anchorable | null = null;
    let point: HTMLElement | null = null;
    let proxy: {
      box: HTMLElement;
      drop: () => void;
      x: Element;
      y: Element;
    } | null = null;
    let spot: {
      box: HTMLElement;
      drop: () => void;
      move: (at: AnchorSpot) => void;
      within: Element;
    } | null = null;
    let seat: ReturnType<typeof makeSeat> | null = null;
    /** A scroll moved its anchor since its last placing (`follower`). */
    let followDue = false;
    /** Its gutter, as the site says it now: how far in from its room's edges its seat is kept. */
    let gutter = untrack(placement).collisionPadding ?? 0;
    let wasOpen = false;
    /**
     * What its placing last wrote on it, by property, which a placing
     * compares with what it would write now. Read back from its style, a
     * property the browser does not know (`position-try-fallbacks` before
     * Safari 26) or writes another way never read the same, and the layer
     * was placed again on every frame for as long as it stood open (a
     * rehearsed card, opened unseen, kept an idle page drawing).
     */
    const wrote = new Map<string, string>();
    const put = (property: string, value: string) => {
      wrote.set(property, value);
      layer.style.setProperty(property, value);
    };
    /** The side it took at its last placing. */
    let took: LayerSide | null = null;
    /** Its anchor stood in the screen's lower half at its last placing (`Placement.above`). */
    let roomAbove: boolean | undefined;

    /**
     * The elements in the page whose place its anchor takes: a spot's
     * element, a pair's two, else its anchor; none for a point, which is
     * fixed and never scrolls out of sight.
     */
    const standsOn = (): Element[] => {
      if (!anchor || anchor === point) {
        return [];
      }
      if (spot && anchor === spot.box) {
        return [spot.within];
      }
      if (proxy && anchor === proxy.box) {
        return [proxy.x, proxy.y];
      }
      return [anchor];
    };

    /**
     * While it stands open, it is hidden and takes no press whenever what it
     * stands on is out of sight: scrolled out of what clips it, or out of
     * the viewport (`data-anchor-out`, design.css), and shown again as it
     * comes back. An IntersectionObserver with the viewport for its root
     * clips its target by every box between them, so one observer answers
     * for every scroller round the anchor, and the engine does the watching
     * off the main thread. The platform's own rule (`position-visibility:
     * anchors-visible`) hides it in Chromium too, which agrees: a box clipped
     * out of its scroller is out of the viewport's sight through it. Mobile
     * Safari (iOS 27.2) left a tab's menu shown and pressed after its tab
     * scrolled out of the strip, with `anchors-visible` computed (WebKit
     * 323302 is that of the document's own scroll).
     */
    let sight: { observer: IntersectionObserver; on: Element[] } | null = null;
    const unwatch = () => {
      sight?.observer.disconnect();
      sight = null;
      delete layer.dataset.anchorOut;
    };
    const inSight = () => {
      const on = standsOn();
      if (
        sight &&
        sight.on.length === on.length &&
        sight.on.every((el, i) => el === on[i])
      ) {
        return;
      }
      unwatch();
      if (on.length === 0) {
        return;
      }
      const seen = new Map<Element, boolean>();
      const observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          seen.set(entry.target, entry.isIntersecting);
        }
        if (seen.size === on.length && !allSeen(seen)) {
          layer.dataset.anchorOut = "";
        } else {
          delete layer.dataset.anchorOut;
        }
      });
      for (const el of on) {
        observer.observe(el);
      }
      sight = { observer, on };
    };

    /** Its seat, made at its first anchor, and put where it stands (`seatFor`). */
    const seatBefore = () => {
      if (!seat) {
        seat = makeSeat(layer, name, seated);
        seat.keep(gutter);
      }
      seatFor(layer, seat.box);
    };

    /**
     * Its anchor scrolled while it stands open. The platform moves its seat
     * with the scroll by the offset it took at its last placing (CSS Anchor
     * Positioning 1, "Taking Scroll Into Account"), never laying it out
     * again, so the seat's clamp held where it was and the layer slid off
     * screen with its anchor (a tab's menu as the strip scrolls). Put back
     * in its box (`seatFor`), the seat is laid out on its anchor where it is
     * now, kept inside its room, and the layer turns there; then its side is
     * read. It is put back only on a scrolled frame whose read (`seatStale`,
     * in the frame's delivery) finds it elsewhere than a layout would put
     * it, which is only while its anchor runs past the room's gutter. Put
     * back on every scrolled frame, the move cost 9ms a frame in Mobile
     * Safari 27.2 on a page of 4,426 elements, wherever the seat stood (an
     * open menu's scroll at 26ms a frame, 17ms with none). Now a scroll
     * inside the room puts it back never (17ms a frame, as with no menu),
     * and one past the edge about every other frame, each of those 27ms.
     */
    const follower: Follower = {
      moves: (target) => {
        if (!anchor || layer.contains(target)) {
          return false;
        }
        return [anchor, ...standsOn()].some((el) => target.contains(el));
      },
      follow: () => {
        if (!(wasOpen && anchor && seat)) {
          return;
        }
        followDue = true;
        ask(false);
      },
    };

    /**
     * Whether its seat, after a scroll, stands elsewhere than a layout would
     * put it now (`seatStale`); a frame's held layer always is, its room
     * the frame, not the viewport.
     */
    const seatMoved = (at: DOMRect): boolean =>
      !!seat &&
      (held(layer) || seatStale(seat.box.getBoundingClientRect(), at, gutter));

    /** A new anchor taken: its seat before the layer, and, open, its sight watched. */
    const standOn = (el: Element | null) => {
      if (el) {
        seatBefore();
      }
      if (wasOpen || isOpen(surfaceOf(layer))) {
        inSight();
      }
    };

    const hold = (next: Element | null, glide = false) => {
      const el = next && anchorable(next) ? next : null;
      if (el === anchor) {
        return;
      }
      const from =
        glide && anchor && motionOk.current
          ? layer.getBoundingClientRect()
          : null;
      rename(anchor, el, name);
      anchor = el;
      standOn(el);
      if (from && el) {
        glideFrom(layer, from);
      }
    };

    /** The box on a spot inside an element, moved to where the spot is now. */
    const onSpot = (at: AnchorSpot): Element | null => {
      if (!anchorable(at.within)) {
        return null;
      }
      if (spot?.within !== at.within) {
        spot?.drop();
        spot = { ...makeSpot(layer, at.within), within: at.within };
      }
      spot.move(at);
      return spot.box;
    };

    /** The box across one element and along another. */
    const onPair = (at: AnchorPair): Element | null => {
      const x = found(at.x);
      const y = found(at.y);
      if (!(x && y && anchorable(x) && anchorable(y))) {
        return null;
      }
      if (proxy?.x !== x || proxy.y !== y) {
        proxy?.drop();
        proxy = { ...makeProxy(layer, x, y), x, y };
      }
      return proxy.box;
    };

    /**
     * The anchor a site names, as an element: a selector is looked up, and
     * a spot or a pair stands a box of its own (`makeSpot`, `makeProxy`).
     * None named (or none yet): its trigger, as bits-ui stood it.
     */
    const given = (place: Placement): Element | null | undefined => {
      const at = place.customAnchor;
      if (at === undefined || at === null) {
        return undefined;
      }
      if (typeof at === "string" || at instanceof Element) {
        return found(at);
      }
      return "within" in at ? onSpot(at) : onPair(at);
    };

    /** Its anchor named, now: the pointer's point, the site's element, or its trigger. */
    const seek = () => {
      const place = untrack(placement);
      const surface = surfaceOf(layer);
      const named = given(place);
      if (place.atPointer) {
        point ??= makePoint(layer);
        setPoint(point);
        hold(point);
      } else if (named === undefined) {
        hold(surface ? triggerOf(surface) : null);
      } else {
        hold(named);
      }
    };

    /**
     * A placing to read: at an open (`entering`), or at a new anchor while
     * open. Read inside a delivery (frameObserver), on the layout the frame
     * has just done, and written after every site has read: read in a frame
     * callback, each layer laid the page out ahead of the frame's own
     * layout, between the writes of every other layer opening with it.
     */
    let due: { entering: boolean } | null = null;

    /**
     * What a placing must first write on the layer itself (its anchor's
     * name, its anchor's size, its fallbacks, its shift), written in the
     * next frame's callbacks and read in that frame's delivery. Written
     * inside the delivery that read it, it resized the layer that delivery
     * had just reported, at a depth it had passed: "ResizeObserver loop
     * completed with undelivered notifications" at each open of a member's
     * sheet (MemberSetup, 832x312 to 332).
     */
    let placeNext: (() => void) | null = null;

    /**
     * A layer open with no anchor named (its trigger may name it only once
     * the open has flushed, or it opened as it mounted): its trigger's own
     * names read in the delivery, and the anchor named in the next frame's
     * callbacks, then read on that frame's layout. Named among the
     * delivery's writes, the layer was first anchored inside the delivery,
     * and Chromium chose its place again (its last successful position
     * option, `position-try-fallbacks`) after the delivery had reported it:
     * its size changed at a depth the delivery had passed, "ResizeObserver
     * loop completed with undelivered notifications" (MemberSetup's member
     * sheet posed at 680, 576 to 640). The trigger it stands on is known
     * here, and its own names are read with the delivery's reads, so naming
     * it in the next frame reads nothing.
     */
    const nameNext = (
      place: Placement,
      surface: HTMLElement | null
    ): (() => void) => {
      const trigger =
        surface && !place.atPointer && (place.customAnchor ?? null) === null
          ? triggerOf(surface)
          : null;
      if (trigger && anchorable(trigger)) {
        readOwnNames(trigger);
      }
      return () => {
        seek();
        if (!(anchor && surface)) {
          due = null;
          delete layer.dataset.placing;
        }
      };
    };

    /**
     * Where the browser placed it, read: where it stands of its anchor,
     * and, entering, the surface let go of its closed look into its open
     * one from there. A placing that must first write what the browser
     * places it by (its anchor's size, its fallbacks, its shift) writes
     * that and is read again on the next frame's layout.
     */
    const measure = (): (() => void) | undefined => {
      const job = due;
      if (!job) {
        return;
      }
      const place = untrack(placement);
      const surface = surfaceOf(layer);
      if (!anchor) {
        placeNext = nameNext(place, surface);
        sized.request();
        return;
      }
      if (!surface) {
        due = null;
        return () => {
          delete layer.dataset.placing;
        };
      }
      const wanted = place.side ?? "bottom";
      const at = anchor.getBoundingClientRect();
      const set: Record<string, string> = {
        "--kit-anchor-width": `${at.width}px`,
        "--kit-anchor-height": `${at.height}px`,
      };
      // Where neither side holds it whole, it stands on the anchor's side of
      // the screen with more room: read here, at each placing, the keyboard
      // or a turn of the phone having moved the room since the last.
      roomAbove = at.top + at.height / 2 > innerHeight / 2;
      set["position-try-fallbacks"] = placeStyle({
        ...place,
        above: roomAbove,
      })["position-try-fallbacks"];
      // Where anchors stand as laid out, the layer moves by its anchor's
      // transform: measured here, at the open, never on a frame of its own.
      const [shift] = transformShifts(
        [{ anchor, name, point: facing[wanted] }],
        (on) => probesIn(on.ownerDocument)
      );
      set.translate = shiftTranslate(shift);
      const unset = Object.entries(set).filter(
        ([property, value]) => (wrote.get(property) ?? "") !== value
      );
      const reseat = followDue && seatMoved(at);
      followDue = false;
      if (unset.length > 0 || reseat) {
        placeNext = () => {
          for (const [property, value] of unset) {
            put(property, value);
          }
          if (reseat && seat) {
            seatFor(layer, seat.box, true);
          }
        };
        sized.request();
        return;
      }
      due = null;
      const box = landedBox(layer);
      const side = sideOf(box, aimOf(place, at), wanted);
      const align = alignOf(box, at, side);
      const meet = meetOf(box, aimOf(place, at), side);
      return () => {
        took = side;
        surface.dataset.side = side;
        surface.dataset.align = align;
        meetAt(surface, meet);
        focusInSight(layer);
        if (job.entering) {
          letGoOnceStyled(layer, surface, { box, side });
        } else {
          layer.dispatchEvent(
            new CustomEvent<Placed>(PLACED, { detail: { box, side } })
          );
        }
      };
    };

    /**
     * `mounting`: open as it mounts, its trigger's names are read in its
     * first delivery and it is named in the next frame (`nameNext`), never
     * in the task that mounts it: naming an anchor reads its own
     * `anchor-name` (core `nameOn`), and read there it laid the whole page
     * out mid-mount. It waits unseen (`data-placing`), and no press opened
     * it.
     */
    const ask = (entering: boolean, mounting = false) => {
      if (entering) {
        layer.dataset.placing = "";
        // Named as it opens, so it stands on its anchor from its first
        // frame, never where a fixed box with no anchor falls (under the
        // pointer that opened it, which then pressed outside it).
        if (!mounting) {
          seek();
        }
      }
      due = { entering: entering || !!due?.entering };
      if (!sized.readInFrame()) {
        sized.readNext();
      }
    };

    // Its place and its margins, as the site says them now, on the side
    // with more room as last read.
    $effect(() => {
      const place = placement();
      const style = placeStyle({ ...place, above: roomAbove });
      for (const [property, value] of Object.entries(style)) {
        put(property, value);
      }
      gutter = place.collisionPadding ?? 0;
      seat?.keep(gutter);
    });

    // The anchor the site names, again whenever it names another: a layer
    // standing open moves to it (gliding where its box asks) and reads its
    // side there. Shut, it names none: its anchor is named as it opens
    // (`seek`), and one open with none named yet (open as it mounted) is
    // named in its next delivery (`measure`), so no mount reads its anchor.
    $effect(() => {
      const place = placement();
      const named = untrack(() => wasOpen && anchor !== null);
      if (!named) {
        untrack(() => {
          if (wasOpen) {
            ask(false);
          }
        });
        return;
      }
      const at = given(place);
      if (at === undefined) {
        return;
      }
      untrack(() => {
        const was = anchor;
        hold(at, layer.hasAttribute("data-anchor-glide"));
        if (was && anchor && was !== anchor && wasOpen) {
          ask(false);
        }
      });
    });

    /**
     * The window resized while it stands open: the keyboard rising or
     * falling (the window's foot moves, app.html `interactive-widget`), or
     * the phone turning. It is placed again on the room there is now; and
     * where a field in it holds the focus, its anchor is first brought back
     * into sight in what scrolls it, so it stays shown (a layer whose anchor
     * is out of sight is hidden, `inSight`) with the field the person types
     * in. A sheet held to the window's visible height shrank
     * under the keyboard and its chip fell out of its body's sight: the
     * layer was hidden, and what was typed went into a field nobody saw.
     * A turn also has what it scrolls made again (`renewScrollers`).
     */
    const resized = (turned: boolean) => {
      if (!(wasOpen && anchor)) {
        return;
      }
      const focused = document.activeElement;
      if (focused && layer.contains(focused)) {
        const [within] = standsOn();
        bringIntoView(within ?? anchor);
      }
      ask(false);
      if (turned) {
        renewScrollers(layer);
      }
    };

    // Each open: placed, then its side read.
    const sync = (mounting = false) => {
      const open = isOpen(surfaceOf(layer));
      if (open && !wasOpen) {
        // Kept in the page while shut, it opens over every float shown
        // since it mounted (top-layer.ts).
        if (!mounting) {
          raise(layer);
        }
        ask(true, mounting);
        resizes.add(resized);
        hearResize();
        followers.add(follower);
        hearScroll();
        inSight();
      } else if (!open) {
        resizes.delete(resized);
        followers.delete(follower);
        moved.delete(follower);
        unwatch();
      }
      wasOpen = open;
    };
    // Its placing read at an open (`measure`); and its size changing while
    // it stands open (a tooltip's words gliding to the next item's, a list
    // filtering): where it meets its anchor is read again, on the layout
    // that frame has just done; its side stays.
    const sized = frameObserver(
      () => {
        const write = placeNext;
        placeNext = null;
        if (!write) {
          return;
        }
        write();
        if (!sized.readInFrame()) {
          sized.readNext();
        }
      },
      {
        inside: () => {
          if (due) {
            return measure();
          }
          const surface = surfaceOf(layer);
          if (!(wasOpen && took && anchor && surface)) {
            return;
          }
          const side = took;
          const meet = meetOf(
            landedBox(layer),
            aimOf(untrack(placement), anchor.getBoundingClientRect()),
            side
          );
          return () => meetAt(surface, meet);
        },
      }
    );
    sized.observe(layer);
    const states = new MutationObserver(() => sync());
    states.observe(layer, {
      attributes: true,
      attributeFilter: ["data-state"],
      childList: true,
      subtree: true,
    });
    sync(true);
    if (!wasOpen) {
      delete layer.dataset.placing;
    }

    return () => {
      resizes.delete(resized);
      followers.delete(follower);
      moved.delete(follower);
      unwatch();
      sized.disconnect();
      states.disconnect();
      if (anchor) {
        nameOff(anchor, name);
      }
      anchor = null;
      if (point) {
        points.delete(point);
        point.remove();
      }
      proxy?.drop();
      spot?.drop();
      seat?.box.remove();
    };
  };
}

/**
 * The props of a layer's fixed box (`data-kit-layer`), its anchoring
 * attached: spread on the element round the surface, as bits-ui's own
 * wrapper's were. It renders where it opens and stands in the top layer
 * (top-layer.ts), so its surface climbs the ladder from the surface it
 * opened in. It stands in its surface's closed look until it is placed
 * (`data-placing`).
 */
export function layerProps(
  placement: () => Placement
): HTMLAttributes<HTMLDivElement> {
  // Where the pointer asks for a menu is heard before its first ask.
  if (browser && untrack(placement).atPointer) {
    hearPointer();
  }
  return {
    "data-kit-layer": "",
    "data-placing": "",
    [createAttachmentKey()]: topLayer,
    [createAttachmentKey()]: ownPresses,
    [createAttachmentKey()]: anchored(placement),
  };
}
