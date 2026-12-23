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
import {
  CARD_WRITE,
  CARD_WRITE_ROOM,
  CARD_WRITING,
  CARD_WRITTEN,
} from "@cawco/core/card-writing";
import {
  type PageAnchor,
  type PinnedElement,
  PREVIEW_SCHEMES,
  type RereadView,
  stableSelector,
} from "@cawco/core/comments/anchor";
import type { CommentAttachment } from "@cawco/core/comments/attachment";
import {
  type CommentTarget,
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
  withdrawPin,
} from "@cawco/core/comments/model";
import { isPin } from "@cawco/core/comments/validate";
import type { DocMap } from "@cawco/core/doc-maps";
import { keepIn, pageElementOf } from "@cawco/core/house-edge";
import { CARDS_HOST, OVERLAY_TOP, PAGE_INSETS } from "@cawco/core/house-root";
import type { InkGroup } from "@cawco/core/ink";
import {
  DESIGN_FAULT_EVENT,
  DESIGN_FAULTS_TOLD_EVENT,
  type DesignFaultsTold,
} from "@cawco/core/page-faults";
import {
  type FramePlace,
  framePlaceOf,
  VIEW_SCREENS,
} from "@cawco/core/page-wire";
import { pinName } from "@cawco/core/pin-name";
import { NEAR_ARTIFACT } from "@cawco/core/preview/protocol";
import { drawnBy, MutationWatch } from "@cawco/core/realm";
import { REFERENCE_FACES } from "@cawco/core/reference-faces";
import { OPEN_REFERENCE_ASK } from "@cawco/core/reference-href";
import { paneKeyOf, shellShortcutOf } from "@cawco/core/shell-shortcuts";
import {
  LISTENING,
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
  STAGE_SOURCE,
  STAGE_SOURCED,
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
  stageSourceOf,
} from "@cawco/core/stage-graph";
import {
  TUNE_AS_WRITTEN_DATA,
  TUNE_CLEAR,
  TUNE_KEPT,
  TUNE_MARK,
  TUNE_PICK,
  TUNE_PREVIEW,
  TUNE_SELECT,
  TUNE_STAMPER_DATA,
  TUNE_UNSTAMPED_DATA,
  TUNE_WRITTEN,
  tuneClearOf,
  tuneKeptOf,
  tuneMarkOf,
  tunePickOf,
  tunePreviewOf,
  tuneSelectOf,
  tuneWroteAtOf,
} from "@cawco/core/stage-tune";
import { readDraft } from "@cawco/core/unsent-words";
import { commentWords } from "@cawco/core/words/comments";
import { cutShort } from "@cawco/core/words/helpers";
import { pageWritesWords } from "@cawco/core/words/page-writes";
import {
  TUNE_STAMPER_ENGINES,
  type TuneStamperEngine,
} from "@cawco/core/words/tune";
import { answerElsewhere } from "./answer-elsewhere";
import { answerAsks } from "./answers";
import { artifact, type Link } from "./artifact";
import { startAsks } from "./asks";
import { here, leavePage, mark, markOf } from "./boot";
import { NO_ARTIFACT } from "./bridge";
import { cardWritings } from "./card-writing";
import { type Changes, startChanges } from "./changes";
import { startDesignMarks } from "./design-marks";
import { greetEmbedder, tellBroken } from "./embedded";
import { startEmbeds } from "./embeds";
import { faultsGoTo } from "./faults";
import { holdTyped } from "./fields";
import { inViewer } from "./file-spot";
import { startFinger } from "./finger";
import {
  type Box,
  deepElementAt,
  forgetPositions,
  frameWindows,
  inTop,
  pinnedToView,
  rectOf,
  staysInView,
  watchFrames,
} from "./frames";
import { hold, isHeld } from "./hold";
import { heardFromHost, toHost } from "./host-origin";
import { keepFoot, roomUnderFoot, startInk } from "./ink";
import { FirstSizeWatch, inLaidOutFrame } from "./laid-out";
import { madeAway, showsStory } from "./made-view";
import { morphPage, watchPointers, whenPointersUp } from "./morph";
import { changesPage, ownNode, pageHit } from "./own-nodes";
import { pageTopNow } from "./page-head";
import { postMarkPictures, sendState } from "./page-hub";
import {
  clearFixed,
  givePageRoom,
  pageRoomAgain,
  pageRoomRule,
  roomOverHead,
} from "./page-room";
import { startPageState } from "./page-state";
import { markAt } from "./pick";
import { cropPicture } from "./picture";
import { padded, startPins } from "./pins";
import type { DraftTarget, Pins } from "./pins-types";
import { inkChrome } from "./radial";
import {
  anchorOf,
  CLEAR,
  CORNERS,
  chainOf,
  contentAt,
  cornersOf,
  describe,
  documentOf,
  drawsBox,
  elementsAt,
  forgetFound,
  labelOf,
  locate,
  namedBy,
  nearestContent,
  PAGE_CONTROL,
  pageSized,
  readWith,
  remoteOf,
  selectorOf,
  textOf,
  waiting,
  wordsAlone,
} from "./reading";
import { scrollsContent } from "./scrollers";
import { setResizing, steadyFrame } from "./steady-frame";
import { hitIn, overlayTop, treeRule } from "./top-layer";
import { hearMouse, hearTouches, tellTouched } from "./touch";
import { beganOn, focusedIn, hearTrees, isWhole, watchTrees } from "./trees";
import { startTune } from "./tune";
import { witness } from "./witness";
import { onWriting, watchWriting, writesOver } from "./writing";

/** A page hash: sha256, hex. */
const PAGE_HASH = /^[0-9a-f]{64}$/u;
/** The page hash on the overlay's tag in a page's HTML (core `injectOverlay`). */
const SERVED_HASH = /<script [^>]*data-page-hash="([0-9a-f]{64})"/u;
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
 * witness read it before any script of the page's (witness.ts `app`). The
 * dashboard frames the page, and its composer flow runs alone.
 *
 * A second way of commenting, kept until the app's commenting lands
 * (tsk-59), and deleted then with core `withdrawPin` and `pinReady`.
 */
const appCommenting = (): boolean => witness.app;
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
/** A piece moved and nothing on the page took it ({@link mediaMoved}): told again once the page's host has drawn. */
let mediaUntaken = false;
/**
 * A page the hub served, opened alone (`artifact_browse`'s address, or one a
 * page opened itself in a tab): no frame holds it, so no host says hello, and it joins
 * its own doc on its own origin, through the pass its entry set
 * (preview-access.ts), so revisions, its pieces' new versions and its
 * files' moves reach it as they reach the panel. A page's doc is embedded
 * in its tag; a folder's or a machine's page names only its artifact there
 * (hub preview-server/serve.ts `serveFolder`, `withKeyedOverlay`). The
 * dashboard frames a page, and the app's host script and an artifact's
 * picture (agent chromium.ts) stand in for `window.parent`: each says
 * hello itself. Opened alone it draws no comment tools: the person's own
 * tab of an artifact is the dashboard's (core `artifactTabPath`).
 */
