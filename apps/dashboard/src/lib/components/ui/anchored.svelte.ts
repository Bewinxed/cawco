/**
 * Where a kit floating layer stands (a popover, a dropdown or context menu
 * and their submenus, a select's list, a tooltip): on the
 * element it opens from, by CSS anchor positioning (core anchor-names.ts).
 * No script places it, so a scroll, a resize or a font arriving moves it
 * with its anchor and runs nothing here. bits-ui draws each layer through
 * its static part (`ContentStatic`), which keeps its focus, Escape, a press
 * outside, nesting and ARIA, and places nothing.
 *
 * The layer is a fixed box round the surface (`data-kit-layer`), its anchor
 * the site's element (`customAnchor`), the pointer's point for a context
 * menu (`atPointer`), else the control bits-ui points at the surface while
 * it is open (`aria-controls`, a tooltip's `aria-describedby`). A kit
 * trigger renders its own name (trigger-anchor.ts), which the layer reads;
 * any other element is given one while the layer stands on it (core
 * `nameOn`). It stands on that anchor's part inside its room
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
 * opens from there with the side known. One a key opened says so then too
 * (`data-keyed`), and stands at once. In a browser whose anchors stand
 * where their element is laid out rather than where its transforms draw it
 * (core `needsShifts`: Firefox, Safari 26), the box it stands on is moved
 * by the anchor's transform then too (`makeSeat`), never on a frame of its
 * own.
 */

import {
  type Anchorable,
  type AnchorShift,
  anchorable,
  anchorName,
  nameOff,
  nameOn,
  scrollGaps,
  shiftTranslate,
  transformShifts,
} from "@cawco/core/anchor-names";
import { bringIntoView } from "@cawco/core/bring-into-view";
import { untrack } from "svelte";
import type { Attachment } from "svelte/attachments";
import { createAttachmentKey } from "svelte/attachments";
import type { HTMLAttributes } from "svelte/elements";
import { lengthOf } from "#lib/platform/css-px.js";
import { frameObserver } from "#lib/platform/frame-observer.js";
import { softKeyboard, softKeysRise } from "#lib/platform/keyboard.svelte.js";
import {
  dur,
  ease,
  motionOk,
  numberOf,
} from "#lib/platform/motion/curves.svelte.js";
import { raisesKeyboard } from "#lib/platform/raises-keyboard.js";
import { browser } from "$app/env";
import { lastInput } from "./fluid-tabs/last-input.js";
import {
  held,
  LAYER_FRAME,
  ownPresses,
  raise,
  seatUnder,
  topLayer,
} from "./top-layer.js";
import { triggerName } from "./trigger-anchor.js";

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
  /** It never turns to its anchor's other side (a card that stays under its tab), only along it, capped where it runs past the screen. */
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

/** The names a layer gives, its own kind's (core anchor-names `anchorName`). */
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
 * before the layer's seat (`at`), so it is laid out before the seat (a
 * fixed anchor of a fixed box comes first in tree order).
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
function makePoint(at: HTMLElement): HTMLElement {
  hearPointer();
  const point = document.createElement("div");
  point.dataset.kitPoint = "";
  point.style.cssText = "position:fixed;width:0;height:0;pointer-events:none";
  setPoint(point);
  at.before(point);
  points.add(point);
  return point;
}

/**
 * A box at `spot`'s place inside its element, standing on the element by
 * anchor positioning at that offset from its corner, for a layer to stand
 * on: just before the layer's seat (`at`), as a point is. `move` sets it
 * where the spot is now.
 */
function makeSpot(
  at: HTMLElement,
  within: Anchorable
): { box: HTMLElement; drop: () => void; move: (spot: AnchorSpot) => void } {
  const name = anchorName(KIND);
  nameOn(within, name);
  const box = document.createElement("div");
  box.dataset.kitPoint = "";
  at.before(box);
  return {
    box,
    move: (spot) => {
      const now = spot.rect();
      const of = within.getBoundingClientRect();
      box.style.cssText = `position:fixed;pointer-events:none;margin:0;left:calc(anchor(${name} left) + ${now.left - of.left}px);top:calc(anchor(${name} top) + ${now.top - of.top}px);width:${now.width}px;height:${now.height}px`;
    },
    drop: () => {
      box.remove();
      nameOff(within, name);
    },
  };
}

/**
 * A box across `x` and along `y` (an `AnchorPair`), standing on both by
 * anchor positioning, for a layer to stand on: just before the layer's
 * seat (`at`), as a point is.
 */
function makeProxy(
  at: HTMLElement,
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
  at.before(box);
  return {
    box,
    drop: () => {
      box.remove();
      nameOff(x, across);
      nameOff(y, along);
    },
  };
}

