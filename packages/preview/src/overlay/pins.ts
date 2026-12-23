/**
 * The person's comments on a page, as their pins (Projects spec §5.7,
 * §5.10; core comments.ts; the artifact panel's surface brief, A pin's pill). A pin is a pill with a
 * tail corner: `--spacing-row-compact` tall, as wide as its number needs, three corners
 * round and the fourth, the tail, a 2px corner standing on the point the
 * person pressed on its element. It stands up and after that point, before
 * it where the viewport's edge leaves no room after, below where none is
 * left above. Its fill says where it stands: hollow while the session
 * hasn't heard it (no number yet while it is being written), filled once
 * sent, recessed when resolved, which is drawn only while its thread is
 * open. A 2px raised ring and the surface ladder's lift (`--lift-shadow`,
 * read off the page as every token is) lift it off the page; a pin
 * reached by the keyboard (the host's J and K, a row taken by keys) adds a
 * second ring in the focus ink, until a press; an open pin is marked by its
 * open card, never by a ring (DESIGN.md, The One Ring Rule); a dot on its
 * top end says the agent is working on it (the live dot, breathing) or has
 * answered and the person hasn't looked (the needs-you dot, echoing three
 * loops, then still).
 *
 * A pill stands on its element by CSS anchor positioning (core anchor-names.ts):
 * the element takes the pill's anchor name, and the pill's tail corner
 * stands on the pressed point, written as percentages of the element's box
 * (`anchor(<percentage>)`), so the browser moves it with the element through
 * every scroll, the window's or a scroller's, every layout and every
 * resize, and no script of the overlay's runs for it. A pin on words stands
 * on the element round them. The pins on one thing are one anchored row,
 * in their numbers' order, `--spacing-inside` apart, so none covers
 * another. One made on blank space, whichever element holds it (reading.ts
 * `holdsBlank`) or the page as a whole, stands at its own point, and joins
 * another's row only where its pill would cover that one's. Near the viewport's edges the row tries the other sides of its
 * point (`@position-try`), its tail corner turned to the point where the
 * browser says which side it took (an anchored container query). A pill
 * whose element its scrollers have scrolled out of view is not drawn
 * (`position-visibility`). A pin on the page as a whole stands where it was
 * pressed, on a mark of the overlay's own laid at that point of the page
 * (whole-page.ts); one that names no point (the rail's whole-page comment)
 * stands at the viewport's top-right corner, `--spacing-items` in and under
 * the host's head. Every pill keeps clear of that head: one whose point is
 * close under it hangs below the point.
 *
 * A pin on an element inside a same-origin frame (frames.ts) stands in that
 * frame's document, anchored there, its pills' styles given that document
 * too ({@link PILL_SHEET}); a pin on ink stands past its group's top-right
 * corner, anchored to the element the group stands on. A browser whose
 * anchors don't follow their transforms (Firefox, Safari 26:
 * core anchor-names.ts `needsShifts`) has each pill moved by the
 * distance its element's transforms move it, measured as the page changes.
 *
 * Every pin is placed again from its anchor whenever the page changes (core
 * `findAnchor`: source file:line, then selector, then text). A page's pin
 * whose element none of them finds for a while (absent.ts: a page drawing
 * a part of itself again has it back within it) goes to the moved tray
 * (`movedAt`) until its anchor finds its element again or the person places
 * it again. A pin on the page as a whole stands on its body (core
 * `wholePage`), whatever the page says now, and never goes there; nor does
 * one kept on a page-sized container (core `findAnchor`'s `page`), which
 * stands on the body again.
 *
 * The comment being written follows its element the same way: when the
 * page draws it again, its pill stands on the one its anchor, read at the
 * press, finds now (PinsDeps `redraft`).
 *
 * Resting on a pin chooses its element (the overlay's one target) and asks
 * the host for its peek; a press on it opens its thread in the host. The
 * host draws the composer, the thread and the peek; this tells it where the
 * open pin and the one being written stand as the page scrolls, and where
 * each pin's picture is cropped (`cropOf`).
 */

import {
  type Anchorable,
  anchorable,
  anchorName,
  nameOff,
  nameOn,
  shiftTranslate,
  type Tree,
  transformShifts,
} from "@cawco/core/anchor-names";
import { breathPhase } from "@cawco/core/breath";
import {
  bringInto,
  type Scroller,
  scrollersOf,
  scrollMoves,
} from "@cawco/core/bring-into-view";
import {
  type AnchorFound,
  anchorRereader,
  type PageAnchor,
  type PinnedElement,
  type RereadView,
  wholePage,
} from "@cawco/core/comments/anchor";
import {
  DRAFT_PIN,
  type MadeAway,
  type Unplaced,
} from "@cawco/core/comments/made-view";
import {
  newId,
  type Pin,
  type PinState,
  pinUnsent,
  placeOf,
  placePin,
  readPins,
  goneOf as tombstonesOf,
  writePin,
} from "@cawco/core/comments/model";
import { pinName } from "@cawco/core/pin-name";
import { absences } from "./absent";
import { artifact, PLACED } from "./artifact";
import { type Box, clipOf, meets, pageBox, rectOf } from "./frames";
import { fitToPage, footKept, insetFoot, OVERLAY_LAYER_STYLE } from "./ink";
import { drawnHere } from "./made-view";
import { motionOk } from "./motion";
import { ownNode } from "./own-nodes";
import type { DraftTarget, Pins } from "./pins-types";
import { durationMs, type InkChrome } from "./radial";
import { holdsBlank } from "./reading";
import {
  bandsAt,
  type FootPad,
  inBands,
  innerScroller,
  liftUnder,
  padFoot,
  pageScrolls,
  unpadFoot,
} from "./scrollers";
import { steadyFrame } from "./steady-frame";
import { coveredByFloat, onFloats, overlayTop, standOn } from "./top-layer";
import { hearTrees, isWhole, treeOf } from "./trees";
import { carriedIn, placesOn, wholeBox } from "./whole-page";

const SVG = "http://www.w3.org/2000/svg";

/** Room round a mark's crop, px. Our call. */
const CROP_PAD = 24;
/** How far a pin's crop reaches from the point it was made at, each way, px: a big element is cropped round the point. Our call. */
const PIN_REACH = { x: 960, y: 640 } as const;
/** How long a scroller's glide has before a pill it should have lifted is looked at again, ms: past the browsers' own, about 750ms at most. Our call. */
const GLIDE_MS = 1000;
/** The loops a needs-you dot echoes before it stands still (DESIGN.md, Status dot). */
const ECHOES = 3;

/** A pin's element found, but drawn in no box in this view (`drawnHere`): it stands nowhere here. */
const HIDDEN = Symbol("hidden");

/**
 * The pills' styles, given every document a pill stands in (the page's,
 * a same-origin frame's) in its layer, each element of theirs reset first
 * (`all: initial`).
 * Each value a token gives is a custom property its layer carries
 * ({@link varsOf}); each row's point is its own (`--cawco-pin-x`,
 * `--cawco-pin-y`, percentages of its element's box from its start
 * sides). The ring is 2px (`--radius-xs` the tail's corner), the
 * finger's hit area 44px.
 */
const PILL_SHEET = `
cawco-pins {
  display: contents;

  &[hidden] {
    display: none;
  }
}

cawco-pin-group {
  all: initial;
  position: fixed;
  z-index: 2147483646;
  display: block flex;
  gap: var(--cawco-pin-gap);
  pointer-events: none;
  container-type: anchored;
  inset-inline-start: anchor(var(--cawco-pin-x));
  inset-block-end: anchor(var(--cawco-pin-y));
  margin-block-start: var(--cawco-pin-head);
  position-try-fallbacks: --cawco-pin-up-start, --cawco-pin-down-end, --cawco-pin-down-start;
  position-visibility: anchors-visible;
  position-visibility: anchor-visible;

  &[data-covered] {
    display: none;
  }

  &[data-page] {
    inset-inline-start: auto;
    inset-block-end: auto;
    inset-block-start: calc(var(--cawco-pin-head) + var(--cawco-pin-inset));
    inset-inline-end: var(--cawco-pin-inset);
    margin-block-start: 0;
    position-try-fallbacks: none;
    position-visibility: always;
  }
}

@position-try --cawco-pin-up-start {
  inset-inline-start: auto;
  inset-inline-end: anchor(var(--cawco-pin-x));
  inset-block-start: auto;
  inset-block-end: anchor(var(--cawco-pin-y));
}

@position-try --cawco-pin-down-end {
  margin-block-start: 0;
  inset-inline-start: anchor(var(--cawco-pin-x));
  inset-inline-end: auto;
  inset-block-start: anchor(var(--cawco-pin-y));
  inset-block-end: auto;
}

@position-try --cawco-pin-down-start {
  margin-block-start: 0;
  inset-inline-start: auto;
  inset-inline-end: anchor(var(--cawco-pin-x));
  inset-block-start: anchor(var(--cawco-pin-y));
  inset-block-end: auto;
}

cawco-pin {
  all: initial;
  position: relative;
  display: block grid;
  place-items: center;
  box-sizing: border-box;
  block-size: var(--cawco-pin-h);
  min-inline-size: var(--cawco-pin-h);
  padding-inline: calc(var(--cawco-pin-pad) - 2px);
  border: 2px solid var(--cawco-pin-edge);
  border-radius: calc(var(--cawco-pin-h) / 2);
  background: var(--cawco-pin-face);
  box-shadow:
    0 0 0 2px var(--cawco-pin-raised),
    var(--cawco-pin-lift);
  color: var(--cawco-pin-ink);
  font: var(--cawco-pin-font);
  font-variant-numeric: tabular-nums;
  line-height: 1;
  white-space: nowrap;
  user-select: none;
  -webkit-user-select: none;
  cursor: pointer;
  pointer-events: auto;
  --cawco-pin-edge: var(--cawco-pin-action);
  --cawco-pin-face: var(--cawco-pin-raised);
  --cawco-pin-ink: var(--cawco-pin-action);

  &::before {
    content: "";
    position: absolute;
    inset: -4px;
  }

  @media (pointer: coarse) {
    &::before {
      inset: calc(-2px - max(0px, (44px - var(--cawco-pin-h)) / 2));
    }
  }

  &[data-state="sent"] {
    --cawco-pin-edge: var(--cawco-pin-action);
    --cawco-pin-face: var(--cawco-pin-action);
    --cawco-pin-ink: var(--cawco-pin-on-action);
  }

  &[data-state="resolved"] {
    --cawco-pin-edge: var(--cawco-pin-recessed);
    --cawco-pin-face: var(--cawco-pin-recessed);
    --cawco-pin-ink: var(--cawco-pin-strong);
  }

  &[data-keyed] {
    box-shadow:
      0 0 0 2px var(--cawco-pin-raised),
      var(--cawco-pin-lift),
      0 0 0 4px var(--cawco-pin-focus);
  }

  &[data-draft]:not([data-parked]) {
    cursor: auto;
    pointer-events: none;
  }
}

cawco-pin-group:not([data-page]) > cawco-pin:first-child {
  border-end-start-radius: 2px;
}

@container anchored(fallback: --cawco-pin-up-start) {
  cawco-pin-group:not([data-page]) > cawco-pin {
    &:first-child {
      border-end-start-radius: calc(var(--cawco-pin-h) / 2);
    }

    &:last-child {
      border-end-end-radius: 2px;
    }
  }
}

@container anchored(fallback: --cawco-pin-down-end) {
  cawco-pin-group:not([data-page]) > cawco-pin:first-child {
    border-end-start-radius: calc(var(--cawco-pin-h) / 2);
    border-start-start-radius: 2px;
  }
}

@container anchored(fallback: --cawco-pin-down-start) {
  cawco-pin-group:not([data-page]) > cawco-pin {
    &:first-child {
      border-end-start-radius: calc(var(--cawco-pin-h) / 2);
    }

    &:last-child {
      border-start-end-radius: 2px;
    }
  }
}

cawco-pin-dot,
cawco-pin-echo {
  all: initial;
  position: absolute;
  inset-block-start: calc(-1px - var(--cawco-pin-dot-size) / 2);
  inset-inline-end: calc(-1px - var(--cawco-pin-dot-size) / 2);
  inline-size: var(--cawco-pin-dot-size);
  block-size: var(--cawco-pin-dot-size);
  border-radius: 50%;
  background: var(--cawco-pin-attn);
  pointer-events: none;
}

cawco-pin-dot {
  box-shadow: 0 0 0 var(--cawco-pin-dot-cut) var(--cawco-pin-raised);

  &[data-dot="live"] {
    background: var(--cawco-pin-dot);
  }
}

cawco-pin-echo {
  opacity: 0;
}
`;

