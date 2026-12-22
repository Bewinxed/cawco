/**
 * The overlay where it runs: the outermost previewed document (overlay.ts
 * decides; a same-origin frame inside stands down and is reached from here).
 */

import {
  type Anchorable,
  anchorable,
  anchorName,
  nameOff,
  nameOn,
  onAnchor,
} from "@cawco/core/anchor-names";
import { MADE_ARTIFACT_KINDS } from "@cawco/core/artifact-kinds";
import { readWhileLive } from "@cawco/core/bounded";
import { agentsPage } from "@cawco/core/browser-gate";
import type { ChoiceChange } from "@cawco/core/choices";
import {
  ANCHOR_IDENTITIES,
  type AnchorFound,
  type ChainLink,
  findAnchor,
  generatedId,
  type PageAnchor,
  type PinnedElement,
  PREVIEW_SCHEMES,
  type RereadView,
  stableSelector,
} from "@cawco/core/comments/anchor";
import {
  type CommentAttachment,
  type CommentTarget,
  commentOn,
  deletePin,
  type MarkPicture,
  type Pin,
  type PreviewMode,
  pinUnsent,
  previewMode,
  readPin,
  readPins,
  replyToPin,
  resolvePin,
  seePin,
  withdrawPin,
} from "@cawco/core/comments/model";
import type { DocMap } from "@cawco/core/doc-maps";
import { readFileSpot } from "@cawco/core/file-spot";
import type { InkGroup } from "@cawco/core/ink";
import {
  type FramePlace,
  framePlaceOf,
  VIEW_SCREENS,
} from "@cawco/core/page-wire";
import { pinName, UNSHOWN_ELEMENTS } from "@cawco/core/pin-name";
import type { PreviewElement } from "@cawco/core/preview/protocol";
import {
  PAGE_TOUCHED_MESSAGE,
  PERSONS_INPUT,
  personsInput,
} from "@cawco/core/preview/routes";
import {
  isReferenceHref,
  OPEN_REFERENCE_ASK,
  REFERENCE_FACES,
} from "@cawco/core/reference-faces";
import { paneKeyOf, shellShortcutOf } from "@cawco/core/shell-shortcuts";
import { interactionOf } from "@cawco/core/stage";
import {
  STAGE_COMPARE,
  STAGE_DIALS,
  STAGE_DIALS_WRITTEN,
  STAGE_DIFFERENCES,
  STAGE_FAULT,
  STAGE_GUIDES,
  STAGE_LAID,
  STAGE_LET_GO,
  STAGE_LOAD,
  STAGE_PAUSE,
  STAGE_PLAY,
  STAGE_REACH,
  STAGE_REACHED,
  STAGE_RETIME,
  STAGE_REVEAL,
  STAGE_RING,
  STAGE_ROOM,
  STAGE_SCROLLED,
  STAGE_SEEK,
  STAGE_TIME,
  stageCompareOf,
  stageDialsOf,
  stageGuidesOf,
  stageLetGoOf,
  stageLoadOf,
  stagePauseOf,
  stagePlayOf,
  stageReachOf,
  stageRetimeOf,
  stageRevealOf,
  stageRingOf,
  stageRoomOf,
  stageSeekOf,
} from "@cawco/core/stage-graph";
import {
  TUNE_CLEAR,
  TUNE_KEPT,
  TUNE_MARK,
  TUNE_PICK,
  TUNE_PREVIEW,
  TUNE_SELECT,
  tuneClearOf,
  tuneKeptOf,
  tuneMarkOf,
  tunePickOf,
  tunePreviewOf,
  tuneSelectOf,
} from "@cawco/core/stage-tune";
import { commentWords } from "@cawco/core/words/comments";
import { cutShort } from "@cawco/core/words/helpers";
import { quote } from "@cawco/providers/quote";
import { type Alone, startAlone } from "./alone";
import { artifact, type Link, NO_ARTIFACT, type State } from "./artifact";
import { startAsks } from "./asks";
import { here, mark, markOf } from "./boot";
import { type Changes, startChanges } from "./changes";
import {
  answerEmbedder,
  EMBED_ARTIFACT,
  EMBED_PLACE,
  type Remote,
  startEmbeds,
  tellBroken,
} from "./embeds";
import { faultsGoTo } from "./faults";
import { fillFields, trackFields } from "./fields";
import {
  fileSpotAt,
  inViewer,
  markable,
  spotElement,
  spotOf,
  viewerLoading,
} from "./file-spot";
import {
  type Box,
  deepElementAt,
  forgetPositions,
  frameDocument,
  frameLoading,
  frameOrigin,
  framesOf,
  frameWindows,
  isFrame,
  pinnedToView,
  rectOf,
  staysInView,
  watchFrames,
} from "./frames";
import { hold, isHeld } from "./hold";
import { heardFromHost, toHost } from "./host-origin";
import {
  changesPage,
  contentNearIn,
  keepFoot,
  OVERLAY_OWN,
  ownNode,
  roomUnderFoot,
  startInk,
} from "./ink";
import {
  frameScheme,
  frameWidth,
  judges,
  madeAway,
  pageView,
  showsStory,
} from "./made-view";
import { morphPage, watchPointers, whenPointersUp } from "./morph";
import { choiceOf, listenForPicks, optionOf } from "./pick";
import { cropPicture } from "./picture";
import { padded, startPins } from "./pins";
import type { DraftTarget, Pins } from "./pins-types";
import { inkChrome } from "./radial";
import { reactStackPlaces } from "./react-stack";
import { scrollerRound, scrollsContent } from "./scrollers";
import { spotName } from "./spot-name";
import { setResizing, steadyFrame } from "./steady-frame";
import { overlayTop } from "./top-layer";
import { startTune } from "./tune";
import { NOT_PRESSED, witness } from "./witness";

const INSPECTOR_PATH = /^(.*):(\d+):(\d+)$/u;
/** A page hash: sha256, hex. */
const PAGE_HASH = /^[0-9a-f]{64}$/u;
/** The page hash on the overlay's tag in a page's HTML (core `injectOverlay`). */
const SERVED_HASH =
  /<script src="\/__cawco\/overlay\.js(?:\?k=[0-9a-z]+)?" data-page-hash="([0-9a-f]{64})"/u;
/** The overlay's own tag's address: its path, at the overlay's key (core `keyOverlay`) or not. */
const OVERLAY_SRC = /^\/__cawco\/overlay\.js(?:\?|$)/u;
/**
 * The pane's mode (its head's Interact | Comment | Draw): Interact gives the
 * page every press; Comment takes them, and a tap pins a comment to what it
 * lands on; Draw takes them, and any pointer inks. A pen inks in every mode.
 */
let modeNow: PreviewMode = "interact";
const commenting = () => modeNow === "comment";
/** The moved pin a tap in Comment mode places again, instead of a new one. */
let placing: string | null = null;

/**
 * The page stands in the iPhone or Mac app's web view, which comments the
 * way its shipped build expects: a Comment-mode tap writes the pin at once
 * and posts `cawco:pin-open` with `made`, the app's own card opens it, and a
 * card dismissed with nothing said takes it back (`cawco:withdraw`). The
 * app's host script (PreviewController.swift `host`) is the marker: it
 * registers the `cawco` message handler and stands a plain object in for
 * `window.parent` on a top-level document. The dashboard frames the page,
 * so there `top` is never the page itself, and its composer flow runs alone.
 *
 * A second way of commenting, kept until the app's commenting lands
 * (tsk-59), and deleted then with core `withdrawPin` and `pinReady`.
 */
const appCommenting = (): boolean =>
  window.top === window &&
  window.parent !== window &&
  !!(
    window as unknown as {
      webkit?: { messageHandlers?: { cawco?: unknown } };
    }
  ).webkit?.messageHandlers?.cawco;
/** The tag that loaded the script (core's `injectOverlay`), as the entry read it. */
const { tag } = here;
/** The page as it was served; a morph moves it to the revision morphed to. */
let pageHash = tag?.dataset.pageHash ?? "";
/**
 * How many revisions of the page this view has drawn since it opened: a
 * sheet's component swapped in place or a dial moved (`cawco:hmr`), a
 * decision page's program drawn again, a page's revision morphed in. A
 * mark's words follow only across one (core `anchorRereader`).
 */
let revisions = 0;
// A page the hub serves carries its artifact's doc, so it is filled before it paints.
if (tag?.dataset.artifact && tag.dataset.state) {
  artifact.seed(
    tag.dataset.artifact,
    tag.dataset.state,
    tag.dataset.kind,
    tag.dataset.maps
  );
}
/** The version stamp of the pieces the page was served with (hub artifacts service `versionMoved`). */
let { mediaAt } = artifact.meta();
/**
 * A page the hub served, opened alone (`artifact_browse`'s address, or a
 * tab of its own): no frame holds it, so no host says hello, and it joins
 * its own doc on its own origin, through the pass its entry set
 * (preview-access.ts), so revisions, its pieces' new versions and its
 * files' moves reach it as they reach the panel. A page's doc is embedded
 * in its tag; a folder's or a machine's page names only its artifact there
 * (hub preview-server/serve.ts `serveFolder`, `withKeyedOverlay`). The
 * dashboard frames a page, and the app's host script and an artifact's
 * picture (agent chromium.ts) stand in for `window.parent`: each says
 * hello itself. In the person's own tab the overlay is its own host, and
 * draws the comment tools the panel would (alone.ts, {@link aloneTools});
 * in an agent's browser it draws none.
 */
const alone = window.top === window && window.parent === window;
/** The person's comment tools in a page's own tab (alone.ts), once they stand; null in any host. */
let aloneTools: Alone | null = null;
/** What the overlay said before the tools stood, said to them once they do. */
const aloneWaiting: Record<string, unknown>[] = [];
/** The most of that kept, as a host's hello keeps (host-origin.ts). Our call: a page says a handful while it loads. */
const ALONE_WAITING_MOST = 50;
/** The page in its own tab stands drawn (`documentDrawn`): its foot bar is read from then, as a host's hello starts it. */
let aloneDrawn = false;
const seededId = artifact.id() ?? tag?.dataset.artifact ?? null;
/** What the tag says the page is when no doc came with it: a folder's or a machine's page (hub preview-server/serve.ts). */
const taggedKind = MADE_ARTIFACT_KINDS.find((one) => one === tag?.dataset.kind);
const seededKind = artifact.kind() ?? taggedKind ?? null;
if (alone && seededId && seededKind) {
  artifact.join(
    {
      id: seededId,
      kind: seededKind,
      name: artifact.meta().name ?? document.title,
    },
    `/__cawco/artifact/${seededId}`
  );
}
/** The page's faults go to its artifact at the revision it stands at, once it knows both (faults.ts). */
function aimFaults(): void {
  const id = artifact.id();
  const { revision } = artifact.meta();
  if (id && revision !== null) {
    faultsGoTo(id, revision);
  }
}
aimFaults();
// Before any listener that stops a press: a morph waits for every pointer up.
watchPointers();

// The history patch (boot.ts) tells the host of each in-place navigation.
here.navigated = () => navigated();

const host = document.createElement("cawco-overlay");
host.style.cssText =
  "all:initial!important;position:fixed!important;inset:0!important;z-index:2147483647!important;pointer-events:none!important;color-scheme:light dark!important";
const shadow = host.attachShadow({ mode: "open" });
const sheet = document.createElement("style");
sheet.textContent = `
  .layer { position:fixed; inset:0; pointer-events:none; cursor:crosshair; }
  .layer.comment { pointer-events:auto; }
  .layer.comment.picking { cursor:default; }
  .layer.draw { pointer-events:auto; touch-action:none; }
  .rect { position:fixed; pointer-events:none; outline:1px solid var(--color-accent); outline-offset:0; border-radius:var(--radius-xs); background:oklch(from var(--color-accent) l c h / 0.08); }
  .rect[data-bare] { outline-offset:calc(var(--spacing) * 0.5); }
  .rect[data-rest] { outline-style:none; }
  .rect[data-root] { outline-style:dashed; outline-offset:calc(-1 * (var(--spacing-inside) + 1px)); background:none; }
  .label { position:fixed; top:0; left:0; pointer-events:none; max-width:100%; box-sizing:border-box; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; padding:var(--spacing-inside) var(--spacing-items); border-radius:var(--radius-xs); background:var(--color-bg); color:var(--color-tx); font:var(--font-weight-normal) var(--text-sm) / var(--leading-sm) var(--font-sans); box-shadow:var(--edge-flat-shadow), var(--float-shadow); }
`;
const layer = document.createElement("div");
layer.className = "layer";
const highlight = document.createElement("div");
highlight.className = "rect";
const label = document.createElement("div");
label.className = "label";
highlight.hidden = true;
label.hidden = true;
shadow.append(sheet, layer, highlight, label);
// A press on the overlay's own layer (Comment mode's) names what stands under it.
witness.own(host);
/**
 * The One Target's anchor: the target of this page's document takes it,
 * and the highlight stands on it (core anchor-names.ts), through the document's
 * own rule on its part, the one way a box in a shadow root takes a name of
 * the document's. The rule stands in the host's own children, which a
 * morph keeps (`kept`).
 */
const TARGET_ANCHOR = anchorName();
const TARGET_PART = "cawco-target";
const anchoring = document.createElement("style");
// The anchor's rule, and the page's scrollbar left undrawn where the host
// asks (`:root[data-cawco-bare-scroll]`, the artifact panel's): the page
// still scrolls, by wheel, touch and keys, and no bar of its own stands
// in the panel between the page and the glass beside it.
anchoring.textContent = `cawco-overlay::part(${TARGET_PART}) { ${onAnchor(TARGET_ANCHOR)} }
:root[data-cawco-bare-scroll] { scrollbar-width: none !important; }
:root[data-cawco-bare-scroll]::-webkit-scrollbar { display: none !important; }`;
host.append(anchoring);
const overlayBox = overlayTop(document);
overlayBox.append(host);

const chrome = inkChrome(shadow);

/*
 * The One Target Rule (the artifact panel's surface brief): the overlay draws one target at a time.
 * At rest (Comment mode, the element under the pointer) it is a see-through
 * coral tint (`c-target-tint`; the opaque `brand-wash` would hide the element's words)
 * and the label; chosen (a pin's element: its thread open, its disc
 * rested on, stepped to with J and K) it adds a 1px `brand-solid` line on its
 * border box (`c-target-stroke`), `c-target-gap` outside a bare element, and no label; the page's root takes a 1px dashed line
 * `inside` inside its edge, and no tint. While a composer stands, the
 * pointer's tint is off and the chosen element alone is drawn.
 */
/** The element under the pointer in Comment mode. */
let hovered: Element | null = null;
/** The pin's element pins.ts names: the open thread's, a rested-on pill's, the stepped-to pin's. */
let pinEl: Element | null = null;
/** In Comment mode, whether the pinned element leads the pointer's: until the pointer leaves a pill, or a thread closes. */
let pinLeads = false;
/** The host's thread card stands open on a pin (`cawco:track-pin`). */
let threadOpen = false;

/**
 * The comment being written: what the press chose (an element and the
 * point on it, or an ink group), the element's chain out to the page's
 * root, which of it the person chose in the composer's target chip, and the
 * press. Nothing of it is written until the host says the words
 * (`cawco:comment`). Its composer closed with words in it (Esc, a press
 * outside, a mode switch: The Work Outlives Its Surface Rule), the host parks
 * it (`cawco:compose-park`): its hollow pill stays at its target saying it
 * holds a draft, and one press on it opens the composer again; a reload
 * brings it back from the host's keeping (`cawco:compose-restore`). Only the
 * host's cancel of an empty composer, or its comment written, ends it.
 */
let drafting: {
  chain: Element[];
  chosen: number;
  /**
   * Each of the chain's elements as a pin would hold it, read at the press:
   * what the comment stands on however the page draws its element again
   * while it is written ({@link draftEl}).
   */
  named: ReturnType<typeof named>[];
  /** Its composer is closed and its words kept: the pill stays, pressable, and nothing is chosen. */
  parked?: boolean;
  /** Where on its first target it stands, as fractions of its box: a draft brought back after a reload keeps its place however the page lays out. */
  point?: { x: number; y: number };
  /** An ink group's Comment: the elements it marks, and its anchor. */
  ink?: {
    anchor: PageAnchor;
    elements: PinnedElement[] | string[];
    id: string;
  };
  x: number;
  y: number;
} | null = null;
/** A composer or a thread stands: the chosen element alone is drawn. */
const composing = () =>
  threadOpen || (drafting !== null && drafting.parked !== true);

/**
 * Frames of another origin whose overlay answers (a decision page's
 * Preview): their elements stand in this page as stand-ins (embeds.ts), and
 * every read of an element below takes a stand-in's from what its embed
 * answered.
 */
const embeds = startEmbeds({
  changed: () => framesChanged(),
  inUse: (el) =>
    el === hovered || el === pinEl || !!drafting?.chain.includes(el),
  selectorOf: (el) => selectorOf(el),
  touched: () => tellTouched(),
});

/**
 * Pin `el`'s element chosen, or none; `lead` says whether it leads the
 * pointer's in Comment mode (a disc rested on, a pin stepped to), and left
 * out keeps the lead as it was (the same pin drawn again where it stands).
 */
function outline(el: Element | null, lead?: boolean) {
  pinEl = el;
  if (lead !== undefined) {
    pinLeads = lead;
  }
  paint();
}

/** A computed colour with no alpha: the element paints nothing with it. */
const CLEAR = /^(?:transparent|rgba\(.*,\s*0\)|.*\/\s*0\))$/u;

/**
 * Whether `el` draws a box of its own (a computed border, a background
 * colour or image): the chosen line sits on its border box. A bare element
 * (a text container, a label-and-field group) takes the line `c-target-gap`
 * outside, so it never touches the glyphs; the outline's corners grow with
 * the offset.
 */
function drawsBox(el: Element): boolean {
  const standIn = embeds.read(el);
  if (standIn) {
    return standIn.remote.boxed;
  }
  const own = (el.ownerDocument.defaultView ?? window).getComputedStyle(el);
  const sides = ["Top", "Right", "Bottom", "Left"] as const;
  return (
    !CLEAR.test(own.backgroundColor) ||
    own.backgroundImage !== "none" ||
    sides.some(
      (side) =>
        (Number.parseFloat(own[`border${side}Width`]) || 0) > 0 &&
        !["none", "hidden"].includes(own[`border${side}Style`])
    )
  );
}

/**
 * What {@link paint} read of the target it drew last, kept while that
 * target stands: whether it draws a box of its own, its four corners (none
 * for the page's root or body, which keeps the sheet's own), and the
 * label's words once asked. A move over the same element, a scroll and a
 * frame that moved draw it again from these: each read of them is a
 * computed style, and read after a write it made the page compute its
 * style again, once per move.
 */
let looked: {
  bare: boolean;
  corners: string[] | null;
  el: Element;
  words: string | null;
} | null = null;

/** `el`'s look as the outline takes it ({@link looked}), read once while it stands; `rect` its box on screen. */
function lookOf(el: Element, rect: DOMRect): NonNullable<typeof looked> {
  if (looked?.el === el) {
    return looked;
  }
  const doc = el.ownerDocument;
  const root = el === doc.body || el === doc.documentElement;
  looked = {
    el,
    bare: !(root || drawsBox(el)),
    corners: root
      ? null
      : (embeds.read(el)?.remote.corners ?? cornersOf(el, rect)),
    words: null,
  };
  return looked;
}

/**
 * The one target drawn: the chosen pin's element, else the element under
 * the pointer in Comment mode; and its label in Comment mode. Everything it
 * reads (the target's box, its look, the anchor name it holds of its own)
 * is read before anything is written, so the page lays out and computes its
 * style at most once for it, on the layout the frame has already.
 */
function paint() {
  // The draft's element as the page holds it now: drawn again, the one there takes its outline.
  const drafted = drafting && !drafting.parked ? draftEl() : null;
  const pinned =
    pinEl?.isConnected && (!commenting() || composing() || pinLeads)
      ? pinEl
      : null;
  const chosen = drafted?.isConnected ? drafted : pinned;
  const target = chosen ?? (commenting() && !composing() ? hovered : null);
  if (!target) {
    looked = null;
    anchorTarget(null);
    highlight.hidden = true;
    label.hidden = true;
    return;
  }
  // Reads.
  const rect = rectOf(target);
  const look = lookOf(target, rect);
  // The label names what rests under the pointer; a chosen target carries none.
  const named = commenting() && !chosen;
  if (named) {
    look.words ??= labelOf(target);
  }
  const anchored = anchorable(target);
  // Writes. The anchor first: a new anchor reads its own names (anchor-names.ts) before any write of this paint.
  anchorTarget(anchored ? target : null);
  const doc = target.ownerDocument;
  const root = target === doc.body || target === doc.documentElement;
  highlight.hidden = false;
  highlight.toggleAttribute("data-root", root);
  highlight.toggleAttribute("data-bare", look.bare);
  highlight.toggleAttribute("data-rest", !(root || chosen));
  outlineAt(anchored, rect, look.corners);
  label.hidden = !named;
  if (!named) {
    return;
  }
  label.textContent = look.words;
  // The label stays at a measured place, drawn again with every move of the
  // pointer it follows: above its target, held inside the viewport. An
  // anchored label held no such place: the anchor's scroll compensation
  // moves it after layout, past any clamp, and Chromium and Firefox left it
  // above the viewport's top. It stands at the viewport's origin and is moved
  // by `translate`, whose percentages are its own box's: clamped against its
  // own width and height there, its place is laid out with it, never read
  // back from it.
  label.style.translate = `max(0px, min(${rect.x}px, calc(100vw - 100%))) max(0px, calc(${rect.y}px - 100%))`;
}

