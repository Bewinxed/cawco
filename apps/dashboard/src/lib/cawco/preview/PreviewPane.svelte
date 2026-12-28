<script lang="ts">
  import { unsentChoices } from "@cawco/core/choices";
  import {
    type Pin,
    type PreviewMode,
    previewMode,
  } from "@cawco/core/comments/model";
  import { detach } from "@cawco/core/detach";
  import { mouseMoves } from "@cawco/core/mouse-moves";
  import { named } from "@cawco/core/named";
  import { pinName } from "@cawco/core/pin-name";
  import { serverBackOf } from "@cawco/core/preview/protocol";
  import { STAGE_READY_MS } from "@cawco/core/stage";
  import { browserWords } from "@cawco/core/words/browser";
  import { commentWords } from "@cawco/core/words/comments";
  import { notSent } from "@cawco/core/words/held-sends";
  import { previewWords } from "@cawco/core/words/preview";
  import { sheetWords } from "@cawco/core/words/sheet";
  import { shellWords } from "@cawco/core/words/shell";
  import { sideWords } from "@cawco/core/words/side";
  import { waitWords } from "@cawco/core/words/waits";
  import { onDestroy, type Snippet, untrack } from "svelte";
  import { on } from "svelte/events";
  import { MediaQuery } from "svelte/reactivity";
  import {
    BarGlass,
    BarItem,
    BarSegments,
  } from "#lib/components/ui/bar-glass/index.js";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import PendingContent, {
    whileIdle,
  } from "#lib/components/ui/button/pending-content.svelte";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import type { EmptyAct } from "#lib/components/ui/empty/index.js";
  import { floatingSurface } from "#lib/components/ui/popover/popover-content.svelte";
  import pageBones from "#lib/components/ui/skeleton/bones/files-panel-page.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { topLayer } from "#lib/components/ui/top-layer.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { PHONE_HELD_QUERY } from "#lib/hooks/is-mobile.svelte.js";
  import {
    IconChat,
    IconComment,
    IconExternal,
    IconGlobe,
    IconHistory,
    IconInteract,
    IconLock,
    IconMonitor,
    IconPen,
    IconPhone,
    IconRefresh,
    IconSend,
    IconTrash,
    IconTune,
    IconTuneLinear,
    IconUndock,
  } from "#lib/icons.js";
  import { appear, revealOn } from "#lib/platform/arrives.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { softKeyboard } from "#lib/platform/keyboard.svelte.js";
  import LateModule from "#lib/platform/LateModule.svelte";
  import { frameIn, hostOf } from "#lib/platform/lone-frame.svelte.js";
  import { numberOf } from "#lib/platform/motion/curves.svelte.js";
  import { theme } from "#lib/theme.svelte.js";
  import AskHere from "../AskHere.svelte";
  import { keepTune, tellTune } from "../artifact-api";
  import { followDrawing, tellDrawnShape } from "../graph/design-drawing";
  import { designGraphModule } from "../graph/design-graph-module";
  import { directionItems } from "../graph/graph-head";
  import { TuneSession } from "../graph/tune/tune-session.svelte";
  import QuestionsOnPage from "../question/QuestionsOnPage.svelte";
  import { readerSkills } from "../reader-skills.svelte";
  import { sideExpand } from "../side/expand";
  import { HEAD_PRIORITY, type HeadItem } from "../side/head";
  import SideSurface from "../side/SideSurface.svelte";
  import { setSkills, skillsOf } from "../skill-chips";
  import type { ComposerDraft } from "../transcript/composer-draft.svelte";
  import { composerStands } from "../transcript/composer-presence.svelte";
  import { browserHead } from "./browser-head";
  import ChangeLines from "./ChangeLines.svelte";
  import ChangesTag from "./ChangesTag.svelte";
  import ChangingTag from "./ChangingTag.svelte";
  import type CommentRail from "./CommentRail.svelte";
  import CommentsButton from "./CommentsButton.svelte";
  import CommentsCard from "./CommentsCard.svelte";
  import CoverState from "./CoverState.svelte";
  import { CardWritings } from "./card-writing.svelte";
  import { ChangeTour, lineOfActivity } from "./change-tour.svelte";
  import { CommentKit } from "./comment-kit.svelte";
  import { HELD_NOTE, NEXT_COMMENT } from "./comment-rows";
  import { downStatesAhead, downStatesModule } from "./down-states-module";
  import { frameNode } from "./frame-node.svelte";
  import {
    graphMemory,
    LastDrawing,
    type LastDrawn,
  } from "./last-drawing.svelte";
  import ModeButton from "./ModeButton.svelte";
  import ModeSwitch from "./ModeSwitch.svelte";
  import PaneLine, { type PaneLineSaid } from "./PaneLine.svelte";
  import PreviewTools from "./PreviewTools.svelte";
  import { PageCover } from "./page-cover.svelte";
  import { PageHead } from "./page-head.svelte";
  import { isComposerMessage, PageWire } from "./page-wire.svelte";
  import { PaneBrowser } from "./pane-browser.svelte";
  import { PaneCanvas } from "./pane-canvas.svelte";
  import { PaneClose } from "./pane-close.svelte";
  import { PaneDoc } from "./pane-doc.svelte";
  import { PaneGraph } from "./pane-graph.svelte";
  import { PaneKeys } from "./pane-keys.svelte";
  import { PaneLayout } from "./pane-layout.svelte";
  import { PaneMode } from "./pane-mode.svelte";
  import { PaneNotice } from "./pane-notice.svelte";
  import { PaneQuestions } from "./pane-questions.svelte";
  import { PaneSend } from "./pane-send.svelte";
  import { PaneSheet } from "./pane-sheet.svelte";
  import { PaneSubject } from "./pane-subject.svelte";
  import { PaneTune } from "./pane-tune.svelte";
  import { PinComposer } from "./pin-composer.svelte";
  import { PinHover } from "./pin-hover.svelte";
  import type { Room } from "./pin-place.svelte";
  import { PinThread } from "./pin-thread.svelte";
  import { PreviewFrame } from "./preview-frame.svelte";
  import { PreviewReach } from "./preview-reach.svelte";
  import { StageCover } from "./stage-cover.svelte";
  import { previewTabHref } from "./tab-href";
  import { provideToolsFoot } from "./tools-foot";
  import type { WellState } from "./well-state";
  import { pageMessage } from "./wire";

  const primary = claimPrimary();

  let {
    instanceId,
    switcher,
    switcherAt = "start",
    onclose,
    sheet = false,
    inset = false,
    tab = false,
    onScreen = true,
    onthread,
  }: {
    instanceId: string;
    /**
     * Its conversation's tab is in view (SideSplit's `visible`). A tab kept
     * mounted off screen keeps its page loaded and held, however many are
     * off screen, and shows it as it was once its tab is back.
     */
    onScreen?: boolean;
    /**
     * Drawn inside another surface (a task's review, TaskReview's stage):
     * the page in its well and what stands over it, with no head of its
     * own. The surface around it names it and holds its controls.
     */
    inset?: boolean;
    /**
     * The artifact's own tab (routes/preview/[id]): the pane fills the tab,
     * with nothing beside it to close back to and no other tab to open.
     */
    tab?: boolean;
    /** The thread the person has open, by its pin's number, as it opens and closes; null for none. */
    onthread?: (pin: number | null) => void;
    /**
     * Drawn in the phone's sheet over the conversation (SideSheet): a sent
     * setup page puts the sheet away, so Caw's reply under it is read.
     */
    sheet?: boolean;
    /** The Plan | Preview switch, when the conversation has a plan beside it (SideSplit). */
    switcher?: Snippet;
    /** Where the switch stands in the bar (SideSurface `switcherAt`). */
    switcherAt?: "start" | "end";
    /** Its card's Close: none given, it closes the preview; a function, it does that (a conversation's pane, SideSplit `closeFromPreview`). */
    onclose?: () => void;
  } = $props();
  /*
   * Off screen, the page is held (the overlay's hold.ts: no frames, timers
   * or animations run) and kept with its state, every preview off screen
   * alike (owner's pick: "Keep all previews loaded", 2026-11-19). A pane
   * that mounts off screen loads nothing until its tab is shown, and then
   * only once the switch has painted (`afterPaint`).
   */
  const paneId = $props.id();
  /** The skills of the session the page's comments go to: each one named in them is drawn as its chip. */
  const heardSkills = $derived(skillsOf(readerSkills({ session: instanceId })));
  setSkills(() => heardSkills);
  const paneSubject = new PaneSubject({
    instanceId: () => instanceId,
  });
  /**
   * Which of the head's prominent acts holds the coral: a browser's Take
   * over on a browser, else Send. Both can stand on a browser that holds
   * unsent comments; Send then stands as the neutral.
   */
  const headAct = $derived(paneSubject.isBrowser ? "control" : "send");
  const paneNotice = new PaneNotice();
  const paneLayout = new PaneLayout({
    onScreen: () => onScreen,
    sheet: () => sheet,
  });
  const previewReach = new PreviewReach({
    // Read once the pane runs: the frame's state is made beside it.
    arrived: () => previewFrame.arrived,
    instanceId: () => instanceId,
    onScreen: () => onScreen,
    paneSubject,
  });
  const paneGraph = new PaneGraph({
    connected: () => previewFrame.connected,
    graph: () => paneDoc.view?.graph ?? null,
    paneSubject,
    post: (message) => previewFrame.post(message),
  });
  const paneCanvas = new PaneCanvas({
    composing: () => !!pinComposer.composing,
    composer: (data) => {
      const message = pageMessage(data);
      if (message && isComposerMessage(message)) {
        pageWire.heardComposer(message);
      }
    },
    instanceId: () => instanceId,
    onScreen: () => onScreen,
    paneSubject,
  });
  /** How the head stands over the page: a preview is an app of its own, whose frame gives the head its room. */
  const pageHead = new PageHead({
    below: () =>
      !inset && (paneSubject.artifact?.kind ?? "preview") === "preview",
    frame: () => previewFrame.frameKey,
    headRoom: () => paneLayout.headRoom,
  });
  const previewFrame = new PreviewFrame({
    headCovers: () => pageHead.covers,
    byHub: () => paneSubject.artifact?.kind === "page" || paneGraph.drawsBuild,
    inset: () => inset,
    instanceId: () => instanceId,
    onScreen: () => onScreen,
    paneSubject,
    paneNotice,
    paneLayout,
    previewReach,
    paneCanvas,
    held: () => lastDrawing.ahead,
  });
  const paneDoc = new PaneDoc({
    instanceId: () => instanceId,
    paneSubject,
    paneNotice,
    previewReach,
    previewFrame,
    writeLooks: () => changeTour.writeLooks(),
    // The sheet's line is made below; its states are read only once a pin is listed.
    directionName: (key) => paneSheet.directionName(key),
    stateName: (file, story) => paneSheet.stateName(file, story),
  });
  const paneSend = new PaneSend({
    instanceId: () => instanceId,
    paneSubject,
    paneNotice,
    previewFrame,
    paneDoc,
  });
  const stageCover = new StageCover({
    instanceId: () => instanceId,
    paneId: () => paneId,
    paneSubject,
    previewFrame,
    previewReach,
    paneDoc,
    paneGraph,
    drawn: () => paneSheet.link?.drawn === true,
  });
  const paneSheet = new PaneSheet({
    instanceId: () => instanceId,
    paneSubject,
    paneNotice,
    previewReach,
    previewFrame,
    paneDoc,
  });
  const commentKit = new CommentKit({
    paneSubject,
    previewFrame,
    cardPin: () => pinThread.cardPin,
  });
  const pinComposer = new PinComposer({
    paneSubject,
    previewFrame,
    paneDoc,
    commentKit,
    markFocused: (id: string) => pinThread.markFocused(id),
    paneCanvas,
  });
  const paneMode = new PaneMode({
    instanceId: () => instanceId,
    previewFrame,
    paneDoc,
    pinComposer,
    pinThread: () => pinThread,
  });
  const pinHover = new PinHover({
    paneLayout,
    paneDoc,
    pinComposer,
    openPin: () => pinThread.openPin,
    leaving: (id: string) => pinThread.hoverLeft(id),
  });
  const changeTour = new ChangeTour({
    instanceId: () => instanceId,
    paneSubject,
    paneNotice,
    previewFrame,
    paneDoc,
    cardPin: () => (pinThread.cardOpen ? pinThread.cardPin : null),
    openCard: (id: string, via?: "key" | "pointer") =>
      pinThread.openCard(id, via),
    unread: () => pinThread.unread,
  });
  const pinThread = new PinThread({
    instanceId: () => instanceId,
    paneSubject,
    paneNotice,
    paneLayout,
    previewFrame,
    paneDoc,
    commentKit,
    pinComposer,
    paneMode,
    pinHover,
    changeTour,
  });
  /** The split this pane stands in, whose drag the page is told of; none in a sheet or the artifact's own tab. */
  const split = sideExpand();
  /** The room the design graph's tools need under its drawing, px. */
  let graphFoot = $state(0);
  const pageCover = new PageCover({
    headCovers: () => pageHead.covers,
    graphFoot: () => (paneSheet.inGraph ? graphFoot : null),
    inset: () => inset,
    resizing: () => !!split?.resizing,
    paneLayout,
    previewFrame,
    pinComposer,
    changeTour,
    pinThread,
    writing: () => cardWritings.now !== null,
  });
  /** Tune (tsk-618): the element he clicks on a design graph's stage or a served preview, tuned, and kept into its source. */
  const tune = new TuneSession({
    post: (message) => previewFrame.post(message),
    keep: async (keep) => {
      const id = paneSubject.artifact?.id;
      if (!id) {
        throw new Error(previewWords.notKeptYet);
      }
      return await keepTune(instanceId, id, keep);
    },
    tell: async (told) => {
      const id = paneSubject.artifact?.id;
      if (!id) {
        throw new Error(previewWords.notKeptYet);
      }
      await tellTune(instanceId, id, told);
    },
  });
  /** The page can be tuned: a design graph's stage, or a preview the workspace serves (the hub traces and writes there alone). */
  const canTune = $derived(
    !(paneSubject.isCanvas || paneSubject.isBrowser) &&
      (paneSheet.inGraph || paneSubject.served !== null)
  );
  const paneTune = new PaneTune({
    can: () => canTune,
    inGraph: () => paneSheet.inGraph,
    paneGraph,
    session: tune,
  });
  /** Tune on over a served preview: the face floats over the page rather than in a design graph. */
  const tuneOver = $derived(paneTune.on && canTune && !paneSheet.inGraph);
  /** Tune turned on from its segment or a menu. */
  const startTune = () => {
    paneMode.setMode("interact");
    paneTune.setOn(true);
  };
  const paneKeys = new PaneKeys({
    tune: paneTune,
    rail: () => rail,
    paneSubject,
    paneLayout,
    previewFrame,
    paneDoc,
    pinComposer,
    paneMode,
    pinThread,
  });
  // The mouse over what the pane itself draws on the page; the page's frame says its own moves (PageWire).
  const overWell = mouseMoves(paneKeys.pointed);
  onDestroy(paneKeys.away);
  $effect(() => {
    const { well } = paneLayout;
    return well && on(well, "pointermove", overWell, { passive: true });
  });
  const paneBrowser = new PaneBrowser({
    instanceId: () => instanceId,
    paneSubject,
    paneNotice,
  });
  const paneClose = new PaneClose({
    instanceId: () => instanceId,
    sheet: () => sheet,
    paneSubject,
    paneLayout,
  });
  /**
   * The card's Close: none on an artifact's own tab, where nothing stands
   * beside it to return to; the caller's; else the preview closes.
   */
  const cardClose = (): (() => void) | undefined => {
    if (tab) {
      return;
    }
    return onclose ?? paneClose.close;
  };
  /**
   * What the preview's tool pill stands over of the frame's foot, while it
   * stands there (PreviewTools: `bottom-inset`, lifted by `lift`, its own
   * height): a question's float keeps out of it. The pill stands only once
   * the page has said its own foot bar (`pageFoot`).
   */
  const questionFoot = $derived(
    paneSubject.isCanvas ||
      paneSubject.isBrowser ||
      paneSheet.inGraph ||
      changeTour.pageFoot === null
      ? "0px"
      : `calc(var(--spacing-items) + ${changeTour.pageFoot + changeTour.toolsHeight}px)`
  );
  provideToolsFoot((px) => {
    paneLayout.toolsFoot = px;
  });
  /**
   * The room over the page a comment's composer and card stand in, and what
   * the pane's own controls take of it: the head floats over the page's top,
   * the tools over its foot.
   */
  const cardRoom: Room = $derived({
    w: pinThread.roomW,
    h: pinThread.roomH,
    top: Math.max(
      0,
      (paneLayout.headRoom ?? 0) - (previewFrame.frameBox?.y ?? 0)
    ),
    foot: paneLayout.toolsFoot,
  });
  /**
   * A field in the page has the keys, a keyboard standing (the page's frame
   * has the focus): the tools step aside below the foot, as they float over
   * the page's foot, where the platform reveals the field typed in.
   */
  const typingInPage = $derived(
    softKeyboard.up &&
      !!previewFrame.iframe &&
      frameIn(softKeyboard.focused) === previewFrame.iframe
  );
  /** The artifact on show is being worked on, its question waiting for that (pane-fleet.ts `changing`). */
  const changing = $derived(
    paneSubject.artifactId
      ? (paneSubject.fleet.changing?.(paneSubject.artifactId) ?? null)
      : null
  );
  /** The questions agents ask on the page's elements (tsk-699), drawn over its frame. */
  const paneQuestions = new PaneQuestions({
    artifactId: () =>
      paneSubject.isCanvas || paneSubject.isBrowser
        ? null
        : (paneSubject.artifact?.id ?? null),
    paneId,
    post: (message) => previewFrame.post(message),
    fleet: paneSubject.fleet,
  });
  /** A decision card's words, written in the composer over its page. */
  const cardWritings = new CardWritings({
    frame: () => previewFrame.iframe,
    post: (message) => previewFrame.post(message),
    wanted: commentKit.loadKit,
  });
  const pageWire = new PageWire({
    pageHead,
    cardWritings,
    paneQuestions,
    instanceId: () => instanceId,
    onScreen: () => onScreen,
    paneSubject,
    paneNotice,
    previewReach,
    previewFrame,
    paneDoc,
    paneSheet,
    commentKit,
    pinComposer,
    paneMode,
    pinHover,
    changeTour,
    pinThread,
    paneGraph,
    paneKeys,
    tune,
  });
  /** The cover (its skeleton) stood over the frame, so its going is the skeleton's reveal. */
  let coverStood = false;
  /** The well holds a browser's own view, which waits in its own words. */
  const browserUp = $derived(
    paneSubject.isBrowser &&
      !paneSubject.opening &&
      !!paneSubject.artifact &&
      !!paneSubject.fleet.browserView
  );
  /** The room the last build stands in, px across. */
  let standAcross = $state(0);
  /** That room inside the stage page's gutters, px across. */
  let standInside = $state(0);
  /** How tall the cover's line last stood, px: how far under the live drawing's place the last build stands. */
  let coverLineTall = $state(0);
  /** What occupies the well, one state at a time. */
  const well = $derived(stageCover.well);
  /** A design graph's last build, in the live page's place until that has drawn, and where it can't. */
  const lastDrawing = new LastDrawing({
    across: () => pinThread.roomW,
    at: () => previewReach.startAt,
    graph: () => paneSheet.graph,
    instanceId: () => instanceId,
    // Its page drawn from that same build stands as soon.
    wanted: () =>
      onScreen &&
      paneSheet.inGraph &&
      !paneGraph.drawsBuild &&
      well.kind !== "ready",
  });
  /** The last build is what he sees: drawn, with the live page neither drawn nor on its way. */
  const buildStays = $derived(
    lastDrawing.stands && well.kind !== "ready" && well.kind !== "loading"
  );
  /** The well's state as it is drawn: no down state while the last build stands in the page's place. */
  const wellShown = $derived<WellState>(buildStays ? { kind: "ready" } : well);
  /**
   * Why what he sees is older than its code now, in words; null while it
   * isn't: that code can't be drawn (core doc-meta.ts `unbuildable`) and its
   * live stage isn't what draws it, or its files have changed and the page
   * hasn't come level with them (PaneGraph `older`).
   */
  const olderWhy = $derived.by(() => {
    const live = paneGraph.drawsBuild ? paneGraph.live === "live" : !buildStays;
    if (paneDoc.view?.unbuildable && !live) {
      return sheetWords.olderWhy;
    }
    if (!paneGraph.older) {
      return null;
    }
    return paneGraph.known ? sheetWords.olderMoved : sheetWords.olderUnsure;
  });
  /** What the cover says while the page is on its way. */
  const waiting = $derived(well.kind === "loading" ? well.waiting : null);
  /** Try again of a page on its way: a press the hub hasn't answered is asked anew, and any other loads again. */
  const coverAgain = $derived(
    paneSubject.opening ? () => pressAgain() : previewFrame.retry
  );
  /** The cover is seen: the page on its way, with something to say of it or not yet, or the last build in its place. */
  const coverSeen = $derived(well.kind === "loading" || buildStays);
  /**
   * A cover stands over the page (the loading cover, or a down state's):
   * what it covers paints nothing meanwhile. Every layer in the well is
   * clipped by the card's round corner, each on its own, so a page under
   * the cover showed through the cover's antialiased edge as a second,
   * lighter curve inside the card's ring.
   */
  const covered = $derived(well.kind !== "ready");
  /** What was pressed asked of the hub again, whose word on it hasn't come. */
  const pressAgain = () => {
    const id = paneSubject.artifactId;
    if (id !== undefined) {
      detach(paneSubject.fleet.links.openArtifact(id, instanceId), "open");
    }
  };
  /** A page stands drawn: a canvas stands on a layer of its own over the pane, and a browser keeps nothing in a doc. */
  const pageStands = $derived(
    !(covered || paneSubject.isCanvas || paneSubject.isBrowser)
  );
  /** The pane's own line: a frame's failure, else the hub not reached, else a Send no session has, where the page has no foot that says it; null with none. */
  const line = $derived.by((): PaneLineSaid | null => {
    const { failure } = paneNotice;
    if (failure) {
      return {
        message: failure.message,
        again:
          failure.again === "reload"
            ? { onclick: previewFrame.retry, pending: previewFrame.retrying }
            : undefined,
      };
    }
    if (!pageStands) {
      return null;
    }
    if (paneDoc.linkDown !== null) {
      return {
        message: commentWords.hubAway,
        again: { onclick: paneDoc.relink },
      };
    }
    const { view } = paneDoc;
    return view?.notSent &&
      changeTour.footSaysHeld !== null &&
      !(changeTour.footSaysHeld && view.notSentHeld)
      ? { message: notSent(view.notSent) }
      : null;
  });
  /** The pane's own line's height as it stands over the page's foot, 0 with none: the tools stand clear of it. */
  let lineHeight = $state(0);

  /** The project's decision page a sheet shows; null for anything else, or beside the page. */
  const decisionPage = $derived(
    sheet &&
      paneSubject.artifact?.kind === "page" &&
      paneSubject.preview?.project
      ? {
          name: paneSubject.artifact.name,
          projectId: paneSubject.preview.project,
        }
      : null
  );

  // A page's own foot bar, its Send, is what a desk's toasts stand clear of.
  $effect(() => {
    const { iframe } = previewFrame;
    if (iframe && paneSubject.artifact?.kind === "page") {
      return composerStands(
        () => onScreen && (changeTour.pageFoot ?? 0) > 0,
        () => changeTour.pageFoot ?? 0
      )(iframe);
    }
  });

  /** The title the artifact's agent wrote: the head says it, and the panel's region is named by it. */
  const artifactName = $derived(paneSubject.artifact?.title ?? "");

  /** What brings a stopped server back, for its down state's line: its stage starts it again by itself, or the person starts it. */
  const serverBack = $derived(
    paneSubject.source && serverBackOf(paneSubject.source)
  );
  /** A down state's ways back, as the kit's empty state draws them. */
  interface DownWays {
    byHand?: EmptyAct;
    cant?: string;
    onretry?: () => void;
    primary?: EmptyAct;
    secondary?: EmptyAct;
  }
  /** Its session, beside Try again, or the way by hand where it can't be asked here. */
  const sessionOpen = $derived<EmptyAct | undefined>(
    paneSubject.owner
      ? {
          href: paneSubject.fleet.sessionHref(paneSubject.owner.id),
          label: previewWords.openSession(paneSubject.ownerName.mid),
        }
      : undefined
  );
  /**
   * A frame that loaded no page, or the proxy's page naming the hop that
   * failed: Try again (a reload of the frame), and the session that serves
   * it.
   */
  const frameRetry = $derived<DownWays>({
    onretry: previewFrame.retry,
  });
  /**
   * A version that can't come back, or an unrecorded preview whose server
   * stopped, fills again only as its session makes it again (The Empty
   * Starts Work Rule): asked in that session's composer where it stands
   * beside this pane, unsent, in `words`; else its session opened.
   */
  function askAgain(words: string): DownWays {
    const composer = paneSubject.fleet.composer?.(instanceId);
    return {
      primary: {
        label: previewWords.goneAskLabel(
          composer?.agent ?? paneSubject.ownerName.mid
        ),
        onclick: () => composer?.ask(words),
      },
      cant: composer ? undefined : previewWords.goneCantAsk,
      byHand: sessionOpen,
    };
  }
  /**
   * The down state's way back: a gone version asks its session to make it
   * again, a closed one opens its session, the rest Try again; none for a
   * machine or workspace the hub says is away, whose page loads by itself
   * as the hub's next word says it is back.
   */
  const downWays = $derived.by((): DownWays => {
    switch (previewFrame.down) {
      case "gone":
        return askAgain(
          previewWords.goneAskWords(paneSubject.artifact?.title ?? "")
        );
      case "closed":
        // A closed preview comes back only as its session shows it again: no Try again.
        return {};
      case "machine":
      case "workspace":
        return previewFrame.hubHeld ? {} : frameRetry;
      case "server":
      case "hub":
      case "reach":
      case "error":
      case "crashed":
      case null:
        return frameRetry;
    }
  });
  /** The machine its down state names: the one the hub said serves it, else the session's. */
  const downMachine = $derived(
    previewFrame.hubDown?.machine
      ? named(previewFrame.hubDown.machine)
      : paneSubject.ownerMachine
  );
  /** What waits unsent from before an update, as the list marks it (pane-doc `unsent`). */
  const unsentRows = $derived.by(() => {
    const whole = new Set(paneDoc.unsentPins.map(({ pin }) => pin.id));
    return new Map(
      [...paneDoc.unsent.keys()].map((id) => [id, { whole: whole.has(id) }])
    );
  });
  /** What of comment `id` waits so, as its thread draws it; null for none. */
  const unsentIn = (id: string) => {
    const draft = paneDoc.unsent.get(id);
    return draft
      ? {
          entries: new Set(draft.pin.thread.map((entry) => entry.id)),
          whole: unsentRows.get(id)?.whole === true,
          ondelete: () => {
            if (unsentRows.get(id)?.whole) {
              return pinThread.deleteOpenPin();
            }
            paneDoc.endUnsent([id]);
            return Promise.resolve();
          },
          onsend: () => {
            pinThread.cardError = paneDoc.sendUnsent(id);
          },
        }
      : null;
  };
  const openThread = $derived(
    paneDoc.pins.find((pin) => pin.id === pinThread.openPin)?.number ?? null
  );
  $effect(() => {
    const pin = openThread;
    untrack(() => onthread?.(pin));
  });
  // The list opened (or left open) before the page is up: its code comes now.
  $effect(() => {
    if (paneMode.listOpen) {
      untrack(commentKit.loadKit);
    }
  });
  // The page is up, or its down page stands: what is drawn once it is lost comes while the hub still answers.
  $effect(() => {
    if (previewFrame.settled) {
      return untrack(downStatesAhead);
    }
  });
  /** The rail, for `/`: its search field takes the keyboard. */
  let rail = $state<ReturnType<typeof CommentRail>>();
  /** What the head's Comments counts: the comments, and the draft the page draws nowhere, which its list alone shows. */
  const stray = $derived(pinComposer.strayDraft ? 1 : 0);
  const openCount = $derived(paneDoc.openCount + stray);
  const unsentCount = $derived(paneDoc.heldCount + stray);
  /** The mode's glyph and word, for its one-button form. */
  const MODE_GLYPHS = {
    interact: IconInteract,
    comment: IconComment,
    draw: IconPen,
  } as const satisfies Record<PreviewMode, unknown>;
  const MODE_WORDS: Record<PreviewMode, string> = {
    interact: "Interact",
    comment: "Comment",
    draw: "Draw",
  };
  /** The taken-over page's layouts, as the head's switch names them. */
  const LAYOUT_SEGMENTS = [
    {
      value: "phone",
      label: browserWords.phoneLayout,
      icon: IconPhone,
    },
    {
      value: "desk",
      label: browserWords.deskLayout,
      icon: IconMonitor,
    },
  ] as const;

  const phoneHeld = new MediaQuery(PHONE_HELD_QUERY);

  /** A browser's head controls: Take over or Hand back, while held its layout switch and Reload page, and its address. */
  function browserItems(
    row: NonNullable<typeof paneBrowser.browserRow>
  ): HeadItem[] {
    const all: HeadItem[] = [];
    const shows = browserHead(row, {
      online: paneBrowser.browserMachine.online,
      viewing: paneBrowser.browserViewing,
      sheet: !!sheet,
    });
    if (shows.control) {
      all.push({
        key: "control",
        priority: HEAD_PRIORITY.control,
        bar: controlBar,
        menu: controlMenu,
        place: "prominent",
      });
    }
    // Held, the page's layout is the head's to switch, in the mode's
    // place (its centre, one glyph where the head is narrow). Reload page
    // stands in the glass on a desk, as a page's Reload does; a phone's
    // head holds Close, the switch and Hand back alone (a More beside them
    // leaves the switch no room), so there it stands at the page's foot
    // (BrowserView).
    if (row.takeover) {
      all.push({
        key: "layout",
        priority: HEAD_PRIORITY.mode,
        bar: layoutBar,
        compact: layoutCompact,
        menu: layoutMenu,
        group: true,
        place: "centre",
      });
      if (!sheet) {
        all.push({
          key: "reload-page",
          priority: HEAD_PRIORITY.reload,
          bar: reloadPageBar,
          menu: reloadPageMenu,
        });
      }
    }
    if (shows.address) {
      all.push({
        key: "address",
        priority: HEAD_PRIORITY.address,
        bar: addressBar,
        // Held, it is a field with Back: narrowed before it goes to More.
        ...(row.takeover
          ? { compact: addressCompact, grows: phoneHeld.current }
          : {}),
        menu: addressMenu,
        place: "lead",
      });
    }
    return all;
  }

  /** The head's controls in head order, each standing by the head's priority rule while there is room (side/head.ts). */
  const headItems = $derived.by(() => {
    const all: HeadItem[] =
      paneSubject.isBrowser && paneBrowser.browserRow
        ? browserItems(paneBrowser.browserRow)
        : // A design's directions: their switch in the centre, Pick the prominent action.
          directionItems(paneSheet.graphHead);
    // A decision page's one Send is its own, at its foot (its doc's
    // `ownSend`): the head stands none for it.
    if (
      paneSubject.artifact &&
      paneDoc.unsentCount > 0 &&
      !paneDoc.view?.ownSend
    ) {
      all.push({
        key: "send",
        priority: HEAD_PRIORITY.send,
        bar: sendBar,
        menu: sendMenu,
        place: "prominent",
        words: true,
      });
    }
    // What acts on an artifact as a whole (the design graph's components
    // and view, Undock) stands in the head's More, last in
    // the glass; More stands only while it holds one of them, never as an
    // empty menu (a page, a preview or an HTML design has none of the graph's).
    const documentMenu =
      !!paneSubject.artifact &&
      (!!paneSheet.graphHead?.components ||
        !!paneSheet.graphHead?.more ||
        paneCanvas.canUndock);
    if (paneSubject.isBrowser) {
      return all;
    }
    if (!paneSubject.isCanvas) {
      all.push({
        key: "comments",
        priority: HEAD_PRIORITY.comments,
        bar: commentsBar,
        menu: commentsMenu,
        count: {
          glyph: IconChat,
          n: paneMode.listOpen ? 0 : openCount,
          of: "Comments",
        },
      });
    }
    // What acts on the artifact as a whole, rare: in the head's More, last
    // in the glass.
    if (documentMenu) {
      all.push({
        key: "actions",
        priority: HEAD_PRIORITY.reload,
        bar: documentCommands,
        menu: documentCommands,
        group: true,
        place: "more",
      });
    }
    all.push({
      key: "reload",
      priority: HEAD_PRIORITY.reload,
      bar: reloadBar,
      menu: reloadMenu,
    });
    // A browser is drawn here from its stream: no page serves it to a tab.
    if (paneSubject.artifact && !paneSubject.isBrowser && !tab) {
      all.push({
        key: "open",
        priority: HEAD_PRIORITY.open,
        bar: openBar,
        menu: openMenu,
      });
    }
    return all;
  });

  export function parentEscape(event: KeyboardEvent) {
    paneKeys.parentEscape(event);
  }
  /** A design graph's card stands risen over the drawing: Escape is the graph's, to put it away. */
  export function holdsEscape(): boolean {
    return !!paneSheet.graphHead?.risen;
  }
  /** The focus on the pane's own region, which its artifact's title names. */
  export function focus(): void {
    paneLayout.section?.focus({ preventScroll: true });
  }