/** How far a seat is moved by its anchor's transforms (`shift`), and its clamp by its anchor's scroll (`gap`). */
interface SeatMove {
  gap: AnchorShift;
  shift: AnchorShift;
}

/** A seat moved by nothing. */
const still: SeatMove = { gap: { x: 0, y: 0 }, shift: { x: 0, y: 0 } };

/**
 * The box a layer stands on: its anchor's part inside the layer's room (the
 * viewport, or the frame that holds it), `gutter` in from each edge, by
 * anchor positioning on the anchor `keep` is told the name of (`of`); named
 * `name` itself, for the layer to stand on. It is put just before its layer
 * as the layer mounts, and stays there; it stands in the top layer just under its layer
 * (top-layer.ts `seatUnder`), unless a frame holds the layer in the page
 * (top-layer.ts `held`, a states file's frame), where it stands in the
 * frame's room, clamped to it.
 *
 * An anchor is laid out before what stands on it (CSS Anchor Positioning
 * 1, "acceptable anchor element"), and the top layer is laid out after the
 * whole page, each float in the order it was shown. A seat in the page
 * stood on no control inside a float: New Session's sheet and its desk
 * popover, a dialog, a menu opened from a popover are each in the top
 * layer, so the seat's `anchor()` was invalid, it fell to the page's
 * top-left corner, and every popover, select list and the effort slider's
 * popover opened at the top of the screen (Chromium 159, Firefox 159 and
 * Linux WebKit, 2026-12-16; the owner on iOS Safari). In the top layer,
 * shown right before its layer, it stands after every float its anchor can
 * be in, its room is the viewport whatever transform the float carries
 * (the desk dialog's centring `translate`, the sheet's `will-change`), and
 * the layer, shown after it, stands on it. Firefox (159) also asks that a
 * fixed anchor come before what stands on it in the tree itself, top layer
 * or not: a seat kept in a box at the body's end, after its layer, held no
 * layer there. Before the layer, it comes after the float that holds both.
 * Put there in the flush that mounts the layer, it restyles nothing the
 * mount does not; a child put in the body or taken from it later restyled
 * the whole page (about 200ms apiece in Mobile Safari on a conversation of
 * 4,650 elements, iOS 18.5 Simulator, 2026-12-13), so it is never moved
 * after (`reseat`), and a point, a spot or a pair it stands on is put
 * before it.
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
  name: string
): {
  box: HTMLElement;
  keep: (
    of: string,
    gutter: number,
    shift: AnchorShift,
    gap: AnchorShift
  ) => void;
} {
  const box = layer.ownerDocument.createElement("div");
  box.dataset.kitPoint = "";
  return {
    box,
    keep: (of, gutter, shift, gap) => {
      // Each edge's anchor, moved by its transforms (`shift`), kept
      // `gutter` inside the room; the bounds moved by `gap` where the engine
      // clamps the anchor where its scrollers stand unscrolled (core
      // `scrollGaps`).
      // Inside the screen's safe area too, each edge by its own side's
      // inset (`--kit-safe-*`, design.css), so a layer standing on a
      // point in the home indicator's room or under the notch stands on
      // the line clear of it.
      const kept = (edge: LayerSide, by: number, off: number) =>
        `${edge}:clamp(calc(${gutter + off}px + var(--kit-safe-${edge})), calc(anchor(${edge}) + ${by}px), calc(100% - ${gutter - off}px - var(--kit-safe-${OPPOSITE[edge]})))`;
      // A popover to the platform (`seatUnder`), it draws nothing and
      // sizes by its edges alone, whatever stylesheet the page holds.
      box.style.cssText = `position:fixed;pointer-events:none;margin:0;padding:0;border:0;background:none;overflow:visible;width:auto;height:auto;${SAFE_INSETS}position-anchor:${of};anchor-name:${name};${kept("top", shift.y, gap.y)};${kept("right", -shift.x, -gap.x)};${kept("bottom", -shift.y, -gap.y)};${kept("left", shift.x, gap.x)}`;
    },
  };
}

/**
 * Its seat laid out again on its anchor where the anchor is now: its box
 * dropped by one style pass and made again (`display`), which is a new
 * anchor recalculation point (CSS Anchor Positioning 1, "Taking Scroll
 * Into Account"). It stays where it stands in the tree, so it keeps its
 * place in the top layer, under its layer, and no parent of it is
 * restyled.
 */
function reseat(box: HTMLElement): void {
  box.style.display = "none";
  getComputedStyle(box).getPropertyValue("display");
  box.style.removeProperty("display");
}