/** Where a pin stands: its element, and the point on it its tail stands on (fractions of its box, from its left and top; the page as a whole has all it scrolls through: whole-page.ts). */
interface Spot {
  el: Element | null;
  /** The ink group it stands past, on the group's element. */
  ink?: string;
  /** On blank space, pressed: it stands at its own point, not in its element's row. */
  own: boolean;
  /** On the page as a whole at no point of it: the viewport's top-right corner. */
  page: boolean;
  point: { x: number; y: number };
}

/** A pin standing, and its pill. */
type Placed = Spot & { pill: HTMLElement };

/** What a row's pills stand on: a thing itself, an ink group, or a point on blank space, by the first pin made there. */
type RowKey = Element | string;

/** One anchored row of pills: what they stand on, the element its box is anchored to, the point the row's tail stands on, and its pills in order. */
interface Row {
  anchor: Anchorable;
  key: RowKey;
  pills: HTMLElement[];
  point: { x: number; y: number };
}

const round = (n: number) => Math.round(n * 10_000) / 10_000;

/** `box` with {@link CROP_PAD} round it. */
export const padded = (box: Box): Box => ({
  x: box.x - CROP_PAD,
  y: box.y - CROP_PAD,
  w: box.w + 2 * CROP_PAD,
  h: box.h + 2 * CROP_PAD,
});

/** A viewport rect as a box. */
const boxOf = (rect: DOMRect): Box => ({
  x: rect.x,
  y: rect.y,
  w: rect.width,
  h: rect.height,
});

/** Where the page's point `at` lies on `box`, as fractions; 0 along an extent it has none of. */
const fractionsOn = (box: Box, [x, y]: [number, number]) => ({
  x: box.w > 0 ? (x - box.x) / box.w : 0,
  y: box.h > 0 ? (y - box.y) / box.h : 0,
});

/** Whether the page's point `at` lies where `el`'s frames and scroll containers show it; always, where nothing clips it. */
const showsAt = (el: Element | null, at: [number, number]): boolean => {
  const clip = el ? clipOf(el) : null;
  if (!clip) {
    return true;
  }
  const x = at[0] - scrollX;
  const y = at[1] - scrollY;
  return x >= clip.left && x <= clip.right && y >= clip.top && y <= clip.bottom;
};

/** Whether any of the page's box lies where `el`'s frames and scroll containers show it; always, where nothing clips it. */
const showsAny = (el: Element | null, box: Box): boolean => {
  const clip = el ? clipOf(el) : null;
  return (
    !clip ||
    meets(
      { x: box.x - scrollX, y: box.y - scrollY, w: box.w, h: box.h },
      { x: clip.x, y: clip.y, w: clip.width, h: clip.height }
    )
  );
};

/**
 * `into` brought to hold `nodes`, in order: a node is moved only where it
 * stands elsewhere, so one drawn again where it stood never leaves the page
 * (a press that started on it lands on it); what else it held is taken out.
 */
function holdIn(into: Element, nodes: Element[]) {
  for (const [i, node] of nodes.entries()) {
    const at = into.children[i];
    if (at !== node) {
      into.insertBefore(node, at ?? null);
    }
  }
  while (into.children.length > nodes.length) {
    into.lastElementChild?.remove();
  }
}

/**
 * The element a pill on `el` anchors to, and the point on it: `el` itself,
 * or for a shape inside an `<svg>` (which lays out no box of its own to
 * anchor to), the outermost `<svg>` round it (the last of its SVG
 * ancestors), the point read on that.
 */
const anchorFor = (
  el: Element,
  point: { x: number; y: number }
): { anchor: Anchorable; point: { x: number; y: number } } | null => {
  let outer: Element = el;
  for (
    let up = el.namespaceURI === SVG ? el.parentElement : null;
    up?.namespaceURI === SVG;
    up = up.parentElement
  ) {
    outer = up;
  }
  if (!anchorable(outer, treeOf(outer))) {
    return null;
  }
  if (outer === el) {
    return { anchor: outer, point };
  }
  const box = pageBox(el);
  return {
    anchor: outer,
    point: fractionsOn(pageBox(outer), [
      box.x + point.x * box.w,
      box.y + point.y * box.h,
    ]),
  };
};

export interface PinsDeps {
  /** What a page's mark stands on, read from `el` as it is now; at `point` on it (fractions of its box), where in the file viewer's file that is. */
  anchorOf: (el: Element, point?: { x: number; y: number }) => PageAnchor;
  /** A mark's anchor as this page may read it, `at` when the mark was made (page.ts `anchorToday`). */
  anchorToday: (anchor: PageAnchor, at: string) => PageAnchor;
  /** The page stands in the iPhone or Mac app, whose card opens a pin a tap writes (page.ts `appCommenting`, until tsk-59). */
  appCommenting: () => boolean;
  chrome: InkChrome;
  /** The radial's Comment on an ink group: a comment is written on it (the page's composer opens). */
  compose: (target: DraftTarget, elements: PinnedElement[] | string[]) => void;
  /** The overlay's description of `el`, its markup left out. */
  describe: (el: Element) => PinnedElement;
  /** What the comment being written stands on, as its element was last read; null while none is written. */
  draftAnchor: () => PageAnchor | null;
  /** A placed ink group's box in the page, px, and the element it stands on; null when it is not on the page. */
  groupAt: (id: string) => { box: Box; el: Element } | null;
  /** How far down the viewport the host's floating head reaches over the page, px. */
  headRoom: () => number;
  /** Where a page's anchor stands now, and by what; null when nothing on the page matches it. */
  locate: (anchor: PageAnchor) => AnchorFound<Element> | null;
  /**
   * Why this view can't judge the mark on `anchor` (made-view.ts
   * `madeAway`): it shows another story of the sheet, or draws the page
   * otherwise than the mark was made in; null where it draws the page as
   * made, and only then may it move the mark aside or anchor it again.
   */
  madeAway: (anchor: PageAnchor) => MadeAway | null;
  /**
   * Pin `el`'s element chosen in the overlay (The One Target Rule), or none;
   * `lead`, whether it leads the pointer's in Comment mode (a pill rested
   * on, a pin stepped to), left out to keep the lead as it was.
   */
  outline: (el: Element | null, lead?: boolean) => void;
  post: (type: string, payload?: object) => void;
  /**
   * The comment being written, its element no longer in the page (the page
   * drew it again): its target on the element its anchor, read at the
   * press, finds now; null while none stands there.
   */
  redraft: () => DraftTarget | null;
  /** The parked draft's pill pressed: its composer opens again. */
  reopenDraft: () => void;
  /** What this view reads of itself as it anchors its pins again (core `anchorRereader`, page.ts `rereadView`). */
  rereadView: RereadView<Element>;
  /** Whether this view shows the sheet's story the mark on `anchor` was made on (made-view.ts `showsStory`): a mark on another story stands nowhere here. */
  showsStory: (anchor: PageAnchor) => boolean;
  /** Whether an anchor's frames lead to one still loading: not found yet, and not gone. */
  waiting: (anchor: PageAnchor) => boolean;
}

/** The document `tree` is in. */
const docOf = (tree: Tree): Document =>
  tree.ownerDocument ?? (tree as Document);

