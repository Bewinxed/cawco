<script lang="ts">
  import type { AwayNote } from "@cawco/core/away-note";
  import { artifactQuestionOf } from "@cawco/core/changing";
  import { detach } from "@cawco/core/detach";
  import type { HarnessKind } from "@cawco/core/harness/kinds";
  import { descriptorOf } from "@cawco/core/harness/kinds";
  import { traitsOf } from "@cawco/core/harness/traits";
  import { harnessSpec } from "@cawco/core/harness-refusal";
  import type { CanvasPiece, PreviewPiece } from "@cawco/core/option-pieces";
  import type {
    ParkedCard,
    ParkedDirection,
    ParkedItem,
    ParkedPick,
  } from "@cawco/core/parked";
  import { planProgress } from "@cawco/core/plan";
  import { questionsOf } from "@cawco/core/question";
  import type { PermissionResult } from "@cawco/core/session-messages";
  import { planWords } from "@cawco/core/words/plan";
  import { CONTINUED_IN } from "@cawco/core/words/relaunch";
  import { conversationGoneWords } from "@cawco/core/words/session-ends";
  import { toolUpdateWords } from "@cawco/core/words/tool-updates";
  import { transcriptWords } from "@cawco/core/words/transcript";
  /**
   * One conversation, whole: the identity header, the transcript (Chat) or its
   * graph (Flow), and the floating composer, grown into any parked permission
   * or question. Held per open tab by the session layout, so its
   * scroll offset and half-typed message survive a switch — nothing here
   * unmounts on navigation.
   *
   * The composer is not drawn here: the group draws one for all of its
   * conversations, so a tab switch or a swipe changes the transcript and
   * never the box being typed in. This pane lends that composer its session
   * (`composer-dock.svelte.ts`). Only the server's first paint, which has no
   * group composer yet, draws one here. The half-typed message is this
   * pane's either way — `draft` below.
   *
   * Docked in a project's panel (`docked`, ProjectConversation) it is no tab
   * of a group: it draws its own composer on the panel's draft, follows its
   * stream while the panel shows it, and stands nothing beside it. A
   * project's conversation is Caw's (session-status.ts `cawOf`, or docked):
   * its agent is named Caw and his face marks its turns. The panel's bar
   * floats over its top (BarFloat): the transcript clears it at rest
   * (Transcript `headRoom`) and the bar draws the scroll edge under it, so
   * the pane draws none of its own and leaves its head's scope to the
   * panel.
   */
  import { type Snippet, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { presenceDocked } from "#lib/cawco/presence.js";
  import { Alert, AlertDescription } from "#lib/components/ui/alert/index.js";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import { Unfold } from "#lib/components/ui/collapsible/index.js";
  import { EmptyState } from "#lib/components/ui/empty/index.js";
  import HeadFade from "#lib/components/ui/scroll-edge/head-fade.svelte";
  import { TryAgain } from "#lib/components/ui/try-again/index.js";
  import { crossIn, crossOut, crossOutWith } from "#lib/platform/arrives.js";
  import { firstRender } from "#lib/platform/first-render.svelte.js";
  import { dur } from "#lib/platform/motion/curves.svelte.js";
  import { newestRead } from "#lib/platform/newest-read.js";
  import { drawsServed } from "#lib/platform/served-root/served-root.js";
  import { track } from "#lib/platform/track.js";
  import { browser } from "$app/env";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { frameSize } from "../platform/frame-observer";
  import { failureWords } from "../platform/hub-read";
  import { pickDrafts, questionDrafts } from "./ask-drafts.svelte";
  import { cleanDetail } from "./command-detail";
  import type { AnswerHeard } from "./decisions/host/page.svelte";
  import { askFirst, firstAskLabel, startWhere } from "./empty-asks";
  import { findIn } from "./find/conversation-find.svelte";
  import { fleetCommands, refreshFleetCommands } from "./fleet-commands.svelte";
  import { FOLDS_ARRIVAL_QUERY } from "./folds-arrival";
  import DirectionDrawing from "./graph/DirectionDrawing.svelte";
  import { followDrawing, tellDrawnShape } from "./graph/design-drawing";
  import { openDirection } from "./graph/direction-open.svelte";
  import HarnessBlock from "./HarnessBlock.svelte";
  import { harnessBlockOf } from "./harness-block.svelte";
  import CawFace from "./home/CawFace.svelte";
  import { chatAsks } from "./home/chat-asks.svelte";
  import {
    type ConversationItem,
    home,
    instanceTitle,
    type WaitingItem,
  } from "./home/home-state.svelte";
  import { connectionStore } from "./hub/socket.svelte";
  import { rowHref } from "./links";
  import { minimizedCards, noteCardId } from "./minimized-cards.svelte";
  import MoveWait from "./move/MoveWait.svelte";
  import { moveOf } from "./move.svelte";
  import { notCaughtUp, paneSaid } from "./pane-said.svelte";
  import CardPiece from "./parked/CardPiece.svelte";
  import { followPiece } from "./parked/card-media";
  import { ParkedQueue, provideParked } from "./parked/parked-queue.svelte";
  import { planShows } from "./plan";
  import PlanPane from "./plan/PlanPane.svelte";
  import PlanRing from "./plan/PlanRing.svelte";
  import { PlanRead } from "./plan/plan-read.svelte";
  import {
    listTasks,
    movesFrom,
    moveTask,
    readStages,
    type StagesView,
    type TaskSummary,
    type TaskView,
  } from "./project-tasks";
  import RegionBoundary from "./RegionBoundary.svelte";
  import { openArtifactIn } from "./reference-open.svelte";
  import { planAsked } from "./reference-things.svelte";
  import type { SendExtras } from "./send-store";
  import { provideSessionHere } from "./session-here";
  import { sessionNamed } from "./session-names.svelte";
  import { cawOf } from "./session-status";
  import FailedSurface from "./side/FailedSurface.svelte";
  import { pageAnchorOf } from "./side/page-anchor";
  import SideSplit from "./side/SideSplit.svelte";
  import { setSkills, skillsOf } from "./skill-chips";
  import { withFleetCommands } from "./slash-commands";
  import { asksStore } from "./stores/asks.svelte";
  import { awayNotesStore } from "./stores/away-notes.svelte";
  import {
    boardStore,
    machineConnected,
    machineName,
  } from "./stores/board.svelte";
  import {
    changingStore,
    composerIdOf,
    raiseChanging,
    readChanging,
  } from "./stores/changing.svelte";
  import { commandFault, submitCommand } from "./stores/commands.svelte";
  import { sendFailureNotice } from "./stores/ledger.svelte";
  import { offersStore } from "./stores/offers.svelte";
  import { openAsksStore } from "./stores/open-asks.svelte";
  import { parkedStore } from "./stores/parked.svelte";
  import { plansStore } from "./stores/plans.svelte";
  import {
    loadMcpServers,
    refreshCommands,
  } from "./stores/session-detail.svelte";
  import type { ForkSource } from "./stores/session-start.svelte";
  import { holdForStart } from "./stores/session-start.svelte";
  import {
    type BlockedRequest,
    hydrate as fillKnown,
    type PendingPermission,
    type ReadFault,
    type SessionState,
    sessionsStore,
  } from "./stores/sessions.svelte";
  import { resumeStored, storedStore } from "./stores/stored.svelte";
  import {
    openSession,
    unwatchDelegate,
    watchDelegate,
  } from "./stores/subscriptions.svelte";
  import { tickersStore } from "./stores/tickers.svelte";
  import {
    clearReadFault,
    faultMessage,
    keepServedAway,
    keepServedPage,
    type ReadCause,
    readTranscript,
    reconnectingNow,
    type ServerTail,
    servedFaultOf,
    waitsForHub,
  } from "./stores/transcript-reads.svelte";
  import { seededSession } from "./stores/transcripts.svelte";
  import type { SuggestCandidate } from "./suggest.svelte";
  import {
    type Beside,
    besideOf,
    putAway,
    standBeside,
  } from "./tasks/beside.svelte";
  import { provideBeside } from "./tasks/beside-here";
  import TaskPane from "./tasks/TaskPane.svelte";
  import { AskRun } from "./transcript/ask-run.svelte";
  import Behind from "./transcript/Behind.svelte";
  import Composer from "./transcript/Composer.svelte";
  import ConnectCard from "./transcript/ConnectCard.svelte";
  import {
    ComposerDraft,
    paneDrafts,
  } from "./transcript/composer-draft.svelte";
  import { composerFleet } from "./transcript/composer-fleet";
  import type {
    StackLayer,
    StackNote,
    StackOffer,
  } from "./transcript/composer-stack.svelte";
  import { connectReveal } from "./transcript/connect-sign-ins.svelte";
  import type { ComposerFoot } from "./transcript/dock-foot.svelte";
  import FootFade from "./transcript/FootFade.svelte";
  import { takeFirstFoot } from "./transcript/first-measured";
  import { followSends } from "./transcript/follow-sends.svelte";
  import type { ComposerAsk, ParkedAsk } from "./transcript/grown-ask.svelte";
  import { keepDraft } from "./transcript/keep-draft.svelte";
  import { parkedAsks } from "./transcript/present";
  import { speakerName } from "./transcript/speaker";
  import Transcript from "./transcript/Transcript.svelte";
  import TranscriptWaiting from "./transcript/TranscriptWaiting.svelte";
  import { setVoice } from "./turn/voice";
  import {
    composerIdOfRow,
    type WaitingAsk,
    type WaitingRow,
    waitingAsk,
    waitingTitle,
  } from "./waiting/rows";
  import { servedWaitsOf } from "./waiting/served-waits";
  import { SessionWaiting } from "./waiting/session-waiting.svelte";
  import WaitingCard from "./waiting/WaitingCard.svelte";
  import WaitingChip from "./waiting/WaitingChip.svelte";
  import ConnectionWave, {
    CONNECTION_WAVE,
    CONNECTION_WAVE_NIGHT,
    CONNECTION_WAVE_TINT,
  } from "./wave/ConnectionWave.svelte";
  import { DistortionWave } from "./wave/distortion-wave.svelte";
  import {
    type ComposerBinding,
    composerBindings,
    servedBindings,
  } from "./workspace/composer-dock.svelte";
  import { settleWhile } from "./workspace/dock.svelte";
  import { keptDraft } from "./workspace/kept-drafts";
  import { layoutPolicy } from "./workspace/layout-policy.svelte";
  import { workspaceOnScreen } from "./workspace/on-screen";
  import { widthShare } from "./workspace/tree";
  import { workspace } from "./workspace/workspace.svelte";

  const primary = claimPrimary();

  let {
    viewId,
    browsing,
    browsingCwd,
    browsingHarness,
    visible,
    reached = false,
    active,
    seen = true,
    focused,
    serverTail = null,
    docked,
    afterRows,
    afterRowsAtWork = false,
    unborn = false,
    asksElsewhere,

    /** Whether this pane is on screen at all — governs row building. */
    /**
     * Whether this pane is the one being worked in. Defaults to `visible`,
     * so a single-pane layout behaves exactly as it always has.
     */
    /**
     * The newest transcript page the SERVER read, handed down by value. The
     * layout captures the page's data once per real navigation and gives it
     * to the one pane it was loaded for; every other pane reads its own.
     */
  }: {
    viewId: string;
    browsing: string | null;
    browsingCwd: string;
    /** The stored conversation's harness; its address is none without it. */
    browsingHarness: HarnessKind | undefined;
    visible: boolean;
    /** A press is reaching for it, still out of sight: its transcript builds now, to be shown by the click (warm `ahead`). */
    reached?: boolean;
    /** Its group's active tab (PaneHost). */
    active: boolean;
    /** Its group is one the person sees: any on a grid, the one in front on a deck (PaneLeaf). */
    seen?: boolean;
    focused?: boolean;
    serverTail?: ServerTail | null;
    /**
     * Drawn in a project's panel (ProjectConversation), not as a tab: its
     * composer writes on the panel's `draft`, so half-written words outlive
     * the panel being put away. `headRoom`: how far the panel's floating
     * bar stands over the transcript's top, a CSS length.
     */
    docked?: {
      draft: ComposerDraft;
      headRoom?: string;
      /** Its composer sent to the session: the panel reads what rode the send (a suggestion pressed). */
      onsent?: () => void;
    };
    /** What stands at the transcript's end, after its last row (a project's setup element, SetupWell). */
    afterRows?: Snippet;
    /** What stands after the rows says the agent is at work: the bare working line stands down (Transcript). */
    afterRowsAtWork?: boolean;
    /**
     * A session a start is still making (a project conversation's, CawLead
     * `startingId`): nothing reads or follows it until the start has named
     * it, so its transcript is what this tab drew of it (the person's first
     * words), never a read of a session not there yet.
     */
    unborn?: boolean;
    /**
     * Asks another surface on the page draws and answers (a project's
     * questions on its board before setup, SetupScene): the composer does
     * not grow into them while it does.
     */
    asksElsewhere?: (request: PendingPermission) => boolean;
  } = $props();

  /** The side surface has this pane's whole width (SideSplit), or is sliding to it: the transcript is out of reach, and its composer with it. */
  let pageAway = $state(false);
  /** The width the transcript's words keep while the side surface has the whole pane, in px; 0 beside it (Split). */
  let pageHold = $state(0);
  /**
   * The pane's width as the layout below reads it: read as the pane mounts,
   * so the first frame painted is the split or the sheet the pane's width
   * asks for, and a change in the next frame (frameSize). Read inside a
   * ResizeObserver delivery, a pane crossing 900px swapped the split for the
   * sheet there, mounting panes observed at a depth the delivery had passed
   * ("ResizeObserver loop completed with undelivered notifications").
   * With it the room the grid fills, read off the box round it: the grid has
   * no box of its own on a desk.
   */
  let measured = $state.raw({ grid: Number.POSITIVE_INFINITY, width: 0 });
  const measurePane = frameSize(
    (node: HTMLElement) => ({
      grid:
        node.closest('[data-slot="pane-grid"]')?.parentElement?.clientWidth ??
        Number.POSITIVE_INFINITY,
      width: node.clientWidth,
    }),
    (value) => {
      measured = value;
    }
  );
  /** This conversation's share of the grid's width, 0 to 1: the whole docked, and in a deck, whose groups stand one at a time. */
  const share = $derived.by(() => {
    const leaf = docked || layoutPolicy.deck ? null : workspace.leafOf(viewId);
    return (leaf && widthShare(workspace.root, leaf.id)) ?? 1;
  });
  /**
   * The width the layout below goes by: the pane's as measured, or its share
   * of the grid where that is less. A split gives the share in the update
   * that makes it, and the pane is measured at it only once it stands
   * there: gone by that alone, the page beside kept its place down to the
   * line, the conversation was drawn at 265px of a 589px pane, and every row
   * wrapped again as the page went. As a split closes, the width measured:
   * the page comes back beside the words once there is room for both.
   */
  const laidWidth = $derived(Math.min(measured.width, measured.grid * share));
  const phone = $derived(laidWidth > 0 && laidWidth < 900);
  /** The side surface is the bottom drawer, not the split; null until the pane is measured (layoutPolicy.sideDrawer). */
  const drawer = $derived(layoutPolicy.sideDrawer(laidWidth));
  /** The plan its ring opens on the composer's stack (PlanPane). */
  let planOpen = $state(false);
  // A plan with nothing left to show takes its open plan with it.
  $effect(() => {
    if (!planProgressNow) {
      planOpen = false;
    }
  });
  // A plan's or a step's chip asked for this session's plan (reference-things.svelte.ts `askPlan`): it opens on the composer's stack, and PlanPane brings the step into view.
  $effect(() => {
    if (planProgressNow && planAsked(viewId)) {
      openPlan(true);
    }
  });
  /** The plan opens or shuts; open, the list of what waits shuts, one standing at a time. */
  function openPlan(open: boolean): void {
    planOpen = open;
    if (open) {
      waitList.shown = false;
    }
  }
  /**
   * What the first paint measured the composer standing over this pane's
   * foot at before the page was drawn, where the page hydrates the server's
   * (first-measured.ts): the room past the transcript's end and the
   * composer's rows start there, so the first screen's rows stay where they
   * were drawn, clear above the cards.
   */
  const firstFoot = untrack(() => takeFirstFoot(viewId));
  /** How far what stands on the composer rises past its rows (the grown ask, find's places): the transcript keeps that much room past its end. */
  let parkedRoom = $state(firstFoot?.rises ?? 0);
  /** The composer's stack's move now, whose clock the rows ride coming down into the room a card leaves (Transcript `footMove`). */
  let footMove = $state.raw<ComposerFoot["move"]>();
  /** The person taps through a run of asks on the composer (ComposerFoot `holds`): the transcript holds still under the cards (Transcript `footHolds`). */
  let footHolds = $state(false);
  /** What of `parkedRoom` the tray row's riders are not carried over (ComposerFoot `over`). */
  let latestOver = $state(firstFoot?.over ?? 0);
  /** The transcript's foot fade (FootFade) and what stands over it (Transcript `latest`), which the composer's stack carries with the tray row. */
  let footFade = $state<HTMLElement>();
  let latest = $state<HTMLElement>();
  const riders = $derived([footFade, latest].filter((node) => !!node));
  /**
   * The composer's rows over this conversation's foot as last drawn while it
   * was in front (Composer's `rows`: its panel, a minimized question's bar
   * and a longer draft included); 0 until then.
   */
  let composerRows = $state(firstFoot?.rows ?? 0);
  /** The session's plan has something to show: its ring opens it (SideSplit). */
  const plan = $derived(plansStore.planOf(viewId));
  const planProgressNow = $derived(
    planShows(plan) && plan ? planProgress(plan) : null
  );

  /*
   * A task standing beside the session (tasks/beside.svelte.ts): a task or
   * to-do chip pressed in its transcript stood it there, or its review
   * opened the session that worked it. A docked conversation stands nothing
   * beside it, so its chips open the task's page. Its project's tasks and
   * stages are read for the pane, again when they change; a read the hub
   * refused is said in the side card's failure (FailedSurface) with Try
   * again.
   */
  provideBeside(() => (docked ? null : viewId));
  /**
   * Every chip in the pane stands in this conversation, outside its
   * transcript as much as in it: in the composer it draws itself (docked,
   * or the server's first paint) and the question card grown out of it, the
   * away note over it, a page in its panel. Pressed there, it opens its artifact
   * on the panel on screen (reference-open.svelte.ts `openReference`). The
   * group's composer is a root of its own, and stands in the conversation
   * it is lent by (DockComposer, the binding's `session`).
   */
  provideSessionHere(() => viewId);
  const beside = $derived(besideOf(viewId));
  /**
   * The task the card draws: the one beside, else the one just put away,
   * so its card slides down with the task in it (SideSplit draws it while
   * the surface closes), as a closing preview keeps its page.
   */
  let besideLast = $state<Beside | null>(untrack(() => beside));
  $effect(() => {
    if (beside) {
      besideLast = beside;
    }
  });
  const besideDrawn = $derived(beside ?? besideLast);
  /** The project's tasks and stages as last read, for the project they were read for. */
  let besideRead = $state<{
    projectId: string;
    tasks: TaskSummary[];
    stages: StagesView;
  } | null>(null);
  let besideProblem = $state<{ projectId: string; words: string } | null>(null);
  /** What the card has read of the drawn task's project: its tasks and stages, or the hub's refusal. */
  const besideStages = $derived(
    besideRead && besideRead.projectId === besideDrawn?.projectId
      ? besideRead
      : null
  );
  const besideRefused = $derived(
    besideProblem && besideProblem.projectId === besideDrawn?.projectId
      ? besideProblem.words
      : null
  );
  /** The to-do its chip named, a new one at each press. */
  const besideTodo = $derived(
    besideDrawn?.todo ? { id: besideDrawn.todo } : null
  );
  const besideReads = newestRead();
  async function readBeside(projectId: string): Promise<void> {
    const newest = besideReads.next();
    try {
      const [{ tasks }, stages] = await Promise.all([
        listTasks(projectId),
        readStages(projectId),
      ]);
      if (newest()) {
        besideRead = { projectId, tasks, stages };
        besideProblem = null;
      }
    } catch (error) {
      if (newest()) {
        besideProblem = { projectId, words: failureWords(error) };
      }
    }
  }
  $effect(() => {
    const projectId = beside?.projectId;
    if (!projectId) {
      return;
    }
    track(tickersStore.tasksChangedOf(projectId));
    untrack(() => {
      detach(readBeside(projectId), "read the task beside");
    });
  });
  /** Another task (an edge, a blocker) in this one's place. */
  function showBeside(taskId: string): void {
    if (beside) {
      standBeside(viewId, { projectId: beside.projectId, taskId });
    }
  }
  async function moveBeside(taskId: string, stage: string): Promise<TaskView> {
    const projectId = beside?.projectId ?? "";
    const moved = await moveTask(projectId, taskId, stage);
    detach(readBeside(projectId), "read the task beside");
    return moved;
  }

  /** The hub answered 404: no row, no stored file, no machine that knows the id. */
  let missing = $state(false);
  /**
   * This pane's own read has answered, so what the server said about its
   * read (`servedFault`) no longer speaks for it.
   */
  let readAnswered = $state(false);
  /** Bumped by Retry: the one thing that re-runs the read after it has failed. */
  let attempt = $state(0);
  /**
   * Why the next pass of the read reads: an open, or what bumped `attempt`.
   * A retry reads whether or not the stream is followed: a reset that failed
   * left it subscribed and waiting on this very read.
   */
  let nextCause: ReadCause = "open";

  /**
   * Whether the hub holds this id as a running session. This, not the tab's
   * remembered context, is what decides the tense of the read: a live session
   * is subscribed to and its frames reconciled behind the history; a stored one
   * is only read. The old `browsing === null` test stood in for it and was
   * wrong for every live session opened from the sidebar, which arrived with a
   * context and so was never opened at all.
   */
  const isLive = $derived(boardStore.rowOf(viewId) !== undefined);

  /**
   * A session stands behind this id: a row this browser holds, or one the
   * hub's names hold, which hold every session it ever started however long
   * ago it left the board (session-names `sessionNamed`). Null, so false,
   * while the hub's names are asked.
   */
  const isSession = $derived(sessionNamed(viewId) !== null);
  /**
   * Asks the hub holds under this id with no session behind it (a project's
   * memory proposal, hub memory.ts). A session's own ask is never one, on
   * the board or off it: a routine's conversation aged off the board with
   * a question out was taken for one, and its pane drew the ask in its
   * composer and nothing else for good, no rows, no wait, no fault
   * (2026-12-18).
   */
  const rowless = $derived(
    isSession ? [] : parkedAsks(sessionsStore.session(viewId)?.pending ?? [])
  );
  /**
   * An ask is answered where it was made: a delegate type proposal opens
   * the session that proposed it, drawing it in its composer. This tab goes there.
   */
  const madeIn = $derived(
    rowless.find((one) => one.originInstanceId)?.originInstanceId ?? null
  );
  $effect(() => {
    const to = madeIn;
    if (to && !docked) {
      untrack(() => workspace.retarget(viewId, to));
    }
  });
  /**
   * An ask made in no conversation: the pane is that ask's card and nothing
   * else. No
   * transcript is read and no "no such session" is said; the composer is
   * the card (it grows into the ask). Kept once seen, so the pane does not
   * read or say anything in the moment between the answer and its close,
   * for as long as no session is named by the id: one seen while the
   * hub's names were still asked is the session's own, and its pane is its
   * conversation once they answer.
   */
  const asking = $derived(rowless.some((one) => !one.originInstanceId));
  let askHeld = $state(false);
  const askAlone = $derived(asking || (askHeld && !isSession));
  // Answered (or settled anywhere), the pane closes as its tab's own close
  // does: back to the tab it was opened from, else a neighbour (workspace
  // `close`).
  $effect(() => {
    const now = asking;
    const row = isSession;
    untrack(() => {
      if (now) {
        askHeld = true;
      } else if (askHeld && !row && !docked) {
        workspace.close(viewId);
      }
    });
  });

  /**
   * This session's project is moving to its machine for it (move.svelte.ts).
   * Until the move starts it its row is `moving` and there is nothing to
   * read: the staged wait is the whole pane. Once it starts, the wait stays
   * over the transcript until that has drawn, then fades from over it.
   */
  const move = $derived(moveOf(viewId));
  const prestart = $derived(!!move && move.stage !== "started");

  /**
   * Reads a conversation's transcript: one page read, addressed by the id
   * alone. The hub resolves the id — a live row to its key, anything else to
   * whichever machine holds the file — and every way this ends is a named
   * state.
   */
  async function readHistory(
    id: string,
    cause: ReadCause,
    fresh = false
  ): Promise<void> {
    const outcome = await readTranscript(id, cause, fresh);
    // Each outcome replaces what the last read said, and only an outcome
    // does: a read in flight leaves the pane showing what it showed. Why a
    // read failed is the session's `readFault`, which every read of this view
    // writes, the ones the store makes by itself too (`readFailed`).
    readAnswered = true;
    if (!outcome.ok) {
      // 404 is an answer, not a fault: nothing the hub or any machine holds
      // goes by this id. Retrying would ask the same question.
      missing = outcome.status === 404;
      return;
    }
    // Skipped means another read already holds this view; its outcome is the
    // one that counts (the store's, `blank`), and this one has nothing to say.
    if (outcome.skipped) {
      return;
    }
    missing = false;
  }

  // Bring the conversation into being: a stored session reads its transcript
  // back, a live one is opened (subscribed) and read back to what it said
  // before this tab joined.
  //
  // Deliberately untracked around the store. Both calls read AND write the
  // session's own `messages` / `loading`, so a plainly-tracked effect re-runs
  // itself on the transcript it just published; the URL this pane was opened
  // with, whether the hub holds it live, plus an explicit retry, are the only
  // things that should start a read.
  $effect(() => {
    const id = viewId;
    const cwd = browsingCwd;
    const harness = browsingHarness;
    const hint =
      browsing && harness ? { machineId: browsing, cwd, harness } : null;
    const running = isLive;
    track(attempt);
    // A session its project is still moving for has nothing to read yet;
    // this runs again the moment the move starts it. An ask standing alone
    // has no transcript at all.
    // A tab the hub has not named yet (workspace `named`) is read once it
    // has: an id that names nothing is dropped, never read.
    if (!id || prestart || unborn || askAlone || !workspace.named(id)) {
      return;
    }
    // Retry the read once the hub can actually answer. On a reload the effect
    // first runs while the socket is still reconnecting — a live session's
    // machineId isn't known yet and a stored read can't reach the socket.
    // Tracking the connection and the live session's machineId (neither
    // written by the read below) re-runs this the moment it becomes
    // answerable, so the transcript reads back instead of staying empty.
    track(connectionStore.status);
    track(sessionsStore.session(id)?.machineId);
    untrack(() => {
      // What the last read said stands while this pass reads again: a
      // reconnect re-reads behind a "no session" or an offline card, and
      // only the read's own outcome replaces it (`readHistory`).
      //
      // A running session is opened — hydrated from its row and subscribed to
      // — on every pass, and ahead of the guard below: the guard skips a pane
      // whose read landed before the hub's rows arrived, and that pane would
      // otherwise never subscribe. Opening is idempotent; reading is not.
      if (running || !hint) {
        openSession(id);
      }
    });
    // A pane the reader RETURNS to needs no re-read: the store kept ingesting
    // while the tab was hidden (only the transcript's row-building froze), so
    // re-reading replaced a full transcript with the tail chunk — content
    // collapsed, scrollTop clamped, the view lurched, and the follow rode the
    // rebuild. That was the tab-switch scroll hijack. The stream heals any gap
    // on its own.
    const held = sessionsStore.session(id);
    // A newest page taken is the transcript in hand, an empty one too (a
    // session nothing has been said in): its stream follows it, resumed by
    // the socket's next connection, and the socket's status moving asks
    // nothing more of it.
    if (
      held &&
      ((held.initialized && held.messages.length > 0) ||
        (nextCause === "open" && held.reads > 0))
    ) {
      // The transcript is in hand, which answers any earlier failed read.
      untrack(() => {
        missing = false;
      });
      return;
    }
    // A read that failed waits on what can answer it (stores/transcript-reads.svelte.ts
    // `readFailed`: the backoff, its machine's deadline or return) or on Try
    // again: the socket's status moving is neither, and read again on it, a
    // transcript whose machine is away was asked once per status it passed.
    if (
      nextCause === "open" &&
      untrack(() => Boolean(held?.readFault || held?.behind))
    ) {
      return;
    }
    // The server's read of this load found the machine away: that read
    // stands for this one, and the machine's return reads it.
    const servedAway = untrack(() =>
      servedFault?.reason === "offline" ? servedFault : null
    );
    if (nextCause === "open" && servedAway) {
      untrack(() => keepServedAway(id, servedAway));
      return;
    }
    // The server's read of this load answered: its page is this one, the
    // store's newest read (`keepServedPage`), and the pane's rows go on
    // from what the server drew.
    if (
      nextCause === "open" &&
      untrack(() => (tail?.ok ? keepServedPage(id, tail.page) : false))
    ) {
      untrack(() => {
        readAnswered = true;
        missing = false;
      });
      return;
    }
    untrack(() => {
      const cause = nextCause;
      nextCause = "open";
      detach(readHistory(id, cause), "readHistory");
    });
  });

  const onScreen = workspaceOnScreen();
  /** The person can see this conversation's group: it is the one a deck stands on, and nothing stands over the workspace. */
  const inView = $derived(seen && onScreen());
  /**
   * Whether the reader is on this conversation: drawn, the tab its group is
   * showing, and that group in view. `visible` alone, which keeps what it
   * draws built and read, stays true where they don't see it: a phone
   * paints the showing tab's neighbour as a swipe uncovers it, its deck
   * keeps every group drawn, and the workspace stands parked under another
   * page.
   */
  const here = $derived(visible && active && inView);

  // A project's conversation stands on its page, outside the workspace that
  // tells the hub what it draws (SessionSurface): it tells it itself.
  $effect(() => {
    if (docked && here) {
      return presenceDocked(viewId);
    }
  });

  /**
   * A reader who left this conversation while its transcript was still on its
   * way and came back is not owed that read's remaining wait: it is ended and
   * read afresh, the same one read the pane's first look made. A pane never
   * shown has not been left, so a background read that is moving is not cut.
   */
  let seenBefore = untrack(() => here);
  let leftUnread = false;
  $effect(() => {
    const present = here;
    untrack(() => {
      if (!present) {
        const held = sessionsStore.session(viewId);
        leftUnread =
          seenBefore && !(held?.initialized && held.messages.length > 0);
        return;
      }
      seenBefore = true;
      if (leftUnread) {
        leftUnread = false;
        detach(readHistory(viewId, "open", true), "readHistory");
      }
    });
  });

  /**
   * The newest transcript page, a first screen of it, read at render time and
   * shipped with the page: what the SERVER paints, and the store's newest
   * read (`keepServedPage`). Claimed by the pane the URL names.
   */
  const tail = $derived(serverTail?.viewId === viewId ? serverTail : null);

  /**
   * How the server's read of this transcript was refused, said the way the
   * pane's own read would say it, until that read answers. A 404 is the
   * hub's "no such session" (`servedMissing`), not a fault.
   */
  const served = $derived(tail && !tail.ok && !readAnswered ? tail : null);
  const servedMissing = $derived(served?.status === 404);
  const servedFault = $derived(
    served && !servedMissing ? servedFaultOf(served) : null
  );

  /**
   * The conversation as a session, built from the page's own data.
   *
   * The cawco store is a module singleton, so on the server it is shared by
   * every request — filling it in during a render would hand one reader's
   * transcript to the next. Nothing here touches it: this is request-local, it
   * renders the server's HTML and the client's first (hydrating) render, and it
   * is dropped the moment the real store session carries the conversation.
   */
  const seeded = $derived.by<SessionState | null>(() => {
    // Nothing read back means nothing to stand in for: the store's own empty
    // and loading states are better than a blank pane pretending to be one.
    if (!tail?.ok || tail.page.blocks.length === 0) {
      return null;
    }
    // Who runs it and where, as the board knows it (the served board's on
    // the server): what its turns offer reads them (`userTurnActions`).
    const standIn = seededSession(viewId, tail.page);
    fillKnown(standIn);
    return standIn;
  });

  /**
   * Whether the live store has taken this conversation over. A one-way latch:
   * the store session exists from the first effect (empty), and swapping to it
   * then would blank the transcript the server just painted. It earns the pane
   * once it has something to show — history read back, a turn in flight, or a
   * permission waiting.
   */
  let live = $state(false);
  $effect(() => {
    const held = sessionsStore.session(viewId);
    if (!held) {
      return;
    }
    if (held.messages.length > 0 || held.busy || held.pending.length > 0) {
      live = true;
    }
  });

  const session = $derived(
    live || !seeded ? sessionsStore.session(viewId) : seeded
  );
  const machineId = $derived(sessionsStore.session(viewId)?.machineId ?? "");

  /**
   * The load opened the conversation at one of its records (`?at=`,
   * open-at.svelte.ts): its transcript lands there, not at the tail. Read as
   * the pane mounts, as the address is followed (`workspace.followUrl`).
   */
  const openedAtRecord = untrack(() => page.url.searchParams.has("at"));
  /**
   * The rows in hand are the server's first screen (`seeded`): the
   * transcript made on the server's markup stands them in, painted at its
   * tail from the server's HTML on, until its list has landed and is drawn
   * in their place (Transcript's `firstScreen`). No placeholder stands over
   * them. A load opened at a record lands elsewhere, under the placeholder.
   */
  const firstScreen = $derived(seeded !== null && !openedAtRecord);

  /**
   * A session the hub could not find anywhere: not in its rows, not in its
   * store, not on any machine it asked. There is nothing to subscribe to and
   * nothing to read back, so the pane says so instead of sitting empty. This
   * used to be inferred from a blank `machineId` once the rows had arrived,
   * which mistook every stored session still being located for a lost one;
   * now it is the hub's own 404.
   */
  const unaddressable = $derived((missing || servedMissing) && !askAlone);

  /**
   * A stored transcript with no machine behind it: readable, not writable.
   *
   * A pane that had its history but no `machineId` used to render a live
   * composer — one that took keystrokes, refused them at the `!machineId`
   * guard, and said nothing. A transcript with words in it should still be
   * read; it just cannot be written to.
   */
  const readOnly = $derived(
    !isLive && !!session && !session.machineId && session.messages.length > 0
  );

  /**
   * The session a continuation took this one's work item on in (core
   * `InstanceRow.continuedInto`): this one never runs again, so its page
   * says where its work went in its composer's place, a link to it, and the
   * hub refuses a person's message to it in the same words.
   */
  const continuedTo = $derived.by((): { id: string; title: string } | null => {
    // The rows while the board lists them; else its newest page's word.
    const next = boardStore.rowOf(viewId)?.continuedInto;
    const to = next && boardStore.rowOf(next);
    if (to) {
      return { id: to.id, title: instanceTitle(to) };
    }
    const said = session?.continuedTo;
    return said ? { id: said.instanceId, title: said.title } : null;
  });

  /**
   * The conversation is gone from its machine (core relaunch.ts
   * `conversation-gone`): it can't run while it is, so its page says so and
   * offers a new session in its composer's place, before a word is written
   * to it. The composer is back once its machine has the conversation again.
   * The hub refuses a message to it meanwhile all the same.
   */
  const gone = $derived.by((): boolean => {
    // The row while the board lists it; else its newest page's word.
    const row = boardStore.rowOf(viewId);
    return (
      !continuedTo &&
      (row
        ? row.lastErrorKind === "conversation-gone" && !row.unwritten
        : (session?.conversationGone ?? false))
    );
  });

  /**
   * What stopped the transcript arriving: the newest read's word, whoever
   * made it (this pane, a socket backfill, a peek, a read again at its
   * machine's reconnecting deadline), as the session's `readFault`; the
   * server's until this pane's read answers. A card with a button, never a
   * skeleton.
   */
  /** The newest read's word as it came, before a landed fix makes it a read under way ({@link fault}). */
  const readFault = $derived(
    session?.messages.length || askAlone
      ? null
      : (session?.readFault ?? servedFault)
  );
  const fault = $derived.by(() => {
    const now = readFault;
    // A read that waits for the hub is one still on its way: its placeholder
    // stands, under what says the hub is away.
    if (waitsForHub(now, session?.loading ?? false)) {
      return null;
    }
    // A refusal whose fix landed is a read under way, not a refusal: the
    // re-read it set off replaces it (`readAfterFix`). Landed is read here,
    // in the same evaluation as the block going (`unreadFix`), never from an
    // effect a frame later: the refusal its block stood under, with the
    // block gone, is the read under way. A host run's landings drew one
    // frame of the refusal's line under Try again, the block gone and the
    // fault not yet, and faded that out for 100–250 ms.
    // The same for a wait on the machine's cell: the read that waited on
    // it, with the cell out of installing (landed or failed), is the read
    // under way, in the same evaluation.
    if (
      now !== null &&
      (now === readAfterFix ||
        (now.reason === "refused" &&
          ((now === blockedFault && !unreadFix) ||
            (now === installingFault && waitedCell?.state !== "installing"))))
    ) {
      return null;
    }
    return now;
  });
  /** The refusal a block of its machine's last stood under ({@link fault}). */
  let blockedFault = $state.raw<ReadFault | null>(null);
  /**
   * The read that said an install runs and whose cell the board was seen
   * holding as installing: once that cell leaves installing (the install
   * landed or failed), whatever the read waits on has moved, and it is
   * read again, row or no row, block or none; the page shows what that
   * read says.
   */
  let installingFault = $state.raw<ReadFault | null>(null);
  /**
   * The refusal standing when its machine's fix landed and the read went
   * again: until that read answers, the pane shows the read under way, never
   * the refusal it already answered. Any other fault is shown as it comes.
   */
  let readAfterFix = $state.raw<ReadFault | null>(null);

  /**
   * A read of the transcript landed and there is nothing in it, running or
   * stored: a named state, not a list (DESIGN.md, the Claim of Nothing). A
   * session nothing has been said in yet shows its blank state, never a
   * skeleton waiting for turns; its first turn, streamed in, replaces it
   * with the rows. Whoever made the read: the store counts every newest
   * page it takes (`reads`). A read only this pane's own outcome set left
   * the skeleton up for good wherever another read landed first (the
   * surface's reads behind the active tab, SessionSurface `drainHistory`):
   * that read subscribed the stream, so this pane's `open` read was
   * answered `skipped` and said nothing (tab-return, leg 3). Only once the
   * conversation's start is in hand: a newest page with no blocks and a page
   * still before it is a transcript being read, and the list asks for that
   * page (`Transcript`). A session at work has been told something: a read
   * that landed before its first message was stored is behind, not blank
   * (Caw's conversation, read as his first turn began, drew "Nothing has been
   * said here yet" over the person's words on their way, nightly 6688).
   */
  const blank = $derived(
    !!session &&
      session.reads > 0 &&
      session.messages.length === 0 &&
      session.cursor === null &&
      !session.busy
  );
  /** Nothing to draw yet: the history is still on its way, or its first turn's rows are. */
  const waiting = $derived(
    !!session &&
      session.messages.length === 0 &&
      (!session.initialized || session.busy)
  );
  /** A named state stands in the transcript area instead of a transcript; an ask alone stands there as nothing. */
  const namedState = $derived(!!(fault || unaddressable || blank || askAlone));

  /**
   * Whether the transcript may be built: once it has been shown. Off
   * screen, a history read landing used to build the whole transcript in
   * the task that delivered it — rows, virtualiser, every row's body, one
   * flush of up to 500ms at whatever moment the read came back. A pane
   * nobody can see builds nothing; it builds the moment it is shown, or a
   * press reaches for it (`reached`), and built once, it stays built.
   */
  let turned = $state(untrack(() => visible || reached));
  const buildable = $derived(visible || turned);
  $effect(() => {
    if (visible || reached) {
      turned = true;
    }
  });

  /** The transcript is mounted in the transcript area. */
  const mounted = $derived(!(namedState || waiting) && buildable);

  /**
   * Whether the mounted transcript has drawn its rows, as it reports them
   * (`onshown`): its list, or the server's first screen it stands in for the
   * list. Transcript keeps its list unpainted until every row in view is
   * measured, so the placeholder stands over it until then; dropping the
   * placeholder when the transcript mounted left the pane blank for those
   * frames. A transcript that goes reports false as it goes, so the reveal
   * is always the mounted instance's own, never one it inherited. On the
   * server, where no transcript reports, a first screen counts as drawn: the
   * transcript stands it in from its first render, and so it does on the
   * server's markup in the browser, where that transcript is mounted. No
   * other stands one in (Transcript `servedHere`).
   */
  const drawnHere = drawsServed();
  let shown = $state(untrack(() => drawnHere && mounted && firstScreen));

  /**
   * The skeleton, as a function of what stands in the area: in the place of
   * history still on its way, and over a transcript not yet drawn, which
   * stands under it measuring its rows (TranscriptWaiting). It hands its
   * place to rows already in place, and nothing under it moves.
   */
  /** The transcript stopped on an error: what stands in its place is its fault, never the skeleton of rows to come. Until it is drawn again. */
  let stopped = $state(false);
  const veiled = $derived(
    !(prestart || namedState || stopped) && (waiting || !shown)
  );
  // Hidden while its transcript is built and not yet drawn, the pane is still
  // laid out, so the transcript can measure and draw before its tab is
  // chosen (dock.svelte.ts `settling`). Not before: a pane waiting for its
  // history, or for its turn to build (`turned`), holds only its skeleton,
  // which nobody sees, and laid out it was laid out again in every layout
  // of the page while it waited. At 29 tabs a dozen and more panes waited
  // so for the first half minute, and each style or layout the page asked
  // for meanwhile took them all in (sidebar-lab settle: 28-45ms layouts at
  // 4x CPU in a size observer's delivery).
  settleWhile(
    () => viewId,
    () => veiled && mounted
  );
  /**
   * The wait keeps its grace in the server's pane and in a docked one. A
   * group's pane built for a tab just chosen stands its bones from its first
   * frame: they are all that says which conversation is in front.
   */
  const grace = $derived(drawnHere || !!docked);

  /**
   * A named state leaving under the one arriving: out of the flow where it
   * stands (crossOut) and held at its own height, so a state centred in the
   * area stays centred while it fades.
   */
  function leave(node: HTMLElement) {
    return crossOutWith(node, () => ({ height: `${node.offsetHeight}px` }));
  }

  /** Try again: forget what was said about the last read, then read. */
  function retry(): void {
    clearReadFault(viewId);
    missing = false;
    reread("retry");
  }

  /** Read again behind what the pane shows; the outcome replaces it. */
  function reread(cause: ReadCause): void {
    nextCause = cause;
    attempt += 1;
  }

  /**
   * The machine a read was refused for, as the fleet list says it is now.
   * Its return is the moment the read can be answered: the hub lists a
   * machine online once it has registered, and nothing else on this pane
   * moves when that happens — a hub restart left the pane saying "offline"
   * long after the machine was back.
   */
  const awayMachine = $derived(
    fault?.reason === "offline" ? fault.machineId : null
  );
  const awayOnline = $derived(
    awayMachine !== null &&
      boardStore.machines.some(
        (machine) =>
          machine.machineId === awayMachine && machine.status === "online"
      )
  );
  /** Whether that machine was online when last looked at: a return is a change to true. */
  let wasOnline: boolean | null = null;
  $effect(() => {
    const online = awayOnline;
    const machine = awayMachine;
    untrack(() => {
      if (machine === null) {
        wasOnline = null;
        return;
      }
      if (online && wasOnline === false) {
        reread("machineOnline");
      }
      wasOnline = online;
    });
  });

  /**
   * The fix for a read its machine's harness CLI refuses: that machine's
   * block for the session's harness (harness-block.svelte.ts), with its
   * press, as the start it blocks shows it; null when the read is not so
   * refused, or the machine runs the harness now.
   */
  const unreadFix = $derived.by(() => {
    const held = sessionsStore.session(viewId);
    const refused =
      held?.readFault?.reason === "refused" ||
      held?.behind?.reason === "refused";
    const row = refused ? boardStore.rowOf(viewId) : undefined;
    const machine = row
      ? boardStore.machines.find((one) => one.machineId === row.machineId)
      : undefined;
    const block =
      machine && row?.harness ? harnessBlockOf(machine, row.harness) : null;
    return machine && block ? { machine, block } : null;
  });
  /**
   * How long a read that said an install runs is waited on with no cell on
   * the board to watch: past it the page says the read's own answer, with
   * Try again. The slowest install the host runs saw took about a minute
   * (npm moving a package, `claude update`); our call.
   */
  const WAIT_BOUND_MS = 90_000;
  /** The waiting read whose bound passed ({@link WAIT_BOUND_MS}). */
  let waitLapsed = $state.raw<ReadFault | null>(null);
  /**
   * Where a refused read waits: the machine and the harness its CLI is read
   * through, the row's when the board lists one, else the ones the read
   * named (the hub's `harness-refused` and `harness-updating` carry them),
   * else the session's harness. A conversation the hub never ran has no
   * row, and no block, and its wait is the same wait.
   */
  const waitsOn = $derived.by(() => {
    if (readFault?.reason !== "refused") {
      return null;
    }
    const row = boardStore.rowOf(viewId);
    const on = row?.machineId ?? readFault.machineId;
    const harness = row?.harness ?? readFault.harness ?? session?.harness;
    return on && harness ? { machineId: on, harness } : null;
  });
  /**
   * That machine's cell for that harness's CLI, as the board holds it: what
   * the wait watches, row or no row. Undefined when the board holds none.
   */
  const waitedCell = $derived.by(() => {
    if (!waitsOn) {
      return;
    }
    return boardStore.machines.find(
      (one) => one.machineId === waitsOn.machineId
    )?.tools?.[descriptorOf(waitsOn.harness).tool];
  });
  /** The harness CLI the conversation is read through, by its name. */
  const harnessName = $derived.by(() => {
    if (unreadFix) {
      return unreadFix.block.spec.name;
    }
    return waitsOn ? harnessSpec(waitsOn.harness).name : "";
  });

  /**
   * Whether a refused read waits on an install ({@link faultView} says how
   * it is decided): by the block, else the cell, else the read's own word
   * within its bound.
   */
  const waitsOnInstall = $derived.by(() => {
    if (fault?.reason !== "refused") {
      return false;
    }
    const block = unreadFix?.block;
    if (block) {
      return (
        block.fix.phase === "running" ||
        (block.auto && block.fix.phase !== "failed")
      );
    }
    if (waitedCell) {
      return waitedCell.state === "installing";
    }
    return fault.updating === true && waitLapsed !== fault;
  });

  /**
   * What the fault state shows, as one value: its mark, its title, its line
   * and its one action, each read off the same fault and the same block, so
   * no frame shows one state's title over another's line or press. It
   * changes once as the fix lands (the effect below takes the fault away in
   * the same update the block goes in), and a state leaving keeps what it
   * showed (Svelte pauses a branch's effects while it goes): the host run's
   * landings faded out the refusal's line under Try again for 100–250 ms.
   *
   * A refused read waits on an install of the harness CLI, which nothing
   * more of the person's moves, by the machine's block when the board has
   * one: an install running there whoever started it, or CawCo's own
   * (`auto`) not failed. Without a block, by the machine's cell for that
   * CLI ({@link waitedCell}): installing. With no cell on the board either,
   * by the read's own word that one runs (`harness-updating`), for
   * {@link WAIT_BOUND_MS} at most, then the read's own answer with Try
   * again. A failed install is no wait, whatever the read before it said:
   * the heading follows the machine as it is now (host run 49045442 frame
   * A1-retry-1440l-003 kept "shows once OpenCode is updated" over a failed
   * block). Said as a wait, never as a refusal, in the words the cell
   * chooses (installed for a first copy, updated for another version).
   */
  const faultView = $derived.by(() => {
    if (!fault) {
      return null;
    }
    if (fault.reason === "offline") {
      const back = reconnectingNow(fault);
      return {
        scene: "session-offline" as const,
        kind: "offline" as const,
        title: back
          ? "This machine is reconnecting"
          : "This machine is offline",
        line: back ? `${faultMessage(fault)}.` : `${fault.message}.`,
        fix: null,
        retry: true,
      };
    }
    if (fault.reason !== "refused") {
      return {
        scene: "transcript-unread" as const,
        kind: "failed" as const,
        title: "This transcript couldn't be read",
        line: fault.version
          ? `${fault.message}.`
          : `${fault.message}. Check the hub log if it keeps failing.`,
        fix: null,
        retry: true,
      };
    }
    const waits = waitsOnInstall;
    // The block says why, so the state's own line stands down: one fact,
    // said once. With no block, a wait on the cell says who puts the CLI
    // on, and the read's own sentence stands otherwise. A wait offers no
    // press: Try again is the read's answer once nothing is waited on.
    let line: string | undefined;
    if (!unreadFix) {
      line =
        waits && waitedCell?.state === "installing" && waitsOn
          ? toolUpdateWords.putting(
              harnessName,
              machineName(waitsOn.machineId),
              waitedCell
            )
          : `${fault.message}.`;
    }
    return {
      scene: "transcript-unread" as const,
      kind: waits ? ("waiting" as const) : ("failed" as const),
      title: waits
        ? toolUpdateWords.readWaits(harnessName, waitedCell)
        : "This conversation can't be shown yet",
      line,
      fix: unreadFix
        ? {
            block: unreadFix.block,
            machineId: unreadFix.machine.machineId,
            online: unreadFix.machine.status === "online",
          }
        : null,
      retry: !(unreadFix || waits),
    };
  });
  /**
   * The fault state as its branch draws it: the last fault there was. The
   * branch leaves only when the update that ends the fault commits, and its
   * own effects can run in that update before then, where `faultView` is
   * already null: read there, the pane broke on the very read that mended it
   * (a conversation opened while the hub restarted).
   */
  let lastFault: typeof faultView = null;
  const faultDrawn = $derived.by(() => {
    lastFault = faultView ?? lastFault;
    return lastFault;
  });

  $effect(() => {
    const now = fault;
    if (!(now?.reason === "refused" && now.updating) || waitedCell) {
      return;
    }
    const timer = setTimeout(() => {
      waitLapsed = now;
    }, WAIT_BOUND_MS);
    return () => clearTimeout(timer);
  });

  $effect.pre(() => {
    const now = readFault;
    const state = waitedCell?.state;
    untrack(() => {
      if (now?.reason !== "refused") {
        return;
      }
      if (state === "installing") {
        installingFault = now;
      } else if (now === installingFault && readAfterFix !== now) {
        readAfterFix = now;
        reread("harnessRuns");
      }
    });
  });

  // The refusal a block stands under (the newest read's, or a read behind
  // the transcript shown) is noted while it stands; once the block goes
  // (its fix landed, the machine runs the harness now), the conversation
  // can be read and is read again, and until that read answers the pane
  // shows the read under way (`readAfterFix`).
  $effect.pre(() => {
    const held = sessionsStore.session(viewId);
    const now = held?.readFault ?? held?.behind ?? servedFault;
    const blocked = unreadFix !== null;
    untrack(() => {
      if (now?.reason !== "refused") {
        return;
      }
      if (blocked) {
        blockedFault = now;
      } else if (now === blockedFault && readAfterFix !== now) {
        readAfterFix = now;
        reread("harnessRuns");
      }
    });
  });

  // The header's MCP count wants a reading, and the composer's `/` menu wants
  // the descriptions; only a live session answers either.
  //
  // Untracked around the store, for the same reason the read effect above is:
  // both loaders read their own `commandsPending` / mcp guard AND write it, so a
  // plainly-tracked effect takes those flags as dependencies and re-runs itself
  // the instant the call it just fired flips them — on a session that can't
  // answer, the rejection clears the guard and the effect re-fires in a tight
  // loop (thousands of `supportedCommands … failed` a second). Only a change in
  // whether this pane addresses a live session, or its machine being back,
  // should start a load. `isLive` is the board's notion — a sleeping row is on
  // the board too — and a sleeping session has no process to ask, so the gate
  // is the running list. Its machine is asked only once the hub says it is
  // back (`machineConnected`): across a hub restart the page reconnects first.
  const liveForCommands = $derived(
    !!session &&
      boardStore.liveId(viewId) &&
      !!machineId &&
      machineConnected(machineId)
  );
  $effect(() => {
    if (!liveForCommands) {
      return;
    }
    const id = viewId;
    const mid = machineId;
    untrack(() => {
      detach(loadMcpServers(id, mid), "loadMcpServers");
      detach(refreshCommands(id, mid), "refreshCommands");
    });
  });

  /** A project's conversation: its agent is Caw, his face on its turns. */
  const caw = $derived(!!docked || cawOf(viewId) !== null);
  const agentName = $derived(caw ? "Caw" : speakerName(session?.harness));
  setVoice({
    get face() {
      return caw ? face : undefined;
    },
  });
  // Docked in its panel it is no tab of the workspace's: its stream is
  // followed while the panel shows it, as a delegate card's is.
  $effect(() => {
    const id = viewId;
    if (!docked) {
      return;
    }
    untrack(() => watchDelegate(id));
    return () => unwatchDelegate(id);
  });

  /** The session's project, whose own skills its `/` menu has too. */
  const menuProject = $derived(
    boardStore.instanceIndex.byId.get(viewId)?.projectId ?? undefined
  );
  // A harness that loads CawCo's plugins lists every one it has; any other
  // takes the rest by name, and before an answer the hub's list stands.
  const loadsPlugins = $derived(
    !!session && traitsOf(session.harness).loadsPlugins
  );
  // Read of the harness's trait alone: made again on every change of the
  // session (an ask answered), the list was a new one each time, and the
  // composer's kept `/` menu wrote every row of it again (slash-menu.svelte.ts).
  const commands = $derived.by(() => {
    const own = sessionsStore.commandsOf(viewId);
    return loadsPlugins && own.length > 0
      ? own
      : withFleetCommands(own, fleetCommands(menuProject));
  });

  /** The session's skills: a `/name` of one in its transcript draws as its chip. */
  const sessionSkills = $derived(skillsOf(commands));
  setSkills(() => sessionSkills);

  /**
   * What the composer may suggest: the session's skills, its connected MCP
   * servers described by their tool names, and its tools. CawCo's own
   * server is not one. The hub ranks and caps them by usage.
   *
   * Built when the suggestion chips first read it — to ask the hub about a
   * draft, or to draw its answer — not when the composer is handed this
   * conversation: every tab switch built the whole list, every skill, server
   * and tool, for chips that mostly had nothing to show.
   */
  const candidates = $derived.by((): SuggestCandidate[] => {
    const tooling = sessionsStore.toolingOf(viewId);
    const skills: SuggestCandidate[] = commands
      .filter((command) => command.type === "skill")
      .map((command) => ({
        id: `skill:${command.name}`,
        kind: "skill",
        name: command.name,
        // Whole: the hub fits the candidates to Jev's window (hub suggest.ts).
        description:
          cleanDetail(command.description, undefined, command.source) ?? "",
      }));
    const servers: SuggestCandidate[] = tooling.servers
      .filter(
        (server) => server.status === "connected" && server.name !== "cawco"
      )
      .map((server) => {
        // Tool names carry the server name with anything outside [A-Za-z0-9_-] as `_`.
        const prefix = `mcp__${server.name.replace(/[^A-Za-z0-9_-]/gu, "_")}__`;
        return {
          id: `mcp:${server.name}`,
          kind: "mcp",
          name: server.name,
          description: tooling.tools
            .filter((tool) => tool.startsWith(prefix))
            .map((tool) => tool.slice(prefix.length))
            .join(", "),
        };
      });
    // Every non-MCP tool by name alone; an MCP server's tools ride on its chip.
    // The hub drops the ones never worth pointing at.
    const tools: SuggestCandidate[] = tooling.tools
      .filter((tool) => !tool.startsWith("mcp__"))
      .map((tool) => ({
        id: `tool:${tool}`,
        kind: "tool",
        name: tool,
        description: "",
      }));
    return [...skills, ...servers, ...tools];
  });
  const suggest = {
    get candidates() {
      return candidates;
    },
  };

  /**
   * Every operator action on this conversation goes out as ONE tracked command
   * and reports back the id its stages are readable under. Nothing here wraps a
   * promise to invent a state: what the header, the cards and the composer draw
   * is the tracker's own account of the action, on both the stream path and the
   * legacy one (where the same calls run and their promises are the stages).
   */

  /**
   * A parked request's answer, as a command. The id goes back to the card that
   * asked, which is the only thing that reads it: several cards can be parked
   * at once and they all answer in the same kind.
   */
  function onanswer(
    request: PendingPermission,
    on: string | undefined,
    result: PermissionResult
  ): string | null {
    if (!on) {
      return null;
    }
    return submitCommand(request.instanceId, on, {
      kind: "permission.answer",
      intent: {
        requestId: request.requestId,
        result,
      },
    });
  }

  /** What it waits on as the page's server load read it, the pane's own lists' first read (waiting/served-waits.ts). */
  const servedWaits = untrack(() => servedWaitsOf(viewId));
  /** Everything this conversation has open with the person, its delegates' with its own (stores/open-asks.svelte.ts). */
  const openAsks = $derived(openAsksStore.of(viewId, servedWaits?.parked));
  /** Those of its tree being worked on (core changing.ts): out of what waits on the person, in the run the composer's cards are walked in. */
  const asksWorkedOn = $derived(
    openAsksStore.workedOn(viewId, servedWaits?.parked)
  );
  /** Who a delegate's ask names: the delegate by its title. */
  const askerOf = (row: BlockedRequest): string => {
    const asker = boardStore.instanceIndex.byId.get(row.instanceId);
    return asker
      ? instanceTitle(asker)
      : row.request.presentation.asker || row.hostname;
  };

  /**
   * The asks the composer grows into: this conversation's own, those parked
   * elsewhere that it made (a delegate type proposal, on machine "hub"),
   * then the ones its delegates at any depth put to the person (a browser
   * ask two deep reaches the session the person talks to as it is asked,
   * named by the delegate that asked), each answered on the machine it is
   * parked on.
   */
  const parked = $derived<
    {
      /** A delegate's ask: who asked, and the session it is parked on. */
      under?: { asker: string; instanceId: string };
      machine: string | undefined;
      request: PendingPermission;
    }[]
  >(
    [...openAsks, ...asksWorkedOn].flatMap((one) => {
      if (one.kind !== "request" || one.stands !== "composer") {
        return [];
      }
      const { instanceId, machineId: machine, request } = one.request;
      const own = instanceId === viewId;
      if (own && asksElsewhere?.(request)) {
        return [];
      }
      return [
        {
          machine: machine || undefined,
          request,
          ...(own || request.originInstanceId === viewId
            ? {}
            : { under: { asker: askerOf(one.request), instanceId } }),
        },
      ];
    })
  );
  /**
   * The sign-ins its delegates at any depth asked the person for (hub
   * connect-asks.ts): each its own card after the rows, as in the
   * delegate's conversation (ConnectCard), named by the delegate that asked,
   * and there a beat longer once the hub has signed in.
   */
  const connectsUnder = $derived(
    asksStore
      .asksUnder(viewId)
      .filter((row) => row.request.connectAsk)
      .map((row) => ({ ...row, asker: askerOf(row) }))
  );
  /**
   * The asks its tree's turns are parked on, as rows of what waits on the
   * person: its permissions and questions (`parked`, the composer grows
   * into the first), then the sign-ins whose cards stand in this
   * transcript, its own and its delegates'.
   */
  const waitingAsks = $derived<WaitingAsk[]>([
    ...parked
      .filter((row) => !changingStore.has(row.request.requestId))
      .map(({ request, under }) =>
        waitingAsk(
          request,
          under ? { id: under.instanceId, title: under.asker } : null
        )
      ),
    ...openAsks.flatMap((one) =>
      one.kind === "request" && one.request.request.connectAsk
        ? [
            waitingAsk(
              one.request.request,
              one.request.instanceId === viewId
                ? null
                : {
                    id: one.request.instanceId,
                    title: askerOf(one.request),
                  }
            ),
          ]
        : []
    ),
  ]);
  /**
   * What waits on the person here, on the tray row's chip and the list it
   * opens (waiting/): the hub's list of what its tree asked him, after its
   * parked asks. A permission's, a question's or a parked pick's row brings
   * the composer's card up at that ask; a sign-in's brings its card into
   * view. The hub keeps that list by its
   * row, so a conversation it holds no row for (a stored transcript, one
   * deleted) asks it for nothing: the read would only be refused.
   */
  const changingHere = $derived(
    changingStore.all.filter(
      ({ askedBy }) => asksStore.conversationOf(askedBy.id) === viewId
    )
  );
  // Each is read whole once this pane is on screen, so the card's next
  // reaches it as it does any other.
  $effect(() => {
    if (visible && isLive) {
      for (const one of changingHere) {
        detach(readChanging(one), "read a question being worked on");
      }
    }
  });
  const waitList = new SessionWaiting({
    served: servedWaits?.questions,
    instanceId: () => viewId,
    onScreen: () => visible && isLive,
    asks: () => waitingAsks,
    changing: () => changingHere,
    order: () => run.ids,
    showWorkedOn: (one) =>
      detach(raiseChanging(one), "bring up a question being worked on"),
    showAsk: (row) => {
      if (row.kind === "connect") {
        connectReveal.add(viewId);
      } else {
        bringUp(row.requestId);
      }
    },
    // A row of a pick the composer parks brings the composer's card up at
    // that pick; a question it doesn't park opens where it lives.
    showParked: (row) => bringUp(`parked:${row.key}`),
  });
  /** The list of what waits opens or shuts; open, the plan shuts, one standing at a time. */
  function openWaiting(open: boolean): void {
    waitList.shown = open;
    if (open) {
      planOpen = false;
    }
  }
  /**
   * The list of what waits and the plan, each a card on the composer's
   * stack while its chip stands on the tray row (composer-stack.svelte.ts
   * `StackLayer`): one open at a time, grown out of the pill; shut, kept
   * built in the pill, so opening it builds nothing.
   */
  // Each its own, so one opening or shutting hands the stack a new card for
  // it alone: built together, every press handed both cards a new layer
  // (and a new `close`), and the stack drew both again.
  const closeWaiting = () => openWaiting(false);
  const closePlan = () => openPlan(false);
  const waitingLayer = $derived<StackLayer | null>(
    waitList.rows.length > 0
      ? {
          body: waitingBody,
          chip: "waiting-chip",
          close: closeWaiting,
          kind: "waiting",
          label: waitingTitle(waitList.rows),
          open: waitList.shown,
        }
      : null
  );
  const planRead = new PlanRead({
    instanceId: () => viewId,
    shown: () => planOpen,
    waiting: () => waitList.rows,
  });
  /** The plan shows the question the composer is asked, on its task. */
  const planTells = $derived(
    planOpen &&
      planRead.tasks.some((task) =>
        task.asks.some((row) => composerIdOfRow(row) === run.front)
      )
  );
  /** A question on the plan pressed: one the composer brings up takes the plan's place. */
  const openPlanAsk = (row: WaitingRow): void => {
    if (waitList.open(row)) {
      openPlan(false);
    }
  };
  const planLayer = $derived<StackLayer | null>(
    planProgressNow
      ? {
          body: planBody,
          chip: "plan-ring",
          close: closePlan,
          kind: "plan",
          label: planWords.plan,
          open: planOpen,
          tells: planTells,
        }
      : null
  );
  const stackLayers = $derived(
    [waitingLayer, planLayer].filter((layer) => layer !== null)
  );
  /**
   * What the session put to the person outside a tool call (core
   * parked.ts): its design graphs' picks between directions and its
   * decision cards he decides, which park in the composer with its asks.
   * Read as the list of what waits is, and the transcript under the pane
   * keeps each answered one where its call opened it.
   */
  // On screen, a row pressed in Caw's panel for this conversation comes up
  // here (home/chat-asks).
  $effect(() => {
    if (!here) {
      return;
    }
    untrack(() => chatAsks.shown(viewId));
    return () => chatAsks.hidden(viewId);
  });
  /** What waits on him in this conversation, as Caw's panel lists it: its own and its delegates' asks and pages, newest first. */
  const waitingHere = $derived(
    home.needs.find(
      (entry): entry is ConversationItem =>
        entry.kind === "conversation" && entry.instanceId === viewId
    ) ?? null
  );
  /** The delegates under it whose open picks wait on him: one string, so a read goes only when the set changes. */
  const delegatesKey = $derived(
    openAsksStore.picksUnder(viewId).toSorted().join("\n")
  );
  /** The picks and cards the composer parks, its own and its delegates'. */
  const openPicks = $derived(
    [...openAsks, ...asksWorkedOn].flatMap((one) =>
      one.kind === "pick" && one.stands === "composer" ? [one] : []
    )
  );
  // The card a pick is drawn by comes with the first one waiting, ahead of
  // the press that walks to it (ParkedPromptLater).
  const picksWait = $derived(openPicks.length > 0);
  $effect(() => {
    if (picksWait) {
      // Not loaded ahead: the card loads it as it stands, and says a failure.
      import("./transcript/ParkedPrompt.svelte").catch(() => undefined);
    }
  });
  const parkedQueue = new ParkedQueue({
    served: servedWaits?.parked,
    instanceId: () => viewId,
    others: () => (delegatesKey ? delegatesKey.split("\n") : []),
    open: () => openPicks,
    onScreen: () => visible && isLive,
    standing: () => run.front,
  });
  provideParked(parkedQueue);
  /** Each pick parked here, as the composer grows into it: its own session's, or a delegate's, named by that delegate. */
  const parkedPick = (item: ParkedItem, from: string | null): ParkedAsk => ({
    kind: "parked",
    item,
    asker: from ?? agentName,
    from,
    choices: parkedQueue.choicesOf(item),
    run,
    elsewhere: parkedQueue.elsewhereOf(item),
    drawing: directionDrawing,
    piece: cardPiece,
    onpick: (file) => parkedQueue.pick(item, file),
    onchoose: (card, change) => parkedQueue.choose(item, card, change),
    onwords: (words) => parkedQueue.answerInWords(item, words),
    onanswered: () => parkedQueue.answered(item),
    onopen: (key) => openDirection(item.artifact.id, key, viewId),
  });
  /** One ask the composer grows into: a parked row or a pick, and the delegate whose pick it is, by name; null for its own. */
  interface ComposerEntry {
    from: string | null;
    id: string;
    item: ParkedItem | null;
    row: (typeof parked)[number] | null;
  }
  /** A session's name, as its row names it; its id while the board holds none. */
  const titleOf = (id: string): string => {
    const row = boardStore.instanceIndex.byId.get(id);
    return row ? instanceTitle(row) : id;
  };
  /** Whose pick it is, by name: the delegate that asks it, in its own panel or handed up into this one; null for this conversation's own. */
  const pickedFrom = (
    holder: string,
    { askedBy }: ParkedItem
  ): string | null => {
    if (askedBy !== viewId && boardStore.instanceIndex.byId.has(askedBy)) {
      return titleOf(askedBy);
    }
    return holder === viewId ? null : titleOf(holder);
  };
  /**
   * Every ask the composer grows into, in the order it takes them: first
   * its parked permissions and questions, its delegates' too, each holding
   * an agent's turn still, oldest raised first; then the picks it and its
   * delegates put to him, which hold no turn, oldest put to him first; last
   * those being worked on, the first to leave first, as their list has them.
   */
  const composerAsks = $derived.by((): ComposerEntry[] => {
    const every = everyAsk;
    const off = asksWorkedOn.flatMap(
      ({ id }) => every.find((one) => one.id === id) ?? []
    );
    return [...every.filter((one) => !off.includes(one)), ...off];
  });
  const everyAsk = $derived<ComposerEntry[]>([
    ...parked
      .map((row, order) => ({ row, order, at: row.request.raisedAt ?? 0 }))
      .sort((a, b) => a.at - b.at || a.order - b.order)
      .map(({ row }) => ({
        id: row.request.requestId,
        row,
        item: null,
        from: null,
      })),
    ...openPicks
      .map(({ holder, id, item }, order) => ({
        id,
        row: null,
        item,
        from: pickedFrom(holder, item),
        order,
        at: Date.parse(item.askedAt),
      }))
      .sort((a, b) => a.at - b.at || a.order - b.order)
      .map(({ id, row, item, from }) => ({ id, row, item, from })),
  ]);
  const foldsArrival = new MediaQuery(FOLDS_ARRIVAL_QUERY);
  /** What waited on the person as the conversation came into view folds to its bar here: a phone's screen, a touch screen with no hover under the phone breakpoint (an iPad's regular width and every desk are not); the query the server's page is drawn by (folds-arrival.ts). */
  const foldsOnArrival = (): boolean => foldsArrival.current;
  /** The run of them, walked in the card's head: the one the composer stands at is its front (ask-run.svelte.ts). */
  const run: AskRun = new AskRun({
    stands: () => composerAsk !== null,
    comes: (id) => !changingStore.has(id),
    holds: (id) =>
      questionDrafts.of(id).hasContent || pickDrafts.of(id).hasContent,
    waiting: () => composerAsks.map((one) => one.id),
    heir: (id) =>
      composerAsks.find((one) => {
        const replaces = one.row?.request.input.replaces;
        return Array.isArray(replaces) && replaces.includes(id);
      })?.id,
  });
  /** One of them was brought up on the stay the person is on now, the conversation in front since: none that waited as they came is folded. */
  let broughtNow = $state(false);
  /** Brings the ask `id` up in the composer, the run with it, unminimized; false when the composer parks no ask of that id. */
  function bringUp(id: string): boolean {
    const comes = run.bring(id);
    broughtNow ||= comes && here;
    return comes;
  }
  // An answer the hub refused brings its ask back in front, its reason
  // under its buttons, wherever the run had gone on to (asks.svelte.ts
  // `answerRefused`).
  $effect(() => {
    const back = asksStore.refusedBack;
    if (back && run.ids.includes(back)) {
      untrack(() => {
        bringUp(back);
        asksStore.broughtBack();
      });
    }
  });
  // One pressed to be answered while it is worked on comes up once the
  // composer holds it; one the composer never parks (an enlarged pick, made
  // on its page) opens there, once its session's picks are read.
  $effect(() => {
    const { wanted: asked } = changingStore;
    if (!asked || asksStore.conversationOf(asked.askedBy.id) !== viewId) {
      return;
    }
    const id = composerIdOf(asked);
    const own = artifactQuestionOf(asked.question);
    if (run.ids.includes(id)) {
      untrack(() => {
        openWaiting(false);
        openPlan(false);
        bringUp(id);
        changingStore.took();
      });
    } else if (own && parkedStore.settled(asked.askedBy.id)) {
      untrack(() => {
        changingStore.took();
        detach(
          openArtifactIn(
            viewId,
            own.id,
            own.key.startsWith("card:")
              ? { card: own.key.slice(5) }
              : { top: true }
          ),
          "open a question being worked on"
        );
      });
    }
  });
  /**
   * Each ask of the run as it was last drawn, by id, with what it was drawn
   * from: drawn again from the same, it is the same surface, so a press on
   * one card hands every other card what it holds already (composer-stack
   * `sameSurface`), and none of them is drawn again.
   */
  const drawnAsks = new Map<
    string,
    { from: readonly unknown[]; drawn: ComposerAsk | null }
  >();
  /** Ask `id` of the run, as the composer grows into it; none where it parks none of that id. */
  // @kept the same inputs give back the same ask, kept with what it was made from
  function drawnAsk(id: string | null): ComposerAsk | null {
    const entry = composerAsks.find((one) => one.id === id);
    if (!(id && entry)) {
      return null;
    }
    const from = [
      entry.row,
      entry.item,
      entry.from,
      changingStore.of(entry.id),
      agentName,
    ] as const;
    const kept = drawnAsks.get(id);
    if (kept?.from.every((one, at) => Object.is(one, from[at]))) {
      return kept.drawn;
    }
    const drawn = drawAsk(entry, from[3]);
    drawnAsks.set(id, { from, drawn });
    // Those no longer asked are let go of.
    if (drawnAsks.size > composerAsks.length + 8) {
      for (const asked of drawnAsks.keys()) {
        if (!composerAsks.some((one) => one.id === asked)) {
          drawnAsks.delete(asked);
        }
      }
    }
    return drawn;
  }
  /** Ask `entry` of the run drawn for the composer. */
  function drawAsk(
    entry: ComposerEntry,
    workedOn: ReturnType<typeof changingStore.of>
  ): ComposerAsk | null {
    if (entry.item) {
      return { ...parkedPick(entry.item, entry.from), workedOn };
    }
    const first = entry.row;
    const askedIn = first?.under?.instanceId ?? "";
    return first
      ? {
          request: first.request,
          asker: first.under?.asker ?? agentName,
          from: first.under?.asker ?? null,
          // Taken over from here, the browser opens in the panel of the
          // delegate that asked (hub browsers.ts `openPanel`): the person
          // goes there to see it.
          ...(first.under
            ? { ontaken: () => detach(goto(rowHref(askedIn)), "goto asker") }
            : {}),
          run,
          workedOn,
          onanswer: (result) => onanswer(first.request, first.machine, result),
        }
      : null;
  }
  /** The ask the composer stands at, as it grows into it. */
  const firstAsk = $derived(drawnAsk(run.front));

  /**
   * On a phone the conversation opens on itself: what already waited on the
   * person when it came into view (a page loaded, a tab switched to) stands
   * folded to its bar over the tray row, and its press grows the composer
   * into it (the phone's invariant, 2026-12-04: on mobile Safari a decision
   * rose over the conversation the moment it opened). So it stands folded
   * while the conversation isn't in front, as a swipe to it uncovers it, and
   * each stay starts from there (`waitsFolded`). A question or a pick
   * asked while he is here grows the composer as it comes, and so does one
   * a row of Needs you brought up (`bringUp`). Anywhere else nothing folds
   * on arrival: every question and pick grows the composer as it always
   * did, the first he has not folded himself up front (the owner,
   * 2026-12-06, on his desk: "why are these asks NEVER showing up to me?
   * most are just hidden behind the button"). A permission has no bar to
   * fold to and holds its agent's turn: it grows either way. What waited is
   * known once the board, what is parked (`/api/pending`) and the picks
   * parked here and under its delegates are read: by the server for the
   * page's first paint, or by the page, each landed or failed. Until then
   * the composer grows into no question or pick, so none rises and folds on
   * arrival; on a phone the one the server read stands as its bar from the
   * first paint (`opening`), the row it folds to. The folds are this
   * browser's own, which the first paint does not draw by (minimized-cards),
   * so they wait for it to let go. Known once, what waits stays on the
   * composer whichever tab is in front, each delegate's picks as last read
   * while they are read again, so a tab comes back with its question on it.
   */
  const asksRead = $derived(
    !firstRender.held &&
      boardStore.read &&
      asksStore.read &&
      parkedQueue.ownRead &&
      parkedQueue.othersRead
  );
  /** Ask `one` can fold to its bar: a pick, or a question, that waits on him. */
  const folds = (one: ComposerEntry): boolean =>
    !changingStore.has(one.id) &&
    (!!one.item ||
      !!(
        one.row && questionsOf(one.row.request.toolName, one.row.request.input)
      ));
  /** This stay's arrival is over: what waited as it began was known, and was folded where it folds. */
  let settled = $state(false);
  const arrived = $derived(here && settled);
  // The person left: the next time the conversation is in front is a stay of its own.
  $effect(() => {
    if (!here) {
      settled = false;
      broughtNow = false;
    }
  });
  /** The conversation whose waiting asks this pane has known. */
  let knownOf = $state<string | null>(null);
  $effect(() => {
    if (asksRead) {
      knownOf = viewId;
    }
  });
  /**
   * What waits on the person here has been known. It stays so while a list is
   * read again or a delegate's is read for the first time, in front or not:
   * unknown for the length of a read, the ask left its composer and came
   * back, its bar taken down while it was still being built.
   */
  const asksKnown = $derived(asksRead || knownOf === viewId);
  /** The page the server drew it on is still arriving. */
  const opening = $derived(servedWaits?.viewId === viewId && !asksKnown);
  /** Ask `one` stands folded as one that waited before the person came: on a phone, until this stay's arrival is over, unless they brought one up. */
  const waitsFolded = (one: ComposerEntry): boolean =>
    foldsOnArrival() && !arrived && folds(one) && !broughtNow;
  // Arrived: the folds are the browser's own from here, so what is asked
  // from now on grows and a press on a bar brings its question back.
  $effect(() => {
    if (!here || arrived || !asksRead) {
      return;
    }
    untrack(() => {
      const waited = composerAsks.filter(waitsFolded).map((one) => one.id);
      const { front } = run;
      if (waited.length > 0) {
        // The one its bar stands for last: a reload finds it so.
        minimizedCards.fold(
          ...waited.filter((id) => id !== front),
          ...waited.filter((id) => id === front)
        );
      }
      settled = true;
    });
  });
  /** The ask the composer grows into: a permission at once, a question or a pick once the page knows what waited on arrival. */
  const composerAsk = $derived.by((): ComposerAsk | null => {
    const entry = composerAsks.find((one) => one.id === run.front);
    if (!(entry && firstAsk)) {
      return null;
    }
    if (!folds(entry)) {
      return firstAsk;
    }
    if (!(asksKnown || opening)) {
      return null;
    }
    if (waitsFolded(entry)) {
      return {
        ...firstAsk,
        arriving: "folds",
        onraise: () => bringUp(entry.id),
      };
    }
    return asksKnown || broughtNow
      ? firstAsk
      : { ...firstAsk, arriving: "stands" };
  });

  /** The id of the ask a Needs you item stands for on this composer: a question's, or its page's or design's first open pick; none while the composer holds none of it. */
  function askIdOfItem(item: WaitingItem): string | undefined {
    return composerAsks.find((one) =>
      item.kind === "ask"
        ? one.id === item.request.requestId
        : one.item?.artifact.id === item.artifactId
    )?.id;
  }
  /** The Needs you item a row of Caw's panel pressed for this conversation, by its key, until it comes up here. */
  let wanted = $state<string | null>(null);
  $effect(() => {
    if (!here) {
      return;
    }
    const key = chatAsks.take(viewId);
    if (key !== null) {
      wanted = key;
    }
  });
  // The pressed item comes up on the composer once the composer holds it:
  // a page's or a design's once its session's picks are read. One the
  // composer never parks (a page whose pick is made in the panel) opens in
  // the panel at its first pending stop; a sign-in's card stands in the
  // transcript already.
  $effect(() => {
    const key = wanted;
    if (key === null) {
      return;
    }
    const item = waitingHere?.items.find((one) => one.key === key);
    const id = item ? askIdOfItem(item) : undefined;
    if (id !== undefined) {
      bringUp(id);
      wanted = null;
      return;
    }
    if (item?.kind !== "artifact") {
      wanted = null;
      return;
    }
    // Its list is in, and no read of it that may bring the pick is out.
    if (parkedStore.settled(item.instanceId)) {
      wanted = null;
      detach(
        openArtifactIn(item.instanceId, item.artifactId, item.stop),
        "open the pressed page"
      );
    }
  });

  /** "Make this a project", when the hub offered it to this session. */
  const projectOffer = $derived(
    offersStore.projectOfferOf(viewId, servedWaits?.projectOffer)
  );
  /** The project the offer joined: the card says so where it stood. */
  const projectJoin = $derived(offersStore.projectJoinOf(viewId));
  /** The offer, or the project it joined, as its card on the composer's stack. */
  const stackOffer = $derived<StackOffer | undefined>(
    projectOffer || projectJoin
      ? { joined: projectJoin, offer: projectOffer }
      : undefined
  );
  /** The note this session left the person while they were away, until they close it or it writes a newer one (AwayNoteCard). */
  const noteNow = $derived(awayNotesStore.on(viewId, servedWaits?.awayNote));
  /** The transcript drawn in this pane. */
  let transcript = $state<ReturnType<typeof Transcript>>();
  /** The note last drawn, and the one whose leaving the transcript has answered for since. */
  let noteWas: AwayNote | undefined;
  let uncovered = $state.raw<AwayNote>();
  /**
   * The one its card draws: put away, it stands until the transcript has
   * drawn what it uncovers under it, and goes with its rows (Transcript
   * `cardLeaves`).
   */
  const standingNote = $derived.by(() => {
    if (noteNow) {
      noteWas = noteNow;
      return noteNow;
    }
    return transcript && noteWas !== uncovered ? noteWas : undefined;
  });

  /** Its card on the composer's stack: put away, out of reach until it goes. */
  const stackNote = $derived<StackNote | undefined>(
    standingNote ? { goes: !noteNow, note: standingNote } : undefined
  );

  /** What this conversation has half-written, whichever composer draws it; docked, the panel's. */
  const draft =
    untrack(() => docked?.draft) ??
    (browser ? keptDraft(untrack(() => viewId)) : new ComposerDraft());

  // The draft across a reload, under the conversation's id. A pane is
  // mounted once per conversation (PaneHost keys it by id), so the id is
  // fixed for its life, and the draft is written once more as it closes.
  // Docked, the panel keeps it.
  if (!untrack(() => docked)) {
    keepDraft(draft, () => viewId);
  }

  // Reachable from outside the composer while the pane stands (Files' Ask).
  $effect(() => {
    const id = viewId;
    paneDrafts.set(id, draft);
    return () => {
      if (paneDrafts.get(id) === draft) {
        paneDrafts.delete(id);
      }
    };
  });

  // A queued message being edited here goes back as it was when the
  // conversation closes: its bubble is whole wherever it is next drawn.
  $effect(() => () => {
    draft.putBack();
  });

  const sends = followSends(draft, () => viewId);

  /**
   * Why this session's last send failed, said over its composer's field; or
   * else a command of it that failed with nowhere else to say it (a stop, a
   * model change with its details card closed, an answer whose card has
   * gone), with Try again where a try can go (stores/commands.svelte.ts
   * `commandFault`).
   */
  const failedCommand = $derived(commandFault(viewId));
  const sendFailure = $derived(
    sendFailureNotice(viewId) || (failedCommand?.words ?? "")
  );
  const faultAgain = $derived(
    sendFailureNotice(viewId) ? undefined : failedCommand?.again
  );

  async function onsubmit(
    text: string,
    extras: SendExtras,
    id: string
  ): Promise<string | undefined> {
    if (!machineId) {
      // A tripwire, not a guard anybody should hit: a pane with no machine
      // renders no composer at all. A render race can still land one keystroke
      // here, so it stays, and says so: a typed sentence never disappears
      // without a word.
      console.warn("composer rendered without a machine", viewId);
      return;
    }
    // The note gives the reply its room, and stays: folded to its bar.
    if (noteNow) {
      minimizedCards.fold(noteCardId(noteNow));
    }
    // A session its start is still making has no row the hub could hold a
    // send against: the send is drawn and held, and goes once the start has
    // answered, after its first prompt (client `holdForStart`).
    if (unborn) {
      return holdForStart(viewId, text, extras, id);
    }
    // A transcript stored on its machine that no session wraps has no row
    // either: the first send on its page resumes it as a session of
    // CawCo's, these words its first prompt.
    const stored = storedStore.storedSource(viewId, storedWhere);
    if (stored) {
      return await resumeWith(stored, text, extras, id);
    }
    // A message to a sleeping session wakes it on the hub, in the one path every
    // send takes, so this tab sends and nothing else. The hub's own refusal
    // ("machine X is not connected") becomes the command's failed stage — the
    // ledger is the report, which is why there is nothing to catch here.
    const sent = await submitCommand(
      viewId,
      machineId,
      { kind: "send", intent: { text, extras } },
      id
    );
    docked?.onsent?.();
    return sent;
  }

  /** Where this page holds its transcript to be, when it reads one by its machine, folder and harness. */
  const storedWhere = $derived(
    browsing && browsingHarness
      ? { machineId: browsing, cwd: browsingCwd, harness: browsingHarness }
      : null
  );

  /** The first message is resuming this page's stored transcript. */
  let resuming = $state(false);
  /**
   * This page reads a transcript started outside CawCo that no session
   * wraps, and nothing has been sent on it: the line over its composer.
   */
  const storedNote = $derived(
    // Read as the page opens, so its machine has said what it ran with by
    // the time a message is sent.
    !resuming && storedStore.resumePlan(viewId, storedWhere)
      ? transcriptWords.startedOutside
      : ""
  );

  /**
   * The first send on the stored transcript this page reads resumes it as
   * a session of CawCo's (client `resumeStored`), and the page becomes
   * that session's: its tab re-addressed where it stands. A start the
   * machine refused, or did not answer, puts the words back in the field
   * with its reason.
   */
  async function resumeWith(
    stored: ForkSource,
    text: string,
    extras: SendExtras,
    id: string
  ): Promise<string | undefined> {
    resuming = true;
    try {
      const outcome = await resumeStored(
        stored,
        text,
        extras,
        id,
        (instanceId) => workspace.retarget(viewId, instanceId)
      );
      if (outcome === "refused") {
        // Said in the transcript: the words stay his to send.
        draft.restore(text, extras);
        return;
      }
      return id;
    } catch (error) {
      draft.restore(text, extras);
      draft.notice = failureWords(error);
    } finally {
      resuming = false;
    }
  }

  function onstop(): void {
    // Through the tracker, not the bare legacy call: the record it leaves is
    // how the transcript recognises the coming `result.error` as the receipt
    // of THIS stop and renders "Interrupted" instead of a failure card.
    if (machineId) {
      submitCommand(viewId, machineId, { kind: "interrupt", intent: {} });
    }
  }

  /** The `/` menu opened: ask the session again what it offers. One with no process to ask (it sleeps) keeps what it last said. */
  function refreshMenu(): void {
    refreshFleetCommands(menuProject);
    if (machineId && liveForCommands) {
      detach(refreshCommands(viewId, machineId), "refreshCommands");
    }
  }

  /** Whether this conversation takes messages from here at all. */
  const writable = $derived(
    !!session &&
      !(prestart || unaddressable || readOnly || continuedTo || gone) &&
      // An ask alone has a composer only while the ask stands: it is the card.
      (asking || !askAlone) &&
      // A transcript that could not be read leaves the conversation as
      // writable as it was, its machine offline too: the hub keeps what is
      // sent until that machine is back. A send needs a machine to go to.
      (!fault || !!machineId)
  );

  /**
   * Something stands in the tray row on this conversation's composer:
   * the plan's ring or a connect ask's chip at the row's end
   * (`planRing` below), or a question standing as its bar there: one the
   * reader minimized (Composer `minimized`), or one that waited on a phone.
   */
  const trayStands = $derived(
    !!planProgressNow ||
      waitList.rows.length > 0 ||
      (run.front !== null && minimizedCards.has(run.front)) ||
      (asksKnown && composerAsk?.arriving === "folds")
  );
  /**
   * The conversation's connection (pane-said.svelte.ts): while it cannot
   * reach its agent, a distortion wave rises from under the composer and
   * holds, and comes back once it can.
   */
  const said = $derived(paneSaid(session ?? undefined));
  /** The rows could not be caught up, where no composer stands to say so. */
  const unsaidBehind = $derived(writable ? null : notCaughtUp(session));
  const wave = new DistortionWave(() => ({
    // The pane's own state says a machine away where no transcript stands.
    out: (said?.lost ?? false) && fault?.reason !== "offline",
    from: "bottom",
    outMs: dur("--duration-loop") * 2,
    backMs: dur("--duration-loop"),
    numbers: CONNECTION_WAVE,
    night: CONNECTION_WAVE_NIGHT,
    tint: CONNECTION_WAVE_TINT,
  }));
  /**
   * The room this pane's transcript keeps clear at its foot for the
   * composer standing over it: the composer's rows as last drawn over this
   * conversation (Composer's `rows`: its panel with a minimized question's
   * bar, a longer draft and its attachments), and the tray row while something stands in it (`trayStands`;
   * design.css `folds-tray-room`). Kept from the one-line box alone (`--composer-panel`),
   * the transcript's last rows scrolled under the question's bar and the
   * tray's chips (the owner's phone, 2026-12-04). An empty row's room kept
   * was a blank band under the last row (42px), as the
   * suggestion row's was (59px), so neither is counted: the suggestion chips
   * while a word is typed, a failed send's line and the ask it grows into
   * stand over the transcript's foot and move no row. A row arriving or
   * leaving changes only the foot: a reader scrolled up keeps the rows where
   * they stand, and a tail pinned at the end is made whole for it in the
   * same delivery (Transcript `rooms`). A conversation that cannot be
   * written to has no composer.
   *
   * Each pane keeps the rows the composer last drew over it, so the room
   * holds while the pane is off screen and is the same when it comes on
   * screen; before its first, the one-line box. Measured off the group's one
   * composer and copied down to every pane, the room was the showing
   * conversation's in all of them, and changed under the arriving one after
   * it had started to draw (the rows under a pinned tail moved 35px as a
   * switch's glide ended, when two tabs' trays differed).
   *
   * The rows go in as a length of their own (`--composer-room`, design.css),
   * so a measure equal to the one-line box leaves the clearance every
   * element of the pane inherits as it was.
   *
   * The composer stands on the screen's bottom inset (Composer `--dock-foot`:
   * `groups` and `--safe-bottom`), so the room under it counts the same
   * inset (`--composer-clearance`, `reserved`), read on the box that
   * carries both (`body`, data-safe-bottom): without it, on a phone with a home
   * indicator the composer and its tray row stood 34px higher than the
   * room kept for them, over the transcript's last line. The composer is
   * drawn outside this box, so it stands clear of the keyboard the composer
   * rides (`data-keyboard-clear`, platform/keyboard.svelte.ts): the room
   * rises with the composer, and the last line stays over it.
   */
  const composerRoom = $derived(
    writable ? "var(--composer-room) + var(--tray-room)" : "0px"
  );
  /**
   * The tray row's room folds (design.css `folds-tray-room`) with the chip
   * that comes or goes there while the pane is on screen. One that came or
   * went while it was away is in its place as the pane is shown.
   */
  let trayFolds = $state(false);
  let wasVisible = false;
  $effect.pre(() => {
    track(trayStands);
    const now = visible;
    untrack(() => {
      trayFolds = now && wasVisible;
      wasVisible = now;
    });
  });
  /**
   * Docked, the composer has a place of its own at the pane's foot and the
   * transcript's room ends over it: nothing scrolls under it. The place is
   * the composer at rest, from its tokens (`composerRoom`), never its
   * measured height: what grows out of it stands over the transcript's foot
   * as it does in a tab (the composer's surface brief, The Composer Layer Rule).
   */
  const reserved = $derived(
    docked && writable
      ? `calc(var(--float-foot) + ${composerRoom} + var(--spacing-items))`
      : null
  );

  /** This conversation's find: its field and its places grow out of the composer (find/conversation-find). */
  const find = $derived(findIn(viewId));

  /**
   * This conversation, as its group's composer sees it. Read through getters,
   * so the composer follows the session live while it is in front.
   */
  const binding: ComposerBinding = {
    draft,
    get agentName() {
      return agentName;
    },
    get busy() {
      return session?.busy ?? false;
    },
    get sending() {
      return sends.sending;
    },
    get note() {
      return storedNote;
    },
    get sendError() {
      return sendFailure;
    },
    get faultAgain() {
      return faultAgain;
    },
    get find() {
      return find;
    },
    get commands() {
      return commands;
    },
    get mentionsFrom() {
      return viewId;
    },
    get suggest() {
      return suggest;
    },
    get paneVisible() {
      return visible;
    },
    get pageAway() {
      // A pane that takes its surface as the sheet keeps the transcript,
      // from the frame it says so: the split's own word comes a frame later.
      return pageAway && drawer !== true;
    },
    get pageAnchor() {
      return pageAnchorOf(viewId);
    },
    get pageHold() {
      return pageHold;
    },
    get recallOf() {
      return viewId;
    },
    get session() {
      return viewId;
    },
    onsubmit,
    onmenu: refreshMenu,
    onstop,
    get offer() {
      return stackOffer;
    },
    get awayNote() {
      return stackNote;
    },
    get riders() {
      return riders;
    },
    get trayStands() {
      return trayStands;
    },
    get layers() {
      return stackLayers;
    },
    get ask() {
      return composerAsk;
    },
    onfoot: (next) => {
      parkedRoom = next.rises;
      latestOver = next.over;
      composerRows = next.rows;
      footMove = next.move;
      footHolds = next.holds;
    },
    get planRing() {
      return planProgressNow || waitList.rows.length > 0 ? planRing : undefined;
    },
  };

  // On the server, the group draws the composer this pane lends over it
  // (PaneLeaf, `ServedBindings`), as it will in the browser.
  if (!browser) {
    servedBindings()?.lend(viewId, writable && !docked ? binding : null);
  }

  $effect(() => {
    if (!writable || docked) {
      return;
    }
    const id = viewId;
    composerBindings.set(id, binding);
    return () => {
      if (composerBindings.get(id) === binding) {
        composerBindings.delete(id);
      }
    };
  });
</script>

<!-- Caw's face on a project conversation's turns (`live`: the turn in flight). -->
{#snippet face(live: boolean)}
  <CawFace size={18} status={live ? "working" : "ready"} />
{/snippet}

<!-- The composer's two slots, drawn by whichever composer is writing to this
     conversation: the one below on a desk, the deck's on a phone. -->
<!-- A direction of a pick parked in the composer, drawn from its design's build as every Preview is. -->
{#snippet directionDrawing(
  pick: ParkedPick,
  direction: ParkedDirection,
  onanswer: AnswerHeard | undefined
)}
  <DirectionDrawing
    args={direction.args}
    artifact={pick.artifact.id}
    file={direction.file}
    follow={(heard) => followDrawing(viewId, pick.artifact.id, heard)}
    name={direction.name}
    {onanswer}
    path={pick.path}
    size={direction.size}
    story={direction.story}
    tell={(told) => tellDrawnShape(viewId, pick.artifact.id, told)}
  />
{/snippet}

<!-- A canvas or a live preview an option of a decision card parked in the composer shows, drawn as its page draws it. -->
{#snippet cardPiece(card: ParkedCard, piece: CanvasPiece | PreviewPiece)}
  <CardPiece
    follow={(heard) =>
      followPiece(viewId, card.artifact.id, piece.artifact, heard)}
    {piece}
    tell={(told) => tellDrawnShape(card.askedBy, piece.artifact, told)}
  />
{/snippet}

{#snippet rowsAfter()}
  {@render afterRows?.()}
  {#each connectsUnder as row (row.request.requestId)}
    <ConnectCard
      answer={null}
      asker={row.asker}
      instanceId={row.instanceId}
      message={null}
    />
  {/each}
{/snippet}

{#snippet planRing()}
  <WaitingChip
    onopen={() => openWaiting(!waitList.shown)}
    rows={waitList.rows}
    shown={waitList.shown}
  />
  {#if planProgressNow}
    <PlanRing
      done={planProgressNow.done}
      onopen={() => openPlan(!planOpen)}
      open={planOpen}
      total={planProgressNow.total}
    />
  {/if}
{/snippet}

<!-- The list of what waits and the plan, as their cards on the composer's
     stack draw them (`stackLayers`). -->
{#snippet waitingBody(shown: boolean)}
  <WaitingCard
    again={waitList.again}
    failure={waitList.failure}
    faultOf={waitList.faultOf}
    onclose={() => openWaiting(false)}
    onopen={waitList.open}
    rows={waitList.rows}
    {shown}
  />
{/snippet}

{#snippet planBody(shown: boolean)}
  <PlanPane
    instanceId={viewId}
    onclose={() => openPlan(false)}
    onopenask={openPlanAsk}
    read={planRead}
    {shown}
  />
{/snippet}

<!-- A named state, not an empty pane: what happened, in one line, and the one
     thing that can be done about it. Each named state stands where the
     transcript's first row would, from the area's top on the transcript's
     start edge (`pad="transcript"`). The owner: "I didn't say center the
     whole block! No sane ui developer does this". -->
{#snippet faultState(view: NonNullable<typeof faultView>)}
  {#if view.fix}
    <!-- A read its machine's harness CLI refuses: its fix, as a start it
         blocks shows it, and the read comes once that lands. -->
    {const fix = $derived(view.fix)}
    <EmptyState
      kind="failed"
      line={view.line}
      pad="transcript"
      role="alert"
      scene={view.scene}
      title={view.title}
    >
      {#snippet more(look)}
        <HarnessBlock
          block={fix.block}
          machineId={fix.machineId}
          online={fix.online}
          primary={look.primary}
        />
      {/snippet}
    </EmptyState>
  {:else if view.retry}
    <EmptyState
      kind={view.kind === "offline" ? "offline" : "failed"}
      line={view.line}
      pad="transcript"
      {retry}
      role="alert"
      scene={view.scene}
      title={view.title}
    />
  {:else}
    <!-- A wait on an install: nothing to press until it lands. -->
    <EmptyState
      kind="waiting"
      line={view.line}
      pad="transcript"
      role="status"
      scene={view.scene}
      title={view.title}
    />
  {/if}
{/snippet}

{#snippet besideSurface(switcher: Snippet | undefined, sheet: boolean)}
  {#if besideDrawn && besideStages}
    {const read = $derived(besideStages)}
    <TaskPane
      allowedFrom={(stage) => movesFrom(read.stages, stage)}
      onchanged={() => {
        detach(readBeside(read.projectId), "read the task beside");
      }}
      onclose={() => putAway(viewId)}
      onmove={moveBeside}
      onopen={showBeside}
      projectId={besideDrawn.projectId}
      {sheet}
      stages={read.stages}
      {switcher}
      taskId={besideDrawn.taskId}
      tasks={read.tasks}
      todo={besideTodo}
    />
  {:else if besideDrawn && besideRefused}
    {const projectId = $derived(besideDrawn.projectId)}
    <FailedSurface onclose={() => putAway(viewId)} {switcher} what="task">
      <div class="p-inset">
        <Alert variant="destructive">
          <AlertDescription>
            {besideRefused}
            <TryAgain
              reads
              class="mt-items"
              onclick={() =>
                detach(readBeside(projectId), "read the task beside")}
              size="sm"
              {primary}
            />
          </AlertDescription>
        </Alert>
      </div>
    </FailedSurface>
  {/if}
{/snippet}

{#snippet missingState()}
  <EmptyState
    kind="failed"
    pad="transcript"
    scene="session-missing"
    primary={{ href: "/session", label: "Back to the fleet" }}
    title="This session isn't reachable"
  >
    {#snippet line()}
      No online machine has <code>{viewId}</code>. It may be on an offline
      machine or deleted.
    {/snippet}
  </EmptyState>
{/snippet}

<!-- The composer this pane draws itself: docked, where no group lends one. -->
{#snippet ownComposer()}
  <Composer
    fleet={composerFleet}
    {agentName}
    note={storedNote}
    ask={composerAsk}
    busy={session?.busy ?? false}
    {commands}
    {draft}
    {find}
    mentionsFrom={viewId}
    onfoot={(foot) => {
      parkedRoom = foot.rises;
      latestOver = foot.over;
      composerRows = foot.rows;
      footMove = foot.move;
      footHolds = foot.holds;
    }}
    onmenu={refreshMenu}
    {onstop}
    {onsubmit}
    paneVisible={visible}
    recallOf={viewId}
    sendError={sendFailure}
    {faultAgain}
    sending={sends.sending}
    showing={viewId}
    {suggest}
    stacks={[
      {
        id: viewId,
        awayNote: stackNote,
        offer: stackOffer,
        riders,
        trayStands,
      },
    ]}
  />
{/snippet}

{#snippet body(held: SessionState)}
  <div
    data-slot="body"
    data-pane-body={viewId}
    class="relative flex min-h-0 min-w-0 flex-auto flex-col pb-(--reserved) folds-tray-room"
    data-tray-stands={trayStands || undefined}
    data-tray-folds={trayFolds || undefined}
    data-keyboard-clear
    data-safe-bottom
    style:--composer-clearance={reserved
      ? "var(--spacing-groups)"
      : `calc(var(--float-foot) + ${composerRoom} + var(--spacing-groups))`}
    style:--composer-room={composerRows > 0
      ? `${composerRows}px`
      : "var(--composer-panel)"}
    style:--reserved={reserved}
  >
    <!-- The transcript area. Movement between conversations is owned by the
       pane above this one, so nothing here animates on a switch — this is
       the surface a swipe carries, not the thing that carries it. -->
    <div
      data-slot="transcript-slide"
      class={[
        "relative isolate flex min-h-0 flex-auto flex-col overflow-hidden fold-flat",
        !docked && "head-fade-scope",
      ]}
      {@attach wave.attach}
    >
      <!-- A named state, not an empty pane: what happened, in one line,
               and the one thing that can be done about it. -->
      {#if faultView}
        <div
          class="flex min-h-0 flex-auto flex-col under-bar-float"
          in:crossIn
          out:leave
        >
          {@render faultState(faultDrawn ?? faultView)}
        </div>
      {:else if unaddressable}
        <div
          class="flex min-h-0 flex-auto flex-col under-bar-float"
          in:crossIn
          out:leave
        >
          {@render missingState()}
        </div>
      {:else if blank}
        <div
          class="flex min-h-0 flex-auto flex-col under-bar-float"
          in:crossIn
          out:leave
        >
          {#if gone}
            <EmptyState
              kind="failed"
              line={conversationGoneWords.line(machineName(machineId))}
              pad="transcript"
              primary={{
                label: conversationGoneWords.start,
                onclick: (anchor) => startWhere(viewId, anchor),
              }}
              role="alert"
              scene="session-missing"
              title={conversationGoneWords.title}
            />
          {:else}
            <!-- Its own agent fills it (The Empty Starts Work Rule, a
               session's own case): the ask goes in this composer, unsent;
               with none here, the New Session form in its folder. -->
            <EmptyState
              pad="transcript"
              scene="transcript"
              primary={{
                label: firstAskLabel(session?.harness),
                onclick: (anchor) => askFirst(viewId, writable, anchor),
              }}
              title="No messages yet"
            />
          {/if}
        </div>
      {:else if veiled || mounted}
        <!-- The transcript stands mounted under the skeleton of its rows,
             unseen, measuring them, and the skeleton hands its place to them
             once they are drawn; over history still on its way, the
             skeleton alone, drawn only where it can be seen: a tab put away
             waiting for its history draws none (`drawn`). -->
        <TranscriptWaiting drawn={visible || mounted} {grace} loading={veiled}>
          {#if mounted}
            <div class="flex h-full min-h-0 flex-auto flex-col">
              <RegionBoundary
                onerror={() => {
                  stopped = true;
                }}
                part="transcript"
              >
                <Transcript
                  bind:this={transcript}
                  bind:latest
                  {agentName}
                  cardLeaves={!noteNow && !!standingNote}
                  {firstScreen}
                  {focused}
                  headRoom={docked?.headRoom}
                  latestInset={reserved ? "var(--spacing-items)" : undefined}
                  onuncovered={() => {
                    uncovered = noteWas;
                  }}
                  onshown={(drawn) => {
                    shown = drawn;
                    stopped &&= !drawn;
                  }}
                  {footMove}
                  latestOver={writable ? latestOver : 0}
                  parkedHeight={writable ? parkedRoom : 0}
                  footHolds={writable && footHolds}
                  session={held}
                  afterRows={afterRows || connectsUnder.length > 0
                    ? rowsAfter
                    : undefined}
                  {afterRowsAtWork}
                  {visible}
                  {reached}
                />
              </RegionBoundary>
            </div>
          {/if}
        </TranscriptWaiting>
        {#if mounted && !docked}
          <HeadFade />
        {/if}
      {/if}
      {#if writable}
        <FootFade bind:el={footFade} />
      {/if}
      <ConnectionWave {wave} />
    </div>

    <!-- Rows that could not be caught up, said under them where no composer
         stands to say it in its connection row. -->
    {#if unsaidBehind}
      <Unfold
        ><Behind fault={unsaidBehind} onretry={() => reread("retry")} /></Unfold
      >
    {/if}

    <!-- The group draws the composer (PaneLeaf), on the server too. -->
    {#if continuedTo}
      <p
        data-slot="continued"
        class="mx-auto mt-0 mb-groups flex max-w-full justify-center gap-inside px-inset py-items text-center type-meta text-tx-2"
        in:crossIn
        out:crossOut
      >
        <span class="flex-none whitespace-nowrap">{CONTINUED_IN}</span>
        <a
          class="hitbox pointer-coarse:hitbox:touch-area pointer-fine:hitbox:pointer-area min-w-0 text-accent underline-offset-2 hover:underline"
          href={rowHref(continuedTo.id)}
          ><span class="block truncate">{continuedTo.title}</span></a
        >
      </p>
    {:else if gone && !blank}
      <!-- What its page still shows stands above; one with nothing left of
           it says so there (its named state). -->
      <p
        data-slot="gone"
        class="mx-auto mt-0 mb-groups flex max-w-full flex-wrap items-center justify-center gap-x-items px-inset py-items text-center type-meta text-tx-2"
        in:crossIn
        out:crossOut
      >
        <span>{conversationGoneWords.under}</span>
        <Button
          label={conversationGoneWords.start}
          onclick={(event: MouseEvent & { currentTarget: HTMLElement }) =>
            startWhere(viewId, event.currentTarget)}
          size="sm"
          variant="ghost"
        />
      </p>
    {:else if !fault && (unaddressable || readOnly)}
      <p
        class="mx-auto mt-0 mb-groups px-inset py-items text-center type-meta text-tx-2"
        in:crossIn
        out:crossOut
      >
        This transcript is stored; the session isn't reachable from here.
      </p>
    {:else if docked && writable}
      <!-- No group lends a docked pane a composer: it draws its own, where
           the group's stands (PaneLeaf `.dock`), over the pane from the foot
           of the panel's bar (`headRoom`, as the transcript clears it),
           taking no press but the composer's own. -->
      <div
        data-slot="composer-dock"
        class="absolute inset-x-0 top-bar-room bottom-0 z-1 pointer-events-none"
        style:--bar-room={docked.headRoom ?? "0px"}
      >
        <RegionBoundary face="composer" part="composer">
          {@render ownComposer()}
        </RegionBoundary>
      </div>
    {/if}
  </div>
{/snippet}

<div
  data-slot="pane"
  data-find-view={viewId}
  class="relative flex min-h-0 min-w-0 flex-auto flex-col @container ground-here"
  {@attach measurePane}
>
  {#if prestart}
    <!-- Nothing stands behind the wait: the session does not exist yet. -->
  {:else if session}
    {#if docked}
      {@render body(session)}
    {:else}
      <SideSplit
        active={active && inView}
        phone={drawer}
        task={besideStages || besideRefused ? besideSurface : undefined}
        taskOpen={!!beside}
        {viewId}
        {visible}
        bind:pageAway
        bind:pageHold
      >
        {@render body(session)}
      </SideSplit>
    {/if}
  {:else if faultView}
    <!-- No session in the store yet, and the server's read was refused: the
         same named state the pane's own read would show. -->
    <div class="flex min-h-0 flex-auto flex-col under-bar-float">
      {@render faultState(faultDrawn ?? faultView)}
    </div>
  {:else if unaddressable}
    <div class="flex min-h-0 flex-auto flex-col under-bar-float">
      {@render missingState()}
    </div>
  {:else}
    <!-- No session in the store yet: the same placeholder the transcript
         area shows, so the two loading moments look like one, drawn only
         where it can be seen, as there (`drawn`). -->
    <TranscriptWaiting drawn={visible} {grace} />
  {/if}
  <!-- The move's wait: the whole pane until the session starts, then over
       its transcript until that has drawn, fading from over it (design
       §2e: the ready line is the transcript's first row by then). -->
  {#if move && (prestart || !(shown || namedState))}
    <div class="absolute inset-0 z-6 flex flex-col" out:crossOut>
      <MoveWait job={move} {phone} />
    </div>
  {/if}
</div>
