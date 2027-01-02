<script lang="ts">
  import { detach } from "@cawco/core/detach";
  import type { AvailableCommand } from "@cawco/core/fleet";
  import { awayNoteWords } from "@cawco/core/words/away-note";
  import { commonWords } from "@cawco/core/words/common";
  import { offerWords } from "@cawco/core/words/offers";
  import { paneSaidWords } from "@cawco/core/words/pane-said";
  import { parkedWords } from "@cawco/core/words/parked";
  import { transcriptWords } from "@cawco/core/words/transcript";
  /**
   * The floating composer — a lifted shell holding the text input, the attach
   * and send controls. What waits on the conversation (a parked permission,
   * question or pick) grows up out of its pill as its stack
   * (composer-stack.svelte.ts), the pill still the composer under it. Home, this input and Stop are the surface's fixed anchors; the
   * action button is a single box that sends when idle and interrupts while a
   * turn is in flight. Ported from the mock's `.composer` / `.cin`.
   *
   * The shell does not change shape when it is focused. It used to grow and
   * re-round on click, which moved one of the three fixed anchors every time
   * the reader touched it; now there is one radius and one padding, and the
   * only thing that grows is the field itself (motion/autosize.svelte.ts).
   * Attach and send stay bottom-aligned, so they hold their position as the
   * text runs to a second and a third line.
   *
   * `/` and `@` are real: typing either opens a menu above the input, driven
   * from the field's own keyboard so focus never leaves the message being
   * written. The field is a MentionField (find/): an `@` pick is a chip in
   * it, on the finder's engine, and the draft stays one plain string with
   * each chip in its serialised form (`[@<title>](cawco:<kind>/<id>)`), so a send, a
   * queued edit, recall and the drafts store carry it as text.
   */
  import { type Snippet, tick, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { Button, sendVariants } from "#lib/components/ui/button/index.js";
  import { whileIdle } from "#lib/components/ui/button/pending-content.svelte";
  import { Unfold } from "#lib/components/ui/collapsible/index.js";
  import * as Command from "#lib/components/ui/command/index.js";
  import { dockShellVariants } from "#lib/components/ui/dock-shell/index.js";
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import { GlyphSwap } from "#lib/components/ui/glyph-swap/index.js";
  import { Kbd } from "#lib/components/ui/kbd/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import MorphText from "#lib/components/ui/morph-text/morph-text.svelte";
  import { pictureShares } from "#lib/components/ui/option-group/index.js";
  import { Spinner } from "#lib/components/ui/spinner/index.js";
  import { TryAgain } from "#lib/components/ui/try-again/index.js";
  import {
    IconChevronUp,
    IconFolder,
    IconMoonSleep,
    IconRefresh,
    IconSend,
    IconStop,
    IconTick,
  } from "#lib/icons.js";
  import { fades, turns } from "#lib/platform/arrives.js";
  import { firstRender } from "#lib/platform/first-render.svelte.js";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import { autosize } from "#lib/platform/motion/autosize.svelte.js";
  import { dur, ease, motionOk } from "#lib/platform/motion/curves.svelte.js";
  import { type GrowTarget, growCut } from "#lib/platform/motion/grow-cut.js";
  import { goesWith, moveClock } from "#lib/platform/motion/move-clock.js";
  import { holdSkipped } from "#lib/platform/motion/rest.js";
  import { written } from "#lib/platform/written.js";
  import type { ConversationFind } from "../find/conversation-find.svelte";
  import FindLayer from "../find/FindLayer.svelte";
  import FindLine from "../find/FindLine.svelte";
  import MentionField from "../find/MentionField.svelte";
  import { lendsKeys } from "../lent-keys";
  import { minimizedCards, noteCardId } from "../minimized-cards.svelte";
  import type { PaneSaid } from "../pane-said.svelte";
  import { measureRoom } from "../presence";
  import type { SendExtras } from "../send-store";
  import { skillsOf } from "../skill-chips";
  import {
    loadSuggestSetting,
    type SuggestCandidate,
    suggestions,
  } from "../suggest.svelte";
  import { workspaceOnScreen } from "../workspace/on-screen";
  import AttachButton from "./AttachButton.svelte";
  import AttachmentChips from "./AttachmentChips.svelte";
  import { askSize } from "./ask-size.svelte";
  import ComposerStack from "./ComposerStack.svelte";
  import { CanvasLink } from "./canvas-link.svelte";
  import { CardBar } from "./card-bar.svelte";
  import type { ComposerDraft } from "./composer-draft.svelte";
  import type { ComposerFleet } from "./composer-parts";
  import { composerStands } from "./composer-presence.svelte";
  import { ComposerRecall } from "./composer-recall.svelte";
  import { ComposerSend } from "./composer-send.svelte";
  import {
    type AskSurface,
    type LayerSurface,
    type NoteSurface,
    type OfferSurface,
    PILL_LANE,
    rideTray,
    ComposerStack as Stack,
    type StackConversation,
    type StackLayer,
    type StackNote,
    type StackOffer,
    type StackRow,
    type StackStrip,
    type StackSurface,
    sameWidened,
    type Widened,
  } from "./composer-stack.svelte";
  import { type ComposerFoot, DockFoot } from "./dock-foot.svelte";
  import { FieldFlight, fieldClock } from "./field-flight.svelte";
  import { landFocusRequests } from "./field-focus.svelte";
  import { FieldFold } from "./field-fold.svelte";
  import { FieldHint } from "./field-hint.svelte";
  import { takesFiles } from "./file-drop";
  import { FindDock } from "./find-dock.svelte";
  import { takeFirstStack } from "./first-measured";
  import {
    askDrawsOf,
    askFoldedOf,
    askIdOf,
    askKeyOf,
    askParksOf,
    askReadsOf,
    askShowsOf,
    askSummaryOf,
    type ComposerAsk,
    GrownAsk,
  } from "./grown-ask.svelte";
  import { HarnessStart } from "./harness-start.svelte";
  import MenuFloatBox from "./MenuFloat.svelte";
  import { MenuFloat } from "./menu-float.svelte";
  import { PressHold } from "./press-hold.svelte";
  import { QueuedEdit } from "./queued-edit.svelte";
  import { SlashMenu } from "./slash-menu.svelte";
  import { trayLead } from "./stack-geometry";

  let {
    draft,
    agentName = "The agent",
    busy = false,
    sending = false,
    sendError = "",
    sendAgain = false,
    sendErrorWays,
    faultAgain,
    held = false,
    heldWhy = "Finish switching conversations before sending.",
    paneVisible = true,
    commands = [],
    mentionsFrom = null,
    onsubmit,
    onmenu,
    onstop,
    stacks = [],
    showing = "",
    ask = null,
    planRing,
    onfoot,
    placeholder,
    note = "",
    label,
    suggest,
    recallOf,
    switchDir = 0,
    landing = { done: Promise.resolve(), ms: () => 0 },
    attach = true,
    lead,
    also,
    onalso,
    action,
    flush = false,
    boxed = true,
    optional = false,
    sends = "own",
    strip,
    fleet,
    find,
    waits = false,
  }: {
    /**
     * The conversation's half-written message. The composer draws it and
     * writes into it; the conversation owns it, so a composer pointed at
     * another draft shows that conversation's words.
     */
    draft: ComposerDraft;
    /** The agent answering here, by name, for what the composer says about it. */
    agentName?: string;
    busy?: boolean;
    /**
     * Whether the last message this composer sent is still unacknowledged — out
     * of this tab, but not yet taken by the hub. `busy` is the AGENT's state and
     * arrives with the first frame of the turn; this is the gap in front of it,
     * and it is the only thing between one Enter and the next that can tell a
     * second send from a duplicate of the first.
     */
    sending?: boolean;
    /**
     * Why the last message this composer sent did not go through, said above
     * the field until the next one is sent; empty when nothing failed.
     */
    sendError?: string;
    /** The ways on from what `sendError` says, under its line. */
    sendErrorWays?: Snippet;
    /**
     * The failed send never reached the hub, and its words are back in the
     * field: the error line offers Send again, which sends them as Enter does.
     */
    sendAgain?: boolean;
    /**
     * What `sendError` says is a command of the session that failed (a
     * stop, a model change, an answer): the error line offers Try again,
     * which asks for it again.
     */
    faultAgain?: () => unknown;
    /**
     * A swipe is carrying the conversations under this composer. The action
     * button waits until one has landed, so nothing is sent to a chat that
     * is on its way off screen.
     */
    held?: boolean;
    /** What a send says while `held`, when its holder is not a swipe (New project with no machine online). */
    heldWhy?: string;
    paneVisible?: boolean;
    /**
     * What `/` offers: what the conversation's session does, or, where the
     * words go to a session as a comment or a note, its skills alone
     * (session-skills.svelte.ts).
     */
    commands?: AvailableCommand[];
    /**
     * The session whose words these are, never offered itself: `@` names what else the
     * hub finds by name (conversations, machines), ranked there as
     * the Jump palette is. Null: `@` names nothing here.
     */
    mentionsFrom?: string | null;
    /**
     * `id` is the uuid the message is sent under, minted here so the text can
     * fly into the row that carries it before the send has left.
     */
    onsubmit: (text: string, extras: SendExtras, id: string) => void;
    /** Fired when the `/` menu opens, so the session can be re-asked what it has. */
    onmenu?: () => void;
    onstop: () => void;
    /**
     * What queues on each conversation it can be handed, each built in its
     * own pile on the composer's stack (`StackRow`); none on surfaces with
     * no session behind them.
     */
    stacks?: StackRow[];
    /** Which of `stacks` is drawn: the conversation being written to. */
    showing?: string;
    /** The ask parked on the conversation written to, which grows out of the composer onto its stack; none with none. */
    ask?: ComposerAsk | null;
    /**
     * The tray row's chips at its trailing end: how far the conversation's
     * plan has got, as the control that opens it (PlanRing), and what waits
     * on the person (WaitingChip); what each opens stands on the stack
     * (`StackRow.layers`). None with neither.
     */
    planRing?: Snippet;
    /** What it stands over the transcript's foot, told to the pane it is lent to. */
    onfoot?: (foot: ComposerFoot) => void;
    /**
     * The field's hint, for a surface whose agent takes no `/` or `@`: one
     * string where it fits every field, or its `full` words and the `short`
     * first part that fits any field, the field showing whichever its own
     * width holds on one line.
     */
    placeholder?: string | { full: string; short: string };
    /** A line over the field: what a message does in this conversation, before one is sent. */
    note?: string;
    /**
     * What the field is called, read out, where its placeholder is not its
     * name (New project's placeholder types examples): by default the hint
     * without its trailing ellipsis.
     */
    label?: string;
    /**
     * The session's skills and MCP servers, and its last reply, for the
     * suggestion chips. Absent on surfaces with no session behind them.
     */
    suggest?: { candidates: SuggestCandidate[] };
    /**
     * The conversation whose sent messages the composer recalls (↑, or a
     * held press on a touch screen), and whose queued
     * message it lifts out of the transcript to edit. Absent on surfaces
     * with no session behind them.
     */
    recallOf?: string;
    /**
     * Which way the tab strip moved when this composer was last handed
     * another conversation's draft: 1 to a tab on the right, -1 to one on
     * the left, 0 where there is no strip or no known side.
     */
    switchDir?: number;
    /**
     * The transcript's motion for that switch: the field keeps its height
     * until `done`, then glides to the new draft's; `ms` is how long the
     * motion has left.
     */
    landing?: { done: Promise<void>; ms: () => number };
    /**
     * Files and images can ride with the words: the attach control, and a
     * file pasted in the field or dropped anywhere on the composer. Off where what the words go to
     * takes words alone (a view asked of Caw, a new project's first words).
     */
    attach?: boolean;
    /**
     * A row inside the pill, above the field, across its width: what the
     * words are about (the comment composer's target chip). The field and
     * the controls stand under it as they always do. None on a session's
     * composer.
     */
    lead?: Snippet;
    /**
     * A second way to send, before the send glyph (the comment composer's
     * Hold): its own button, in the controls' row, handed the send it makes.
     * That send and ⌥↩ (Alt+Enter) are Enter's own (ComposerSend `submit`):
     * what stops one says why over the field, and the words leave the draft
     * the same way, to `onalso`.
     */
    also?: Snippet<[send: () => void]>;
    /** Where the second way's words go: the words and what rides with them, the draft emptied into them. */
    onalso?: (text: string, extras: SendExtras) => void;
    /**
     * The conversation's find (find/conversation-find): while it stands
     * open, its field grows on the pill's top over the message, which stays
     * where it is; closed, the caret goes back to the message. None where
     * the composer writes to no conversation.
     */
    find?: ConversationFind;
    /**
     * What the send glyph does here, as its label and its tooltip
     * ("Comment", "Reply"): where what is written does not go to the agent
     * at once, and so never turns into Stop. None on a session's composer.
     */
    action?: string;
    /**
     * It stands in a card or over a page's element, not over a transcript's
     * foot: its dock stands in its host's flow, as tall as it lays out, with
     * no dock foot under it, so its host is never sized from a measure.
     */
    flush?: boolean;
    /** Its pill draws its own surface. Not where its host is one box round it already (a comment's sheet, a message being edited), which pads it: two edges, one in the other, read as a box in a box. */
    boxed?: boolean;
    /**
     * Nothing has to be written for a send: what goes stands outside the
     * field (the comments held back), and the words are a note with it.
     */
    optional?: boolean;
    /**
     * What stands at the field's end. `own`: its send, the act here. `quiet`:
     * its send beside another act that is the primary (a review's Approve, a
     * decided page's Make tasks), the kit's neutral button. `done`: a tick,
     * where what is written is kept as it is written (a card's note) and
     * nothing is sent. `none`: nothing, where the card's own button is the
     * same act (a question's Next); Enter is that act still.
     */
    sends?: "done" | "none" | "own" | "quiet";
    /** The phone's strip of conversations the composer lies over, each pile on it with its pane: a group that swipes its panes hands it (PaneLeaf). */
    strip?: StackStrip;
    /**
     * What it reads of the fleet, and the parts a conversation's composer
     * shows (composer-fleet.ts): handed in by every composer in the app,
     * which `stacks`, `ask`, `recallOf`, `suggest` and `/mcp auth` need. None on a comment's reply, which loads none of it.
     */
    fleet?: ComposerFleet;
    /**
     * What is sent here waits, its way to the agent lost, where no
     * conversation's fleet says so (a comment, whose doc's link its pane
     * watches): the field's hint says it waits.
     */
    waits?: boolean;
  } = $props();

  // The suggestions switch, read once a composer with chips to show asks.
  $effect(() => {
    if (suggest && fleet) {
      loadSuggestSetting();
    }
  });

  /**
   * Whether a press landed in the pill beside the field and on no control:
   * its padding, or the room round the text. The whole pill is the field to
   * who presses it, so the press hands the field the focus, its caret at the
   * draft's end, and one already typed in keeps it as it stands. Its
   * `mousedown` moves no focus: left to the browser, that went to the
   * composer's own box, and what was typed next went nowhere (iPhone,
   * Chromium's and WebKit's rule alike: the nearest box that takes a focus).
   */
  const besideField = (event: MouseEvent & { currentTarget: HTMLElement }) =>
    event.target === event.currentTarget ||
    (event.target instanceof Node &&
      !!recalling.fieldWrap?.contains(event.target) &&
      !field?.contains(event.target));

  /** A chip's sentence goes on the end of the draft, caret after it. */
  async function insertSuggestion(line: string) {
    const typed = draft.text.trimEnd();
    draft.text = typed ? `${typed} ${line}` : line;
    await tick();
    field?.focus();
    mentionField?.select(draft.text.length);
  }

  /**
   * What the first paint measured of this composer before the page was
   * drawn, where the page hydrates the server's (first-measured.ts): its
   * stack and its foot start there, so its first render draws what was drawn.
   */
  const firstMeasured = untrack(() => takeFirstStack(showing));

  /** The workspace it stands in is on screen; so is one that stands in none. */
  const onScreen = workspaceOnScreen();
  /** What the composer stands over the transcript's foot, told to the pane it is lent to. */
  const dockFoot = new DockFoot(
    {
      rise: () => stack.rise,
      drawnRise: () => stack.drawnRise,
      aside: () => (askFolded && askTold && !noteFolded ? stack.bar : 0),
      findHeight: () => stack.cardRise("find"),
      flowing: () => stack.flowing,
      holds: () => stack.tapping,
      onfoot: () => onfoot,
      move: () => stack.move,
      trayRides: () => trayRides,
      trayStands: () => trayStands,
    },
    firstMeasured?.foot
  );
  /** Something stands in the tray row of the conversation written to. */
  const trayStands = $derived(
    stacks.find((row) => row.id === showing)?.trayStands ?? true
  );

  /**
   * Send is off: nothing to send and nothing to stop. In the template, so
   * the server draws it as it stands and it is never lifted in the first
   * paint, its lift fading as the page hydrates.
   */
  const sendOff = (): boolean =>
    !(
      busy ||
      sender.pending ||
      ((draft.hasContent || optional) && !draft.unready)
    );

  /** The field (MentionField's editable box), and the MentionField, whose caret is in the draft's offsets. */
  let field = $state<HTMLDivElement | null>(null);
  let mentionField = $state<ReturnType<typeof MentionField>>();
  /** The skills `/` offers, which its field draws as chips. */
  const skills = $derived(commands.length > 0 ? skillsOf(commands) : null);
  /** A finger's @ menu: its rows are a finger's height, their titles wrap, and it drags down to go. A mouse's rows are one line at any width. */
  const finger = new MediaQuery("(pointer: coarse)");

  /**
   * What the conversation says of its connection (pane-said.svelte.ts):
   * the pill's connection row says the state (`saidRow`), and while what is
   * sent waits for it, the field's hint says so, in the room the hint
   * already has.
   */
  const said = $derived(
    fleet
      ? fleet.paneSaid(fleet.sessionsStore.session(showing) ?? undefined)
      : null
  );
  /** The field's hint: the full words where its own width holds them, else their first part. */
  const fieldHint = new FieldHint({
    label: () => label,
    placeholder: () =>
      said?.waits || waits ? paneSaidWords.waits : placeholder,
  });
  /** The suggestion row, for Tab and Shift+Tab. */
  let chips = $state<ReturnType<ComposerFleet["SuggestionChips"]>>();

  /** Words put back from outside are fading up in the field. */
  let fieldLands = $state(false);
  landFocusRequests({
    draft: () => draft,
    field: () => field,
    focused: (value) => {
      fieldFold.focused = value;
    },
    landed: () => {
      fieldLands = true;
    },
    mentionField: () => mentionField,
  });

  /**
   * The composer arriving where a read-only note stood (and back): the two
   * cross-fade over --duration-fast and the composer rises 8px into place.
   * Reduced motion keeps the fade. The group's composer (workspace/PaneLeaf)
   * is mounted once hydration has lent it the conversation, in place of the
   * one the server drew (SessionPane `ownComposer`), which hydration has just
   * taken away: it is already where it stands, and comes in as it is. Risen,
   * it stood unseen and 8pt low for the first frames after takeover (iOS
   * 27.2 Simulator, a cold launch from the home screen).
   */
  const rise = (node: HTMLElement) =>
    firstRender.held
      ? {}
      : turns(node, {
          over: "--duration-fast",
          translate: "0 var(--spacing-rise)",
        });
  /** The send/stop button's glyph: the wait, Stop, or Send. */
  const sendGlyph = $derived.by(() => {
    if (sender.pending) {
      return "wait";
    }
    return stops ? "stop" : "send";
  });

  /* ---- the `/` and `@` menu ------------------------------------------- */

  let menuList = $state<HTMLElement | null>(null);
  const uid = $props.id();
  /** The `/` list's id, this composer's own: a comment's stands beside the conversation's. */
  const menuId = `${uid}-menu`;
  const menu = new SlashMenu({
    id: menuId,
    commands: () => commands,
    draft: () => draft,
    field: () => field,
    list: () => menuList,
    mentionField: () => mentionField,
    onmenu: () => onmenu?.(),
    shown: () => slashStand.shown,
  });

  /** Another conversation's words take the field's place: flown over it, the field's height held and then glided. */
  const swap = new FieldFlight({
    draft: () => draft,
    field: () => field,
    folds: (whole) => fieldFold.folds(whole),
    landing: () => landing,
    switchDir: () => switchDir,
  });

  function noteCaret(event: Event): void {
    menu.noteCaret(event.type !== "keyup");
    if (event.type === "input") {
      sender.sendBlock = "";
      if (canvas.room) {
        canvas.room.error = "";
      }
      draft.notice = "";
      sender.draftNote = "";
    }
  }

  /** A session whose start failed, said over the composer with its way on. */
  const start = new HarnessStart({
    fleet: () => fleet,
    recallOf: () => recallOf,
  });

  /** The words sent, and what is said over the field about it. */
  const sender = new ComposerSend({
    busy: () => busy,
    canvasChip: () => canvas.canvasChip,
    dismissMenu: () => {
      menu.dismissed = true;
    },
    draft: () => draft,
    field: () => field,
    fleet: () => fleet,
    held: () => held,
    heldWhy: () => heldWhy,
    // Through the props, never their values: a composer handed another
    // conversation sends to that one.
    onstop: () => onstop(),
    optional: () => optional,
    onsubmit: (text, extras, id) => onsubmit(text, extras, id),
    onalso: (text, extras) => onalso?.(text, extras),
    room: () => canvas.room,
    sendError: () => sendError,
    sending: () => sending,
  });
  /**
   * Tab adds the most likely suggestion chip, Shift+Tab all of them — only
   * while chips are shown and nothing is selected, so Tab keeps moving focus
   * everywhere else. True when a chip was added.
   */
  function chipKey(event: KeyboardEvent): boolean {
    const [from, to] = mentionField?.selection() ?? [0, 0];
    if (
      event.key === "Tab" &&
      from === to &&
      chips?.take(event.shiftKey ? "all" : "first")
    ) {
      event.preventDefault();
      return true;
    }
    return false;
  }

  /** Tab goes from the message to the card standing over it, which takes no key until the person comes to it; on from the card, the next Tab goes past it. True when it went. */
  function cardKey(event: KeyboardEvent): boolean {
    const plain = !(
      event.shiftKey ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey
    );
    if (event.key === "Tab" && plain && stack.enter()) {
      event.preventDefault();
      return true;
    }
    return false;
  }

  function onkeydown(event: KeyboardEvent): void {
    // The stack's keys first (the canvas's, Esc for what stands in front).
    // While the wheel is up its keys are its own; what it leaves (a key
    // typed into a draft of your own, any key once it is folding away)
    // reaches the field as usual.
    if (stack.key(event)) {
      return;
    }
    if ((recalling.recall && recalling.wheel?.key(event)) || recallKey(event)) {
      return;
    }
    // BEFORE the menu: mod+Enter sends what is written as it stands, a
    // half-picked menu included; the submit itself dismisses the menu. It is
    // "interrupt and send": on a busy session it stops the turn (the Stop
    // control's `onstop`) and then sends; on an idle one it is Enter's send.
    // Enter never stops a turn.
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      sender.submit(true);
      return;
    }
    // ⌥↩ sends the second way (`also`), as Enter sends the first.
    if (
      onalso &&
      event.key === "Enter" &&
      event.altKey &&
      !(event.shiftKey || event.metaKey || event.ctrlKey)
    ) {
      event.preventDefault();
      sender.submit(false, "also");
      return;
    }
    if (menu.open) {
      if (menu.key(event)) {
        // The menu's alone: put away by an Esc, it is no layer any more as
        // the sheet round the composer hears that same press.
        event.stopPropagation();
        return;
      }
    } else if (chipKey(event) || cardKey(event)) {
      return;
    }
    // Escape in the message closes find too, the caret staying where it is.
    if (event.key === "Escape" && find?.open) {
      event.preventDefault();
      find.close();
      return;
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      sender.submit();
    }
  }

  /**
   * The keys recall answers, never over the `/` and `@` menu: while a
   * queued message is edited, Enter and mod+Enter put the words in its
   * place (mod+Enter then stops a busy session's turn, so they are taken
   * now) and Esc gives them back as they were; otherwise ↑ with nothing
   * before the caret lifts your queued message, or brings up what you sent.
   * True when the key was recall's.
   */
  function recallKey(event: KeyboardEvent): boolean {
    if (menu.open) {
      return false;
    }
    if (draft.lifted) {
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        queued.replaceLifted(event.ctrlKey || event.metaKey);
        return true;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        queued.returnEdit();
        return true;
      }
      return false;
    }
    const bare = !(
      event.shiftKey ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey
    );
    // The wheel still folding away (it takes no keys then): ↑ brings it
    // straight back up once it has landed, a close caught mid-way turning back.
    if (recalling.recall && event.key === "ArrowUp" && bare) {
      event.preventDefault();
      recalling.reopen = true;
      return true;
    }
    if (!(event.key === "ArrowUp" && bare && recalling.startsRecall())) {
      return false;
    }
    event.preventDefault();
    const lifting = draft.hasContent ? null : queued.liftable();
    if (lifting) {
      queued.liftQueued(lifting);
    } else {
      recalling.openRecall(true);
    }
    return true;
  }

  /**
   * The action button stops a turn in flight, except while a queued message
   * is being edited: then it sends the edit in its place, as Enter does.
   */
  const stops = $derived(busy && !draft.lifted);

  function onaction(): void {
    if (held) {
      sender.submit();
      return;
    }
    if (draft.lifted) {
      queued.replaceLifted();
    } else if (busy) {
      onstop();
    } else {
      sender.submit();
    }
  }

  /* ---- the pill ------------------------------------------------------- */

  /** The box the pill stands in, which the grown shape and its rows share. */
  let shell = $state<HTMLElement>();
  let pill = $state<HTMLFormElement>();

  /**
   * What each line the field grows or gives up is drawn on (motion/
   * grow-cut): the pill, standing on its foot, so its head moves; cut flush,
   * its fill being the dock shell's glass; on the field's clock (a line, a
   * fold, the recall wheel settling). What stands in the pill over its foot
   * (the find line, the lead row, the field's box, the `/` menu) is carried
   * up with the head from where it was drawn, the field's box cut at its
   * foot so a line it gained there rises into sight. While grown or
   * recalling the pill draws no surface of its own (`data-grown`,
   * `data-recalling`) and the grown shape that does is an outline drawn
   * behind it (grown.ts), which a slice cannot wear: the pill stays the
   * look, its slice clear, and each grown shape standing on its top (the
   * queued edit's, a menu's) takes each change on the cut's own frames
   * (`followPill`). The stack stands on the pill's top by layout, so it
   * moves with the pill as the pill is laid out.
   */
  function grows(): GrowTarget | null {
    const node = field;
    const box = pill;
    if (!(box && node)) {
      return null;
    }
    return {
      box,
      look: box,
      side: "head",
      flush: true,
      clock: () => fieldClock(node),
      carry: () =>
        [...box.children]
          .filter((child): child is HTMLElement => child instanceof HTMLElement)
          .map((element) => ({
            element,
            clip: element === recalling.fieldWrap,
          })),
      follow: (change) => stack.followPill(change),
    };
  }
  /** The pill's height changes, drawn on its head: the field's lines (`autosize`) and the find line's unfolding (FindDock). */
  const pillCut = growCut(grows);

  // The pill laid out at a height no cut drew (the window narrowing, less
  // motion, a chip row coming): what stands on its top stands there again,
  // in the next frame.
  $effect(() => {
    const node = pill;
    if (!node) {
      return;
    }
    let base: number | null = null;
    const sizes = frameObserver(
      () => {
        if (base !== null) {
          stack.pillLaid(base);
        }
      },
      {
        read: ([entry]) => {
          base = entry?.borderBoxSize[0]?.blockSize ?? base;
        },
      }
    );
    sizes.observe(node);
    return () => sizes.disconnect();
  });

  /* ---- the canvas: the draft's drawing, standing over the field -------- */

  const canvas = new CanvasLink({
    dock: () => dockEl,
    draft: () => draft,
    field: () => field,
    fleet: () => fleet,
    pill: () => pill,
    recallOf: () => recallOf,
    shell: () => shell,
    stack: () => stack,
    wheelBack: () => recalling.wheel?.back(),
  });
  const recalled = $derived(
    fleet && recallOf ? fleet.sessionsStore.session(recallOf) : null
  );
  // The pictures the draft takes are its session's harness's (composer-draft
  // `harness`).
  $effect(() => {
    draft.harness = recalled?.harness ?? undefined;
  });

  /* ---- recall: what you sent, and your queued message ----------------- */

  /** The wheel of what you sent, over the pill. */
  const recalling = new ComposerRecall({
    dismissMenu: () => {
      menu.dismissed = true;
    },
    draft: () => draft,
    field: () => field,
    floor: () => fieldFold.floor,
    folds: (whole) => fieldFold.folds(whole),
    mentionField: () => mentionField,
    pill: () => pill,
    recalled: () => recalled,
    recallOf: () => recallOf,
    shell: () => shell,
    stack: () => stack,
    submit: (cuts) => sender.submit(cuts),
  });
  /** A held press or a swipe up on a touch screen brings the wheel up. */
  const press = new PressHold({
    draft: () => draft,
    field: () => field,
    openCanvas: () => canvas.room?.open(),
    openRecall: (keys) => recalling.openRecall(keys),
    recall: () => recalling.recall,
    recallOf: () => recallOf,
    refuses: () => stack.refuses,
    wheel: () => recalling.wheel,
  });

  /** Your queued message, edited in the composer. */
  const queued = new QueuedEdit({
    agentName: () => agentName,
    busy: () => busy,
    draft: () => draft,
    field: () => field,
    fleet: () => fleet,
    mentionField: () => mentionField,
    natural: () => fieldFold.natural,
    onstop: () => onstop(),
    pill: () => pill,
    recalled: () => recalled,
    recallOf: () => recallOf,
    say: (words) => {
      sender.sendBlock = words;
    },
    shell: () => shell,
    stack: () => stack,
  });

  /** The dock: the column the composer, its tray row and its offers stand in. */
  let dockEl = $state<HTMLElement>();

  /** Find on the pill's top: its heights, and the caret back in the message when it closes. */
  const findDock = new FindDock({
    cut: () => pillCut,
    field: () => field,
    find: () => find,
  });

  /** A parked ask is the composer itself while it waits: it stands on the composer's stack, grown out of its pill. */
  const grown = new GrownAsk({ ask: () => ask });
  /** Card `key` of the pile shown, as its bar reads it and hands its keys on. */
  const barred = (key: () => string | null) => {
    const entry = () => stack.showing?.cards.get(key() ?? "");
    return {
      card: () => {
        const one = entry();
        return one && { stands: stack.showing?.folding === one };
      },
      handBack: (to: HTMLElement | null) => {
        const gone = entry();
        if (gone) {
          stack.handBack(gone, to);
        }
      },
    };
  };
  /** The run of asks as its bar in the pill, the one in front's. */
  const askFold = new CardBar({
    ...barred(() => (ask ? askKeyOf(ask) : null)),
    fold: () => ask?.run.fold(),
    folded: () => grown.minimized,
    raise: () => {
      if (ask?.onraise) {
        ask.onraise();
      } else if (ask) {
        ask.run.bring(askIdOf(ask));
      }
    },
  });
  /** The away note of the conversation written to, while it stands. */
  const noteShown = $derived.by(() => {
    const standing = stacks.find((row) => row.id === showing)?.awayNote;
    return standing && !standing.goes ? standing.note : null;
  });
  const noteFolded = $derived(
    !!noteShown && minimizedCards.has(noteCardId(noteShown))
  );
  /** The note as its bar in the pill, beside the asks' where both are folded. */
  const noteFold = new CardBar({
    ...barred(() => "note"),
    fold: () => {
      if (noteShown) {
        minimizedCards.fold(noteCardId(noteShown));
      }
    },
    folded: () => noteFolded,
    raise: () => {
      if (!noteShown) {
        return;
      }
      stack.showing?.went("note");
      minimizedCards.raise(noteCardId(noteShown));
      // Pressed for, it stands over a question already up.
      if (stack.showing?.standing) {
        stack.showing.bring("note");
      }
    },
  });

  /** The away note as its card on the stack, behind the ask in the order: named by its title where it stands behind; folded, kept built in the pill. */
  function noteSurface(conversation: string, standing: StackNote): NoteSurface {
    return {
      conversation,
      folded: !standing.goes && minimizedCards.has(noteCardId(standing.note)),
      goes: standing.goes,
      id: "note",
      kind: "note",
      label: awayNoteWords.show,
      note: standing.note,
      says: awayNoteWords.title,
    };
  }
  /** An ask as its card on the stack: its words in one line where it stands behind; folded, kept built in the pill. */
  function askSurface(
    conversation: string,
    drawn: ComposerAsk,
    folded: boolean
  ): AskSurface {
    return {
      ask: drawn,
      conversation,
      folded,
      id: askKeyOf(drawn),
      kind: "ask",
      reads: askReadsOf(drawn),
      draws: askDrawsOf(drawn),
      label: askShowsOf(drawn),
      says: askSummaryOf(drawn),
      waits: true,
    };
  }
  /** The plan or the list of what waits, opened from the tray row, as its card on the stack: first in the order; shut, kept built in the pill. */
  function layerSurface(conversation: string, layer: StackLayer): LayerSurface {
    return {
      conversation,
      folded: !layer.open,
      id: layer.kind,
      kind: layer.kind,
      label: layer.label,
      layer,
      says: layer.label,
    };
  }
  /** "Make this a project", or the project its answer joined, as its card on the stack: last in the order, named where it stands behind. */
  function offerSurface(
    conversation: string,
    standing: StackOffer
  ): OfferSurface {
    const named = standing.offer
      ? offerWords.offerLabel
      : offerWords.joinedLabel;
    return {
      conversation,
      id: "offer",
      joined: standing.joined,
      kind: "offer",
      label: named,
      offer: standing.offer,
      says: named,
    };
  }
  /**
   * What queues on each conversation the composer can be handed, built in
   * its own pile: the one written to grows into its ask unless the reader
   * folded it to its bar, when it is kept built in the pill; each other
   * conversation's ask is built hidden, so handing the composer that
   * conversation, or bringing a question back from its bar, builds nothing.
   * The away note stands in the same pile, behind the ask, and the project
   * offer behind them both. The plan or the list of what waits, opened from
   * the tray row, stands in front of them all while it is open, and is kept
   * built in the pill while it is shut.
   */
  const stackConversations = $derived.by((): StackConversation[] => {
    if (!fleet) {
      return [];
    }
    const rows: StackRow[] = stacks.some((row) => row.id === showing)
      ? stacks
      : [...stacks, { id: showing }];
    return rows.map((row) => {
      const drawn = row.id === showing ? ask : (row.ask ?? null);
      const surfaces: StackSurface[] = [];
      for (const layer of row.layers ?? []) {
        surfaces.push(layerSurface(row.id, layer));
      }
      if (drawn) {
        surfaces.push(askSurface(row.id, drawn, askFoldedOf(drawn)));
      }
      if (row.awayNote) {
        surfaces.push(noteSurface(row.id, row.awayNote));
      }
      if (row.offer) {
        surfaces.push(offerSurface(row.id, row.offer));
      }
      return { id: row.id, surfaces };
    });
  });
  /**
   * What stands on the composer, grown out of its pill, each conversation's
   * pile built. What the person opens over the pill takes the composer
   * while it is open, in front of every pile, one at a time (`opened`): the
   * recall wheel, the queued edit and the canvas in outlines the stack
   * makes, a `/` or `@` menu and find's places straight in the stack's own
   * card; the plan and the list of what waits in front of their
   * conversation's pile. The piles wait in the pill and come back as they
   * stood, so no second shape stands over a question, and one thing the
   * person opened stands at a time.
   */
  const stack = new Stack(
    {
      composer: () => canvas.column,
      conversations: () => stackConversations,
      dock: () => dockEl,
      field: () => field,
      fold: (surface) =>
        (surface.kind === "ask" ? askFold : noteFold).fold({ byHand: true }),
      keys: () => paneVisible,
      pill: () => pill,
      reach: () => dockFoot.drawn,
      shell: () => shell,
      shortcut: (event) => canvas.key(event),
      showing: () => showing,
      still: () => askSize.dragging,
      trayRides: () => trayRides,
    },
    firstMeasured
  );
  /** What the person opened over the pill shows the question already: the list of what waits, or a plan with it on its task. */
  const askTold = $derived(
    stack.layer === "waiting" ||
      stacks
        .find((row) => row.id === showing)
        ?.layers?.some((layer) => layer.open && layer.tells) === true
  );
  /**
   * The tray row rides on the top of the pile shown (the Deck): where
   * something stands in it, and a keyboard has not taken the room, which it
   * then gives up first (the Deck's keyboard frames).
   */
  const trayRides = $derived(trayStands && !stack.whole);
  /**
   * What stands on the pill is a question that waited before the page came,
   * which a phone's screen folds to its bar (ComposerStack `arrivingAlone`):
   * the attributes that say the stack stands say "arriving", true on every
   * screen but that one (variants.css `grown`, `aside`).
   */
  const arriving = $derived(stack.arrivingAlone ? "arriving" : "");
  /** The tray row, which rides on the pile shown (`rideTray`). */
  let lift = $state<HTMLElement>();

  /**
   * What the composer stands wider for, on a desk, while the card that asks
   * for it stands whole on its stack (ComposerStack `widened`;
   * `data-widened`, theme.css `dock-widened`): something to read, or a row of
   * drawings to pick between. Null: its own width. It turns between its
   * widths with the card's rise and fold, or as a pick's drawings first say
   * their width, on the stack's clock and curve.
   * The width changes once: to the standing card's at the turn's first
   * frame, or, as the last one folds, held until the turn back has landed. What
   * draws the shape (the stack's ground behind the pill, each card's ground
   * with its ring and its lift) is scaled across from the width it stood
   * at, as the stack already narrows a card behind another
   * (StackCard `--stack-narrowed`), so its edge and its corners stand drawn
   * on every frame; what stands in a card is cut to that ground; the pill's
   * words and its controls ride its edges (a translate). No frame of the
   * turn lays anything out. A pane resized while it stands follows the
   * hand at once: only the turn glides.
   */
  let widened = $state.raw<Widened | null>(untrack(() => stack.widened));
  /**
   * The turn back is on its way: the stack's ground draws the pill, scaled
   * with the rest, and the pill's own surface steps aside as it does while
   * the stack stands, so no edge stands at the wide width as it narrows.
   */
  let narrowing = $state(false);
  /** What the turn back is on its way to, its wider width held until it lands. */
  let heading: Widened | null = null;
  /** The row of drawings it stands wider for; null for none. */
  const rowDrawn = $derived(typeof widened === "object" ? widened : null);
  const dockWidened = $derived.by(() => {
    if (!widened) {
      return;
    }
    return rowDrawn ? "draws" : "reads";
  });
  /** The turn on its way: its animations, stopped by a turn the other way. */
  let turning: Animation[] = [];
  let turnedIn = untrack(() => showing);
  $effect(() => {
    const to = stack.widened;
    const now = showing;
    untrack(() => {
      const came = now !== turnedIn;
      turnedIn = now;
      if (came) {
        standAs(to);
      } else {
        turn(to);
      }
    });
  });

  /** The parts a turn moves in the composer's `dock`. */
  const turnParts = (dock: HTMLElement) => {
    const cards = [
      ...dock.querySelectorAll<HTMLElement>('[data-slot="stack-card"]'),
    ];
    const end: HTMLElement[] = [];
    for (const el of [
      dock.querySelector<HTMLElement>('[data-slot="ctrls"]'),
      lift?.querySelector<HTMLElement>('[data-slot="progress-slot"]'),
    ]) {
      if (el) {
        end.push(el);
      }
    }
    return {
      /** What draws the shape: scaled across. */
      grounds: [
        dock.querySelector<HTMLElement>('[data-slot="stack-ground"]'),
        ...cards.map((card) => card.firstElementChild),
      ].filter((el) => el instanceof HTMLElement),
      /** What stands in a card: cut to its ground. */
      bodies: cards
        .map((card) => card.children[1])
        .filter((el) => el instanceof HTMLElement),
      start: dock.querySelector<HTMLElement>('[data-slot="composer-field"]'),
      end,
    };
  };

  /** `el` stood as wide as `asks` for, as the template stands it. */
  function standAt(el: HTMLElement, asks: Widened | null) {
    const drawn = typeof asks === "object" ? asks : null;
    if (asks) {
      el.dataset.widened = drawn ? "draws" : "reads";
    } else {
      delete el.dataset.widened;
    }
    el.style.setProperty(
      "--tiles-share",
      drawn ? pictureShares(drawn.count) : null
    );
    el.style.setProperty(
      "--picture-most",
      drawn && drawn.widest > 0 ? `${drawn.widest}px` : null
    );
    if (drawn) {
      el.dataset.row = drawn.of;
    } else {
      delete el.dataset.row;
    }
  }

  /**
   * The composer in `dock`, laid out `across` px wide, drawn turning from
   * `before` to `after` px: each part it moves run between where it stands
   * in the one and in the other, all on the stack's clock and curve.
   */
  function drawTurn(
    dock: HTMLElement,
    { across, after, before }: { across: number; after: number; before: number }
  ): Animation[] {
    const runs: Animation[] = [];
    const timing = {
      duration: dur("--duration-slow"),
      easing: ease("--ease-drawer"),
    };
    // Made in the update that moves the cards, it sets out in the frame their
    // own does, so the width turns with the card from its first frame.
    const clock = moveClock(timing.duration, timing.easing);
    /** Element `el` drawn as it stands in a composer `width` px wide, from the width it is drawn at to the one it turns to. */
    const play = (el: Element, drawnAt: (width: number) => Keyframe) => {
      // CSS can't: it runs between two widths read off the page, on the stack's own start.
      const run = el.animate([drawnAt(before), drawnAt(after)], timing);
      goesWith(run, clock);
      run.onfinish = () => run.cancel();
      runs.push(run);
    };
    const parts = turnParts(dock);
    /** How far in from each edge of the laid-out width a composer `width` px wide stands. */
    const inset = (width: number) => (across - width) / 2;
    for (const el of parts.grounds) {
      play(el, (width) => ({ scale: `${width / across} 1` }));
    }
    for (const el of parts.bodies) {
      // Past its top and foot, so the rings of its rows stand whole.
      play(el, (width) => ({
        clipPath: `inset(-100vh ${inset(width)}px -100vh ${inset(width)}px)`,
      }));
    }
    if (parts.start) {
      play(parts.start, (width) => ({ translate: `${inset(width)}px 0` }));
    }
    for (const el of parts.end) {
      play(el, (width) => ({ translate: `${-inset(width)}px 0` }));
    }
    return runs;
  }

  /** The turn back to `to` on its way, its wider width held until it lands, then narrowed in one step that lands every part where the turn left it. */
  function landTurn(to: Widened | null) {
    narrowing = true;
    heading = to;
    const now = turning;
    Promise.all(now.map((one) => one.finished)).then(
      () => {
        if (turning === now) {
          if (dockEl) {
            standAt(dockEl, to);
          }
          widened = to;
          narrowing = false;
          turning = [];
        }
      },
      () => undefined
    );
  }

  /**
   * The composer comes in front of another conversation: at the width its
   * card asks for, or its own, from the switch's first frame, its cards as
   * tall as they are laid out in it. A switch never turns: turned, a switch
   * away from a conversation whose card stood wide read the composer's
   * width before and after the change, in the flush that switched, and laid
   * the page out twice under the pane coming in (two forced layouts of
   * 50-80ms each a switch, measured on the live dashboard, 2026-12-29).
   */
  function standAs(to: Widened | null) {
    for (const one of turning) {
      one.cancel();
    }
    turning = [];
    narrowing = false;
    if (dockEl && !sameWidened(to, widened)) {
      standAt(dockEl, to);
    }
    widened = to;
  }

  function turn(to: Widened | null) {
    // Told again what it is already on its way to (a pick says its row anew as its drawings load): the turn under way runs on.
    if (turning.length > 0 && sameWidened(to, narrowing ? heading : widened)) {
      return;
    }
    const box = canvas.column;
    // A turn caught on its way (a card brought back as it folds, the next
    // one's width asked for) turns from the width it is drawn at now, never
    // from either end.
    const caughtAt = turning.some((one) => one.playState !== "finished")
      ? box
          ?.querySelector('[data-slot="stack-ground"]')
          ?.getBoundingClientRect().width
      : undefined;
    for (const one of turning) {
      one.cancel();
    }
    turning = [];
    const caught = narrowing;
    narrowing = false;
    // Already where it is going, and not caught turning the other way.
    if (
      !(box && dockEl && motionOk.current) ||
      (sameWidened(to, widened) && !caught)
    ) {
      widened = to;
      return;
    }
    // The width it stands laid out at, the one it is drawn at, and the one it turns to, each read once.
    const laid = box.offsetWidth;
    const before = caughtAt ?? laid;
    standAt(dockEl, to);
    const after = box.offsetWidth;
    // A card that stands is laid out at its own width from the turn's first frame, wider or narrower; only a fold to the pill's own width is held wide until it lands.
    const atOnce = to !== null || after >= laid;
    if (Math.abs(after - before) < 2 || before <= 0) {
      widened = to;
      return;
    }
    if (atOnce) {
      // The template follows.
      widened = to;
    } else {
      standAt(dockEl, widened);
    }
    // The width its parts are laid out at while it turns, which each is drawn against.
    turning = drawTurn(dockEl, {
      across: atOnce ? after : laid,
      before,
      after,
    });
    if (!atOnce) {
      landTurn(to);
    }
  }
  rideTray({
    lead: () => trayLead(dockFoot.track, stack.base),
    nodes: () => [
      ...(lift ? [lift] : []),
      ...(stacks.find((row) => row.id === showing)?.riders ?? []),
    ],
    rides: () => trayRides,
    stack,
  });
  /**
   * An ask the reader minimized stands as its bar in the pill's first row; so does
   * one that waited before the page came, while the page is arriving, drawn
   * alike by the server and the page whatever the screen (`arriving`): only
   * a phone shows it then (the bar's `phone:hidden`), and the composer
   * grows into it anywhere else. It is out of the row while what stands on
   * the pill shows the question itself (`askTold`).
   */
  const askFolded = $derived(
    !!(fleet && ask && grown.askParks && (grown.minimized || ask.arriving))
  );
  const askedBar = $derived(askFolded && !askTold);
  /** A pick as it comes up, for a screen reader: it takes no focus, so it is said. A permission and a question the transcript says (LiveRegion `blockedNote`). */
  const pickHeard = $derived.by(() => {
    const up = grown.grownAsk;
    if (up?.kind !== "parked") {
      return "";
    }
    const named =
      up.item.kind === "directions"
        ? parkedWords.pickFrom(up.asker)
        : parkedWords.decisionFrom(up.asker);
    return `${named}. ${askSummaryOf(up)}`;
  });
  /** The pill's first row holds a bar: the asks', the note's, or both side by side. */
  const barsStand = $derived(askedBar || noteFolded);
  /** The row came in front with its conversation: it stands from that switch's first frame, with no fold for it to follow (design.css `asked-bar`). */
  let barStands = $state(false);
  let barIn = untrack(() => showing);
  /** A screen but a phone's draws no row while the page is arriving, but for the note's bar. */
  const barsArrive = $derived(!!ask?.arriving && !noteFolded);
  /** The row as last drawn, and whether the page was arriving then. */
  let barWas = untrack(() => ({ arriving: barsArrive, stands: barsStand }));
  $effect.pre(() => {
    const now = showing;
    const bar = barsStand;
    const comes = barsArrive;
    untrack(() => {
      barStands = bar && (barStands || now !== barIn);
      // Pressed in or out, with its conversation in front: the pill's height
      // is told ahead of its layout.
      if (
        now === barIn &&
        bar !== barWas.stands &&
        !(comes || barWas.arriving)
      ) {
        dockFoot.turnRow(stack.turnRow(bar));
      }
      barWas = { arriving: comes, stands: bar };
      barIn = now;
    });
  });
  /**
   * A conversation's connection, the pill's own first row while it is lost
   * and for the beat it is back. A composer with no conversation's tray row
   * (a task's, a project's) leaves it to the connection band (HubBand).
   */
  const saidRow = $derived(fleet && stacks.length > 0 ? said : null);
  /**
   * The row's last state, held until it has folded away: the pill keeps its
   * rows (`data-lead`) for as long, or the row folding shares the field's
   * line and the pill drops to one line at once.
   */
  let saidHeld = $state<PaneSaid | null>(null);
  $effect.pre(() => {
    if (saidRow) {
      saidHeld = saidRow;
    }
  });

  /**
   * Files and a long paste join the draft as attachments; other text lands
   * in the field. Where nothing rides with the words (`attach` off), all of
   * a paste is the field's own.
   */
  function onpaste(event: ClipboardEvent): void {
    if (attach && draft.paste(event.clipboardData)) {
      event.preventDefault();
    }
  }

  /** The field's fold: its one-line height, the height its whole text takes, and whether it has the focus. */
  const fieldFold = new FieldFold({ field: () => field });

  /** The float a composer in a card stands its menus in (`flush`, for its whole life); over a transcript, the stack's card. */
  const menuFloat = untrack(() => flush) ? new MenuFloat() : null;
  const menus = menuFloat ?? stack;
  /**
   * The `/` menu as it stands (`menus`): on the stack, straight on the pill,
   * in front of every pile; a rival opening puts it away, an ask arriving
   * leaves it (the person is typing).
   */
  const slashStand = menus.straight({
    kind: "menu",
    putAway: () => {
      menu.dismissed = true;
    },
    stands: () => menu.open,
    stays: true,
    yields: true,
  });
  /** Find's places as they stand on the stack, as the `/` menu does. */
  const findStand = stack.straight({
    kind: "find",
    putAway: () => {
      if (find) {
        find.listOpen = false;
      }
    },
    stands: () => !!(find?.open && find.listOpen),
    stays: true,
    yields: true,
  });