/**
 * Whether a seat drawn at `drawn` stands elsewhere than a layout now would
 * put it: on its anchor's box `at`, each edge kept `gutter` inside the
 * viewport. A scroll moves a seat by the offset its anchor took at its last
 * layout, which is where a layout would put it while its anchor stands
 * inside the room; only an anchor running past the room's edge has a clamp
 * the shift leaves behind.
 */
function seatStale(seat: HTMLElement, at: DOMRect, gutter: number): boolean {
  const drawn = seat.getBoundingClientRect();
  const room = document.documentElement;
  const insets: Record<LayerSide, number> = {
    top: lengthOf(seat, "--kit-safe-top"),
    right: lengthOf(seat, "--kit-safe-right"),
    bottom: lengthOf(seat, "--kit-safe-bottom"),
    left: lengthOf(seat, "--kit-safe-left"),
  };
  const inset = (side: LayerSide) => insets[side];
  const keep = (v: number, size: number, start: LayerSide, end: LayerSide) =>
    Math.min(Math.max(v, gutter + inset(start)), size - gutter - inset(end));
  const across = (v: number) => keep(v, room.clientWidth, "left", "right");
  const along = (v: number) => keep(v, room.clientHeight, "top", "bottom");
  const left = across(at.left);
  const top = along(at.top);
  const width = Math.max(0, across(at.right) - left);
  const height = Math.max(0, along(at.bottom) - top);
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

/**
 * How far a layer keeps clear of its room's edges, its own safe-area inset
 * aside: what its site says, else the pages' gutter (`--spacing-groups`),
 * so no layer ever stands flush with the screen's edge.
 */
function gutterOf(place: Pick<Placement, "collisionPadding">): number {
  return place.collisionPadding ?? (browser ? numberOf("--spacing-groups") : 0);
}

/**
 * A layer's distance off its room's edge on each axis: its gutter and the
 * screen's safe-area inset (design.css `--kit-edge-block`,
 * `--kit-edge-inline`). The larger inset of the axis's two sides, since a
 * fallback that turns the layer (`flip-block`, `flip-inline`) swaps its two
 * margins on that axis and would carry one side's inset to the other.
 */
const EDGE: Record<LayerSide, string> = {
  top: "var(--kit-edge-block)",
  bottom: "var(--kit-edge-block)",
  left: "var(--kit-edge-inline)",
  right: "var(--kit-edge-inline)",
};

/**
 * The screen's safe-area insets, read on the seat as lengths
 * (`--kit-safe-*`, registered in design.css so they compute to pixels).
 */
const SAFE_INSETS = (["top", "right", "bottom", "left"] as const)
  .map((side) => `--kit-safe-${side}:env(safe-area-inset-${side},0px);`)
  .join("");

/** Its margins: `sideOffset` toward the anchor, its gutter and the safe area toward the viewport (`EDGE`), `alignOffset` along its aligned end. */
function marginsOf(place: Placement): Record<LayerSide, string> {
  const side = place.side ?? "bottom";
  const align = place.align ?? "center";
  const shift = `${place.alignOffset ?? 0}px`;
  const margin: Record<LayerSide, string> = { ...EDGE };
  margin[OPPOSITE[side]] = `${place.sideOffset ?? 0}px`;
  const [crossStart, crossEnd]: LayerSide[] = BLOCK.has(side)
    ? ["left", "right"]
    : ["top", "bottom"];
  if (align === "start") {
    margin[crossStart] = shift;
  }
  if (align === "end") {
    margin[crossEnd] = shift;
  }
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
    "margin-top": margin.top,
    "margin-right": margin.right,
    "margin-bottom": margin.bottom,
    "margin-left": margin.left,
    // Tried in the order written, its own place first: the platform's own
    // rule (CSS Anchor Positioning, `position-try-order: normal`), as
    // Floating UI's flip and the OS menus do. The owner, 2026-12-01, asked
    // whether a primitive already decides this: it does, and the kit had
    // overridden it with `most-block-size`, which sorts the base side in
    // too, so a top tooltip in the screen's upper half opened below.
    "position-try-fallbacks": tried.join(", "),
    // Its room's width (its area's, which spans it), less its margins.
    "inline-size": place.spans
      ? `calc(100% - ${margin.left} - ${margin.right})`
      : "",
    "--kit-offset": `${place.sideOffset ?? 0}px`,
    "--kit-gutter": `${gutterOf(place)}px`,
  };
}

/* ------------------------------------------------------- read at an open */

/**
 * What a layer holds with the focus, brought into sight inside it (its
 * surface scrolls what it holds) once it is placed: at its open (`entering`)
 * whatever it is, the picked row of a long list; placed again, only a field
 * a software keyboard is up for, since the keyboard's room is what it lost
 * and the field the person types in stayed under the cap. Anything else
 * stays where the person scrolled: brought back at every resize, a menu
 * scrolled to its end jumped to its first item.
 */