const CORNERS = [
  "borderTopLeftRadius",
  "borderTopRightRadius",
  "borderBottomRightRadius",
  "borderBottomLeftRadius",
] as const;

/** The element of this page's document the highlight stands on by its anchor; none while it stands at a measured box, or nowhere. */
let targetOn: Anchorable | null = null;

/** The highlight's anchor moved to `el`, or let go of: the new element named before the old one lets its name go, so the new one reads its own names on the style as it stood. */
function anchorTarget(el: Anchorable | null) {
  if (el === targetOn) {
    return;
  }
  const was = targetOn;
  targetOn = el;
  if (el) {
    nameOn(el, TARGET_ANCHOR);
  }
  if (was) {
    nameOff(was, TARGET_ANCHOR);
  }
  highlight.part.toggle(TARGET_PART, !!el);
}

/**
 * Lays the highlight over its target, its corners concentric with the
 * target's (`corners`, {@link cornersOf}; none for the page as a whole,
 * which keeps the sheet's own corners): the line, at offset 0 on the border
 * box, follows those corners exactly.
 *
 * An element of this page's document (an embed's stand-in among them) is
 * the highlight's anchor (`anchored`), so it stays on it as the page loads,
 * lays out and scrolls. One of a same-origin frame's document is out of
 * reach of this document's names: the highlight stands at its box (`rect`,
 * in the top viewport's px), measured through the frames, and is laid again
 * as they scroll, resize and load (`framesChanged`).
 */
function outlineAt(
  anchored: boolean,
  rect: DOMRect,
  corners: string[] | null
): void {
  Object.assign(
    highlight.style,
    anchored
      ? { left: "", top: "", width: "", height: "" }
      : {
          left: `${rect.x}px`,
          top: `${rect.y}px`,
          width: `${rect.width}px`,
          height: `${rect.height}px`,
        }
  );
  for (const [i, corner] of CORNERS.entries()) {
    highlight.style[corner] = corners?.[i] ?? "";
  }
}

/**
 * `el`'s four corners as the outline takes them, `rect` its box on screen:
 * each its own computed radius scaled as it is drawn, square where the
 * element is square. An embed's overlay reads them for its parent
 * (embeds.ts).
 */
function cornersOf(el: Element, rect: DOMRect): string[] {
  const own = (el.ownerDocument.defaultView ?? window).getComputedStyle(el);
  const laidWidth = el instanceof HTMLElement ? el.offsetWidth : 0;
  const scale = laidWidth > 0 ? rect.width / laidWidth : 1;
  // A computed corner is one or two lengths (px) or percentages; a percentage is of the box, which the highlight shares.
  return CORNERS.map((corner) =>
    own[corner]
      .split(" ")
      .map((part) => {
        const px = part.endsWith("px") ? Number.parseFloat(part) : Number.NaN;
        // The element's own corner, square where it is square: the target
        // takes the shape of what it marks.
        return Number.isNaN(px) ? part : `${px * scale}px`;
      })
      .join(" ")
  );
}

/**
 * What this view reads of itself as its marks' anchors are read again (core
 * `anchorRereader`): whether an anchor's frames and selector still name an
 * element here, and how many revisions it has drawn.
 */
const rereadView: RereadView<Element> = {
  names: (anchor, el) => {
    const doc = documentOf(anchor);
    return doc !== null && namedBy(doc, anchor.selector) === el;
  },
  revision: () => revisions,
};

/** The person's pins, drawn after the ink (pins.ts). */
const pins: Pins = startPins({
  anchorOf,
  anchorToday,
  appCommenting,
  chrome,
  compose: (target, elements) => composeInk(target, elements),
  describe,
  groupAt: (id) => ink.groupAt(id),
  locate,
  outline,
  post,
  madeAway: (anchor) => madeAway(anchor, documentOf(anchor)),
  showsStory: (anchor) => showsStory(anchor, documentOf(anchor)),
  redraft: () => (draftEl() ? draftTarget() : null),
  reopenDraft: () => reopenDraft(),
  rereadView,
  waiting,
});

/** What the latest revision changed that the person hasn't looked at, washed under the pins (changes.ts). */
const changes: Changes = startChanges({
  chrome,
  interacting: () => modeNow === "interact",
  locate,
  outline: (el) => outline(el),
  placedOn: (id) => pins.placedOn(id),
  post,
});

/**
 * Whether a press that is not a pen's inks: in Draw mode, the main button or
 * a first finger on the overlay's own layer. One on the ink's icon or menu is
 * theirs, and one on a pin's disc opens that pin (the blockers below).
 */
function freehand(event: PointerEvent): boolean {
  return (
    modeNow === "draw" &&
    event.isPrimary &&
    event.button === 0 &&
    event.composedPath()[0] === layer &&
    !pinUnder(event.clientX, event.clientY)
  );
}

/** The pin whose disc stands at the viewport's `x`, `y`, under the overlay's layer; null when none does. */
function pinUnder(x: number, y: number): string | null {
  return (
    elementAt(x, y)?.closest("[data-pin-id]")?.getAttribute("data-pin-id") ??
    null
  );
}

/** The ink drawn on the page, a pen's in any mode and any pointer's in Draw, and the icon and menu at a stroke's end (ink.ts, radial.ts). */
const ink = startInk({
  anchorOf,
  chrome,
  describe,
  elementsAt,
  embedAt: (el, x, y) =>
    embeds.bridged(el) ? embeds.at(el, x, y, true) : null,
  anchorToday,
  inEmbed: (el) => {
    const standIn = embeds.read(el);
    return standIn ? [...standIn.chain, standIn.frame] : [];
  },
  // Drawn once its group is on the page: the next frame, after the ink layer drew it.
  ended: (id) => requestAnimationFrame(() => groupPicture(id)),
  pageSized,
  freehand,
  textOf,
  locate,
  judges: (anchor) => judges(anchor, documentOf(anchor)),
  showsStory: (anchor) => showsStory(anchor, documentOf(anchor)),
  pins: () => pins,
  rereadView,
  waiting,
});
// The layers' order in the overlay's box, which paints the later of two at
// one z-index over the other: a pin's pill over the ink.
overlayBox.append(host, changes.layer, pins.layer);

/*
 * A same-origin frame scrolled, resized, grew or navigated, or a scroll
 * container of the page's own (a transcript, a pane) scrolled: the marks in
 * it stand where its elements are now, and the outline Comment mode drew
 * over one of them follows, once per frame. The window's own scroll moves
 * the marks with it, their layers being the page's, unless one stands on what
 * that scroll leaves where it is (`marksStayInView`).
 */
let framesFrame = 0;
/** Whether more than a scroll is waiting on the next frame. */
let framesWhole = false;
/** On the next frame: every mark placed again, or, with only a scroller having moved them, moved (ink.ts `follow`). */
function placeMarks(whole: boolean) {
  framesWhole ||= whole;
  if (framesFrame) {
    return;
  }
  framesFrame = requestAnimationFrame(() => {
    framesFrame = 0;
    embeds.fit();
    if (framesWhole) {
      ink.replace();
    } else {
      ink.follow();
    }
    framesWhole = false;
    if (!highlight.hidden) {
      paint();
    }
  });
}
function framesChanged() {
  placeMarks(true);
}

/** How often the parent is told the person's hand is on the page, at most: its beat reads the last, to the second. Our call. */
const TOUCHED_EVERY_MS = 5000;
let touchedAt = Number.NEGATIVE_INFINITY;
/**
 * The person's hand is on this page, or an embed in it (embeds.ts), said to
 * the parent: the first at once, then one in {@link TOUCHED_EVERY_MS}. To any
 * parent and carrying nothing, as an embed's `cawco:embedded` is, because a
 * decision page never says an embed in it hello (host-origin.ts). Each parent
 * hears only its own frame: the dashboard's `heardInput`, a decision page's
 * overlay {@link embeds}.
 */
function tellTouched(): void {
  const now = performance.now();
  if (window.parent !== window && now - touchedAt >= TOUCHED_EVERY_MS) {
    touchedAt = now;
    window.parent.postMessage({ type: PAGE_TOUCHED_MESSAGE }, "*");
  }
}
const hearTouches = (view: Window): void => {
  const touched = (event: Event) => {
    if (personsInput(event)) {
      tellTouched();
    }
  };
  for (const kind of PERSONS_INPUT) {
    view.addEventListener(kind, touched, { capture: true, passive: true });
  }
};
// Every window the overlay reaches is heard: the person's hand on it, and
// Tune's picking in each frame's (a design graph's width documents), which
// come after this module has run; Tune hears this window as it starts.
watchFrames(
  framesChanged,
  () => placeMarks(false),
  (view) => {
    hearTouches(view);
    if (view !== window) {
      tune.hear(view);
    }
  }
);
// A sheet's stage swapped a component in place (its sheet module says so on
// each Vite HMR update), or a decision page's host drew a revision of its
// program (decision-host, naming the program's hash): every pin's anchor is
// read again, its source and chain with it, and every option marked again
// from the stored picks, which a re-render does not carry over.
addEventListener("cawco:hmr", (event) => {
  const hash = (event as CustomEvent<{ pageHash?: unknown } | null>).detail
    ?.pageHash;
  if (typeof hash === "string" && PAGE_HASH.test(hash)) {
    pageHash = hash;
  }
  revisions += 1;
  // Drawn again by its own framework: a node may hold another part now.
  forgetFound();
  reflect();
  told();
  pins.draw();
  ink.replace();
  pins.keepClear();
  changes.draw();
});
/**
 * Whether an ink group stands on a fixed bar or a sticky head, which the
 * page's own scroll leaves in the viewport as it carries the ink's layer on
 * (a pin's pill stands on its element by CSS, pins.ts, and follows it
 * there itself). Read as it scrolls and never as a draw: a page whose
 * document never scrolls pays nothing.
 */
const marksStayInView = () => {
  positionsNow();
  return [...ink.standingOn()].some((el) => !!el && staysInView(el));
};
addEventListener(
  "scroll",
  (event) => {
    if (event.target !== document || marksStayInView()) {
      placeMarks(false);
    }
  },
  { capture: true, passive: true }
);
// A frame inside, whose own overlay stood down, says when its history moved it in place.
mark.frameChanged = framesChanged;

function post(type: string, payload: object = {}) {
  const message = { type, ...payload };
  if (!alone) {
    toHost(message);
  } else if (aloneTools) {
    aloneTools.heard(message);
  } else if (aloneWaiting.length < ALONE_WAITING_MOST) {
    aloneWaiting.push(message);
  }
}

/** The doc's link to the hub, to the host (`cawco:sync`): connecting, synced or lost, why it was lost, and whether to silence (said at once). */
function tellLink(link: Link) {
  post("cawco:sync", {
    state: link.state,
    ...(link.error ? { error: link.error } : {}),
    ...(link.silent ? { silent: true } : {}),
  });
  tellPagePins();
}

/** How long a burst of doc changes (typing a note) is gathered into one word to the host. Our call. */
const DOC_TOLD_MS = 100;
let docTelling: ReturnType<typeof setTimeout> | null = null;

/**
 * The doc changed — a pick, a note, a pin, the agent's patch, a Send's
 * stamp — so a host that counts from the hub's reads (the app's pins and Send)
 * reads again at once (`cawco:doc`): one word per burst.
 */
function tellDoc() {
  if (docTelling) {
    return;
  }
  docTelling = setTimeout(() => {
    docTelling = null;
    post("cawco:doc");
    tellPagePins();
  }, DOC_TOLD_MS);
}

/** The host was last told of refused replies: the next word says them, none included, so it lets them go. */
let toldReplies = false;

/**
 * While the page's link to the hub isn't synced, the pins this page holds
 * (`cawco:page-pins`): one written meanwhile, or given back by the device
 * after a reload, may stand only here; and always the comments the hub
 * refused, each with its reason (artifact.ts `refused`), and the replies it
 * refused in threads it holds, by pin (`replies`, artifact.ts
 * `refusedReplies`), every one each time. The host draws each in its
 * thread with why it isn't sent and its Try again (`cawco:resend-pin`), so
 * the person's words are never out of reach.
 */
function tellPagePins() {
  const refused = artifact.refused();
  const replies = artifact.refusedReplies();
  const anyReplies = Object.keys(replies).length > 0;
  const linked = artifact.link().state === "synced";
  if (
    !artifact.keeps() ||
    (linked && refused.length === 0 && !anyReplies && !toldReplies)
  ) {
    return;
  }
  toldReplies = anyReplies;
  post("cawco:page-pins", {
    pins: [
      ...(linked ? [] : [...readPins(artifact.doc()).values()]),
      // The hub refused these: each carries its reason (`notSent`).
      ...refused,
    ],
    replies,
  });
}

/**
 * The document stands drawn: parsed, its own sheets and deferred scripts
 * run, and its next frame painted. The host's cover lifts on the page's
 * ready (owner's pick on decision 2169e665 "cover": "As soon as the page
 * itself is drawn"), never on the frame's `load`, which waits for every
 * frame inside it, so ready waits for this. A document the browser paints
 * no frame for (off screen, or held: hold.ts holds the page's frames) stands
 * drawn at its load.
 */
const documentDrawn = new Promise<void>((done) => {
  const painted = () => requestAnimationFrame(() => done());
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", painted, { once: true });
  } else {
    painted();
  }
  addEventListener("load", () => done(), { once: true });
});

/** Whether this document's host greeted it (`cawco:hello`): its ready then says the page stands in the host's theme and place. */
let greeted = false;

function ready() {
  documentDrawn.then(() => {
    post("cawco:ready", {
      url: location.href,
      title: document.title,
      greeted,
    });
    // A page that broke as it loaded is still broken, whatever it answers.
    tellBroken();
  });
}

/*
 * The page's state (Projects spec §5.10), kept in its artifact's document,
 * which the overlay joins itself (artifact.ts). A page marks a choice in
 * markup — `data-cawco-choice="hero"` on the element (or a container),
 * `data-option="b"` on each option, `data-cawco-multiple` on the choice to
 * allow several — or calls `cawco.choose`, `cawco.note`, `cawco.set` and
 * `cawco.on("picks", …)`, hears the person's last Send as the hub
 * keeps it with `cawco.on("sent", …)`, and hears why a write of the
 * person's was refused, by the bridge's bounds or the hub, with
 * `cawco.on("refused", …)`; every named field of a page is kept too
 * (fields.ts). All of them read and write the doc's `state` directly; the
 * host relays nothing. The one thing the page asks its host is
 * `cawco.pickPlace`, which needs the host's own pickers. Each write and Send
 * is the person's alone (core page-writes.ts): one no press of theirs on
 * its control made just now is refused to the page's script (witness.ts),
 * here and again in the doc's worker, which holds the key the hub keeps
 * them by; and a press a script dispatched picks and types nothing
 * (pick.ts, fields.ts).
 */

const listeners = new Set<(current: State) => void>();
/** Who hears the hub's record of the person's last Send (`cawco.on("sent")`). */
const sentListeners = new Set<(sentAt: string | null) => void>();
/** Who hears why a write of the person's was refused (`cawco.on("refused")`). */
const refusedListeners = new Set<(reason: string) => void>();
/** The last Send each of them heard, so a meta change that is no send tells none. */
let sentHeard: string | null | undefined;

/** Tells the page when the person last pressed Send, as the hub keeps it, once it changes. */
function toldSent() {
  const { sentAt } = artifact.meta();
  if (sentAt === sentHeard) {
    return;
  }
  sentHeard = sentAt;
  for (const listener of sentListeners) {
    listener(sentAt);
  }
}

/**
 * Tells the host something went wrong, `of` naming what: a field the hub's
 * bounds refused, a send, the state as a whole, a morph, the artifact.
 */
function failed(
  of: "artifact" | "field" | "morph" | "send" | "state",
  message: string
) {
  post("cawco:error", { message: cutShort(message, 300), of });
}

/**
 * A write of the person's the page's bounds or the hub refused: the host
 * hears it, and so does the page (`cawco.on("refused")`), which shows the
 * picks the hub kept and says why where the person pressed.
 */
function refusedWrite(reason: string) {
  failed("state", reason);
  for (const listener of refusedListeners) {
    listener(reason);
  }
}

/** Writes one change into the doc; refused with the bound's sentence, which the host and the page also hear. */
function change(entry: ChoiceChange): Promise<void> {
  const problem = artifact.write(entry);
  if (problem) {
    // A write no press of the person's made is refused to the page's script alone: the person did nothing to hear about.
    if (problem !== NOT_PRESSED) {
      refusedWrite(problem);
    }
    return Promise.reject(new Error(problem));
  }
  return Promise.resolve();
}

/**
 * Marks each option in the page as picked or not, from the stored picks. A
 * plain button option (an HTML page's toggle) says it with `aria-pressed`;
 * one with a role of its own (a decision program's radio or checkbox, whose
 * option group says `aria-checked`) keeps its role's state alone.
 */
function reflect() {
  const picks = artifact.state();
  for (const option of document.querySelectorAll("[data-option]")) {
    const choice = choiceOf(option)?.getAttribute("data-cawco-choice");
    const on =
      !!choice &&
      (picks[choice]?.options ?? []).includes(
        option.getAttribute("data-option") ?? ""
      );
    option.toggleAttribute("data-cawco-picked", on);
    if (option.localName === "button" && !option.hasAttribute("role")) {
      option.setAttribute("aria-pressed", String(on));
    }
  }
}

/** The page's own listeners hear the state as it stands. */
function told() {
  const current = artifact.state();
  for (const listener of listeners) {
    listener(current);
  }
}

/** Whether this page's fields are kept: a page's are; a dev server's app is its own. */
const keepsFields = () => artifact.kind() === "page";

/** Fields whose last write the hub's bounds refused, so a later good one clears the host's word. */
const refusedFields = new Set<string>();

trackFields((key, holds, el) => {
  if (!keepsFields()) {
    return;
  }
  const problem = artifact.write({ choice: key, pageHash, ...holds });
  if (problem === NOT_PRESSED) {
    return;
  }
  // Said under the field itself, as the browser says any field's problem.
  if ("setCustomValidity" in el) {
    (el as HTMLInputElement).setCustomValidity(problem ?? "");
  }
  if (problem) {
    refusedFields.add(key);
    (el as HTMLInputElement).reportValidity?.();
    failed("field", `${key}: ${problem}`);
  } else if (refusedFields.delete(key)) {
    post("cawco:resolved", { of: "field" });
  }
});

/** Whether the hub had named this page to place the marks (artifact.ts `places`) at the doc's last change to its meta. */
let placesMarks = false;
/** The hub named this page to place the marks: they are drawn, and what each stands on read again, now. */
const placerNamed = () => {
  const now = artifact.places();
  if (now && !placesMarks) {
    ink.changed();
  }
  placesMarks = now;
};

artifact.watch({
  state: (keys, remote) => {
    reflect();
    if (remote && keepsFields()) {
      fillFields(artifact.state(), keys);
    }
    told();
    tellDoc();
  },
  meta: () => {
    aimFaults();
    placerNamed();
    republished();
    mediaMoved();
    filesMoved();
    toldSent();
    tellDoc();
  },
  ink: (placed) => {
    // The overlay's own placing was written by the draw that placed it.
    if (!placed) {
      ink.changed();
    }
    tellDoc();
  },
  marked: () => picturesLater(),
  link: (link) => tellLink(link),
  synced: () => {
    aimFaults();
    reflect();
    if (keepsFields()) {
      fillFields(artifact.state());
    }
    told();
    toldSent();
    republished();
    mediaMoved();
    filesMoved();
    tellDoc();
  },
  refused: refusedWrite,
});

/** The host's theme, once it said one: "light" or "dark". */
/** A scheme the page draws in. */
type Scheme = "light" | "dark";
let hostTheme: Scheme | null = null;
/** The scheme the pills were last drawn in by {@link takeTheme}. */
let drawnIn: Scheme | null = null;

/**
 * A page artifact (HTML the agent wrote) draws in the host's theme, never the
 * OS's (DESIGN.md: the theme follows ours), on its root's `color-scheme` and
 * `data-theme`; a preview is someone's own app and keeps its own. A sheet's
 * app page lost its own theme script with its inline scripts (the stage drops
 * them), so it takes the host's too, and the `dark` class an app's tokens
 * and Tailwind's dark variant key on.
 */
function themed() {
  if (hostTheme && themesWithHost()) {
    themeRoot(document.documentElement, hostTheme);
  }
}

