<script lang="ts" module>
  import {
    QUESTION_STANDING,
    questionAnswer,
    questionStands,
  } from "../question";

  /**
   * An answer (or a dismissal) given from inside a question's card: the
   * card leaves, and the next ask's card takes the focus as it mounts, so
   * the digits and Enter go on answering. Set only from a press inside the
   * card, never on a page's load.
   */
  let handOn = false;
  /** When the last such answer was given. */
  let handedAt = 0;
  /**
   * How long after a question comes up a press on it is still the last
   * one's second tap. Ours: a system's double tap is 300 to 500 ms, and no
   * one reads a question in less.
   */
  const SECOND_TAP_MS = 400;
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
      !questionStands() &&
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
  import type { BrowserAskFrame } from "@cawco/core/act-asks";
  import { detach } from "@cawco/core/detach";
  import { askedOn } from "@cawco/core/element-asks";
  import { questionsOf } from "@cawco/core/question";
  import type {
    PermissionResult,
    UserQuestion,
  } from "@cawco/core/session-messages";
  import { askWords, signInShareWords } from "@cawco/core/words/asks";
  import { decisionsWords } from "@cawco/core/words/decisions";
  import { elementAskWords } from "@cawco/core/words/element-asks";
  import {
    ALWAYS_ALLOW,
    approveWord,
    askerLine,
    DENY,
    isPlanAsk,
    standingGrantLine,
  } from "@cawco/core/words/permission-lines";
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
   * its body and its foot come up one after the other
   * as the shape grows (`shown`), and sink back as it folds.
   */
  import { tick, untrack } from "svelte";
  import { connectionStore } from "#lib/cawco/hub/socket.svelte.js";
  import DiffView from "#lib/components/features/DiffView.svelte";
  import { AgentMark } from "#lib/components/ui/agent-mark/index.js";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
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
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { dur, staggered } from "#lib/platform/motion/curves.svelte.js";
  import { plays } from "#lib/platform/motion/style-ran.js";
  import { openField } from "#lib/platform/open-field.js";
  import { track } from "#lib/platform/track.js";
  import AnswerField from "../AnswerField.svelte";
  import AskedWords from "../AskedWords.svelte";
  import { keepAskDraft, questionDrafts } from "../ask-drafts.svelte";
  import { sessionProjectName } from "../home/home-state.svelte";
  import Markdown from "../Markdown.svelte";
  import MessageBody from "../MessageBody.svelte";
  import OriginText from "../OriginText.svelte";
  import { putAway } from "../question/put-away.svelte";
  import { openArtifactIn } from "../reference-open.svelte";
  import { sessionAgentMark } from "../session-status";
  import { permissionAnswer } from "../stores/asks.svelte";
  import { boardStore, isStale } from "../stores/board.svelte";
  import { takeOverBrowser } from "../stores/browsers.svelte";
  import { commandRecord } from "../stores/ledger.svelte";
  import type { PendingPermission } from "../stores/sessions.svelte";
  import AskDivider from "./AskDivider.svelte";
  import AskSubject from "./AskSubject.svelte";
  import { askNeeds } from "./ask-needs.svelte";
  import { askSize as size } from "./ask-size.svelte";
  import { focusIsLoose, stackHold } from "./composer-stack.svelte";
  import { questionReads } from "./grown-ask.svelte";
  import { trimLeadingBlank } from "./present";
  import SetChangeTable from "./SetChangeTable.svelte";
  import SignInShare from "./SignInShare.svelte";
  import { askPartsOf } from "./stack-floors";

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
    /** The conversation whose composer it grew in: its project is the one the card names. */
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
     * another session; a card without it has no minimize control.
     */
    onminimize?: () => void;
    request: PendingPermission;
    /** Where this ask stands among the ones waiting ("2 of 3"); none when it is alone. */
    place?: { at: number; of: number } | null;
    /** Whether what stands in the shape is up: the shape has grown to hold it; `"desk"`, everywhere but a phone's screen, which folds the question that waited to its bar (composer-stack.svelte.ts `StackShown`). */
    shown?: boolean | "desk";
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
  /** Who keeps the sign-in: the agent's ask, else its project, until the person picks. */
  let share = $derived<NonNullable<BrowserAskFrame["share"]>["share"]>(
    browserAsk?.share?.share ?? "project"
  );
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
    if (browserAsk?.share && browserAsk.site) {
      return signInShareWords.title(asker, browserAsk.site);
    }
    if (browserAsk) {
      return askWords.browserAskFrom(asker);
    }
    return questions
      ? askWords.questionFrom(asking)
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
  /** Who asks a question: a subagent by name, with the session it works for. */
  const asking = $derived(request.subagent ? presentation.asker : asker);
  /** The field a plan's approval carries its plan in (ExitPlanMode's input). */
  const PLAN_FIELD = "plan";
  /** A plan put to the person before the work starts: its yes is to go ahead. */
  const planAsk = $derived(isPlanAsk(request.toolName));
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
    // Read on the layout the frame has just done, inside the size
    // observer's delivery, as the line mounts and as it resizes (frameSize):
    // the line's disclosure comes and goes on it. Read in the effect that
    // mounted it, and in the next frame's callbacks, a question arriving on
    // the stack laid the page out ahead of the frame.
    return frameSize(
      (line: HTMLElement) =>
        whole.trim().includes("\n") || line.scrollWidth > line.clientWidth,
      (clipped) => {
        commandClipped = clipped;
      }
    )(node);
  });
  /** The ask shows what it runs or changes, not its line alone. */
  const detailed = $derived(
    !!command ||
      presentation.changes.length > 0 ||
      !!presentation.setTables?.length ||
      presentation.fields.length > 0
  );
  /** What "Always allow" would save, whole, in words; null where the harness can't remember the call, and the card offers no such button. */
  const standing = $derived(
    request.grants?.length ? standingGrantLine(request.grants) : null
  );

  const requestId = $derived(request.requestId);
  /**
   * What the reader has picked and written so far, the question they are at
   * and the field they left open: the ask's own, whichever card draws it, and
   * kept until the ask is over (ask-drafts.svelte.ts).
   */
  const draft = $derived(questionDrafts.of(requestId));
  keepAskDraft(() => (asked ? draft : null));
  // The reader's selections, keyed by question text — the shape the tool reads.
  const answers = $derived(draft.value.answers);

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
  const current = $derived(draft.value.current);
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

  // The ask before this one was answered from its card: this one takes the
  // focus. On the composer's stack the cards hand it on themselves
  // (ComposerStack `handBack`).
  $effect(() => {
    if (!hold && seen && untrack(() => handOn && questions)) {
      handOn = false;
      focusQuestion();
    }
  });

  // A question with no options is answered in its field alone: once the
  // card stands, the keys go to it, so the person just types. Only while
  // nothing else holds them (the composer's own field lets go of them as
  // it grows into the card), and only when it is the first question.
  $effect(() => {
    if (!(shown && seen && questions?.[0]?.options.length === 0)) {
      return;
    }
    untrack(() => {
      const active = document.activeElement;
      // Never under a finger, where it brings up the keyboard unasked.
      if (focusIsLoose(active, card) && matchMedia("(pointer: fine)").matches) {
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
      if (handOn && next && !questionStands()) {
        handOn = false;
        next.focus();
      }
    }, dur("--duration-slow"));
  });

  /** When the question on the card came up: as the card stood, as its conversation came in front with it, or as it turned to it, by a press or by the draft read back. */
  let cameUpAt = 0;
  $effect(() => {
    track(current);
    if (shown && seen) {
      cameUpAt = performance.now();
    }
  });
  /**
   * A press that lands as a question comes up was aimed at what stood there
   * before: the second tap of a double tap on the last question's option,
   * or a tap on the page as the card rose under it. It answers nothing. A
   * key's own click has no `detail` and is always meant: 1, 2, Enter.
   */
  function straySecondTap(event: MouseEvent): void {
    if (event.detail > 0 && performance.now() - cameUpAt < SECOND_TAP_MS) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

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
    draft.value.current = index;
    draft.value.otherAt = q.options.length > 0 && otherPicked(q) ? index : null;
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
    draft.value.answers = { ...answers, [q.question]: label };
    // A picked option is the answer: the field's own goes back to waiting.
    if (otherAt === index) {
      draft.value.otherAt = null;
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
    draft.value.answers = {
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
  const otherAt = $derived(draft.value.otherAt);
  const others = $derived(draft.value.others);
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
    draft.value.others = { ...others, [q.question]: text };
    if (!q.multiSelect) {
      draft.value.answers = { ...answers, [q.question]: own };
      return;
    }
    const list = asList(answers[q.question]).filter((l) => l !== was);
    draft.value.answers = {
      ...answers,
      [q.question]: own ? [...list, own] : list,
    };
  }

  /** "Other": the field's line opens for this question's own answer. */
  function openOther(index: number): void {
    const q = asked?.[index];
    if (!(q && answerable)) {
      return;
    }
    openField(
      () => {
        draft.value.otherAt = index;
        // Back to words already written: they are the answer again.
        writeOther(q, others[q.question] ?? "");
      },
      () => otherField
    );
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
      draft.value.otherAt = null;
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
  /** An answer can reach the daemon that asked: this page reaches the hub, and the hub its machine. */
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
   * connection said in the composer's own row (pane-said.svelte.ts).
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
  /** Its card on the composer's stack: the height the person gave it, its least and whether it reads, told back. */
  const hold = stackHold();
  /** Its conversation is in front: one built for another tab takes no keys. */
  const seen = $derived(hold?.seen ?? true);
  const needs = askNeeds(
    // Its parts by their marks (`data-needs`), as the first paint finds them.
    () => (card && body && !seated ? askPartsOf(card) : null),
    // The question it shows, its own-words field, the line under its
    // buttons, the command opened whole, and its parts as they mount.
    () => [current, otherAt, waiting, commandOpen, read, answerPart, foot],
    hold?.first
  );
  /** The question shown gives something to read first (its context): on a desk it stands beside the answer. */
  const reads = $derived(questionReads(questions?.[current]));
  $effect(() => {
    if (hold) {
      hold.floor = needs.floor;
      hold.reads = reads;
    }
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
    seated ? "" : "overflow-y-auto kit-edge-fade-block"
  );
  /**
   * What is read before the answer, over it and whole where the card has
   * the room, else scrolling in what the answer leaves, never under three
   * lines. It runs to the card's edges and pads back to the inset, so a
   * well's edge and a control's touch area in it stand inside its clip;
   * seated, nothing is capped. A list the answer is about (`lists`) asks
   * for its whole height (stack-floors.ts `data-list`), and scrolls only
   * where the room over the pill is less, the line that says what it is
   * over it.
   */
  const lists = $derived(!!presentation?.setTables?.length);
  const readScroll = $derived(
    seated
      ? ""
      : [
          "-mx-inset px-inset flex-initial! overflow-y-auto kit-edge-fade-block",
          lists ? "min-h-24" : "min-h-ask-read",
        ]
  );
  /**
   * A question's context: in one column it stands whole over the question,
   * the body's one scroller carrying both, the card as tall as the whole
   * ask up to the room (theme.css `ask-columns`, `--spacing-ask-room-reads`;
   * the owner's pick on the question card's context room, 2026-12-22); on a
   * desk, beside the answer, it scrolls by itself (`ask-columns`). Seated,
   * nothing is capped.
   */
  const contextScroll = $derived(seated ? "" : "kit-edge-fade-block");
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
  const bodyFoot = $derived(seated ? "" : "pt-groups fold-room-groups");

  /** A question the card turned to fades up where the last one stood; the card's first comes up with the card. */
  let turns = 0;
  const turned = (node: Element) => {
    if (turns > 0) {
      detach(plays(node, "animate-fade-in anim-dur-fast"), "turned");
    }
  };

  function submitQuestion(): void {
    if (!(answerable && allAnswered)) {
      return;
    }
    pressed = "answer";
    handOn = !!card?.contains(document.activeElement);
    handedAt = Date.now();
    commandId = onanswer(questionAnswer(input, answers));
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
     other as they fade and rise, and sink back
     together as it folds, each a stagger after the one before (`--part`);
     the delay outranks the shorthand, which resets it. Only opacity and
     translate move, so nothing in a rising card blurs or repaints a frame
     (composer-stack.svelte.ts). -->
{#snippet title(text: string)}
  <h2
    data-ask-title
    class={[
      partInset,
      seated ? "mb-items" : "pt-inset",
      "mark-line flex items-center gap-inside type-label text-tx opacity-0 transition-fade-slide motion-safe:translate-y-2 prompt-shown:opacity-100 prompt-shown:translate-none prompt-shown:delay-(--part-delay)",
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
    <!-- What the conversation says of its connection stands in the
         composer's own row under the card (Composer `saidRow`), never over
         what asks. -->
    <span class="min-w-0 shrink-100" data-box>
      <span class="flex min-w-0 items-center mark-inside">
        {@render head()}
      </span>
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
     needs, up to 60%, or as tall as the person sized it by its handle
     (`stack-held-ask-room`, StackCard). A list the answer is about stands
     whole where the room holds it, as a question's context does
     (`stack-held-ask-room-reads`). A question with context stands as
     tall as the whole ask in one column, and on a desk in two columns: its
     context beside the question and its every answer (`ask-columns`). -->
<section
  data-prompt-shown={shown === "desk" ? "desk" : shown || undefined}
  data-reads={reads || undefined}
  data-slot="hitl"
  aria-label={cardLabel}
  class={[
    "group/hitl relative flex flex-col",
    seated && "pt-items",
    !seated && [
      "ask-columns",
      lists ? "stack-held-ask-room-reads" : "stack-held-ask-room",
    ],
  ]}
  style:--ask-answer={needs.answer}
  style:--ask-read={needs.read}
  style:--stack-floor={needs.floor > 0 ? `${needs.floor}px` : undefined}
  style:--stack-h={hold?.height}
  style:--ask-read-share={size.read ?? undefined}
  data-state={shown ? "open" : "closed"}
  data-floor-of="ask"
  data-keeps-draft
  onclickcapture={straySecondTap}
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
        "relative flex flex-auto flex-col *:flex-none min-h-0 min-w-0 opacity-0 transition-fade-slide motion-safe:translate-y-2 prompt-shown:opacity-100 prompt-shown:translate-none prompt-shown:delay-(--part-delay)",
      ]}
      bind:this={body}
      data-needs="body"
      style:--part-delay={staggered(1)}
    >
      <div
        bind:this={read}
        data-needs="read"
        data-slot="read"
        class={["min-w-0", readScroll]}
      >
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
      {#if browserAsk.share}
        <div class="mt-groups mb-items">
          <SignInShare
            disabled={!answerable}
            onchange={(next) => {
              share = next;
            }}
            suggested={browserAsk.share}
            value={share}
          />
        </div>
      {/if}
      <!-- The person's own words for the agent, open under the origin:
           Deny sends them with the refusal. -->
      <AnswerField
        data-other
        class="mt-items"
        disabled={!answerable}
        oninput={(event) => writeOther(asked?.[0], event.currentTarget.value)}
        hint={askWords.noteFor(asker)}
        onkeydown={ownEnter}
        question={browserAsk.reason}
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
        "opacity-0 transition-fade-slide motion-safe:translate-y-2 prompt-shown:opacity-100 prompt-shown:translate-none prompt-shown:delay-(--part-delay)",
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
        label={DENY}
        onclick={denyBrowser}
        pending={pendingOf("deny")}
        pendingLabel="Denying…"
        size="sm"
        variant="neutral"
      />
    </div>
  {:else if questions}
    {#if !seated}
      {@render title(askWords.questionFrom(asking))}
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
        seated && "coarse:fold-room-hit-reach",
        "relative flex flex-auto flex-col *:flex-none min-h-0 min-w-0 opacity-0 transition-fade-slide motion-safe:translate-y-2 prompt-shown:opacity-100 prompt-shown:translate-none prompt-shown:delay-(--part-delay)",
      ]}
      bind:this={body}
      data-needs="body"
      style:--part-delay={staggered(1)}
    >
      <!-- Several questions are answered one at a time, each with its own
           context: a pick brings up the next, Back the one before. -->
      {#key current}
        {const q = $derived(questions[current])}
        {#if q.context?.trim()}
          <!-- What the person needs to answer, over the question it is for,
               in the transcript's own words (MessageBody). In one column it
               stands whole, scrolling with the question in the body
               (`contextScroll`); on a desk it stands beside them, over the
               card's whole height (`ask-columns`). -->
          <div
            bind:this={read}
            data-needs="read"
            data-ask-read
            data-slot="context"
            class={["min-w-0", contextScroll]}
            {@attach turned}
          >
            <MessageBody source={q.context} />
          </div>
        {/if}
      {/key}
      <div
        bind:this={answerPart}
        data-needs="answer"
        data-ask-answer
        class={["min-w-0", questions[current]?.context?.trim() && "mt-items"]}
      >
        {#key current}
          {const qi = $derived(current)}
          {const q = $derived(questions[qi])}
          {const own = $derived(q.options.length)}
          {const list = $derived(listed(q))}
          <div
            class="flex min-w-0 items-baseline justify-between gap-items"
            {@attach turned}
          >
            <p
              data-needs="asks"
              data-slot="lede"
              class="min-w-0 type-body text-tx max-w-measure wrap-anywhere text-pretty"
              id="{claimId}-q{qi}"
            >
              <AskedWords text={q.question} />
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
          {#snippet face(
            digit: number,
            name: string,
            description?: string,
            recommended = false
          )}
            <!-- The option the agent recommends (its `recommended` flag, set
               on `ask`) shows the kit's Recommended badge after its name, as
               a decision card's does; its label stays as the agent wrote it. -->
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
            <AnswerField
              data-open-answer
              class="mt-items"
              disabled={!answerable}
              oninput={(event) => writeOther(q, event.currentTarget.value)}
              onkeydown={ownEnter}
              question={q.question}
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
                  {@render face(
                    i + 1,
                    opt.label,
                    opt.description?.trim(),
                    opt.recommended === true
                  )}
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
              <AnswerField
                data-other
                class="mt-items"
                disabled={!answerable}
                oninput={(event) => writeOther(q, event.currentTarget.value)}
                onkeydown={otherKey}
                question={q.question}
                value={others[q.question] ?? ""}
                bind:ref={otherField}
              />
            {/if}
          {/if}
        {/key}
        {#if onScreen}
          <Button
            class="mt-items self-start"
            data-opens-artifact={onScreen.artifact}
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
          "opacity-0 transition-fade-slide motion-safe:translate-y-2 prompt-shown:opacity-100 prompt-shown:translate-none prompt-shown:delay-(--part-delay)",
        ]}
        bind:this={foot}
        data-needs="foot"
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
      <AskDivider {card} {read} />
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
        "relative flex flex-auto flex-col *:flex-none min-h-0 min-w-0 opacity-0 transition-fade-slide motion-safe:translate-y-2 prompt-shown:opacity-100 prompt-shown:translate-none prompt-shown:delay-(--part-delay)",
      ]}
      bind:this={body}
      data-needs="body"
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
          data-list={lists || undefined}
          data-needs="read"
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
                {const sides = $derived(
                  trimLeadingBlank(change.before, change.after)
                )}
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
                {const plan = $derived(field.key === PLAN_FIELD)}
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
        "opacity-0 transition-fade-slide motion-safe:translate-y-2 prompt-shown:opacity-100 prompt-shown:translate-none prompt-shown:delay-(--part-delay)",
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
        label={approveWord(request.toolName)}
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
        label={DENY}
        onclick={() => answer("deny")}
        pending={pendingOf("deny")}
        pendingLabel="Denying…"
        size="sm"
        variant="neutral"
      />
      {@render wait()}
      {#if standing}
        <!-- A clear break from the gate above: the scale's widest step
             (the row's gap and this), with no rule. The grant itself is
             code, in the code role. -->
        <div class="basis-full mt-groups">
          <p
            id="{claimId}-standing"
            class="type-body text-tx-2 mb-items max-w-measure wrap-anywhere"
          >
            {#each standing as piece, at (at)}{#if piece.code}<code
                  class="type-code">{piece.text}</code
                >{:else}{piece.text}{/if}{/each}
          </p>
          <!-- A standing grant must read as consequential: the kit's grant
             (warning tint, warning ink, a real edge). -->
          <Button
            aria-describedby="{claimId}-standing"
            disabled={disabledOf("always")}
            fit="prompt"
            failed={failedOf("always")}
            icon={IconShield}
            label={ALWAYS_ALLOW}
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