export function startPins(deps: PinsDeps): Pins {
  const { chrome } = deps;
  /**
   * The room under the page's foot (ink.ts `fitToPage`): as tall as the
   * page's scroll and past it while room is kept there, one pixel wide, for a pill lifted
   * clear of the host's chrome ({@link giveRoom}) or the host's own foot
   * (`footKept`); folded away otherwise. The pills stand in no box of it.
   */
  const room = document.createElementNS(SVG, "svg");
  room.setAttribute("data-cawco-pins", "");
  room.setAttribute("aria-hidden", "true");
  room.style.cssText = OVERLAY_LAYER_STYLE;
  overlayTop(document).append(room);

  /** Each tree's layer of pills, made the first time a pill stands there ({@link layerIn}); this page's document's made now. */
  const layers = new Map<Tree, HTMLElement>();
  /** Whether the pins are shown (⇧C hides them): a layer made later takes it too. */
  let shown = true;
  /**
   * The layer of pills in `tree`: its styles, then its rows. It stands in the
   * overlay's box in that tree's top layer (top-layer.ts), after all it
   * holds and over every float the page shows, since a fixed box anchors
   * only to what comes before it ("acceptable anchor element",
   * css-anchor-position-1 §3.2), in that box's own root, so no rule of the
   * page's reaches a pill and what it writes is never read as the page
   * changing.
   */
  const layerIn = (tree: Tree): HTMLElement => {
    let held = layers.get(tree);
    if (!held) {
      const doc = docOf(tree);
      held = doc.createElement("cawco-pins");
      held.setAttribute("aria-hidden", "true");
      const sheet = doc.createElement("style");
      sheet.textContent = PILL_SHEET;
      held.append(sheet);
      held.hidden = !shown;
      layers.set(tree, held);
    }
    // In the overlay's box in that tree's top layer, which stands after all
    // it holds and over every float its page shows (top-layer.ts).
    const top = overlayTop(tree);
    if (held.parentNode !== top) {
      top.append(held);
    }
    return held;
  };
  const layer = layerIn(document);

  /** The page's pins as its doc holds them, each whole (core `readPins`). */
  const pinsMap = () => readPins(artifact.doc());
  /**
   * Pin `id`'s thread opened in the host, carrying the pin as this page
   * holds it: a host whose own doc doesn't hold it yet (it reaches the
   * host's only through the hub, and the page's link is down) draws the
   * thread from that, and writes its words through the page (`cawco:reply`).
   */
  const open = (id: string, made = false) => {
    if (id === DRAFT_PIN) {
      deps.reopenDraft();
      return;
    }
    const pin = pinsMap().get(id);
    deps.post("cawco:pin-open", {
      id,
      // Every open the page makes is a press: the field draws no ring.
      via: "pointer",
      // The apps' card takes a pin it just made back when dismissed unsaid (`cawco:withdraw`).
      ...(made ? { made: true } : {}),
      ...(pin ? { pin } : {}),
    });
  };
  const onPage = () => artifact.kind() !== "canvas";
  /**
   * A pin whose element is gone may be moved aside, and an anchor that reads
   * otherwise now is written again, only on a page the agent wrote or a sheet
   * of its components (re-read after each HMR update), by the one view the
   * hub named to place its marks (artifact.ts `places`: two views of one
   * page each read it at their own width and wrote their own readings back
   * and forth), once it has laid out, and once what the device kept of the
   * doc is in (artifact.ts `stored`): the hub's embedded copy may still hold
   * a pin the device deleted, and a write of it would stand against that
   * deletion.
   */
  const settled = () => placing() && artifact.places() && artifact.stored();
  /** Whether this view draws the page as the mark on `anchor` was made (`deps.madeAway`). */
  const judges = (anchor: PageAnchor) => deps.madeAway(anchor) === null;
  /**
   * Whether this page's marks stand on its elements as the agent wrote
   * them: a page the agent wrote or a sheet of its components, laid out.
   * Every view of one reads which of its marks it doesn't draw, and why
   * ({@link unplacedOf}); the one view the hub names writes ({@link settled}).
   */
  const placing = () =>
    (artifact.kind() === "page" || artifact.kind() === "component") &&
    document.readyState !== "loading";

  /** Each pin standing on the page: where, and its pill. */
  const placed = new Map<string, Placed>();
  /** Each pin the last draw looked for, placed or not (`placedOn`). */
  let looked = new Set<string>();
  /** The comment being written: where it stands, and its pill. */
  let drafted: (DraftTarget & { spot?: Spot; pill?: HTMLElement }) | null =
    null;
  let focused: string | null = null;
  /** The focused pin was reached by the keyboard: its pill wears the focus ring, until a press. */
  let keyed = false;
  let tracked: string | null = null;
  /** The pill the pointer rests on: counted only while it stands, since a pill taken off under the pointer hears no pointerleave. */
  let pillUnder: HTMLElement | null = null;
  /** The pin whose row in the host's list the pointer or the keyboard rests on (`hover`). */
  let rowUnder: string | null = null;
  /**
   * The pin whose element is chosen now: the one the pointer rests on, else
   * the open thread's, else the one the keyboard stepped to while it stays
   * there. None at rest: a pin closed, or only focused by a press, marks
   * nothing on the page, so the page stays readable under its pins.
   */
  const chosen = (): string | null =>
    (pillUnder?.isConnected ? pillUnder.getAttribute("data-pin-id") : null) ??
    rowUnder ??
    tracked ??
    (keyed ? focused : null);
  /** Whether the pins chose an element last ({@link outlineChosen}), so a pin let go takes its outline with it. */
  let outlined = false;
  /**
   * The chosen pin's element outlined (page.ts `outline`), where it stands
   * now; when none is chosen, the outline the pins drew taken off, and any
   * other left as it stands (a change's step). `lead` as `outline` takes it.
   */
  const outlineChosen = (lead?: boolean) => {
    const id = chosen();
    if (id === null && !outlined) {
      return;
    }
    outlined = id !== null;
    deps.outline(id ? (placed.get(id)?.el ?? null) : null, lead);
  };
  let live = new Set<string>();
  let unread = new Set<string>();
  /** When each unread answer's dot began its echo (`performance.now()`): its three loops run from there. */
  const echoed = new Map<string, number>();
  /** What of the page's viewport the host's chrome covers (`cawco:covered`): a phone's card or rail. */
  let covered: Box[] = [];
  /**
   * Whose pill the room under the page's foot, or its scroll container's,
   * was made for ({@link giveRoom}): a pin's id, or {@link DRAFT_PIN} for the
   * comment being written; null while the page has its own scroll.
   */
  let insetFor: string | null = null;
  /** The room given under a scroll container's content (scrollers.ts `padFoot`), while it stands. */
  let footPad: FootPad | null = null;

  const anchoredEl = (pin: Pin): Element | null =>
    "selector" in pin.anchor ? (deps.locate(pin.anchor)?.el ?? null) : null;

  /** Whether `el` is its document's page as a whole. */
  const isPage = (el: Element | null) => !!el && isWhole(el);

  /** Where a pin at `point` on `el` (fractions of its box) stands; its top-right corner where it names none. */
  const spotOn = (
    el: Element,
    point: { x: number; y: number } | undefined
  ): Spot =>
    isPage(el) && !point
      ? { el, own: false, page: true, point: { x: 0, y: 0 } }
      : {
          el,
          own: !!point && (isPage(el) || holdsBlank(el)),
          page: false,
          point: point ?? { x: 1, y: 0 },
        };
  /** Whether a pin at `spot` stands at a point of the page as a whole. */
  const onWhole = (spot: Spot): boolean =>
    isPage(spot.el) && !(spot.page || spot.ink);
  /** The box `el`'s points are fractions of, in the page: its own, or all the page scrolls through. */
  const boxOn = (el: Element): Box =>
    isPage(el) ? wholeBox(el.ownerDocument) : pageBox(el);

  /** Where a mark on ink group `ink` stands: past its box's top-right corner, on the element the group stands on; null where the group is not drawn. */
  const onInk = (ink: string): Spot | null => {
    const at = deps.groupAt(ink);
    if (!at) {
      return null;
    }
    return {
      el: at.el,
      ink,
      own: false,
      page: false,
      point: fractionsOn(pageBox(at.el), [at.box.x + at.box.w, at.box.y]),
    };
  };

  /** Where a pin on ink stands: past its group; hidden where its ink stands nowhere here and its element is drawn in no box; null where neither is found. */
  const inkSpotOf = (pin: Pin, ink: string): Spot | typeof HIDDEN | null => {
    const spot = onInk(ink);
    if (spot) {
      return spot;
    }
    const el = anchoredEl(pin);
    return el && !drawnHere(el) ? HIDDEN : null;
  };

  /** Where pin `pin` stands in the page now; HIDDEN where its element is found but drawn in no box here ({@link drawnHere}); null when it is not on it. */
  const spotOf = (pin: Pin): Spot | typeof HIDDEN | null => {
    if (pin.ink) {
      return inkSpotOf(pin, pin.ink);
    }
    if (!("selector" in pin.anchor && deps.showsStory(pin.anchor))) {
      return null;
    }
    if (wholePage(pin.anchor)) {
      const el = deps.locate(pin.anchor)?.el ?? document.body;
      return el ? spotOn(el, pin.point) : null;
    }
    const found = deps.locate(pin.anchor);
    if (!found) {
      return null;
    }
    return drawnHere(found.el) ? spotOn(found.el, pin.point) : HIDDEN;
  };

  /** Where `spot`'s point is in the page now, px. */
  const pointOf = (spot: Spot): [number, number] => {
    const el = spot.el ?? document.body;
    const box = onWhole(spot) ? boxOn(el) : pageBox(el);
    return [box.x + spot.point.x * box.w, box.y + spot.point.y * box.h];
  };
  /** Whether `spot`'s frames and scroll containers show it now: its point, or for a pin on ink any of its ink. */
  const showsNow = (spot: Spot): boolean => {
    if (spot.page) {
      return true;
    }
    const ink = spot.ink ? deps.groupAt(spot.ink) : null;
    return ink ? showsAny(spot.el, ink.box) : showsAt(spot.el, pointOf(spot));
  };
  /** A pill's box in the top viewport, px. */
  const pillBox = (pill: HTMLElement): Box => boxOf(rectOf(pill));
  /** What a pin stands on, in the top viewport, px: its ink's box, or its element's. */
  const standingBox = (spot: Spot): Box => {
    const ink = spot.ink ? deps.groupAt(spot.ink) : null;
    if (ink) {
      return {
        x: ink.box.x - scrollX,
        y: ink.box.y - scrollY,
        w: ink.box.w,
        h: ink.box.h,
      };
    }
    return boxOf(rectOf(spot.el ?? document.body));
  };

  /**
   * The anchors whose element stands otherwise in the page now (a revision
   * moved or reworded it), to be written back so the next look finds it by
   * its selector; one that still stands as it was, read by this view or any
   * other, is left alone (core `anchorRereader`). A moved pin whose anchor
   * finds its element again (the page drew it back, a revision restored it)
   * stands on the page again, out of the moved tray. Each as it is to be
   * written; none but those this view draws the page for as they were made
   * (`judges`): a phone's layout may lack a desk's element, and another
   * element reading its words would take the pin.
   */
  const reread = anchorRereader(deps.rereadView);
  const reanchor = (pins: Pin[]) => {
    const moves: Pin[] = [];
    for (const pin of pins) {
      if (
        !("selector" in pin.anchor) ||
        (pin.movedAt && pin.ink && !deps.groupAt(pin.ink)) ||
        !judges(pin.anchor)
      ) {
        continue;
      }
      const found = deps.locate(deps.anchorToday(pin.anchor, pin.at));
      if (!found) {
        continue;
      }
      const { anchor, changed } = reread(
        pin.id,
        pin.anchor,
        deps.anchorOf(found.el),
        found
      );
      // A place is written only as this view reads it back: one it would
      // find nothing by stands missing on the next draw, is moved aside, is
      // found again here, and is written again, for ever.
      if ((changed || pin.movedAt) && deps.locate(anchor)?.el === found.el) {
        const { movedAt: _moved, ...rest } = pin;
        moves.push({ ...rest, anchor });
      }
    }
    return moves;
  };

  /** The tokens a pill is painted with, read once per draw in one style pass: a token is the page's style, read there and then. */
  const paintOf = () => {
    const read = chrome.tokens({
      action: ["--color-accent"],
      onAction: ["--color-on-accent"],
      raised: ["--color-bg"],
      recessed: ["--color-ui-2"],
      strong: ["--color-tx"],
      focus: ["--color-accent"],
      dot: ["--color-live"],
      attn: ["--color-needs"],
      lift: ["--lift-shadow", "box-shadow"],
      fontFamily: ["--font-sans", "font-family"],
      fontSize: ["--text-base", "font-size"],
      height: ["--spacing-row-compact", "width"],
      pad: ["--spacing-items", "width"],
      gap: ["--spacing-inside", "width"],
      inset: ["--spacing-items", "width"],
      loop: ["--duration-loop", "transition-duration"],
      breathFloor: ["--breath-floor", "opacity"],
      breathEase: ["--ease-in-out", "transition-timing-function"],
      ease: ["--ease-out", "transition-timing-function"],
    });
    const gap = Number.parseFloat(read.gap) || 4;
    const loop = durationMs(read.loop);
    return {
      action: read.action,
      onAction: read.onAction,
      raised: read.raised,
      recessed: read.recessed,
      strong: read.strong,
      focus: read.focus,
      // A page with no ladder lifts nothing: the list stays one to drop.
      lift: read.lift && read.lift !== "none" ? read.lift : "0 0 #0000",
      dot: read.dot,
      attn: read.attn,
      font: `500 ${read.fontSize || "14px"} ${read.fontFamily || "sans-serif"}`,
      height: Number.parseFloat(read.height) || 28,
      pad: Number.parseFloat(read.pad) || 8,
      gap,
      inset: Number.parseFloat(read.inset) || 8,
      dotSize: gap * 1.5,
      dotCut: gap * 0.375,
      loop,
      breath: loop * 2,
      breathFloor: Number.parseFloat(read.breathFloor),
      breathEase: read.breathEase,
      ease: read.ease,
    };
  };
  type Paint = ReturnType<typeof paintOf>;

  /** The custom properties a layer carries for {@link PILL_SHEET}: the tokens as the overlay reads them, which no page document holds, and what the host's head takes of its window (`head`, px). */
  const varsOf = (paint: Paint, head: number): string =>
    [
      ["head", `${head}px`],
      ["action", paint.action],
      ["on-action", paint.onAction],
      ["raised", paint.raised],
      ["recessed", paint.recessed],
      ["strong", paint.strong],
      ["focus", paint.focus],
      ["lift", paint.lift],
      ["dot", paint.dot],
      ["attn", paint.attn],
      ["font", paint.font],
      ["h", `${paint.height}px`],
      ["pad", `${paint.pad}px`],
      ["gap", `${paint.gap}px`],
      ["inset", `${paint.inset}px`],
      ["dot-size", `${paint.dotSize}px`],
      ["dot-cut", `${paint.dotCut}px`],
    ]
      .map(([name, value]) => `--cawco-pin-${name}:${value}`)
      .join(";");
  /** What each layer's custom properties were last written as. */
  const layerVars = new WeakMap<HTMLElement, string>();
  /** `held`'s custom properties written, where they changed. */
  const paintLayer = (held: HTMLElement, paint: Paint) => {
    const vars = varsOf(
      paint,
      held.ownerDocument === document ? deps.headRoom() : 0
    );
    if (layerVars.get(held) !== vars) {
      layerVars.set(held, vars);
      held.style.cssText = vars;
    }
  };

  const stateOf = (pin: Pin | null): PinState => {
    if (!pin) {
      return "provisional";
    }
    if (pin.resolvedAt) {
      return "resolved";
    }
    return pinUnsent(pin) ? "unsent" : "sent";
  };

  /**
   * A pill's dot on its top end, cut round by `--status-dot-cut`: working,
   * the live dot, breathing; an answer unread, the needs-you dot with its
   * echo (DESIGN.md, Status dot).
   */
  const dotOf = (id: string, paint: Paint, doc: Document): Element[] => {
    const working = live.has(id);
    const mark = doc.createElement("cawco-pin-dot");
    mark.setAttribute("data-dot", working ? "live" : "unread");
    if (!working) {
      return [mark, echoOf(id, paint, doc)];
    }
    if (motionOk()) {
      // Live work breathes (DESIGN.md), on the one shared breath the
      // dashboard's live dot runs (its `breath` keyframes: down to the floor
      // half a breath in and back, each half on --ease-in-out), the owner's
      // pick: "One breath everywhere".
      const breath = mark.animate(
        [
          { opacity: 1, easing: paint.breathEase },
          { opacity: paint.breathFloor, easing: paint.breathEase },
          { opacity: 1 },
        ],
        { duration: paint.breath, iterations: Number.POSITIVE_INFINITY }
      );
      // On the one clock (core breath.ts): in step with the dashboard's
      // live dots and with this pill as it was drawn before, never from
      // its start.
      const now = Number(doc.timeline.currentTime ?? performance.now());
      breath.startTime =
        now - breathPhase(performance.timeOrigin, now, paint.breath);
    }
    return [mark];
  };

  /**
   * An unread answer's echo on its dot: a ring growing from it as it fades,
   * once a `--duration-loop`, three loops from when the answer was first drawn
   * unread and then still, however often the pill is drawn again in them.
   */
  const echoOf = (id: string, paint: Paint, doc: Document): Element => {
    const ring = doc.createElement("cawco-pin-echo");
    const now = performance.now();
    const started = echoed.get(id) ?? now;
    echoed.set(id, started);
    const spent = now - started;
    if (motionOk() && spent < paint.loop * ECHOES) {
      const echo = ring.animate(
        [
          { opacity: 1, transform: "scale(1)" },
          { opacity: 0, transform: "scale(2)", offset: 0.75 },
          { opacity: 0, transform: "scale(2)" },
        ],
        { duration: paint.loop, iterations: ECHOES, easing: paint.ease }
      );
      echo.currentTime = spent;
    }
    return ring;
  };

  /**
   * Each drawn pill, by its pin's id, kept from draw to draw while its pin
   * is drawn: a draw paints it again in place ({@link pinPill}), so a press
   * that started on it still lands on it, whatever is drawn under the
   * pointer between its pointerdown and its pointerup. Made in the document
   * its pin stands in, and made again there when its pin's element moves to
   * another (a frame's, or the page's), so its dot breathes on that
   * document's clock.
   */
  const pills = new Map<string, HTMLElement>();
  /** The comment being written's pill, kept as its pins' are. */
  let draftPill: HTMLElement | null = null;

  /**
   * Pin `id`'s pill, pressable: made once, with what resting on it and
   * pressing it do read where it stands now ({@link placed}); resting on it
   * chooses its element and asks for its peek.
   */
  const pillOf = (id: string, doc: Document): HTMLElement => {
    const kept = pills.get(id);
    if (kept?.ownerDocument === doc) {
      return kept;
    }
    kept?.remove();
    const pill = doc.createElement("cawco-pin");
    pill.setAttribute("data-pin-id", id);
    pill.addEventListener("pointerenter", () => {
      const where = placed.get(id);
      if (!where) {
        return;
      }
      pillUnder = pill;
      outlineChosen(true);
      // Where the open thread's card is told it stands (`tell`): the thread
      // the rest draws is the card a press keeps, standing where it will.
      deps.post("cawco:peek", {
        id,
        mark: pillBox(where.pill),
        box: standingBox(where),
      });
    });
    pill.addEventListener("pointerleave", () => {
      if (pillUnder === pill) {
        pillUnder = null;
      }
      outlineChosen(false);
      deps.post("cawco:peek", { id: null });
    });
    pill.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      deps.post("cawco:peek", { id: null });
      open(id);
    });
    pills.set(id, pill);
    return pill;
  };

  /** What each kept pill was last painted from ({@link pinPill}). */
  const pillLooks = new WeakMap<HTMLElement, string>();

  /**
   * A pin's pill painted by state (the artifact panel's surface brief, A
   * pin's pill: its face, ring and inks are {@link PILL_SHEET}'s), its number
   * and its dot; one painted from the same look is left as it stands, so a
   * draw that changed nothing of it writes nothing to it.
   */
  const pinPill = (pin: Pin, paint: Paint, doc: Document): HTMLElement => {
    const pill = pillOf(pin.id, doc);
    const look = JSON.stringify([
      pin.number,
      stateOf(pin),
      keyed && pin.id === focused,
      live.has(pin.id),
      unread.has(pin.id),
      motionOk(),
      paint.breath,
      paint.breathFloor,
      paint.loop,
    ]);
    if (pillLooks.get(pill) === look) {
      return pill;
    }
    pillLooks.set(pill, look);
    pill.setAttribute("data-pin", String(pin.number));
    pill.setAttribute("data-state", stateOf(pin));
    pill.toggleAttribute("data-keyed", keyed && pin.id === focused);
    pill.replaceChildren(
      String(pin.number),
      ...(live.has(pin.id) || unread.has(pin.id)
        ? dotOf(pin.id, paint, doc)
        : [])
    );
    return pill;
  };

  /**
   * Writes the pins found again by their source, text or the page, and moves
   * aside those no anchor finds; never one the doc holds deleted (core
   * `goneOf`), nor one gone from the doc since it was read. Written as the
   * overlay's own placing (artifact.ts `PLACED`): the draw that wrote it
   * has drawn it, so it draws nothing again here.
   */
  const settle = (moves: Pin[], missing: Pin[]) => {
    const pins = pinsMap();
    const buried = tombstonesOf(artifact.doc());
    // One the panel holds and the hub doesn't (artifact.ts `hold`) is only drawn: nothing of it is the doc's.
    const stillHeld = (pin: Pin) =>
      pins.has(pin.id) && !(buried.has(pin.id) || artifact.handed(pin.id));
    const found = moves.filter(stillHeld);
    const aside = missing.filter(stillHeld);
    if (found.length === 0 && aside.length === 0) {
      return;
    }
    const at = new Date().toISOString();
    const doc = artifact.doc();
    doc.transact(() => {
      for (const pin of found) {
        placePin(doc, pin.id, placeOf(pin));
      }
      for (const pin of aside) {
        placePin(doc, pin.id, { ...placeOf(pin), movedAt: at });
      }
    }, PLACED);
  };

  /**
   * Whether a pin no anchor finds is missing, not waiting on a frame still
   * loading, in a view that draws the page as the pin was made
   * (`judges`): one that draws it otherwise (another width, another
   * scheme, another story) can't tell the page losing the element from its
   * own layout leaving it out, and the pin stands where it was put.
   */
  const goneFrom = (pin: Pin) =>
    !(
      "selector" in pin.anchor &&
      (deps.waiting(pin.anchor) || !judges(pin.anchor))
    );
  /** How long each pin has stood missing: one is gone only after a while, the page drawn again then. */
  const absent = absences(() => draw());

  /**
   * Of the pins no anchor finds now, those gone: no frame they stand in
   * loading, this view drawing the page as each was made, and missing a
   * while ({@link absences}). Read in every view of the page ({@link
   * placing}), and written by the one the hub names ({@link settled}). None
   * where a pin is never moved aside (a preview of a session's app): its
   * absence is not timed, so no timer draws the page again for it.
   */
  const goneOf = (missing: Pin[]): Pin[] => {
    if (!placing()) {
      absent.keep([]);
      return [];
    }
    const waited = missing.filter(goneFrom);
    absent.keep(waited.map((pin) => pin.id));
    return waited.filter((pin) => absent.missed(pin.id));
  };

  /**
   * The pins this view doesn't draw on their element, and why, as this view
   * alone reads them (core comments made-view.ts `Unplaced`), in its order:
   * made where this view can't judge it (another story, or another width
   * or scheme: `deps.madeAway`), with where, whether or not it finds the
   * element; else found but drawn in no box here ({@link drawnHere}); else
   * gone from the page ({@link goneOf}). None outside a page the agent wrote
   * or a sheet ({@link placing}), and none waiting on a frame.
   */
  const unplacedOf = (
    gone: Pin[],
    hidden: Pin[],
    missing: Pin[]
  ): Record<string, Unplaced> => {
    const read: Record<string, Unplaced> = {};
    if (!placing()) {
      return read;
    }
    const goneIds = new Set(gone.map((pin) => pin.id));
    for (const pin of hidden) {
      read[pin.id] = whyOff(pin, "hidden") ?? { why: "hidden" };
    }
    for (const pin of missing) {
      const why = whyOff(pin, goneIds.has(pin.id) ? "gone" : null);
      if (why) {
        read[pin.id] = why;
      }
    }
    return read;
  };

  /**
   * Why `pin` stands off the page in this view: where it was made, asked
   * first, when this view can't judge it, found or not (`deps.madeAway`);
   * else `found`, what this view read of it; null while its frame loads.
   */
  const whyOff = (
    pin: Pin,
    found: "gone" | "hidden" | null
  ): Unplaced | null => {
    const anchor = "selector" in pin.anchor ? pin.anchor : null;
    if (anchor && deps.waiting(anchor)) {
      return null;
    }
    const away = anchor ? deps.madeAway(anchor) : null;
    return away ?? (found ? { why: found } : null);
  };

  /** What this view last said of the pins it doesn't draw; null before its first draw said anything. */
  let saidUnplaced: string | null = null;
  /**
   * The pins this view doesn't draw, and why, said to the host when they
   * change (`cawco:pins-unplaced`): its moved tray lists them beside those
   * the doc holds moved. A reading of this view's, written nowhere.
   */
  const sayUnplaced = (unplaced: Record<string, Unplaced>) => {
    const now = JSON.stringify(unplaced);
    if (now !== saidUnplaced) {
      saidUnplaced = now;
      deps.post("cawco:pins-unplaced", { pins: unplaced });
    }
  };

  /**
   * Where each pin stands now ({@link spotOf}); the pins no anchor finds,
   * and those found but drawn in no box here, apart. A resolved pin stands
   * on the page only while its thread is open.
   */
  const placeAll = (all: Pin[]) => {
    const missing: Pin[] = [];
    const hidden: Pin[] = [];
    const onIt = (pin: Pin) => !pin.resolvedAt || pin.id === tracked;
    const standing: { pin: Pin; spot: Spot }[] = [];
    for (const pin of all.filter((one) => !one.movedAt && onIt(one))) {
      const spot = spotOf(pin);
      if (spot === HIDDEN) {
        hidden.push(pin);
      } else if (spot) {
        standing.push({ pin, spot });
      } else {
        missing.push(pin);
      }
    }
    return { hidden, missing, standing };
  };

  /** Where the comment being written stands now: on its ink, or on its element (the one the page holds now); null where neither stands, or its element is drawn in no box here ({@link drawnHere}). */
  const draftSpot = (draft: DraftTarget): Spot | null => {
    if (draft.ink) {
      return onInk(draft.ink);
    }
    // Asked each draw: the page may have drawn its element again, or have it only now (a design's story mounts after its page), or show another story in its place.
    const now = deps.redraft();
    if (!now?.el) {
      return null;
    }
    drafted = { ...now };
    return isPage(now.el) || drawnHere(now.el)
      ? spotOn(now.el, now.point)
      : null;
  };

  /** How long the comment being written has stood nowhere: said only after a while, as a pin gone is ({@link absent}). */
  const draftAbsent = absences(() => draw());
  /**
   * Why the comment being written stands nowhere in this view, for the
   * host's list, where a pin whose element is gone stands: asked as a pin's
   * is ({@link whyOff}), on any page, since a draft is on no list of its
   * own. Null while it stands, or for the first while.
   */
  const draftOff = (): Unplaced | null => {
    const anchor = drafted && !drafted.spot ? deps.draftAnchor() : null;
    if (!anchor || deps.waiting(anchor)) {
      draftAbsent.keep([]);
      return null;
    }
    if (!draftAbsent.missed(DRAFT_PIN)) {
      return null;
    }
    return (
      deps.madeAway(anchor) ?? {
        why: deps.locate(anchor) ? "hidden" : "gone",
      }
    );
  };

  /**
   * The comment being written, painted as its hollow pill with no number;
   * parked, an ellipsis in the action ink says it holds words not yet
   * sent, and one press (a finger's 44px) opens its composer again with
   * them (The Work Outlives Its Surface Rule). Made in `doc`, the document
   * it stands in. Null while it stands nowhere.
   */
  const drawDraft = (spot: Spot | null, doc: Document): HTMLElement | null => {
    if (!drafted) {
      return null;
    }
    drafted.spot = spot ?? undefined;
    if (!spot) {
      drafted.pill = undefined;
      return null;
    }
    if (draftPill?.ownerDocument !== doc) {
      draftPill?.remove();
      draftPill = doc.createElement("cawco-pin");
      draftPill.setAttribute("data-pin", "new");
      draftPill.setAttribute("data-draft", "");
      draftPill.setAttribute("data-state", "provisional");
      draftPill.addEventListener("click", (event) => {
        if (!drafted?.parked) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        open(DRAFT_PIN);
      });
    }
    const pill = draftPill;
    const parked = !!drafted.parked;
    pill.toggleAttribute("data-parked", parked);
    if (parked) {
      pill.setAttribute("data-pin-id", DRAFT_PIN);
      pill.title = "Draft comment, not sent";
    } else {
      pill.removeAttribute("data-pin-id");
      pill.removeAttribute("title");
    }
    pill.textContent = parked ? "…" : "";
    drafted.pill = pill;
    return pill;
  };

  /** The paint of the last whole draw: ink moving its pins changes no token. */
  let painted: Paint | null = null;
  /** What each pin's view judgement read at the last draw ({@link judgedNow}). */
  let judgedAt = "";
  /** Each pin's view judgement now (`deps.madeAway`): a resize that changes none draws nothing. */
  const judgedNow = () =>
    JSON.stringify(
      [...pinsMap().values()].map((pin) =>
        "selector" in pin.anchor ? deps.madeAway(pin.anchor) : null
      )
    );

  /** Each row's box on the page, by what it stands on: the element it is anchored to, the anchor name that element takes for it, and the point it stands on there (fractions of its box, from its left and top). */
  const rows = new Map<
    RowKey,
    {
      anchor: Anchorable;
      box: HTMLElement;
      letGo: () => void;
      name: string;
      point: { x: number; y: number };
    }
  >();
  /**
   * The mark laid at each point of a page as a whole that a pin stands on,
   * by its pin's id: a box of no size, the overlay's own, for the pin's row
   * to anchor to as it does to an element ({@link laySpots}).
   */
  const spots = new Map<
    string,
    { at: HTMLElement; point: { x: number; y: number } }
  >();
  /** Pin `id`'s mark at `point` of `doc`'s page, made where there is none. */
  const spotFor = (
    id: string,
    doc: Document,
    point: { x: number; y: number }
  ): HTMLElement => {
    const held = spots.get(id);
    const at =
      held?.at.ownerDocument === doc
        ? held.at
        : doc.createElement("cawco-pin-spot");
    if (at !== held?.at) {
      held?.at.remove();
      at.style.cssText =
        "all:initial;position:absolute;width:0;height:0;pointer-events:none";
      layerIn(doc).append(at);
    }
    spots.set(id, { at, point });
    return at;
  };
  /** Each mark laid where its point of the page is now (whole-page.ts `placesOn`). */
  const laySpots = () => {
    const places = new Map<Document, ReturnType<typeof placesOn>>();
    for (const { at, point } of spots.values()) {
      const doc = at.ownerDocument;
      const laid = places.get(doc) ?? placesOn(doc);
      places.set(doc, laid);
      for (const [name, value] of Object.entries(laid(point))) {
        if (at.style.getPropertyValue(name) !== value) {
          at.style.setProperty(name, value);
        }
      }
    }
  };
  /** The row of pills on the page as a whole, at the viewport's corner. */
  const pageRow = document.createElement("cawco-pin-group");
  pageRow.setAttribute("data-page", "");

  /** Row `key`'s box off the page, and its name off its element. */
  const letGoRow = (key: RowKey) => {
    const kept = rows.get(key);
    if (kept) {
      kept.box.remove();
      kept.letGo();
      nameOff(kept.anchor, kept.name);
      rows.delete(key);
    }
  };

  /** The tree `anchor`'s row stands beside it in: its own, or for a mark of the overlay's own ({@link spotFor}) its document. */
  const rowTree = (anchor: Element): Tree =>
    ownNode(anchor) ? anchor.ownerDocument : treeOf(anchor);

  /** `box` on an anchor of its own tree, a mark of the overlay's own beside it in the layer: the name both write is that tree's. */
  const standBeside = (box: HTMLElement, name: string): (() => void) => {
    box.style.setProperty("position-anchor", name);
    return () => box.style.removeProperty("position-anchor");
  };

  /** `row`'s box, made with its anchor name on its element where it had none, standing on its point. */
  const rowBox = (row: Row): HTMLElement => {
    let kept = rows.get(row.key);
    // What it is anchored to drawn again: another box, on another name.
    if (kept && kept.anchor !== row.anchor) {
      letGoRow(row.key);
      kept = undefined;
    }
    if (!kept) {
      const name = anchorName();
      nameOn(row.anchor, name);
      const box = row.anchor.ownerDocument.createElement("cawco-pin-group");
      kept = {
        anchor: row.anchor,
        box,
        letGo: ownNode(row.anchor)
          ? standBeside(box, name)
          : standOn(box, treeOf(row.anchor), name),
        name,
        point: row.point,
      };
      rows.set(row.key, kept);
    }
    kept.point = row.point;
    const { box } = kept;
    const view = row.anchor.ownerDocument.defaultView ?? window;
    // A percentage in `anchor()` runs from the start side: the right in a right-to-left page.
    const rtl =
      view.getComputedStyle(row.anchor.ownerDocument.documentElement)
        .direction === "rtl";
    const x = `${round((rtl ? 1 - row.point.x : row.point.x) * 100)}%`;
    const y = `${round(row.point.y * 100)}%`;
    if (box.style.getPropertyValue("--cawco-pin-x") !== x) {
      box.style.setProperty("--cawco-pin-x", x);
    }
    if (box.style.getPropertyValue("--cawco-pin-y") !== y) {
      box.style.setProperty("--cawco-pin-y", y);
    }
    holdIn(box, row.pills);
    return box;
  };

  /** The rows no draw stands now let go: off the page, and their names off their elements. */
  const letGoRows = (standing: Set<RowKey>) => {
    for (const key of [...rows.keys()]) {
      if (!standing.has(key)) {
        letGoRow(key);
      }
    }
  };

  /**
   * In a browser whose anchors stand where their element is laid out, not
   * where its transforms draw it (core anchor-names.ts
   * `needsShifts`), each row moved by as far as its element's
   * transforms move its point (core anchor-names.ts `transformShifts`).
   * Every other browser lays every row by CSS alone.
   */
  const followTransforms = (drawn: Row[]) => {
    const standing = drawn.flatMap((row) => {
      const kept = rows.get(row.key);
      return kept
        ? [
            {
              anchor: row.anchor,
              box: kept.box,
              name: kept.name,
              point: row.point,
            },
          ]
        : [];
    });
    const shifts = transformShifts(standing, (anchor) =>
      layerIn(rowTree(anchor))
    );
    for (const [i, { box }] of standing.entries()) {
      const by = shiftTranslate(shifts[i]);
      if (box.style.translate !== by) {
        box.style.translate = by;
      }
    }
  };

  /**
   * The pins drawn where their elements stand now. Each pin's anchor is read
   * again first ({@link reanchor}), so a pin found again stands in this very
   * draw; what that and the pins gone write is written once the pills stand
   * ({@link settle}), as the overlay's own placing, which wakes no draw.
   * The pins on one thing stand in one row anchored to it, the comment
   * being written last, and one on blank space at its own point; every pill and row keeps its node, each brought to
   * hold what is drawn now, a node moved only where it stands elsewhere.
   * Nothing here measures where a pill stands: CSS lays it on its element.
   * `following`: ink moved by a scroller and nothing else changed, so only
   * a pin standing on ink, which stands past where its ink is drawn, is read
   * again; with none, nothing is.
   */
  function draw(following = false): void {
    if (following) {
      laySpots();
      if (!standsOnInk()) {
        return;
      }
    }
    if (!(onPage() && artifact.keeps())) {
      drawNothing();
      return;
    }
    const { all, moves } = pinsNow(following);
    looked = new Set(all.map((pin) => pin.id));
    if (!following) {
      fitToPage(room, insetFor !== null || footKept());
      judgedAt = judgedNow();
    }
    placed.clear();
    painted = all.length > 0 || drafted ? paintFor(following) : null;
    const gone = drawPills(all, painted);
    if (settled()) {
      settle(moves, gone);
    }
    outlineChosen();
    tell();
  }

  /**
   * Each pin, and the comment being written, drawn in its row; what this
   * view doesn't draw, and why, said to the host. The pins gone, for the
   * view the hub names to write. With nothing to paint, every row goes.
   */
  const drawPills = (all: Pin[], paint: Paint | null): Pin[] => {
    if (!paint) {
      layRows([], [], null);
      return [];
    }
    const { hidden, missing, standing } = placeAll(all);
    const laid = standAll(standing, paint);
    layRows(laid.rows, laid.onPageAsWhole, paint);
    const gone = goneOf(missing);
    const off = draftOff();
    sayUnplaced({
      ...unplacedOf(gone, [...hidden, ...laid.unanchored], missing),
      ...(off ? { [DRAFT_PIN]: off } : {}),
    });
    return gone;
  };

  /**
   * The doc's pins in their numbers' order, each whose element stands
   * otherwise now anchored again ({@link reanchor}), and those moves; none
   * read again when ink a scroller moved changed no element.
   */
  const pinsNow = (following: boolean) => {
    const read = [...pinsMap().values()].sort((a, b) => a.number - b.number);
    const moves = !following && settled() ? reanchor(read) : [];
    const found = new Map(moves.map((pin) => [pin.id, pin]));
    return { all: read.map((pin) => found.get(pin.id) ?? pin), moves };
  };

  /** The tokens read off the page's style, which forces its style there and then: kept from the last draw when only ink moved. */
  const paintFor = (following: boolean): Paint =>
    (following ? painted : null) ?? paintOf();

  /** Whether a pin, or the comment being written, stands on ink. */
  const standsOnInk = () =>
    [...placed.values(), ...(drafted?.spot ? [drafted.spot] : [])].some(
      (spot) => !!spot.ink
    );

  /** No pill on the page: each layer holds its styles alone, and every row's name is off its element. */
  const drawNothing = () => {
    placed.clear();
    looked = new Set();
    for (const held of layers.values()) {
      holdIn(held, held.firstElementChild ? [held.firstElementChild] : []);
    }
    letGoRows(new Set());
    forgetUnheld();
    fitToPage(room, false);
  };

  /** What {@link leadsOf} read at the last draw. */
  let ledAt = "";
  /**
   * Of the pins on blank space among `standing`, in order, each whose pill
   * would cover one before it, with the pin whose row it joins: pressed at
   * nearly one point, two still read as two. Every other stands at its own.
   */
  const leadsOf = (
    standing: { id: string; spot: Spot }[],
    { gap, height }: Pick<Paint, "gap" | "height">
  ): Map<string, string> => {
    const leads = new Map<string, string>();
    /** Each row so far: its first pin, its document, its tail's point on the page, and how many pills run after it. */
    const ledBy: {
      doc: Document | undefined;
      id: string;
      pills: number;
      x: number;
      y: number;
    }[] = [];
    for (const { id, spot } of standing) {
      if (!spot.own) {
        continue;
      }
      const doc = spot.el?.ownerDocument;
      const [x, y] = pointOf(spot);
      const over = ledBy.find(
        (row) =>
          row.doc === doc &&
          Math.abs(y - row.y) < height &&
          x > row.x - height &&
          x < row.x + row.pills * (height + gap)
      );
      if (over) {
        over.pills += 1;
        leads.set(id, over.id);
      } else {
        ledBy.push({ doc, id, pills: 1, x, y });
      }
    }
    return leads;
  };
  /** Whether the window's new size brought two pills on blank space over one another, or parted two: a draw lays their rows again. */
  const rowsMoved = (): boolean =>
    !!painted &&
    JSON.stringify([
      ...leadsOf(
        [
          ...[...placed].map(([id, spot]) => ({ id, spot })),
          ...(drafted?.spot ? [{ id: DRAFT_PIN, spot: drafted.spot }] : []),
        ],
        painted
      ),
    ]) !== ledAt;

  /**
   * Each standing pin's pill painted and put in its row, the pins on one
   * thing, on one ink group or at one place of blank space ({@link
   * leadsOf}) in one row in their numbers' order, the comment being written
   * last; a pin on the page as a whole in the row at the viewport's
   * corner. The pins whose element no box can anchor to, apart.
   */
  const standAll = (standing: { pin: Pin; spot: Spot }[], paint: Paint) => {
    /** Each row by what it stands on, in the order its first pill came. */
    const byKey = new Map<RowKey, Row>();
    const draftAt = drafted ? draftSpot(drafted) : null;
    const leads = leadsOf(
      [
        ...standing.map(({ pin, spot }) => ({ id: pin.id, spot })),
        ...(draftAt ? [{ id: DRAFT_PIN, spot: draftAt }] : []),
      ],
      paint
    );
    ledAt = JSON.stringify([...leads]);
    const onPageAsWhole: HTMLElement[] = [];
    const unanchored: Pin[] = [];
    /** Where a pill at `spot` goes: the document it stands in, and the row it joins; null where no box can anchor to its element. */
    const homeOf = (
      id: string,
      spot: Spot
    ): { doc: Document; join: (pill: HTMLElement) => void } | null => {
      if (spot.page) {
        return { doc: document, join: (pill) => onPageAsWhole.push(pill) };
      }
      const led = byKey.get(leads.get(id) ?? "");
      if (led) {
        return {
          doc: led.anchor.ownerDocument,
          join: (pill) => led.pills.push(pill),
        };
      }
      const at =
        spot.el && onWhole(spot)
          ? {
              anchor: spotFor(id, spot.el.ownerDocument, spot.point),
              point: { x: 0, y: 0 },
            }
          : spot.el && anchorFor(spot.el, spot.point);
      if (!at) {
        return null;
      }
      // By the thing itself, never what its box is anchored to: every shape of a drawing is anchored to its one `<svg>`.
      const key = spot.own ? id : (spot.ink ?? spot.el ?? at.anchor);
      return {
        doc: at.anchor.ownerDocument,
        join: (pill) => {
          const row = byKey.get(key) ?? { ...at, key, pills: [] };
          row.pills.push(pill);
          byKey.set(key, row);
        },
      };
    };
    for (const { pin, spot } of standing) {
      const home = homeOf(pin.id, spot);
      if (home) {
        const pill = pinPill(pin, paint, home.doc);
        home.join(pill);
        placed.set(pin.id, { ...spot, pill });
      } else {
        unanchored.push(pin);
      }
    }
    const draftHome = draftAt ? homeOf(DRAFT_PIN, draftAt) : null;
    const draft = drawDraft(
      draftHome ? draftAt : null,
      draftHome?.doc ?? document
    );
    if (draft) {
      draftHome?.join(draft);
    }
    return { onPageAsWhole, rows: [...byKey.values()], unanchored };
  };

  /**
   * Each document's layer brought to hold its styles, painted with the
   * tokens, then its rows (this page's, the row on the page as a whole
   * too); the rows no draw stands let go, and each row moved by its
   * element's transforms where anchors don't follow them.
   */
  const layRows = (
    drawn: Row[],
    onPageAsWhole: HTMLElement[],
    paint: Paint | null
  ) => {
    const byLayer = new Map<HTMLElement, Element[]>();
    for (const tree of [...layers.keys()]) {
      if (docOf(tree).defaultView) {
        byLayer.set(layerIn(tree), []);
      } else {
        layers.delete(tree);
      }
    }
    for (const row of drawn) {
      const held = layerIn(rowTree(row.anchor));
      const ours = held.contains(row.anchor) ? [row.anchor] : [];
      byLayer.set(held, [...(byLayer.get(held) ?? []), ...ours, rowBox(row)]);
    }
    holdIn(pageRow, onPageAsWhole);
    if (onPageAsWhole.length > 0) {
      byLayer.get(layer)?.push(pageRow);
    }
    for (const [held, holds] of byLayer) {
      if (paint) {
        paintLayer(held, paint);
      }
      const sheet = held.firstElementChild;
      holdIn(held, sheet ? [sheet, ...holds] : holds);
    }
    letGoRows(new Set(drawn.map((row) => row.key)));
    forgetUnheld();
    laySpots();
    followTransforms(drawn);
    coverRows();
  };

  /**
   * Each row whose point a float of the page covers (a popover, a menu, a
   * dialog, a scrim standing over its element: top-layer.ts
   * `coveredByFloat`) hidden while it does, so no pill draws over what the
   * float shows; a row on an element inside the float stands over it. The
   * open thread's row, and the comment being written's, stand whatever
   * covers them: the person is reading them now.
   */
  function coverRows(): void {
    for (const { anchor, box, point } of rows.values()) {
      const kept = [...box.children].some(
        (pill) =>
          pill === draftPill ||
          (tracked !== null && pill.getAttribute("data-pin-id") === tracked)
      );
      let underFloat = false;
      if (!kept) {
        const at = anchor.getBoundingClientRect();
        const x = at.left + point.x * at.width;
        const y = at.top + point.y * at.height;
        underFloat = coveredByFloat(
          anchor,
          (float) =>
            x >= float.left &&
            x <= float.right &&
            y >= float.top &&
            y <= float.bottom
        );
      }
      if (box.hasAttribute("data-covered") !== underFloat) {
        box.toggleAttribute("data-covered", underFloat);
      }
    }
  }
  onFloats(coverRows);

  /** The kept pills no row holds now let go. */
  const forgetUnheld = () => {
    for (const [id, pill] of pills) {
      if (!pill.isConnected) {
        pills.delete(id);
      }
    }
    if (draftPill && !draftPill.isConnected) {
      draftPill = null;
    }
    for (const [id, { at }] of spots) {
      if (!at.isConnected) {
        spots.delete(id);
      }
    }
  };

  /**
   * The open pin's pill in the viewport, and the box of what it stands on,
   * for the host's thread card, which stands beside the pill where it has
   * room. The comment being written, the same for its composer. Read off
   * the pills where the browser laid them: nothing is drawn for it.
   */
  const tell = () => {
    if (tracked) {
      const where = placed.get(tracked);
      const shownNow = where && showsNow(where) ? where : undefined;
      deps.post("cawco:pin-at", {
        id: tracked,
        ...(shownNow
          ? { mark: pillBox(shownNow.pill), box: standingBox(shownNow) }
          : {}),
      });
    }
    if (drafted?.spot && drafted.pill) {
      deps.post("cawco:compose-at", {
        mark: pillBox(drafted.pill),
        box: standingBox(drafted.spot),
      });
    }
  };
  let frame = 0;
  const onScroll = () => {
    if (!frame) {
      frame = requestAnimationFrame(() => {
        frame = 0;
        tell();
        outlineChosen();
      });
    }
  };
  hearTrees("scroll", onScroll);
  // A press ends keyboard focus: the focused pin's ring is taken off its
  // pill, every pill kept as it stands. Drawn again here, each pill was a
  // new node by the press's pointerup, so the browser sent its click to the
  // layer, and a press on a pill after a key had opened a thread opened
  // nothing.
  addEventListener(
    "pointerdown",
    () => {
      if (!keyed) {
        return;
      }
      keyed = false;
      for (const pill of pills.values()) {
        pill.removeAttribute("data-keyed");
        pillLooks.delete(pill);
      }
      // The keyboard's pin is let go with its ring: the press chooses now.
      outlineChosen();
    },
    { capture: true, passive: true }
  );
  // The viewport's width crossed one of the page's breakpoints: which pins
  // this view judges, and why it draws none of the rest, may have changed.
  // Where each pill stands, CSS keeps. Judged once the window's size holds
  // (steady-frame.ts): on each frame of a drag, every pin was judged again.
  const judgeAgain = () => {
    if (judgedNow() === judgedAt && !rowsMoved()) {
      // All the page scrolls through changed with its window.
      laySpots();
    } else {
      draw();
    }
  };
  addEventListener("resize", () => steadyFrame(judgeAgain), {
    passive: true,
  });
  // Asking for less motion stops a live dot's breath at once, and asking
  // for it again starts it, in step (DESIGN.md, The Reduced Motion Rule).
  matchMedia("(prefers-reduced-motion: no-preference)").addEventListener(
    "change",
    () => draw()
  );

  /**
   * Pin `id` brought where the person sees it: inside the viewport and out
   * from under every box the host's chrome covers the page with (a phone's
   * card or rail), what it stands on whole with it where that fits, each
   * scroller round it moved as little as lands it there (scrollers.ts
   * `bringInto`). A pin already standing there stays where the
   * person is looking.
   */
  const reveal = (id: string, instant = false) => {
    const where = placed.get(id);
    if (where && !where.page) {
      bringOut(where, id, instant);
    }
  };

  /**
   * Where a pill of radius `r` at the viewport's `x`, `y` stands clear of what
   * the host's chrome covers, and the mark to bring there: under a phone's
   * sheet the middle of what it stands on, by its half height, where that
   * fits a clear stretch, so the element spoken of is seen over the words
   * about it; else the pill alone.
   */
  const clearFor = (spot: Spot, x: number, y: number, r: number) => {
    if (covered.length > 0 && !spot.page) {
      const on = standingBox(spot);
      const top = Math.min(on.y, y - r);
      const half = (Math.max(on.y + on.h, y + r) - top) / 2;
      const clear = bandsAt(x, covered, half, deps.headRoom());
      if (clear.length > 0) {
        return { clear, y: top + half };
      }
    }
    return { clear: bandsAt(x, covered, r, deps.headRoom()), y };
  };

  /** What scrolls `spot`'s point: the scrollers round its element, or what carries the page as a whole. */
  const scrollersAt = (spot: Spot): Scroller[] =>
    scrollersOf(
      spot.el && onWhole(spot) ? carriedIn(spot.el.ownerDocument) : spot.el,
      rectOf
    );

  /**
   * A pill standing at `where`, `owner`'s (a pin's id, or {@link DRAFT_PIN}
   * for the comment being written), brought out as {@link reveal} says. One
   * no scroll can lift clear of what the host's chrome covers (a page or a
   * scroll container too short to scroll it there) is given room
   * ({@link giveRoom}), the covered height and the gap a lifted pill keeps
   * (scrollers.ts `liftUnder`), as iOS insets content above its keyboard,
   * and lifted into it; the room stays while `owner`'s pill is the one kept
   * clear ({@link staleInset}).
   */
  const bringOut = (where: Placed, owner: string, instant = false) => {
    const r = (painted?.height ?? 20) / 2;
    const [px, py] = pointOf(where);
    const x = px - scrollX;
    const { clear, y } = clearFor(where, x, py - scrollY, r);
    if (showsNow(where) && inBands(y, clear)) {
      return;
    }
    const chain = scrollersAt(where);
    let landed = bringInto(chain, y, clear);
    const lift = landed ? 0 : liftUnder(x, covered, r);
    if (lift > 0 && giveRoom(chain, lift, owner)) {
      landed = bringInto(chain, y, clear);
    }
    // Out from under nothing (nothing round it takes room): at least in the viewport.
    const moves =
      landed ?? bringInto(chain, y, bandsAt(x, [], r, deps.headRoom()));
    if (moves) {
      lifted = owner;
      const smooth = motionOk() && !instant;
      scrollMoves(moves, smooth ? "smooth" : "auto");
      if (smooth) {
        lookAfterGlide();
      }
    }
  };

  let glideLook: ReturnType<typeof setTimeout> | undefined;
  /**
   * A glide can stop short of where it was sent, and the pill then stands
   * under the sheet for good (WebKit, a short page: 43px short for 15 s): once
   * it has had its time, a pill still under is brought out in one step.
   */
  const lookAfterGlide = () => {
    clearTimeout(glideLook);
    glideLook = setTimeout(() => bringOutUnder(true), GLIDE_MS);
  };

  /**
   * Room `px` (the viewport's px) for `owner`'s pill, under the foot of what
   * the person scrolls to reach it: the page's, where the person scrolls the
   * page (the overlay's layers run past its scroll, ink.ts `insetFoot`);
   * else, as in an app's shell whose body is `overflow: hidden`, the pill's
   * own scroll container's (scrollers.ts `padFoot`), so the shell stays put
   * and its list scrolls further. Whether any was given: none where the page
   * holds its scroll and no container scrolls the pill.
   */
  const giveRoom = (chain: Scroller[], px: number, owner: string) => {
    const page = pageScrolls();
    const inner = page ? null : innerScroller(chain);
    if (!(page || inner)) {
      return false;
    }
    insetFor = owner;
    if (inner) {
      insetFoot(0);
      footPad = padFoot(inner.el, px / inner.scale, footPad);
    } else {
      if (footPad) {
        unpadFoot(footPad);
        footPad = null;
      }
      insetFoot(px);
    }
    fitToPage(room, true);
    return true;
  };

  /**
   * Whether the room given for a pill is no longer needed: nothing covers
   * the page, or the pill it was made for is no longer the open thread's,
   * the stepped-to one's or the comment being written. Taken back here, the
   * container's style as it was; the caller draws, which fits the room to
   * the page's own scroll.
   */
  const staleInset = () => {
    const kept =
      insetFor !== null &&
      covered.length > 0 &&
      (insetFor === tracked ||
        insetFor === focused ||
        (insetFor === DRAFT_PIN && !!drafted && !drafted.parked));
    if (insetFor === null || kept) {
      return false;
    }
    insetFor = null;
    insetFoot(0);
    if (footPad) {
      unpadFoot(footPad);
      footPad = null;
    }
    return true;
  };

  /**
   * The open thread's pin, and the comment being written, when its pill or
   * what it stands on is under what the host's chrome covers (a phone's
   * thread or composer at the well's foot), brought out again.
   */
  const keepClear = () => bringOutUnder();
  /** Whose pill was last brought out ({@link bringOut}). */
  let lifted: string | null = null;
  /** `moved`: what covers the page did, so one brought out from under it before is brought to where it is clear now, up again as the cover goes back down. */
  const bringOutUnder = (instant = false, moved = false) => {
    const under = (at: Spot, pill: HTMLElement) =>
      !at.page &&
      covered.some(
        (one) => meets(pillBox(pill), one) || meets(standingBox(at), one)
      );
    const where = tracked ? placed.get(tracked) : undefined;
    const again = (owner: string) => moved && lifted === owner;
    if (tracked && where && (again(tracked) || under(where, where.pill))) {
      reveal(tracked, instant);
    }
    const draft = drafted?.parked ? undefined : drafted;
    if (
      draft?.spot &&
      draft.pill &&
      (again(DRAFT_PIN) || under(draft.spot, draft.pill))
    ) {
      bringOut({ ...draft.spot, pill: draft.pill }, DRAFT_PIN, instant);
    }
  };

  /** A new pin written whole (its head, place and thread its own keys). */
  const write = (pin: Pin) => writePin(artifact.doc(), pin);
  /** The number a new pin takes: one past the highest; a deleted pin's is never reused while a higher one stands. */
  const nextNumber = () =>
    Math.max(0, ...[...pinsMap().values()].map((pin) => pin.number)) + 1;

  /** Where the viewport's `x`, `y` is on `el`'s box, as fractions; 0 along an extent it has none of (a body whose content is all fixed). */
  const pointOn = (el: Element, x: number, y: number) => {
    const box = boxOn(el);
    const along = (at: number, from: number, extent: number) =>
      extent > 0 ? round(Math.min(1, Math.max(0, (at - from) / extent))) : 0;
    return {
      x: along(x + scrollX, box.x, box.w),
      y: along(y + scrollY, box.y, box.h),
    };
  };

  /** A pin's element's box, within {@link PIN_REACH} of the point it stands at. */
  const roundPoint = (box: Box, at: [number, number]): Box => {
    const x = Math.max(box.x, at[0] - PIN_REACH.x);
    const y = Math.max(box.y, at[1] - PIN_REACH.y);
    return {
      x,
      y,
      w: Math.max(1, Math.min(box.x + box.w, at[0] + PIN_REACH.x) - x),
      h: Math.max(1, Math.min(box.y + box.h, at[1] + PIN_REACH.y) - y),
    };
  };

  /** The viewport as it stands, in the page's px: a pin on the page as a whole is pictured by what the person saw. */
  const viewport = (): Box => ({
    x: scrollX,
    y: scrollY,
    w: document.documentElement.clientWidth,
    h: innerHeight,
  });

  return {
    layer,
    draw,
    open,
    pointOn,
    cropOf: (id) => {
      const pin = pinsMap().get(id);
      const where = placed.get(id);
      if (!(pin && where)) {
        return null;
      }
      if (pin.ink) {
        const box = deps.groupAt(pin.ink)?.box;
        return box
          ? {
              box: padded(box),
              el: null,
              look: `ink:${pin.ink}:${JSON.stringify(box)}`,
            }
          : null;
      }
      if (where.page || onWhole(where)) {
        const box = viewport();
        return { box, el: null, look: `page:${JSON.stringify(box)}` };
      }
      if (!where.el) {
        return null;
      }
      const box = roundPoint(pageBox(where.el), pointOf(where));
      return {
        box: padded(box),
        el: where.el,
        look: `pin:${JSON.stringify(box)}`,
      };
    },
    draft: (target) => {
      drafted = target ? { ...target } : null;
      staleInset();
      draw();
    },
    commentAt: (el, x, y) => {
      const point = pointOn(el, x, y);
      const pin: Pin = {
        id: newId(),
        number: nextNumber(),
        kind: "comment",
        anchor: deps.anchorOf(el, point),
        at: new Date().toISOString(),
        by: "person",
        elements: [deps.describe(el)],
        point,
        thread: [],
      };
      write({ ...pin, title: pinName(pin) });
      open(pin.id, true);
      return pin.id;
    },
    anchored: () => {
      if (!(onPage() && artifact.keeps())) {
        return [];
      }
      const drafting = drafted && deps.draftAnchor();
      return [
        ...[...pinsMap().values()].flatMap((pin) =>
          "selector" in pin.anchor
            ? [{ anchor: pin.anchor, on: placed.get(pin.id)?.el ?? null }]
            : []
        ),
        ...(drafting
          ? [{ anchor: drafting, on: drafted?.spot?.el ?? null }]
          : []),
      ];
    },
    placedOn: (id) => {
      if (!looked.has(id)) {
        return null;
      }
      const el = placed.get(id)?.el ?? null;
      if (!el) {
        return { el: null };
      }
      return el.isConnected ? { el } : null;
    },
    standingOn: () => [
      ...[...placed.values()].map(({ el }) => el),
      ...(drafted ? [drafted.el] : []),
    ],
    pinInk: (group, elements) => {
      // A comment is composed first, but the apps' radial Comment pins the
      // ink at once and opens its card (until tsk-59).
      if (!deps.appCommenting()) {
        const el =
          ("selector" in group.anchor ? deps.locate(group.anchor)?.el : null) ??
          document.body;
        deps.compose({ el, ink: group.id }, elements);
        return;
      }
      const pin: Pin = {
        id: newId(),
        number: nextNumber(),
        kind: "comment",
        anchor: group.anchor,
        at: new Date().toISOString(),
        by: "person",
        elements,
        ink: group.id,
        thread: [],
      };
      write({ ...pin, title: pinName(pin) });
      open(pin.id, true);
    },
    placeAgain: (id, el, x, y) => {
      const pin = pinsMap().get(id);
      if (!pin) {
        return;
      }
      // Its place alone: a resolve or a reply written meanwhile stands.
      const point = pointOn(el, x, y);
      placePin(artifact.doc(), id, {
        anchor: deps.anchorOf(el, point),
        elements: [deps.describe(el)],
        point,
      });
      open(id);
    },
    focus: (id, scroll, instant = false, byKey = false) => {
      const before = focused;
      const ringed = keyed;
      focused = id;
      keyed = byKey && id !== null;
      const stale = staleInset();
      if (scroll && id) {
        reveal(id, instant);
      }
      outlineChosen(true);
      if (before !== id || ringed !== keyed || stale) {
        // Its pill takes, or gives back, the focus ring.
        draw();
      }
    },
    hover: (id) => {
      rowUnder = id;
      outlineChosen(id !== null);
    },
    cover: (boxes) => {
      covered = boxes;
      // Nothing covers the page now (the sheet closed): the room under its
      // foot is taken back, and the page has its own scroll again.
      if (staleInset()) {
        draw();
      }
      // What covers the page changed under an open thread (its card came to
      // a phone's foot, the rail opened there): its pin is brought out again.
      bringOutUnder(false, true);
      tell();
    },
    keepClear,
    marks: (working, answered) => {
      const same = (a: Set<string>, b: Set<string>) =>
        a.size === b.size && [...a].every((one) => b.has(one));
      if (same(working, live) && same(answered, unread)) {
        return;
      }
      live = working;
      unread = answered;
      // An answer read is done echoing: a new one on that pin echoes afresh.
      for (const id of [...echoed.keys()]) {
        if (!unread.has(id) || live.has(id)) {
          echoed.delete(id);
        }
      }
      draw();
    },
    track: (id) => {
      const before = tracked;
      tracked = id;
      // A thread closed takes its element's outline with it now, before the
      // page paints its target again (page.ts `cawco:track-pin`).
      outlineChosen();
      // A thread that closed or gave way to another takes back the room made for its pin.
      const stale = staleInset();
      if (before === id) {
        if (stale) {
          draw();
        }
        tell();
        return;
      }
      // Drawn again: a resolved pin stands only while its thread is open.
      // Its pills are put back under a tap that may be landing, so the page
      // waits a frame: iOS WebKit, seeing new content as a tap lands, takes
      // it for a hover and sends no click.
      requestAnimationFrame(() => draw());
    },
    show: (showing) => {
      shown = showing;
      for (const held of layers.values()) {
        held.hidden = !showing;
      }
      if (!showing) {
        deps.post("cawco:peek", { id: null });
      }
    },
  };
}
