<script lang="ts">
  import { transcriptWords } from "@cawco/core/words/transcript";
  import { waitWords } from "@cawco/core/words/waits";
  /**
   * The scrolling transcript: the folded rows, virtualized. The live tail rides
   * as rows of its own (see `buildRowsFrom`), so streaming text, an open reasoning
   * block and the tool in flight all scroll with the conversation. Announces
   * genuine arrivals — and blocked-on-you — through a dedicated live region
   * beside the log, never through the virtualized container itself.
   */
  import { type Snippet, setContext, untrack } from "svelte";
  import { Virtualizer } from "virtua/svelte";
  import { edgePull } from "#lib/cawco/edge-pull.js";
  import { describeTool } from "#lib/components/features/tool-cards/descriptors.js";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import { EmptyState } from "#lib/components/ui/empty/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import transcriptTurnsBones from "#lib/components/ui/skeleton/bones/transcript-turns.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { TryAgain } from "#lib/components/ui/try-again/index.js";
  import { crossIn, rise } from "#lib/platform/arrives.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { graceWhile } from "#lib/platform/grace-while.svelte.js";
  import { whenIdle } from "#lib/platform/idle-build.svelte.js";
  import ServedRoot from "#lib/platform/served-root/ServedRoot.svelte";
  import {
    drawsServed,
    replayHeld,
    servedPrefix,
    UNWRITTEN,
  } from "#lib/platform/served-root/served-root.js";
  import { browser } from "$app/env";
  import ChatgptOffer from "../accounts/ChatgptOffer.svelte";
  import { stopWords } from "../accounts/switch.svelte";
  import { askFirst, EMPTY_LINES, firstAskLabel } from "../empty-asks";
  import { provideMarkdownBlocks } from "../markdown-blocks";
  import { measureRoom } from "../presence";
  import { provideSessionHere } from "../session-here";
  import { boardStore } from "../stores/board.svelte";
  import type { SessionState } from "../stores/sessions.svelte";
  import {
    faultMessage,
    readOlderPage,
    reconnectingNow,
  } from "../stores/transcript-reads.svelte";
  import { provideTurnSession } from "../stores/turns.svelte";
  import { provideBlockSources } from "../views/openui/block-media";
  import { afterPaint } from "../workspace/warm.svelte";
  import { workspace } from "../workspace/workspace.svelte";
  import AccountMoveDivider from "./AccountMoveDivider.svelte";
  import { ArrivalLedger } from "./arrival-ledger.svelte";
  import { provideLedger, type Ticket } from "./arrivals.svelte";
  import { BandRoom } from "./band-room.svelte";
  import { transcriptSources } from "./block-sources";
  import CatchUp from "./CatchUp.svelte";
  import CompactionDivider from "./CompactionDivider.svelte";
  import ConnectCard from "./ConnectCard.svelte";
  import { paneDrafts } from "./composer-draft.svelte";
  import type { StackMove } from "./composer-stack.svelte";
  import Delegate from "./Delegate.svelte";
  import { disclosureAt } from "./disclosure.svelte";
  import { FIRST_OFFSET_HTML } from "./first-offset";
  import {
    ConversationBlocks,
    provideInlineBlocks,
  } from "./inline-blocks.svelte";
  import { JumpToLatest } from "./jump-to-latest.svelte";
  import { KeptPlace } from "./kept-place.svelte";
  import Latest from "./Latest.svelte";
  import LiveRow from "./LiveRow.svelte";
  import { ListLanding } from "./list-landing.svelte";
  import { ListWhole } from "./list-whole.svelte";
  import { LiveRegion } from "./live-region.svelte";
  import MessageRow from "./MessageRow.svelte";
  import { MountedRows } from "./mounted-rows.svelte";
  import NoticeRun from "./NoticeRun.svelte";
  import { OlderPages } from "./older-pages.svelte";
  import { rowHolding } from "./open-at.svelte";
  import ParkedRecord from "./ParkedRecord.svelte";
  import QuestionCard from "./QuestionCard.svelte";
  import TranscriptRow from "./Row.svelte";
  import { RecordSeek } from "./record-seek.svelte";
  import { REPLY_FRAME } from "./reply-frame";
  import { RowBuild } from "./row-build.svelte";
  import { guessedSizes } from "./row-estimate";
  import { RowPresentation } from "./row-presentation.svelte";
  import { RowRails } from "./row-rails.svelte";
  import type { Row } from "./rows";
  import ServedRows from "./ServedRows.svelte";
  import Subagent from "./Subagent.svelte";
  import SystemLine from "./SystemLine.svelte";
  import { ScrollPin } from "./scroll-pin.svelte";
  import { SendSlides } from "./send-slides.svelte";
  import { ServedSizes } from "./served-sizes.svelte";
  import { speakerAgent } from "./speaker";
  import Thinking from "./Thinking.svelte";
  import ToolGroup from "./ToolGroup.svelte";
  import TranscriptBlock from "./TranscriptBlock.svelte";
  import { TYPICAL_LINES } from "./TranscriptWaiting.svelte";
  import { TranscriptFind } from "./transcript-find.svelte";
  import { FOOT_ROOM } from "./transcript-foot";

  let {
    session,
    visible,
    reached = false,
    focused,
    agentName,
    onlanded,
    onshown,
    firstScreen = false,
    parkedHeight = 0,
    footHolds = false,
    latestOver = 0,
    latest = $bindable(),
    cardLeaves = false,
    onuncovered,
    footMove,
    latestInset,
    afterRows,
    afterRowsAtWork = false,
    headRoom,

    /**
     * Whether this transcript is on screen at all. Governs how OFTEN rows are
     * built: a pane nobody can see reads its session only at the scheduler's
     * slow tier, and never in the flush that brings it on screen.
     */
    /**
     * Whether this is the transcript being worked in. Governs how EAGERLY
     * rows are rebuilt, and who announces. The end is kept by every
     * transcript on screen whose reader is there (ScrollPin `pinned`).
     *
     * Defaults to `visible`, so the single-pane case — one transcript, on
     * screen, being read — behaves exactly as it always has.
     */
    /** Optional callback when the transcript first renders content. */
    /**
     * Told whether this transcript's list is drawn (`shown`, below), and told
     * false when this transcript goes: the pane's placeholder stands over it
     * exactly while it is not.
     */
  }: {
    session: SessionState;
    visible: boolean;
    /** A press is reaching for its pane, out of sight: the rows its view holds build at once, as shown (SessionPane `reached`). */
    reached?: boolean;
    focused?: boolean;
    agentName: string;
    onlanded?: () => void;
    onshown?: (shown: boolean) => void;
    /**
     * The rows are the server's first screen of this conversation (the
     * page a cold load was served with): in a transcript made on the
     * server's markup they stand, painted at the tail from its HTML on,
     * until the list has landed and is drawn in their place (`servedFirst`).
     */
    firstScreen?: boolean;
    /** What stands after the last row, in the list's flow (a project's setup element, SetupWell). */
    afterRows?: Snippet;
    /**
     * What stands after the rows says the agent is at work, in words of
     * its own (a setup element's live line and steps): the bare working
     * line ("Thinking…") stands down, so his work is said once.
     */
    afterRowsAtWork?: boolean;
    /**
     * How far what rises past the composer lent to this conversation (an
     * ask it grows into, an offer on its tray row) stands over the foot, px.
     * Set on the box that reads it (`.parked-room`), never on a box around
     * the list: it changes as the composer measures itself and as it is lent
     * from tab to tab, and written above the list it restyled every row in
     * the list each time.
     */
    parkedHeight?: number;
    /** The person is tapping through a run of asks on the composer lent to this conversation (ComposerFoot `holds`): the view at the tail holds still under the cards, the rows their answers add with it, and goes to the tail once, as the hold ends. */
    footHolds?: boolean;
    /** What stands over the foot past the composer's clearance that `latest` is not carried over with the tray row (ComposerFoot `over`), in px. */
    latestOver?: number;
    /** What stands over the foot (the way back to the tail, the catch-up): the composer's stack carries it with the tray row (composer-stack.svelte.ts `rideTray`). */
    latest?: HTMLElement;
    /** The card over the foot was put away and stands until `onuncovered`: the rows it uncovers are built first (SendSlides `#hold`). */
    cardLeaves?: boolean;
    /** The card goes now, the rows with it. */
    onuncovered?: () => void;
    /** The composer's stack's move now (ComposerFoot `move`): the rows coming down into the room a card leaves ride its clock (SendSlides `slideFoot`). */
    footMove?: () => StackMove | null;
    /** Where the way back to the tail rests, up from the scroller's foot, when the pane says (a docked conversation's). */
    latestInset?: string;
    /**
     * How far a bar floating over the transcript's top stands into it, a CSS
     * length (a docked conversation's panel bar): the first row clears it at
     * rest and scrolls under it.
     */
    headRoom?: string;
  } = $props();

  setContext("cawco:machine", () => session.machineId);
  provideSessionHere(() => session.instanceId);
  // An agent's blocks in its replies (tsk-330): drawn by the rows' markdown,
  // their versions read off this conversation.
  provideInlineBlocks(new ConversationBlocks(() => session));
  // Their pictures, clips, sounds and pages, read from the session's
  // machine, its project's folder and its artifacts.
  provideBlockSources(
    transcriptSources(() => ({
      instanceId: session.instanceId,
      machineId: session.machineId,
      pending: session.pending,
      projectId: boardStore.instanceIndex.byId.get(session.instanceId)
        ?.projectId,
    }))
  );
  provideMarkdownBlocks(TranscriptBlock);

  /** One transcript, on screen, being read: `focused` follows `visible`. */
  const isFocused = $derived(focused ?? visible);

  /**
   * The old single flag, kept as the name the rest of this file reads.
   *
   * Everything below that asks "am I the transcript the reader is at" —
   * riding the streaming tail, announcing turns, landing on reactivation —
   * means FOCUSED. Only the row-building freeze means VISIBLE, and it says
   * so where it happens.
   */
  const active = $derived(isFocused);
  // The transcript opens on the latest message, not the top. virtua fires an
  // onscroll on mount (scrollTop 0, tall content) which would flip `atBottom`
  // false before the tail-follow effect runs, leaving the reader at the top —
  // so the first landing is unconditional, and only then does `atBottom` govern.
  // Declared up here because the build reads it, and the server evaluates the
  // rows before the scroller's own state is declared.
  let landed = $state(false);
  /**
   * Whether the list is drawn. Until the first landing has put the rows where
   * they will stay, it is laid out and measured but not painted: see the
   * reveal below. Declared up here with `landed`, which the build reads.
   * This instance's own, from false: a transcript mounted again — a pane
   * remounting, a module replaced in development — measures and lands
   * before it is painted, like the first one.
   */
  let shown = $state(false);
  $effect(() => {
    const drawn = shown || servedFirst;
    untrack(() => onshown?.(drawn));
    return () => untrack(() => onshown?.(false));
  });
  /**
   * What the engines below are handed to read of this component and of one
   * another: its props and flags, and each engine as a getter, so an engine
   * constructed later is there by the time one reads it.
   */
  /**
   * This transcript is made on the server's markup (served-root.ts): its
   * first screen's rows are the server's, kept static, and its list is
   * built under them a row a task (MountedRows `admitAll`).
   */
  const fromServer = drawsServed();
  const host = {
    get fromServer() {
      return fromServer;
    },
    get standsIn() {
      return servedFirst;
    },
    get active() {
      return active;
    },
    get agentName() {
      return agentName;
    },
    get isFocused() {
      return isFocused;
    },
    get landed() {
      return landed;
    },
    set landed(value) {
      landed = value;
    },
    get onlanded() {
      return onlanded;
    },
    get parkedHeight() {
      return parkedHeight;
    },
    get footHolds() {
      return footHolds;
    },
    get cardLeaves() {
      return cardLeaves;
    },
    get onuncovered() {
      return onuncovered;
    },
    get footMove() {
      return footMove;
    },
    get session() {
      return session;
    },
    get shown() {
      return shown;
    },
    set shown(value) {
      shown = value;
    },
    get visible() {
      return visible;
    },
    get reached() {
      return reached;
    },
    get slides(): SendSlides {
      return slides;
    },
    get rowBuild(): RowBuild {
      return rowBuild;
    },
    get arrivals(): ArrivalLedger {
      return arrivals;
    },
    get rowDraw(): RowPresentation {
      return rowDraw;
    },
    get mounted(): MountedRows {
      return mounted;
    },
    get whole(): ListWhole {
      return whole;
    },
    get keeper(): KeptPlace {
      return keeper;
    },
    get seen(): { readonly older: boolean } {
      return seen;
    },
    get older(): OlderPages {
      return older;
    },
    get pin(): ScrollPin {
      return pin;
    },
    get seek(): RecordSeek {
      return seek;
    },
    get landing(): ListLanding {
      return landing;
    },
    get jumper(): JumpToLatest {
      return jumper;
    },
    get finder(): TranscriptFind {
      return finder;
    },
    get region(): LiveRegion {
      return region;
    },
  };

  const arrivals = new ArrivalLedger(host);

  const rowBuild = new RowBuild(host);

  const slides = new SendSlides(host);

  /**
   * While the session is stopped at its account's limit, its newest account
   * line is that stop, drawn as a wait with its way out
   * (switch.svelte.ts `stopWords`); every older one stays history.
   */
  const stop = $derived.by(() => {
    const instance = boardStore.instanceIndex.byId.get(session.instanceId);
    // A ChatGPT session's offer is drawn under the words (ChatgptOffer).
    const words = instance ? stopWords(instance, true) : undefined;
    const key = words
      ? rowBuild.rows.findLast((one) => one.kind === "account")?.key
      : undefined;
    const offer = instance?.stalled?.offer;
    return words && key && instance
      ? { key, words, ...(offer ? { offer: { instance, offer } } : {}) }
      : undefined;
  });
  /**
   * A ChatGPT session stopped on its plan whose transcript holds no account
   * line to draw the stop on (one its plan's removal or sign-out left on no
   * account): the stop and its offer stand after its rows instead.
   */
  const looseStop = $derived.by(() => {
    if (stop) {
      return;
    }
    const instance = boardStore.instanceIndex.byId.get(session.instanceId);
    const offer = instance?.stalled?.offer;
    const words = instance && offer ? stopWords(instance, true) : undefined;
    return instance && offer && words ? { instance, offer, words } : undefined;
  });
  /**
   * virtua's size for a row it has not measured yet — and a transcript's
   * newest row is always one it has not measured. The smallest row there is:
   * one tool line and its gap. Guessing high put phantom height at the tail
   * (320px for a 40px indicator) that the follow chased and virtua then took
   * back, with a jump that froze its range and dropped the very row that was
   * arriving. Guessing low, a new row can only grow once it is measured —
   * which the follow rides — and it sits inside virtua's render buffer from
   * its first frame. Leaving the size to virtua is worse still: until it has
   * measured a viewport's worth it renders no buffer at all.
   */
  const ROW_ESTIMATE = 21;
  /**
   * THE ROOM BEFORE THE ROWS, while a page before them is unread: the
   * transcript's own skeleton (`OLDER_TURNS` turns of it), in the column,
   * where a reader who outruns the reads finds the turns still coming,
   * never a line laid over a row.
   *
   * On iOS WebKit it stands one length tall (`--spacing-older-room`), the
   * skeleton at its foot. There virtua writes no scroll while a touch scroll
   * moves, and holds every row put in front or measured above the view as
   * rows drawn above the list (OlderPages `held`): this room is where they
   * stand and the reader's scroll reaches them, the skeleton giving way to
   * them from its foot. A scroll that never comes to rest, a hard flick
   * caught again before it stops, carries on into them: six flicks in four
   * seconds went 24,000 to 27,000px up (iPhone 17 Pro Simulator, iOS 27.3),
   * and in a room of 20,000px the reader's scroll stopped at the scroller's
   * top, the held rows over it. Elsewhere virtua writes as it goes, and the
   * room is the skeleton's own height.
   */
  /** Rows the first screen at the reader's place draws from the one at the view's top: a desk's screen of short rows, those past the view skipped (ServedRows). */
  const PLACE_ROWS = 24;
  /** Turns of the skeleton in the room, from its foot up. */
  const OLDER_TURNS = 3;
  /**
   * The drawn height of the line that stands in the dock until a record
   * sought lands (the open-at line), px: added to the foot,
   * so at the tail the last row ends over it, never under it. The dock
   * floats at no height in the flow, and its column hangs up from the foot's
   * top (a long list) or from the end of the content (a list shorter than
   * its view, where the sticky box rests in its own place): with no room
   * of its own, a line there covered the newest rows and their presses (a
   * failed send's Retry, host run 41f12701).
   * The foot growing is the composer's room growing (`ListWhole`'s foot
   * observer): a view at the tail follows it, a view elsewhere keeps its
   * place.
   */
  let dockRoom = $state(0);
  const measureDockRoom = frameSize(
    (node: HTMLElement) => node.clientHeight,
    (value) => {
      dockRoom = value;
    }
  );
  /**
   * The catch-up is said once it has lasted past the wait's grace: most land
   * a frame or two behind the switch, and the line drawn for those rose and
   * went before it could be read.
   */
  const catchingUp = graceWhile(() => rowBuild.catching);
  const rowDraw = new RowPresentation(host);

  const rails = new RowRails(host);

  const mounted = new MountedRows(host);

  const whole = new ListWhole(host);

  // Before the keeper: a transcript mounted hidden (a tab restored behind
  // another) keeps its place as it is built, and that reads the pin.
  const pin = new ScrollPin(host);

  const keeper = new KeptPlace(host);

  /**
   * What stood before the first screen comes in front of it once the list has
   * been drawn in its place, a frame on, as a page read does: in the frame
   * that swaps them, a browser counts every row as moved by what came above
   * it (0.77 of layout shift, Chromium at 1440). And with no finger down that
   * virtua never heard land (ScrollPin `unheard`): it holds its scroll for a
   * touch it knows of.
   */
  let olderMay = $state(false);
  const seen = {
    get older(): boolean {
      return olderMay || seek.asked > 0;
    },
  };
  $effect(() => {
    if (shown && !(pin.unheard || olderMay)) {
      return afterPaint(() => {
        olderMay = true;
      });
    }
  });

  const seek = new RecordSeek(host);

  const older = new OlderPages(host);

  const bandRoom = new BandRoom(host);

  const landing = new ListLanding(host);

  provideTurnSession(() => session);

  provideLedger({
    take(id) {
      const ticket = arrivals.tickets.get(id) ?? null;
      if (ticket && ticket.kind !== "arrive") {
        arrivals.tickets.delete(id);
      } else if (ticket && ticket.start === null) {
        const { currentTime } = document.timeline;
        ticket.start = typeof currentTime === "number" ? currentTime : null;
      }
      return ticket;
    },
    done(id) {
      arrivals.tickets.delete(id);
    },
    get watched() {
      return arrivals.watched;
    },
  });
  const jumper = new JumpToLatest(host);

  const finder = new TranscriptFind(host);

  const region = new LiveRegion(host);

  /**
   * THE SERVER'S FIRST SCREEN IS PAINTED, AND THE LIST TAKES ITS PLACE.
   *
   * A cold load's rows are the page the server read (`firstScreen`), and the
   * server draws them where the list will: in the transcript's own scroller,
   * under the room older turns come into, on the foot. The newest rows are on
   * screen from the HTML's first paint (first-offset.ts puts the scroller
   * there), and the reader scrolls them as they will the list. The list is
   * made unpainted in the same place, at those rows and their heights
   * (`beginAt`, ServedSizes), and is drawn in the frame they go: under a
   * finger or its momentum too, since the scroller stays and nothing writes
   * its scroll. The list itself serves nothing (no `ssrCount`): two copies
   * of every row in the HTML, one of them never painted, were what a long
   * session's cold load weighed and hydrated.
   *
   * They stood in a scroller of their own over the list's, and an engine
   * hands no momentum from one to another: the list waited for the reader's
   * scroll to rest, and one who flicked from the first second on bounced at
   * the end of the first screen, six flicks and more, for as long as they
   * went on.
   *
   * ONLY THE SERVER'S OWN ROWS STAND IN. A transcript made again while that
   * page still holds (its pane not shown as it went live, a tab closed and
   * opened, a try again) has no rows of the server's to keep in sight, nor
   * their heights to make its list at, and opens as any conversation does:
   * unseen until its own rows stand. Drawn in the browser all the same, a
   * first screen stood 2,750px past the end of a list made at the estimate,
   * in the scroller both share: no row of the list ever came into view, and
   * it never took the first screen's place.
   *
   * A landing at the tail stands in its tail; a reload returning to the
   * reader's place stands in that place: the server read the newest page back
   * through it (+page.server.ts `through`) and draws the rows from the one at
   * the view's top. A transcript opened at a record lands elsewhere, and the
   * pane's placeholder stands over it (`onshown`).
   */
  const servedHere = $derived(fromServer && firstScreen);
  const madeAt = untrack(() => {
    const { resume } = keeper;
    return servedHere && resume && !resume.tail && "block" in resume
      ? resume
      : null;
  });
  if (madeAt) {
    rowDraw.beginAt(madeAt.block);
  }
  /**
   * The first screen has gone from the page. The list drawn, it is hidden, and
   * goes once no finger is down: a touch's events go to the element it landed
   * on, and with a row of it gone from under the finger the scroller never
   * heard the finger lift (Mobile Safari, iOS 27.3).
   */
  let gone = $state(false);
  $effect(() => {
    if (shown && !pin.finger) {
      gone = true;
    }
  });
  /** Where the first screen stands: at the tail, at the reader's place, or nowhere. */
  const servedAs = $derived.by((): "tail" | "place" | null => {
    if (!servedHere || gone || rowDraw.renderedRows.length === 0) {
      return null;
    }
    if (keeper.standsAtTail) {
      return "tail";
    }
    return madeAt &&
      seek.asked === 0 &&
      rowHolding(rowDraw.renderedRows, madeAt.block) >= 0
      ? "place"
      : null;
  });
  /** The rows the first screen at the reader's place draws: from the one at the view's top, a screen's worth and more. */
  const placeRows = $derived.by(() => {
    if (servedAs !== "place" || !madeAt) {
      return [];
    }
    const from = rowHolding(rowDraw.renderedRows, madeAt.block);
    return rowDraw.renderedRows.slice(from, from + PLACE_ROWS);
  });
  /** A first screen stands in for the list, at its tail or at the reader's place. */
  const servedFirst = $derived(servedAs !== null && !shown);

  /** How tall the room before the rows stands (the markup's `older-room`). */
  const roomHeight = $derived.by(() => {
    if (servedFirst) {
      return servedAs === "tail"
        ? "flex-auto"
        : "h-first-room supports-[-webkit-touch-callout:none]:h-older-room";
    }
    if (older.met) {
      return "h-(--older-held)";
    }
    return older.kept === null
      ? "supports-[-webkit-touch-callout:none]:h-older-room"
      : "h-older-kept";
  });
  /** The room and a tail's first screen stand in one box of the room's length, the rows at its foot. */
  const firstRoom = $derived(
    servedFirst && servedAs === "tail" && older.strip === "room"
  );

  /** The served rows' heights, which the list is made at (served-sizes.svelte.ts). */
  const served = new ServedSizes(
    untrack(() => servedFirst),
    () => rowDraw.renderedRows,
    ROW_ESTIMATE
  );

  /**
   * Where the reader is, kept for every way back to this conversation
   * (KeptPlace `keepWhere`, first-screen-fit.ts), whichever drew it: at
   * each rest away from the tail, not only the first, and as the view
   * comes back to the tail, which takes the place kept away from it.
   * Kept as each rest settles, not only as the pane goes, when a reload's
   * request can leave before the pref is written.
   */
  $effect(() => {
    if (!shown) {
      return;
    }
    // biome-ignore lint/complexity/noVoid: read-only dependency
    void pin.atBottom;
    // biome-ignore lint/complexity/noVoid: read-only dependency
    void pin.restsAway;
    return whenIdle(() => {
      keeper.keepWhere();
      if (seek.leftBehind) {
        workspace.movedOn(session.instanceId);
      }
    });
  });

  // The first screen gone, the list stands where its rows stood: a press
  // held on them is pressed there (served-root `replayHeld`).
  $effect(() => {
    if (fromServer && !servedFirst) {
      replayHeld();
    }
  });