/** This page draws in the host's theme: a page artifact, a sheet or CawCo's file viewer, never a preview's own page. */
function themesWithHost(): boolean {
  const kind = artifact.kind();
  return kind === "page" || kind === "component" || inViewer();
}

/**
 * What says a page is written for a dark scheme: a `prefers-color-scheme`
 * query, a `light-dark()` colour, or rules keyed on `data-theme` (which
 * {@link themeRoot} sets), in any sheet the page can read.
 */
const DARK_AWARE = /prefers-color-scheme|light-dark\(|data-theme/iu;

/**
 * Whether the page at `root` can draw dark: its own `color-scheme` (its
 * CSS, or its `<meta name="color-scheme">`) takes dark, or a rule of its
 * answers to one ({@link DARK_AWARE}). A page that does neither was written
 * on the web's white canvas with its colours fixed for it (`color:#1d1d1f`
 * and no ground): put in a dark scheme its canvas goes dark under that text,
 * and it reads as nothing.
 */
function drawsDark(root: HTMLElement): boolean {
  const doc = root.ownerDocument;
  const meta = doc.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta?.content.includes("dark")) {
    return true;
  }
  const set = root.style.colorScheme;
  root.style.colorScheme = "";
  const own = doc.defaultView?.getComputedStyle(root).colorScheme ?? "";
  root.style.colorScheme = set;
  if (own.includes("dark")) {
    return true;
  }
  for (const styles of Array.from(doc.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = styles.cssRules;
    } catch {
      // A sheet of another origin is not ours to read.
      continue;
    }
    for (const rule of Array.from(rules)) {
      if (DARK_AWARE.test(rule.cssText)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * A light page in a dark frame stands on its own white canvas: its root
 * painted `Canvas` (white, in the light scheme the root now has) when
 * neither it nor its body paints a ground, so no body background loses its
 * way to the canvas.
 */
function groundLight(root: HTMLElement) {
  const { body, defaultView: view } = root.ownerDocument;
  if (
    view &&
    CLEAR.test(view.getComputedStyle(root).backgroundColor) &&
    (!body || CLEAR.test(view.getComputedStyle(body).backgroundColor))
  ) {
    root.style.backgroundColor = "Canvas";
  }
}

/**
 * `root` (this page's) set to draw in `scheme`.
 * A page artifact written for light only ({@link drawsDark}) draws light
 * whatever the host's theme: it keeps the canvas its colours were chosen on.
 */
function themeRoot(root: HTMLElement, scheme: Scheme) {
  const drawn =
    scheme === "dark" && artifact.kind() === "page" && !drawsDark(root)
      ? "light"
      : scheme;
  root.style.colorScheme = drawn;
  root.dataset.theme = drawn;
  if (drawn !== scheme) {
    groundLight(root);
  }
  if (artifact.kind() === "component") {
    root.classList.toggle("dark", drawn === "dark");
  }
}

/**
 * The host's theme said: the page drawn in it where it takes the host's
 * ({@link themed}), and the overlay's own marks in it always, never the OS's.
 * Until a host says one the overlay follows the OS (`light dark` on its host).
 */
function takeTheme(said: unknown) {
  if (said === "light" || said === "dark") {
    hostTheme = said;
    host.style.setProperty("color-scheme", said, "important");
    // The tokens' dark values that no colour carries (the breath's floor)
    // stand on `:host(.dark)` (tokens.ts).
    host.classList.toggle("dark", said === "dark");
    if (said !== drawnIn) {
      chrome.forgetTokens();
    }
    themed();
    // What the overlay paints with tokens read as it is drawn, the pills
    // (pins.ts paintOf: their inks and their breath's floor), the ink's
    // strokes (ink.ts, `--color-accent`) and the changes' rings (changes.ts,
    // `--color-label-green`), is drawn again in the new scheme.
    if (said !== drawnIn) {
      drawnIn = said;
      pins.draw();
      ink.replace();
      changes.draw();
    }
  }
}

/**
 * What of the page's edges the host's chrome takes, px (`inset` in its
 * `cawco:hello` and `cawco:place`): `top`, the composer's grab band, or in a
 * side card a floating head's room; `side`, how far in its shape's sides
 * stand. A canvas's rail
 * stands inside them (canvas.css `--canvas-inset-top`, `--canvas-inset-side`),
 * and stays unseen until a host has said them (`data-canvas-inset`), so its
 * first paint is where it stands. Taken here, in the overlay, which hears the
 * host from its first hello: a hello the app says while the document is still
 * interactive comes before the canvas's own module listens.
 */
function takeInset(said: unknown) {
  const inset = said as
    { bottom?: unknown; side?: unknown; top?: unknown } | undefined;
  if (!inset) {
    return;
  }
  const px = (value: unknown) =>
    typeof value === "number" && Number.isFinite(value) && value >= 0
      ? `${value}px`
      : null;
  // `bottom`: what a host's docked composer covers of the page's foot (the
  // Decisions tab's); a decision page stands its sticky foot clear of it
  // (decisions/host Decisions.svelte), an HTML page pads for it (page.css `.dp`).
  const bottom = px(inset.bottom);
  if (bottom !== null) {
    document.documentElement.style.setProperty("--page-inset-bottom", bottom);
  }
  const top = px(inset.top);
  if (top === null) {
    return;
  }
  const root = document.documentElement;
  root.style.setProperty("--canvas-inset-top", top);
  root.style.setProperty("--canvas-inset-side", px(inset.side) ?? "0px");
  root.dataset.canvasInset = "";
}

/** The most room a host's head may take over the page's top, px: a floating bar's, never a page's. */
// @limit measured: a floating host bar's height on screen, in px; a box taller than that is the host's page, not its bar
const HEAD_ROOM_MOST = 200;

/**
 * The room the host's floating head takes over the page's top, px (the
 * artifact panel's head, its glass over the frame), as iOS insets a scroll
 * view under a floating top bar. Only a document CawCo draws itself takes
 * it, one whose root says so (`data-cawco-head-room`: a decision page): its
 * own scroller pads its top by `--page-inset-top`, and the page's layout is
 * never pushed down. The host knows it takes it before it loads (core
 * `PreviewFrame.underHead`), and runs its frame to the card's top beneath the
 * head; any other page it stands under the room.
 */
function takeHeadRoom(said: unknown) {
  if (typeof said !== "number" || !Number.isFinite(said)) {
    return;
  }
  const root = document.documentElement;
  if (root.hasAttribute("data-cawco-head-room")) {
    root.style.setProperty(
      "--page-inset-top",
      `${Math.max(0, Math.min(said, HEAD_ROOM_MOST))}px`
    );
  }
}

/**
 * Where the host stands the page (core `FramePlace`): whether its head names
 * the page by its title, so the page's own copy of it may stand aside (a
 * decision page's title, under `:root[data-cawco-headed]`); whether it draws
 * no scrollbar beside the page, so the page's own is left undrawn; its
 * head's room; what its chrome takes of the page's edges. Taken from the
 * frame's name as the overlay runs, in the page's head before its first
 * paint (core `framePlaceName`), and again from the hello: laid out first
 * without it, the page moved as the hello stood it in its place.
 */
function takePlace(place: FramePlace) {
  const root = document.documentElement;
  root.toggleAttribute("data-cawco-headed", place.headed === true);
  root.toggleAttribute("data-cawco-bare-scroll", place.bareScroll === true);
  takeInset(place.inset);
  takeHeadRoom(place.headRoom);
}
{
  const placed = framePlaceOf(window.name);
  if (placed) {
    takePlace(placed);
  }
}

/** The page as the doc has it, before the first paint the page reaches; a morph's new root takes the theme again. */
function filled() {
  themed();
  reflect();
  if (keepsFields()) {
    fillFields(artifact.state());
  }
}
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", filled, { once: true });
} else {
  filled();
}

/*
 * Re-publish (`artifact_update` with new HTML): the doc's `meta` names the
 * page's new hash, and the page morphs to it in place (morph.ts), fetched
 * afresh from its own origin. The overlay's host and its own script are not
 * the page's, and stay as they are; so is what the app's web view put in
 * the page before it loaded (`data-cawco-host`: its viewport, as the web's
 * iframe lays a page out).
 */
const kept = (node: Node): boolean =>
  node === overlayBox ||
  node === host ||
  node === ink.layer ||
  node === pins.layer ||
  node === pins.room ||
  node === changes.layer ||
  (node instanceof Element && node.hasAttribute("data-cawco-host")) ||
  (node instanceof HTMLScriptElement &&
    OVERLAY_SRC.test(node.getAttribute("src") ?? ""));

/**
 * Where the page was served: the root of its own address in the panel, its
 * own path (`/__cawco/page/<id>/`) in the Decisions tab. Read at load, so a
 * page's own history moves never move it.
 */
const servedAt = location.pathname;
const pageUrl = () => new URL(servedAt, location.origin);

let fetching = false;
let fetchAgain = false;
/** The newest HTML fetched: what an element left unmorphed morphs to on its blur. */
let latest = "";

function morphTo(html: string) {
  const held = morphPage(html, kept);
  // The overlay's box after the body the morph may have made again.
  overlayTop(document);
  revisions += 1;
  // A morph keeps nodes by their place, whatever they hold now.
  forgetFound();
  pageHash = html.match(SERVED_HASH)?.[1] ?? pageHash;
  filled();
  told();
  navigated();
  // The page moved under its ink: each group stands where its element is now.
  ink.replace();
  // The open card's pin, moved under the host's chrome, is brought out again.
  pins.keepClear();
  // Each wash stands on its element as the revision has it.
  changes.draw();
  if (held) {
    held.addEventListener(
      "focusout",
      () => {
        if (latest === html) {
          whenPointersUp(() => {
            morphPage(html, kept);
            filled();
          });
        }
      },
      { once: true }
    );
  }
}

async function republished() {
  const wanted = artifact.meta().pageHash;
  if (!(keepsFields() && wanted) || wanted === pageHash) {
    return;
  }
  // A page that draws itself (a decision page's host, from its program)
  // takes the revision: it draws the new program and says so with
  // `cawco:hmr`, so its DOM is never swapped under it.
  if (
    !dispatchEvent(
      new CustomEvent("cawco:revision", {
        cancelable: true,
        detail: { pageHash: wanted },
      })
    )
  ) {
    return;
  }
  if (fetching) {
    fetchAgain = true;
    return;
  }
  fetching = true;
  try {
    const response = await fetch(pageUrl(), { cache: "no-store" });
    if (!response.ok) {
      throw new Error(`The new revision did not load (${response.status}).`);
    }
    const html = await response.text();
    latest = html;
    whenPointersUp(() => morphTo(html));
  } catch (error) {
    failed("morph", error instanceof Error ? error.message : String(error));
  } finally {
    fetching = false;
    if (fetchAgain) {
      fetchAgain = false;
      republished();
    }
  }
}

/**
 * A piece the page shows moved to another version (a next version held,
 * opened or let go): a page that draws itself (a decision page's host)
 * hears it as a revision of its own program, and takes its media again in
 * place, its picks and notes as they are. A page that doesn't shows none.
 */
function mediaMoved() {
  const now = artifact.meta().mediaAt;
  if (now === mediaAt) {
    return;
  }
  mediaAt = now;
  dispatchEvent(
    new CustomEvent("cawco:revision", {
      cancelable: true,
      detail: { pageHash },
    })
  );
}

/** The key of a folder preview's files when this page first heard its doc (hub artifacts service `folderStamped`); undefined before. */
let folderKey: string | null | undefined;

/**
 * A folder preview's files moved since this page first heard its doc (an
 * `artifact_update` with a dir, a create in place, a held version opened):
 * the page hears it as a revision (`cawco:revision`), and one that doesn't
 * take it itself loads again, once every pointer is up, its files read at
 * their new key.
 */
function filesMoved() {
  if (!artifact.known()) {
    return;
  }
  const now = artifact.meta().folderKey;
  if (folderKey === undefined) {
    folderKey = now;
    return;
  }
  if (now === folderKey) {
    return;
  }
  folderKey = now;
  if (
    dispatchEvent(
      new CustomEvent("cawco:revision", {
        cancelable: true,
        detail: { pageHash },
      })
    )
  ) {
    whenPointersUp(() => location.reload());
  }
}

function choose(
  choice: string,
  option: string | string[] | null
): Promise<void> {
  let options: string[] = [];
  if (Array.isArray(option)) {
    options = option;
  } else if (option !== null) {
    options = [option];
  }
  return change({ choice, pageHash, options });
}

/** A refusal the host and the page were already told of (`refusedWrite`); the page stays as stored. */
const toldHost = () => undefined;

/** Writes the pick a press on an option makes: Comment mode's, which the page never hears. */
const pick = listenForPicks(window, {
  choose,
  interacting: () => modeNow === "interact",
  picked: (choice) => artifact.state()[choice]?.options ?? [],
  refused: toldHost,
});

/*
 * What the page asks of its host, answered as a JSON-RPC result:
 * `cawco.pickPlace`, with its own machine list and folder browser (the
 * dashboard's PlacePick), and `cawco.open`, an artifact opened where a chip
 * of it opens (the dashboard's `openReference`).
 */
let nextAsk = 1;
const asking = new Map<number, (result: unknown) => void>();

function askHost(method: string, params: object): Promise<unknown> {
  // A page in its own tab has no host to ask: a reference opens from the
  // dashboard, and no place is picked here.
  if (alone) {
    return Promise.resolve(
      method === OPEN_REFERENCE_ASK ? commentWords.opensInDashboard : null
    );
  }
  const id = nextAsk;
  nextAsk += 1;
  toHost({ jsonrpc: "2.0", id, method, params });
  return new Promise((resolve) => asking.set(id, resolve));
}

/**
 * The host's answer to an ask; false when the message is not one. An answer
 * is a JSON-RPC response: a `result` or an `error`, and no `method`. The ask
 * itself has a `method` and neither, so a host in this same window (the
 * app's host script, the page in its own tab) never has the overlay take its
 * own ask for the answer.
 */
function answered(data: unknown): boolean {
  const message = data as {
    jsonrpc?: unknown;
    id?: unknown;
    result?: unknown;
  } | null;
  if (
    message?.jsonrpc !== "2.0" ||
    typeof message.id !== "number" ||
    "method" in message ||
    !("result" in message || "error" in message)
  ) {
    return false;
  }
  const resolve = asking.get(message.id);
  asking.delete(message.id);
  resolve?.(message.result ?? null);
  return true;
}

declare global {
  interface Window {
    cawco: {
      choose: (
        choice: string,
        option: string | string[] | null
      ) => Promise<void>;
      note: (choice: string, text: string) => Promise<void>;
      /** His answer to card `choice` in his own words, with no pick (its Other line). */
      words: (choice: string, text: string) => Promise<void>;
      set: (key: string, value: unknown) => Promise<void>;
      /** The person's Send: the session hears it has new responses to read; `text` is kept with them; `control` names what was pressed (core `SEND_CONTROLS`). */
      send: (text?: string, control?: string) => Promise<void>;
      on: {
        (event: "picks", listener: (picks: State) => void): () => void;
        /** When the person last pressed Send, ISO, as the hub keeps it (null before), told now and as it changes. */
        (event: "sent", listener: (sentAt: string | null) => void): () => void;
        /** Why a write of the person's was refused, in the bounds' or the hub's words, as each is refused; the picks heard next are the ones kept. */
        (event: "refused", listener: (reason: string) => void): () => void;
      };
      /**
       * Asks the person for a machine and a folder on it, with CawCo's own
       * machine list and folder browser; the pick is stored under `place`
       * like a `set`, and answered, or null when they cancel.
       */
      pickPlace: () => Promise<PlacePick | null>;
      /**
       * Opens an artifact for the person where a chip of it opens: the
       * panel the page stands in, or the session holding it as a tab beside
       * it. Answers the refusal's words, or null once it opened.
       */
      open: (artifact: string) => Promise<string | null>;
      /**
       * Opens what a `cawco:` reference in the page's words names, where a
       * chip of it opens in the dashboard (core reference-faces.ts): only a
       * reference the page's program names; the host refuses any other.
       * Answers the refusal's words, or null once it opened.
       */
      follow: (href: string) => Promise<string | null>;
    };
  }
}

/**
 * A machine and a folder on it, as `cawco.pickPlace` answers: the machine's
 * id, its label (the name the dashboard shows it by, core `machineLabel`)
 * and the folder's full path.
 */
interface PlacePick {
  label: string;
  machineId: string;
  path: string;
}

const placeOf = (value: unknown): PlacePick | null => {
  const raw = value as Partial<Record<keyof PlacePick, unknown>> | null;
  return typeof raw?.machineId === "string" &&
    typeof raw.label === "string" &&
    typeof raw.path === "string"
    ? { label: raw.label, machineId: raw.machineId, path: raw.path }
    : null;
};

Object.defineProperty(window, "cawco", {
  value: Object.freeze({
    choose,
    note: (choice: string, text: string) =>
      change({ choice, pageHash, note: text }),
    words: (choice: string, text: string) =>
      change({ choice, pageHash, words: text }),
    set: (key: string, value: unknown) =>
      change({ choice: key, pageHash, value }),
    send: async (text = "", control?: string) => {
      try {
        await artifact.send(text.trim(), control);
        // A Send that went takes down the host's line for one that didn't.
        post("cawco:resolved", { of: "send" });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (message !== NOT_PRESSED) {
          failed("send", message);
        }
        throw error;
      }
    },
    on: ((
      event: "picks" | "sent" | "refused",
      listener:
        | ((current: State) => void)
        | ((sentAt: string | null) => void)
        | ((reason: string) => void)
    ) => {
      if (event === "refused") {
        const heard = listener as (reason: string) => void;
        refusedListeners.add(heard);
        return () => refusedListeners.delete(heard);
      }
      if (event === "sent") {
        const heard = listener as (sentAt: string | null) => void;
        sentListeners.add(heard);
        if (artifact.known()) {
          heard(artifact.meta().sentAt);
        }
        return () => sentListeners.delete(heard);
      }
      if (event !== "picks") {
        throw new Error(`cawco.on: unknown event ${event}`);
      }
      const heard = listener as (current: State) => void;
      listeners.add(heard);
      if (artifact.known()) {
        heard(artifact.state());
      }
      return () => listeners.delete(heard);
    }) as Window["cawco"]["on"],
    pickPlace: async () => {
      const picked = placeOf(await askHost("cawco/pick-place", { pageHash }));
      if (!picked) {
        return null;
      }
      // Picked by the person in the host's own picker, whose answer the witness heard from the host alone.
      await change({ choice: "place", pageHash, value: picked });
      return picked;
    },
    open: async (id: string) => {
      const refused = await askHost("cawco/open-artifact", { artifact: id });
      return typeof refused === "string" ? refused : null;
    },
    follow: async (href: string) => {
      if (!isReferenceHref(href)) {
        return null;
      }
      const refused = await askHost(OPEN_REFERENCE_ASK, { href });
      return typeof refused === "string" ? refused : null;
    },
  }),
});

function navigated() {
  post("cawco:navigated", {
    url: location.href,
    title: document.title,
  });
}

/** The pane's mode; `again` names the moved pin the next tap in Comment places again. */
function mode(next: PreviewMode, again: string | null = null) {
  // A mode switch closes a comment's composer; the host parks its words, or cancels an empty one.
  modeNow = next;
  placing = next === "comment" ? again : null;
  layer.classList.toggle("comment", next === "comment");
  layer.classList.toggle("draw", next === "draw");
  layer.classList.remove("picking");
  hovered = null;
  pinLeads = false;
  paint();
  post("cawco:peek", { id: null });
  // A component canvas's page hears it too (stage-host canvas runtime.ts):
  // in Comment mode its frame-in-view mark stands down, so the one target
  // drawn is the element under the pointer.
  dispatchEvent(new CustomEvent("cawco:mode", { detail: { mode: next } }));
}

interface Fiber {
  _debugOwner?: Fiber;
  /** React 18 and before: where its element is written. */
  _debugSource?: {
    fileName: string;
    lineNumber: number;
    columnNumber?: number;
  };
  /** React 19: an Error captured where its element was created (./react-stack.ts). */
  _debugStack?: unknown;
  type?: { name?: string } | string;
}

/** One entry of Svelte's dev stack (`__svelte_meta.parent`): a block or a component's call site, its column 0-based. */
interface DevStackEntry {
  column: number;
  componentTag?: string;
  file: string;
  line: number;
  parent?: DevStackEntry | null;
  type: string;
}

type DevElement = Element & {
  __svelte_meta?: {
    loc?: { file: string; line: number; column: number };
    parent?: DevStackEntry | null;
  };
  __vueParentComponent?: { type?: { __file?: string } };
};

/**
 * Whether a dev source's file is one on disk: a plugin's virtual module (an
 * `unplugin-icons` icon's `~icons/…`, a `virtual:` or `\0` id, a `/@…` path)
 * is not, and gives way to the place it is used.
 */
const onDisk = (file: string): boolean =>
  !(
    file.startsWith("~") ||
    file.startsWith("virtual:") ||
    file.startsWith("\0") ||
    file.startsWith("/@") ||
    file.includes("?")
  );

/** The component call sites a Svelte element stands in, innermost first (its dev stack's `component` entries). */
const svelteCalls = (el: DevElement): DevStackEntry[] => {
  const calls: DevStackEntry[] = [];
  for (let at = el.__svelte_meta?.parent; at; at = at.parent) {
    if (at.type === "component") {
      calls.push(at);
    }
  }
  return calls;
};

/** A stamped component root's call site (`data-insp-path="<file>:<line>:<column>:<Tag>"`), its tag capitalised. */
const STAMPED_CALL = /^(.*):(\d+):(\d+):([A-Z][\w.$]*)$/u;
/** A frame's story place (`data-cawco-source="<file>:<line>:<column>"`). */
const STORY_PLACE = /^(.*):(\d+):(\d+)$/u;

/**
 * On a sheet (live components): the components `el` stands in, each where
 * it is used, innermost first, then the story whose frame holds it; and the
 * sheet's story file with that story. Svelte's own dev stack names the
 * components; elsewhere, a stamped component root names its call site. Null
 * outside a sheet's frame.
 */
function sheetChain(el: Element): Pick<PageAnchor, "chain" | "sheet"> | null {
  const frame = el.closest<HTMLElement>("[data-cawco-story]");
  const story = frame?.dataset.cawcoStory;
  const place = frame?.dataset.cawcoSource?.match(STORY_PLACE);
  if (!(frame && story && place)) {
    return null;
  }
  // The nearest element Svelte's dev compile marked (a tapped icon's <path> may carry none of its own).
  let marked: DevElement | null = el as DevElement;
  while (marked && marked !== frame && !marked.__svelte_meta) {
    marked = marked.parentElement as DevElement | null;
  }
  const meta = marked && marked !== frame ? marked : null;
  const chain: ChainLink[] = (meta ? svelteCalls(meta) : []).map((call) => ({
    component: call.componentTag ?? "component",
    file: call.file,
    line: call.line,
    column: call.column + 1,
  }));
  if (!meta) {
    for (
      let at: Element | null = el;
      at && at !== frame;
      at = at.parentElement
    ) {
      const call = at.getAttribute("data-insp-path")?.match(STAMPED_CALL);
      if (call) {
        chain.push({
          component: call[4],
          file: call[1],
          line: Number(call[2]),
          column: Number(call[3]),
        });
      }
    }
  }
  chain.push({
    component: story,
    file: place[1],
    line: Number(place[2]),
    column: Number(place[3]),
  });
  const file = frame.dataset.cawcoFile ?? place[1];
  const interaction = frame.dataset.cawcoInteraction;
  const direction = frame.dataset.cawcoDirection;
  return {
    chain,
    sheet: {
      file,
      story,
      ...(direction ? { direction } : {}),
      ...(interaction && frame.dataset.cawcoScheme
        ? {
            state: {
              interaction: interactionOf(interaction) ?? "rest",
              scheme: frameScheme(frame),
              width: frameWidth(frame),
            },
          }
        : {}),
    },
  };
}
/** The widest frame a pane may ask a canvas for, px. Ours: past a desk's. */
// @limit external: the widest display standard, UHD at 3840 pixels (ITU-R BT.2020, https://www.itu.int/rec/R-REC-BT.2020)
const CANVAS_WIDTH_MAX = 3840;

/**
 * React 19 elements' places, by their stacks' source maps. As maps arrive,
 * whatever named an element by one while it loaded reads it again: the
 * hover label, the page's sources by line, and the pins, whose anchors take
 * the place read now (pins.ts `reanchor`).
 */
const stackPlace = reactStackPlaces(() => {
  sourcesRead = new WeakMap();
  if (looked) {
    looked.words = null;
  }
  paint();
  pins.draw();
});

/**
 * Where a React element is written: its fiber's place, else the place its
 * owners' are, innermost first. React 18 gives it as `_debugSource`, React
 * 19 as `_debugStack` mapped through its module's source map. Its place is
 * unknown (`file` null, its component named where one is) where React
 * captured none, and while a map it waits on loads.
 */
function reactSource(
  el: Element
): Omit<NonNullable<PreviewElement["source"]>, "of"> | null {
  const key = Object.keys(el).find((name) => name.startsWith("__reactFiber$"));
  let fiber = key ? (el as unknown as Record<string, Fiber>)[key] : undefined;
  if (!fiber) {
    return null;
  }
  let component: string | undefined;
  for (; fiber; fiber = fiber._debugOwner) {
    const loc = fiber._debugSource;
    const place = loc
      ? {
          file: loc.fileName,
          line: loc.lineNumber,
          column: loc.columnNumber ?? null,
        }
      : stackPlace(fiber._debugStack);
    if (place === "pending") {
      break;
    }
    if (place) {
      return { ...place, framework: "react" };
    }
    if (typeof fiber.type !== "string") {
      component ??= fiber.type?.name;
    }
  }
  return {
    file: null,
    line: null,
    column: null,
    framework: "react",
    ...(component ? { component } : {}),
  };
}

type Source = NonNullable<PreviewElement["source"]>;

function sourceAt(el: DevElement, of: Source["of"]): Source | null {
  const loc = el.__svelte_meta?.loc;
  if (loc && onDisk(loc.file)) {
    // Svelte's line is 1-based, its column 0-based.
    return { ...loc, column: loc.column + 1, framework: "svelte", of };
  }
  if (loc) {
    // A virtual component's own element (an icon's svg): its call site in a real file.
    const call = svelteCalls(el).find((one) => onDisk(one.file));
    return call
      ? {
          file: call.file,
          line: call.line,
          column: call.column + 1,
          framework: "svelte",
          of: `ancestor:${call.componentTag ?? "component"}`,
        }
      : null;
  }
  const inspector = el.getAttribute("data-insp-path")?.match(INSPECTOR_PATH);
  if (inspector) {
    return {
      file: inspector[1],
      line: Number(inspector[2]),
      column: Number(inspector[3]),
      framework: "code-inspector",
      of,
    };
  }
  const react = reactSource(el);
  if (react) {
    return { ...react, of };
  }
  const file = el.__vueParentComponent?.type?.__file;
  if (file) {
    return { file, line: null, column: null, framework: "vue", of };
  }
  return null;
}

/** A file in dependency code: from the project's root (a React 19 place) or absolute. */
const DEPENDENCY_FILE = /(?:^|\/)node_modules\//u;

/**
 * The nearest source the agent can actually edit. A leaf often belongs to a
 * library component — a text-morph glyph, an icon's path — whose file sits in
 * node_modules; the ancestor that *uses* that component is the line to change,
 * so the walk keeps going past dependency code and only settles for it when
 * nothing else is on the way up.
 */
function sourceOf(element: Element): PreviewElement["source"] {
  let fallback: Source | null = null;
  for (let el: DevElement | null = element; el; el = el.parentElement) {
    const of = el === element ? "self" : (`ancestor:${el.localName}` as const);
    const found = sourceAt(el, of);
    if (!found) {
      continue;
    }
    // Only a real file outside dependency code ends the walk; a component
    // name with no file, or a file in node_modules, is kept in case nothing
    // better is on the way up.
    if (found.file && !DEPENDENCY_FILE.test(found.file)) {
      return found;
    }
    fallback ??= found;
  }
  return fallback;
}

/** Whether `selector` names exactly one element of `doc`. */
const namesOne = (doc: Document, selector: string): boolean => {
  try {
    return doc.querySelectorAll(selector).length === 1;
  } catch {
    return false;
  }
};

/**
 * What names `el` alone in its document by what it is (core
 * `ANCHOR_IDENTITIES`): its id, its test id, its choice, or its option
 * within the choice that holds it. Null when none does.
 */
function identityOf(el: Element): string | null {
  const doc = el.ownerDocument;
  // A framework's minted id (React's `useId`, Radix's) names whatever its next render hands it to: no identity.
  if (el.id && !generatedId(el.id) && namesOne(doc, `#${CSS.escape(el.id)}`)) {
    return `#${CSS.escape(el.id)}`;
  }
  for (const name of ANCHOR_IDENTITIES) {
    const value = el.getAttribute(name);
    if (!value) {
      continue;
    }
    const own = `[${name}="${CSS.escape(value)}"]`;
    if (namesOne(doc, own)) {
      return own;
    }
    // An option's value repeats from one choice to the next: named within its own.
    const holder = el.parentElement?.closest("[data-cawco-choice]");
    const choice = name === "data-option" && holder && identityOf(holder);
    if (choice && namesOne(doc, `${choice} ${own}`)) {
      return `${choice} ${own}`;
    }
  }
  return null;
}

/**
 * `element`'s selector in its own document (a frame's, for an element
 * inside one): from the nearest of it and its ancestors named by identity
 * ({@link identityOf}), else from the page's root, its body, down by places.
 */
function selectorOf(element: Element): string {
  const doc = element.ownerDocument;
  const path: string[] = [];
  for (let el: Element | null = element; el; el = el.parentElement) {
    const identity = identityOf(el);
    if (identity) {
      path.unshift(identity);
      break;
    }
    if (el === doc.body || el === doc.documentElement) {
      path.unshift(el.localName);
      break;
    }
    let index = 1;
    for (
      let sibling = el.previousElementSibling;
      sibling;
      sibling = sibling.previousElementSibling
    ) {
      if (sibling.localName === el.localName) {
        index += 1;
      }
    }
    path.unshift(`${CSS.escape(el.localName)}:nth-of-type(${index})`);
  }
  return path.join(" > ");
}

/** The deepest element at the viewport's `x`, `y`: inside every same-origin frame it lands on (frames.ts). */
function elementAt(x: number, y: number): Element | null {
  layer.style.pointerEvents = "none";
  const element = document.elementFromPoint(x, y);
  layer.style.removeProperty("pointer-events");
  return element === host ? null : markable(deepElementAt(element, x, y));
}

/**
 * The page's own deepest element at each of the viewport's points, seen
 * through the overlay's host and its ink and pin layers (a pin's disc on a
 * card is not what a stroke over the card marks): the first of the
 * browser's hits there (`elementsFromPoint`) that is the page's, into every
 * same-origin frame it lands on.
 */
function elementsAt(points: [x: number, y: number][]): (Element | null)[] {
  return points.map(([x, y]) => {
    const element =
      document
        .elementsFromPoint(x, y)
        .find((hit) => hit !== host && !hit.closest(OVERLAY_OWN)) ?? null;
    // In the file viewer, the spot holding the hit: a PDF's page, never a word its text layer draws.
    return markable(deepElementAt(element, x, y));
  });
}

/** How much of the page's extent a container covers, each way, to be the page's own box. Our call. */
const PAGE_SHARE = 0.9;

/**
 * Whether `el` is the page's own box rather than content on it: its
 * document's root or body, or a container nearly as wide and as tall as the
 * body (a `main` holding every card). The body's box, not the document's
 * scroll: the overlay's own layers stand in that. An element that draws
 * words of its own is content whatever it covers: a page of one card, its
 * margins collapsed through the body, has a body exactly the card's height
 * (decision-pages (h): the mockup's `.box` read as the page, so a Comment
 * tap on it pinned the whole page). So is a frame, and what an embed names
 * in one: a decision page's Preview at a desk's 1440 by 900 is nearly as big
 * as the panel's body, and read as the page, a stroke on it stood on the body,
 * which never moves as the page's scroller does.
 */
function pageSized(el: Element): boolean {
  const doc = el.ownerDocument;
  if (el === doc.documentElement || el === doc.body || !doc.body) {
    return true;
  }
  if (isContent(el)) {
    return false;
  }
  const page = doc.body.getBoundingClientRect();
  const { width, height } = el.getBoundingClientRect();
  return (
    width >=
      PAGE_SHARE * Math.min(page.width, doc.documentElement.clientWidth) &&
    height >= PAGE_SHARE * page.height
  );
}

/**
 * Whether a kept anchor's box, `w` wide and `h` tall, is nearly as wide and
 * as tall as `doc`'s body now ({@link PAGE_SHARE}): it was the page's own
 * box. Never on a body with no extent, which every box would cover.
 */
function pageSizedBox(doc: Document, box: { h: number; w: number }): boolean {
  if (!doc.body) {
    return false;
  }
  const page = doc.body.getBoundingClientRect();
  return (
    page.width > 0 &&
    page.height > 0 &&
    box.w >=
      PAGE_SHARE * Math.min(page.width, doc.documentElement.clientWidth) &&
    box.h >= PAGE_SHARE * page.height
  );
}

/** How far round a press it looks for content when the press itself lands on the page's own box, px. Our call. */
const NEAR_RINGS = [6, 12, 20, 32] as const;
const NEAR_WAYS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
] as const;

/**
 * What a press at the viewport's `x`, `y` names: the smallest element under
 * it; when that is the page's own box (a press in the gap between two
 * paragraphs, or in the page's padding), the nearest content round it within
 * {@link NEAR_RINGS}. With nothing else there, the page as a whole: its
 * document's body (core `wholePage`), never a page-sized container, which
 * holds every word the page says and names none of them.
 */
function contentAt(x: number, y: number): Element | null {
  const [hit = null] = elementsAt([[x, y]]);
  if (!(hit && pageSized(hit))) {
    return hit;
  }
  const round = NEAR_RINGS.flatMap((r) =>
    NEAR_WAYS.map(([dx, dy]): [number, number] => [x + dx * r, y + dy * r])
  );
  return (
    elementsAt(round).find((near) => !!near && !pageSized(near)) ??
    hit.ownerDocument.body ??
    hit
  );
}

/**
 * What a mark at the viewport's `x`, `y` stands on so it moves with what it
 * covers: what a press names, or where that is the page's own box the content
 * nearest there, however far, in the scroller holding it (ink.ts `reachIn`,
 * for a stroke over an embed's own gap).
 */
function nearestContent(x: number, y: number): Element | null {
  const el = contentAt(x, y);
  if (!el || el !== el.ownerDocument.body) {
    return el;
  }
  const [hit] = elementsAt([[x, y]]);
  return (
    contentNearIn((hit && scrollerRound(hit)) ?? el, x, y, pageSized) ?? el
  );
}

/** The selectors of the frames `el` stands in, outermost first, each in its parent's document. */
const frameSelectors = (el: Element): string[] => framesOf(el).map(selectorOf);

/** An element's own dev source, none of its ancestors': what a pin's file:line finds it by. */
function ownSource(el: Element): Source | null {
  return sourceAt(el as DevElement, "self");
}

/** Elements whose text is never what an element shows. */
const UNSHOWN: ReadonlySet<string> = new Set(UNSHOWN_ELEMENTS);

/**
 * What an element with no words of its own reads as, in this order: the
 * name it is given (`aria-label`, an image's `alt`, `title`, a field's
 * `placeholder` and `name`), else where it leads or what it shows (`href`,
 * `src`). A picture repeated card by card is told apart by these alone.
 */
const NAMED_BY = [
  "aria-label",
  "alt",
  "title",
  "placeholder",
  "name",
  "href",
  "src",
] as const;

/** Any element given a name ({@link NAMED_BY}). */
const NAMED_ANY = NAMED_BY.map((name) => `[${name}]`).join(",");

/** The name an element is given, the first of {@link NAMED_BY} it carries, white space run together; "" for none. */
function givenName(el: Element): string {
  for (const attribute of NAMED_BY) {
    const name = el.getAttribute(attribute)?.replace(/\s+/gu, " ").trim();
    if (name) {
      return name;
    }
  }
  return "";
}

/**
 * The element's text as a pin keeps it: its words in order, white space
 * run together; with none, its name ({@link NAMED_BY}).
 */
function textOf(el: Element): string {
  return wordsOf(el) || givenName(el);
}

/** The element's words, as {@link textOf} reads them. */
function wordsOf(el: Element): string {
  return readWords(el, Number.POSITIVE_INFINITY) ?? "";
}

/**
 * The element's words ({@link wordsOf}), read no further than `most`
 * characters: null once they run longer, so a look for words of a known
 * length reads no more of a long element than those.
 */
function readWords(el: Element, most: number): string | null {
  const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let text = "";
  let parent: Node | null = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (UNSHOWN.has(node.parentElement?.localName ?? "")) {
      continue;
    }
    // Words of another element than the last are words apart.
    text += `${parent && node.parentNode !== parent ? " " : ""}${node.textContent ?? ""}`;
    parent = node.parentNode;
    if (text.length > most) {
      text = text.replace(/\s+/gu, " ").trimStart();
      // One space past `most` may yet be trimmed from the end.
      if (text.length > most + 1) {
        return null;
      }
    }
  }
  return text.replace(/\s+/gu, " ").trim();
}

/**
 * What a page's mark stands on, read from `el` as it is now: inside a frame,
 * the frames it stands in too. A mark on the page as a whole (its root or
 * body) is named by that alone and keeps none of its words, which change
 * from one state of the page to the next and say nothing of where it stands.
 */
/**
 * The hash `doc` was served with: this page's as it stands, a same-origin
 * frame's as its overlay's tag says it. On a sheet there is none: its story's
 * words change with its source, under the one host page.
 */
const documentHash = (doc: Document): string | null => {
  if (artifact.kind() === "component") {
    return null;
  }
  return doc === document
    ? pageHash || null
    : (doc.querySelector<HTMLElement>("script[data-page-hash]")?.dataset
        .pageHash ?? null);
};

/**
 * A mark kept before anchors said their document's hash: the page's now, when
 * the session has not changed the page since the mark was made, so a mark
 * moved aside for words that changed while nothing was open comes back. An
 * anchor in a frame has no such record: the page's own revisions say nothing
 * of a frame's document.
 */
function anchorToday(anchor: PageAnchor, at: string): PageAnchor {
  const { revisedAt } = artifact.meta();
  return anchor.page ||
    anchor.frames?.length ||
    artifact.kind() !== "page" ||
    !pageHash ||
    stableSelector(anchor.selector) ||
    (revisedAt && at < revisedAt)
    ? anchor
    : { ...anchor, page: pageHash };
}

/** What a person calls `el` (./spot-name.ts), kept on its anchor when it says anything. */
function nameOf(el: Element): { name?: string } {
  const name = spotName(el);
  return name ? { name } : {};
}

/**
 * `el`'s anchor; in the file viewer with where in the file it stands
 * (./file-spot.ts), at `point` on it (fractions of its box, a pin's
 * `point`) when the mark stands at one.
 */
function anchorOf(el: Element, point?: { x: number; y: number }): PageAnchor {
  const remote = embeds.anchorOf(el);
  if (remote) {
    return remote;
  }
  const { x, y, width, height } = rectOf(el);
  const frames = frameSelectors(el);
  const doc = el.ownerDocument;
  const whole = el === doc.body || el === doc.documentElement;
  const selector = whole ? el.localName : selectorOf(el);
  const hash = documentHash(doc);
  // On a sheet its frame says the view it was made in; off one, the window does.
  const onSheet = sheetChain(el);
  // The artifact the nearest frame showing one shows: the one it stands in, or the frame itself.
  const shown = [...framesOf(el), ...(isFrame(el) ? [el] : [])]
    .findLast((frame) => frame.hasAttribute(EMBED_ARTIFACT))
    ?.getAttribute(EMBED_ARTIFACT);
  return {
    ...(frames.length > 0 ? { frames } : {}),
    ...(shown ? { embed: { artifact: shown } } : {}),
    selector,
    source: sourceOf(el),
    ...(onSheet ?? { view: pageView(doc) }),
    ...(whole ? {} : { text: textOf(el) }),
    ...(whole ? {} : nameOf(el)),
    ...(hash && !stableSelector(selector) ? { page: hash } : {}),
    ...fileOf(el, point),
    box: {
      x: Math.round(x + scrollX),
      y: Math.round(y + scrollY),
      w: Math.round(width),
      h: Math.round(height),
    },
  };
}

/** Where in the viewer's file `el` at `point` stands, as an anchor keeps it; nothing outside the viewer. */
function fileOf(
  el: Element,
  point: { x: number; y: number } | undefined
): Pick<PageAnchor, "file"> {
  const file = fileSpotAt(el, point);
  return file ? { file } : {};
}

/** The same-origin frame `selector` names in `within`, by its document; null when it is not there or not of this origin. */
function frameIn(within: Document, selector: string): Document | null {
  let frame: Element | null = null;
  try {
    frame = within.querySelector(selector);
  } catch {
    return null;
  }
  return isFrame(frame) ? frameDocument(frame) : null;
}

/**
 * Whether the artifact a mark stands in or on holds its place on this page
 * and its frame has yet to come (decisions host Preview.svelte: a frame mounts
 * on its turn, as its card nears the view).
 */
function embedToCome(anchor: PageAnchor): boolean {
  const shown = anchor.embed?.artifact;
  if (!shown) {
    return false;
  }
  const named = `"${CSS.escape(shown)}"`;
  return (
    !document.querySelector(`iframe[${EMBED_ARTIFACT}=${named}]`) &&
    !!document.querySelector(`[${EMBED_PLACE}=${named}]`)
  );
}

/**
 * Whether an anchor's frames lead to one still loading: its mark is not
 * found yet, and is not gone either.
 */
function waiting(anchor: PageAnchor): boolean {
  // A mark in the viewer's file while its spots are still being laid out.
  if (!anchor.frames?.length && readFileSpot(anchor.file) && viewerLoading()) {
    return true;
  }
  const remote = embeds.find(anchor);
  if (remote) {
    return remote.state === "waiting";
  }
  if (embedToCome(anchor)) {
    return true;
  }
  let within: Document | null = document;
  for (const selector of anchor.frames ?? []) {
    let frame: Element | null = null;
    try {
      frame = within.querySelector(selector);
    } catch {
      return false;
    }
    if (!isFrame(frame)) {
      return false;
    }
    if (frameLoading(frame)) {
      return true;
    }
    within = frameDocument(frame);
    if (!within) {
      return false;
    }
  }
  return false;
}

/** The most anchors {@link locate} keeps what it found of. Our call: every pin a page may hold, and a draft. */
const FOUND_MOST = 512;

/**
 * What an anchor reads of the page (core `findAnchor`): its elements, their
 * words, their dev source, and the attributes that name them (an id, a test
 * id, a choice's, an option's, the names {@link textOf} reads, the
 * inspector's path). A style, a class or a transform written as the page
 * animates moves an element, and is read where a mark is drawn, never here.
 */
const ANCHOR_READS: MutationObserverInit = {
  attributeFilter: ["id", ...ANCHOR_IDENTITIES, ...NAMED_BY, "data-insp-path"],
  characterData: true,
  childList: true,
  subtree: true,
};

/**
 * The page's changes an anchor may read otherwise after, counted: each
 * document {@link locate} reads (the page's, each same-origin frame's) is
 * watched from its first read, the overlay's own nodes left out, and the
 * window's width counts too (a kept box read as the page's own, core
 * `pageOf`). While the count stands, what {@link locate} found stands
 * unread, so a draw the page's scroll, a resize of a box or a timer asked
 * for reads none of it again.
 */
let changesSeen = 0;
/** Whether a change wrote words alone: a text node's data, or text nodes alone put in or taken out. */
const wordsAlone = (record: MutationRecord): boolean =>
  record.type === "characterData" ||
  (record.type === "childList" &&
    ![...record.addedNodes, ...record.removedNodes].some(
      (node) => node.nodeType === Node.ELEMENT_NODE
    ));
/**
 * The page's own changes among `records`, counted ({@link changesSeen}), and
 * read for what they may make an anchor find ({@link heardChanges}).
 */
const tally = (records: MutationRecord[]) => {
  const page = records.filter(changesPage);
  if (page.length > 0) {
    changesSeen += 1;
    heardChanges(page);
  }
};
const anchorReads = new MutationObserver(tally);
const readDocs = new WeakSet<Document>();
addEventListener("resize", () => {
  changesSeen += 1;
});

/** Whether a change may change an element's computed style: anything but words, and words in a stylesheet. */
const restyles = (record: MutationRecord): boolean => {
  // Watched in this page's document alone: its elements are this window's.
  const { target } = record;
  const el = target instanceof Element ? target : target.parentElement;
  return !wordsAlone(record) || el?.localName === "style";
};
/** Lets go of the kept positions (frames.ts `positionOf`) when one of the page's own `records` may restyle it; whether one did. */
const forgetIfRestyled = (records: MutationRecord[]): boolean => {
  if (records.some((record) => changesPage(record) && restyles(record))) {
    forgetPositions();
    return true;
  }
  return false;
};
/** The page's `records` taken in: a restyle lets the kept positions go and reads the page's foot bar again ({@link tellPageFoot}). */
const restyledNow = (records: MutationRecord[]) => {
  if (forgetIfRestyled(records)) {
    tellPageFoot();
  }
};
/**
 * The page's changes that may change an element's position (frames.ts
 * `positionOf`): an attribute (a class, a style), an element or a
 * stylesheet put in or taken out. A stylesheet finishing its load, and the
 * viewport's size (a media query), change it too.
 */
const restyled = new MutationObserver(restyledNow);
restyled.observe(document, {
  attributes: true,
  characterData: true,
  childList: true,
  subtree: true,
});
addEventListener("resize", forgetPositions);
addEventListener("load", forgetPositions, { capture: true });
/** The kept positions as the page's style stands now: a write this very task taken first. */
const positionsNow = () => restyledNow(restyled.takeRecords());

/**
 * How tall the page's own foot bar stands over the viewport's foot, px: a
 * box under any of three points along the viewport's last pixel row that
 * no scroll moves (a decision page's Send, an app's tab bar), the overlay's
 * own nodes left out; 0 for none ({@link footBarOver}). Told to the host
 * (`cawco:page-foot`) as it changes, so what the host floats over the
 * page's foot (Changed since you looked, a tab's own mode capsule) stands
 * clear of it. Read in the next frame after what can change it
 * ({@link tellPageFoot}), never on a frame of a scroll.
 */
function pageFootNow(): number {
  forgetIfRestyled(restyled.takeRecords());
  const y = innerHeight - 1;
  let top = innerHeight;
  const readOff = new Set<Element>();
  for (const share of [0.25, 0.5, 0.75]) {
    for (const el of document.elementsFromPoint(innerWidth * share, y)) {
      if (ownNode(el)) {
        continue;
      }
      const foot = footBarOver(el);
      top = Math.min(top, foot.top);
      if (foot.by) {
        readOff.add(foot.by);
      }
      break;
    }
  }
  hearFootBoxes(readOff);
  return Math.max(0, Math.round(innerHeight - top));
}

/** Whether a box bottoms out on the viewport's foot and is short enough to be a bar there, not the page. */
const barAtFoot = (box: DOMRect): boolean =>
  box.bottom >= innerHeight - 1 && box.height < innerHeight / 2;

/** The boxes the foot was last read off ({@link footBarOver}'s `by`), each heard as it changes size. */
const footBoxes = new Set<Element>();
/**
 * A bar grows with nothing written to the page that tells it (a message
 * field taller by the line typed into it, a face that came): its size says
 * so. Watched anew only where the boxes are others than the last read's: a
 * box newly watched reports once, and so is read once more.
 */
const footSized = new ResizeObserver(tellPageFoot);
function hearFootBoxes(now: ReadonlySet<Element>) {
  for (const box of footBoxes) {
    if (!now.has(box)) {
      footBoxes.delete(box);
      footSized.unobserve(box);
    }
  }
  for (const box of now) {
    if (!footBoxes.has(box)) {
      footBoxes.add(box);
      footSized.observe(box);
    }
  }
}

/**
 * The top of the foot bar `el` stands in, px, else the viewport's height,
 * and the box that says so (`by`; null where none does):
 * the first fixed or sticky box round it; or, where nothing round it
 * scrolls (no scroller whose content overflows it, and the page itself
 * fits its viewport), the outermost box round it that stands on the foot as
 * a bar, as a decision page's footer does under its own scroller. A box
 * any scroll carries away is the page's content, never a bar. The room the
 * overlay keeps under the page's foot (ink.ts `keepFoot`, for what floats
 * over it) is the overlay's, never the page's height: counted, the room
 * made for what floats over the bar hid the bar from its own measure.
 */
function footBarOver(el: Element): { by: Element | null; top: number } {
  let bar: { by: Element; top: number } | null = null;
  for (let at: Element | null = el; at; at = at.parentElement) {
    const box = at.getBoundingClientRect();
    if (pinnedToView(at)) {
      return { by: at, top: barAtFoot(box) ? box.top : innerHeight };
    }
    if (scrollsContent(at) && at.scrollHeight > at.clientHeight) {
      return { by: at, top: innerHeight };
    }
    if (barAtFoot(box)) {
      bar = { by: at, top: box.top };
    }
  }
  const root = document.scrollingElement ?? document.documentElement;
  return bar && root.scrollHeight - roomUnderFoot() <= root.clientHeight
    ? bar
    : { by: bar?.by ?? null, top: innerHeight };
}
let pageFootTold = -1;
let pageFootAsked = false;
/**
 * The page's foot read and told in the next frame the window's size holds
 * in (steady-frame.ts): read on each frame of a drag, it laid the page out
 * ahead of the frame's own layout. Read only once a host has said hello,
 * or once a page with its own tools in its tab stands drawn (alone.ts): on
 * a page nothing floats over, it laid the whole page out as it mounted, for
 * no one.
 */
function tellPageFoot() {
  // No host has said hello, nor does a page with its own tools stand drawn (alone.ts): none floats anything over the page's foot to tell.
  if (pageFootAsked || !(greeted || aloneDrawn)) {
    return;
  }
  pageFootAsked = true;
  steadyFrame(() => {
    pageFootAsked = false;
    const px = pageFootNow();
    if (px !== pageFootTold) {
      pageFootTold = px;
      post("cawco:page-foot", { px });
    }
  });
}
/*
 * What can change the foot: the page's style or elements (`restyled`, above),
 * the size of the box it was read off (`footSized`), the viewport's size, a
 * load (the page's, a stylesheet's, an image's), a transition or animation
 * settling where a class change sent it, the host's hello, and a scroll's
 * end. A fixed bar stands where a scroll leaves it; a
 * sticky one sticks or comes free by where the page is scrolled, read once
 * the scroll, the page's or any scroller's, has come to rest.
 */
addEventListener("scrollend", tellPageFoot, { passive: true, capture: true });
addEventListener("resize", tellPageFoot);
addEventListener("load", tellPageFoot, { capture: true });
addEventListener("transitionend", tellPageFoot, { capture: true });
addEventListener("animationend", tellPageFoot, { capture: true });

/** The page's changes counted as they stand now, `doc` watched from here on: changes not yet delivered (a write this very task) taken first. */
function tallyNow(doc: Document) {
  if (!readDocs.has(doc)) {
    readDocs.add(doc);
    anchorReads.observe(doc, ANCHOR_READS);
  }
  tally(anchorReads.takeRecords());
}

/** The count of the page's changes as they stand now ({@link changesSeen}). */
function changesNow(doc: Document): number {
  tallyNow(doc);
  return changesSeen;
}

/**
 * What {@link locate} found for an anchor, in which document, at which count
 * of the page's changes ({@link changesSeen}); null where nothing was. One
 * that found nothing keeps the element its selector named then
 * ({@link namedBy}), and is looked for again only once a change may make it
 * find something (`stale`, {@link mayFind}).
 */
interface Kept {
  anchor: PageAnchor;
  doc: Document;
  found: AnchorFound<Element> | null;
  named: Element | null;
  seen: number;
  stale: boolean;
}
/** What each anchor found, by the anchor as kept: its frames, its selector, its words and its source. */
const foundBy = new Map<string, Kept>();
const foundKey = (anchor: PageAnchor) =>
  JSON.stringify([
    anchor.frames ?? [],
    anchor.selector,
    anchor.text ?? "",
    anchor.page ?? "",
    anchorSource(anchor) ?? "",
  ]);

/** Forgets what every anchor found: the page was drawn again in place (a morph, an HMR update), its nodes holding other parts now. */
function forgetFound() {
  foundBy.clear();
  sourcesRead = new WeakMap();
}

/** The document `anchor` stands in: down its frames from this page's; null when one is not there or not of this origin. */
function documentOf(anchor: PageAnchor): Document | null {
  let within: Document | null = document;
  for (const selector of anchor.frames ?? []) {
    within = within && frameIn(within, selector);
  }
  return within;
}

/**
 * The element `was` found, while it is still in its document and the
 * anchor's selector still names that very element: its words changed in
 * place (a live count, a clock, a status line inside a chosen card), which
 * the anchor's text test cannot tell from another element standing in its
 * place, but the same node at the same place is the mark's. A node taken
 * out, or another put where it stood, is not.
 */
function stillThere(
  anchor: PageAnchor,
  was: Kept | undefined
): AnchorFound<Element> | null {
  const el = was?.found?.el;
  if (!el?.isConnected) {
    return null;
  }
  let named: Element | null = null;
  try {
    named = el.ownerDocument.querySelector(anchor.selector);
  } catch {
    return null;
  }
  return named === el ? { by: "place", el } : null;
}

/**
 * Where a page's anchor stands now (core `findAnchor`: down its frames, then
 * file:line, then selector, then text, else the element it last found, still
 * at its place: {@link stillThere}); one that leads into a frame of another
 * origin, where its embed found it (embeds.ts). What it found stands while
 * it still answers the anchor ({@link stillFinds}): the page changing
 * elsewhere (an animation, a toast, a streamed reply) moves no mark and
 * reads nothing of the page, and only an anchor whose element left, or no
 * longer reads as it was found by, is looked for afresh. What found nothing
 * is looked for again once a change may make it find something
 * ({@link mayFind}), or the page grew to its kept box (core `pageOf`). What
 * it finds is how a pin's anchor is written again with its element's words
 * as they read now (pins.ts `reanchor`).
 */
function locate(anchor: PageAnchor): AnchorFound<Element> | null {
  const remote = embeds.find(anchor);
  if (remote) {
    return remote.state === "found" ? { by: remote.by, el: remote.el } : null;
  }
  const doc = documentOf(anchor);
  if (!doc) {
    return null;
  }
  const seen = changesNow(doc);
  const key = foundKey(anchor);
  const was = foundBy.get(key);
  if (was?.doc === doc && stands(was, seen)) {
    was.seen = seen;
    return was.found;
  }
  const found = findAnchorHere(anchor) ?? stillThere(anchor, was);
  foundBy.delete(key);
  foundBy.set(key, {
    anchor,
    doc,
    found,
    named: found ? null : namedBy(doc, anchor.selector),
    seen,
    stale: false,
  });
  if (foundBy.size > FOUND_MOST) {
    const [oldest] = foundBy.keys();
    if (oldest !== undefined) {
      foundBy.delete(oldest);
    }
  }
  return found;
}

/** Whether what `entry` found stands at the page's count of changes `seen`. */
function stands(entry: Kept, seen: number): boolean {
  const { anchor, doc, found } = entry;
  if (entry.seen === seen) {
    return found === null || found.el.isConnected;
  }
  if (found) {
    return stillFinds(anchor, found, doc);
  }
  return !(
    entry.stale ||
    (anchor.box &&
      !stableSelector(anchor.selector) &&
      pageSizedBox(doc, anchor.box))
  );
}

/** Whether words `now` hold an anchor's `text` (core `findAnchor`'s `holds`): the same, or those and more as they stream on. */
const holdsWords = (now: string, text: string): boolean =>
  now === text || (text !== "" && now.startsWith(text));

/** Whether `el` is one `selector` names; false for a selector the browser cannot read. */
function matchesSelector(el: Element, selector: string): boolean {
  try {
    return el.matches(selector);
  } catch {
    return false;
  }
}

/**
 * Whether the element `found` names still answers `anchor` by what it was
 * found by, in `doc`, read off that element alone: by its source, still
 * written at the anchor's line; by its selector, an identity it still
 * carries, or the anchor's words it still reads; by its words, those words;
 * by its place, a selector that still names it; the page, still the body. A
 * mark in the file viewer stands on a spot the viewer lays out again, and
 * is looked for afresh.
 */
function stillFinds(
  anchor: PageAnchor,
  found: AnchorFound<Element>,
  doc: Document
): boolean {
  const { by, el } = found;
  if (
    !el.isConnected ||
    el.ownerDocument !== doc ||
    (!anchor.frames?.length && readFileSpot(anchor.file))
  ) {
    return false;
  }
  const text = anchor.text?.trim() ?? "";
  switch (by) {
    case "page":
      return el === doc.body;
    case "source":
      return sourceKeyOf(el) === anchorSource(anchor);
    case "selector":
      return stableSelector(anchor.selector)
        ? matchesSelector(el, anchor.selector)
        : holdsWords(textOf(el), text);
    case "text":
      return textOf(el) === text;
    case "place":
      return matchesSelector(el, anchor.selector);
    default:
      return false;
  }
}

/** `file:line`, as a document's sources key one ({@link sourcesRead}). */
const sourceKey = (file: string, line: number) => `${file}:${line}`;

/** `el`'s own source ({@link ownSource}) by its key; null where it has none with a line. */
function sourceKeyOf(el: Element): string | null {
  const own = ownSource(el);
  return own?.file && own.line !== null ? sourceKey(own.file, own.line) : null;
}

/** The source an anchor finds its element by (core `findAnchor`: its own, with a line), by its key; null for none. */
const anchorSource = ({ source }: PageAnchor): string | null =>
  source?.file && source.line !== null && source.of === "self"
    ? sourceKey(source.file, source.line)
    : null;

/**
 * A document's elements by their own source ({@link sourceKeyOf}): what core
 * `findAnchor` asks `bySource`. Read whole once, as the first anchor asks,
 * then kept as the page's changes put elements in, take them out or write
 * their inspector's path ({@link heardChanges}), so a look costs the
 * elements one line writes, never the page's.
 */
interface SourcesRead {
  by: Map<string, Set<Element>>;
  keyOf: WeakMap<Element, string>;
}
let sourcesRead = new WeakMap<Document, SourcesRead>();

/** `root` and each element under it, the overlay's own left out. */
function eachPageElement(root: Element, visit: (el: Element) => void) {
  if (ownNode(root)) {
    return;
  }
  visit(root);
  let own: Element | null = null;
  for (const el of root.querySelectorAll("*")) {
    if (own?.contains(el)) {
      continue;
    }
    if (el.matches(OVERLAY_OWN)) {
      own = el;
      continue;
    }
    visit(el);
  }
}

/** `doc`'s sources as they stand now ({@link SourcesRead}): changes not yet delivered taken first. */
function sourcesOf(doc: Document): SourcesRead {
  tallyNow(doc);
  const held = sourcesRead.get(doc);
  if (held) {
    return held;
  }
  const read: SourcesRead = { by: new Map(), keyOf: new WeakMap() };
  sourcesRead.set(doc, read);
  for (const el of doc.body?.children ?? []) {
    eachPageElement(el, (one) => indexSource(read, one));
  }
  return read;
}

/** `el` kept under its own source now, and under no other. */
function indexSource(read: SourcesRead, el: Element) {
  const key = sourceKeyOf(el);
  const was = read.keyOf.get(el) ?? null;
  if (was === key) {
    return;
  }
  if (was !== null) {
    dropSource(read, el, was);
  }
  if (key !== null) {
    const same = read.by.get(key);
    if (same) {
      same.add(el);
    } else {
      read.by.set(key, new Set([el]));
    }
    read.keyOf.set(el, key);
  }
}

/** `el` kept under no source: taken out of the page. */
function unindexSource(read: SourcesRead, el: Element) {
  const was = read.keyOf.get(el);
  if (was !== undefined) {
    dropSource(read, el, was);
  }
}

function dropSource(read: SourcesRead, el: Element, key: string) {
  const same = read.by.get(key);
  same?.delete(el);
  if (same?.size === 0) {
    read.by.delete(key);
  }
  read.keyOf.delete(el);
}

/** `els` in the order the page holds them. */
function inPageOrder(els: Element[]): Element[] {
  return els.length < 2
    ? els
    : els.sort((a, b) =>
        // biome-ignore lint/suspicious/noBitwiseOperators: compareDocumentPosition answers a bitmask
        a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1
      );
}

/** The elements of `doc`'s body whose own source is `file` at `line`, in page order. */
function writtenAt(doc: Document, file: string, line: number): Element[] {
  const same = sourcesOf(doc).by.get(sourceKey(file, line));
  return same
    ? inPageOrder(
        [...same].filter(
          (el) => el.ownerDocument === doc && !!doc.body?.contains(el)
        )
      )
    : [];
}

/**
 * Each text node in `doc`'s body that shows words, with those words (white
 * space run together), read once per count of the page's changes: where a
 * look for an anchor's words starts ({@link readingAs}).
 */
const textsRead = new WeakMap<
  Document,
  { seen: number; texts: [Text, string][] }
>();
function textsOf(doc: Document): [Text, string][] {
  const seen = changesNow(doc);
  const held = textsRead.get(doc);
  if (held?.seen === seen) {
    return held.texts;
  }
  const texts: [Text, string][] = [];
  if (doc.body) {
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const words = UNSHOWN.has(node.parentElement?.localName ?? "")
        ? ""
        : (node.textContent ?? "").replace(/\s+/gu, " ").trim();
      if (words) {
        texts.push([node as Text, words]);
      }
    }
  }
  textsRead.set(doc, { seen, texts });
  return texts;
}

