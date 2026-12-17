<script lang="ts" module>
  import { QUESTION_STANDING, questionAnswer } from "../question";

  /**
   * An answer (or a dismissal) given from inside a question's card: the
   * card leaves, and the next ask's card takes the focus as it mounts, so
   * the digits and Enter go on answering. Set only from a press inside the
   * card, never on a page's load.
   */
  let handOn = false;
  /** When the last such answer was given. */
  let handedAt = 0;
  /** How long an answer's hand-off waits for what takes the focus next. */
  const HAND_OFF_MS = 15_000;

  /**
   * The focus an answer from a card left with nowhere to go, taken by what
   * comes next instead of a card (a setup element's Review the draft): true
   * once, within {@link HAND_OFF_MS} of the answer, and only while it is
   * still nowhere: no question stands open anywhere on the page (a board
   * draws several at once) and nothing else has the focus.
   */
  export function takeHandOff(): boolean {
    const nowhere =
      !document.querySelector(QUESTION_STANDING) &&
      (document.activeElement === null ||
        document.activeElement === document.body);
    const fresh = handOn && nowhere && Date.now() - handedAt < HAND_OFF_MS;
    if (nowhere) {
      handOn = false;
    }
    return fresh;
  }
</script>

<script lang="ts">
  import { askedOn } from "@cawco/core/element-asks";
  import {
    optionName,
    questionsOf,
    RECOMMENDED_MARK,
  } from "@cawco/core/question";
  import type {
    PermissionResult,
    UserAnswers,
    UserQuestion,
  } from "@cawco/core/session-messages";
  import { askWords } from "@cawco/core/words/asks";
  import { decisionsWords } from "@cawco/core/words/decisions";
  import { elementAskWords } from "@cawco/core/words/element-asks";
  import { askerLine } from "@cawco/core/words/permission-lines";
  /**
   * The one human-in-the-loop surface, held in the composer's grown shape
   * (Composer, grown.ts): a permission gate (a measurably-symmetric Approve /
   * Deny pair, with scope-widening kept apart), a question (selectable
   * answers, and a line for an answer of the reader's own) or a browser ask
   * (Take over or Deny). Each settles its parked tool call by handing the
   * answer up, where it goes out as one tracked command whose stages this
   * card's wait line reads; a take-over settles it on the hub. A connect ask
   * is never one of these: it is a card in the transcript (ConnectCard).
   *
   * The composer draws the surface: this is what stands in it. Its title,
   * its body and its foot come up out of a slight blur one after the other
   * as the shape grows (`shown`), and sink back as it folds.
   */
  import { tick, untrack } from "svelte";
  import { connectionStore } from "#lib/cawco/hub/socket.svelte.js";
  import DiffView from "#lib/components/features/DiffView.svelte";
  import { AgentMark } from "#lib/components/ui/agent-mark/index.js";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Kbd } from "#lib/components/ui/kbd/index.js";
  import {
    OptionGroup,
    OptionGroupItem,
  } from "#lib/components/ui/option-group/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import {
    IconChevronDown,
    IconClose,
    IconInteract,
    IconShield,
    IconTick,
  } from "#lib/icons.js";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import {
    appearOnMount,
    dur,
    staggered,
  } from "#lib/platform/motion/curves.svelte.js";
  import { sessionProjectName } from "../home/home-state.svelte";
  import Markdown from "../Markdown.svelte";
  import MessageBody from "../MessageBody.svelte";
  import OriginText from "../OriginText.svelte";
  import PaneSaidOver from "../PaneSaidOver.svelte";
  import { paneSaid } from "../pane-said.svelte";
  import { suggestedRule } from "../permission-summary";
  import { putAway } from "../question/put-away.svelte";
  import { openArtifactIn } from "../reference-open.svelte";
  import { sessionAgentMark } from "../session-status";
  import { permissionAnswer } from "../stores/asks.svelte";
  import { boardStore, isStale } from "../stores/board.svelte";
  import { takeOverBrowser } from "../stores/browsers.svelte";
  import { commandRecord } from "../stores/ledger.svelte";
  import {
    type PendingPermission,
    sessionsStore,
  } from "../stores/sessions.svelte";
  import AskGrips from "./AskGrips.svelte";
  import AskSubject from "./AskSubject.svelte";
  import { askNeeds } from "./ask-needs.svelte";
  import { askSize as size } from "./ask-size.svelte";
  import { trimLeadingBlank } from "./present";
  import SetChangeTable from "./SetChangeTable.svelte";

  const primary = claimPrimary();

  let {
    request,
    pane = "",
    onanswer,
    asker = "the agent",
    place = null,
    shown = false,
    onminimize,
    ontaken,
    seated = null,
  }: {
    /** The conversation whose composer it grew in: what it says of its connection stands in the title (pane-said.svelte.ts). */
    pane?: string;
    /**
     * The card stands under the reply that asks it, in a pin's thread
     * (shaping tsk-521), which already says who asks: no title and no
     * padding of its own.
     */
    seated?: "thread" | null;
    /**
     * Folds the card down to its bar over the composer, answering nothing
     * (minimized-asks.svelte.ts). Given for a question, and for any ask from
     * another session; a card without it has no minimize control and no
     * swipe.
     */
    onminimize?: () => void;
    request: PendingPermission;
    /** Where this ask stands among the ones waiting ("2 of 3"); none when it is alone. */
    place?: { at: number; of: number } | null;
    /** Whether what stands in the shape is up: the shape has grown to hold it. */
    shown?: boolean;
    /** Who asks, as the conversation names its agent ("Caw" in a project's conversation). */
    asker?: string;
    /**
     * Submits this card's answer and hands back the id of the command it went
     * out as — what the wait line reads its stage from. `null` when nothing
     * could be submitted, which leaves the line saying only what the latch and
     * the socket already say.
     */
    onanswer: (result: PermissionResult) => string | null;
    /** A browser ask taken over: where the person goes to see the browser, when it is not here (Composer `ontaken`). */
    ontaken?: () => void;
  } = $props();

  /**
   * A browser ask (core `BrowserAskFrame`): Take over is `takeOverBrowser`,
   * the one take-over Needs you's row runs too; Deny answers the call,
   * with the person's own words from the field standing open under the
   * origin (`writeOther`, `ownEnter`): the ask is one question, its reason,
   * with no options of its own.
   */
  const browserAsk = $derived(request.browserAsk ?? null);
  /** What the hub refused the take-over with. */
  let takeRefused = $state<string | null>(null);

  async function takeOver(): Promise<void> {
    if (!(answerable && browserAsk)) {
      return;
    }
    pressed = "allow";
    takeRefused = null;
    taking = true;
    takeRefused = await takeOverBrowser(request.requestId, browserAsk);
    // Refused: the button is free again; taken, the ask leaves with it.
    taking = takeRefused === null;
    if (takeRefused === null) {
      ontaken?.();
    }
  }

  /** Deny, with the words the person wrote in the card's field, if any. */
  function denyBrowser(): void {
    if (!(answerable && browserAsk)) {
      return;
    }
    pressed = "deny";
    takeRefused = null;
    commandId = onanswer({
      behavior: "deny",
      message: (others[browserAsk.reason] ?? "").trim(),
    });
  }

  /** What the card is, as its title and a screen reader name it. */
  const cardLabel = $derived.by(() => {
    if (browserAsk) {
      return askWords.browserAskFrom(asker);
    }
    return questions
      ? askWords.questionFrom(asker)
      : askWords.permissionFrom(who);
  });

  /** Names each question's lede, which labels its option group. */
  const claimId = $props.id();
  const input = $derived(request.input);
  const questions = $derived(questionsOf(request.toolName, input));
  /**
   * A question an agent asked on elements of an artifact's screen
   * (`artifact_ask`): answered on that screen alone, where its element is
   * lit, so the card opens it there instead of offering its options.
   */
  const onScreen = $derived(askedOn(input.on));
  let opening = $state(false);
  async function openScreen(artifact: string) {
    opening = true;
    putAway.delete(artifact);
    try {
      await openArtifactIn(request.instanceId, artifact, { top: true });
    } finally {
      opening = false;
    }
  }
  /**
   * The questions an own-words field answers: a question card's, or a
   * browser ask's one, its reason, which Deny sends the field's words with.
   */
  const asked = $derived<UserQuestion[] | null>(
    questions ??
      (browserAsk
        ? [
            {
              question: browserAsk.reason,
              header: "",
              options: [],
              multiSelect: false,
            },
          ]
        : null)
  );
  const presentation = $derived(request.presentation);
  /** The field a plan's approval carries its plan in (ExitPlanMode's input). */
  const PLAN_FIELD = "plan";
  /** A plan put to the person before the work starts: its yes is to go ahead. */
  const planAsk = $derived(request.toolName === "ExitPlanMode");
  /**
   * Its changes are to one file, which the lede names: their diffs' heads
   * name none. Changes to several files each name their own.
   */
  const oneFile = $derived(
    new Set(presentation.changes.map((change) => change.path)).size === 1
  );
  /** The asking session's mark: its agent, playing what it is doing. */
  const askingMark = $derived(sessionAgentMark(request.instanceId));
  /** Who asks and where: "Caw · cockpit". */
  /** Who asks, its project named only where it is not the conversation's own. */
  const who = $derived(askerLine(presentation, sessionProjectName(pane)));

  /**
   * The command under the reason: one line until opened, so the sentence
   * leads. The disclosure is offered only when there is more than the line
   * shows: a second line, or a first line wider than the card.
   */
  // Open from the start when the session gave no reason: then the command is
  // all there is to read. The card is keyed by its ask, so this is per ask.
  const reasonless = $derived(
    !(
      typeof request.input.description === "string" &&
      request.input.description.trim()
    )
  );
  // It follows the ask while mounted; the reader's toggle holds until the
  // ask's own reason comes or goes (a boolean that stays put keeps it).
  let commandOpen = $derived(reasonless);
  let commandLine = $state<HTMLElement | null>(null);
  let commandClipped = $state(false);
  const command = $derived(presentation.command ?? null);
  $effect(() => {
    const node = commandLine;
    const whole = command;
    if (!(node && whole)) {
      commandClipped = false;
      return;
    }
    const measure = () => {
      commandClipped =
        whole.trim().includes("\n") || node.scrollWidth > node.clientWidth;
    };
    // Read now, and a change in the next frame (frameObserver): the line's
    // disclosure comes and goes on it.
    measure();
    const sizes = frameObserver(measure);
    sizes.observe(node);
    return () => sizes.disconnect();
  });
  /** The ask shows what it runs or changes, not its line alone. */
  const detailed = $derived(
    !!command ||
      presentation.changes.length > 0 ||
      !!presentation.setTables?.length ||
      presentation.fields.length > 0
  );
  const rule = $derived(
    request.suggestions ? suggestedRule(request.suggestions) : null
  );

  // The reader's selections, keyed by question text — the shape the tool reads.
  let answers = $state<UserAnswers>({});

  const isAnswered = (q: UserQuestion): boolean => {
    const value = answers[q.question];
    return Array.isArray(value) ? value.length > 0 : !!value;
  };

  /** Every multi-select branch reads one answer as a list, whatever shape it arrived in. */
  const asList = (value: string | string[] | undefined): string[] => {
    if (Array.isArray(value)) {
      return value;
    }
    return value ? [value] : [];
  };

  const allAnswered = $derived(!!questions && questions.every(isAnswered));
  const pressAnswers = $derived(
    questions?.length === 1 && !questions[0].multiSelect
  );

  /** The question being answered, the one the card shows: several in one ask are answered one at a time. */
  let current = $state(0);
  const last = $derived(current >= (questions?.length ?? 1) - 1);

  /**
   * A question's options are one kit option group (ui/option-group): one
   * tab stop, the arrows moving inside it, a click, Space or the option's
   * digit picking, Enter the foot's own press. A digit is heard only while
   * focus is in the group.
   *
   * "Other" is one of its group's options, under a value no option label
   * can be, so the arrows and its digit reach it too.
   */
  const OTHER = "\u0000other";

  /**
   * A question whose options say more than their labels, or that has more
   * than a row of chips holds, lists them instead: one full-width row per
   * option, its label over its description. Three or fewer bare labels stay
   * a row of chips.
   */
  // @limit asked: cawco:decision/4a2d30bd-1d73-4788-b9f1-1834866eeb2f/rows
  const listed = (q: UserQuestion): boolean =>
    q.options.length > 3 || q.options.some((o) => !!o.description?.trim());

  /**
   * Focus to the question's tab stop: the option it last left from, or its
   * first; for a question with no options, its open field.
   */
  async function focusQuestion(): Promise<void> {
    await tick();
    const stop = card?.querySelector<HTMLElement>(QUESTION_STANDING);
    (stop?.matches("[data-open-answer]")
      ? stop
      : stop?.querySelector<HTMLElement>('[tabindex="0"]')
    )?.focus();
  }

  // The ask before this one was answered from its card: this one takes the focus.
  $effect(() => {
    if (untrack(() => handOn && questions)) {
      handOn = false;
      focusQuestion();
    }
  });

  // A question with no options is answered in its field alone: once the
  // card stands, the keys go to it, so the person just types. Only while
  // nothing else holds them (the composer's own field lets go of them as
  // it grows into the card), and only when it is the first question.
  $effect(() => {
    if (!(shown && questions?.[0]?.options.length === 0)) {
      return;
    }
    untrack(() => {
      const active = document.activeElement;
      if (active === null || active === document.body) {
        focusQuestion();
      }
    });
  });

  // Answered from inside and gone with no card after it: the focus goes to
  // the next step standing on the page (`data-hand-off`, a setup element's
  // Review the draft), once a next card has had its moment to take it.
  $effect(() => () => {
    setTimeout(() => {
      const next = document.querySelector<HTMLElement>(
        "[data-hand-off] button"
      );
      if (handOn && next && !document.querySelector(QUESTION_STANDING)) {
        handOn = false;
        next.focus();
      }
    }, dur("--duration-slow"));
  });

  /**
   * The card turns to question `index`, the keys with it when they are in
   * the card. Own words already written for it stand open in their field.
   */
  function turnTo(index: number): void {
    const q = questions?.[index];
    if (!q) {
      return;
    }
    const keys = !!card?.contains(document.activeElement);
    turns += 1;
    body?.scrollTo({ top: 0 });
    current = index;
    otherAt = q.options.length > 0 && otherPicked(q) ? index : null;
    if (keys) {
      focusQuestion();
    }
  }

  /** On from a question answered: to the next, or the card's answer from the last (one left unanswered on the way comes up instead). */
  function goOn(): void {
    const q = questions?.[current];
    if (!(answerable && q && isAnswered(q))) {
      return;
    }
    if (!last) {
      turnTo(current + 1);
    } else if (allAnswered) {
      submitQuestion();
    } else {
      turnTo((questions ?? []).findIndex((one) => !isAnswered(one)));
    }
  }

  /** The options a question's chips show pressed, with Other while it holds the answer or its field is open. */
  function pressedOf(q: UserQuestion, index: number): string[] {
    const chosen = asList(answers[q.question]).filter((l) =>
      q.options.some((o) => o.label === l)
    );
    return otherPicked(q) || otherAt === index ? [...chosen, OTHER] : chosen;
  }

  /**
   * A single answer, picked. Pressing the chosen option keeps it (the
   * group never toggles a pick off); a mis-pick is undone by picking
   * another.
   */
  function setSingle(index: number, label: string): void {
    const q = questions?.[index];
    if (!(q && answerable && label)) {
      return;
    }
    answers = { ...answers, [q.question]: label };
    // A picked option is the answer: the field's own goes back to waiting.
    if (otherAt === index) {
      otherAt = null;
    }
    // Seated, one question with one pick: the press is the answer.
    if (pressAnswers) {
      submitQuestion();
      return;
    }
    if (!last) {
      turnTo(index + 1);
    }
  }

  /** A multi-select's options, as its group holds them; the reader's own words stay among them. */
  function setMulti(index: number, labels: string[]): void {
    const q = questions?.[index];
    if (!(q && answerable)) {
      return;
    }
    const own = otherPicked(q) ? [others[q.question].trim()] : [];
    answers = {
      ...answers,
      [q.question]: [...labels.filter((l) => l !== OTHER), ...own],
    };
  }

  /** "Other" opens its field instead of being picked: its answer is what is written there. */
  function pressOther(event: MouseEvent, index: number): void {
    event.preventDefault();
    openOther(index);
  }

  const isSelected = (question: string, label: string): boolean => {
    const value = answers[question];
    return Array.isArray(value) ? value.includes(label) : value === label;
  };

  /**
   * An answer of the reader's own, written in a field under the question's
   * choices. It answers the question it was opened for (`otherAt`); what was written
   * for each question is kept, so going back to it finds it there.
   */
  let otherAt = $state<number | null>(null);
  let others = $state<Record<string, string>>({});
  let otherField = $state<HTMLInputElement | null>(null);

  /** Whether a question's answer is the reader's own words. */
  const otherPicked = (q: UserQuestion): boolean => {
    const own = others[q.question]?.trim();
    return !!own && isSelected(q.question, own);
  };

  /** The field's words become a question's answer, in place of what they were before. */
  function writeOther(q: UserQuestion | undefined, text: string): void {
    if (!q) {
      return;
    }
    const was = others[q.question]?.trim() ?? "";
    const own = text.trim();
    others = { ...others, [q.question]: text };
    if (!q.multiSelect) {
      answers = { ...answers, [q.question]: own };
      return;
    }
    const list = asList(answers[q.question]).filter((l) => l !== was);
    answers = { ...answers, [q.question]: own ? [...list, own] : list };
  }

  /** "Other": the field's line opens for this question's own answer. */
  async function openOther(index: number): Promise<void> {
    const q = asked?.[index];
    if (!(q && answerable)) {
      return;
    }
    otherAt = index;
    // Back to words already written: they are the answer again.
    writeOther(q, others[q.question] ?? "");
    await tick();
    otherField?.focus();
  }

  /**
   * The keys the field's line answers: Enter is the foot's press (on to the
   * next question, or the card's answer), Esc puts it down and hands focus
   * back to its question's chips. Shift+Tab out of it reaches those chips on
   * its own: they are the tab stop before it.
   */
  function otherKey(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      focusQuestion();
      otherAt = null;
      return;
    }
    ownEnter(event);
  }

  /**
   * Enter in a field of the reader's own words: the foot's press. A question
   * with no options keys its open field with this alone: it has no choices
   * for Esc to hand the focus back to.
   */
  function ownEnter(event: KeyboardEvent): void {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    // A browser ask's line goes with its Deny.
    if (browserAsk) {
      denyBrowser();
      return;
    }
    goOn();
  }

  // A permission blocks the turn that asked it, so its answer must land exactly
  // once and only when it can reach the daemon that asked. An answer that is
  // out (`out`) latches the card from the instant it is pressed — a
  // double-tap, or an Enter after a click, cannot answer twice — and every
  // path refuses while the hub is unreachable, or the session's machine is
  // (its row reads `unknown`, as NeedsCard holds a stale ask): the answer
  // would resolve into nothing and leave the turn wedged, so the card waits,
  // and is live again the moment the machine is. The pressed button pends
  // (the kit's pending: spinner, its label morphing to what it is doing)
  // while its peers dim, until the gate leaves. Refused, the latch lets go:
  // the pressed button is marked failed, the reason sits under the buttons,
  // and every answer can be pressed again (a proposal the hub can no longer
  // apply is still denied from here).
  type Choice = "allow" | "deny" | "always" | "answer";
  /** The last button pressed, for its pending and failed marks. */
  let pressed = $state<Choice | null>(null);
  /** A take-over on its way (`takeOverBrowser`), which goes out as no command. */
  let taking = $state(false);
  const row = $derived(boardStore.instanceIndex.byId.get(request.instanceId));
  /** The session's machine is offline: the ask stands, its answer waits. */
  const offline = $derived(row ? isStale(row) : false);
  /** An answer can reach the daemon that asked: the hub is live, and its machine. */
  const reachable = $derived(connectionStore.hub === "connected" && !offline);

  /**
   * The command this card's answer went out as. The card reads its OWN id
   * rather than the newest permission answer on the session: several cards can
   * be parked at once and they all answer in the same kind, so the newest one
   * belongs to whichever card was clicked last, not to this one.
   */
  let commandId = $state<string | null>(null);
  const record = $derived(commandId ? commandRecord(commandId) : null);
  /** What the answer was refused with, once the tracker has called it off. */
  const refused = $derived.by(() => {
    if (record?.stage !== "failed") {
      return null;
    }
    return record.reason
      ? `Couldn't send that answer. ${record.reason}`
      : "Couldn't send that answer.";
  });
  /**
   * An answer is out: a take-over on its way, or the command pressed and
   * neither refused nor let go by the ledger. A refused answer frees the
   * card; one taken leaves it with the ask.
   */
  const out = $derived(
    taking || (pressed !== null && record !== null && record.stage !== "failed")
  );
  const answerable = $derived(!out && reachable);
  /**
   * The wait line under the answer stands (`wait`): a refusal. An answer
   * that cannot reach the machine yet waits with its buttons, the
   * connection said in the title (pane-said.svelte.ts).
   */
  const waiting = $derived((takeRefused ?? refused) !== null);

  function answer(kind: "allow" | "deny" | "always"): void {
    if (!answerable) {
      return;
    }
    pressed = kind;
    commandId = onanswer(permissionAnswer(request, kind));
  }

  /** A button's part in the answer: pending while its answer is out, and the rest dimmed. */
  const pendingOf = (choice: Choice): boolean => out && pressed === choice;
  const failedOf = (choice: Choice): boolean =>
    !out && pressed === choice && refused !== null;
  const disabledOf = (choice: Choice): boolean =>
    out ? !pendingOf(choice) : !reachable;

  let card = $state<HTMLElement | null>(null);
  let body = $state<HTMLElement | null>(null);
  /** What is read before the answer (a question's context, a permission's command and change, a browser ask's reason): it gives way first, and scrolls by itself. */
  let read = $state<HTMLElement | null>(null);
  /** The question with its every answer, which stands beside what is read on a desk (theme.css `ask-columns`). */
  let answerPart = $state<HTMLElement | null>(null);
  /** The card's foot, under the answer. */
  let foot = $state<HTMLElement | null>(null);
  const needs = askNeeds(
    () =>
      card && body && !seated
        ? { card, body, read, answer: answerPart, foot }
        : null,
    // The question it shows, its own-words field, the line under its buttons, the command opened whole.
    () => [current, otherAt, waiting, commandOpen]
  );
  // How the person sized the card on a desk, kept on this device (AskGrips).
  $effect(() => {
    size.load();
  });
  /**
   * The card's inline inset, on each of its parts (its title, its body and
   * its foot) rather than on the card, so a body that scrolls clips at the
   * card's edge and the lifted rows in it draw their whole edge inside that
   * inset. Seated in a thread, the thread's own pad is the inset (and the
   * body does not scroll, `bodyScroll`).
   */
  const partInset = $derived(seated ? "" : "px-inset");
  /**
   * The body scrolls in the grown card alone, where its answer needs more
   * than the card's room (what is read gives way first), its edges fading
   * only where there is more to scroll to (the kit's `kit-edge-fade-block`);
   * seated in a thread it is as tall as it says, so it clips nothing and its
   * rows draw their whole edge on the thread's keyline.
   */
  const bodyScroll = $derived(
    seated ? "" : "overflow-y-auto overscroll-contain kit-edge-fade-block"
  );
  /**
   * What is read before the answer, over it and whole where the card has
   * the room, else scrolling in what the answer leaves, never under three
   * lines. It runs to the card's edges and pads back to the inset, so a
   * well's edge and a control's touch area in it stand inside its clip;
   * seated, nothing is capped.
   */
  const readScroll = $derived(
    seated
      ? ""
      : "-mx-inset px-inset flex-initial! min-h-ask-read overflow-y-auto overscroll-contain kit-edge-fade-block"
  );
  /**
   * The foot: one row of the card's answers on the card's inset, its two
   * ends the row's (a grant and a refusal apart, JOURNEY §Triage), wrapping
   * a wait line or a standing grant onto a line of its own (`basis-full`)
   * the row's gap under or over them. The body's foot (`bodyFoot`) stands
   * it off the body, and its own padding, the same step, ends the card.
   */
  const footRow = $derived([
    partInset,
    "flex flex-none flex-wrap items-center justify-between gap-x-groups gap-y-items",
    seated ? "pt-items" : "pb-groups",
  ]);
  /**
   * The body's room above and below what it holds, inside its scroller, so
   * the first and last rows' rings and lifts draw whole in its clip: over
   * it, a group's room under the title; under it the same, the room the foot
   * stands off it by, or the card's padding when it ends on its body. Seated in a thread, nothing
   * clips and the title's own margin stands it off.
   */
  const bodyFoot = $derived(seated ? "" : "pt-groups scroll-foot-groups");

  /** A question the card turned to fades up where the last one stood; the card's first comes up with the card. */
  let turns = 0;
  const turned = appearOnMount({
    when: () => turns > 0,
    motion: { over: "--duration-fast" },
    reduced: { over: "--duration-fast" },
  });

  function submitQuestion(): void {
    if (!(answerable && allAnswered)) {
      return;
    }
    pressed = "answer";
    handOn = !!card?.contains(document.activeElement);
    handedAt = Date.now();
    commandId = onanswer(questionAnswer(input, answers));
  }

  /**
   * A swipe down on a question's card minimizes it, as its chevron does. It
   * is read off the touch's start and end, not tracked: the body scrolls
   * under the finger, so a touch that starts in the body counts only when
   * the body is at its top, where a downward pull has nothing to scroll.
   * The title and the foot always count. Mostly downward, and far enough to
   * be meant: a tap on a chip, or a scroll, never minimizes.
   */
  const SWIPE = 56;
  const SWIPE_SLOPE = 0.7;
  let swipe: { x: number; y: number } | null = null;

  function swipeStart(event: TouchEvent): void {
    swipe = null;
    if (!onminimize || event.touches.length !== 1) {
      return;
    }
    // A pull inside a scroller not at its top (the body, or what is
    // read in it) scrolls it.
    const target = event.target instanceof Element ? event.target : null;
    const scrolled = [
      target?.closest('[data-slot="context"], [data-slot="read"]'),
      target?.closest('[data-slot="body"]'),
    ].some((scroller) => !!scroller && scroller.scrollTop > 0);
    if (scrolled) {
      return;
    }
    const [touch] = event.touches;
    swipe = { x: touch.clientX, y: touch.clientY };
  }

  function swipeEnd(event: TouchEvent): void {
    const start = swipe;
    swipe = null;
    const [touch] = event.changedTouches;
    if (!(start && touch && onminimize)) {
      return;
    }
    const down = touch.clientY - start.y;
    const across = Math.abs(touch.clientX - start.x);
    if (down >= SWIPE && across <= down * SWIPE_SLOPE) {
      onminimize();
    }
  }