</script>

<!-- A card's mark on its small form, where it stands behind another: the
     agent's face, asking; the away note's moon, on its bar too; the project
     offer's folder, the glyph its card leads with. -->
{#snippet stackMark(surface: StackSurface)}
  {#if surface.kind === "offer"}
    <IconFolder class="size-icon-16" />
  {:else if surface.kind === "note"}
    <IconMoonSleep class="size-icon-16" />
  {:else if fleet}
    <fleet.CawFace size={16} status="needs-you" />
  {/if}
{/snippet}

{#snippet askFace()}
  {#if fleet}
    <fleet.CawFace size={16} status="needs-you" />
  {/if}
{/snippet}
{#snippet noteMoon()}
  <IconMoonSleep class="size-icon-16" />
{/snippet}

<!-- A card folded to its bar in the pill's first row (CardBar): its mark, its words in one line, how many wait with it, and the chevron it comes back up by. -->
{#snippet bar(of: {
  /** It stands on a screen that folds what waited alone, while the page is arriving. */
  arriving?: boolean;
  class: string;
  fold: CardBar;
  label: string;
  mark: Snippet;
  more?: number;
  shown: boolean;
  slot: string;
  words: string;
  /** Beside another bar: its words show only where the pill has the room. */
  wordsFold?: boolean;
})}
  <button
    data-slot={of.slot}
    data-shown={of.shown || undefined}
    data-arriving={of.arriving || undefined}
    data-stands={barStands || undefined}
    aria-label={of.label}
    class={[
      "asked-shown asked-bar press-tint hitbox pointer-coarse:hitbox:touch-area focus-inset min-h-row-compact items-center gap-items rounded-xs border-none bg-transparent p-0 type-label",
      of.class,
    ]}
    onclick={() => of.fold.raise()}
    style:--asked-wait="{motionOk.current ? of.fold.foldLeft : 0}ms"
    type="button"
    {@attach of.fold.keepChip}
  >
    <span
      aria-hidden="true"
      class="inline-grid flex-none place-items-center"
      data-box>{@render of.mark()}</span
    >
    <span
      class={[
        "min-w-0 flex-auto overflow-clip text-start text-ellipsis whitespace-nowrap",
        of.wordsFold && "@max-phone/asked:hidden",
      ]}
      dir="auto">{of.words}</span
    >
    {#if of.more}
      <span data-slot="num" class="flex-none font-normal num">+{of.more}</span>
    {/if}
    <IconChevronUp aria-hidden="true" class="size-icon-16 flex-none" />
  </button>
{/snippet}

<!-- An ask's card on the stack: the conversation's question, permission or
     pick. Its width is the container an ask lays its columns out by
     (theme.css `ask-columns`), its room the stack's over the pill
     (`--ask-max`, `--ask-column`). -->
{#snippet stackBody(
  surface: StackSurface,
  shown: boolean,
  room: string,
  column: string
)}
  {#if surface.kind === "plan" || surface.kind === "waiting"}
    <!-- The plan or the list of what waits, opened from the tray row: as
         tall as what it holds, up to all the room the stack has over the
         pill (`--stack-room`, StackCard's body), its body scrolling inside. -->
    {@render surface.layer.body(shown)}
  {:else if fleet && surface.kind === "offer"}
    <!-- The project offer, or the project its answer joined: put away or
         answered, it goes down into the pill whole. -->
    <fleet.ProjectOffer
      instanceId={surface.conversation}
      joined={surface.joined}
      offer={surface.offer}
      {shown}
    />
  {:else if fleet && surface.kind === "note"}
    <!-- The away note: at most its share of the column, its body scrolling
         inside (theme.css `--spacing-recap-room`). Put away, it stands out
         of reach until it goes, and goes down into the pill whole, its
         words with it, the pill's edge taking them in. -->
    <div
      {@attach written("inert", () => surface.goes)}
      style:--card-column={column}
    >
      <fleet.AwayNoteCard
        note={surface.note}
        onminimize={() => noteFold.fold()}
        {shown}
      />
    </div>
  {:else if fleet && surface.kind === "ask"}
    {const drawn = $derived(surface.ask)}
    <div
      data-slot="ask"
      class="@container/ask"
      style:--ask-column={column}
      style:--ask-max={room}
      style:--pane-share={stack.whole ? 1 : undefined}
    >
      {#if drawn.kind === "parked"}
        <fleet.ParkedPrompt
          asker={drawn.asker}
          from={drawn.from}
          choices={drawn.choices}
          drawing={drawn.drawing}
          elsewhere={drawn.elsewhere}
          item={drawn.item}
          onanswered={() => {
            const card = stack.showing?.cards.get(surface.id);
            if (card) {
              card.answer();
              card.done = true;
            }
            drawn.onanswered();
          }}
          piece={drawn.piece}
          onchoose={drawn.onchoose}
          onminimize={() => askFold.fold()}
          onopen={drawn.onopen}
          onpick={drawn.onpick}
          onwords={drawn.onwords}
          pane={surface.conversation}
          run={drawn.run}
          {shown}
          workedOn={drawn.workedOn}
        />
      {:else}
        <fleet.Prompt
          asker={drawn.asker}
          from={drawn.from}
          onanswer={(result) => {
            stack.showing?.cards.get(surface.id)?.answer();
            return drawn.onanswer(result);
          }}
          onminimize={askParksOf(drawn) ? () => askFold.fold() : undefined}
          ontaken={drawn.ontaken}
          pane={surface.conversation}
          request={drawn.request}
          run={drawn.run}
          {shown}
          workedOn={drawn.workedOn}
        />
      {/if}
    </div>
  {/if}
{/snippet}

<!-- The dock is one column from the top of the pane down to the composer's
     resting place: the room over the tray row, the tray row, and the panel
     at its foot. What waits on the conversation grows out of the pill into
     that room on the composer's stack (ComposerStack), and the tray row
     rides on its top, so a card arriving or leaving never moves the
     composer itself or lays the column out again. -->
<!-- What steps aside while an ask holds the composer comes back at once and
     fades in (transition-fade-show). While the composer is grown into an
     ask, everything in it that does not act on the ask steps aside: the
     offer column, the tray row with its chips and the plan's ring, the
     attachments, and the pill's own controls. They fade out and are
     gone, out of the tab order with them (transition-fade-hide), and come
     back the same way as the ask folds. A minimized question's bar is the
     pill's own first row, so the tray keeps its row. At every width the dock's foot stands 14px above the
     bottom plus the safe area (the composer's surface brief, Composer column: "docked 14px
     above the bottom plus the safe area"), the room the transcript's foot
     clears for it; on a narrow screen the composer, the tray row and the
     cards keep the composer's 11px edges. It stays absolute
     (docked at the bottom of the transcript pane) rather than viewport-fixed,
     so it sits ABOVE the thumb bar instead of overlapping it — the thumb bar
     owns the safe-area inset. Typed in under a finger, its foot stands on
     the keyboard (its `--safe-bottom`, design.css) and its fields take the
     focus with no pan of Safari's (`data-keyboard-rides`,
     platform/keyboard.svelte.ts): it rides the keys, and the page under it
     stays where it is.

     Each part has a track of its own, the composer's at least its panel at
     rest (`--composer-panel`): painted as the page's HTML brings it, the
     tray row stands where it will before the field it stands on has come,
     and nothing moves as the field arrives.

     Its one column is its host's width (`grid-cols-1`, a 0 floor), docked
     or flush, never what its parts hold: as an auto track it grew to the
     widest line laid out on one row inside them. Docked, a minimized
     question's whole title (2379px for one of a sentence and a half) stood
     the composer centred in that track off the pane's right end at a desk
     and stretched it across a phone; flush, a comment's target chip named
     for a long element (its words on one row, cut by an ellipsis only once
     the row has a width) stood a 280px card's composer 645px wide, over the
     preview beside it. -->
<div
  data-slot="dock"
  data-showing={showing}
  data-find-view={find?.viewId}
  data-drawing={canvas.up || undefined}
  data-minimized={grown.minimized || undefined}
  data-flush={flush || undefined}
  data-widened={dockWidened}
  data-row={rowDrawn?.of}
  data-carries={strip ? "" : undefined}
  class="group/dock dock-widened stack-clear pointer-events-none z-(--layer-dock) grid dock-tracks grid-cols-1 not-data-flush:absolute not-data-flush:inset-x-0 not-data-flush:top-0 not-data-flush:bottom-dock-foot not-data-flush:@container-size data-flush:relative"
  data-composer-dock
  data-keeps-draft
  data-keyboard-rides={flush ? undefined : ""}
  data-safe-bottom={flush ? undefined : ""}
  bind:this={dockEl}
  style:--dock-foot={flush ? undefined : "var(--float-foot)"}
  style:--composer-w={flush ? "100%" : undefined}
  style:--tiles-share={rowDrawn ? pictureShares(rowDrawn.count) : undefined}
  style:--picture-most={rowDrawn && rowDrawn.widest > 0
    ? `${rowDrawn.widest}px`
    : undefined}
>
  <!-- The pill's tray row and its column, a screen wide: on the phone's
       strip they stand still as the strip moves under them (`strip-still`),
       while each pile of the stack goes with its pane. The column's last row
       is the pill's shell, so the dock's row lines say where the pill's top
       is, which the stack hangs from (`dock-tracks`). -->
  <div
    data-slot="dock-lane"
    class="col-start-1 row-start-2 row-span-3 grid grid-cols-1 grid-rows-subgrid justify-items-center strip-still"
    style:--pager-width={strip?.width}
  >
    <!-- The row standing on a conversation's composer, outside its box, on the
       composer's width and leading edge: one fixed row (design.css
       `--tray-row`) from the first render, whatever stands in it, so a chip
       arriving late fills room already laid out. A transcript keeps it clear
       at its foot while something stands in it (SessionPane `trayStands`),
       and it is the positioned box the suggestion chips stand on. While a
       card stands on the composer's stack, the row rides on the top of the
       pile (`rideTray`); where it cannot (nothing stands in it, or a keyboard
       has taken its room) it steps aside until the last card has folded. -->
    <div
      data-slot="lift"
      data-aside={stack.queued && !trayRides ? arriving : undefined}
      data-tray-stands={trayStands || undefined}
      class={[
        "row-start-1 pointer-events-none relative flex-none transition-fade-show aside:invisible aside:opacity-0 aside:transition-fade-hide group-data-drawing/dock:invisible group-data-drawing/dock:opacity-0 group-data-drawing/dock:transition-fade-hide",
        PILL_LANE,
        stacks.length > 0 && "min-h-tray-row",
      ]}
      {@attach written("inert", () => stack.queued && !trayRides)}
      bind:this={lift}
      {@attach dockFoot.measureLift}
    >
      {#if fleet && suggest && suggestions.enabled}
        <!-- Keyed by conversation: the ranking is of one chat's words, and the
           shared phone composer must not carry it into the next chat. -->
        {#key draft}
          <fleet.SuggestionChips
            candidates={suggest.candidates}
            oninsert={insertSuggestion}
            text={draft.text}
            bind:this={chips}
          />
        {/key}
      {/if}
      <!-- The plan's chip (and before it, while anything waits on the
           person, the chip of what waits: waiting/WaitingChip), at the tray
           row's trailing end, standing on the tray's line: the step off the
           panel. What they open (PlanPane, WaitingCard) grows out of the
           pill as a card on the stack, the row riding on its top; only the
           chips take the pointer. The slot is the `tray` container its
           chips fold their words by. The first chip to come unfolds up off
           the panel and the last one to go folds back onto it, with the room
           the transcript keeps for them (design.css `folds-tray-room`), so no
           word is ever under one. Another conversation's chips stand at once
           (keyed): they came while it was away. -->
      {#key showing}
        {#if planRing}
          <div
            data-slot="progress-slot"
            class="@container/tray pointer-events-none absolute inset-x-0 bottom-0 z-1"
          >
            <Unfold
              ><div class="flex h-tray-row items-end justify-end pb-items">
                <div class="pointer-events-auto flex items-end gap-items">
                  {@render planRing()}
                </div>
              </div></Unfold
            >
          </div>
        {/if}
      {/key}
    </div>
    <!-- Everything in the composer takes the pointer; the composer itself, and
       the canvas's box, do not. It holds the focus itself between two cards
       and after the last one (ComposerStack `handBack`). -->
    <!-- biome-ignore lint/a11y/useSemanticElements: a fieldset carries the browser's own box and min-width, which the dock's column cannot -->
    <div
      data-slot="composer"
      data-composer-holding={press.holding || undefined}
      aria-label={fieldHint.label}
      role="group"
      tabindex="-1"
      class="outline-none row-start-2 row-span-2 {PILL_LANE} pointer-events-none steps-in relative grid grid-cols-1 grid-rows-subgrid"
      bind:this={canvas.column}
      {@attach attach ? takesFiles(() => draft) : undefined}
      {@attach dockFoot.measurePanel}
      {@attach composerStands(
        () => paneVisible && onScreen(),
        () => Math.max(dockFoot.clears, stack.openedRise)
      )}
      {@attach measureRoom("composer", () => showing)}
      in:rise
      out:fades
    >
      <p class="sr-only" role="status">{pickHeard}</p>
      {#if canvas.stands}
        <!-- The canvas's box over the field: its stage (canvas/) stands on
           it, the grown shape round it and the field. On the composer's top,
           a pixel inside the grown shape's edge; the room writes its height,
           and its left and right when it stands wider than the pill (the
           grown shape's own physical sides). -->
        <div
          data-slot="canvas-slot"
          aria-hidden="true"
          class="pointer-events-none absolute right-px bottom-full left-px"
          bind:this={canvas.canvasSlot}
        ></div>
      {/if}
      <!-- What stands over the pill in its column, a step apart and a step
         over it, all in the column's first row. -->
      <div
        class="row-start-1 flex min-w-0 flex-col gap-items has-[>*]:mb-items"
      >
        <!-- The row of attachments is one block above the field, the canvas's
           chip leading it. In a card it stands in the pill (below): over the
           pill it was on whatever the card has there, and belonged to neither. -->
        {#if !flush}
          <AttachmentChips
            aside={stack.queued}
            canvasHidden={canvas.room?.chipHidden}
            {draft}
            onopencanvas={() => canvas.room?.open()}
            onremovecanvas={() => canvas.room?.remove()}
            bind:canvasChip={canvas.canvasChip}
          />
        {/if}

        <!-- A send that failed says so right over the field it left; the way
           back stands on the line that says what failed, after its words.
           While the canvas stands, it stands in the grown shape over the
           field, above its surface. -->
        {#if fleet && start.harnessStart && recallOf}
          <Unfold
            ><div
              data-slot="start-block"
              class="pointer-events-auto px-inset group-data-drawing/dock:relative group-data-drawing/dock:z-2"
            >
              <fleet.HarnessBlock
                block={start.harnessStart.block}
                machineId={start.harnessStart.machine.machineId}
                online={start.harnessStart.machine.status === "online"}
                relaunch={start.harnessStart.relaunch}
              />
            </div></Unfold
          >
        {:else if start.relaunchRefused}
          <!-- Its harness was brought up, and its start again was refused: the
             machine's words, and the way on. -->
          <Unfold
            ><div
              data-slot="relaunch-error"
              class="pointer-events-auto flex flex-wrap items-center gap-x-items px-inset type-meta wrap-anywhere text-danger group-data-drawing/dock:relative group-data-drawing/dock:z-2"
              role="alert"
            >
              <p class="min-w-0">{start.relaunchRefused}</p>
              <Button
                label="Retry"
                onclick={() => start.retryStart()}
                pending={start.retrying}
                pendingLabel="Starting…"
                size="sm"
                variant="ghost"
              />
            </div></Unfold
          >
        {:else if sender.sendNotice}
          <Unfold
            ><div
              data-slot="send-error"
              class="pointer-events-auto flex flex-wrap items-center gap-x-items px-inset type-meta text-danger group-data-drawing/dock:relative group-data-drawing/dock:z-2"
              role="alert"
            >
              <p class="min-w-0">{sender.sendNotice}</p>
              {#if sendAgain && sendError === sender.sendNotice}
                <Button
                  disabled={sender.pending}
                  onclick={() => sender.submit()}
                  size="sm"
                  variant="ghost">{commonWords.sendAgain}</Button
                >
              {:else if sendErrorWays && sendError === sender.sendNotice}
                {@render sendErrorWays()}
              {:else if faultAgain && sendError === sender.sendNotice}
                <TryAgain
                  said={sendError}
                  data-fault-again
                  icon={IconRefresh}
                  onclick={faultAgain}
                  size="sm"
                  variant="ghost"
                />
              {/if}
            </div></Unfold
          >
        {:else if sender.signInNote}
          <Unfold
            ><p
              class="pointer-events-auto px-inset type-meta text-tx-2"
              role="status"
            >
              {sender.signInNote}
            </p></Unfold
          >
        {:else if note}
          <!-- What a message does here that it does nowhere else, said before
             it is sent (a stored transcript's: it resumes it), on the line a
             sign-in's note takes. -->
          <Unfold
            ><p
              data-slot="composer-note"
              class="pointer-events-auto px-inset type-meta text-tx-2"
            >
              {note}
            </p></Unfold
          >
        {/if}
      </div>

      <!-- The pill, and what grows up out of it over the transcript: the
         recall wheel, or the row that says a queued message is being
         edited. Both stand on the pill's foot, absolutely, so nothing above
         them moves. -->
      <div
        data-slot="shell"
        data-rolling={!!recalling.recall || undefined}
        class="row-start-2 pointer-events-auto relative"
        bind:this={shell}
      >
        {#if find}
          <!-- Find's places grow out of the pill's top, at every width, over
             the transcript's foot: built with the composer and kept in the
             stack's card (`findStand`), shown while they stand, so opening
             them builds nothing. The box is its block's one node, so the
             block takes it away from the card when find goes. -->
          <div
            class="data-away:clipped-away data-away:content-visibility-hidden data-away:absolute data-away:inset-x-0 data-away:top-0"
            data-away
            {@attach findStand.keep}
          >
            <FindLayer {find} {stack} />
          </div>
        {/if}
        {#if fleet && recalling.recall && shell && recalling.fieldWrap}
          <fleet.RecallWheel
            deck={recalling.deckAt}
            draft={recalling.recall.text}
            field={recalling.fieldWrap}
            id={recalling.recallId}
            keys={recalling.recall.keys}
            measured={recalling.recall.measured}
            outline={recalling.outline}
            more={!!recalled?.cursor}
            older={() => {
              if (recallOf) {
                detach(fleet?.readOlderPage(recallOf), "readOlderPage");
              }
            }}
            onback={recalling.recallBack}
            ondone={recalling.recallDone}
            ontake={recalling.recallTake}
            queuedWord={recalling.queuedWord}
            sent={recalling.sentHere}
            {shell}
            bind:this={recalling.wheel}
            bind:active={recalling.recallActive}
          />
        {/if}
        {#if queued.edit}
          <!-- What is happening, and the two ways out: the keys on a desk, a
           button on a touch screen, which has no Esc. The row the
           composer grows while a queued message is edited, inset past the
           shoulders' curve, and clear of the fade at the grown top. The
           label and the hints come up with the shape one after the other
           as they fade, and sink back as it folds; they start on the
           shape's own clock of drawn frames
           (`growRow`), so frames iOS Safari holds while its keyboard rises
           take none of it. The hints and Keep it come up a stagger after
           the label. Keep it is the kit's Button, addressed from the row
           (its own utilities set its display and transition): hidden but
           on a touch screen, which has no Esc. -->
          <div
            data-composer-shown={queued.edit.shown || undefined}
            data-slot="edit-row"
            class="group/edit pointer-events-none absolute inset-x-(--edit-inset) z-3 flex items-center gap-items pt-inside type-meta font-medium text-tx-2 [&_[data-keep]]:pointer-events-auto [&_[data-keep]]:hidden [&_[data-keep]]:opacity-0 [&_[data-keep]]:transition-fade-slide motion-safe:[&_[data-keep]]:translate-y-2 data-composer-shown:[&_[data-keep]]:translate-none data-composer-shown:[&_[data-keep]]:opacity-100 data-composer-shown:[&_[data-keep]]:delay-(--duration-fast) coarse:[&_[data-keep]]:inline-flex"
            bind:this={queued.editRow}
            style:--edit-inset="{queued.edit.inset}px"
            style:bottom="{queued.edit.base}px"
            style:height="{queued.edit.row}px"
          >
            <span
              data-slot="what"
              class="me-auto inline-flex items-center gap-items text-tx opacity-0 transition-fade-slide motion-safe:translate-y-2 group-data-composer-shown/edit:translate-none group-data-composer-shown/edit:opacity-100 before:size-1.5 before:rounded-pill before:bg-accent"
              >Editing your queued message</span
            >
            <!-- A touch screen has no Esc: a button keeps the message as it
             was, and the keys are not shown. -->
            <span
              data-slot="hint"
              class="inline-flex items-center gap-inside whitespace-nowrap opacity-0 transition-fade-slide motion-safe:translate-y-2 group-data-composer-shown/edit:translate-none group-data-composer-shown/edit:opacity-100 group-data-composer-shown/edit:delay-(--duration-fast) max-phone:hidden coarse:hidden"
            >
              <Kbd>Enter</Kbd>
              replaces it, <Kbd>Esc</Kbd> keeps it
            </span>
            <Button
              class="hitbox pointer-coarse:hitbox:touch-area"
              data-keep
              onclick={() => queued.returnEdit()}
              size="xs"
              variant="ghost"
            >
              Keep it
            </Button>
          </div>
        {/if}
        {#if menuFloat}
          <MenuFloatBox float={menuFloat} on={canvas.column} />
        {/if}
        {#if fleet}
          <!-- The pill's own ground while a card stands on its stack (below),
             kept for the composer's life: drawn open at its top, so the
             pill and the card on it read as one shape (the Deck, tsk-721);
             whole while a swipe carries the conversations past it. -->
          <div
            data-slot="stack-ground"
            data-up={stack.up || narrowing ? arriving : undefined}
            aria-hidden="true"
            class="pointer-events-none invisible absolute inset-0 stack-up:visible"
          >
            <Elevated
              look="panel"
              class="absolute inset-0"
              joins={held ? undefined : "above"}
            >
              {#snippet children()}{/snippet}
            </Elevated>
          </div>
        {/if}
        <!-- With the keyboard down a touch screen's pill is a control to hold
         (the wheel comes up under it); the field being typed in keeps its
         touches. -->
        <!-- One shape, always. --radius-lg outside, 8px of inset, and the
           controls inside carry (panel − inset − edge) so the curves are concentric
           rather than two unrelated roundings stacked. The pill is the
           whole surface of its text field: its caret is its focus, and
           nothing is drawn round it (DESIGN.md, The Caret Rule); its chips
           and buttons keep the keyboard's ring. Its one-line box is
           the app's composer tokens (app.css `--c-composer-*`), which every
           transcript keeps clear. It is the panel material (app.css
           `--material-*`, its shell the kit's ui/dock-shell), so the
           transcript shows faintly through it, and opaque where translucency
           is turned down. The pill's box is what grows out of it shares: the
           grown shape is drawn behind the pill and its rows over it. While
           it is grown, the grown shape is the composer: the pill's own
           surface steps aside. The wheel's shape stays the composer until it has folded back
           into the pill's outline, so the pill's edge never comes back
           across the rows folding with it. Keyboard down, a touch screen's
           pill is a control to hold and to swipe up from, so only a sideways
           drag pans from it, which moves the strip of conversations as a
           drag anywhere on it does; typed in, its touches are the field's. -->
        <!-- biome-ignore lint/a11y/noNoninteractiveElementInteractions: the press handlers read a touch held on the pill for the recall wheel; everything it leads to is also a key (↑, the field's aria-keyshortcuts) -->
        <!-- biome-ignore lint/a11y/useKeyWithClickEvents: a press on the pill's padding only hands the field the focus; keys reach the field itself -->
        <form
          data-slot="cin"
          data-grown={stack.grown || narrowing ? arriving : undefined}
          data-hint-back={!!recalling.hintBack || undefined}
          data-lead={!!lead ||
            !!also ||
            flush ||
            findDock.finding ||
            findDock.leaving === "fade" ||
            barsStand ||
            !!saidHeld ||
            undefined}
          data-recalling={!!recalling.recall || undefined}
          data-settling={(!!recalling.recall && !recalling.wheeling) ||
            undefined}
          data-wheeling={recalling.wheeling || undefined}
          data-over={draft.over || undefined}
          aria-keyshortcuts={recallOf
            ? "Meta+Shift+D Control+Shift+D"
            : undefined}
          aria-label={fieldHint.label}
          class={[
            // Its border goes clear by `border-color` alone (design.css
            // `border-clear`), never by a `border-*` colour's corner variable.
            boxed
              ? dockShellVariants({
                  class:
                    "p-inset folds-line-items grown:bg-transparent grown:border-clear grown:shadow-none grown:backdrop-filter-none data-over:edge-ink-accent data-recalling:bg-transparent data-recalling:border-clear data-recalling:shadow-none data-recalling:backdrop-filter-none",
                })
              : // Its corner, which its controls' are counted from.
                "rounded-xs",
            "group/cin relative z-2 flex items-end gap-items data-lead:flex-wrap not-focus-within:touch-pan-x not-focus-within:touch-callout-none",
          ]}
          onclick={(event) => {
            if (
              field &&
              besideField(event) &&
              document.activeElement !== field
            ) {
              field.focus();
              mentionField?.select(draft.text.length);
            }
          }}
          onclickcapture={press.onholdclick}
          oncontextmenu={press.onholdnative}
          onmousedown={(event) => {
            if (besideField(event)) {
              event.preventDefault();
            }
          }}
          onpointerdown={press.onholddown}
          onsubmit={(e) => e.preventDefault()}
          ontouchend={press.onholdnative}
          bind:this={pill}
        >
          <!-- Above the input, not over it: the sentence being written stays legible
           while its next word is being chosen. -->
          <!-- Focus never leaves the field: the menu swallows the mousedown that
           would blur it, so a clicked row lands on the message being written. -->
          <!-- The `/` menu, standing straight on the pill in the stack's
               card (ComposerStack `straight`), which rises out of the pill
               with it and folds back into it: built with the composer and
               kept in the card, every command listed while it is away
               (`menu.listed`), so a `/` only shows it. The list inside
               carries its own inset. shadcn's
               Command parts are addressed by slot from here, so the menu
               wears CawCo's tokens rather than the stock ladder: the
               list is the one thing that scrolls, the shell stays put; each
               family is a titled section, ruled off from the one above so
               "Skills" and "Commands" read as two kinds of thing; one row is
               the name, its prose, and where it came from, on a single line,
               the highlighted row filled (design.css `row-fill`). -->
          <!-- biome-ignore lint/a11y/noStaticElementInteractions: role="presentation" is deliberate — this wrapper is never meant to be announced; the mousedown handler only preventDefaults so focus stays on the field, it is not a user interaction target. -->
          <div
            data-slot="menu"
            class={[
              "data-away:clipped-away data-away:content-visibility-hidden data-away:absolute data-away:inset-x-0 data-away:top-0 flex min-h-0 max-h-menu-room flex-col overflow-hidden fold-flat p-0 [&_[data-slot=command]]:bg-transparent [&_[data-slot=command-list]]:max-h-menu-room [&_[data-slot=command-list]]:overflow-y-auto [&_[data-slot=command-list]]:py-0 [&_[data-slot=command-group]]:py-inside [&_[data-command-group]+[data-command-group]]:border-t [&_[data-command-group]+[data-command-group]]:border-t-ui [&_[data-slot=command-item]]:flex [&_[data-slot=command-item]]:items-baseline [&_[data-slot=command-item]]:gap-items [&_[data-slot=command-item]]:min-h-control-sm [&_[data-slot=command-item]]:py-inside [&_[data-slot=command-item]]:rounded-sm [&_[data-slot=command-item]]:text-tx coarse:[&_[data-slot=command-item]]:min-h-control-lg",
            ]}
            data-side="top"
            data-state="open"
            id={menuId}
            style:--stack-room={menuFloat ? undefined : stack.roomLength}
            onmousedown={(event) => event.preventDefault()}
            role="presentation"
            data-away
            {@attach slashStand.keep}
          >
            <Command.Root loop shouldFilter={false} bind:value={menu.highlight}>
              <Command.List bind:ref={menuList}>
                {#each menu.sections as section (section.key)}
                  <Command.Group heading={section.heading}>
                    {#each section.entries as entry (entry.id)}
                      <Command.Item
                        id={menu.domIds.get(entry.id)}
                        onSelect={() => menu.choose(entry)}
                        value={entry.id}
                      >
                        <!-- A command, in the code face. -->
                        <span
                          data-slot="e-label"
                          class="flex-none type-code font-medium whitespace-nowrap text-tx"
                          >{entry.label}</span
                        >
                        {#if entry.detail}
                          <span
                            data-slot="e-detail"
                            class="min-w-0 flex-auto overflow-clip type-meta text-ellipsis whitespace-nowrap text-tx-2"
                            >{entry.detail}</span
                          >
                        {/if}
                      </Command.Item>
                    {/each}
                  </Command.Group>
                {/each}
              </Command.List>
            </Command.Root>
          </div>

          {#if find}
            <!-- The find field, grown on the pill's top: its own line, a
               hairline under it, the message's line where it was. Built
               with the composer and kept in the pill, out of its flow and
               unseen while find is shut (`data-away`), out of its flow
               while it folds away (`data-folding`), at the place it takes
               in it. It unfolds on the pill's cut, as the field's lines do
               (FindDock): a press plays it, a key lands it (motion/keyed). -->
            <div
              data-slot="find"
              data-away={findDock.away || undefined}
              data-offscreen={findDock.away || undefined}
              data-finding={findDock.finding || undefined}
              data-folding={(!findDock.finding && findDock.leaving === "cut") ||
                undefined}
              class="min-w-0 basis-full opacity-0 data-finding:opacity-100 transition-[opacity] motion-safe:duration-(--duration-slow) motion-safe:ease-out motion-reduce:duration-(--duration-fast) motion-reduce:ease-linear data-away:clipped-away data-away:content-visibility-hidden data-away:absolute data-away:inset-x-inset data-away:top-inset data-folding:absolute data-folding:inset-x-inset data-folding:top-inset"
              {@attach holdSkipped(findDock.away, { kept: true })}
              {@attach (node: HTMLElement) => {
                findDock.row = node;
                return () => {
                  if (findDock.row === node) {
                    findDock.row = null;
                  }
                };
              }}
            >
              <FindLine {find} />
            </div>
          {/if}
          {#if saidRow && saidHeld}
            <!-- The conversation's connection, the pill's own first row over
               the field, across its whole width, as a minimized question's
               bar is: the dot grid's glyph for the state (hands meeting
               while it reconnects) and its words. It unfolds as the
               composer's other rows grow (`Unfold`) and folds away once the
               hub is back; with less motion it fades in place, and the
               glyph holds its rest frame. A live region, so the state is
               heard. Rows that could not be caught up are said here too,
               the way to try again right after the words. -->
            <Unfold
              class="basis-full"
              onoutroend={() => {
                saidHeld = null;
              }}
              ><div
                data-slot="connection"
                class="flex min-w-0 items-center gap-items"
              >
                <p
                  class="m-0 flex min-h-row-compact min-w-0 items-center mark-inside type-label text-tx-2"
                  role="status"
                >
                  <LiveDot size="md" status={saidHeld.status} />
                  <span class="min-w-0 flex-auto truncate"
                    ><MorphText text={saidHeld.words} /></span
                  >
                </p>
                {#if saidHeld.act}
                  <Button
                    class="flex-none"
                    onclick={saidHeld.act.press}
                    pad="none"
                    size="xs"
                    variant="link">{saidHeld.act.label}</Button
                  >
                {/if}
              </div></Unfold
            >
          {/if}
          {#if fleet && ((ask && grown.askParks) || noteShown)}
            <!-- What is folded to its bar, the pill's own first row over the
               field: the asks waiting, by the one in front (Caw's needs-you
               face, what it asks, how many wait with it, the chevron it
               comes back up by), and the note he left the person, by its
               moon and its title. Folded together they share the one row:
               the question keeps the room for its words, and the note
               stands at the end, by its moon alone where the pill is a
               phone's. It is the composer's shape grown by one
               row, one fill, one edge and the pill's corners, never a chip
               of its own standing on the pill (the owner's pin: a bar that
               did not merge with the composer). While the list of what
               waits on the person stands on the stack (waiting/WaitingCard)
               the asks' bar gives way under it: the list's first row is this
               same question, one press from growing it. The card grows over
               a bar as it fades. While the page is arriving
               the asks' stands on a phone alone, where the question folds to
               it; anywhere else the composer is about to grow into the
               question, and a row that came first stood the cards over it up
               and down again. -->
            <!-- Each bar is built with its card and kept, out of the row while
               the card stands (design.css `asked-bar`), so a fold builds
               nothing: mounted at each fold, Caw's face and the row were
               built in the press's frame and taken down at the next. It
               rises once the card's fold is over (`--asked-wait`), at once
               with motion reduced or a fold a hand made. -->
            <div
              data-slot="asked"
              data-shown={barsStand || undefined}
              data-arriving={barsArrive || undefined}
              class="@container/asked asked-shown min-w-0 basis-full items-center gap-groups"
            >
              {#if ask && grown.askParks}
                {const summary = $derived(askSummaryOf(ask))}
                {@render bar({
                  class: "min-w-0 flex-auto text-needs",
                  fold: askFold,
                  label: askShowsOf(ask),
                  mark: askFace,
                  more: ask.run.waiting.length - 1,
                  shown: askedBar,
                  slot: "asked-chip",
                  arriving: !!ask.arriving,
                  words: summary,
                })}
              {/if}
              {#if noteShown}
                {@render bar({
                  class: askedBar
                    ? "flex-none text-tx-2"
                    : "min-w-0 flex-auto text-tx-2",
                  fold: noteFold,
                  label: awayNoteWords.show,
                  mark: noteMoon,
                  shown: noteFolded,
                  slot: "note-chip",
                  words: awayNoteWords.title,
                  wordsFold: askedBar,
                })}
              {/if}
            </div>
          {/if}
          {#if lead}
            <!-- What the words are about, its own row across the pill above
               the field, at the field's inset: the pill's top padding over
               it, the pill's gap under it. It steps aside with the rest
               while an ask holds the composer. -->
            <div data-slot="lead" class="flex min-w-0 basis-full">
              {@render lead()}
            </div>
          {/if}
          {#if flush}
            <AttachmentChips class="min-w-0 basis-full" {draft} />
          {/if}
          <!-- The pill's padding above and below the 34px field focuses it,
         the caret at the end: its touch area is the field's. -->
          <!-- The field's box. Its custom properties reach the field and the
             autosize twin beside it (a copy of the field, its classes
             included, without its inline style): the field's padding, the
             scroll cue's run, the roll's reach and the folded line's end the
             "+N lines" stands on. The field's own height floor, size and
             padding give way to the composer's (MentionField merges the
             classes it is given over its own), so a single line sits on the
             buttons' midline; a
             pick taken off the recall wheel fits the field on the wheel's
             fold clock and curve, over the folding duration. The scroll
             cue: the edge with text out of sight fades over about a line.
             A folded draft has no cue: it keeps its own fade, its first
             line fading out where the line ends and clear under the "+N
             lines" standing there, and its own cut at the first line's
             foot (`--fold-clip`): the field's bottom padding is in its
             clip box, and the second line's top showed in it as a sliver
             under "+N lines". Rolling, the cut moves down with the roll. The draft as the recall wheel's first
             row: its text, and what a folded one says is out of sight, roll
             down off the field's line as the wheel rolls up, cut at the
             line's foot. The wheel writes `--roll-y` and `--roll-o` on this
             box while the roll is off the draft; with neither, the roll's
             translate and clip are invalid and so none. -->
          <div
            data-folded={fieldFold.folded || undefined}
            data-slot="composer-field"
            class={[
              "group/field hitbox pointer-coarse:hitbox:touch-area relative flex min-w-0 flex-auto",
              // A second way to send takes the controls' row under the field,
              // so the words keep the pill's width.
              also ? "basis-full" : "group-data-lead/cin:basis-0",
            ]}
            bind:this={recalling.fieldWrap}
            style:--roll-move="0 var(--roll-y)"
            style:--roll-clip={"inset(calc(100vmax * -1) calc(100vmax * -1) var(--roll-y))"}
            style:--fold-clip={"inset(calc(100vmax * -1) calc(100vmax * -1) calc(var(--field-pad) + var(--roll-y, 0px)))"}
            style:--cue-top-fade={"linear-gradient(to bottom, transparent, var(--color-tx) var(--cue-run))"}
            style:--cue-bottom-fade={"linear-gradient(to top, transparent, var(--color-tx) var(--cue-run))"}
            style:--cue-both-fade={"linear-gradient(to bottom, transparent, var(--color-tx) var(--cue-run), var(--color-tx) calc(100% - var(--cue-run)), transparent)"}
            style:--fold-fade={"linear-gradient(to right, var(--color-tx) calc(100% - var(--spacing) * 18 - var(--spacing) * 8), transparent calc(100% - var(--spacing) * 18))"}
            style:--field-pad="var(--spacing-composer-field-pad)"
            style:--cue-run="1lh"
          >
            <!-- The field (MentionField's editable box), above the hitbox
               area, which covers it: a press on the text lands on the field
               itself, so iOS's hold-to-select and its Paste callout reach it;
               the area still takes the pill's padding. It grows with what is
               in it (motion/autosize.svelte.ts), a line at a time over 120ms,
               from one line's worth of the control height to a ceiling, and
               scrolls past that; folding and opening a long draft run over
               --duration-base, and a pick off the recall wheel over
               --duration-slow on the drawer curve. Each change is laid
               out once and drawn by grow-cut on the pill's head (`grows`),
               on the field's clock (`fieldClock`). No scrollbar is drawn, so
               the text wraps at the field's full width in every state. While another draft's words
               fly in over it, it draws none
               of its own text or caret; while the wheel is up, no caret. -->
            <!-- Its box stands a pixel past its words either side, so a chip at a
               line's start or end keeps the ring drawn round it. -->
            <MentionField
              aria-activedescendant={recalling.recall
                ? recalling.recallActive
                : menu.activeDescendant}
              aria-controls={recalling.recall ? recalling.recallId : menuId}
              aria-describedby={recallOf
                ? `${recalling.recallId}-way`
                : undefined}
              aria-expanded={menu.open || !!recalling.recall}
              aria-keyshortcuts={recallOf ? "ArrowUp" : undefined}
              class="relative z-1 hint-fit no-scrollbar h-control-md min-h-control-md min-w-0 flex-auto translate-raw-(--roll-move) overflow-y-auto fold-flat bg-transparent -mx-px px-px py-field-pad type-body text-input-floor text-tx opacity-(--roll-o) clip-path-(--roll-clip) group-data-folded/field:overflow-hidden group-data-folded/field:mask-(--fold-fade) group-data-folded/field:clip-path-(--fold-clip) group-data-wheeling/cin:caret-transparent group-not-data-folded/field:data-cue-bottom:mask-(--cue-bottom-fade) group-not-data-folded/field:data-cue-top:mask-(--cue-top-fade) group-not-data-folded/field:data-cue-top:data-cue-bottom:mask-(--cue-both-fade) data-flying:text-transparent data-flying:caret-transparent data-lands:animate-fade-in data-lands:anim-dur-fast before:tracking-tight before:whitespace-nowrap group-data-hint-back/cin:data-mention-field-empty:before:transition-[color] group-data-hint-back/cin:data-mention-field-empty:before:duration-(--duration-base) group-data-hint-back/cin:data-mention-field-empty:before:ease-out group-data-recalling/cin:data-mention-field-empty:before:text-transparent data-flying:data-mention-field-empty:before:text-transparent"
              data-cue-bottom={(swap.cueBottom && !fieldFold.folded) ||
                undefined}
              data-cue-top={(swap.cueTop && !fieldFold.folded) || undefined}
              data-flying={swap.flight !== null ||
                !queued.wordsLanded ||
                undefined}
              data-lands={fieldLands || undefined}
              enterkeyhint="send"
              here={mentionsFrom}
              label={fieldHint.label}
              menuStack={menus}
              names={mentionsFrom !== null}
              onblur={() => {
                menu.dismissed = true;
                fieldFold.focused = false;
              }}
              onclick={noteCaret}
              onanimationend={(event) => {
                if (event.target === event.currentTarget) {
                  fieldLands = false;
                }
              }}
              onfocus={() => {
                fieldFold.focused = true;
              }}
              oninput={noteCaret}
              {onkeydown}
              onkeyup={noteCaret}
              {onpaste}
              phone={finger.current}
              placeholder={fieldHint.short}
              placeholderFull={fieldHint.full}
              {skills}
              tabindex={0}
              bind:this={mentionField}
              bind:editor={field}
              bind:value={draft.text}
              {@attach autosize(() => draft.text, {
                cut: pillCut,
                held: () => swap.holding,
                fold: fieldFold.folds,
                measured: (whole) => {
                  fieldFold.natural = whole;
                  recalling.onFit?.(whole);
                },
              })}
              {@attach swap.scrollCue}
              {@attach !(flush || action) && lendsKeys}
            />
            {#if swap.flight}
              <!-- Each layer is its text and, drawn clear after it, the rest of
               the text it will be (`data-rest`), so it lays out whole. The
               trailing zero-width space holds a final empty line open, as
               the field does. -->
              <!-- One draft handing the field to the next, laid exactly over
                 the field's text box: its padding, face, size, leading and
                 wrapping. Both texts stand on the box's foot, where the
                 field's fitted text ends, each dropped (`translate`) by the
                 scroll its field has left below, so a long one shows the
                 lines the field shows. Each layer is as wide as the field's
                 text runs (`inline-size`, set from the field), never the
                 overlay's own width. Clipped to the field's box as it
                 glides, as the field clips its own text, and sideways only
                 as far as the pill's inset on the left and the gap to the
                 controls on the right, so nothing paints outside the pill or
                 over its buttons. -->
              <span
                data-slot="flight"
                aria-hidden="true"
                class="pointer-events-none absolute inset-0 z-2 grid grid-cols-1 content-unsafe-end items-unsafe-end px-0 py-field-pad type-body text-input-floor wrap-break-word whitespace-pre-wrap text-tx clip-path-(--flight-clip) group-data-folded/field:mask-(--fold-fade)"
                style:--flight-dir={swap.flight.dir}
                style:--flight-over="{swap.flightMs}ms"
                style:--flight-clip={"inset(0 calc(-1 * var(--spacing) * 2) 0 calc(-1 * var(--spacing) * 3))"}
              >
                <!-- A draft handed on while one still flies is a flight of its
                   own, its words leaving from where they were drawn
                   (`from`): its layers are its own, so both play from the
                   start. -->
                {#key swap.flight}
                  <span
                    data-slot="flight-text"
                    class="col-start-1 row-start-1 justify-self-box-start opacity-0 animate-flight-out after:text-transparent after:content-rest"
                    data-rest="{swap.flight.outRest}&#8203;"
                    style:--from-opacity={swap.flight.from.opacity}
                    style:--from-transform={swap.flight.from.transform}
                    style:inline-size="{swap.flight.outWrap}px"
                    style:translate="0 {swap.flight.outDrop}px"
                    >{swap.flight.out}</span
                  >
                  <span
                    data-slot="flight-text"
                    class="col-start-1 row-start-1 justify-self-box-start animate-flight-in after:text-transparent after:content-rest"
                    data-rest="{swap.flight.text.slice(
                      swap.typed.length
                    )}&#8203;"
                    bind:this={swap.flightIn}
                    style:translate="0 {swap.inDrop}px">{swap.typed}</span
                  >
                {/key}
              </span>
            {/if}
            {#if fieldFold.folded}
              <!-- What the folded field keeps out of sight, over its faded line
               end: standing in the field, it takes none of the field's width,
               so the text wraps as it does unfolded. -->
              <span
                data-slot="more"
                aria-hidden="true"
                class="pointer-events-none absolute end-0 bottom-0 z-2 flex h-control-md w-18 translate-raw-(--roll-move) items-center justify-end type-meta whitespace-nowrap text-tx-2 opacity-(--roll-o) clip-path-(--roll-clip) num"
                >+{fieldFold.lines - 1}
                {fieldFold.lines === 2 ? "line" : "lines"}</span
              >
            {/if}
            {#if recallOf}
              <!-- The way to what you sent here, read with the field: ↑ brings
               it up (a held press, on a touch screen). -->
              <span class="sr-only" id="{recalling.recallId}-way"
                >Press Up to show what you sent</span
              >
            {/if}
          </div>

          <!-- While the wheel is up its buttons fold under Send at the pill's
             trailing end (composer-recall `foldDeck`), Send's glyph the one
             that shows, and the deck is not a control: Esc, ↓ past the draft or
             a press outside put the wheel away. -->
          <!-- Attach + send, together and bottom-aligned, so they hold their
             box as the text above them runs on. On a coarse pointer the gap
             opens to a step more (`items`), so each 34px control's touch area
             reaches 44px before meeting its neighbour's: the touch areas' gap
             (`--hit-gap-x`, which the hitbox area reads) switches with it. -->
          <!-- svelte-ignore a11y_no_static_element_interactions: a press on the controls only keeps the field's focus; the controls are buttons -->
          <!-- biome-ignore lint/a11y/noStaticElementInteractions: a press on the controls only keeps the field's focus; the controls are buttons -->
          <!-- biome-ignore lint/a11y/noNoninteractiveElementInteractions: a press on the controls only keeps the field's focus; the controls are buttons -->
          <div
            data-slot="ctrls"
            class={[
              "group/ctrls flex flex-none items-center gap-items hit-gap-x-items",
              also && "ms-auto",
            ]}
            {@attach written("inert", () => !!recalling.recall)}
            onmousedown={(event) => {
              // The field keeps the focus through a press here (`focused`):
              // the draft stays as tall as it is, so the press stays on its button.
              if (field && document.activeElement === field) {
                event.preventDefault();
              }
            }}
            bind:this={recalling.ctrls}
          >
            {#if attach}
              <AttachButton
                {draft}
                ghost={!!action}
                ondraw={canvas.room && recallOf
                  ? () => canvas.room?.open()
                  : undefined}
                onfind={find ? () => find.show() : undefined}
              />
            {/if}
            {@render also?.(() => sender.submit(false, "also"))}
            {#if sends === "done" || sends === "quiet"}
              <Button
                aria-label={action}
                class="hitbox pointer-coarse:hitbox:touch-area"
                data-slot={sends === "done" ? "done" : "send"}
                disabled={sendOff()}
                icon={sends === "done" ? IconTick : IconSend}
                onclick={onaction}
                pending={sender.pending}
                shape="inset"
                size="icon-composer"
                title={action}
                variant="neutral"
              />
            {:else if sends === "own"}
              <!-- Pending from the press until the hub takes the message: the glyph
           slot turns to the kit spinner and presses are swallowed. It sends
           only what the hub has whole (`draft.unready`, submit's own rule): off
           while a file is still uploading or has failed, until it is retried
           or removed; Enter on it says which, in the send-error line. -->
              <!-- Send is the kit's (ui/button `sendVariants`). Optical centring: the
               send plane's mass sits low-left of its box, so the glyph is
               nudged up and right to look centred rather than measure
               centred. -->
              <button
                data-slot="stop"
                aria-busy={sender.pending || undefined}
                aria-disabled={sender.pending || held || undefined}
                aria-label={action ??
                  (stops ? "Stop the agent" : transcriptWords.sendMessage)}
                class={sendVariants({
                  class:
                    "group/stop select-none hitbox pointer-coarse:hitbox:touch-area",
                })}
                title={action}
                disabled={sendOff()}
                onclick={whileIdle(() => sender.pending, onaction)}
                type="button"
              >
                <!-- The one control that changes meaning mid-turn: its glyphs
                 give way to one another in the button's one cell, on the
                 house's glyph swap, so send↔stop never moves or resizes the
                 box under a thumb already travelling toward it. The optical
                 nudge is a `translate` round each glyph, inside the swap's
                 own child, which the swap moves. -->
                <GlyphSwap data-slot="swap" shows={sendGlyph}>
                  {#snippet glyph(key)}
                    <span
                      class="group-enabled/stop:-translate-y-optical inline-flex group-enabled/stop:translate-x-optical"
                      >{#if key === "wait"}<Spinner
                          aria-hidden="true"
                          role="presentation"
                        />{:else if key === "stop"}<IconStop />{:else}<IconSend
                        />{/if}</span
                    >
                  {/snippet}
                </GlyphSwap>
              </button>
            {/if}
          </div>
        </form>
      </div>
    </div>
  </div>
  {#if fleet}
    <!-- What waits on the conversation, grown out of the pill's top as one
         stack (composer-stack.svelte.ts): the ask, its words and its
         answers, and the away note behind it. The pill under it stays the
         composer, its words and its Send in reach while the ask waits (the
         owner, 2026-12-06: "the whole composer disappears"). A swipe between
         conversations starts on a card as on the pane under it, and each
         pile lies on the strip with its own pane (`strip`). -->
    <ComposerStack
      body={stackBody}
      {trayRides}
      mark={stackMark}
      {stack}
      {strip}
    />
  {/if}
</div>