/**
 * Each element from `from` up, below the body, whose words are `text`,
 * added to `matches`. Each is read no further than `text`'s length, and
 * words only lengthen upward, so the climb ends at the first that reads
 * longer, or at one `read` already holds (another climb read it and what
 * stands over it).
 */
function wordsUp(
  from: Element | null,
  text: string,
  read: Set<Element>,
  matches: Element[]
) {
  for (
    let el = from;
    el && el !== el.ownerDocument.body;
    el = el.parentElement
  ) {
    if (read.has(el)) {
      return;
    }
    read.add(el);
    const words = readWords(el, text.length);
    if (words === null) {
      return;
    }
    if (words === text) {
      matches.push(el);
    }
  }
}

/**
 * The deepest element of `doc`'s body whose text ({@link textOf}) is
 * `text`, the first in page order where several are: its words, climbed to
 * from each text node they could start with; or, with no words, its name.
 * Reads the page's text nodes and the elements that start reading as
 * `text`, never each element's whole subtree.
 */
function readingAs(doc: Document, text: string): Element | null {
  const read = new Set<Element>();
  const matches: Element[] = [];
  for (const [node, words] of textsOf(doc)) {
    if (text.startsWith(words) && !ownNode(node)) {
      wordsUp(node.parentElement, text, read, matches);
    }
  }
  for (const el of doc.body?.querySelectorAll(NAMED_ANY) ?? []) {
    if (givenName(el) === text && !ownNode(el) && readWords(el, 0) === "") {
      matches.push(el);
    }
  }
  const ordered = inPageOrder(matches);
  return (
    ordered.find(
      (el) => !ordered.some((other) => other !== el && el.contains(other))
    ) ?? null
  );
}