</script>

<!-- Under the buttons, one line when the hub refused the answer sent and
     said why. A live region, so the refusal is heard. -->
{#snippet wait()}
  {#if takeRefused ?? refused}
    <p
      data-wait
      data-slot="refused"
      class="basis-full type-meta text-danger"
      role="status"
    >
      {takeRefused ?? refused}
    </p>
  {/if}
{/snippet}

<!-- The title: what asks, and who, with where it stands among the asks
     waiting when there are several ("2 of 3"): they come one at a time.
     The title, the body and the foot come up with the shape one after the
     other, out of a 4px blur as they fade and rise, and sink back
     together as it folds, each a stagger after the one before (`--part`);
     the delay outranks the shorthand, which resets it. Tested in iOS 27.2
     Safari on 2026-10-23 with a ~1,000-character Bash command's card
     (probe-kit ios-safari-motion, long-ask): the page answered a script
     within 18ms throughout, and each part's filter read 4px, then part way
     (2.01px, 0.39px), then none. -->
{#snippet title(text: string)}
  <h2
    data-ask-title
    class={[
      partInset,
      seated ? "mb-items" : "pt-inset",
      "mark-line flex items-center gap-inside type-label text-tx opacity-0 blur-(length:--spacing) transition-fade-blur motion-safe:translate-y-2 group-data-prompt-shown/hitl:opacity-100 group-data-prompt-shown/hitl:translate-none group-data-prompt-shown/hitl:filter-none motion-safe:transition-fade-slide-blur group-data-prompt-shown/hitl:delay-(--part-delay)",
    ]}
    style:--part-delay={staggered(0)}
  >
    <!-- The asking session's own mark, as every session is drawn: the
         title's words say what kind of ask it is. -->
    {#snippet head()}
      <AgentMark
        agent={askingMark.agent ?? ""}
        class="flex-none"
        data-slot="glyph"
        size="dot"
        state={askingMark.state}
      />
      <span
        data-slot="title"
        class="min-w-0 shrink-100 overflow-clip text-ellipsis whitespace-nowrap"
        >{text}</span
      >
    {/snippet}
    <!-- What the conversation says of its connection stands in the ask's
         title, where the reader acts (pane-said.svelte.ts). -->
    <span class="min-w-0 shrink-100" data-box>
      <PaneSaidOver said={paneSaid(sessionsStore.session(pane) ?? undefined)}>
        <span class="flex min-w-0 items-center mark-inside">
          {@render head()}
        </span>
      </PaneSaidOver>
    </span>
    {#if place && place.of > 1}
      <Badge
        data-num
        class="peer/place flex-none ms-auto"
        data-box
        figures="tabular">{place.at} of {place.of}</Badge
      >
    {/if}
    {#if onminimize}
      <!-- Folds the card to its bar over the composer; answers nothing. It
           ends the title row, in the title's muted ink, and keeps the row's
           own height (its 24px box overhangs the label line). -->
      <Button
        data-box
        aria-label="Minimize question"
        class="hitbox pointer-coarse:hitbox:touch-area flex-none -my-inside ms-auto"
        margin="beside-num"
        tone="muted"
        onclick={onminimize}
        size="icon-xs"
        title="Minimize"
        variant="ghost"
      >
        <IconChevronDown />
      </Button>
    {/if}
  </h2>
{/snippet}

<!-- The grown shape is the surface (Composer draws it): the card is what
     stands in it, its title on top, its foot on the pill's top edge, and a
     long ask scrolls between the two. As tall as the room over the pill
     allows, and at most 40% of the composer's column or what its answer
     needs, up to 60% (`max-h-ask-room`). A question with context, on a
     desk, stands in two columns: its context beside the question and its
     every answer (`ask-columns`). -->
<section
  data-prompt-shown={shown || undefined}
  data-reads={(questions && !!questions[current]?.context?.trim()) || undefined}
  data-slot="hitl"
  aria-label={cardLabel}
  class={[
    "group/hitl relative flex flex-col",
    seated ? "pt-items" : "max-h-ask-room ask-columns",
  ]}
  style:--ask-answer={needs.answer}
  style:--ask-read={needs.read}
  style:--ask-floor={needs.floor > 0 ? `${needs.floor}px` : undefined}
  style:--ask-h={size.height === null ? undefined : `${size.height}px`}
  style:--ask-read-share={size.read ?? undefined}
  ontouchcancel={() => {
    swipe = null;
  }}
  ontouchend={swipeEnd}
  ontouchstart={swipeStart}
  bind:this={card}
>
  {#if browserAsk}
    {@render title(cardLabel)}
    <!-- What the agent needs the person for, as a question's text, and the
         page's origin in code type: the person checks where they will be
         typing before they take over. -->
    <div
      data-slot="body"
      class={[
        partInset,
        bodyScroll,
        bodyFoot,
        "relative flex flex-auto flex-col *:flex-none min-h-0 min-w-0 opacity-0 blur-(length:--spacing) transition-fade-blur motion-safe:translate-y-2 group-data-prompt-shown/hitl:opacity-100 group-data-prompt-shown/hitl:translate-none group-data-prompt-shown/hitl:filter-none motion-safe:transition-fade-slide-blur group-data-prompt-shown/hitl:delay-(--part-delay)",
      ]}
      bind:this={body}
      style:--part-delay={staggered(1)}
    >
      <div bind:this={read} data-slot="read" class={["min-w-0", readScroll]}>
        <p
          data-slot="lede"
          class="type-body text-tx max-w-measure wrap-anywhere text-pretty"
        >
          {browserAsk.reason}
        </p>
      </div>
      <p data-slot="browser-meta" class="mt-items min-w-0 type-meta text-tx-2">
        <!-- Broken only after its dots, never inside a label. -->
        <code
          data-slot="browser-origin"
          class="min-w-0 type-code text-tx break-words"
          ><OriginText origin={browserAsk.origin} /></code
        >
      </p>
      <!-- The person's own words for the agent, open under the origin:
           Deny sends them with the refusal. -->
      <Input
        data-other
        aria-label={askWords.yourAnswerTo(browserAsk.reason)}
        class="mt-items"
        disabled={!answerable}
        oninput={(event) => writeOther(asked?.[0], event.currentTarget.value)}
        onkeydown={ownEnter}
        placeholder={askWords.noteFor(asker)}
        value={others[browserAsk.reason] ?? ""}
      />
      <!-- What the answer reaches, before the person commits to it: the
           permission card's own line for that. -->
      <p data-slot="detail" class="mt-items type-body text-tx-2">
        {askWords.browserHeld}
      </p>
    </div>
    <div
      data-slot="foot"
      class={[
        footRow,
        "opacity-0 blur-(length:--spacing) transition-fade-blur motion-safe:translate-y-2 group-data-prompt-shown/hitl:opacity-100 group-data-prompt-shown/hitl:translate-none group-data-prompt-shown/hitl:filter-none motion-safe:transition-fade-slide-blur group-data-prompt-shown/hitl:delay-(--part-delay)",
      ]}
      style:--part-delay={staggered(2)}
    >
      <!-- A refusal stands over the pair: the card grows upward from the
           composer's pill, so nothing under the thumb moves as it appears. -->
      {@render wait()}
      <!-- The gate's two answers in the kit's button roles: Take over is
           the card's primary, Deny the neutral, at the row's two ends; no
           third control between them. -->
      <Button
        hit="always"
        class="flex-none"
        fit="prompt"
        width="shrink"
        data-browser-take
        disabled={disabledOf("allow")}
        failed={takeRefused !== null}
        icon={IconInteract}
        label={askWords.takeOver}
        onclick={takeOver}
        pending={pendingOf("allow")}
        pendingLabel="Taking over…"
        size="sm"
        {primary}
      />
      <Button
        hit="always"
        class="flex-none"
        fit="prompt"
        width="shrink"
        data-browser-deny
        disabled={disabledOf("deny")}
        failed={failedOf("deny")}
        icon={IconClose}
        label="Deny"
        onclick={denyBrowser}
        pending={pendingOf("deny")}
        pendingLabel="Denying…"
        size="sm"
        variant="neutral"
      />
    </div>
  {:else if questions}
    {#if !seated}
      {@render title(`Question from ${asker}`)}
    {/if}
    <!-- Every box sizes to the card: the body, and what stands in it, may
         shrink below its words' longest run, which then wraps
         (`overflow-wrap` on the lede and the labels) rather than pushing
         past the card. -->
    <!-- Under a finger its padding holds the last row's touch areas
         (the hitbox area's reach past a 30px chip), which otherwise ran a pixel
         past the box and drew a scrollbar beside the options; in the grown
         card a step more than its foot, so the last option's 44px area and
         Answer's never meet (DESIGN.md, The 44 Touch Rule). -->
    <div
      data-slot="body"
      data-ask-body
      class={[
        partInset,
        bodyScroll,
        bodyFoot,
        seated && "coarse:scroll-foot-hit-reach",
        "relative flex flex-auto flex-col *:flex-none min-h-0 min-w-0 opacity-0 blur-(length:--spacing) transition-fade-blur motion-safe:translate-y-2 group-data-prompt-shown/hitl:opacity-100 group-data-prompt-shown/hitl:translate-none group-data-prompt-shown/hitl:filter-none motion-safe:transition-fade-slide-blur group-data-prompt-shown/hitl:delay-(--part-delay)",
      ]}
      bind:this={body}
      style:--part-delay={staggered(1)}
    >
      <!-- Several questions are answered one at a time, each with its own
           context: a pick brings up the next, Back the one before. -->
      {#key current}
        {@const q = questions[current]}
        {#if q.context?.trim()}
          <!-- What the person needs to answer, over the question it is for,
               in the transcript's own words (MessageBody). It gives way
               first: long, it scrolls in what the question and its options
               leave of the card (`readScroll`); on a desk it stands beside
               them, over the card's whole height (`ask-columns`). -->
          <div
            bind:this={read}
            data-ask-read
            data-slot="context"
            class={["min-w-0", readScroll]}
            {@attach turned}
          >
            <MessageBody source={q.context} />
          </div>
        {/if}
      {/key}
      <div
        bind:this={answerPart}
        data-ask-answer
        class={["min-w-0", questions[current]?.context?.trim() && "mt-items"]}
      >
        {#key current}
          {@const qi = current}
          {@const q = questions[qi]}
          {@const own = q.options.length}
          {@const list = listed(q)}
          <div
            class="flex min-w-0 items-baseline justify-between gap-items"
            {@attach turned}
          >
            <p
              data-slot="lede"
              class="min-w-0 type-body text-tx max-w-measure wrap-anywhere text-pretty"
              id="{claimId}-q{qi}"
            >
              {q.question}
            </p>
            {#if questions.length > 1}
              <span
                class="flex-none type-meta text-tx-2 tabular-nums"
                data-slot="question-count"
                >{elementAskWords.count(qi + 1, questions.length)}</span
              >
            {/if}
          </div>
          <!-- An option's words and keycap: in a list, the label and the
             description under it on the row's text keyline, and the keycap
             at the row's end on the label's first line (the option row's
             `option-end`); in a chip row the same order, the keycap ending
             the chip as the second of its marks (`mark-icon`), so it stands
             on the label's first line as the chip's leading pick mark does,
             the chip's even room from the words on both sides of each. An
             option's label shrinks with its chip and wraps inside it. Under
             a finger there is no key to press, so no keycap: the words take
             the row. -->
          {#snippet face(digit: number, label: string, description?: string)}
            <!-- An option the agent marks "(Recommended)" (Claude Code's
               convention, in the label it answers with) shows the kit's
               Recommended badge after its name instead; its answer is the
               label as it came. -->
            {@const recommended = RECOMMENDED_MARK.test(label)}
            {@const name = optionName(label)}
            {#if list}
              <span class="block min-w-0"
                ><span
                  data-slot="opt-label"
                  class="flex min-w-0 flex-wrap items-baseline gap-x-items wrap-anywhere text-pretty"
                  ><span class="min-w-0">{name}</span>{#if recommended}<Badge
                      variant="brand"
                      ><span>{decisionsWords.recommended}</span></Badge
                    >{/if}</span
                >{#if description}<span
                    data-slot="opt-desc"
                    class="block type-meta text-tx-2 wrap-anywhere text-pretty"
                    >{description}</span
                  >{/if}</span
              ><span class="mark-cell coarse:hidden" data-slot="option-end"
                ><Kbd data-box look="keycap" reach="keyboard">{digit}</Kbd
                ></span
              >
            {:else}
              <span
                data-slot="opt-label"
                class="min-w-0 wrap-anywhere text-pretty">{name}</span
              >{#if recommended}<Badge variant="brand"
                  ><span>{decisionsWords.recommended}</span></Badge
                >{/if}<span class="mark-icon coarse:hidden" data-box
                ><Kbd data-box look="keycap">{digit}</Kbd></span
              >
            {/if}
          {/snippet}
          {#if onScreen}
            <!-- Answered on the screen it asks about (below). -->
          {:else if own === 0}
            <!-- A question with no options: its answer is the reader's own
               words, so the field "Other" opens stands open in the
               options' place, the question's one tab stop. -->
            <Input
              data-open-answer
              aria-label={askWords.yourAnswerTo(q.question)}
              class="mt-items"
              disabled={!answerable}
              oninput={(event) => writeOther(q, event.currentTarget.value)}
              onkeydown={ownEnter}
              placeholder={askWords.yourAnswer}
              value={others[q.question] ?? ""}
            />
          {:else}
            <!-- The question's one tab stop. The options are the
             kit's option group (ui/option-group: a row of option chips, or
             in the list form one full-width row per option: its mark in the
             lead column, the words in the rest, which may shrink to nothing
             and wrap, and the keycap's cell at the row's end on the label's
             first line). The chips stand
             flush in a scroller that clips (the body), so each option's
             ring sits on its own border box (The One Ring Rule), as the
             kit's option draws it. The card only sets where it sits. -->
            <OptionGroup
              aria-labelledby="{claimId}-q{qi}"
              class="mt-items"
              layout={list ? "list" : "chips"}
              multiple={q.multiSelect}
              onenter={goOn}
              {@attach turned}
              bind:value={
                () => pressedOf(q, qi),
                (labels) =>
                  q.multiSelect
                    ? setMulti(qi, labels)
                    : setSingle(qi, labels.find((l) => l !== OTHER) ?? "")
              }
            >
              {#each q.options as opt, i (opt.label)}
                <OptionGroupItem
                  digit={i < 9 ? i + 1 : undefined}
                  value={opt.label}
                >
                  {@render face(i + 1, opt.label, opt.description?.trim())}
                </OptionGroupItem>
              {/each}
              <!-- The reader's own answer, written in the field it opens. -->
              {#if own < 9}
                <OptionGroupItem
                  digit={own + 1}
                  onclick={(event) => pressOther(event, qi)}
                  value={OTHER}
                >
                  {@render face(own + 1, "Other")}
                </OptionGroupItem>
              {/if}
            </OptionGroup>
            {#if otherAt === qi}
              <!-- The reader's own answer, a field under the choices it stands
               in for, before the card's actions: the kit's field, on the
               step under the choices. -->
              <Input
                data-other
                aria-label={askWords.yourAnswerTo(q.question)}
                class="mt-items"
                disabled={!answerable}
                oninput={(event) => writeOther(q, event.currentTarget.value)}
                onkeydown={otherKey}
                placeholder={askWords.yourAnswer}
                value={others[q.question] ?? ""}
                bind:ref={otherField}
              />
            {/if}
          {/if}
        {/key}
        {#if onScreen}
          <Button
            class="mt-items self-start"
            label={elementAskWords.answerOnScreen}
            onclick={() => openScreen(onScreen.artifact)}
            pending={opening}
            size="sm"
            {primary}
          />
        {/if}
        <!-- Whether work waits on the answer: what is paused until it, or
           what the agent went ahead with meanwhile (core
           permission-presentation.ts `stanceOf`, the words the push
           carries), once for the whole ask, in the permission card's
           detail style. -->
        {#if presentation.detail}
          <p
            data-slot="detail"
            class="mt-items type-body text-tx-2 whitespace-pre-line wrap-anywhere text-pretty"
          >
            {presentation.detail}
          </p>
        {/if}
      </div>
    </div>
    <!-- The answer row, only when it holds something: a card the press
         answers ends on its options, the card's padding under them. Under a
         finger the body's foot (`--hit-reach`) and the row's step keep the
         last option's 44px area clear of Answer's (DESIGN.md, The 44 Touch
         Rule). -->
    {#if !pressAnswers || waiting}
      <div
        data-slot="foot"
        data-ask-foot
        class={[
          footRow,
          "opacity-0 blur-(length:--spacing) transition-fade-blur motion-safe:translate-y-2 group-data-prompt-shown/hitl:opacity-100 group-data-prompt-shown/hitl:translate-none group-data-prompt-shown/hitl:filter-none motion-safe:transition-fade-slide-blur group-data-prompt-shown/hitl:delay-(--part-delay)",
        ]}
        bind:this={foot}
        style:--part-delay={staggered(2)}
      >
        {#if !(pressAnswers || onScreen)}
          <!-- Several questions or picks: the one act goes on to the next,
               and sends them all from the last. -->
          <Button
            {primary}
            fit="prompt-wide"
            disabled={disabledOf("answer") ||
              !(out || isAnswered(questions[current]))}
            failed={failedOf("answer")}
            label={last ? "Answer" : askWords.nextQuestion}
            onclick={goOn}
            pending={pendingOf("answer")}
            pendingLabel="Answering…"
            size="sm"
          />
          {#if current > 0}
            <Button
              disabled={out}
              label={askWords.previousQuestion}
              onclick={() => turnTo(current - 1)}
              size="sm"
              variant="neutral"
            />
          {/if}
        {/if}
        {@render wait()}
      </div>
    {/if}
    {#if !seated}
      <AskGrips {card} floor={needs.floor} {read} />
    {/if}
  {:else}
    {@render title(who)}
    <!-- What will happen and why, then the command or the change itself: a
         grant is made on what runs, never on a sentence about it alone. The
         words are the hub's (core permission-presentation.ts), the same on
         iOS; secrets in the fields are already hidden. The card's inline
         inset is the scroller's own padding (`partInset`), so the wells'
         edges and the command chevron's 44px area stand inside its clip. -->
    <div
      data-slot="body"
      class={[
        partInset,
        bodyScroll,
        bodyFoot,
        "relative flex flex-auto flex-col *:flex-none min-h-0 min-w-0 opacity-0 blur-(length:--spacing) transition-fade-blur motion-safe:translate-y-2 group-data-prompt-shown/hitl:opacity-100 group-data-prompt-shown/hitl:translate-none group-data-prompt-shown/hitl:filter-none motion-safe:transition-fade-slide-blur group-data-prompt-shown/hitl:delay-(--part-delay)",
      ]}
      bind:this={body}
      style:--part-delay={staggered(1)}
    >
      <!-- What will happen, in the title's weight: the line the grant is
           made on. What it acts on, where it is one thing (a page, a file,
           a search, another server's tool), stands as its reference after
           the verb (AskSubject). -->
      <p
        data-slot="lede"
        class="type-label text-tx max-w-measure wrap-anywhere text-pretty"
      >
        {#if presentation.subject}{#if presentation.subject.kind !== "tool"}{presentation
              .subject.verb}{" "}{/if}<AskSubject
            {input}
            subject={presentation.subject}
            toolName={request.toolName}
          />{:else}{presentation.summary}{/if}
      </p>
      <!-- How much it changes and where, under it. -->
      {#if presentation.detail}
        <p
          data-slot="detail"
          class="mt-inside type-body text-tx-2 whitespace-pre-line"
        >
          {presentation.detail}
        </p>
      {/if}
      <!-- What it runs or changes, under the line that says so: the line
           and the answers stay, and this scrolls between them. -->
      {#if detailed}
        <div
          bind:this={read}
          data-slot="read"
          class={[
            "mt-items flex min-w-0 flex-col gap-items *:flex-none",
            readScroll,
          ]}
        >
          <!-- The command under the reason, in the kit's code well, sunk a step
           into the card as every command and code block is: one line, cut
           with an ellipsis, until its chevron, inside the well, opens it
           whole. -->
          {#if command}
            <div
              class={wellVariants({
                look: "code",
                pad: "line",
                class: "group/cmd flex items-start gap-items",
              })}
              data-open={commandOpen || undefined}
            >
              <code
                data-slot="cmd-text"
                class="flex-auto min-w-0 type-code text-tx-2 overflow-hidden text-ellipsis whitespace-pre group-data-open/cmd:text-tx group-data-open/cmd:whitespace-pre-wrap group-data-open/cmd:wrap-anywhere"
                bind:this={commandLine}
                >{commandOpen ? command : command.trim().split("\n")[0]}</code
              >
              {#if commandOpen || commandClipped}
                <Button
                  data-cmd-toggle
                  aria-expanded={commandOpen}
                  aria-label={commandOpen
                    ? askWords.commandOnOneLine
                    : askWords.wholeCommand}
                  class="hitbox pointer-coarse:hitbox:touch-area flex-none -my-inside"
                  tone="muted"
                  onclick={() => {
                    commandOpen = !commandOpen;
                  }}
                  size="icon-xs"
                  title={commandOpen ? "Show less" : askWords.wholeCommand}
                  variant="ghost"
                >
                  <IconChevronDown
                    class="motion-safe:transition-[rotate] motion-safe:duration-(--duration-fast) motion-safe:ease-drawer group-data-open/cmd:rotate-180"
                  />
                </Button>
              {/if}
            </div>
          {/if}
          <!-- The change itself, open and whole. -->
          {#if presentation.changes.length > 0}
            <div class="flex flex-col gap-items">
              {#each presentation.changes as change, i (i)}
                {@const sides = trimLeadingBlank(change.before, change.after)}
                <DiffView
                  cap="none"
                  filePath={change.path}
                  named={!oneFile}
                  newContent={sides.after}
                  oldContent={sides.before}
                />
              {/each}
            </div>
          {/if}
          <!-- What joins a starting set and what leaves it: the count's rows
           as tables, the hub's, never an agent's text (SetChangeTable). -->
          {#if presentation.setTables && presentation.setTables.length > 0}
            <div class="flex flex-col gap-items">
              {#each presentation.setTables as table (table.change)}
                <SetChangeTable
                  alone={presentation.setTables.length === 1}
                  {table}
                />
              {/each}
            </div>
          {/if}
          <!-- The rest of the input, shown rather than disclosed: each field's
           name over its value. -->
          {#if presentation.fields.length > 0}
            <dl
              class={wellVariants({
                class: "flex flex-col gap-items",
              })}
            >
              {#each presentation.fields as field, i (`${i}:${field.key}`)}
                {@const plan = field.key === PLAN_FIELD}
                <div
                  data-slot="prompt-field"
                  class="flex flex-col gap-inside min-w-0"
                >
                  <!-- A plan's key is the lede's "the plan": said to a screen
                   reader alone. -->
                  <dt class={["type-label text-tx-2", plan && "sr-only"]}>
                    {field.key}
                  </dt>
                  <!-- A sentence reads in the body's face; only code is mono. A
                   plan is the agent's markdown, drawn as its replies are. -->
                  {#if plan}
                    <dd class="text-tx" data-kind="markdown">
                      <Markdown source={field.value} />
                    </dd>
                  {:else}
                    <dd
                      class={[
                        "text-tx whitespace-pre-wrap break-words",
                        field.kind === "words" ? "type-body" : "type-code",
                      ]}
                      data-kind={field.kind}
                    >
                      {field.value}
                    </dd>
                  {/if}
                </div>
              {/each}
            </dl>
          {/if}
        </div>
      {/if}
    </div>
    <div
      data-slot="foot"
      class={[
        footRow,
        "opacity-0 blur-(length:--spacing) transition-fade-blur motion-safe:translate-y-2 group-data-prompt-shown/hitl:opacity-100 group-data-prompt-shown/hitl:translate-none group-data-prompt-shown/hitl:filter-none motion-safe:transition-fade-slide-blur group-data-prompt-shown/hitl:delay-(--part-delay)",
      ]}
      style:--part-delay={staggered(2)}
    >
      <!-- JOURNEY §Triage: the full row width sits between grant and
           refusal. At 8px the two sat 7px apart, close enough that a
           hand aiming at Approve lands on Deny. The gap is unfillable on
           purpose — no third control belongs between a grant and a refusal
           — and 32px is the floor it never falls below when the row is
           narrow. -->
      <!-- The gate's two answers in the kit's button roles (DESIGN.md:
             one primary per surface, on the act the surface is for, every
             other button neutral): Approve is the card's primary, Deny the
             neutral beside it, apart at the row's two ends; a tick grants,
             a cross refuses. A standing grant, wider than the request, is
             the kit's grant below. -->
      <Button
        hit="always"
        class="flex-none"
        fit="prompt"
        width="shrink"
        data-prompt-grant
        disabled={disabledOf("allow")}
        failed={failedOf("allow")}
        icon={IconTick}
        label={planAsk ? askWords.goAhead : "Approve"}
        onclick={() => answer("allow")}
        pending={pendingOf("allow")}
        pendingLabel={planAsk ? askWords.goingAhead : "Approving…"}
        size="sm"
        {primary}
      />
      <Button
        hit="always"
        class="flex-none"
        fit="prompt"
        width="shrink"
        data-prompt-refuse
        disabled={disabledOf("deny")}
        failed={failedOf("deny")}
        icon={IconClose}
        label="Deny"
        onclick={() => answer("deny")}
        pending={pendingOf("deny")}
        pendingLabel="Denying…"
        size="sm"
        variant="neutral"
      />
      {@render wait()}
      {#if rule}
        <!-- A clear break from the gate above: the scale's widest step
             (the row's gap and this), with no rule. The grant itself is
             code, in the code role. -->
        <div class="basis-full mt-groups">
          <p class="type-body text-tx-2 mb-items max-w-measure">
            This would allow <code class="type-code">{rule.full}</code>
            for
            {rule.scope}, a wider grant than the request above.
          </p>
          <!-- A standing grant must read as consequential: the kit's grant
             (warning tint, warning ink, a real edge). -->
          <Button
            disabled={disabledOf("always")}
            fit="prompt"
            failed={failedOf("always")}
            icon={IconShield}
            label="Always allow {rule.short}"
            onclick={() => answer("always")}
            pending={pendingOf("always")}
            pendingLabel="Allowing…"
            size="sm"
            variant="grant"
          />
        </div>
      {/if}
    </div>
  {/if}
</section>