</script>

<svelte:window
  onkeydown={(event) => {
    paneKeys.parentEscape(event);
    paneKeys.paneKey(event);
  }}
  onmessage={pageWire.receive}
/>

<!-- A stage that went down or never drew: its own words folded under Show
     details, as RowFault folds a machine's. -->
{#snippet stageDetailsToggle()}
  <Button
    data-details
    aria-controls={stageCover.stageDetailsId}
    aria-expanded={stageCover.stageDetails}
    label={stageCover.stageDetails
      ? shellWords.hideDetails
      : shellWords.showDetails}
    onclick={() => {
      stageCover.stageDetails = !stageCover.stageDetails;
    }}
    size="sm"
    variant="ghost"
  />
{/snippet}
{#snippet stageDetailsText(said: string | null | undefined)}
  {#if said && stageCover.stageDetails}
    <p
      id={stageCover.stageDetailsId}
      data-slot="details"
      class="mt-items text-tx-2 type-code liga-none whitespace-pre-wrap wrap-anywhere"
    >
      {said}
    </p>
  {/if}
{/snippet}

<!-- The head's controls, each as the head draws it and as More's entries
     (SideSurface `items`, by the head's priority rule): the bare symbols of
     its glass, the mode in its centre, and Send (or a browser's Take over)
     the one prominent action after the glass, on the coral. -->
<!-- The artifact's title, the words its agent wrote (the panel's surface
     brief, The title), in a capsule of the head's glass as every other piece
     of it stands, so it reads over any page and leaves the page round it as
     it is. One line, cut at its end, its whole name in its tooltip. -->
{#snippet artifactTitle()}
  <BarGlass form="title">
    <BarItem
      aria-describedby={`${paneId}-line`}
      form="title"
      heading
      label={artifactName}
      tipPresses={pageWire.presses}
      ><span
        class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap text-tx type-label"
        data-slot="name-lead"
        dir="auto">{artifactName}</span
      ></BarItem
    >
  </BarGlass>
{/snippet}
{#snippet sendBar()}
  <!-- What of the page the session hasn't heard, picks and comments alike: one press sends it all. -->
  <Button
    primary={headAct === "send" ? primary : undefined}
    data-slot="send"
    aria-label={`${commentWords.send}, ${commentWords.heldWaiting(paneDoc.unsentCount)}`}
    onclick={() => paneSend.sendAll("panel-head")}
    pending={paneSend.sending}
    shape="capsule"
    title={previewWords.sendUnsent}
  >
    <PendingContent icon={IconSend} pending={paneSend.sending} />
    <span data-slot="send-label" class="in-form-compact:hidden"
      >{commentWords.send}</span
    ><span data-slot="send-count" class="num">{paneDoc.unsentCount}</span>
  </Button>
{/snippet}
{#snippet sendMenu()}
  <DropdownMenu.Item
    disabled={paneSend.sending}
    onSelect={whileIdle(
      () => paneSend.sending,
      () => paneSend.sendAll("panel-more")
    )}
  >
    <IconSend /><span>{commentWords.sendCount(paneDoc.unsentCount)}</span>
  </DropdownMenu.Item>
{/snippet}

{#snippet controlBar()}
  <!-- A browser's Take over, or Hand back while the person holds it (core `words/browser.ts`). -->
  {const holding = $derived(!!paneBrowser.browserRow?.takeover)}
  <Button
    data-slot="browser-take"
    label={holding ? browserWords.handBack : browserWords.takeOver}
    onclick={paneBrowser.browserControl}
    pending={paneBrowser.browserActing}
    pendingLabel={holding ? browserWords.handingBack : browserWords.takingOver}
    shape="capsule"
    primary={headAct === "control" && !holding ? primary : undefined}
  />
{/snippet}
{#snippet controlMenu()}
  {const holding = $derived(!!paneBrowser.browserRow?.takeover)}
  <DropdownMenu.Item
    disabled={paneBrowser.browserActing}
    onSelect={whileIdle(
      () => paneBrowser.browserActing,
      paneBrowser.browserControl
    )}
  >
    {#if holding}<IconLock />{:else}<IconGlobe />{/if}<span
      >{holding ? browserWords.handBack : browserWords.takeOver}</span
    >
  </DropdownMenu.Item>
{/snippet}

<!-- The taken-over page's layout, the head's segmented control (the
     kit's BarSegments): the phone's or the desktop's, symbols alone. -->
{#snippet layoutBar()}
  <BarSegments
    label={browserWords.layout}
    onValueChange={(next) => {
      paneBrowser.browserForm = next;
    }}
    segments={LAYOUT_SEGMENTS}
    value={paneBrowser.browserForm}
  />
{/snippet}
<!-- Where the head has no room for both segments: one bare symbol in the
     head's glass (SideSurface puts a compact centre control there), the
     glyph and the name of the layout a press gives. -->
{#snippet layoutCompact()}
  <BarItem
    icon={paneBrowser.browserForm === "phone" ? IconMonitor : IconPhone}
    label={paneBrowser.browserForm === "phone"
      ? browserWords.toDeskLayout
      : browserWords.toPhoneLayout}
    onclick={() => {
      paneBrowser.browserForm =
        paneBrowser.browserForm === "phone" ? "desk" : "phone";
    }}
    props={{ "data-slot": "browser-layout" }}
  />
{/snippet}
{#snippet layoutMenu()}
  <DropdownMenu.Group>
    <DropdownMenu.GroupHeading>{browserWords.layout}</DropdownMenu.GroupHeading>
    <DropdownMenu.RadioGroup
      onValueChange={(next) => {
        paneBrowser.browserForm = next === "phone" ? "phone" : "desk";
      }}
      value={paneBrowser.browserForm}
    >
      <DropdownMenu.RadioItem value="phone"
        ><IconPhone /><span>{browserWords.phoneLayout}</span
        ></DropdownMenu.RadioItem
      >
      <DropdownMenu.RadioItem value="desk"
        ><IconMonitor /><span>{browserWords.deskLayout}</span
        ></DropdownMenu.RadioItem
      >
    </DropdownMenu.RadioGroup>
  </DropdownMenu.Group>
{/snippet}
{#snippet reloadPageBar()}
  <BarItem
    data-slot="other"
    icon={IconRefresh}
    label={browserWords.reloadPage}
    onclick={() => paneBrowser.browserView?.reloadPage()}
  />
{/snippet}
{#snippet reloadPageMenu()}
  <DropdownMenu.Item onSelect={() => paneBrowser.browserView?.reloadPage()}>
    <IconRefresh /><span>{browserWords.reloadPage}</span>
  </DropdownMenu.Item>
{/snippet}

<!-- A browser's address, in the head's centre (BrowserAddress). -->
{#snippet address(as: "bar" | "menu", narrow = false)}
  <LateModule load={() => import("./BrowserAddress.svelte")}>
    {#snippet children({ default: BrowserAddress })}
      <BrowserAddress
        {as}
        {narrow}
        connecting={!paneBrowser.browserViewing}
        mine={!!paneBrowser.browserRow?.takeover}
        misread={paneBrowser.browserMisread}
        onback={() => paneBrowser.browserView?.goBack()}
        ongo={(typed) => paneBrowser.browserView?.goTo(typed) ?? false}
        onleave={() => paneBrowser.browserView?.leaveAddress()}
        origin={paneBrowser.browserRow?.origin ?? null}
        page={paneBrowser.browserPage}
      />
    {/snippet}
  </LateModule>
{/snippet}
{#snippet addressBar()}
  {@render address("bar")}
{/snippet}
{#snippet addressCompact()}
  {@render address("bar", true)}
{/snippet}
{#snippet addressMenu()}
  {@render address("menu")}
{/snippet}

{#snippet undockMenu()}
  <DropdownMenu.Item
    disabled={!paneCanvas.stage}
    onSelect={() => paneCanvas.giveBack(false)}
  >
    <IconUndock /><span>{previewWords.undock}</span>
  </DropdownMenu.Item>
{/snippet}

{#snippet openBar()}
  {#if paneSubject.artifact}
    <!-- This pane, its head and its tools, in a tab of its own (routes/preview/[id]). -->
    <BarItem
      data-slot="other"
      href={previewTabHref(paneSubject.artifact.id)}
      icon={IconExternal}
      label={previewWords.openInNewTab}
      props={{ rel: "noopener", target: "_blank" }}
    />
  {/if}
{/snippet}
{#snippet openMenu()}
  {#if paneSubject.artifact}
    {const artifact = $derived(paneSubject.artifact)}
    <DropdownMenu.Item>
      {#snippet child({ props })}
        <a
          {...props}
          class={[props.class, "mark-line"]}
          href={previewTabHref(artifact.id)}
          rel="noopener"
          target="_blank"
          ><IconExternal /><span>{previewWords.openInNewTab}</span></a
        >
      {/snippet}
    </DropdownMenu.Item>
  {/if}
{/snippet}

{#snippet modeBar()}
  <ModeSwitch
    mode={paneTune.on ? "tune" : paneMode.mode}
    onchange={(next) => {
      paneTune.setOn(false);
      paneMode.setMode(next);
    }}
    ontune={startTune}
    tunes={canTune}
  />
{/snippet}
{#snippet modeMenu()}
  <DropdownMenu.Group>
    <DropdownMenu.GroupHeading>{previewWords.mode}</DropdownMenu.GroupHeading>
    <DropdownMenu.RadioGroup
      onValueChange={(next) => {
        if (next === "tune") {
          startTune();
          return;
        }
        paneTune.setOn(false);
        paneMode.setMode(previewMode(next) ?? "interact");
      }}
      value={paneTune.on ? "tune" : paneMode.mode}
    >
      <DropdownMenu.RadioItem value="interact"
        ><IconInteract /><span>{previewWords.modes.interact}</span
        ><DropdownMenu.Shortcut>V</DropdownMenu.Shortcut
        ></DropdownMenu.RadioItem
      >
      <DropdownMenu.RadioItem value="comment"
        ><IconComment /><span>{previewWords.modes.comment}</span
        ><DropdownMenu.Shortcut>C</DropdownMenu.Shortcut
        ></DropdownMenu.RadioItem
      >
      <DropdownMenu.RadioItem value="draw"
        ><IconPen /><span>{previewWords.modes.draw}</span><DropdownMenu.Shortcut
          >D</DropdownMenu.Shortcut
        ></DropdownMenu.RadioItem
      >
      {#if canTune}
        <DropdownMenu.RadioItem value="tune"
          ><IconTune /><span>{previewWords.modes.tune}</span
          ><DropdownMenu.Shortcut>T</DropdownMenu.Shortcut
          ></DropdownMenu.RadioItem
        >
      {/if}
    </DropdownMenu.RadioGroup>
  </DropdownMenu.Group>
{/snippet}

<!-- The mode as one button where the tools have no room for its three
     segments (a phone, a narrow card): the chosen mode's glyph, opening the
     three. -->
{#snippet modeCompact()}
  <ModeButton
    glyph={paneTune.on ? IconTuneLinear : MODE_GLYPHS[paneMode.mode]}
    keys={canTune ? "V, C, D, T" : "V, C, D"}
    menu={modeMenu}
    word={paneTune.on ? previewWords.modes.tune : MODE_WORDS[paneMode.mode]}
  />
{/snippet}

<!-- The comment being written: in its float by its target, or, a whole-page
     comment asked from the rail beside the page, hung from the rail's glass
     (CommentRail `pageComposer`). -->
{#snippet composerBody()}
  {#if pinComposer.composing && commentKit.kit && commentKit.nextDraft}
    {const Composer = $derived(commentKit.kit.CommentComposer)}
    <Composer
      action="Comment"
      boxed={!paneLayout.floatSheet}
      chain={pinComposer.composing.chain.map((one) =>
        pinName({ anchor: one.anchor, elements: one.elements })
      )}
      chosen={pinComposer.composing.chosen}
      draft={commentKit.nextDraft}
      focus
      onchange={() => commentKit.drafts?.changed(NEXT_COMMENT)}
      onchoose={(index) =>
        pinComposer.post({ type: "cawco:compose-target", index })}
      onhold={(said) => pinComposer.comment(said, true)}
      onsubmit={(said) => pinComposer.comment(said)}
      placeholder={commentWords.composeHint}
      sendError={pinComposer.composing.error}
      sending={pinComposer.composing.sending}
      to={{ session: instanceId }}
      waits={paneDoc.linkDown !== null}
    />
  {/if}
{/snippet}

<!-- The composer beside its pill, in `room`: the pane's over a page, or one
     over a canvas's own layer. -->
{#snippet composerCard(room: Room)}
  {#if pinComposer.composing && commentKit.kit && commentKit.nextDraft}
    {const PinFloat = $derived(commentKit.kit.PinFloat)}
    <PinFloat
      bare
      box={pinComposer.composing.at?.box ?? null}
      label={commentWords.comment}
      mark={pinComposer.composing.at?.mark ?? null}
      onmoved={() => pageCover.sayCovered?.()}
      {room}
      sheet={paneLayout.floatSheet}
      slot="pin-composer"
      bind:float={pinComposer.composerFloat}
    >
      {@render composerBody()}
    </PinFloat>
  {/if}
{/snippet}

<!-- A pin's thread as its card holds it, open or a hover's alike (PinHover):
     one card; `pushed`, opened in the Comments sheet over its list, Back
     leading. -->
{#snippet thread(pin: Pin, draft: ComposerDraft, pushed = false, sheet = false)}
  {#if commentKit.kit}
    {const Card = $derived(commentKit.kit.PinCard)}
    <Card
      nameOf={paneSubject.nameOf}
      changes={(paneDoc.view?.activity[pin.id]?.length ?? 0) > 0
        ? threadChanges
        : undefined}
      marked={!!pinThread.drawnAt?.mark}
      heardBy={pin.sentTo
        ? { id: pin.sentTo.id, name: paneSubject.nameOf(pin.sentTo) }
        : null}
      {draft}
      link={pinThread.pinLink(pin.number)}
      live={pinThread.live.has(pin.id)}
      name={pin.movedAt
        ? commentWords.offPage(paneDoc.awayOf(pin.id))
        : pinName(pin)}
      away={paneDoc.awayOf(pin.id)}
      back={pushed
        ? { to: commentWords.comments, onback: pinThread.backToList }
        : undefined}
      onclose={pushed
        ? () => paneMode.showList(false)
        : () => pinThread.closeCard()}
      sheet={pushed || sheet}
      ondelete={pinThread.deleteOpenPin}
      ondeletereply={(entry) => pinThread.deleteReply(pin.id, entry)}
      ondraft={() => commentKit.drafts?.changed(pin.id)}
      onfind={() => pinThread.focusPin(pin.id, true)}
      onplace={paneMode.placeElsewhere}
      onshowmade={paneSheet.showMadeOf(pin, paneDoc.awayOf(pin.id))}
      onhold={(said) => pinThread.reply(pin, draft, said, true)}
      onreply={(said) => pinThread.reply(pin, draft, said)}
      onresolve={(resolved) => pinThread.resolvePin(resolved)}
      onretry={() => paneSend.retryPin(pin.id)}
      parent={pinThread.cardParent?.id === pin.id
        ? pinThread.cardParent.name
        : null}
      {pin}
      questions={paneSubject.fleet.threadQuestions?.(pin)}
      to={{ session: instanceId }}
      waits={paneDoc.linkDown !== null}
      placing={paneMode.placing === pin.id}
      problem={pinThread.cardError}
      sending={pinThread.replying}
      retrying={paneSend.pinsRetrying.has(pin.id)}
      whyNotSent={paneSend.notSentWhy(pin)}
      heldFor={paneSend.heldFor(pin)}
      wake={wakeCaw}
      unsent={unsentIn(pin.id)}
    />
  {/if}
{/snippet}
<!-- Caw's switch where a comment waits on him (PinCard), from the host. -->
{#snippet wakeCaw()}
  {const projectId = $derived(paneSubject.fleet.session(instanceId)?.projectId)}
  {#if projectId && paneSubject.fleet.wakeCaw}
    <LateModule load={paneSubject.fleet.wakeCaw}>
      {#snippet children({ default: CawWake })}
        <CawWake {projectId} />
      {/snippet}
    </LateModule>
  {/if}
{/snippet}
<!-- The open thread, beside the comments card (CommentsCard `thread`, `hungPin`). -->
{#snippet hungThread()}
  {#if pinThread.hungPin && commentKit.drafts}
    {@render thread(
      pinThread.hungPin,
      commentKit.drafts.draft(pinThread.hungPin.id)
    )}
  {/if}
{/snippet}
<!-- Comments: on a phone the toggle of the well's foot sheet; elsewhere
     its card, which stays while he works on the page: only Comments shuts
     it. -->
{#snippet commentsBar()}
  {#if paneLayout.railSheet || paneSubject.isCanvas}
    <CommentsButton
      count={openCount}
      down={paneDoc.linkDown ? previewWords.notReaching : null}
      label={paneMode.commentsTitle}
      onclick={() => paneMode.showList(!paneMode.listOpen)}
      open={paneLayout.railSheet ? pinThread.railSheetOpen : paneMode.listOpen}
      held={unsentCount}
      pinsShown={paneMode.pinsShown}
      answers={pinThread.unread.size}
    />
  {:else}
    <CommentsCard
      label={commentWords.comments}
      onOpenChange={(open) => paneMode.showList(open)}
      onescape={paneKeys.escape}
      open={paneMode.listOpen && paneLayout.listShown}
      thread={pinThread.hungPin && commentKit.kit && commentKit.drafts
        ? hungThread
        : null}
      threadKey={pinThread.hungPin?.id}
      threadLabel={pinThread.hungPin
        ? commentWords.numbered(pinThread.hungPin.number)
        : undefined}
    >
      {#snippet trigger(props)}
        <CommentsButton
          count={openCount}
          down={paneDoc.linkDown ? previewWords.notReaching : null}
          label={paneMode.commentsTitle}
          open={paneMode.listOpen}
          held={unsentCount}
          pinsShown={paneMode.pinsShown}
          {props}
          answers={pinThread.unread.size}
        />
      {/snippet}
      {@render railOf("beside")}
    </CommentsCard>
  {/if}
{/snippet}
{#snippet commentsMenu()}
  <DropdownMenu.Item onSelect={() => paneMode.showList(!paneMode.listOpen)}>
    <IconChat /><span>{commentWords.comments}</span>{#if openCount > 0}<span
        class="ms-auto text-tx-2 num"
        data-slot="count">{openCount}</span
      >{/if}
  </DropdownMenu.Item>
{/snippet}

{#snippet reloadBar()}
  <BarItem
    data-slot="other"
    icon={IconRefresh}
    label={previewWords.reload}
    onclick={previewFrame.reloadPage}
  />
{/snippet}
{#snippet reloadMenu()}
  <DropdownMenu.Item onSelect={previewFrame.reloadPage}>
    <IconRefresh /><span>{previewWords.reload}</span>
  </DropdownMenu.Item>
{/snippet}

<!-- The artifact's document commands, in its title's menu (ArtifactMenu
     `commands`): what acts on it as a whole. -->
{#snippet documentCommands()}
  {@render paneSheet.graphHead?.components?.()}
  <DropdownMenu.Separator />
  {@render paneSheet.graphHead?.more?.()}
  <DropdownMenu.Separator />
  {#if paneCanvas.canUndock}
    {@render undockMenu()}
  {/if}
{/snippet}

<!-- A thread's change lines, under its replies: every one the hub kept for it. -->
{#snippet threadChanges(pin: Pin)}
  <ChangeLines
    asking={changeTour.askingAgain.has(pin.id)}
    lines={(paneDoc.view?.activity[pin.id] ?? []).map(lineOfActivity)}
    onask={() => changeTour.askAgainPin(pin.id)}
    step={changeTour.stepToChange}
    unanswered={changeTour.changedNoAnswer(pin)}
  />
{/snippet}

{#snippet railOf(layout: "beside" | "sheet")}
  {#if commentKit.kit}
    {const Rail = $derived(commentKit.kit.CommentRail)}
    <Rail
      bind:this={rail}
      down={paneDoc.linkDown}
      held={paneDoc.heldCount}
      note={commentKit.noteDraft}
      noteTo={{ session: instanceId }}
      onnote={() => commentKit.drafts?.changed(HELD_NOTE)}
      onsendheld={(said) => {
        const refused = paneDoc.sendHeldNow(said);
        if (refused === null) {
          commentKit.drafts?.discard(HELD_NOTE);
        }
        return refused;
      }}
      onsendrefusedclosed={() => {
        if (paneSubject.artifactId) {
          paneDoc.keepSendRefused(paneSubject.artifactId, null);
        }
      }}
      sendRefused={paneDoc.sendRefused}
      focused={pinThread.focusedPin}
      hold={paneDoc.listHold}
      {layout}
      live={pinThread.live}
      onclose={() => paneMode.showList(false)}
      onhover={(id) => previewFrame.post({ type: "cawco:hover-pin", id })}
      onopen={pinThread.openCard}
      onpage={() => {
        if (pinThread.openPin) {
          pinThread.closeCard();
        }
        pinComposer.composingPage = true;
        previewFrame.post({ type: "cawco:compose-page" });
      }}
      onpageclose={pinComposer.cancelComposer}
      pageComposer={composerBody}
      pageOpen={pinThread.pageHung}
      onresolve={(id, resolved) => pinThread.resolvePin(resolved, id)}
      onretry={paneDoc.relink}
      onretrypin={paneSend.retryPin}
      onshown={(ids) => {
        pinThread.railOrder = ids;
      }}
      open={pinThread.openPin}
      whyNotSent={paneSend.notSentWhy}
      heldFor={paneSend.heldFor}
      unsent={unsentRows}
      ondeleteunsent={() => {
        paneDoc.endUnsent([...paneDoc.unsent.keys()]);
        return Promise.resolve();
      }}
      awayOf={paneDoc.awayOf}
      draft={pinComposer.strayDraft}
      onopendraft={() => {
        // Its composer has no pill to stand by: it stands in the page's corner, where the list would cover it.
        paneMode.showList(false);
        pinComposer.openStray();
      }}
      pins={paneDoc.pins}
      retrying={paneSend.pinsRetrying}
      unread={pinThread.unread}
      bind:filter={pinThread.listFilter}
      bind:scroll={pinThread.listScroll}
      bind:sort={paneMode.railSort}
    />
  {/if}
{/snippet}

<!-- A project's decision page in a phone's sheet: its act, where it has one,
     in the page's own foot (decisions/DecisionFoot), once the page has said
     what foot it has. -->
{#snippet decisionFoot()}
  {const { pageFoot } = $derived(changeTour)}
  {#if decisionPage && paneSubject.fleet.decisionFoot && pageFoot !== null}
    <LateModule load={paneSubject.fleet.decisionFoot}>
      {#snippet children({ default: DecisionFoot })}
        <DecisionFoot
          {...decisionPage}
          {pageFoot}
          unsent={!!paneDoc.view &&
            unsentChoices(paneDoc.view.choices, paneDoc.view.sentAt) > 0}
        />
      {/snippet}
    </LateModule>
  {/if}
{/snippet}

{#if inset}
  <!-- Inset: no head and no modes; the page as the panel draws it. -->
  <section
    data-slot="preview-pane"
    data-preview-inset
    aria-label={paneSubject.artifact?.title ?? sideWords.preview}
    class="@container flex flex-col flex-1 min-h-0"
    bind:this={paneLayout.section}
  >
    <div
      class={wellVariants({
        flush: true,
        class: "relative flex flex-col flex-1 min-h-0",
      })}
      bind:this={paneLayout.well}
    >
      {@render framed()}
    </div>
  </section>
{:else}
  <SideSurface
    of="preview"
    mode={paneSubject.isCanvas || paneSubject.isBrowser
      ? undefined
      : paneMode.mode}
    items={headItems}
    label={artifactName || sideWords.preview}
    onclose={cardClose()}
    page={pageStands && !buildStays ? pageHead.page : null}
    framed={!(paneSubject.isCanvas || paneSubject.isBrowser)}
    placement={sheet ? "sheet" : "beside"}
    subtitle={paneSheet.graphHead ? paneSheet.graphHead.line : paneDoc.headLine}
    subtitleId={`${paneId}-line`}
    {switcher}
    {switcherAt}
    titleControl={paneSubject.artifact?.title ? artifactTitle : undefined}
    bind:section={paneLayout.section}
    bind:well={paneLayout.well}
    foot={decisionPage ? decisionFoot : undefined}
  >
    {@render framed()}
  </SideSurface>
{/if}

<!-- What the drawing is to its agent's work now, a glass among the tools over
     its foot: older than it, being worked on (ChangingTag), or changed since
     he looked (ChangesTag). -->
{#snippet changesBar()}
  {#if olderWhy}
    <!-- On a phone the tools' row has no room for its words: it stands over the row's end. -->
    <div
      class="max-phone:absolute max-phone:end-0 max-phone:bottom-full max-phone:mb-items"
    >
      <BarGlass form="group" title={olderWhy}>
        <p
          class="mark-line m-0 inline-flex items-center mark-inside px-items type-label text-tx-2"
          data-slot="older-version"
        >
          <IconHistory
            aria-hidden="true"
            class="size-icon-16 flex-none"
            data-box
          />
          <span class="whitespace-nowrap">{sheetWords.older}</span>
        </p>
      </BarGlass>
    </div>
  {/if}
  {#if changing}
    <ChangingTag of={changing.of} onquestion={changing.showQuestion} />
  {/if}
  {#if changeTour.changeStops.length > 0 && !paneSubject.isCanvas}
    <ChangesTag
      at={changeTour.tour ? changeTour.tourAt : null}
      onoff={() => {
        changeTour.tour = null;
      }}
      onstep={changeTour.stepChange}
      total={changeTour.tour?.length ?? changeTour.changeStops.length}
      bind:ref={changeTour.changesTag}
    />
  {/if}
{/snippet}

<!-- The page's one frame: in the well, or in a component artifact's design
     graph's stage. A new revision loads into it, its paint held until the
     new page stands drawn: at 1% opacity, never none, or the browser gives it
     one animation frame a second (decisions/host/embed-boot.svelte.ts
     `UNSHOWN`). -->
<!-- Tune's Controls face (TuneFace), on a design graph or beside a served
     preview, loaded as Tune is first turned on. -->
{#snippet tuneFace()}
  <LateModule load={() => import("../graph/tune/TuneFace.svelte")}>
    {#snippet children({ default: TuneFace })}
      <TuneFace
        onretry={paneGraph.goLive}
        session={tune}
        starting={paneTune.starting}
      />
    {/snippet}
  </LateModule>
{/snippet}

<!-- The page runs to the card's top under the floating head (the owner's
     pins 9 and 29: the floating bar reserves no band), its content starting
     clear of the head inside its own scroll (`place.headRoom`, overlay
     `takeHeadRoom`) and ending clear of the tools; a preview, someone's own
     app, is left as it lays itself out, and its frame starts below the head
     and, but on a touch screen, moves up beneath it as the app is scrolled
     (PageHead). At the screen's foot a served page ends over the home
     indicator's room, as
     Safari lays out a page that asks for no more (`viewport-fit`): framed,
     it reads no inset of its own. A design graph's drawing runs to the
     foot, under its tools. -->
{#snippet frameTags()}
  {const servedOnFoot = $derived(!(inset || paneSheet.inGraph))}
  {#if previewReach.paneOrigin && previewFrame.frame}
    {const { src } = $derived(previewFrame.frame)}
    {#if pageHead.below && pageHead.page}
      <!-- The head's row over an app that stands below it, in the app's own colour. -->
      <div
        class="absolute inset-x-0 top-0 h-side-room bg-(--page-ground)"
        style:--page-ground={pageHead.page.ground}
      ></div>
    {/if}
    <!-- The frame itself is made by hand (frame-node.svelte.ts): an artifact's own tab hands over one already loading. -->
    <div
      class="contents"
      {@attach frameNode(previewFrame, () => ({
        // The previewed app runs on its own origin (the preview proxy's), which is the boundary: a sandbox would take the forms, popups and downloads it is being tried with.
        allow: "clipboard-write",
        host: {
          class:
            "absolute start-0 top-0 block h-over-safe-foot w-full scheme-light scheme-dark:scheme-dark bg-system-canvas opacity-1 transition-[opacity] duration-(--duration-fast) ease-out data-ready:opacity-100 data-below:frame-below-head",
          "data-ready":
            !covered && (previewFrame.loaded || previewFrame.standing !== null),
          "data-safe-bottom": servedOnFoot,
          "data-scheme": paneSubject.themedFrame ? theme.resolved : false,
          "data-below": pageHead.below,
          "data-raised": pageHead.raised,
          inert: paneMode.unheard,
        },
        place: previewFrame.place,
        src,
        title: sideWords.preview,
      }))}
    ></div>
  {/if}
{/snippet}

<!-- The design's last build where the live drawing will stand, in the
     cover's place for the page's bones: under the cover's line, never under
     anything of the panel's, on the stage's own gutter, in a scroller of its
     own. Once the live one is drawn beneath it, it moves up over the line to
     where that one stands, then goes, so nothing blank stands between. -->
{#snippet lastBuild(drawing: LastDrawn)}
  <div
    class={[
      "absolute inset-0 no-scrollbar overflow-auto fold-room-0 scheme-light scheme-dark:scheme-dark ground-here motion-safe:transition-[translate] motion-safe:duration-(--duration-fast) motion-safe:ease-out",
      lastDrawing.stands
        ? well.kind !== "ready" && "pointer-events-auto"
        : "opacity-1",
      lastDrawing.stands &&
        well.kind !== "loading" &&
        "-translate-y-cover-line",
    ]}
    data-scheme={theme.resolved}
    data-slot="last-drawing"
    data-stands={lastDrawing.stands || undefined}
    {@attach frameSize(
      (node: HTMLElement) => node.offsetWidth,
      (across) => {
        standAcross = across;
        standInside = across - 2 * numberOf("--spacing-groups");
      }
    )}
  >
    {#if standAcross > 0}
      {const width = $derived(drawing.width ?? standAcross)}
      {#key `${drawing.artifact} ${drawing.file} ${drawing.story}`}
        <!-- The stage page's gutter: beside a drawing that leaves it room (agent canvas/page-style.ts `--stage-gutter`). -->
        <div
          class={[
            "w-max min-w-full pt-groups",
            width <= standInside && "px-groups",
          ]}
        >
          <LateModule load={() => import("../graph/DirectionDrawing.svelte")}>
            {#snippet children({ default: DirectionDrawing })}
              <DirectionDrawing
                args={drawing.args}
                artifact={drawing.artifact}
                bare
                file={drawing.file}
                follow={(heard) =>
                  followDrawing(instanceId, drawing.artifact, heard)}
                name={drawing.name}
                onstood={(stood) => lastDrawing.stood(drawing.artifact, stood)}
                path={drawing.path}
                story={drawing.story}
                tell={(told) =>
                  tellDrawnShape(instanceId, drawing.artifact, told)}
                {width}
              />
            {/snippet}
          </LateModule>
        </div>
      {/key}
    {/if}
  </div>
{/snippet}

<!-- The page in the well, and what stands over it: the panel's and an
     inset's alike. -->
{#snippet framed()}
  {#if paneSubject.isCanvas}
    <!-- The canvas's stage stands over this box: its one iframe. The stage
         is a layer on the body over every page layer (CanvasStages,
         `--layer-stage`), so it can never run beneath the head's glass as a
         page in a frame does: the box starts under the head's room, and the
         head's title, controls and Close stand whatever the canvas holds. -->
    <div
      data-safe-bottom={inset ? undefined : ""}
      data-slot="canvas-slot"
      aria-hidden="true"
      class={[
        "absolute inset-x-0 bottom-safe-bottom pointer-events-none",
        inset ? "top-0" : "top-side-room",
      ]}
      bind:this={paneCanvas.canvasSlot}
    ></div>
  {:else if browserUp && paneSubject.artifact && paneSubject.fleet.browserView}
    <!-- Its stream's view, from the host, loaded where a browser is shown:
         it brings the passkey relay and the app's socket. -->
    {const artifactId = $derived(paneSubject.artifact.id)}
    <LateModule load={paneSubject.fleet.browserView}>
      {#snippet children({ default: BrowserView })}
        <BrowserView
          bind:this={paneBrowser.browserView}
          addressAtFoot={!!sheet}
          {artifactId}
          browser={paneBrowser.browserRow}
          bind:form={paneBrowser.browserForm}
          bind:misread={paneBrowser.browserMisread}
          bind:page={paneBrowser.browserPage}
          {instanceId}
          machine={paneBrowser.browserMachine}
          bind:viewing={paneBrowser.browserViewing}
        />
      {/snippet}
    </LateModule>
  {:else if !(previewReach.unopened || previewReach.unreached)}
    <!-- The frame loads once its origin answered the probe; the cover stands
         meanwhile. A component artifact's frame stands in its design graph's
         stage (the graph's chrome round it, the panel's DOM). -->
    {#if paneSheet.inGraph && paneSheet.graph}
      {const graph = $derived(paneSheet.graph)}
      <!-- Covered at 1% opacity, never none, or the browser gives the stage's
           page one animation frame a second and its drawing takes that much
           longer (decisions/host/embed-boot.svelte.ts `UNSHOWN`).
           The graph and its libraries load where a component artifact is
           shown: a page or a preview never needs them. -->
      <div
        data-slot="graph-host"
        data-covered={covered || undefined}
        class="absolute inset-0 data-covered:pointer-events-none data-covered:opacity-1"
      >
        <!-- The graph runs to the card's top under the floating head and
             takes its room on its own page (DesignGraph). What it holds (the
             person's dial values, their states, what they brought in front)
             is its artifact's: another artifact's graph starts with none. -->
        <LateModule load={designGraphModule}>
          {#snippet children({ default: DesignGraph })}
            {#key graph.artifactId}
              <DesignGraph
                bind:foot={graphFoot}
                lift={line ? lineHeight : 0}
                bind:head={paneSheet.graphHead}
                changesTools={changesBar}
                modeTools={modeBar}
                {modeCompact}
                page={graph.page}
                ask={graph.ask}
                files={graph.files}
                frame={frameTags}
                inspector={paneSheet.inspector}
                link={graph.link}
                keptDials={paneSheet.keptDials}
                artifactId={graph.artifactId}
                memory={graphMemory(graph.artifactId)}
                keptTuned={paneSheet.keptTuned}
                startFace={paneSheet.startFace}
                ondials={(values) => {
                  // His dial values are the artifact's: its doc's `dials`, which
                  // the panel's Send counts and artifact_read answers.
                  const refused = paneDoc.doc?.keep("dials", values);
                  if (refused) {
                    paneNotice.say({ message: refused, again: null });
                  }
                }}
                picked={paneSheet.keptPick}
                onpick={(key) => {
                  // His pick among a design's directions is the artifact's: its doc's `picked`, which artifact_read answers.
                  const refused = paneDoc.doc?.keep("picked", key);
                  if (refused) {
                    paneNotice.say({ message: refused, again: null });
                  }
                }}
                ontuned={(records) => {
                  // His tuning of every move is the artifact's: its doc's `tuned` map, which artifact_read answers.
                  const refused = paneDoc.doc?.keepTuned(records);
                  if (refused) {
                    paneNotice.say({ message: refused, again: null });
                  }
                }}
                spec={graph.spec}
                stale={paneDoc.linkDown !== null}
                tune={tuneFace}
                tuning={paneTune.on}
                ontune={(on) => {
                  // The face closed from its own glyph turns Tune off.
                  if (!on && paneTune.on) {
                    paneTune.setOn(false);
                  }
                }}
              />
            {/key}
          {/snippet}
        </LateModule>
      </div>
    {:else}
      {@render frameTags()}
      {#if tuneOver}
        <!-- Tune over a served preview: the face floats at the page's
             end, down to a step above the tools, as what rises in a design
             graph does, the page keeping its whole width under it; on a
             phone it rises from there at half the room. The tools' place is
             theirs before they stand and before their height is read
             (`--spacing-face-foot`). -->
        <div
          class={[
            floatingSurface({ motion: "pop" }),
            "absolute z-2 flex min-h-0 flex-col overflow-hidden bottom-face-foot px-inset pt-inset fold-room-inset",
            paneLayout.railSheet
              ? "inset-x-inset max-h-1/2"
              : "end-inset top-face-top w-72 preview-face-top",
          ]}
          style:--tools-foot="{paneLayout.toolsFoot}px"
          data-safe-bottom
          data-slot="tune-over"
        >
          {@render tuneFace()}
        </div>
      {/if}
    {/if}
  {/if}
  {#if !(paneSubject.isCanvas || browserUp)}
    <!-- The cover, whatever became of the page's address: a design's last
         build stands in it there too. -->
    <div
      data-ready={coverSeen ? undefined : ""}
      data-slot="cover"
      aria-hidden={coverSeen ? undefined : "true"}
      class={[
        "group/cover absolute inset-0 flex flex-col pt-side-room ground-here pointer-events-none transition-[opacity] duration-(--duration-fast) ease-out",
        // A last build still loading behind a state said in the well goes on drawing.
        !coverSeen &&
          (lastDrawing.shown && !lastDrawing.stands && well.kind !== "ready"
            ? "opacity-1"
            : "opacity-0"),
        // The last build moves to the live drawing's place first.
        !coverSeen && lastDrawing.stands && "delay-(--duration-fast)",
      ]}
      style:--cover-line={`${coverLineTall}px`}
      {@attach (node) => {
        // Ready, the cover and its skeleton go in the skeleton's reveal and
        // the frame comes out of its blur on the same clock (motion/curves).
        // Under the last build its bones were never seen: the live drawing takes that one's place as it stands.
        if (lastDrawing.stands) {
          coverStood = false;
        } else if (well.kind === "loading") {
          coverStood = true;
        } else if (coverStood) {
          coverStood = false;
          revealOn(node, "out");
          if (previewFrame.iframe) {
            revealOn(hostOf(previewFrame.iframe), "in");
          }
        }
      }}
    >
      <!-- Its line on the pane's inset, as the pane's empties stand
           (EmptyState pad "pane"), in a row of its own: the page's bones, or
           the last build, start under it. The row is as tall as Try again
           from the first, and keeps its height as the line goes, so what
           stands under it stays where it was. -->
      <div
        class={["flex-none p-inset pb-inside", !coverSeen && "h-cover-line"]}
        role="status"
        {@attach frameSize(
          (node: HTMLElement) => node.offsetHeight,
          (height) => {
            if (coverSeen) {
              coverLineTall = height;
            }
          }
        )}
      >
        {#if coverSeen}
          <div class="flex min-h-control-sm items-center">
            {#if waiting}
              <CoverState
                onretry={coverAgain}
                retrying={stageCover.awaited === "hub" &&
                  !paneSubject.opening &&
                  previewFrame.retrying}
                {waiting}
              />
            {/if}
          </div>
        {/if}
      </div>
      <!-- The page's bones over the cover from the press, with no grace: an
           empty panel under the title would say nothing is coming. Handed over
           as the cover goes once it is ready. -->
      <div class="relative min-h-0 flex-1">
        <SkeletonOf
          label={waitWords.preview}
          bones={pageBones}
          fill
          loading={well.kind === "loading"}
          place="files:preview-cover"
        />
        {#if lastDrawing.shown}
          {@render lastBuild(lastDrawing.shown)}
        {/if}
      </div>
    </div>
  {/if}
  <!-- What occupies the well over the frame, or in its place: one state at a time (well-state.ts). -->
  {#if wellShown.kind === "unopened"}
    <!-- The hub opened no origin for it (every preview port in use): its
         words, and Try again asks it again. -->
    <div
      data-slot="down"
      data-unopened
      class="absolute inset-0 overflow-auto ground-here fold-room-0 pt-side-room"
      role="alert"
      transition:appear
    >
      <LateModule load={downStatesModule}>
        {#snippet children({ EmptyState })}
          <EmptyState
            pad="pane"
            kind="offline"
            retry={() => {
              previewReach.addressTries += 1;
            }}
            retrying={previewReach.addressAsking}
            scene="preview-hub"
            title={previewWords.notOpenedTitle}
          >
            {#snippet line()}
              {wellShown.said}
            {/snippet}
          </EmptyState>
        {/snippet}
      </LateModule>
    </div>
  {:else if wellShown.kind === "unreached"}
    <!-- This tab can't reach the preview's own origin: what failed, by its
         own cause, its fix, and where to switch how previews are reached. -->
    <div
      data-slot="down"
      class="absolute inset-0 overflow-auto ground-here fold-room-0 pt-side-room"
      role="alert"
      transition:appear
    >
      <LateModule load={downStatesModule}>
        {#snippet children({ EmptyState })}
          <EmptyState
            pad="pane"
            kind="offline"
            retry={() => {
              previewReach.probe += 1;
            }}
            reads={false}
            retrying={previewReach.probing}
            scene="preview-machine"
            secondary={{
              href: "/config/previews",
              label: previewWords.previewSettings,
            }}
            title={previewWords.cantBeReached}
          >
            {#snippet line()}
              {previewReach.unreachedBy?.said}
              {previewWords.tryingAgain}
            {/snippet}
          </EmptyState>
        {/snippet}
      </LateModule>
    </div>
  {:else if wellShown.kind === "stage-error"}
    {const staged = $derived(wellShown.staged)}
    <!-- The stage or the server didn't start, or failed its restarts: where the page would be. -->
    <div
      data-slot="down"
      class="absolute inset-0 overflow-auto ground-here fold-room-0 pt-side-room"
      role="alert"
      transition:appear
    >
      <LateModule load={downStatesModule}>
        {#snippet children({ EmptyState })}
          <EmptyState
            pad="pane"
            actionSize="sm"
            kind="failed"
            retry={previewFrame.retry}
            reads={false}
            retrying={previewFrame.retrying}
            retryingLabel={sheetWords.tryingAgain}
            scene="preview-server"
            title={paneSubject.served
              ? sheetWords.serverDownTitle(paneSubject.served.port)
              : sheetWords.downTitle(staged.dir)}
          >
            {#snippet line()}
              {staged.runs === "sheet"
                ? sheetWords.downLine(sheetWords.toolchains[staged.toolchain])
                : sheetWords.serverDownLine}
            {/snippet}
            {#snippet more()}
              {#if staged.message}
                <!-- The stage's own words, as RowFault folds a machine's: under Show details. -->
                {@render stageDetailsToggle()}
              {/if}
              {@render stageDetailsText(staged.message)}
            {/snippet}
          </EmptyState>
        {/snippet}
      </LateModule>
    </div>
  {:else if wellShown.kind === "never-drawn"}
    <!-- On its way past the time its stage is given: never an endless cover. -->
    <div
      data-slot="down"
      class="absolute inset-0 overflow-auto ground-here fold-room-0 pt-side-room"
      data-never-drawn
      role="alert"
      transition:appear
    >
      <LateModule load={downStatesModule}>
        {#snippet children({ EmptyState })}
          <EmptyState
            pad="pane"
            actionSize="sm"
            kind="failed"
            retry={previewFrame.retry}
            reads={false}
            retrying={previewFrame.retrying}
            retryingLabel={sheetWords.tryingAgain}
            scene="preview-stalled"
            secondary={paneGraph.drawsBuild
              ? undefined
              : {
                  destructive: true,
                  icon: IconTrash,
                  label: sheetWords.remove,
                  onclick: stageCover.removeShown,
                }}
            title={paneGraph.drawsBuild
              ? sheetWords.buildNotLoadedTitle
              : sheetWords.neverDrawnTitle}
          >
            {#snippet line()}
              {paneGraph.drawsBuild
                ? sheetWords.buildNotLoadedLine
                : sheetWords.neverDrawnLine(
                    Math.round((stageCover.waitingFor ?? STAGE_READY_MS) / 1000)
                  )}
            {/snippet}
            {#snippet more()}
              {#if stageCover.stageSaid}
                <!-- The stage's own last words, folded as the down stage's are. -->
                {@render stageDetailsToggle()}
              {/if}
              {@render stageDetailsText(stageCover.stageSaid)}
              <AskHere asker={stageCover.removeAsks} at="never-drawn-remove" />
            {/snippet}
          </EmptyState>
        {/snippet}
      </LateModule>
    </div>
  {:else if wellShown.kind === "unrecorded"}
    <!-- Its server stopped, and no command to start it was kept: no Try again, only its session making it again. -->
    <div
      data-slot="down"
      data-down="unrecorded"
      class="absolute inset-0 overflow-auto ground-here fold-room-0 pt-side-room"
      role="alert"
      transition:appear
    >
      <LateModule load={downStatesModule}>
        {#snippet children({ EmptyState })}
          <EmptyState
            pad="pane"
            actionSize="sm"
            {...askAgain(
              previewWords.unrecordedAskWords(paneSubject.artifact?.title ?? "")
            )}
            kind="failed"
            scene="preview-gone"
            title={previewWords.unrecordedTitle}
          >
            {#snippet line()}
              {previewWords.unrecordedLine}
            {/snippet}
          </EmptyState>
        {/snippet}
      </LateModule>
    </div>
  {:else if wellShown.kind === "down"}
    <!-- What happened, why and the way back, where the page would be (every frame's down state): the hub's word before any frame, else the proxy's page in it. -->
    <LateModule load={downStatesModule}>
      {#snippet children({ FrameDown })}
        <FrameDown
          actionSize="sm"
          {...downWays}
          class="absolute inset-0 pt-side-room"
          hop={wellShown}
          names={{
            machine: downMachine,
            port: paneSubject.downPort,
            server: serverBack,
          }}
          retrying={previewFrame.retrying}
          retryingLabel={previewWords.reloading}
        />
      {/snippet}
    </LateModule>
  {:else if wellShown.kind === "not-loaded"}
    <!-- The browser's own error page stands in the frame: said in words, with the way back. -->
    <div
      data-slot="down"
      class="absolute inset-0 overflow-auto ground-here fold-room-0 pt-side-room"
      data-not-loaded
      role="alert"
      transition:appear
    >
      <LateModule load={downStatesModule}>
        {#snippet children({ EmptyState })}
          <EmptyState
            pad="pane"
            actionSize="sm"
            kind="failed"
            retry={previewFrame.retry}
            reads={false}
            retrying={previewFrame.retrying}
            retryingLabel={previewWords.reloading}
            scene="preview-machine"
            secondary={frameRetry.secondary}
            title={paneGraph.drawsBuild
              ? sheetWords.buildNotLoadedTitle
              : previewWords.notLoadedTitle}
          >
            {#snippet line()}
              {paneGraph.drawsBuild
                ? sheetWords.buildNotLoadedLine
                : previewWords.notLoadedLine(paneSubject.ownerMachine.mid)}
            {/snippet}
          </EmptyState>
        {/snippet}
      </LateModule>
    </div>
  {/if}
  {#if previewFrame.picking}
    <LateModule load={() => import("./PlacePick.svelte")}>
      {#snippet children({ default: PlacePick })}
        <PlacePick
          oncancel={previewFrame.cancelPick}
          onpick={previewFrame.pickedPlace}
        />
      {/snippet}
    </LateModule>
  {/if}
  {#if pinThread.railSheetDrawn && commentKit.kit}
    {const ThreadSheet = $derived(commentKit.kit.ThreadSheet)}
    <!-- The rail as the well's bottom sheet, on a phone and in a pane under
         640px: the kit's drawer (ThreadSheet's host), its grabber and two
         stops, half its room where it opens and the whole room (HIG, Sheets:
         "Include a grabber in a resizable sheet"; the medium and large
         detents), dragged below the lower one it goes, as Close does. A
         layer over the page: the frame keeps its whole box under it, so the
         page neither moves, resizes nor scrolls as it opens, drags or
         closes. A thread opened while it stands opens in it, over the list,
         Back leading (HIG, Sheets: "Display only one sheet at a time"); it
         stands aside while a composer or a place picker stands, and comes
         back as it was. In the phone's preview sheet (`sheet`) its room is
         the panel's card under its head, itself a share of the screen, and
         half of it held the bar and the lists' tabs alone: there it opens
         at its whole room, the comments under its bar, and a drag takes it
         to half. -->
    <ThreadSheet
      label={pinThread.threadPushed && pinThread.cardPin
        ? commentWords.numbered(pinThread.cardPin.number)
        : commentWords.comments}
      onclose={() => paneMode.showList(false)}
      onescape={paneKeys.escape}
      onclosed={() => {
        if (!pinThread.railSheetOpen) {
          pinThread.railSheetDrawn = false;
        }
      }}
      onmoved={() => pageCover.sayCovered?.()}
      flush
      open={pinThread.railSheetOpen}
      short={pinThread.railShort}
      tall={sheet && !pinThread.railShort}
      bind:surface={pinThread.railSurface}
    >
      {#if pinThread.threadPushed && pinThread.cardPin && commentKit.replyDraft}
        {#key pinThread.cardPin.id}
          {@render thread(pinThread.cardPin, commentKit.replyDraft, true, true)}
        {/key}
      {:else}
        {@render railOf("sheet")}
      {/if}
    </ThreadSheet>
  {/if}
  <!-- What stands over the page beside a pill, in the frame's box:
       the composer while a comment is written, and the thread once it is,
       open or uncommitted while the pointer rests on its pill. -->
  <!-- The size container a card's width reads (`--pin-card-reading-w`, two fifths of the well).
       It stands where the frame stands (a component artifact's stage, a page under the head's room), so a place the page says is a place on it. -->
  <div
    data-slot="pin-room"
    class={[
      "@container absolute pointer-events-none",
      previewFrame.frameBox
        ? "start-(--frame-x) top-(--frame-y) w-(--frame-w) h-(--frame-h)"
        : "inset-0",
    ]}
    style:--frame-x={previewFrame.frameBox
      ? `${previewFrame.frameBox.x}px`
      : undefined}
    style:--frame-y={previewFrame.frameBox
      ? `${previewFrame.frameBox.y}px`
      : undefined}
    style:--frame-w={previewFrame.frameBox
      ? `${previewFrame.frameBox.w}px`
      : undefined}
    style:--frame-h={previewFrame.frameBox
      ? `${previewFrame.frameBox.h}px`
      : undefined}
    data-mode={paneMode.mode !== "interact" && !paneSubject.isCanvas
      ? paneMode.mode
      : undefined}
    {@attach pinThread.measureRoom}
  >
    {#if !(paneSubject.isCanvas || paneSubject.isBrowser) && previewFrame.frame}
      <!-- An agent's questions on the page's elements, standing on them. -->
      <QuestionsOnPage footRoom={questionFoot} questions={paneQuestions} />
    {/if}
    {#if !(pinThread.pageHung || paneSubject.isCanvas)}
      {@render composerCard(cardRoom)}
    {/if}
    {#if cardWritings.now && commentKit.kit && paneDoc.doc && paneDoc.view && paneSubject.artifactId}
      {const CardNote = $derived(commentKit.kit.CardNote)}
      {const writing = $derived(cardWritings.now)}
      {#key `${writing.choice} ${writing.field}`}
        <CardNote
          bind:this={cardWritings.note}
          artifactId={paneSubject.artifactId}
          box={cardWritings.box}
          doc={paneDoc.doc}
          entry={paneDoc.view.choices[writing.choice]}
          onover={cardWritings.over}
          post={previewFrame.post}
          rides
          room={cardRoom}
          to={{ session: instanceId }}
          {writing}
        />
      {/key}
    {/if}
    <!-- The drawn pin's card (`drawnPin`); each pin's card is its own, so
         another's never moves to it. The pointer resting on a pill draws
         its thread here uncommitted (PinHover), and a press on the pill or
         anywhere in the card commits that same card (`oncommit`): it stays
         mounted and only its `open` holds. Where an open thread stands in
         the Comments card or sheet instead (`threadHung`, `threadPushed`),
         the hover is drawn here until it commits. -->
    {#if pinThread.cardPin && commentKit.kit && commentKit.replyDraft && !pinThread.threadPushed && !(pinThread.threadHung && pinThread.openPin)}
      {#key pinThread.cardPin.id}
        {#if paneLayout.floatSheet}
          {const ThreadSheet = $derived(commentKit.kit.ThreadSheet)}
          <!-- On a phone and under a finger, the thread is the well's
               bottom sheet, dragged between its stops (ThreadSheet): it
               opens at half its room, the page lifted so the pin's pill
               and its element stand above it (what the comment is about
               in view), and goes to the whole room on a drag. -->
          <ThreadSheet
            label={commentWords.numbered(pinThread.cardPin.number)}
            onclose={() => pinThread.closeCard()}
            onclosed={() => {
              if (!pinThread.openPin) {
                pinThread.closingPin = null;
              }
            }}
            onmoved={() => pageCover.sayCovered?.()}
            flush
            open={pinThread.openPin !== null}
            short={pinThread.placingThread}
            bind:surface={pinThread.cardFloat}
          >
            {@render thread(
              pinThread.cardPin,
              commentKit.replyDraft,
              false,
              true
            )}
          </ThreadSheet>
        {:else}
          {const PinFloat = $derived(commentKit.kit.PinFloat)}
          {const pinId = $derived(pinThread.cardPin.id)}
          {const hovered = $derived(pinHover.hoverPin?.id === pinId)}
          <PinFloat
            box={pinThread.drawnAt?.box ?? null}
            label={commentWords.numbered(pinThread.cardPin.number)}
            mark={pinThread.drawnAt?.mark ?? null}
            oncommit={hovered ? () => pinThread.openCard(pinId) : undefined}
            onclosed={() => {
              if (!pinThread.openPin) {
                pinThread.closingPin = null;
              }
            }}
            onrest={hovered ? pinHover.restOn : undefined}
            open={pinThread.openPin !== null || pinHover.hoverPin !== null}
            pin={pinThread.cardPin.number}
            room={cardRoom}
            slot="pin-card"
            bind:float={pinThread.cardFloat}
          >
            {@render thread(pinThread.cardPin, commentKit.replyDraft)}
          </PinFloat>
        {/if}
      {/key}
    {/if}
  </div>
  {#if paneSubject.isCanvas && paneCanvas.canvasBox}
    <!-- A canvas stands on its own layer over the panel (CanvasStages):
         the composer of a Comment on its ink stands in a room over that
         layer, in the canvas's box, so a place the canvas says is a place
         on it. -->
    <div
      data-slot="canvas-pin-room"
      class="@container fixed z-(--layer-float) pointer-events-none left-(--frame-x) top-(--frame-y) w-(--frame-w) h-(--frame-h)"
      style:--frame-x={`${paneCanvas.canvasBox.x}px`}
      style:--frame-y={`${paneCanvas.canvasBox.y}px`}
      style:--frame-w={`${paneCanvas.canvasBox.w}px`}
      style:--frame-h={`${paneCanvas.canvasBox.h}px`}
      {@attach topLayer}
    >
      {@render composerCard({
        w: paneCanvas.canvasBox.w,
        h: paneCanvas.canvasBox.h,
        top: 0,
        foot: 0,
      })}
    </div>
  {/if}
  {#if line}
    <!-- The pane's own line, over the page's foot. -->
    <div
      data-slot="failure"
      data-pane-failure
      data-safe-bottom
      {@attach frameSize(
        (node: HTMLElement) => node.offsetHeight,
        (height) => {
          lineHeight = height;
        }
      )}
      class="absolute inset-x-0 bottom-0 p-inset pb-safe-inset"
      transition:appear
    >
      <PaneLine said={line} />
    </div>
  {/if}
  <!-- Drawn once the page said its own foot bar, where it stands from its
       first paint. A question docked at the page's foot stands where the
       tools do: they step aside until it is answered. -->
  {#if !(paneSubject.isCanvas || paneSubject.isBrowser || paneSheet.inGraph || (paneQuestions.walk.docked && paneQuestions.walk.open)) && changeTour.pageFoot !== null}
    <PreviewTools
      away={typingInPage || pageCover.keys > 0}
      lift={Math.max(changeTour.pageFoot, line ? lineHeight : 0)}
      scheme={pageStands ? pageHead.page?.scheme : undefined}
      bind:height={changeTour.toolsHeight}
    >
      {@render modeBar()}
      {@render changesBar()}
    </PreviewTools>
  {/if}
{/snippet}