/** A step of a selector of places ({@link selectorOf}): a tag and its place among its kind. */
const PLACE_STEP = /^(.+):nth-of-type\((\d+)\)$/u;

/** The first element `selector` names in `doc`; null for none, or a selector the browser cannot read. */
function firstNamed(doc: Document, selector: string): Element | null {
  try {
    return doc.querySelector(selector);
  } catch {
    return null;
  }
}

/**
 * The element `selector` names in `doc`. One {@link selectorOf} writes (the
 * body, the root or an identity, then places) is walked down from its root
 * child by child, reading the children along its path and never the
 * page's; any other is asked of `querySelector`. Null when none.
 */
function namedBy(doc: Document, selector: string): Element | null {
  const [root = "", ...steps] = selector.split(" > ");
  if (PLACE_STEP.test(root)) {
    return firstNamed(doc, selector);
  }
  let at: Element | null;
  if (root === "body") {
    at = doc.body;
  } else if (root === "html") {
    at = doc.documentElement;
  } else {
    at = firstNamed(doc, root);
  }
  for (const step of steps) {
    const place = step.match(PLACE_STEP);
    if (!place) {
      return firstNamed(doc, selector);
    }
    let left = Number(place[2]);
    let next: Element | null = null;
    for (
      let child = at?.firstElementChild ?? null;
      child && !next;
      child = child.nextElementSibling
    ) {
      if (CSS.escape(child.localName) === place[1]) {
        left -= 1;
        next = left === 0 ? child : null;
      }
    }
    at = next;
  }
  return at;
}