function focusInSight(layer: HTMLElement, entering: boolean): void {
  const focused = document.activeElement;
  if (
    focused instanceof HTMLElement &&
    layer.contains(focused) &&
    (entering || (softKeysRise.current && raisesKeyboard(focused)))
  ) {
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

/**
 * Where the window's foot stands to a layer, px: a keyboard's top, where one
 * covers the foot. Counted as every box here is, from where
 * `getBoundingClientRect` counts (platform/keyboard.svelte.ts `foot`): the
 * keyboard's `inset` is counted from the layout's top, and with the page
 * panned over a keyboard the two tops are the pan apart in WebKit.
 */
const windowFoot = (): number =>
  softKeyboard.up ? softKeyboard.foot : document.documentElement.clientHeight;

/** How much of the window's height is no layer's, px: what stands past its foot. */
const pastFoot = (): number =>
  document.documentElement.clientHeight - windowFoot();

/**
 * How tall a layer may stand, now (`now`, its own layout's pixels) and as
 * the length that says so (`length`), down to a keyboard's top where one
 * covers the window's foot: the room on the side of its anchor
 * with more of it (its one side, `fixedSide`), less its margins (`style`,
 * the layer's own); standing beside its anchor, its room's whole height less
 * its edges. Its anchor is its seat's box, the part of the anchor inside the
 * room, which is what the fallbacks measure from. The length is of the
 * window, so it holds through a resize with nothing written: in pixels it
 * was the last window's for a frame, and the fallback's cap stood in for it.
 */
function roomFor(
  layer: HTMLElement,
  style: CSSStyleDeclaration,
  place: Placement,
  on: { anchor: DOMRect; seat: DOMRect }
): { length: string; now: number } {
  const px = (value: string) => Number.parseFloat(value) || 0;
  const margins = [px(style.marginTop), px(style.marginBottom)] as const;
  const box = landedBox(layer);
  const frame = held(layer) && layer.closest(`[${LAYER_FRAME}]`);
  // A frame's stage may draw it scaled: its rects are, its lengths are not.
  const scale = frame && box.height > 0 ? layer.offsetHeight / box.height : 1;
  const { top, bottom } = frame
    ? frame.getBoundingClientRect()
    : { top: 0, bottom: windowFoot() };
  const tall = frame
    ? `${(bottom - top) * scale}px`
    : `100dvh - ${pastFoot()}px`;
  const wanted = place.side ?? "bottom";
  if (!(BLOCK.has(wanted) || BLOCK.has(sideOf(box, on.anchor, wanted)))) {
    const edges = 2 * Math.max(...margins);
    return {
      now: (bottom - top) * scale - edges,
      length: `calc(${tall} - ${edges}px)`,
    };
  }
  const above = (on.seat.top - top) * scale;
  const past = (on.seat.bottom - top) * scale;
  const below = (bottom - top) * scale - past;
  const gaps = margins[0] + margins[1];
  const over = `${above}px`;
  const under = `${tall} - ${past}px`;
  if (place.fixedSide) {
    const [now, length] = wanted === "top" ? [above, over] : [below, under];
    return { now: now - gaps, length: `calc(${length} - ${gaps}px)` };
  }
  return {
    now: Math.max(above, below) - gaps,
    length: `calc(max(${over}, ${under}) - ${gaps}px)`,
  };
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

/** A layer's own cap (`capNow`), which design.css holds it to in its own place and in each fallback. */
const CAP = "--kit-room";

/** A layer's glide to a new anchor, by its animation's id. */
const GLIDE = "kit-anchor-glide";

/**
 * The box moved to a new anchor, gliding there from where it was drawn, on
 * the compositor. Caught
 * mid-way it goes on from where it is drawn, so the way is read to where it
 * lands (`landedBox`), never to where the last glide still draws it.
 */
function glideFrom(layer: HTMLElement, from: DOMRect): void {
  const to = landedBox(layer);
  const x = from.left - to.left;
  const y = from.top - to.top;
  if (Math.abs(x) >= 0.5 || Math.abs(y) >= 0.5) {
    // CSS can't: `position-area` transitions in no engine, and Firefox (162) starts none on an inset as its anchor changes.
    const glide = layer.animate(
      [{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }],
      {
        id: GLIDE,
        duration: dur("--duration-slow"),
        easing: ease("--ease-drawer"),
      }
    );
    glide.onfinish = () => glide.cancel();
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
 * delivery, then each lets go of its closed look (`data-placing`). Each read on its own restyled the page under the writes
 * of the layers before it (the design board's mount: 17 restyles, 85ms).
 */
const opening: { layer: HTMLElement; surface: HTMLElement }[] = [];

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
  for (const { layer } of now) {
    delete layer.dataset.placing;
  }
}

/** `layer` lets go of its closed look once the delivery's layers are all written. */
function letGoOnceStyled(layer: HTMLElement, surface: HTMLElement): void {
  opening.push({ layer, surface });
  if (opening.length === 1) {
    queueMicrotask(letGoOpening);
  }
}

/** An element a site names: a selector is looked up. */
const found = (at: Element | string): Element | null =>
  typeof at === "string" ? document.querySelector(at) : at;

/** What a layer's arrow meets: the element its site points it at, else its anchor. */
const aimOf = (place: Placement, anchor: DOMRect): DOMRect =>
  (place.pointsAt && found(place.pointsAt)?.getBoundingClientRect()) || anchor;

/**
 * The name `to` goes by, once a layer stands on it and no more on `from`:
 * the one a kit trigger renders on it (trigger-anchor.ts), else `given`, the
 * layer's own, put on it for as long as the layer stands there (core
 * `nameOn`). What it is put on is what the kit does not render: an element
 * a site names, and the boxes made here (a point, a spot's, a pair's).
 */
function nameFrom(
  from: Anchorable | null,
  to: Anchorable | null,
  given: string
): string {
  if (from) {
    nameOff(from, given);
  }
  const rendered = to ? triggerName(to) : "";
  if (to && !rendered) {
    nameOn(to, given);
  }
  return rendered || given;
}

/**
 * The layer's attachment, on its fixed box round the surface: finds its
 * anchor, writes where it stands, and reads the side it took at each open.
 * A layer that glides between anchors while open (`data-anchor-glide` on
 * the box, the session card between tabs) moves to the new one from where
 * it was drawn, on the compositor.
 */
function anchored(placement: () => Placement): Attachment<HTMLElement> {
  return (layer) => {
    // The name it gives an anchor that renders none, and the name of the
    // box it stands on: its anchor's part inside its room (`makeSeat`).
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
    /** Its anchor's name: the one its trigger renders, else `name`, given it. */
    let of = name;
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
    /** A scroll moved its anchor since its last placing (`follower`). */
    let followDue = false;
    /** Its gutter, as the site says it now: how far in from its room's edges its seat is kept. */
    let gutter = gutterOf(untrack(placement));
    // Its seat, made as it mounts, just before it, so it stands in the top
    // layer under the layer from the layer's first show (top-layer.ts
    // `seatUnder`).
    const seat = makeSeat(layer, seated);
    /** How far its seat is moved by its anchor's transforms, and its clamp by its anchor's scroll (`measure`). */
    let seatShift = still.shift;
    let seatGap = still.gap;
    seat.keep(of, gutter, seatShift, seatGap);
    layer.before(seat.box);
    const unseat = held(layer) ? null : seatUnder(layer, seat.box);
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
    /**
     * The side it took at its last placing; null once it has gone to rest
     * (kept built and shut, `data-offscreen`), so an open that finds one
     * has caught the layer still closing.
     */
    let took: LayerSide | null = null;
    /** Its anchor stood in the screen's lower half at its last placing (`Placement.above`). */
    let roomAbove: boolean | undefined;
    /**
     * The side it holds while a keyboard covers the window's foot; null with
     * none. The engine turns a layer by the window's room, which a keyboard
     * drawn over the window leaves as it was (an iPhone's), so the side is
     * chosen here and held (`keyboardSide`).
     */
    let onKeyboard = $state<LayerSide | null>(null);
    /** Where its site stands it, on the side a keyboard has it hold. */
    const stands = (): Placement =>
      onKeyboard
        ? { ...placement(), fixedSide: true, side: onKeyboard }
        : placement();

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

    /**
     * Its anchor scrolled while it stands open. The platform moves its seat
     * with the scroll by the offset it took at its last placing (CSS Anchor
     * Positioning 1, "Taking Scroll Into Account"), never laying it out
     * again, so the seat's clamp held where it was and the layer slid off
     * screen with its anchor (a tab's menu as the strip scrolls). Laid out
     * again (`reseat`), the seat stands on its anchor where it is now, kept
     * inside its room, and the layer turns there; then its side is read. It
     * is laid out again only on a scrolled frame whose read (`seatStale`, in
     * the frame's delivery) finds it elsewhere than a layout would put it,
     * which is only while its anchor runs past the room's gutter. Put back
     * in the page on every scrolled frame, the move cost 9ms a frame in Mobile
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
        if (!(wasOpen && anchor)) {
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
      held(layer) || seatStale(seat.box, at, gutter);

    const hold = (next: Element | null, glide = false) => {
      const el = next && anchorable(next) ? next : null;
      if (el === anchor) {
        return;
      }
      const from =
        glide && anchor && motionOk.current
          ? layer.getBoundingClientRect()
          : null;
      of = nameFrom(anchor, el, name);
      anchor = el;
      seat.keep(of, gutter, seatShift, seatGap);
      // A new anchor taken while open: its sight watched.
      if (wasOpen || isOpen(surfaceOf(layer))) {
        inSight();
      }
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
        spot = { ...makeSpot(seat.box, at.within), within: at.within };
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
        proxy = { ...makeProxy(seat.box, x, y), x, y };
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

    /** Its anchor found, now: the pointer's point, the site's element, or its trigger. */
    const seek = () => {
      const place = untrack(placement);
      const surface = surfaceOf(layer);
      const named = given(place);
      if (place.atPointer) {
        point ??= makePoint(seat.box);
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
     * What a placing must first write on the layer itself (its seat put on
     * its anchor, its anchor's size, its fallbacks, its shift), written in the
     * next frame's callbacks and read in that frame's delivery. Written
     * inside the delivery that read it, it resized the layer that delivery
     * had just reported, at a depth it had passed: "ResizeObserver loop
     * completed with undelivered notifications" at each open of a member's
     * sheet (MemberSetup, 832x312 to 332).
     */
    let placeNext: (() => void) | null = null;

    /**
     * A layer open with no anchor found (its trigger may point at it only
     * once the open has flushed, or it opened as it mounted): it is found in
     * the next frame's callbacks, then read on that frame's layout. Put on
     * its anchor among the delivery's writes, the layer was first anchored
     * inside the delivery,
     * and Chromium chose its place again (its last successful position
     * option, `position-try-fallbacks`) after the delivery had reported it:
     * its size changed at a depth the delivery had passed, "ResizeObserver
     * loop completed with undelivered notifications" (MemberSetup's member
     * sheet posed at 680, 576 to 640).
     */
    const seekNext = () => {
      seek();
      if (!(anchor && surfaceOf(layer))) {
        due = null;
        delete layer.dataset.placing;
      }
    };

    /**
     * How far its anchor's transforms move the anchor's facing point, where
     * anchors stand as laid out (core `transformShifts`): its seat moves by
     * as much, inside its clamp (`moveSeat`), so the seat is kept in the
     * viewport where the anchor is drawn and the layer on it needs no move
     * of its own. Read at each placing (`measure`), never on a frame of its
     * own. Moved as a `translate` on the layer, the seat stood clamped where
     * the anchor is laid out: in Firefox a control in a desk dialog, laid
     * out half the dialog's size off where its centring `translate` draws
     * it, had its seat 240px right and 188px down of it. The probes stand in
     * its seat, after every float the anchor can be in, its room the seat's;
     * probes in a box in the page stood on no anchor inside a float, and
     * read its whole offset from the page's corner as a transform (Firefox:
     * New Session's popovers opened 300px under their chips). Where the
     * engine clamps an anchor at its unscrolled place (core `scrollGaps`,
     * Firefox), the seat's bounds move by the scroll too, so a tab scrolled
     * along its strip keeps its seat on it. A seat not drawn (its layer not
     * yet shown) holds no probe's box.
     */
    const seatNow = (on: Anchorable, wanted: LayerSide): SeatMove => {
      if (seat.box.getClientRects().length === 0) {
        return still;
      }
      const into = () => seat.box;
      const [shift] = transformShifts(
        [{ anchor: on, name: of, point: facing[wanted] }],
        into
      );
      const [gap] = scrollGaps([{ anchor: on, name: of }], into);
      return { shift, gap };
    };
    /** Its seat moved by `move`, none of it under half a pixel. */
    const moveSeat = (move: SeatMove) => {
      seatShift = shiftTranslate(move.shift) === "" ? still.shift : move.shift;
      seatGap = shiftTranslate(move.gap) === "" ? still.gap : move.gap;
      seat.keep(of, gutter, seatShift, seatGap);
    };
    /** Whether `move` would move its seat, by half a pixel or more. */
    const movesSeat = (move: SeatMove): boolean =>
      shiftTranslate(move.shift) !== shiftTranslate(seatShift) ||
      shiftTranslate(move.gap) !== shiftTranslate(seatGap);

    /**
     * Its cap, where the room holds it to one, as a length of its own
     * (`roomFor`); null where it stands whole and none was ever written.
     * Once written it is kept, read again at each placing: it is no lower
     * than the room, so a layer that fits stands whole under it.
     *
     * The fallbacks cap it too (design.css `--kit-span-block`), and alone
     * they lose its scroll. An engine lays a box out in its base style
     * before the fallback it settles on, and there the layer was whole: what
     * scrolls in it was cut back to the scroll it had whole, none for a list
     * that fits. WebKit did so at every layout of the page, Chromium at each
     * one of the scroller's own (27.2 and 161: a list scrolled to 272 of 274
     * fell to 189, or 0). WebKit also tries a fallback's `100%` against the
     * whole window before it places it. Under one length in its own place
     * and in every fallback, it is as tall in each pass.
     */
    const capNow = (place: Placement, at: DOMRect): string | null => {
      // Beside what it points at, no try caps it (`placeStyle`).
      if (place.beside && (place.side ?? "bottom") === "bottom") {
        return null;
      }
      const style = getComputedStyle(layer);
      const capped = style.maxBlockSize.includes("%") || wrote.get(CAP);
      const room = roomFor(layer, style, place, {
        anchor: at,
        seat: seat.box.getBoundingClientRect(),
      });
      return capped || layer.offsetHeight > room.now ? room.length : null;
    };

    /**
     * The side it holds over a keyboard (`onKeyboard`) with its anchor drawn
     * at `at`: its site's, unless it runs under the keys there and its
     * anchor's other side has more room.
     */
    const keyboardSide = (at: DOMRect): LayerSide | null => {
      const { fixedSide, side = "bottom" } = untrack(placement);
      if (pastFoot() <= 0 || fixedSide || !BLOCK.has(side) || held(layer)) {
        return null;
      }
      const above = at.top;
      const below = windowFoot() - at.bottom;
      const [own, other] = side === "bottom" ? [below, above] : [above, below];
      const style = getComputedStyle(layer);
      const tall =
        layer.offsetHeight +
        Number.parseFloat(style.marginTop) +
        Number.parseFloat(style.marginBottom);
      return tall <= own || own >= other ? side : OPPOSITE[side];
    };

    /** What the browser places it by with its anchor drawn at `at` (its anchor's size, its cap, its fallbacks), of that what is not written yet. */
    const unsetFor = (place: Placement, at: DOMRect): [string, string][] => {
      // Where neither side holds it whole, it stands on the anchor's side of
      // the screen with more room: read here, at each placing, the keyboard
      // or a turn of the phone having moved the room since the last.
      roomAbove = at.top + at.height / 2 > windowFoot() / 2;
      const cap = capNow(place, at);
      const set: Record<string, string> = {
        "--kit-anchor-width": `${at.width}px`,
        "--kit-anchor-height": `${at.height}px`,
        ...(cap ? { [CAP]: cap } : {}),
        "position-try-fallbacks": placeStyle({ ...place, above: roomAbove })[
          "position-try-fallbacks"
        ],
      };
      return Object.entries(set).filter(
        ([property, value]) => (wrote.get(property) ?? "") !== value
      );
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
      const place = untrack(stands);
      const surface = surfaceOf(layer);
      if (!anchor) {
        placeNext = seekNext;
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
      const side = keyboardSide(at);
      if (side !== untrack(() => onKeyboard)) {
        placeNext = () => {
          onKeyboard = side;
        };
        sized.request();
        return;
      }
      const unset = unsetFor(place, at);
      const move = seatNow(anchor, wanted);
      const shifted = movesSeat(move);
      const again = followDue && seatMoved(at);
      followDue = false;
      if (unset.length > 0 || again || shifted) {
        placeNext = () => {
          for (const [property, value] of unset) {
            put(property, value);
          }
          if (shifted) {
            moveSeat(move);
          }
          if (again) {
            reseat(seat.box);
          }
        };
        sized.request();
        return;
      }
      due = null;
      const box = landedBox(layer);
      const landed = sideOf(box, aimOf(place, at), wanted);
      const align = alignOf(box, at, landed);
      const meet = meetOf(box, aimOf(place, at), landed);
      // A key opened it, and not the pointer resting on what it stands on
      // (a card peeked at after typing).
      const keyed = lastInput.current === "key" && !anchor.matches(":hover");
      return () => {
        took = landed;
        surface.dataset.side = landed;
        surface.dataset.align = align;
        meetAt(surface, meet);
        focusInSight(layer, job.entering);
        if (job.entering) {
          surface.toggleAttribute("data-keyed", keyed);
          letGoOnceStyled(layer, surface);
        }
      };
    };

    /**
     * `mounting`: open as it mounts, its anchor is found in the next frame
     * (`seekNext`), never in the task that mounts it: giving an anchor a
     * name reads its own `anchor-name` (core `nameOn`), and read there it
     * laid the whole page out mid-mount. It waits unseen (`data-placing`),
     * and no press opened it.
     */
    const ask = (entering: boolean, mounting = false) => {
      if (entering) {
        layer.dataset.placing = "";
        // No fallback to try until its placing has read its anchor where
        // it stands (`measure` writes them, and their change makes the
        // browser choose afresh): Chromium keeps the last fallback that
        // held (its last successful position option) for as long as it
        // still holds, and one chosen while the seat stood at the
        // viewport's corner, its anchor not yet found, held on. A top
        // popover at the screen's foot so opened below its trigger with
        // the screen's room above it (Chromium 159, 2026-12-17).
        put("position-try-fallbacks", "none");
        // Found as it opens, so it stands on its anchor from its first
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

    /**
     * Opened again while it still closes: it stands placed, its side known,
     * and turns back from where it is drawn. Placed afresh, it would first
     * be put in its closed look. Its anchor is named and its side read again
     * behind it, both as they may have changed since.
     */
    const reopen = () => {
      surfaceOf(layer)?.toggleAttribute(
        "data-keyed",
        lastInput.current === "key" && !anchor?.matches(":hover")
      );
      seek();
      ask(false);
    };

    // Its place and its margins, as the site says them now, on the side
    // with more room as last read; its fallbacks, while it is placed, its
    // placing's own to write (`ask`).
    $effect(() => {
      const place = stands();
      const style = placeStyle({ ...place, above: roomAbove });
      for (const [property, value] of Object.entries(style)) {
        if (!(
          property === "position-try-fallbacks" && "placing" in layer.dataset
        )) {
          put(property, value);
        }
      }
      gutter = gutterOf(place);
      seat.keep(of, gutter, seatShift, seatGap);
    });

    // The anchor the site names, again whenever it names another: a layer
    // standing open moves to it (gliding where its box asks) and reads its
    // side there. Shut, it seeks none: its anchor is found as it opens
    // (`seek`), and one open with none found yet (open as it mounted) finds
    // it after its next delivery (`measure`), so no mount reads its anchor.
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

    // A keyboard drawn over the window's foot takes its room as one that
    // resizes the window does, and says so here alone.
    // So does the page panned over it, which moves the anchor in the room.
    const keys = () =>
      softKeyboard.up ? `${softKeyboard.foot} ${softKeyboard.inset}` : "";
    let covered = untrack(keys);
    $effect(() => {
      const now = keys();
      if (now !== covered) {
        covered = now;
        untrack(() => resized(false));
      }
    });

    // Each open: placed, then its side read.
    const sync = (mounting = false) => {
      const open = isOpen(surfaceOf(layer));
      if (open && !wasOpen) {
        // Kept in the page while shut, it opens over every float shown
        // since it mounted (top-layer.ts).
        if (!mounting) {
          raise(layer);
        }
        if (took) {
          reopen();
        } else {
          ask(true, mounting);
        }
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
    // that frame has just done, and the side it stands on with it, where
    // the size turned it to another.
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
          const place = untrack(stands);
          const box = landedBox(layer);
          const at = anchor.getBoundingClientRect();
          const aimed = aimOf(place, at);
          const side = sideOf(box, aimed, place.side ?? "bottom");
          const align = alignOf(box, at, side);
          const meet = meetOf(box, aimed, side);
          const cap = capNow(place, at);
          return () => {
            // What it holds grew past the room, or the window shrank under
            // it: a fallback holds it, and its placing writes its cap.
            if (cap !== null && cap !== wrote.get(CAP)) {
              ask(false);
            }
            if (side !== took) {
              took = side;
              surface.dataset.side = side;
              surface.dataset.align = align;
            }
            meetAt(surface, meet);
          };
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
    const rests = new MutationObserver(() => {
      if ("offscreen" in layer.dataset) {
        took = null;
      }
    });
    rests.observe(layer, { attributeFilter: ["data-offscreen"] });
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
      rests.disconnect();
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
      unseat?.();
      seat.box.remove();
    };
  };
}

/**
 * The layer round `surface` held at `size` while the surface tweens to it
 * (motion/morph `placed`), null once it lands: by the layer's own sizes
 * (design.css `--kit-held-inline`, `--kit-held-block`), which are its style,
 * so the engine chooses where it stands for that size as it opens. Held by
 * an animation instead, the size was no style of the box's to Chromium and
 * WebKit, which kept the side the box last stood on and only shifted it: the
 * permission picker opened after the effort picker stood over its own chip,
 * then turned above it some 110ms in, as the surface's tween grew past the
 * room under it (its side read below, its pop rising from there).
 */
export function holdLayerOf(
  surface: HTMLElement,
  size: { h: number; w: number } | null
): void {
  const layer = surface.closest<HTMLElement>("[data-kit-layer]");
  if (size) {
    layer?.style.setProperty("--kit-held-inline", `${size.w}px`);
    layer?.style.setProperty("--kit-held-block", `${size.h}px`);
  } else {
    layer?.style.removeProperty("--kit-held-inline");
    layer?.style.removeProperty("--kit-held-block");
  }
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