const alone = window.top === window && window.parent === window;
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
/** The design graph's canvas hears what its agent has been told, as it asks (a design that couldn't be drawn) and as that changes. */
function errorsTold(): void {
  if (artifact.kind() === "component") {
    dispatchEvent(
      new CustomEvent<DesignFaultsTold>(DESIGN_FAULTS_TOLD_EVENT, {
        detail: artifact.meta().errorsTold,
      })
    );
  }
}
addEventListener(DESIGN_FAULT_EVENT, errorsTold);
errorsTold();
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
  @media (hover: none) { .layer.comment { pointer-events:none; } }
  .layer.comment.picking { cursor:default; }
  .layer.draw { pointer-events:auto; touch-action:none; }
  ::slotted(.rect) { position:fixed; pointer-events:none; outline:1px solid var(--color-accent); outline-offset:0; border-radius:var(--radius-xs); background:oklch(from var(--color-accent) l c h / 0.08); }
  ::slotted(.rect[data-bare]) { outline-offset:calc(var(--spacing) * 0.5); }
  ::slotted(.rect[data-rest]) { outline-style:none; }
  ::slotted(.rect[data-root]) { outline-style:dashed; outline-offset:calc(-1 * (var(--spacing-inside) + 1px)); background:none; }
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
shadow.append(sheet, layer, document.createElement("slot"), label);
// In the host's slot: in the tree of the overlay's box, whose parts a rule of the document's names (top-layer.ts), drawn between the layer and the label.
host.append(highlight);
/**
 * The One Target's anchor: the target of this page's document takes it,
 * and the highlight stands on it (core anchor-names.ts), through the document's
 * own rule on its part, the one way a box in a shadow root takes a name of
 * the document's (top-layer.ts `treeRule`).
 */
const TARGET_ANCHOR = anchorName();
const TARGET_PART = "cawco-target";
const overlayBox = overlayTop(document);
overlayBox.append(host);
// A press on Comment mode's layer names what stands under it (an option's own
// mark picks there, `commentAt`); one on any control here names nothing of the page's.
witness.own(host, layer, ".comment");
// The anchor's rule, and the page's scrollbar left undrawn where the host
// asks (`:root[data-cawco-bare-scroll]`, the artifact panel's): the page
// still scrolls, by wheel, touch and keys, and no bar of its own stands
// in the panel between the page and the glass beside it.
treeRule(
  document,
  `${OVERLAY_TOP}::part(${TARGET_PART}) { ${onAnchor(TARGET_ANCHOR)} }
:root[data-cawco-bare-scroll] { scrollbar-width: none !important; }
:root[data-cawco-bare-scroll]::-webkit-scrollbar { display: none !important; }`
);
// The room a host's chrome takes over the page's ends: a rule of the page's own tree, which a revision's morph leaves be with the box that holds it.
overlayBox.host.append(pageRoomRule);
// What is typed in the overlay's own tools stays in them: the box is what the page's document sees of them.
keepIn(overlayBox.host);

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

/** The room the host's floating head takes over the page's top now, px ({@link takeHeadRoom}); 0 with none. */
let headRoom = 0;

/**
 * The comment being written: what the press chose (an element and the
 * point on it, or an ink group), the element's chain out to the page's
 * root, which of it the person chose in the composer's target chip, and the
 * press. Nothing of it is written until the host says the words
 * (`cawco:commented`). Its composer closed with words in it (Esc, a press
 * outside, a mode switch: The Work Outlives Its Surface Rule), the host parks
 * it (`cawco:compose-park`): its hollow pill stays at its target saying it
 * holds a draft, and one press on it opens the composer again; a reload
 * brings it back from the host's keeping (`cawco:compose-restore`). Only the
 * host's cancel of an empty composer, or its comment written, ends it.
 */