/**
 * What a batch of the page's changes did in one document: the elements put
 * in (each under every element it brought) or renamed (`put`), the elements
 * whose words may read otherwise now (`worded`), and whether an element was
 * put in, taken out or renamed, which may change what a selector of places
 * names (`shaped`).
 */
interface Changed {
  put: Element[];
  shaped: boolean;
  worded: Element[];
}

/** `record` read into `changed`, and into `sources` where the document keeps them. */
function noteChange(
  record: MutationRecord,
  changed: Changed,
  sources: SourcesRead | undefined
) {
  const { target } = record;
  if (record.type === "attributes") {
    const el = target as Element;
    changed.put.push(el);
    changed.shaped = true;
    if (sources) {
      indexSource(sources, el);
    }
    return;
  }
  if (record.type === "characterData") {
    if (target.parentElement) {
      changed.worded.push(target.parentElement);
    }
    return;
  }
  if (target.nodeType === Node.ELEMENT_NODE) {
    changed.worded.push(target as Element);
  }
  for (const node of record.removedNodes) {
    if (node.nodeType === Node.ELEMENT_NODE) {
      changed.shaped = true;
      if (sources) {
        unindexSource(sources, node as Element);
        for (const el of (node as Element).querySelectorAll("*")) {
          unindexSource(sources, el);
        }
      }
    }
  }
  for (const node of record.addedNodes) {
    if (node.nodeType === Node.ELEMENT_NODE) {
      changed.shaped = true;
      eachPageElement(node as Element, (el) => {
        changed.put.push(el);
        if (sources) {
          indexSource(sources, el);
        }
      });
    }
  }
}

/**
 * The page's changes `records` taken in (each record in the order it was
 * made): the elements they put in or take out kept in each document's
 * sources ({@link sourcesRead}), and each anchor that found nothing marked
 * to be looked for again where they may make it find something
 * ({@link mayFind}). Reads the elements the records name and those over
 * them, never the page's.
 */
function heardChanges(records: MutationRecord[]) {
  const unfound = [...foundBy.values()].filter(
    (entry) => entry.found === null && !entry.stale
  );
  const byDoc = new Map<Document, Changed>();
  for (const record of records) {
    const doc = record.target.ownerDocument ?? (record.target as Document);
    const sources = sourcesRead.get(doc);
    if (!(sources || unfound.some((entry) => entry.doc === doc))) {
      continue;
    }
    let changed = byDoc.get(doc);
    if (!changed) {
      changed = { put: [], shaped: false, worded: [] };
      byDoc.set(doc, changed);
    }
    noteChange(record, changed, sources);
  }
  for (const entry of unfound) {
    const changed = byDoc.get(entry.doc);
    if (changed && mayFind(entry, changed)) {
      entry.stale = true;
    }
  }
}

/**
 * Whether `changed` may make an anchor that found nothing find something
 * (core `findAnchor`'s parts, each read off what changed alone): an element
 * put in or renamed that its source, its selector or its name names; the
 * element its selector names changing, or that element's words; an
 * element whose words changed or came, or one over it, reading its words.
 * A mark in the file viewer is looked for after any change, as the viewer
 * lays its spots out.
 */
function mayFind(entry: Kept, changed: Changed): boolean {
  const { anchor, doc } = entry;
  const namedThen = entry.named;
  if (!anchor.frames?.length && readFileSpot(anchor.file)) {
    return true;
  }
  const text = anchor.text?.trim() ?? "";
  const source = anchorSource(anchor);
  if (
    changed.put.some(
      (el) =>
        (source !== null && sourceKeyOf(el) === source) ||
        matchesSelector(el, anchor.selector) ||
        (text !== "" && givenName(el) === text)
    ) ||
    (namedThen && changed.worded.some((el) => namedThen.contains(el))) ||
    (changed.shaped && namedBy(doc, anchor.selector) !== namedThen)
  ) {
    return true;
  }
  if (text === "") {
    return false;
  }
  const read = new Set<Element>();
  const matches: Element[] = [];
  for (const el of [...changed.worded, ...changed.put]) {
    wordsUp(el, text, read, matches);
    if (matches.length > 0) {
      return true;
    }
  }
  return false;
}

/** {@link locate} in this page and its same-origin frames: core `findAnchor` alone, over the elements its source names ({@link writtenAt}) and those that read its words ({@link readingAs}). */
function findAnchorHere(anchor: PageAnchor): AnchorFound<Element> | null {
  // A mark in the viewer's file stands on its spot there: a PDF's page, a
  // text's line, the image, the file as a whole.
  const inFile = anchor.frames?.length ? null : readFileSpot(anchor.file);
  const spot = inFile && inViewer() ? spotElement(inFile) : null;
  if (spot) {
    return { by: "selector", el: spot };
  }
  return findAnchor<Element, Document>(anchor, {
    top: document,
    frame: frameIn,
    page: (within) => within.body,
    pageSized: pageSizedBox,
    samePage: ({ page }, within) => !!page && page === documentHash(within),
    content: isContent,
    bySource: writtenAt,
    bySelector: firstNamed,
    textOf,
    byText: readingAs,
  });
}

/** `el` as a pin names it: its box in the top viewport and page, its styles, and the address of the document it is in. */
function describe(el: Element): PinnedElement {
  const remote = embeds.describe(el);
  if (remote) {
    return remote;
  }
  const { x, y, width, height } = rectOf(el);
  const computed = (el.ownerDocument.defaultView ?? window).getComputedStyle(
    el
  );
  const styles = Object.fromEntries(
    [
      "color",
      "backgroundColor",
      "fontFamily",
      "fontSize",
      "fontWeight",
      "lineHeight",
      "display",
      "position",
      "padding",
      "margin",
      "borderRadius",
    ].map((key) => [key, computed[key as keyof CSSStyleDeclaration]])
  ) as PreviewElement["styles"];
  return {
    selector: selectorOf(el),
    tag: el.localName,
    id: el.id,
    classes: [...el.classList],
    text: textOf(el),
    rect: { x, y, width, height },
    page: { x: x + scrollX, y: y + scrollY },
    styles,
    source: sourceOf(el),
    url: el.ownerDocument.location.href,
  };
}

/**
 * The pixels of the page's thumbnail (the pane's `cawco:capture`, drawn in
 * its tool row at 90 by 64): a few times that at a phone's density. Our call.
 */
const THUMB_AREA = 200_000;

/** After the page changes, how long it settles before it is drawn again: the pane's own wait (PreviewPane `CAPTURE_AFTER_MS`). */
const THUMB_SETTLE_MS = 1000;

/**
 * The viewport's picture once the page has drawn something of its own: a
 * crop of its bare ground is none (picture.ts), so it is drawn again each
 * time the page changes and settles. An app behind a port is still
 * starting when the overlay, in its head, says ready, so the wait lasts
 * while the page shows life (core bounded.ts `readWhileLive`): each
 * mutation record outside the overlay, each resource it finishes
 * (`PerformanceObserver`). A page that stood a quiet spell with only its
 * ground is drawn as it stands. Null when it never drew, or when a part's
 * failure was heard (`failedYet`).
 */
async function pageDrawn(
  heard: (message: string) => void,
  failedYet: () => boolean
): Promise<string | null> {
  const draw = () =>
    cropPicture(
      { x: scrollX, y: scrollY, w: innerWidth, h: innerHeight },
      heard,
      { area: THUMB_AREA, thumbnail: true }
    );
  const read = await readWhileLive(async (signal, alive) => {
    const ours = document.querySelector("cawco-overlay");
    // The next change waited on, told at each sign of the page's life.
    let changed: (() => void) | undefined;
    const moved = () => {
      alive();
      changed?.();
    };
    const seen = new MutationObserver((records) => {
      if (records.some((record) => !ours?.contains(record.target))) {
        moved();
      }
    });
    seen.observe(document.documentElement, {
      attributes: true,
      characterData: true,
      childList: true,
      subtree: true,
    });
    const loads = new PerformanceObserver(moved);
    loads.observe({ type: "resource" });
    try {
      for (;;) {
        const png = await draw();
        if (png || failedYet() || signal.aborted) {
          return png;
        }
        await new Promise<void>((next) => {
          changed = next;
          signal.addEventListener("abort", () => next(), { once: true });
        });
        changed = undefined;
        await new Promise((settle) => setTimeout(settle, THUMB_SETTLE_MS));
      }
    } finally {
      seen.disconnect();
      loads.disconnect();
    }
  });
  return read.kind === "answered" ? read.value : await draw();
}

/**
 * The page's thumbnail: what stands in its viewport now, drawn by the crop
 * (picture.ts), so its work is what is on screen, never the whole document
 * (a whole tall page drawn once was 1.8 s of the dashboard's own thread,
 * the frame sharing its process).
 *
 * `png` is drawn in `scheme`, the one the page shows. A page that draws in
 * the host's theme says it is not `single`: the hub draws it in the other
 * scheme in its own machine's browser (hub artifacts `keepThumbnail`), so
 * this page is never copied to draw it. A preview keeps its own scheme, and
 * its one picture stands for both.
 */