</script>

<!-- The transcript's own turns, as its skeleton draws them. Captured with the
     transcript's inset in them, so they stand out over the inset of the box
     they are drawn in: inside it, they stood an inset in from the rows. -->
{#snippet turnsBones()}
  <SkeletonOf
    class="-mx-inset"
    bones={transcriptTurnsBones}
    deferred
    grid="grid grid-cols-1"
    label={waitWords.transcript}
    loading
    place="transcript:older"
    typical={{ count: OLDER_TURNS, lines: TYPICAL_LINES }}
  />
{/snippet}

<!-- The room before the rows while a page before them is unread
     (`h-older-room`): the transcript's own turns, as its skeleton draws them,
     in the part of the room the rows virtua holds in front of the list do
     not take (`held`, px, from the room's foot), standing on them, so they
     end where the first row drawn begins. Held to the view's foot while the
     reader is further up the room than they reach, so wherever the reader
     stands in it they see turns coming, never the bare surface. Its height
     on iOS WebKit alone, which the one property only iOS WebKit has picks
     out (`-webkit-touch-callout`), as virtua picks out iOS by its user
     agent. The bones stand while the pane is put away: elsewhere they are
     the room's height, and taken down with the pane they took the list a
     screen up its scroller, where virtua, re-cutting its range in a pane
     nothing measures, mounted the screen above the view at `ROW_ESTIMATE`
     a row (35-80 rows a switch, never measured, kept while away); shown
     again, the bones were built and measured afresh. A pane put away runs
     no loop (`data-offscreen`, design.css). The room stands above the
     screen a conversation opens on, so the server draws its room and none
     of its bones (`deferred`): drawn there at every captured width, they
     were 1.9 MB of the page's 2.6 MB. As a cold load's first screen stands
     (`servedFirst`), the room is what the box of both leaves above its rows
     (`first-room`), or that whole length above the reader's place; and as
     tall as it stood then from there on (`kept`), so the list taking the
     first screen's place moves nothing. It clips what it holds, so it runs to
     the scroller's edges as the rows' ground does (`ground-to-edges`): the
     bones behind the scroller stood beside these where a scrollbar takes
     room. Once nothing older is left to come, the bones are not seen and run
     no loop, but keep the room its height: it is a reserve, on the rows' own
     ground (OlderPages `strip`). -->
{#snippet olderRoom(held: number, bones: boolean)}
  <div
    data-slot="older-room"
    class={[
      "-mx-inset flex flex-col overflow-clip fold-flat px-inset",
      roomHeight,
    ]}
    style:--older-held="{held}px"
    style:--older-kept="{older.kept ?? 0}px"
  >
    <div class="flex min-h-0 flex-auto flex-col justify-end">
      <div
        data-offscreen={!bones || undefined}
        class={["sticky bottom-0 ground-to-edges", !bones && "invisible"]}
      >
        {@render turnsBones()}
      </div>
    </div>
    <div
      class="shrink-0 supports-[-webkit-touch-callout:none]:h-(--older-held)"
    ></div>
  </div>
{/snippet}

<!-- One row's content, as the list draws it and as the server's first
     screen stands it in (`servedFirst`): `ticket` is the row's arrival or fold
     (`Row`), and `announce` whether a live row speaks (only the list's). -->
{#snippet rowBody(row: Row, ticket: Ticket | null, announce: boolean)}
  <!-- The live row, and the answer it streamed once that has
       landed (rows.ts `keepLive`): one branch, so the settle is
       the same LiveRow updating, not a MessageRow mounting. -->
  {#if row.kind === "live" && afterRowsAtWork && row.indicating && !row.thinking && !row.text}
    <!-- Said by what stands after the rows. -->
  {:else if row.kind === "live" || (row.kind === "single" && row.streamed)}
    <LiveRow {agentName} {announce} {row} />
  {:else if row.kind === "single" || row.kind === "queued"}
    <MessageRow
      {agentName}
      folding={ticket?.kind === "fold"}
      grouped={row.grouped}
      message={row.message}
      runsOn={rails.runsOn.has(row.key)}
    />
  {:else if row.kind === "tools"}
    <ToolGroup messages={row.messages} />
  {:else if row.kind === "question"}
    <QuestionCard asker={agentName} message={row.message} />
  {:else if row.kind === "parked"}
    <ParkedRecord asker={agentName} message={row.message} />
  {:else if row.kind === "connect"}
    <ConnectCard
      answer={row.answer}
      asker={agentName}
      instanceId={session.instanceId}
      message={row.message}
    />
  {:else if row.kind === "harness"}
    <SystemLine
      disclosed={disclosureAt(session.instanceId, row.key)}
      harness={row.note}
    />
  {:else if row.kind === "compaction"}
    <CompactionDivider
      lead={ticket?.kind === "arrive" ? ticket.lead : null}
      {row}
    />
  {:else if row.kind === "account"}
    <AccountMoveDivider
      offer={stop?.key === row.key ? stop.offer : undefined}
      {row}
      stop={stop?.key === row.key ? stop.words : undefined}
    />
  {:else if row.kind === "notices"}
    <NoticeRun {row} />
  {:else if row.kind === "subagent"}
    <Subagent
      agent={speakerAgent(agentName)}
      branch={row.branch}
      spawn={row.spawn}
    />
  {:else if row.kind === "delegate"}
    <Delegate message={row.message} />
  {:else if row.kind === "thinking"}
    <Thinking live={row.live} text={row.text} />
  {:else if row.kind === "livetool"}
    {const d = $derived(
      describeTool(row.glance.name, undefined, undefined, "pending")
    )}
    {const LiveIcon = $derived(d.icon)}
    <!-- The in-flight tool is a rail row on the same columns as the
         calls it becomes (app.css `.rail-row`, `.rail-line`): one
         line, at the transcript's line height. No colour on the
         glyph: the tool family's `text-tool-*` tint governs it, the
         generic case inheriting the row's strong ink. -->
    <div
      data-tx-rail
      data-slot="livetool"
      class="min-h-row-compact coarse:min-h-control-lg type-label text-tx rail-row rail-line"
    >
      <span data-slot="rail-cell" class="rail-cell {d.color}"
        ><LiveIcon class="size-icon-16" /></span
      >
      <!-- The same anatomy the settled ToolGroup row has: the
           descriptor's verb, then the mono argument, the verb
           omitted where the object is the whole sentence. Printing
           `glance.name` here and `d.label` once it settled changed
           the call's vocabulary the instant it completed. -->
      <!-- The argument gives way first, on the verb's baseline (ToolGroup's
           row). -->
      <span data-box class="rail-line items-baseline flex-1">
        {#if d.label}
          <span
            class="font-medium text-tx flex-initial min-w-0 overflow-clip text-ellipsis whitespace-nowrap"
            >{d.label}</span
          >
        {/if}
        <span
          class="type-code text-tx-2 overflow-clip text-ellipsis whitespace-nowrap min-w-0 flex-1"
          >{row.glance.glance}</span
        >
      </span>
    </div>
  {/if}
{/snippet}

<!-- Off-screen, and the only thing on this surface that speaks. Two channels:
     what just arrived (polite, queued behind the reader), and what is blocking
     (assertive, because the run has stopped). -->
<p aria-atomic="true" aria-live="polite" class="sr-only" role="status">
  {region.announcement}
</p>
<p aria-atomic="true" aria-live="assertive" class="sr-only">
  {region.blockedNote}
</p>

<!-- THE TRANSCRIPT LIES OVER ITS BONES. An engine moves a scroll off the main
     thread, and a flick on another goes 28px a millisecond (iPhone 17 Pro
     Simulator): a screen and more past the rows virtua has mounted, and past
     what the scroller has painted, thirteen turns of it bare surface for
     350ms. Nothing in the scroller can stand there in time, its sticky boxes
     and a layer of their own included, so these stand behind it, still and
     painted already, and each row drawn covers them by its own ground
     (`rows-ground`): where no row is drawn yet, the reader sees turns
     coming. They run no loop (`data-offscreen`): rows cover them but for a
     moment. -->
{#if shown || (servedFirst && older.strip === "room")}
  <div
    data-slot="bones-under"
    data-offscreen
    data-shown={shown || undefined}
    aria-hidden="true"
    class="absolute inset-0 px-inset not-data-shown:bones-lines flex flex-col justify-end overflow-clip fold-flat pointer-events-none"
  >
    {#if shown}
      {@render turnsBones()}
    {/if}
  </div>
{/if}

<!-- Asymmetric content padding is the DESIGN.md ledger signature: inline
     start --spacing-groups (25), inline end --spacing-groups (21). The foot's height
     (`.foot`), which what floats over it stands on, is --foot-room. What
     scrolls here is its own stacking context, so nothing in it (a row's
     raised mark, a card's z-index) rises over the pane's fades (FootFade,
     HeadFade): every child but the dock is isolated. What covers its foot
     (`--foot-cover`: the composer's clearance, the dock's lines and the ask
     risen past the composer, the room the foot and the parked room keep
     at the end) is its scroll padding, so whatever is brought into view
     here (`scrollIntoView`, `bringIntoView`) stops above the composer,
     never under it. The view is kept in
     place by this component alone (`keepPlace`, and virtua inside its
     list): a browser that anchors scrolling moved it a second time for the
     strip before the list. Its scroll drives the pane's head blur
     (HeadFade), which finds it inside the pane's `head-fade-scope`.
     Its height is its pane's share and takes nothing from what it holds
     (`contain-size`): the iPhone's room before the rows is 500,000px, and
     WebKit shrinks that to the view with an error of up to 3/64px that
     moves with the list's own padding (ListWhole `spare`), which is worked
     out from this height. -->
<div
  data-tx-columns
  data-slot="tr"
  aria-label={transcriptWords.transcript}
  style:--foot-room={FOOT_ROOM}
  style:--head-room={headRoom}
  style:--foot-cover="calc(var(--foot-room) + {dockRoom + pin.roomHeight}px)"
  class={[
    "flex-auto contain-size anchor-none head-fade-scroller scroll-foot-cover focus-clears-head pt-0 fold-room-0 px-inset min-h-0 relative tx-columns",
    older.stopped ? "overflow-y-hidden" : "overflow-y-auto",
  ]}
  role="log"
  bind:this={pin.scroller}
  {@attach pin.measureView}
  {@attach pin.readerInput}
  {@attach edgePull}
>
  <!-- THE BOUNCE AT THE BEGINNING SHOWS THE GROUND. A scroller that bounces
       (iOS, a Mac) pulls what it holds down at its top, and the bones behind
       it stood in the gap over turn 0 for as long as the bounce lasted
       (0.4s, iPhone 17 Pro Simulator). With no page before the rows, no turn
       is coming there: this is the ground on up from the scroller's own top,
       as far as its height, which no bounce outreaches. Above the top there
       is no scrolling to it. In a layer of its own (`will-change`), as the
       engine paints a scroller's tiles from its top down. -->
  {#if shown && older.strip !== "room"}
    <div
      data-slot="ground-above"
      aria-hidden="true"
      class="absolute inset-x-0 bottom-full h-full ground-here will-change-transform pointer-events-none"
    ></div>
  {/if}
  <!-- Empty is what is drawn: a conversation whose one row is folding away
       as its retry comes in is not empty for the frame between the two, and
       the empty state shown there pushed the fold 53px down. -->
  {#if (session.loading || session.cursor !== null) && rowDraw.renderedRows.length === 0}
    <p
      data-slot="transcript-empty"
      class="mark-line isolate flex items-center mark-inside type-meta text-tx-2 py-groups"
      style:padding-top={headRoom
        ? `calc(var(--spacing-groups) + ${headRoom})`
        : undefined}
    >
      <LiveDot /><span>Loading transcript…</span>
    </p>
  {:else if rowDraw.renderedRows.length === 0}
    <!-- Only once the read has said the conversation is empty, fading in
         where it stands. The two keys that do anything from the composer
         below. Left-aligned: this surface is a ledger. -->
    <div class="isolate pt-(--head-room,0px)" in:crossIn>
      <!-- Its one action starts the work (DESIGN.md, The Empty Starts Work
           Rule, a session's own case): its own agent asked, in this
           session's composer, unsent; with no composer standing, the New
           Session form in its folder with the same words. -->
      <EmptyState
        line={EMPTY_LINES.transcript}
        scene="transcript"
        primary={{
          label: firstAskLabel(session.harness),
          onclick: (anchor) =>
            askFirst(
              session.instanceId,
              paneDrafts.has(session.instanceId),
              anchor
            ),
        }}
        title="No messages yet"
      />
    </div>
  {/if}

  <!-- The room before the rows, and the rows. With a tail's first screen in
       it this box is the room's length, the rows at its foot: each row the
       page's HTML brings takes its height from the room, and none already
       there moves. -->
  <div
    class={[
      firstRoom &&
        "flex flex-col min-h-first-room supports-[-webkit-touch-callout:none]:min-h-older-room",
    ]}
  >
    <!-- What is before the first row, while there is a page before it: the
       room the older rows come into (`olderRoom`), or — that page could not
       be read — why, and the way to ask for it again. A page is asked for
       well before the reader reaches the first row (OlderPages `askOlder`).
       The failed line's button stands off the first row by the line's own
       block padding. It is the list's, and drawn with it (`shown`): laid
       out and measured from the start, so virtua and the pin count it as
       the list lands, and painted in the frame the list is. Until then the
       bones behind the scroller are what the reader sees there. -->
    <div
      data-shown={shown || undefined}
      class={[
        "relative isolate not-data-shown:invisible clears-head has-data-retry:pb-groups",
        older.strip !== "room" && "ground-to-edges",
        firstRoom && "flex flex-auto flex-col",
      ]}
      style:--band-room="{bandRoom.height}px"
      bind:this={pin.headStrip}
      {@attach older.keepPlace}
    >
      {#if older.strip === "fault" && session.olderFault}
        <p data-slot="transcript-empty" class="type-meta text-tx-2 py-groups">
          {#if session.olderFault.reason !== "offline"}
            The turns before these couldn't be read:
          {:else if reconnectingNow(session.olderFault)}
            This machine is reconnecting:
          {:else}
            This machine is offline:
          {/if}
          {faultMessage(session.olderFault)}
        </p>
        <TryAgain
          reads
          data-retry
          onclick={() => readOlderPage(session.instanceId)}
          size="sm"
          variant="neutral"
        />
      {:else if older.strip === "room" || older.strip === "reserve"}
        {@render olderRoom(older.held, older.strip === "room")}
      {/if}
    </div>
    <!-- A reply's frame as a turn lays one out, holding nothing and taking no
       height: its width is a reply's column (REPLY_FRAME's measure, never
       past the turn), which the words and a block short of `full` stand in.
       Read beside the list's width (below), for the room the person reads
       in (presence.ts `measureRoom`). -->
    <div
      data-slot="reply-measure"
      aria-hidden="true"
      class={[REPLY_FRAME, "type-body h-0 overflow-hidden fold-flat"]}
      {@attach measureRoom("measure", () => session.instanceId)}
    ></div>
    <!-- The list's width, which a `full` block takes, read off a box as wide
       as the list and holding nothing (presence.ts `measureRoom`). Never
       the list's own box: virtua writes its height from inside its own
       ResizeObserver callback, which resized an observed box after its
       depth was delivered ("ResizeObserver loop completed with undelivered
       notifications", a conversation's rows mounting). -->
    <div
      data-slot="list-measure"
      aria-hidden="true"
      class="h-0"
      {@attach measureRoom("full", () => session.instanceId)}
    ></div>

    <!-- The list's own box: what the pin reads virtua's container off. The
       reader's chosen message (its strip holding the keyboard's focus, its
       edit open, its sheet open) takes the selection's fill on its well
       (MessageRow, Well); under the pointer a message shows its strip
       alone. -->
    <!-- Its rows take the pointer while the list scrolls: virtua sets
       `pointer-events: none` on its container whenever it reads the
       scroller as scrolling (Virtualizer.svelte `isScrolling`), and this
       scroller is moved by the reader and by the tail's follow alike, so
       while a turn grew under a reader at the tail every row's link and
       button (a review card's Open and More, a message's pictures) went
       dead. Only what set itself `pointer-events-auto` answered. -->
    <!-- Where the rows stand: a cold load's first screen, and the list, laid out
       over it unseen until it takes its place (`servedFirst`), adding nothing
       to what the scroller scrolls meanwhile. -->
    <div
      class={[
        "relative",
        servedFirst && "overflow-y-clip fold-flat ground-to-edges",
      ]}
      data-first-into={servedFirst && servedAs === "place"
        ? madeAt?.into
        : undefined}
    >
      <!-- The server's first screen (`servedAs`): its rows as the list draws
         them, on the same columns. At the tail newest first in the page's
         HTML, in a reversed column, so each row it brings stands above the
         ones already there (ServedRows); in reading order, top to bottom as
         drawn (`reading-flow: flex-visual`). At the reader's place, from the
         row at the view's top down. The script puts the scroller where it
         stands before a row of it is parsed (first-offset.ts). -->
      {#if servedAs !== null}
        <div
          {@attach served.read}
          data-slot="first-screen"
          class={[
            "isolate",
            shown && "hidden",
            servedAs === "tail" && "flex flex-col-reverse reading-visual",
          ]}
        >
          <!-- svelte-ignore hydration_html_changed -->
          {@html browser ? UNWRITTEN : FIRST_OFFSET_HTML}
          <!-- The server's rows, a root of their own it draws and the
             browser keeps as they came, never building them. -->
          <ServedRoot
            boxClass={servedAs === "tail"
              ? "flex flex-col-reverse reading-visual"
              : ""}
            component={ServedRows}
            idPrefix={servedPrefix(`rows:${session.instanceId}`)}
            key="rows:{session.instanceId}"
            props={servedAs === "tail"
              ? { rows: rowDraw.renderedRows, row: servedRow }
              : { rows: placeRows, row: servedRow, newestFirst: false }}
          />
        </div>
      {/if}
      <div
        data-transcript-shown={shown || undefined}
        data-slot="listing"
        data-shown={shown || undefined}
        class={[
          "isolate not-data-shown:invisible rows-ground [&>div]:pointer-events-auto!",
          servedFirst ? "absolute inset-x-0 top-0" : "relative",
        ]}
        bind:this={pin.listing}
        style:padding-top={whole.spare ? `${whole.spare}px` : undefined}
        style:padding-bottom={older.past ? `${older.past}px` : undefined}
        {@attach whole.wholeHeight}
      >
        <!-- Made once the server's rows in view have given their heights
         (`served`): it starts at them, and lands where it stays. -->
        {#if served.ready}
          <Virtualizer
            bufferSize={mounted.buffer}
            cache={served.cache ??
              keeper.cache ??
              guessedSizes(
                rowDraw.renderedRows,
                browser ? innerWidth : undefined,
                ROW_ESTIMATE
              )}
            data={rowDraw.renderedRows}
            getKey={(r) => r.key}
            itemProps={mounted.itemAttrs}
            itemSize={ROW_ESTIMATE}
            keepMounted={mounted.keepMounted}
            onscroll={(offset) => {
              older.noteScroll(offset);
              older.readHeld();
              pin.onListScroll(offset);
              older.meetStart();
            }}
            onresize={() => {
              older.readHeld();
              pin.onresize();
            }}
            onscrollend={() => {
              older.rested();
              pin.onscrollend();
            }}
            scrollRef={pin.scroller}
            shift={rowDraw.presentation.shifted}
            startMargin={older.olderRoom + whole.spare}
            bind:this={pin.list}
          >
            {#snippet children(row)}
              {#if mounted.admits(row.key)}
                <TranscriptRow
                  continues={rails.continued.has(row.key)}
                  handoff={rowDraw.presentation.handed.get(row.key)}
                  heightOf={rowDraw.heightOfRow}
                  id={row.kind === "tools" ? undefined : row.key}
                  leaving={rowDraw.presentation.leaving.has(row.key)}
                  marked={seek.marked?.key === row.key
                    ? seek.marked.state
                    : undefined}
                  measured={rowDraw.measureRow}
                  motion={arrivals.motionOf(row)}
                  onleft={rowDraw.leaver(row.key)}
                  rowKey={row.key}
                >
                  {#snippet children(ticket)}
                    {@render rowBody(row, ticket, active)}
                  {/snippet}
                </TranscriptRow>
              {:else}
                <!-- A row not built yet: a pane's built hidden, at the size virtua
               has for it (MountedRows `admitAll`), or the size the server's
               row stands at (`served`). -->
                <div
                  class="h-(--row-estimate)"
                  data-unbuilt={row.key}
                  style:--row-estimate="{served.sizes.get(row.key) ??
                    ROW_ESTIMATE}px"
                ></div>
              {/if}
            {/snippet}
          </Virtualizer>
        {/if}
      </div>
    </div>
  </div>
  {#if afterRows && shown}
    <div class="isolate" data-slot="after-rows">{@render afterRows()}</div>
  {/if}
  {#if looseStop && shown}
    <!-- The stop is an error: what happened and the way out, at every
         width, as an account line's stop says it (AccountMoveDivider). -->
    <div
      class="isolate flex flex-col gap-items mt-items mb-inside"
      data-slot="loose-stop"
    >
      <p class="text-center type-meta text-needs wrap-anywhere" role="status">
        {looseStop.words}
      </p>
      <ChatgptOffer
        align="center"
        instance={looseStop.instance}
        offer={looseStop.offer}
      />
    </div>
  {/if}
  <!-- Room past the end for what rises past the composer (the ask it grows
       into, find's places), which stands over the transcript's foot: the
       tail stands on it (ScrollPin `tailTop`), so at the end the last row
       is clear above the card, a row arriving there included. A view at
       the tail goes with it as a card parks or leaves (ListWhole's foot
       observer); a view anywhere else holds still, so a card never pushes
       what the reader reads (owner, a7443251: "it shouldn't push the
       transcript up"). -->
  <div
    aria-hidden="true"
    class={[
      "isolate h-(--parked-room) pointer-events-none",
      servedFirst ? "ground-here" : "invisible",
    ]}
    style:--parked-room="{pin.roomHeight}px"
    data-parked-of={session.instanceId}
    bind:this={pin.parkedRoom}
  ></div>
  <!-- The foot clears the composer's standing box: the pill at one line, the
       delegate tray's row and the suggestion row on it. `--composer-clearance`
       is that box plus its offsets, set by the pane from the composer's own
       tokens; the old fixed reserve is the floor. A box in the flow rather
       than the scroller's padding: virtua takes the scroller's content box
       for its view. -->
  <div
    data-slot="foot"
    aria-hidden="true"
    class={[
      "isolate h-(--foot-height) pointer-events-none",
      servedFirst ? "ground-here" : "invisible",
    ]}
    style:--foot-height="calc(var(--foot-room) + {dockRoom}px)"
    bind:this={whole.foot}
  >
    <!-- The pin's mark (`pinNext`): a pixel, deeper than any row of the
         list, so it reports in the round after the one a row's resize is
         delivered in. A box more round the list is one more round it. -->
    <span class="block size-px"
      ><span class="block size-px"
        ><span class="block size-px"
          ><span class="block size-px"
            ><span class="block size-px"
              ><span class="block size-px"
                ><span class="block size-px" bind:this={pin.pinMark}
                ></span></span
              ></span
            ></span
          ></span
        ></span
      ></span
    >
  </div>
  {#if bandRoom.height > 0}
    <!-- The hub's band stands over the first lines: a conversation shorter
         than its view can be scrolled by what the band adds over them, past
         the room a floating bar had there already. -->
    <div
      aria-hidden="true"
      class="invisible absolute top-0 reaches-past-band w-px pointer-events-none"
      style:--band-room="{bandRoom.height}px"
    ></div>
  {/if}
  <!-- Floating above the composer column, at zero height in the flow, so
       nothing here coming or going moves a row: the catch-up, from the switch
       until it has appended, and — scrolled away from the tail — the way back.
       Where it rests, up from the scroller's foot, is the pane's to say
       (`--latest-inset`): a docked conversation's just over its composer's
       own place; elsewhere it stands a step (`items`) over the top of the
       composer's clearance (the foot room less the composer's own dock gap,
       where the last row ends at the tail), so it never sits flush on the
       composer, and over what rises past it: carried with the tray row on
       a card's top (`rideTray`), so it is never under a card nor cut by
       one on its way, and over what the row does not ride (`--parked-room`). A sticky box's inset is measured from the
       scrollport's foot, so the foot room is counted once. Over the pane's
       foot fade (FootFade), which only the rows pass under. A column hung
       up from the foot: what overflows its zero height goes up, the pills
       at the bottom and the line of a record sought over them. -->
  <div
    data-slot="dock"
    class="sticky z-2 bottom-transcript-dock-bottom h-0 flex flex-col justify-box-end items-center pointer-events-none"
    style:--latest-inset={latestInset}
    style:--parked-room="{latestOver}px"
    data-latest-of={session.instanceId}
    bind:this={latest}
  >
    <!-- The lines that stand until something lands, measured for the room
         the foot keeps them (`dockRoom`). The pills under them reserve none:
         the way back stands only off the tail, and the catch-up passes as
         the rows it brings arrive; given room, each one's going moved the
         rows it had just made room for. The pills stand a step under the
         lines when there are any, as the dock's gap set them: the dock says
         so from its own `:has()` (`--pills-step`, design.css). Asked of the lines from
         the pills (`peer-has-*`), the `:has()` stood outside the rule's
         subject, where Blink's one shared invalidation set restyles a whole
         subtree under every anchor on the page
         (apps/dashboard/scripts/has-subject-check.ts). -->
    <div
      data-slot="dock-lines"
      class="self-stretch flex flex-col items-center gap-items"
      {@attach measureDockRoom}
    >
      <!-- The record sought: still being read back to, not here, or not
           answered for, with Try again, until the reader moves on. Heard once
           through the polite region above (`arrived`), so this line is no
           live region itself. -->
      {#if seek.words}
        <p
          class={elevatedVariants({
            look: "note",
            class:
              "max-w-full type-meta text-tx-2 text-center text-balance pointer-events-auto",
          })}
          data-open-at={seek.unfound ?? "seeking"}
          in:rise={"--duration-slow"}
          out:rise={"--duration-base"}
        >
          {seek.words}
          {#if seek.unfound === "unread"}
            <TryAgain
              reads
              onclick={seek.again}
              pad="none"
              size="xs"
              variant="link"
            />
          {/if}
        </p>
      {/if}
    </div>
    {#if catchingUp.current || finder.showLatest || finder.showBack}
      <div class="flex justify-center items-box-end gap-items mt-items">
        {#if catchingUp.current}
          <CatchUp />
        {/if}
        {#if finder.showBack}
          <Latest back onjump={finder.backWhereYouWere} />
        {:else if finder.showLatest}
          <Latest onjump={jumper.jump} />
        {/if}
      </div>
    {/if}
  </div>
</div>

<!-- One of the first screen's rows (`servedFirst`), as the list draws it. -->
{#snippet servedRow(row: Row)}
  <TranscriptRow continues={rails.continued.has(row.key)}>
    {#snippet children()}
      {@render rowBody(row, null, false)}
    {/snippet}
  </TranscriptRow>
{/snippet}