let drafting: {
  /** Empty while a draft brought back after a reload waits for its element ({@link draftEl}). */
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
  /** Brought back open: its composer opens again as its element comes. */
  opens?: boolean;
  /** Where in the viewport the press landed; none for the rail's whole-page comment. */
  press: { x: number; y: number } | null;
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
readWith({
  embeds,
  pageHash: () => pageHash,
  // The hover label names its element by the place read now, and the pins take it (pins.ts `reanchor`).
  placed: () => {
    if (looked) {
      looked.words = null;
    }
    paint();
    pins.draw();
  },
  sheet: () => artifact.kind() === "component",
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
  const root = isWhole(el);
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
  const root = isWhole(target);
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

const designMarks = startDesignMarks(() => pins.draw());
/** Why this view can't judge the mark on `anchor`: it stands on another of the design's pages, or as made-view.ts reads it. */
const awayHere = (anchor: PageAnchor) =>
  designMarks.away(anchor) ?? madeAway(anchor, documentOf(anchor));
/** Whether where the mark on `anchor` stands isn't known yet: a frame still loads, or a page of the design may hold it. */
const waitingHere = (anchor: PageAnchor) =>
  waiting(anchor) || designMarks.unknown(anchor);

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
  madeAway: awayHere,
  showsStory: (anchor) => showsStory(anchor, documentOf(anchor)),
  draftAnchor: () =>
    drafting?.ink?.anchor ?? drafting?.named[drafting.chosen]?.anchor ?? null,
  headRoom: () => headRoom,
  redraft: () => (draftEl() ? draftTarget() : null),
  reopenDraft: () => reopenDraft(),
  rereadView,
  waiting: waitingHere,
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
  layer.style.pointerEvents = "none";
  const hit = deepElementAt(hitIn(document, x, y), x, y);
  layer.style.removeProperty("pointer-events");
  return hit?.closest("[data-pin-id]")?.getAttribute("data-pin-id") ?? null;
}

/** The ink drawn on the page, a pen's in any mode and any pointer's in Draw, and the icon and menu at a stroke's end (ink.ts, radial.ts). */
const ink = startInk({
  anchorOf,
  chrome,
  describe,
  elementsAt: (points) => finger.through(() => elementsAt(points)),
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
  judges: (anchor) => awayHere(anchor) === null,
  showsStory: (anchor) => showsStory(anchor, documentOf(anchor)),
  pins: () => pins,
  rereadView,
  waiting: waitingHere,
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
    finger.again();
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
/** How a finger reaches the page while Comment is on (finger.ts). */
const finger = startFinger();

// Every window the overlay reaches is heard: the person's hand on it, and
// Tune's picking in each frame's (a design graph's width documents), which
// come after this module has run; Tune hears this window as it starts.
watchFrames(
  framesChanged,
  () => placeMarks(false),
  (view) => {
    hearTouches(view);
    hearMouse(view);
    finger.reach(view.document);
    if (view !== window) {
      tune.hear(view);
      takePresses(view);
    }
  }
);
/** The element Tune's face is on, by its id; null while on none. */
let tuneMarked: string | null = null;
// A sheet's stage swapped a component in place (its sheet module says so on
// each Vite HMR update), or a decision page's host drew a revision of its
// program (decision-host, naming the program's hash), or a stage drew its
// state in another document (`anew`, stage-host stage.ts): every pin's anchor is
// read again, its source and chain with it, and every option marked again
// from the stored picks, which a re-render does not carry over.
addEventListener("cawco:hmr", (event) => {
  const { anew, pageHash: hash } =
    (event as CustomEvent<{ anew?: unknown; pageHash?: unknown } | null>)
      .detail ?? {};
  if (typeof hash === "string" && PAGE_HASH.test(hash)) {
    pageHash = hash;
  }
  if (anew === true && tuneMarked !== null) {
    // Read again, it is the element its line draws now: the face stands on it, and draws the change not kept yet on it.
    tune.select({ ask: 0, id: tuneMarked });
  }
  revisions += 1;
  // Drawn again by its own framework: a node may hold another part now.
  forgetFound();
  state.reflect();
  state.told();
  state.fields();
  pins.draw();
  ink.replace();
  pins.keepClear();
  changes.draw();
  if (mediaUntaken) {
    tellMedia();
  }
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
hearTrees("scroll", (event) => {
  if (event.target !== document || marksStayInView()) {
    placeMarks(false);
  }
});
// A frame inside, whose own overlay stood down, says when its history moved it in place.
mark.frameChanged = framesChanged;

function post(type: string, payload: object = {}) {
  const message = { type, ...payload };
  if (!alone) {
    toHost(message);
  }
}

/** The doc's link to the hub, to the host (`cawco:sync`): connecting, synced or lost, why it was lost, and whether to silence (said at once). */
function tellLink(link: Link) {
  post("cawco:sync", {
    state: link.state,
    ...(link.error ? { error: link.error } : {}),
    ...(link.silent ? { silent: true } : {}),
  });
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
  }, DOC_TOLD_MS);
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

/** Tells the host the page stands drawn and hears it: once its document is drawn, and what it set at `LISTENING` (core stage-graph.ts), if anything, has come. */
async function ready() {
  await documentDrawn;
  await (window as { [LISTENING]?: Promise<void> })[LISTENING];
  post("cawco:ready", {
    url: location.href,
    title: document.title,
    greeted,
    // With no key nothing typed or picked here is kept: a host whose load should have brought one loads the page again.
    keyed: witness.vouches(),
  });
  // A page that broke as it loaded is still broken, whatever it answers.
  tellBroken();
  state.fields();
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
  if (
    alone &&
    seededId &&
    !witness.vouches() &&
    (message === pageWritesWords.notKeptHere ||
      message === pageWritesWords.notSentHere)
  ) {
    answerElsewhere(seededId);
  }
}

/** What of the page's state its document shows and its script reads and writes (page-state.ts). */
onWriting(artifact.writing);
watchWriting(window);
/** The page's cards, written in the host's composer. */
const cards = cardWritings({
  post,
  // Its host opens nothing without the browser's own word of a press here.
  asks: (writing) => toHost({ type: CARD_WRITE, ...writing }, true),
  pressed: witness.acted,
});
const state = startPageState({
  ask: askHost,
  failed,
  // Until its host says hello, or where it stands opened alone, nothing keeps what it picks: another page's frame may have moved on to this page, and never will.
  interacting: () => modeNow === "interact" && (greeted || alone),
  near: (id) => post(NEAR_ARTIFACT, { artifact: id }),
  pageHash: () => pageHash,
  resolved: (of) => post("cawco:resolved", { of }),
  send: sendState,
  writings: cards,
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
    if (remote) {
      state.fill(keys);
    } else {
      state.reflect();
    }
    state.told();
    tellDoc();
  },
  meta: () => {
    aimFaults();
    errorsTold();
    placerNamed();
    republished();
    mediaMoved();
    filesMoved();
    state.toldSent();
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
    state.fill();
    state.told();
    state.toldSent();
    republished();
    mediaMoved();
    filesMoved();
    tellDoc();
  },
  refused: state.refused,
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
 * neither it nor its body paints a ground, a colour or a picture (a
 * gradient), so no body background loses its way to the canvas.
 */
function groundLight(root: HTMLElement) {
  const { body, defaultView: view } = root.ownerDocument;
  const bare = (el: HTMLElement | null) => {
    const style = el && view?.getComputedStyle(el);
    return (
      !style ||
      (CLEAR.test(style.backgroundColor) && style.backgroundImage === "none")
    );
  };
  if (bare(root) && bare(body)) {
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

/** What the host's docked composer covers of the page's foot, px, as its place last said it ({@link takeInset}). */
let footCovered = 0;
/** The foot of what the host leaves the page to be seen in, px from the viewport's top. */
const viewFoot = (): number => innerHeight - footCovered;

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
    document.documentElement.style.setProperty(PAGE_INSETS.bottom, bottom);
    footCovered = Number.parseFloat(bottom);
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
 * view under a floating top bar ({@link headRoom}, which the pins' pills keep
 * clear of on any page). A document CawCo draws itself (`data-cawco-head-room` on
 * its root: a decision page) pads its own scroller by `--page-inset-top`; a
 * page an agent wrote is given the room by the overlay (page-room.ts). A
 * design's stage takes the head's room itself. A previewed app is someone's
 * own, and is never changed for the sake of its preview ({@link takesRoom}):
 * the host stands its frame below the head and says no room, and says the
 * head's if it moves the frame up beneath it (`cawco:page-head`,
 * dashboard preview/page-head.svelte.ts).
 */
function takeHeadRoom(said: unknown) {
  if (typeof said !== "number" || !Number.isFinite(said)) {
    return;
  }
  headRoom = Math.max(0, Math.min(said, HEAD_ROOM_MOST));
  const root = document.documentElement;
  if (root.hasAttribute("data-cawco-head-room")) {
    root.style.setProperty(PAGE_INSETS.top, `${headRoom}px`);
  } else if (artifact.kind() === "page") {
    givePageRoom({ head: headRoom });
  }
}

/** Whether the overlay gives this document the room of its host's chrome: a page an agent wrote, or CawCo's file viewer. Never an app on a preview: no room at its top or its foot, and its fixed boxes where it put them. */
const takesRoom = (): boolean => artifact.kind() === "page" || inViewer();
/** Whether this document keeps the head's room inside its own scroll, its content passing beneath the head: a document CawCo draws, or a page an agent wrote. A preview's never does: the host stands its frame below the head ({@link takeHeadRoom}). */
const ownsHeadRoom = (): boolean =>
  document.documentElement.hasAttribute("data-cawco-head-room") ||
  artifact.kind() === "page";

/**
 * The room under the page's foot, px, that what the host floats over it
 * takes (the panel's tools, Changed since you looked among them), past any
 * foot bar of the page's own (`cawco:page-foot`), so its last line scrolls
 * clear of them: a document CawCo draws itself pads its own scroller by it
 * (`--page-inset-foot`), and a page takes it as it does the head's. A design's
 * stage keeps it past its drawing, in the host's own `ground` (ink.ts
 * `keepFoot`), fit in the next frame the window's size holds in
 * (steady-frame.ts) and only for a room that changed: drawn here, every frame
 * of a split's drag laid the page out mid-resize.
 */
function takeFootRoom(px: number, ground: string) {
  const root = document.documentElement;
  if (root.hasAttribute("data-cawco-head-room")) {
    root.style.setProperty(PAGE_INSETS.foot, `${px}px`);
  } else if (takesRoom()) {
    givePageRoom({ foot: px });
  } else if (artifact.kind() === "component" && keepFoot(px, ground)) {
    steadyFrame(pins.draw);
  }
}

/** Where the host last said the page stands ({@link takePlace}). */
let stands: FramePlace = {};
/** What of it the root's attributes say: written again once a morph has written the root as the new HTML has it. */
function markPlace() {
  const root = document.documentElement;
  root.toggleAttribute("data-cawco-headed", stands.headed === true);
  root.toggleAttribute("data-cawco-bare-scroll", stands.bareScroll === true);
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
  stands = place;
  markPlace();
  takeInset(place.inset);
  takeHeadRoom(place.headRoom);
}
{
  const placed = framePlaceOf(window.name);
  if (placed) {
    takePlace(placed);
  }
}

/** The page as the doc has it, before the first paint the page reaches; a morph's new root takes the theme, its place and the head's room again. */
function filled() {
  themed();
  markPlace();
  pageRoomAgain();
  state.fill();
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
  node === overlayBox.host ||
  (node instanceof Element && node.hasAttribute("data-cawco-host")) ||
  (node instanceof HTMLScriptElement && node.dataset.pageHash !== undefined);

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
  const putTyped = holdTyped();
  const held = morphPage(html, kept);
  // The overlay's box after the body the morph may have made again.
  overlayTop(document);
  revisions += 1;
  // A morph keeps nodes by their place, whatever they hold now.
  forgetFound();
  pageHash = html.match(SERVED_HASH)?.[1] ?? pageHash;
  filled();
  putTyped();
  state.told();
  state.fields();
  navigated();
  // The page moved under its ink: each group stands where its element is now.
  ink.replace();
  finger.again();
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
            const putAgain = holdTyped();
            morphPage(html, kept);
            filled();
            putAgain();
          });
        }
      },
      { once: true }
    );
  }
}

async function republished() {
  const wanted = artifact.meta().pageHash;
  if (!(state.keepsFields() && wanted) || wanted === pageHash) {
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
 * The host loads after the page and says so once it has drawn (`cawco:hmr`):
 * a piece that moved before then (a design's first build landing as its page
 * opened) was heard by nobody, and is told again there.
 */
function mediaMoved() {
  const now = artifact.meta().mediaAt;
  if (now === mediaAt) {
    return;
  }
  mediaAt = now;
  tellMedia();
}

/** The page's pieces moved, said to the page: untaken where nothing on it answers. */
function tellMedia() {
  mediaUntaken = dispatchEvent(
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
 * their new key. In a panel the dashboard loads it, told only that it may
 * (`cawco:files-moved`, dashboard pane-doc `heardFilesMoved`): a load the
 * page's own window makes keeps nothing of the person's picks (core
 * page-writes.ts). In a tab of its own, and in the app, it loads itself.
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
    whenPointersUp(() => {
      if (window.parent === window) {
        leavePage(() => location.reload());
      } else {
        post("cawco:files-moved", { key: now });
      }
    });
  }
}

/*
 * What the page asks of its host, answered as a JSON-RPC result:
 * `cawco.pickPlace`, with its own machine list and folder browser (the
 * dashboard's PlacePick), and `cawco.open`, an artifact opened where a chip
 * of it opens (the dashboard's `openReference`).
 */
let nextAsk = 1;
const asking = new Map<number, (result: unknown) => void>();

function askHost(method: string, params: object): Promise<unknown> {
  // A page opened alone has no host to ask: a reference opens from the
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
  finger.set(next === "comment");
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
  if (next !== "interact") {
    letGoOfPage();
  }
  // The pane holds the page still until it has heard (dashboard pane-mode `unheard`).
  post("cawco:mode-heard", { mode: next });
}

/**
 * What of the page has the keyboard lets it go: a field, a control or a
 * frame of the page's, whose keys are its own while the page's presses are
 * the overlay's. The overlay's own tools keep it.
 */
function letGoOfPage() {
  const active = focusedIn(document);
  if (
    active instanceof HTMLElement &&
    !ownNode(active) &&
    active !== document.body
  ) {
    active.blur();
  }
}

// The page goes: the next one in the frame hears the mode afresh.
addEventListener("pagehide", () =>
  post("cawco:mode-heard", { mode: "interact" })
);

/** The widest frame a pane may ask a canvas for, px. Ours: past a desk's. */
// @limit external: the widest display standard, UHD at 3840 pixels (ITU-R BT.2020, https://www.itu.int/rec/R-REC-BT.2020)
const CANVAS_WIDTH_MAX = 3840;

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
const restyled = new MutationWatch(restyledNow);
watchTrees(restyled, document, {
  attributes: true,
  characterData: true,
  childList: true,
  subtree: true,
});
addEventListener("resize", forgetPositions);
hearTrees("load", forgetPositions);
/** The kept positions as the page's style stands now: a write this very task taken first. */
const positionsNow = () => restyledNow(restyled.takeRecords());

/**
 * How tall the page's own foot bar stands over the viewport's foot, px: a
 * box under any of three points along the last pixel row the host leaves
 * the page ({@link viewFoot}) that no scroll moves (a decision page's Send, an app's tab bar), the overlay's
 * own nodes left out; 0 for none ({@link footBarOver}). Told to the host
 * (`cawco:page-foot`) as it changes, so what the host floats over the
 * page's foot (Changed since you looked, a tab's own mode capsule) stands
 * clear of it. Read in the next frame after what can change it
 * ({@link tellPageFoot}), never on a frame of a scroll.
 */
function pageFootNow(): number {
  forgetIfRestyled(restyled.takeRecords());
  const y = viewFoot() - 1;
  let top = innerHeight;
  const readOff = new Set<Element>();
  for (const share of [0.25, 0.5, 0.75]) {
    const el = pageHit(innerWidth * share, y);
    if (el) {
      const foot = footBarOver(el);
      top = Math.min(top, foot.top);
      if (foot.by) {
        readOff.add(foot.by);
      }
    }
  }
  hearFootBoxes(readOff);
  return Math.max(0, Math.round(innerHeight - top));
}

/** Whether a box bottoms out on the viewport's foot ({@link viewFoot}) and is short enough to be a bar there, not the page. */
const barAtFoot = (box: DOMRect): boolean =>
  box.bottom >= viewFoot() - 1 && box.height < innerHeight / 2;

/** The boxes the foot was last read off ({@link footBarOver}'s `by`), each heard as it changes size. */
const footBoxes = new Set<Element>();
/**
 * A bar grows with nothing written to the page that tells it (a message
 * field taller by the line typed into it, a face that came): its size says
 * so. Watched anew only where the boxes are others than the last read's: a
 * box newly watched reports once, and so is read once more. Heard with the
 * laid-out steps, which the foot is read in: an observer that watched a box
 * from there was told of it too late, an error of the page's window
 * (laid-out.ts).
 */
const footSized = new FirstSizeWatch(() => {
  tellPageFoot();
});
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
  for (let at: Element | null = el; at; at = drawnBy(at)) {
    if (isWhole(at)) {
      break;
    }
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
/** The foot read and told, in the frame's rendering step once it is laid out (laid-out.ts): its hit tests and boxes force nothing of the page's. */
const readFoot = () => {
  pageFootAsked = false;
  const px = pageFootNow();
  if (px !== pageFootTold) {
    pageFootTold = px;
    post("cawco:page-foot", {
      px,
      // A decision page's foot says what its Send waits for (dashboard decisions/host/Decisions.svelte).
      saysHeld: document.getElementById(CARDS_HOST) !== null,
    });
  }
  // The same changes put a box in the head's room, or take it out: after the foot's read, which what this writes would have lay the page out again.
  clearFixed();
  // The page's top as those boxes stand then: where none moved, nothing is laid out again for it.
  tellPageTop();
};
/**
 * The page's foot read and told in the next frame the window's size holds
 * in (steady-frame.ts), once that frame has laid the page out
 * ({@link readFoot}): read in a frame callback, before the frame's own
 * style and layout, it paid the page's pending restyle in the overlay's
 * task (395 ms of 10,595 elements in Chromium at 4x as a menu opened with
 * 400 rows more, 15 to 22 ms in WebKit); read on each frame of a drag, it
 * laid the page out ahead of the frame's own layout. Read only once a host has said hello: on
 * a page nothing floats over, it laid the whole page out as it mounted, for
 * no one.
 */
function tellPageFoot() {
  // No host has said hello: none floats anything over the page's foot to tell.
  if (pageFootAsked || !greeted) {
    return;
  }
  pageFootAsked = true;
  steadyFrame(() => {
    // The overlay's box out of the document (a page that took it out): the next change that can move the foot asks again.
    if (!inLaidOutFrame(shadow, readFoot, true)) {
      pageFootAsked = false;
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
for (const type of ["scrollend", "load", "transitionend", "animationend"]) {
  hearTrees(type, tellPageFoot);
}
addEventListener("resize", tellPageFoot);

/** What the host was last told of the page's top, as it was said. */
let pageTopTold = "";
/**
 * The scrollers under the host's head that stand off their top, in a page
 * that pads for the head: a decision page's, an agent's own. A page the host
 * stands below the head moves by its window's scroll alone.
 */
const offTop = new Set<Element>();
/** The page is scrolled away from its top, as the host's head stands over it. */
const awayFromTop = (): boolean => {
  for (const one of offTop) {
    if (!one.isConnected) {
      offTop.delete(one);
    }
  }
  return scrollY > 0 || offTop.size > 0;
};
/** The page's top read and told (`cawco:page-head`) where it changed. */
function tellPageTop() {
  if (!greeted) {
    return;
  }
  const top = pageTopNow(awayFromTop(), headRoom > 0);
  const said = JSON.stringify(top);
  if (said !== pageTopTold) {
    pageTopTold = said;
    post("cawco:page-head", top);
  }
}
let wasAway = false;
// Read as a scroll leaves the top or comes back to it, and with the foot
// (tellPageFoot) at a scroll's end: never on the frames between.
hearTrees("scroll", ({ target }) => {
  if (target instanceof Element && ownsHeadRoom()) {
    const off = target.scrollTop > 0;
    if (!off) {
      offTop.delete(target);
    } else if (
      !offTop.has(target) &&
      target.getBoundingClientRect().top < headRoom
    ) {
      offTop.add(target);
    }
  }
  const away = awayFromTop();
  if (away !== wasAway) {
    wasAway = away;
    tellPageTop();
  }
});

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
  // The page's own top is the picture's: the room under the host's head is the host's (page-room.ts).
  const draw = () =>
    cropPicture(
      {
        x: scrollX,
        y: Math.max(scrollY, roomOverHead()),
        w: innerWidth,
        h: innerHeight,
      },
      heard,
      { area: THUMB_AREA, thumbnail: true }
    );
  const read = await readWhileLive(async (signal, alive) => {
    // The next change waited on, told at each sign of the page's life.
    let changed: (() => void) | undefined;
    const moved = () => {
      alive();
      changed?.();
    };
    const seen = new MutationWatch((records) => {
      if (records.some((record) => !ownNode(record.target))) {
        moved();
      }
    });
    watchTrees(seen, document, {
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

/**
 * A press over a frame whose embed answers, until it has: the frame asked,
 * which loads what reads its elements at the first ask. The pointer's moves
 * ask that frame nothing meanwhile: each took the press's turn, and its
 * composer never opened.
 */
let pressWaits: { on: Element } | null = null;

/** {@link pointed}, for a press: only another press takes its turn. */
function pressedAt(
  el: Element | null,
  x: number,
  y: number,
  then: (named: Element | null) => void
) {
  pointing += 1;
  pressWaits = null;
  if (!embeds.bridged(el)) {
    then(el);
    return;
  }
  const mine = { on: el };
  pressWaits = mine;
  embeds.at(el, x, y).then((inside) => {
    if (pressWaits === mine) {
      pressWaits = null;
      if (inside) {
        then(inside);
      }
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
  if (el && pressWaits?.on === el) {
    return;
  }
  // Over an option's pick mark a press picks, so nothing stands to be pinned there.
  const picking = !!el && !placing && !!markAt(el, at.x, at.y);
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

/** A composer closed and the pointer has not moved since ({@link unhover}). */
let pointerRests = false;

/** Nothing under the pointer: what it was last asked to name, and an embed's answer on its way, let go with it. */
function unhover() {
  pointerAt = null;
  pointing += 1;
  hover(null);
}

// The pointer gone from the page (onto the composer or the rest of the
// host) names nothing here: no move tells it, so the target it left stood
// drawn, and its label came back over the new pin as the comment was sent.
document.documentElement.addEventListener("mouseleave", unhover);

window.addEventListener(
  "mousemove",
  (event) => {
    if (!commenting()) {
      return;
    }
    // The browser's own move, sent as the composer over the page goes, not the hand's.
    if (pointerRests && event.movementX === 0 && event.movementY === 0) {
      return;
    }
    pointerRests = false;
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
 * moved pin being placed again. A tap on an option's own pick mark picks
 * (pick.ts `markAt`), as it does out of Comment mode; a touch `held` on it
 * pins it, and so does a tap anywhere else on the option.
 */
function commentAt(clientX: number, clientY: number, held = false) {
  // A tap on a pin's own pill opens that pin, as it does out of Comment mode.
  const { at, pill } = finger.through(() => ({
    at: contentAt(clientX, clientY),
    pill: pinUnder(clientX, clientY),
  }));
  if (pill) {
    pins.open(pill);
    return;
  }
  const option = !(held || placing) && at && markAt(at, clientX, clientY);
  if (option) {
    state.pick(option);
    return;
  }
  pressedAt(at, clientX, clientY, (el) => {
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
  startDraft(el, { x: clientX, y: clientY });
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
  const point =
    draftTarget()?.point ??
    (drafting.chosen === 0 ? drafting.point : undefined);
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
 * with its composer open. A page may not hold it yet (a design's story
 * mounts once its page has loaded): the draft waits, parked, and stands as
 * a pin does, on the draw that finds its element ({@link draftEl}).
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
  const el = draftOn(anchor);
  const opens = message.parked !== true;
  const group =
    typeof target?.inkId === "string"
      ? (artifact.doc().getMap("ink") as DocMap<InkGroup>).get(target.inkId)
      : undefined;
  const elements = Array.isArray(target?.elements)
    ? (target.elements as PinnedElement[])
    : [];
  const x = Number(target?.point?.x);
  const y = Number(target?.point?.y);
  const point = Number.isFinite(x) && Number.isFinite(y) ? { x, y } : undefined;
  const chain = el && !group ? chainOf(el) : [el].flatMap((one) => one ?? []);
  drafting = {
    chain,
    named: el && !group ? chain.map(named) : [{ anchor, elements }],
    chosen: 0,
    press: el && pressOn(el, point),
    parked: !(el && opens),
    opens: opens && !el,
    ...(point ? { point } : {}),
    ...(group
      ? {
          ink: {
            anchor: group.anchor as PageAnchor,
            elements,
            id: group.id,
          },
        }
      : {}),
  };
  if (!drafting.parked) {
    tellDraft();
  }
  pins.draft(draftTarget());
  paint();
}

/** Where in the viewport a draft brought back on `el` was pressed: at `point` of its box, else its middle; none on the page as a whole, whose own point says it. */
const pressOn = (el: Element, point: { x: number; y: number } | undefined) => {
  if (isWhole(el)) {
    return null;
  }
  const { height, left, top, width } = rectOf(el);
  const { x, y } = point ?? { x: 0.5, y: 0.5 };
  return { x: left + x * width, y: top + y * height };
};

/** The element the comment on `anchor` stands on in this view; null while the page holds none, or shows another story or direction than it was started on. */
const draftOn = (anchor: PageAnchor): Element | null =>
  showsStory(anchor, documentOf(anchor)) ? (locate(anchor)?.el ?? null) : null;

/**
 * The chosen element of the comment being written, as the page holds it
 * now: its own while it stands in the page; once the page has drawn it
 * again (a panel rebuilt, a list re-rendered), the one its anchor, read at
 * the press, finds now, which takes its place; null while none stands there.
 */
function draftEl(): Element | null {
  if (!drafting) {
    return null;
  }
  const el = drafting.chain[drafting.chosen] ?? null;
  const atPress = drafting.named[drafting.chosen];
  if (drafting.ink || !atPress) {
    return el;
  }
  if (
    el?.isConnected &&
    showsStory(atPress.anchor, documentOf(atPress.anchor))
  ) {
    return el;
  }
  const found = draftOn(atPress.anchor);
  if (found && el) {
    drafting.chain[drafting.chosen] = found;
  } else if (found) {
    // One brought back before the page held its element: here now.
    const chain = chainOf(found);
    Object.assign(drafting, {
      chain,
      named: chain.map(named),
      press: pressOn(found, drafting.point),
    });
    if (drafting.opens) {
      drafting.opens = false;
      // Once the draw that found it is done: it is drawn again open.
      queueMicrotask(reopenDraft);
    }
  }
  return found;
}

/** The chosen target of the comment being written, as pins.ts draws its hollow pill; its element null while the page holds none. */
function draftTarget(): DraftTarget | null {
  const el = draftEl();
  if (!drafting) {
    return null;
  }
  const parked = drafting.parked ? { parked: true } : {};
  if (drafting.ink) {
    return { el, ink: drafting.ink.id, ...parked };
  }
  const point = el && draftPoint(drafting, el);
  return { el, ...(point ? { point } : {}), ...parked };
}

/** Where on `el`, its chosen element, the comment `at` stands: where the press landed on the first, kept as its fractions; none for the whole page asked with no press. */
const draftPoint = (
  at: NonNullable<typeof drafting>,
  el: Element
): { x: number; y: number } | undefined => {
  if (at.point && at.chosen === 0) {
    return at.point;
  }
  return at.press ? pins.pointOn(el, at.press.x, at.press.y) : undefined;
};

/**
 * A press chose `el` at the viewport's `press`, or the rail's + the whole
 * page with none: its composer opens in the
 * host and its hollow pill stands where the press landed. Nothing is
 * written. A comment already being written gives way to this one.
 *
 * The host hears the draft before its pill is drawn: drawing it tells the
 * host where it stands (pins.ts `tell`, `cawco:compose-at`), which the host
 * keeps only for a composer it has, so told first, the pill's place came
 * before the composer and was dropped, and the composer stood at the
 * well's corner, never beside its pill, until the page scrolled.
 */
function startDraft(el: Element, press: { x: number; y: number } | null) {
  const chain = chainOf(el);
  drafting = {
    chain,
    named: chain.map(named),
    chosen: 0,
    press,
    // Where on it the press landed, kept as its fractions: the pill stays there as the page scrolls or draws it again.
    ...(press ? { point: pins.pointOn(el, press.x, press.y) } : {}),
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
    chain: target.el ? [target.el] : [],
    named: [],
    chosen: 0,
    press: null,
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
  composerClosed();
}

/** The composer is gone: the page and its pill stand with no target drawn until the pointer next moves over them. */
function composerClosed() {
  pointerRests = true;
  unhover();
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
  const el = draftEl();
  if (el) {
    const on = draftPoint(at, el);
    return {
      anchor: anchorOf(el, on),
      elements: [describe(el)],
      ...(on ? { point: on } : {}),
    };
  }
  const point = at.chosen === 0 ? at.point : undefined;
  return atPress ? { ...atPress, ...(point ? { point } : {}) } : null;
}

/** The comment last asked where it stands ({@link draftPlace}): the one the panel writes next. */
let asked: Parameters<typeof draftWritten>[0] | null = null;

/**
 * Where the comment being written stands as it is written, once the doc
 * holds the hub's state, titled by what it stands on now: a later
 * revision's words are what changed there, never its name. A sentence when
 * it stands nowhere, the comment still there to try again.
 */
async function draftPlace(): Promise<CommentTarget | string> {
  if (!artifact.keeps()) {
    return NO_ARTIFACT;
  }
  await artifact.whenKnown();
  asked = drafting;
  const target =
    drafting && draftWritten(drafting, drafting.named[drafting.chosen]);
  return target
    ? { ...target, title: pinName(target as unknown as Pin) }
    : commentWords.placeGone;
}

/** The comment last asked its place ({@link draftPlace}) is `pin` now: its composer's pill gives way to its own, and its picture is drawn once that stands, the next frame. */
function commented(pin: Pin) {
  if (drafting === asked) {
    endDraft();
  }
  requestAnimationFrame(() => pinPicture(pin.id));
  picturesLater();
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
    const at = beganOn(event);
    if (
      commenting() ||
      (at instanceof Node && ownNode(at)) ||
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

/** Whether the overlay takes this press from the page: every one in Comment and Draw, but a pen's and its own chrome's. */
const taken = (event: Event) =>
  modeNow !== "interact" &&
  !byPen(event) &&
  !(modeNow === "draw" && onChrome(event));

/** One finger is down on the page in Comment mode: until it lifts, a second one joins it, or the browser takes it to scroll with. */
let fingerDown = false;

/** Whether a touch is a pen's, whose strokes are the ink's (ink.ts), in Comment mode too: WebKit says so on the touch, and elsewhere its stroke is under way by then. */
const pens = (event: TouchEvent) =>
  ink.drawing() ||
  [...event.changedTouches].some(
    (touch) => (touch as Touch & { touchType?: string }).touchType === "stylus"
  );

/** Whether `event` is a pen's; read by its field, a frame's events being its own window's kind. */
const byPen = (event: Event) =>
  "pointerType" in event && event.pointerType === "pen";

/** A pen's stroke over a frame, which only the frame's window hears, handed to the ink as this window would have heard it. */
const inkOver = (event: PointerEvent, view: Window) => {
  event.preventDefault();
  event.stopImmediatePropagation();
  const at = inTop(
    view.document,
    new DOMRect(event.clientX, event.clientY, 0, 0)
  );
  window.dispatchEvent(
    new PointerEvent(event.type, {
      button: event.button,
      buttons: event.buttons,
      cancelable: true,
      clientX: at.x,
      clientY: at.y,
      isPrimary: event.isPrimary,
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      pressure: event.pressure,
    })
  );
};

/**
 * A press in Draw: one the ink did not take (a disc's, a second finger) is
 * the page's no more than a stroke is; one on a pin's disc opens it.
 */
const pressInDraw = (event: Event) => {
  event.preventDefault();
  if (event.type !== "pointerdown") {
    return;
  }
  const { clientX, clientY } = event as PointerEvent;
  const disc = pinUnder(clientX, clientY);
  if (disc) {
    pins.open(disc);
  }
};

/**
 * A finger lifted off the page in Comment mode: the browser never took it to
 * scroll, so it was a tap or a hold, and comments where it was. The click
 * the browser would make of it is not made.
 */
const lifted = (event: TouchEvent, view: Window) => {
  const [touch] = event.changedTouches;
  if (!(fingerDown && touch && event.isTrusted)) {
    return;
  }
  fingerDown = false;
  // Compatibility clicks belong to this same, already captured press.
  touchCaptured = true;
  const at = inTop(
    view.document,
    new DOMRect(touch.clientX, touch.clientY, 0, 0)
  );
  commentAt(at.x, at.y, event.timeStamp - pressBegan >= pressHold());
};

/**
 * A press in Comment mode, `view`'s. A finger's touch is left to the
 * browser until it lifts (finger.ts): refused as it lands, it could never
 * scroll. A pen's is refused, since WebKit pans the page under one.
 */
const pressInComment = (event: Event, view: Window) => {
  switch (event.type) {
    case "pointerdown": {
      const { isPrimary, pointerType } = event as PointerEvent;
      touchCaptured = false;
      pressBegan = event.timeStamp;
      fingerDown = pointerType === "touch" && isPrimary;
      break;
    }
    case "pointercancel":
    case "touchcancel":
      fingerDown = false;
      return;
    case "touchstart":
      if (!pens(event as TouchEvent)) {
        return;
      }
      break;
    case "touchend":
      lifted(event as TouchEvent, view);
      break;
    default:
      break;
  }
  if (event.cancelable) {
    event.preventDefault();
  }
};

/**
 * In Comment and Draw the whole press belongs to the overlay, in `view`,
 * this window or a same-origin frame's, whose own document a finger touches:
 * a document-level outside-click handler in the app must not dismiss the
 * thing being pointed at on pointerdown, before the click that would pin it
 * arrives.
 */
function takePresses(view: Window) {
  for (const type of [
    "pointerdown",
    "pointermove",
    "pointerup",
    "pointercancel",
    "mousemove",
    "mousedown",
    "mouseup",
    "auxclick",
    "contextmenu",
    "dragstart",
    "touchstart",
    "touchend",
    "touchcancel",
  ] as const) {
    view.addEventListener(
      type,
      (event) => {
        // A pen draws, in Comment mode too: only a finger or a mouse pins.
        if (view !== window && modeNow !== "interact" && byPen(event)) {
          inkOver(event as PointerEvent, view);
          return;
        }
        if (!taken(event)) {
          return;
        }
        event.stopImmediatePropagation();
        if (modeNow === "draw") {
          pressInDraw(event);
        } else {
          pressInComment(event, view);
        }
      },
      { capture: true, passive: false }
    );
  }
  // A page that follows the finger itself (a carousel) would refuse the browser its scroll.
  view.addEventListener(
    "touchmove",
    (event) => {
      if (commenting() && taken(event) && !pens(event)) {
        event.stopImmediatePropagation();
      }
    },
    { capture: true, passive: true }
  );
  view.addEventListener("click", takeClick, { capture: true });
}
takePresses(window);

/** A click in Comment and Draw: a mouse's comments where it landed; none reaches the page. */
function takeClick(event: MouseEvent) {
  if (!taken(event)) {
    return;
  }
  event.preventDefault();
  event.stopImmediatePropagation();
  // A press of the person's own (a scripted click is never trusted) with a
  // pointer: one a key made (`detail` 0) stands nowhere, and is only kept
  // from the page.
  if (commenting() && !touchCaptured && event.isTrusted && event.detail > 0) {
    commentAt(event.clientX, event.clientY);
  }
}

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
 * `heard` told a key once everything it reaches has heard it: the last of
 * the bubbling listeners where it ends. That is on the window; or, for one
 * pressed in CawCo's own part of the page, on the element it goes no further
 * than (core house-edge.ts `keepIn`, which lets Escape alone go on), so a
 * component of the project's has no say in it. A key whose propagation
 * something stopped on the way is never told.
 */
function lastOfKey(heard: (event: KeyboardEvent) => void): {
  drop: () => void;
  wait: (event: KeyboardEvent) => void;
} {
  let at: EventTarget = window;
  let press: KeyboardEvent | null = null;
  const last = (event: Event) => {
    at.removeEventListener("keydown", last);
    if (event === press) {
      press = null;
      heard(event as KeyboardEvent);
    }
  };
  const drop = () => {
    at.removeEventListener("keydown", last);
    press = null;
  };
  return {
    drop,
    wait: (event) => {
      drop();
      const began = pageElementOf(event);
      const ours = began === overlayBox.host || began?.id === CARDS_HOST;
      at = began && ours && event.key !== "Escape" ? began : window;
      press = event;
      at.addEventListener("keydown", last);
    },
  };
}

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
const escapeLeft = lastOfKey((event) => {
  if (!event.defaultPrevented) {
    post("cawco:key", { key: "Escape" });
  }
});

function escapeToHost(event: KeyboardEvent) {
  escapeLeft.drop();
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
  escapeLeft.wait(event);
}

/** Whether `target` takes typing: the page's own keys stay its own there. */
/** Whether `event` began on a control of the page's. */
const onControl = (event: Event): boolean => {
  const at = beganOn(event);
  return at instanceof Element && !!at.closest(PAGE_CONTROL);
};

const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

window.addEventListener(
  "keydown",
  (event) => {
    // A composer or a thread stands, or the page is commented or drawn on:
    // Esc is the host's to unwind (composer, then thread, then its comments,
    // then the mode), wherever the keyboard is.
    if (event.key === "Escape" && (composing() || modeNow !== "interact")) {
      event.preventDefault();
      event.stopImmediatePropagation();
      post("cawco:key", { key: "Escape" });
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
      typing(beganOn(event)) ||
      (key === "Enter" && onControl(event)) ||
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
 * bubbling listeners, which run last ({@link lastOfKey}). "Let listeners be a
 * clone of event's currentTarget attribute value's event listener list. This
 * avoids event listeners added after this point from being run." (DOM
 * Standard, invoke,
 * https://dom.spec.whatwg.org/#concept-event-listener-invoke): the window's
 * bubbling list is cloned when that phase starts, after this capture, so the
 * listener added here is in it, last. Unhandled (not `defaultPrevented`), the
 * overlay takes it: it prevents the default there and then, so the browser's
 * own Ctrl+K (Chrome's "Search from anywhere on the page") does not run
 * beside Jump, and tells the host. A page that handles the combo keeps it:
 * one that prevents its default, stops its propagation (`leftToShell` never
 * runs), or adds a bubbling listener of its own on the window in this same
 * dispatch. A text field in the page is no exception: what the page does with
 * the combo decides, as anywhere in it. The one exception is a ⌃ combo in a
 * field on Apple's systems, which is the text system's own key there (⌃K
 * deletes to the line's end, with no listener to prevent it); ⌘ is the
 * shell's in that field.
 */
const leftToShell = lastOfKey((event) => {
  const name = shellShortcutOf(event);
  if (!name || event.defaultPrevented) {
    return;
  }
  event.preventDefault();
  post("cawco:shortcut", { name });
});

/** Apple's systems, where ⌃ letters in a field are text keys and ⌘ is the command key. */
const APPLE = /Mac|iPhone|iPad/u.test(navigator.platform);

/** Whether `event` is a field's own text key rather than a shell combo. */
const fieldKeeps = (event: KeyboardEvent): boolean =>
  APPLE && event.ctrlKey && !event.metaKey && typing(beganOn(event));

window.addEventListener(
  "keydown",
  (event) => {
    leftToShell.drop();
    const name = shellShortcutOf(event);
    if (!name || fieldKeeps(event)) {
      return;
    }
    if (keptFromPage(event)) {
      // The page hears none of it ({@link keptFromPage}), so it has no first claim.
      event.preventDefault();
      post("cawco:shortcut", { name });
      return;
    }
    leftToShell.wait(event);
  },
  true
);

/** Whether a key, or what it types, is the overlay's to keep from the page: any of the person's in Comment and Draw. */
const keptFromPage = (event: Event) =>
  modeNow !== "interact" &&
  event.isTrusted &&
  !event.composedPath().includes(host);

/*
 * In Comment and Draw the page's keys are the overlay's as its presses are:
 * one that reached the page answered it (a digit picked, Space and Enter
 * pressed the control last focused, Enter sent a decision page's picks)
 * while the person meant to write a comment whose composer had not opened
 * yet. Heard after the overlay's own keys above, and before any listener of
 * the page's; on a control or in a field its default goes too. Tab, and the
 * keys that scroll the page itself, do what they do.
 */
for (const type of [
  "keydown",
  "keypress",
  "keyup",
  "beforeinput",
  "paste",
  "cut",
] as const) {
  window.addEventListener(
    type,
    (event) => {
      if (!keptFromPage(event)) {
        return;
      }
      event.stopImmediatePropagation();
      if (
        !(event instanceof KeyboardEvent && event.key === "Tab") &&
        onControl(event)
      ) {
        event.preventDefault();
      }
    },
    { capture: true }
  );
}

// A frame of the page's that takes the keyboard meanwhile (Tab into it, a
// script's focus) hears keys this window never does: it lets go.
window.addEventListener("blur", () => {
  if (
    modeNow !== "interact" &&
    focusedIn(document) instanceof HTMLIFrameElement
  ) {
    letGoOfPage();
  }
});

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
  await postMarkPictures({ pictures, url: location.href }).catch(
    (error: unknown) => {
      console.warn(
        `[cawco] the marks' pictures did not reach the hub: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  );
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
    [STAGE_SOURCE]: stageSourceOf,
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

/** The engine the overlay's tag names whose stamper the page lacks (core `TUNE_STAMPER_DATA`); null for none or another. */
const stamperOf = (said: string | null | undefined): TuneStamperEngine | null =>
  TUNE_STAMPER_ENGINES.find((one) => one === said) ?? null;

/** Tune (core stage-tune.ts): the element the person clicks, read, traced, drawn and checked once kept. */
const tune = startTune({
  asWritten: tag?.hasAttribute(`data-${TUNE_AS_WRITTEN_DATA}`) ?? false,
  stamper: stamperOf(tag?.getAttribute(`data-${TUNE_STAMPER_DATA}`)),
  unstamped: tag?.getAttribute(`data-${TUNE_UNSTAMPED_DATA}`) ?? null,
  own: ownNode,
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
        tuneMarked = said.id;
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
        tune.kept(said.id, said.changes, said.ask, said.by, said.since);
      }
    },
    [TUNE_WRITTEN]: (message) => {
      const said = tuneWroteAtOf(message);
      if (said) {
        tune.written(said);
      }
    },
  };
}

/** The comments drawn that the panel holds unsent (`cawco:unsent-pins`), by id. */
const unsentDrawn = new Set<string>();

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
      cards.able(message.writesCards === true);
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
    "cawco:place": (message) => {
      takeInset(message.inset);
      tellPageFoot();
    },
    // The host's composer over a card: how tall it stands, that they write in it, and that it has gone.
    [CARD_WRITE_ROOM]: ({ height }) => {
      if (typeof height === "number" && height > 0) {
        cards.room(height);
      }
    },
    [CARD_WRITING]: () => writesOver(true),
    [CARD_WRITTEN]: () => {
      writesOver(false);
      cards.ended();
    },
    // The host's floating head over the page's top, px (the artifact
    // panel's): a page takes it (`takeHeadRoom`).
    "cawco:head-room": (message) => {
      takeHeadRoom(message.px);
      // The colour the head stands on goes by whether it lies over the page.
      tellPageTop();
      pins.draw();
    },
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
    // The app, which holds no doc of its own, writes the person's reply,
    // resolve and delete through this page's, by the one write core keeps;
    // from any other host the worker keeps none (doc-worker.ts `write`).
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
        deletePin(artifact.doc(), pin)
      ),
    // The app dismissed the card of a pin its tap just made, said nothing in it: taken back (`appCommenting`, until tsk-59).
    "cawco:withdraw": async (message) => {
      if (typeof message.pin === "string" && artifact.keeps()) {
        await artifact.whenKnown();
        withdrawPin(artifact.doc(), message.pin);
      }
    },
    // The panel is about to write the comment: where it stands, as the page reads it now.
    "cawco:comment-place": async () => {
      const target = await draftPlace();
      post(
        "cawco:comment-placed",
        typeof target === "string" ? { error: target } : { target }
      );
    },
    // The panel wrote it, on its own link: drawn at once, its composer's pill gone.
    "cawco:commented": ({ pin }) => {
      if (isPin(pin)) {
        // One it held unsent till now is one it wrote: it stays as that list goes.
        unsentDrawn.delete(pin.id);
        artifact.hold(pin);
        commented(pin);
      }
    },
    // The comments the panel holds unsent, from before (core unsent-words.ts), every one each time: each drawn at its place.
    "cawco:unsent-pins": ({ drafts }) => {
      for (const id of unsentDrawn) {
        artifact.letGo(id);
      }
      unsentDrawn.clear();
      for (const one of Array.isArray(drafts) ? drafts : []) {
        const draft = readDraft(one);
        if (draft) {
          artifact.hold(draft.pin, draft.ink);
          unsentDrawn.add(draft.pin.id);
        }
      }
    },
    // The hub didn't keep it after all.
    "cawco:uncommented": ({ pin }) => {
      if (typeof pin === "string") {
        artifact.letGo(pin);
      }
    },
    // The composer closed with nothing said (Esc, a press outside, Close): nothing was written, and its pill goes.
    "cawco:compose-cancel": () => endDraft(),
    // The composer closed with its words kept: its pill stays, saying it holds a draft, and opens it again.
    "cawco:compose-park": () => {
      if (drafting) {
        drafting.parked = true;
        pins.draft(draftTarget());
        composerClosed();
      }
    },
    // Its row in the host's list pressed, its pill standing nowhere here: its composer opens again.
    "cawco:compose-open": () => reopenDraft(),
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
        startDraft(document.body, null);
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
      // None in a view that shows another story, or another direction of the design: what reads like it there is that one's own.
      const el =
        pin &&
        "selector" in pin.anchor &&
        showsStory(pin.anchor, documentOf(pin.anchor))
          ? locate(pin.anchor)?.el
          : undefined;
      if (id && el) {
        post("cawco:pin-chain", { id, chain: chainOf(el).map(named) });
      }
    },
    // What the host's chrome covers of the page (its Comments list, a
    // phone's card): a pin it opens is brought out from under it.
    "cawco:covered": (message) => pins.cover(coveredOf(message.boxes)),
    // What the host's chrome floats over the page's foot, px.
    "cawco:foot-room": (message) => {
      const px = typeof message.px === "number" ? message.px : 0;
      // Never more than the window shows: a floating bar's, or a keyboard's.
      takeFootRoom(
        Number.isFinite(px) ? Math.max(0, Math.min(px, innerHeight)) : 0,
        typeof message.ground === "string" ? message.ground : ""
      );
      cards.shown();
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
  STAGE_SOURCED,
  STAGE_FAULT,
  STAGE_DIFFERENCES,
  STAGE_TIME,
  STAGE_DIALS_WRITTEN,
]) {
  window.addEventListener(type, (event) => {
    post(type, (event as CustomEvent<object>).detail ?? {});
  });
}

// A reach marks its drawing with its story and direction once it stands, after
// the changes in it were read: which marks this view judges is asked again.
window.addEventListener(STAGE_REACHED, () => placeMarks(true));

// Framed by a page of another origin (a decision page's Preview whose app
// moved on to a page of its own, core `FRAMED_PARAM`): it hears this page is
// there, and asks what stands under its pointer here, and where its pins do.
greetEmbedder(
  {
    changes: changesPage,
    own: ownNode,
  },
  answerAsks({
    at: contentAt,
    near: nearestContent,
    chain: chainOf,
    changes: changesPage,
    locate,
    // The box as this page's viewport has it, drawn from its page.
    picture: (box, undrawn) =>
      cropPicture(
        { x: box.x + scrollX, y: box.y + scrollY, w: box.w, h: box.h },
        undrawn
      ),
    read: remoteOf,
  })
);

// A hash change fires it too, before its own `hashchange`: heard once here.
window.addEventListener("popstate", navigated);
ready();