async function thumbnail(): Promise<{
  error?: string;
  png: string | null;
  scheme: Scheme;
  single: boolean;
}> {
  // A part left undrawn is said only when no picture came at all.
  let error: string | undefined;
  const heard = (message: string) => {
    error ??= message;
  };
  const png = await pageDrawn(heard, () => error !== undefined);
  const shown = themesWithHost() ? hostTheme : null;
  return {
    png,
    scheme:
      shown ??
      (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"),
    single: !!png && !shown,
    // A page that drew nothing but its ground is said by no picture alone.
    ...(png || error === undefined ? {} : { error }),
  };
}

/** The page's root's tag in Comment mode: the word the design and the commenting page use. */
const WHOLE_PAGE = "Whole page";

/** Whether `el` draws words of its own: a text node of its own that says something, not only its children's. */
const drawsWords = (el: Element): boolean =>
  [...el.childNodes].some(
    (node) => node.nodeType === Node.TEXT_NODE && !!node.textContent?.trim()
  );

/** Whether `el` is content however big it stands: it draws words, it is a frame, an embed named it, or it is a spot of the file viewer's (an image as big as the page is the image). */
const isContent = (el: Element): boolean =>
  drawsWords(el) || isFrame(el) || !!embeds.read(el) || spotOf(el) === el;

/**
 * What the hover label says of `el` (the page's root: {@link WHOLE_PAGE}):
 * a canvas's story frame by its story ("Story On"); else its tag, id, first
 * class, its own words when it draws some (two buttons one line writes read
 * apart), and dev source; a frame of another origin, which cannot be read
 * into, by its origin.
 */
function labelOf(el: Element): string {
  const standIn = embeds.read(el);
  if (standIn) {
    return standIn.remote.label;
  }
  const doc = el.ownerDocument;
  if (el === doc.body || el === doc.documentElement) {
    return WHOLE_PAGE;
  }
  const story = el.getAttribute("data-cawco-story");
  if (story) {
    return `Story ${story}`;
  }
  const named = `${el.localName}${el.id ? `#${el.id}` : ""}${el.classList.length ? `.${el.classList[0]}` : ""}`;
  if (isFrame(el) && !frameDocument(el)) {
    return `${named} — ${frameOrigin(el)}`;
  }
  const words = drawsWords(el) ? wordsOf(el) : "";
  const quoted = words ? ` "${quote(words)}"` : "";
  const source = sourceOf(el);
  return `${named}${quoted}${source?.file ? ` — ${source.file}:${source.line ?? "?"}` : ""}`;
}

/** The element under the pointer in Comment mode, drawn at rest unless a chosen one stands ({@link paint}); none clears it. */
function hover(el: Element | null) {
  const next = el?.isConnected ? el : null;
  // The same element under a pointer that moved on it: drawn as it stands.
  if (next === hovered) {
    return;
  }
  hovered = next;
  paint();
}

/** The pointer's latest place asked of: an embed's answer for an earlier one is let go. */
let pointing = 0;

/**
 * What the pointer at the viewport's `x`, `y` names, then `then` with it:
 * `el`, what this page has there (`contentAt`), at once; over a frame whose
 * embed answers (embeds.ts), its element there as the embed names it, once
 * it has.
 */
function pointed(
  el: Element | null,
  x: number,
  y: number,
  then: (named: Element | null) => void
) {
  pointing += 1;
  const mine = pointing;
  if (!embeds.bridged(el)) {
    then(el);
    return;
  }
  embeds.at(el, x, y).then((inside) => {
    if (inside && mine === pointing) {
      then(inside);
    }
  });
}

/** Where the pointer last moved in Comment mode, viewport px, while a frame to look there is asked for. */
let pointerAt: { x: number; y: number } | null = null;

/**
 * What the pointer rests on in Comment mode, looked for once a frame at
 * its latest place ({@link pointerAt}): the hit test and the outline's
 * reads take the layout the frame has, and moves between two frames are
 * one look. Looked for in each move, every move laid the page out and
 * computed its style again, the outline's writes of the last one between.
 */
function lookWherePointed() {
  const at = pointerAt;
  pointerAt = null;
  if (!(at && commenting())) {
    return;
  }
  const el = contentAt(at.x, at.y);
  // Over an option's pick a press picks, so nothing stands to be pinned there.
  const picking = !!el && !!optionOf(el);
  layer.classList.toggle("picking", picking);
  if (picking) {
    pointing += 1;
    hover(null);
    return;
  }
  // Over an embed, nothing of this page's stands while its answer comes:
  // the target its last answer named stays, or none.
  if (embeds.bridged(el) && !(hovered && embeds.read(hovered)?.frame === el)) {
    hover(null);
  }
  pointed(el, at.x, at.y, (found) => {
    if (commenting()) {
      hover(found);
    }
  });
}

window.addEventListener(
  "mousemove",
  (event) => {
    if (!commenting()) {
      return;
    }
    if (!pointerAt) {
      requestAnimationFrame(lookWherePointed);
    }
    pointerAt = { x: event.clientX, y: event.clientY };
  },
  true
);

let touchCaptured = false;
/** When the press under way began (its pointerdown's time stamp): a touch held past `--duration-slow` pins. */
let pressBegan = 0;

/** How long a touch rests before it pins what it rests on rather than pressing it (`--duration-slow`). */
const pressHold = (): number =>
  Number.parseFloat(
    getComputedStyle(host).getPropertyValue("--duration-slow")
  ) || 0;

/**
 * A tap in Comment mode: a comment's composer opened where it landed, or the
 * moved pin being placed again. A tap on an option's pick picks, as it does
 * out of Comment mode; a touch `held` on it pins it.
 */
function commentAt(clientX: number, clientY: number, held = false) {
  // A tap on a pin's own pill opens that pin, as it does out of Comment mode.
  const pill = pinUnder(clientX, clientY);
  if (pill) {
    pins.open(pill);
    return;
  }
  const at = contentAt(clientX, clientY);
  const option = !held && at && optionOf(at);
  if (option) {
    pick(option);
    return;
  }
  pointed(at, clientX, clientY, (el) => {
    if (commenting()) {
      pressedOn(el, clientX, clientY);
    }
  });
}

/** A Comment-mode tap named `el`: its composer opened there, or the moved pin placed again on it. */
function pressedOn(el: Element | null, clientX: number, clientY: number) {
  if (!(el && artifact.keeps())) {
    return;
  }
  if (placing) {
    const id = placing;
    pins.placeAgain(id, el, clientX, clientY);
    placing = null;
    // Drawn once its pill stands: the next frame.
    requestAnimationFrame(() => pinPicture(id));
    return;
  }
  // In the app (until tsk-59): the pin written now, its card the app's.
  if (appCommenting()) {
    const id = pins.commentAt(el, clientX, clientY);
    requestAnimationFrame(() => pinPicture(id));
    return;
  }
  startDraft(el, clientX, clientY);
}

/** The most of an element's ancestors its composer's target chip offers, before the whole page. Our call. */
const CHAIN_MOST = 5;

/**
 * What a press on `el` may stand on, innermost first: `el`, its ancestors
 * that draw a box of their own (a wrapper exactly as big as what it holds
 * says nothing new), at most {@link CHAIN_MOST}, then the page as a whole.
 * In an embed of another origin, what holds `el` there as its embed read it
 * (embeds.ts), then its frame and what holds that here.
 */
function chainOf(el: Element): Element[] {
  const standIn = embeds.read(el);
  if (standIn) {
    const outer = chainOf(standIn.frame);
    return [
      ...[el, ...standIn.chain, ...outer.slice(0, -1)].slice(0, CHAIN_MOST + 1),
      ...outer.slice(-1),
    ];
  }
  const doc = el.ownerDocument;
  const root = doc.body ?? doc.documentElement;
  if (el === root || el === doc.documentElement) {
    return [root];
  }
  const chain: Element[] = [el];
  let last = rectOf(el);
  for (
    let at = el.parentElement;
    at &&
    at !== root &&
    at !== doc.documentElement &&
    chain.length <= CHAIN_MOST;
    at = at.parentElement
  ) {
    const box = rectOf(at);
    const same =
      Math.abs(box.width - last.width) < 1 &&
      Math.abs(box.height - last.height) < 1;
    if (!(same || pageSized(at))) {
      chain.push(at);
      last = box;
    }
  }
  chain.push(root);
  return chain;
}

/** What the host names a target by: its anchor and its element, as a pin would hold them. */
const named = (el: Element) => ({
  anchor: anchorOf(el),
  elements: [describe(el)],
});

/** The composer's word to the host: what the comment stands on, its chain, the one chosen, and how it was opened. */
function tellDraft() {
  if (!drafting) {
    return;
  }
  const { ink: inked } = drafting;
  const point = draftTarget()?.point;
  post("cawco:compose", {
    via: "pointer",
    chosen: drafting.chosen,
    chain: inked
      ? [{ anchor: inked.anchor, elements: inked.elements, ink: true }]
      : drafting.named,
    // What the host keeps to bring it back after a reload.
    ...(point ? { point } : {}),
    ...(inked ? { inkId: inked.id } : {}),
  });
}

/** The parked draft's pill pressed: its composer opens again with what it held. */
function reopenDraft() {
  if (!drafting?.parked) {
    return;
  }
  drafting.parked = false;
  tellDraft();
  pins.draft(draftTarget());
  paint();
}

/**
 * A draft the host kept across a reload (`cawco:compose-restore`): its
 * target found again by its anchor, at the point it stood on, parked or
 * with its composer open.
 */
function restoreDraft(message: HostMessage) {
  const target = message.target as {
    anchor?: unknown;
    elements?: unknown;
    inkId?: unknown;
    point?: { x?: unknown; y?: unknown };
  } | null;
  const anchor = target?.anchor as PageAnchor | undefined;
  if (!(anchor && typeof anchor.selector === "string" && artifact.keeps())) {
    return;
  }
  const el = locate(anchor)?.el ?? null;
  if (!el) {
    return;
  }
  const parked = message.parked === true;
  const group =
    typeof target?.inkId === "string"
      ? (artifact.doc().getMap("ink") as DocMap<InkGroup>).get(target.inkId)
      : undefined;
  const r = el.getBoundingClientRect();
  const fx = Number(target?.point?.x);
  const fy = Number(target?.point?.y);
  const chain = group ? [el] : chainOf(el);
  drafting = {
    chain,
    named: group ? [] : chain.map(named),
    chosen: 0,
    x: r.left + (Number.isFinite(fx) ? fx : 0.5) * r.width,
    y: r.top + (Number.isFinite(fy) ? fy : 0.5) * r.height,
    parked,
    ...(Number.isFinite(fx) && Number.isFinite(fy)
      ? { point: { x: fx, y: fy } }
      : {}),
    ...(group
      ? {
          ink: {
            anchor: group.anchor as PageAnchor,
            elements: Array.isArray(target?.elements)
              ? (target.elements as PinnedElement[])
              : [],
            id: group.id,
          },
        }
      : {}),
  };
  if (!parked) {
    tellDraft();
  }
  pins.draft(draftTarget());
  paint();
}

/**
 * The chosen element of the comment being written, as the page holds it
 * now: its own while it stands in the page; once the page has drawn it
 * again (a panel rebuilt, a list re-rendered), the one its anchor, read at
 * the press, finds now, which takes its place; null while none stands there.
 */
function draftEl(): Element | null {
  const el = drafting?.chain[drafting.chosen];
  if (!(drafting && el)) {
    return null;
  }
  if (el.isConnected || drafting.ink) {
    return el;
  }
  const atPress = drafting.named[drafting.chosen];
  const found = atPress ? (locate(atPress.anchor)?.el ?? null) : null;
  if (found) {
    drafting.chain[drafting.chosen] = found;
  }
  return found;
}

/** The chosen target of the comment being written, as pins.ts draws its hollow pill. */
function draftTarget(): DraftTarget | null {
  const el = draftEl();
  if (!(drafting && el)) {
    return null;
  }
  const parked = drafting.parked ? { parked: true } : {};
  if (drafting.ink) {
    return { el, ink: drafting.ink.id, ...parked };
  }
  const root = el === el.ownerDocument.body;
  const point =
    drafting.point && drafting.chosen === 0
      ? drafting.point
      : pins.pointOn(el, drafting.x, drafting.y);
  return root ? { el, ...parked } : { el, point, ...parked };
}

/**
 * A press chose `el` at the viewport's `x`, `y`: its composer opens in the
 * host and its hollow pill stands where the press landed. Nothing is
 * written. A comment already being written gives way to this one.
 *
 * The host hears the draft before its pill is drawn: drawing it tells the
 * host where it stands (pins.ts `tell`, `cawco:compose-at`), which the host
 * keeps only for a composer it has, so told first, the pill's place came
 * before the composer and was dropped, and the composer stood at the
 * well's corner, never beside its pill, until the page scrolled.
 */
function startDraft(el: Element, x: number, y: number) {
  const chain = chainOf(el);
  drafting = {
    chain,
    named: chain.map(named),
    chosen: 0,
    x,
    y,
    // Where on it the press landed, kept as its fractions: the pill stays there as the page scrolls or draws it again.
    ...(el === el.ownerDocument.body ? {} : { point: pins.pointOn(el, x, y) }),
  };
  tellDraft();
  pins.draft(draftTarget());
  paint();
}

/** The radial's Comment on an ink group: its composer opens on the ink. */
function composeInk(target: DraftTarget, elements: PinnedElement[] | string[]) {
  const group = target.ink
    ? (artifact.doc().getMap("ink") as DocMap<InkGroup>).get(target.ink)
    : undefined;
  if (!(group && artifact.keeps())) {
    return;
  }
  drafting = {
    chain: [target.el],
    named: [],
    chosen: 0,
    x: 0,
    y: 0,
    ink: { anchor: group.anchor as PageAnchor, elements, id: group.id },
  };
  // The draft first, then its pill's place (`startDraft`).
  tellDraft();
  pins.draft(draftTarget());
  paint();
}

/** The comment being written is let go: its pill and its outline with it. */
function endDraft() {
  if (!drafting) {
    return;
  }
  drafting = null;
  pins.draft(null);
  paint();
}

/**
 * What the comment being written stands on as it is written: its element
 * as the page holds it now ({@link draftEl}), read afresh; while the page
 * holds none (drawing it again), as it was read at the press, which its
 * pin's anchor finds once it is back. An ink group's Comment stands on its
 * ink.
 */
function draftWritten(
  at: NonNullable<typeof drafting>,
  atPress: ReturnType<typeof named> | undefined
): CommentTarget | null {
  if (at.ink) {
    return { anchor: at.ink.anchor, elements: at.ink.elements, ink: at.ink.id };
  }
  const point = at.chosen === 0 ? at.point : undefined;
  const el = draftEl();
  if (el) {
    const on =
      el === el.ownerDocument.body
        ? undefined
        : (point ?? pins.pointOn(el, at.x, at.y));
    return {
      anchor: anchorOf(el, on),
      elements: [describe(el)],
      ...(on ? { point: on } : {}),
    };
  }
  return atPress ? { ...atPress, ...(point ? { point } : {}) } : null;
}

/**
 * The host's words for the comment being written (`cawco:comment`): its pin
 * and first entry in one write (core `commentOn`), answered as
 * `cawco:comment-result` with the pin, or the refusal's sentence, the
 * comment still standing to try again.
 */
async function writeDraft(message: HostMessage) {
  const said = {
    text: typeof message.text === "string" ? message.text : "",
    attachments: Array.isArray(message.attachments)
      ? (message.attachments as CommentAttachment[])
      : [],
    // Held to send with the others (core `ThreadEntry.held`).
    held: message.held === true,
  };
  const at = drafting;
  const target = at && draftWritten(at, at.named[at.chosen]);
  if (!(at && target)) {
    post("cawco:comment-result", {
      ok: false,
      error:
        "This comment's place is gone from the page, so it wasn't kept. Click the page again.",
    });
    return;
  }
  if (!artifact.keeps()) {
    post("cawco:comment-result", { ok: false, error: NO_ARTIFACT });
    return;
  }
  await artifact.whenKnown();
  // Its title is what it stands on now: a later revision's words are what changed there, never its name.
  const pin = commentOn(
    artifact.doc(),
    { ...target, title: pinName(target as unknown as Pin) },
    said
  );
  if (typeof pin === "string") {
    post("cawco:comment-result", { ok: false, error: pin });
    return;
  }
  if (drafting === at) {
    endDraft();
  }
  post("cawco:comment-result", { ok: true, pin });
  // Drawn once its pill stands: the next frame.
  requestAnimationFrame(() => pinPicture(pin.id));
}

/*
 * A press on the page, out of Comment mode, tells the host (`cawco:press`):
 * a press outside the open pin's card closes it, and the page is a frame of
 * its own origin and process, whose presses the host's document never hears.
 * One on a pin's disc opens that pin instead, and the overlay's own chrome
 * (the ink's icon and menu) is the overlay's. A Comment-mode tap opens a pin
 * of its own (`cawco:pin-open`), which closes the last one's card.
 */
window.addEventListener(
  "pointerdown",
  (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (
      commenting() ||
      target?.closest("[data-pin-id], cawco-overlay") ||
      !artifact.keeps()
    ) {
      return;
    }
    post("cawco:press");
  },
  { capture: true, passive: true }
);

/** A press on the overlay's own chrome (the ink's icon and menu), never the layer over the page: its own. */
const onChrome = (event: Event) => {
  const path = event.composedPath();
  return path[0] !== layer && path.includes(host);
};

/** A press on the comment tools a page's own tab draws (alone.ts): theirs in every mode. */
const onTools = (event: Event) =>
  !!aloneTools && event.composedPath().includes(aloneTools.root);

/** Whether the overlay takes this press from the page: every one in Comment and Draw, but a pen's, its own chrome's and its tools'. */
const taken = (event: Event) =>
  modeNow !== "interact" &&
  !(event instanceof PointerEvent && event.pointerType === "pen") &&
  !(modeNow === "draw" && onChrome(event)) &&
  !onTools(event);

// In Comment and Draw the whole press belongs to the overlay: a
// document-level outside-click handler in the app must not dismiss the thing
// being pointed at on pointerdown, before the click that would pin it
// arrives. In Draw, a press the ink did not take (a disc's, a second finger)
// is the page's no more than a stroke is; one on a pin's disc opens it.
for (const type of [
  "pointerdown",
  "pointermove",
  "pointerup",
  "mousemove",
  "mousedown",
  "mouseup",
  "auxclick",
  "contextmenu",
  "touchstart",
  "touchend",
] as const) {
  window.addEventListener(
    type,
    (event) => {
      // A pen draws, in Comment mode too: only a finger or a mouse pins.
      if (taken(event)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (modeNow === "draw") {
          const disc =
            event.type === "pointerdown" &&
            pinUnder(
              (event as PointerEvent).clientX,
              (event as PointerEvent).clientY
            );
          if (disc) {
            pins.open(disc);
          }
        } else if (event.type === "pointerdown") {
          touchCaptured = false;
          pressBegan = event.timeStamp;
        } else if (event.type === "touchend" && event.isTrusted) {
          const [touch] = (event as TouchEvent).changedTouches;
          if (touch) {
            // Compatibility clicks belong to this same, already captured press.
            touchCaptured = true;
            commentAt(
              touch.clientX,
              touch.clientY,
              event.timeStamp - pressBegan >= pressHold()
            );
          }
        }
      }
    },
    { capture: true, passive: false }
  );
}

window.addEventListener(
  "click",
  (event) => {
    if (!taken(event)) {
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    // A press of the person's own (a scripted click is never trusted): it may pick.
    if (commenting() && !touchCaptured && event.isTrusted) {
      commentAt(event.clientX, event.clientY);
    }
  },
  true
);

/*
 * A drag let go over the page is the page's in Interact, where its own file
 * drops and picker take what the person hands it (references/page-store.md
 * of the design-graph skill), and the overlay's in Comment and Draw, as a
 * press is: the page never hears it, and the drop finds no target (effect
 * "none"), so the browser's own default for a file let go on a page, which
 * opens it in the frame, never runs either.
 */
for (const type of ["dragenter", "dragover", "drop"] as const) {
  window.addEventListener(
    type,
    (event) => {
      if (modeNow === "interact") {
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = "none";
      }
    },
    { capture: true, passive: false }
  );
}

/**
 * The page's own controls: Enter on one presses it (a card's Clear, its
 * Continue, Change), and is never the pane's Enter, which opens the focused
 * pin's thread; the pane's own rule for its controls (PreviewPane
 * `PANE_CONTROL`). Enter on a card's Clear opened the newest comment's
 * thread over the page (decision-unpick, 390).
 */
const PAGE_CONTROL =
  "a[href], button, input, select, textarea, summary, [contenteditable], [role=button], [role=checkbox], [role=link], [role=menuitem], [role=option], [role=radio], [role=switch], [role=tab]";

/**
 * Esc pressed in the page that the page left unhandled is the host's
 * (`cawco:key`), from a field too: with the focus in this frame the host's
 * document hears no key, so its open layers (a design graph's popover over
 * its stage, which bits-ui closes from the host's document) and the pane's
 * own (its split) would stand. The page has the first claim, as on the
 * shell's combos (`leftToShell`, below, whose note says why a listener
 * added here runs last): one it handled (`defaultPrevented`, its own
 * popover closed) or whose propagation it stopped stays its own. A key a
 * script dispatched (a story's play on the stage) is never the person's.
 */
let escapePress: KeyboardEvent | null = null;

function escapeLeft(event: KeyboardEvent) {
  window.removeEventListener("keydown", escapeLeft);
  if (event !== escapePress) {
    return;
  }
  escapePress = null;
  if (!event.defaultPrevented) {
    post("cawco:key", { key: "Escape" });
  }
}

function escapeToHost(event: KeyboardEvent) {
  window.removeEventListener("keydown", escapeLeft);
  escapePress = null;
  if (
    !event.isTrusted ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    !artifact.keeps() ||
    artifact.kind() === "canvas"
  ) {
    return;
  }
  escapePress = event;
  window.addEventListener("keydown", escapeLeft);
}

/** Whether `target` takes typing: the page's own keys stay its own there. */
const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

window.addEventListener(
  "keydown",
  (event) => {
    // A composer or a thread stands: Esc is the host's to unwind (composer,
    // then thread, then the mode), wherever the keyboard is.
    if (event.key === "Escape" && composing()) {
      event.preventDefault();
      event.stopImmediatePropagation();
      post("cawco:key", { key: "Escape" });
      return;
    }
    if (modeNow !== "interact" && event.key === "Escape") {
      event.preventDefault();
      event.stopImmediatePropagation();
      mode("interact");
      post("cawco:escape");
      return;
    }
    if (event.key === "Escape") {
      escapeToHost(event);
      return;
    }
    const letter = event.key.length === 1 ? event.key.toLowerCase() : null;
    // ⇧C (Figma's hide/show comments) goes as `C`; every other letter as itself.
    const key = letter === "c" && event.shiftKey ? "C" : (letter ?? event.key);
    if (
      !paneKeyOf(key) ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      typing(event.target) ||
      (key === "Enter" &&
        event.target instanceof Element &&
        !!event.target.closest(PAGE_CONTROL)) ||
      !artifact.keeps() ||
      artifact.kind() === "canvas"
    ) {
      return;
    }
    post("cawco:key", { key });
  },
  true
);

/*
 * The shell's own combos (core `SHELL_SHORTCUTS`: ⌘K Jump, ⌘⇧N, ⌘\ and
 * ⌘⇧\), pressed while the page has the keyboard. The page has the first
 * claim on every key; the shell takes only a combo the page left unhandled.
 * That is decided at the very end of the event's dispatch, after every
 * listener the page has: the capture listener here (the first thing on the
 * window to hear it) puts `leftToShell` at the end of the window's own
 * bubbling listeners, which run last. "Let listeners be a clone of event's
 * currentTarget attribute value's event listener list. This avoids event
 * listeners added after this point from being run." (DOM Standard, invoke,
 * https://dom.spec.whatwg.org/#concept-event-listener-invoke): the window's
 * bubbling list is cloned when that phase starts, after this capture, so
 * the listener added here is in it, last. Unhandled (not
 * `defaultPrevented`), the overlay takes it: it prevents the default there
 * and then, so the browser's own Ctrl+K (Chrome's "Search from anywhere on
 * the page") does not run beside Jump, and tells the host. A page that
 * handles the combo keeps it: one that prevents its default, stops its
 * propagation (`leftToShell` never runs), or adds a bubbling listener of
 * its own on the window in this same dispatch. A text field in the page is
 * no exception: what the page does with the combo decides, as anywhere in
 * it. The one exception is a ⌃ combo in a field on Apple's systems, which
 * is the text system's own key there (⌃K deletes to the line's end, with
 * no listener to prevent it); ⌘ is the shell's in that field.
 */
let shortcutPress: KeyboardEvent | null = null;

/** Apple's systems, where ⌃ letters in a field are text keys and ⌘ is the command key. */
const APPLE = /Mac|iPhone|iPad/u.test(navigator.platform);

/** Whether `event` is a field's own text key rather than a shell combo. */
const fieldKeeps = (event: KeyboardEvent): boolean =>
  APPLE && event.ctrlKey && !event.metaKey && typing(event.target);

function leftToShell(event: KeyboardEvent) {
  window.removeEventListener("keydown", leftToShell);
  if (event !== shortcutPress) {
    return;
  }
  shortcutPress = null;
  const name = shellShortcutOf(event);
  if (!name || event.defaultPrevented) {
    return;
  }
  event.preventDefault();
  post("cawco:shortcut", { name });
}

window.addEventListener(
  "keydown",
  (event) => {
    window.removeEventListener("keydown", leftToShell);
    shortcutPress = null;
    if (!shellShortcutOf(event) || fieldKeeps(event)) {
      return;
    }
    shortcutPress = event;
    window.addEventListener("keydown", leftToShell);
  },
  true
);

/**
 * Each mark's picture (picture.ts), by the mark's id: drawn once, when the
 * mark is made, and again only when what it shows moved or grew (its look).
 */
const shots = new Map<string, { look: string; png: Promise<string | null> }>();

/** Mark `id`'s picture, cropped to `box`; the one already drawn while its `look` is the same. */
function shot(
  id: string,
  look: string,
  box: Box,
  el: Element | null = null
): Promise<string | null> {
  const had = shots.get(id);
  if (had?.look === look) {
    return had.png;
  }
  // A part left undrawn is said only when no picture came at all, as the
  // thumbnail's is: a picture short of one part still shows the mark, and
  // the panel holds what this page says as a failure until it is reloaded.
  let error: string | undefined;
  const undrawn = (message: string) => {
    error ??= message;
  };
  // A mark on an embed of another origin is drawn there, by its own overlay:
  // this page cannot draw what a frame of another origin shows.
  const png = (
    el && embeds.read(el)
      ? embeds.picture(el, box, undrawn)
      : cropPicture(box, undrawn)
  ).then((drawn) => {
    if (!drawn && error !== undefined) {
      post("cawco:error", { message: error });
    }
    return drawn;
  });
  shots.set(id, { look, png });
  return png;
}

/** A stroke group's picture: the page round its ink, as the ink layer placed it. */
function groupPicture(id: string): Promise<string | null> {
  const box = ink.groupBox(id);
  return box
    ? shot(id, JSON.stringify(box), padded(box))
    : Promise.resolve(null);
}

/** A pin's picture: its ink's, or the page round its element at its point. */
function pinPicture(id: string): Promise<string | null> {
  const crop = pins.cropOf(id);
  const pin = readPin(artifact.doc(), id);
  if (pin?.ink) {
    return groupPicture(pin.ink);
  }
  return crop ? shot(id, crop.look, crop.box, crop.el) : Promise.resolve(null);
}

/**
 * The pictures of the person's marks the session has not heard: each unsent
 * pin's (a stroke group no pin stands on never goes, so it has none). Each
 * was drawn when its mark was made; only one whose mark moved since is
 * drawn again.
 */
async function markPictures(): Promise<MarkPicture[]> {
  const marks = [...readPins(artifact.doc()).values()]
    .filter(pinUnsent)
    .sort((a, b) => a.number - b.number)
    .map((pin) => ({ id: pin.id, png: pinPicture(pin.id) }));
  const pictures: MarkPicture[] = [];
  for (const { id, png } of marks) {
    const drawn = await png;
    if (drawn) {
      pictures.push({ mark: id, png: drawn });
    }
  }
  return pictures;
}

/**
 * How long after the person's last mark here the page draws its pictures
 * for the hub: a pause in the burst, inside the hub's own quiet before it
 * delivers the marks (hub artifacts/service.ts `COMMENTS_QUIET_MS`, 3 s), so
 * the delivery finds them there. Our call.
 */
const PICTURES_AFTER_MS = 1500;
let picturesTimer: ReturnType<typeof setTimeout> | undefined;

/** The pictures of what is unheard, to the hub now. */
async function postPictures(): Promise<void> {
  const pictures = await markPictures();
  if (pictures.length === 0) {
    return;
  }
  await artifact
    .pictures({ pictures, url: location.href })
    .catch((error: unknown) => {
      console.warn(
        `[cawco] the marks' pictures did not reach the hub: ${error instanceof Error ? error.message : String(error)}`
      );
    });
}

/** The person marked this page: once they pause, its pictures of what is unheard go to the hub. A canvas's picture is its own. */
function picturesLater() {
  clearTimeout(picturesTimer);
  if (artifact.kind() === "canvas") {
    return;
  }
  picturesTimer = setTimeout(postPictures, PICTURES_AFTER_MS);
}

type HostMessage = Record<string, unknown>;

/** The host's covered boxes, the viewport's px; each finite and sized, or left out. */
/** The most room the host may keep under the page's foot, px: a floating bar's, never a page's. */
// @limit measured: a floating host bar's height on screen, in px; a box taller than that is the host's page, not its bar
const FOOT_ROOM_MOST = 200;

function coveredOf(value: unknown): Box[] {
  return (Array.isArray(value) ? value : []).flatMap((raw) => {
    const box = raw as Partial<Record<keyof Box, unknown>> | null;
    const [x, y, w, h] = [box?.x, box?.y, box?.w, box?.h].map((n) =>
      typeof n === "number" && Number.isFinite(n) ? n : Number.NaN
    );
    return [x, y, w, h].some(Number.isNaN) || w <= 0 || h <= 0
      ? []
      : [{ x, y, w, h }];
  });
}

const idOf = (message: HostMessage) =>
  typeof message.id === "string" ? message.id : null;

/** A host's list of strings, its other entries left out; none when it is no list. */
const strings = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((one): one is string => typeof one === "string")
    : [];

/**
 * The person's write on pin `message.pin`, once the doc holds the hub's
 * state, answered as `result` with `ok`, or the refusal's sentence. A message
 * naming no pin has nothing to answer under.
 */
async function personWrite(
  message: HostMessage,
  result: "cawco:reply-result" | "cawco:resolve-result" | "cawco:delete-result",
  write: (pin: string) => string | null
) {
  const { pin } = message;
  if (typeof pin !== "string") {
    return;
  }
  if (!artifact.keeps()) {
    post(result, { pin, ok: false, error: NO_ARTIFACT });
    return;
  }
  await artifact.whenKnown();
  const error = write(pin);
  // The pin as this page holds it now (null once deleted): a host drawing it
  // from the page (its own doc doesn't hold it yet) draws it again from this.
  const now = readPin(artifact.doc(), pin) ?? null;
  post(result, error ? { pin, ok: false, error, now } : { pin, ok: true, now });
}

/** What each of the host's messages does, by its type. */
/**
 * The Animation face's asks of a component's stage (core stage-graph.ts),
 * and the head's alignment guides, each read by its own reader and handed the page as a window event of its
 * own name, as a reach is.
 */
function stageAsks(): Record<string, (message: HostMessage) => void> {
  const readers: Record<string, (value: unknown) => object | null> = {
    [STAGE_PLAY]: stagePlayOf,
    [STAGE_PAUSE]: stagePauseOf,
    [STAGE_SEEK]: stageSeekOf,
    [STAGE_LET_GO]: stageLetGoOf,
    [STAGE_RETIME]: stageRetimeOf,
    [STAGE_RING]: stageRingOf,
    [STAGE_LOAD]: stageLoadOf,
    [STAGE_GUIDES]: stageGuidesOf,
  };
  return Object.fromEntries(
    Object.entries(readers).map(([type, read]) => [
      type,
      (message: HostMessage) => {
        const said = read(message);
        if (said) {
          dispatchEvent(new CustomEvent(type, { detail: said }));
        }
      },
    ])
  );
}

/** Tune (core stage-tune.ts): the element the person clicks, read, traced, drawn and checked once kept. */
const tune = startTune({
  own: (node) =>
    !!(
      node.nodeType === Node.ELEMENT_NODE
        ? (node as Element)
        : node.parentElement
    )?.closest(OVERLAY_OWN),
  post,
  shadow,
});

/** Tune's asks of the page, each read by its own reader. */
function tuneAsks(): Record<string, (message: HostMessage) => void> {
  return {
    [TUNE_PICK]: (message) => {
      const said = tunePickOf(message);
      if (said) {
        tune.pick(said.on);
      }
    },
    [TUNE_SELECT]: (message) => {
      const said = tuneSelectOf(message);
      if (said) {
        tune.select(said);
      }
    },
    [TUNE_MARK]: (message) => {
      const said = tuneMarkOf(message);
      if (said) {
        tune.mark(said);
      }
    },
    [TUNE_PREVIEW]: (message) => {
      const said = tunePreviewOf(message);
      if (said) {
        tune.preview(said.id, said.changes, said.ask);
      }
    },
    [TUNE_CLEAR]: (message) => {
      const said = tuneClearOf(message);
      if (said) {
        tune.clear(said.id);
      }
    },
    [TUNE_KEPT]: (message) => {
      const said = tuneKeptOf(message);
      if (said) {
        tune.kept(said.id, said.changes, said.ask);
      }
    },
  };
}

const fromHost: Record<string, (message: HostMessage) => void | Promise<void>> =
  {
    // Tune: an element chosen by a click or a point, its changes drawn, cleared, kept.
    ...tuneAsks(),
    // An agent's questions on the page's elements: followed, worn, pictured (asks.ts).
    ...startAsks({ locate, post }),
    "cawco:hello": (message) => {
      greeted = true;
      ready();
      pageFootTold = -1;
      tellPageFoot();
      // The host names the artifact this page is, and where its doc is synced.
      const hello = message as {
        artifact: Parameters<typeof artifact.join>[0];
        sync: Parameters<typeof artifact.join>[1];
      };
      if (artifact.join(hello.artifact, hello.sync)) {
        tellLink(artifact.link());
      } else {
        failed("artifact", NO_ARTIFACT);
      }
      takeTheme(message.theme);
      takePlace(message as FramePlace);
      // A sheet's sections ran before the pane said hello: each one's sheet goes now.
      const onPage = (
        window as { __cawcoSheetsOnPage?: Record<string, object> }
      ).__cawcoSheetsOnPage;
      for (const said of Object.values(onPage ?? {})) {
        post("cawco:sheet", { sheet: said });
      }
    },
    // The host's faces of the references the page's program names (core
    // reference-faces.ts: the set is the hub's, read off the program), for
    // the page to draw.
    [REFERENCE_FACES]: (message) => {
      dispatchEvent(
        new CustomEvent(REFERENCE_FACES, { detail: { faces: message.faces } })
      );
    },
    "cawco:place": (message) => takeInset(message.inset),
    // The host's floating head over the page's top, px (the artifact
    // panel's): a document CawCo draws takes it (`takeHeadRoom`).
    "cawco:head-room": (message) => takeHeadRoom(message.px),
    // A sheet's inspector: a story mounted again with the pane's args (null lets them go), and the story it shows.
    "cawco:story-args": (message) => {
      dispatchEvent(
        new CustomEvent("cawco:story-args", {
          detail: {
            story: message.story,
            args:
              message.args && typeof message.args === "object"
                ? message.args
                : null,
          },
        })
      );
    },
    "cawco:story-select": (message) => {
      dispatchEvent(
        new CustomEvent("cawco:story-select", {
          detail: { story: message.story },
        })
      );
    },
    // A component artifact's stage view from the design graph's view card: its scheme, the width he picked and the screen it stands for, motion.
    "cawco:canvas-view": (message) => {
      const view = message.view as Record<string, unknown> | undefined;
      if (!view || typeof view !== "object") {
        return;
      }
      const screen = VIEW_SCREENS.find((one) => one === view.screen);
      const widths = Array.isArray(view.widths)
        ? view.widths.filter(
            (one): one is number =>
              typeof one === "number" && one > 0 && one <= CANVAS_WIDTH_MAX
          )
        : null;
      dispatchEvent(
        new CustomEvent("cawco:canvas-view", {
          detail: {
            ...(PREVIEW_SCHEMES.some((scheme) => scheme === view.scheme)
              ? { scheme: view.scheme }
              : {}),
            ...(screen ? { screen } : {}),
            ...("widths" in view
              ? { widths: widths?.length ? widths : null }
              : {}),
            ...(view.motion === "on" || view.motion === "reduce"
              ? { motion: view.motion }
              : {}),
            ...(typeof view.fit === "boolean" ? { fit: view.fit } : {}),
          },
        })
      );
    },
    // The design graph's reach: the stage brought to a state (core stage-graph.ts).
    [STAGE_REACH]: (message) => {
      const reach = stageReachOf(message);
      if (reach) {
        dispatchEvent(new CustomEvent(STAGE_REACH, { detail: reach }));
      }
    },
    // A region of the drawing brought into the stage's view: what the last reach changed, or a difference's ring.
    [STAGE_REVEAL]: (message) => {
      const reveal = stageRevealOf(message);
      if (reveal) {
        dispatchEvent(new CustomEvent(STAGE_REVEAL, { detail: reveal }));
      }
    },
    // Compare: the state compared with, the flip, or Compare ended.
    [STAGE_COMPARE]: (message) => {
      const compare = stageCompareOf(message);
      if (compare) {
        dispatchEvent(new CustomEvent(STAGE_COMPARE, { detail: compare }));
      }
    },
    // The Animation face: the move played, paused, scrubbed, let go, retimed; a row's thing ringed.
    ...stageAsks(),
    // The agent's dials as the graph turned them, the whole set.
    [STAGE_DIALS]: (message) => {
      const dials = stageDialsOf(message);
      if (dials) {
        dispatchEvent(new CustomEvent(STAGE_DIALS, { detail: dials }));
      }
    },
    // The stage's floating head: the room it takes over the page's top.
    [STAGE_ROOM]: (message) => {
      const room = stageRoomOf(message);
      if (room) {
        dispatchEvent(new CustomEvent(STAGE_ROOM, { detail: room }));
      }
    },
    "cawco:theme": (message) => takeTheme(message.theme),
    // A host that holds no doc of its own (the app) writes the person's reply,
    // resolve and delete through this page's, by the one write core keeps.
    "cawco:reply": (message) =>
      personWrite(message, "cawco:reply-result", (pin) =>
        replyToPin(artifact.doc(), pin, {
          text: typeof message.text === "string" ? message.text : "",
          attachments: Array.isArray(message.attachments)
            ? (message.attachments as CommentAttachment[])
            : [],
          held: message.held === true,
        })
      ),
    "cawco:resolve": (message) =>
      personWrite(message, "cawco:resolve-result", (pin) =>
        typeof message.resolved === "boolean"
          ? resolvePin(artifact.doc(), pin, message.resolved)
          : "A resolve says resolved or reopened, so the pin wasn't changed."
      ),
    "cawco:delete": (message) =>
      personWrite(message, "cawco:delete-result", (pin) =>
        // One the hub refused stands only in the device's keep: it goes from there.
        artifact.letGoRefused(pin) ? null : deletePin(artifact.doc(), pin)
      ),
    // The app dismissed the card of a pin its tap just made, said nothing in it: taken back (`appCommenting`, until tsk-59).
    "cawco:withdraw": async (message) => {
      if (typeof message.pin === "string" && artifact.keeps()) {
        await artifact.whenKnown();
        withdrawPin(artifact.doc(), message.pin);
      }
    },
    // The composer's words: the comment written, its pin and first entry at once.
    "cawco:comment": (message) => writeDraft(message),
    // The composer closed with nothing said (Esc, a press outside, Close): nothing was written, and its pill goes.
    "cawco:compose-cancel": () => endDraft(),
    // The composer closed with its words kept: its pill stays, saying it holds a draft, and opens it again.
    "cawco:compose-park": () => {
      if (drafting) {
        drafting.parked = true;
        pins.draft(draftTarget());
        paint();
      }
    },
    // A comment, or a thread's replies, the hub refused, tried again (its Try again): written into the doc once more.
    "cawco:resend-pin": async (message) => {
      if (typeof message.id !== "string" || !artifact.keeps()) {
        return;
      }
      await artifact.whenKnown();
      if (artifact.resend(message.id)) {
        tellPagePins();
      }
    },
    // A draft the host kept across a reload: brought back at its target.
    "cawco:compose-restore": (message) => restoreDraft(message),
    // The composer's target chip chose another of the press's chain: its pill and outline follow.
    "cawco:compose-target": (message) => {
      const index = typeof message.index === "number" ? message.index : -1;
      if (!drafting?.chain[index]) {
        return;
      }
      drafting.chosen = index;
      // The draft first, then its pill's place (`startDraft`).
      tellDraft();
      pins.draft(draftTarget());
      paint();
    },
    // A comment on the whole page (the rail's +): its composer opens with the page as its target.
    "cawco:compose-page": () => {
      if (artifact.keeps() && document.body) {
        startDraft(document.body, 0, 0);
      }
    },
    // The agent working on a pin, and an answer the person hasn't read: each pin's dot.
    "cawco:pin-marks": (message) =>
      pins.marks(
        new Set(Array.isArray(message.live) ? (message.live as string[]) : []),
        new Set(
          Array.isArray(message.unread) ? (message.unread as string[]) : []
        )
      ),
    "cawco:mode": (message) =>
      mode(
        previewMode(message.mode) ?? "interact",
        typeof message.place === "string" ? message.place : null
      ),
    // ⇧C: every pin hidden from the page, or shown again.
    "cawco:pins-shown": (message) => pins.show(message.shown !== false),
    // The host's Try again on a lost link: the doc's socket opened again now.
    "cawco:reconnect": () => artifact.reconnect(),
    // A Send the host makes (its head's, a Needs you row's, the Decisions
    // tab's) carries what this page shows that the hub isn't known to hold.
    "cawco:writes": async (message) => {
      const { id } = message;
      if (typeof id !== "number") {
        return;
      }
      post("cawco:writes", { id, writes: await artifact.writes() });
    },
    "cawco:focus-pin": (message) =>
      pins.focus(
        idOf(message),
        message.scroll === true,
        message.instant === true,
        message.keyed === true
      ),
    // What changed that the person hasn't looked at, and the pins with an answer he hasn't: ringed, their stops told.
    "cawco:changes": (message) =>
      changes.show(strings(message.anchors), strings(message.pins)),
    // A step of the host's tag, or a chip's decision card: brought into view and chosen.
    "cawco:show-element": (message) => {
      if (typeof message.selector === "string") {
        changes.step(message.selector, message.outline === "flash");
      }
    },
    // The card open on a pin: its element is the one target while it stands; closed, the pointer's leads again.
    // The pointer or the keyboard on a pin's row in the host's list: its element chosen while it rests there.
    "cawco:hover-pin": (message) => pins.hover(idOf(message)),
    "cawco:track-pin": (message) => {
      const id = idOf(message);
      threadOpen = id !== null;
      if (!composing()) {
        pinLeads = false;
      }
      pins.track(id);
      paint();
      // The open thread's element and what holds it, for its card's chain line.
      const pin = id ? readPin(artifact.doc(), id) : undefined;
      const el =
        pin && "selector" in pin.anchor ? locate(pin.anchor)?.el : undefined;
      if (id && el) {
        post("cawco:pin-chain", { id, chain: chainOf(el).map(named) });
      }
    },
    // What the host's chrome covers of the page (its Comments list, a
    // phone's card): a pin it opens is brought out from under it.
    "cawco:covered": (message) => pins.cover(coveredOf(message.boxes)),
    // What the host's chrome floats over the page's foot (Changed since you
    // looked), px: the page scrolls that much further, so its last line
    // comes clear of it. Fit to the page in the next frame the window's size
    // holds in (steady-frame.ts), and only for a room that changed: drawn
    // here, every frame of a split's drag laid the page out mid-resize.
    "cawco:foot-room": (message) => {
      const px = typeof message.px === "number" ? message.px : 0;
      if (keepFoot(Number.isFinite(px) ? Math.min(px, FOOT_ROOM_MOST) : 0)) {
        steadyFrame(pins.draw);
      }
    },
    // The host's split is dragged across the page's window (`resizing`), or
    // let go: what reads the page after a resize waits for the drag's end
    // (steady-frame.ts).
    "cawco:resizing": (message) => setResizing(message.resizing === true),
    // Asked as `cawco:capture`, answered as `cawco:captured`: a host in this
    // same window hears its ask and this answer, and neither is the other.
    // A picture that throws is answered too, with why: unanswered, the host
    // waits out its bound for a picture that never comes.
    "cawco:capture": async () =>
      post(
        "cawco:captured",
        await thumbnail().catch((reason: unknown) => ({
          png: null,
          error: `The page's picture failed: ${reason instanceof Error ? reason.message : String(reason)}`,
        }))
      ),
    // Its conversation's tab off screen, and back (hold.ts): this document
    // and every same-origin frame in it, which the pane hears as `cawco:held`.
    "cawco:hold": () => holdPage(true),
    "cawco:release": () => holdPage(false),
  };

/**
 * Held or let go, with every same-origin frame in it, and the pane told. A
 * hold of a held page, or a release of one let go, changes nothing and says
 * nothing: the pane lets the page go as its tab is reached for, and the
 * switch that chooses the tab releases it again (PreviewPane).
 */
function holdPage(on: boolean) {
  if (on === isHeld()) {
    return;
  }
  hold(on);
  for (const view of frameWindows(document)) {
    markOf(view)?.hold(on);
  }
  post("cawco:held", { held: on });
}

/*
 * The person's own tab (`alone`, never an agent's browser): the overlay is
 * its own host. Its comment tools hear what it would post to one and answer
 * with a host's words; the page draws in the person's scheme, a canvas's
 * rail at the page's own edges (no host's chrome takes any of them), and a
 * place its link named opens once the page and its pins stand.
 */
if (alone && artifact.id() && !agentsPage()) {
  const tools = startAlone({
    shadow,
    deliver: (message) => {
      const handle =
        typeof message.type === "string" ? fromHost[message.type] : undefined;
      handle?.(message);
    },
    pinOf: (id) => readPin(artifact.doc(), id),
    pinNumbered: (n) =>
      [...readPins(artifact.doc()).values()].find((one) => one.number === n),
    seen: (id) => seePin(artifact.doc(), id, new Date().toISOString()),
    // The doc's word, which a rename moves; the tag's, from the page's load, until the doc says it.
    session: () => artifact.meta().session ?? tag?.dataset.session ?? null,
    // A canvas comments on its ink alone, by its pen's menu: it has no mode to switch, as in the panel.
    modes: artifact.kind() !== "canvas",
  });
  aloneTools = tools;
  for (const message of aloneWaiting.splice(0)) {
    tools.heard(message);
  }
  // The mode's capsule stands over the page's own foot bar (a decision
  // page's Send), read once the page stands drawn, as a host's hello comes
  // only once its frame loaded: read as the tools stood, before the page's
  // scripts drew it, the bar was none, and the capsule moved up as it came.
  documentDrawn.then(() => {
    aloneDrawn = true;
    tellPageFoot();
  });
  const dark = matchMedia("(prefers-color-scheme: dark)");
  const scheme = () => takeTheme(dark.matches ? "dark" : "light");
  scheme();
  dark.addEventListener("change", scheme);
  if (artifact.kind() === "canvas") {
    takeInset({ top: 0, side: 0 });
  }
  const place = here.linked;
  if (place) {
    const loaded = new Promise<void>((done) => {
      if (document.readyState === "complete") {
        done();
      } else {
        addEventListener("load", () => done(), { once: true });
      }
    });
    Promise.all([artifact.whenKnown(), loaded]).then(() =>
      steadyFrame(() => tools.open(place))
    );
  }
}

window.addEventListener("message", async (event) => {
  if (!heardFromHost(event)) {
    return;
  }
  const message = event.data as HostMessage | null;
  if (answered(message)) {
    return;
  }
  const handle =
    typeof message?.type === "string" ? fromHost[message.type] : undefined;
  await handle?.(message as HostMessage);
});

/*
 * A canvas's page tells its host which element a press (no drag) landed on
 * (canvas-host scene.ts): the Decisions tab opens a decision page from it.
 */
window.addEventListener("cawco:element-press", (event) => {
  post("cawco:element-press", {
    artifact: artifact.id(),
    ...(event as CustomEvent<object>).detail,
  });
});

/*
 * A sheet's page (live components): its module says the sheet on each run
 * and each props refresh (stage-host host.ts), and the pane's inspector
 * draws its controls from it.
 */
window.addEventListener("cawco:sheet", (event) => {
  post("cawco:sheet", { sheet: (event as CustomEvent<object>).detail });
});

/*
 * A component artifact's stage (stage-host canvas stage.ts) answers the
 * design graph in the pane: a reach landed, the drawing laid out, the
 * component threw as it mounted, what differs from the state compared with,
 * the move's clock, the agent's dials as written (core stage-graph.ts).
 */
for (const type of [
  STAGE_REACHED,
  STAGE_LAID,
  STAGE_SCROLLED,
  STAGE_FAULT,
  STAGE_DIFFERENCES,
  STAGE_TIME,
  STAGE_DIALS_WRITTEN,
]) {
  window.addEventListener(type, (event) => {
    post(type, (event as CustomEvent<object>).detail ?? {});
  });
}

/** What this page reads of one of its elements for a page that frames it from another origin (embeds.ts). */
function remoteOf(el: Element): Remote {
  const rect = rectOf(el);
  const { box: _box, ...anchor } = anchorOf(el);
  return {
    anchor,
    box: { x: rect.x, y: rect.y, w: rect.width, h: rect.height },
    boxed: drawsBox(el),
    corners: cornersOf(el, rect),
    element: describe(el),
    label: labelOf(el),
  };
}

// Framed by a page of another origin (a decision page's Preview): its
// overlay asks what stands under its pointer here, and where its pins do.
answerEmbedder({
  at: contentAt,
  near: nearestContent,
  chain: chainOf,
  changes: changesPage,
  locate,
  own: (node) =>
    !!(
      node.nodeType === Node.ELEMENT_NODE
        ? (node as Element)
        : node.parentElement
    )?.closest(OVERLAY_OWN),
  // The box as this page's viewport has it, drawn from its page.
  picture: (box, undrawn) =>
    cropPicture(
      { x: box.x + scrollX, y: box.y + scrollY, w: box.w, h: box.h },
      undrawn
    ),
  read: remoteOf,
});

// A hash change fires it too, before its own `hashchange`: heard once here.
window.addEventListener("popstate", navigated);
ready();
