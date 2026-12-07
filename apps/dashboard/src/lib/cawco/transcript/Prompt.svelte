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
  /** Claude Code's mark of the option it recommends, at the end of its label. */
  const RECOMMENDED = /\s*\(recommended\)\s*$/iu;
</script>

<script lang="ts">
  import { askCardOf, type CardQuestion } from "@cawco/core/ask-card";
  import { questionsOf } from "@cawco/core/question";
  import type {
    PermissionResult,
    UserAnswers,
    UserQuestion,
  } from "@cawco/core/session-messages";
  import { askWords } from "@cawco/core/words/asks";
  import { decisionsWords } from "@cawco/core/words/decisions";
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
  import DiffView from "#lib/components/features/DiffView.svelte";
  import { AgentMark } from "#lib/components/ui/agent-mark/index.js";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Facts } from "#lib/components/ui/facts/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Kbd } from "#lib/components/ui/kbd/index.js";
  import {
    OptionGroup,
    OptionGroupItem,
    OptionReply,
    OptionShown,
    tileTracks,
  } from "#lib/components/ui/option-group/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import {
    IconChevronDown,
    IconClose,
    IconFolder,
    IconInteract,
    IconShield,
    IconTick,
  } from "#lib/icons.js";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import { dur } from "#lib/platform/motion/curves.svelte.js";
  import { projectMarkOfRow } from "../home/home-state.svelte";
  import { hubSeam } from "../hub-live";
  import { markColour, markHue } from "../mark";
  import OriginText from "../OriginText.svelte";
  import { suggestedRule } from "../permission-summary";
  import { sessionAgentMark } from "../session-status";
  import { span } from "../span";
  import { permissionAnswer } from "../stores/asks.svelte";
  import { boardStore, isStale } from "../stores/board.svelte";
  import { takeOverBrowser } from "../stores/browsers.svelte";
  import { minute } from "../stores/clock.svelte";
  import { commandRecord } from "../stores/ledger.svelte";
  import type { PendingPermission } from "../stores/sessions.svelte";
  import AskShown from "./AskShown.svelte";
  import AskSubject from "./AskSubject.svelte";
  import SetChangeTable from "./SetChangeTable.svelte";

  let {
    request,
    onanswer,
    asker = "the agent",
    place = null,
    shown = false,
    onminimize,
    ontaken,
    seated = null,
  }: {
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
  /**
   * The question's card (core ask-card.ts), each question beside its own in
   * `questions`: what it shows, the recommendation, and each option's next
   * step and whether it can't be undone; what changed since he left.
   */
  const askCard = $derived(questions ? askCardOf(input) : null);
  /** Question `index` as the card reads it. */
  const cardOf = (index: number): CardQuestion | undefined =>
    askCard?.questions[index];
  const presentation = $derived(request.presentation);
  /** The asking session's mark: its agent, playing what it is doing. */
  const askingMark = $derived(sessionAgentMark(request.instanceId));
  /** Who asks and where, as a screen reader names the card: "Caw in cockpit". */
  const who = $derived(askerLine(presentation));
  /**
   * Where the ask comes from, by the names he saw last (core ask-card.ts's
   * first part): its project's mark and name, as the sidebar draws them,
   * else as the hub named it.
   */
  const project = $derived.by(() => {
    const marked = row ? projectMarkOfRow(row) : null;
    if (marked) {
      return marked;
    }
    return presentation.project
      ? { name: presentation.project, hue: markHue(presentation.project) }
      : null;
  });
  /** How long it has waited, on the hub's one clock. */
  const waited = $derived(
    request.raisedAt === undefined
      ? null
      : askWords.waited(span(Math.max(0, minute.now - request.raisedAt)))
  );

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

  /**
   * The question being answered: the one keyboard focus is in, and after a
   * pick the first question still unanswered.
   */
  let current = $state(0);

  /**
   * Each question's options are one kit option group (ui/option-group): one
   * tab stop per question, the arrows moving inside it, a click, Space or
   * the option's digit picking, Enter answering once every question has an
   * answer. A digit is heard only while focus is in its question's group.
   *
   * "Other" is one of its group's options, under a value no option label
   * can be, so the arrows and its digit reach it too.
   */
  const OTHER = "\u0000other";
  /** "Wrong direction": the reader's own words, saying the whole approach is wrong rather than this step. */
  const DIRECTION = "\u0000direction";

  /**
   * A question whose options say more than their labels, or that has more
   * than a row of chips holds, lists them instead: one full-width row per
   * option, its label over its description. Three or fewer bare labels stay
   * a row of chips.
   */
  // @limit asked: cawco:decision/4a2d30bd-1d73-4788-b9f1-1834866eeb2f/rows
  const listed = (q: UserQuestion): boolean =>
    q.options.length > 3 || q.options.some((o) => !!o.description?.trim());
  /** Whether question `index`'s options each show themselves: they stand as tiles under their pictures. */
  const pictured = (index: number): boolean => {
    const own = cardOf(index)?.options ?? [];
    return own.length > 0 && own.some((option) => option.shows !== undefined);
  };
  /** How question `index`'s options stand: tiles under their pictures, rows with their lines, or a row of chips. */
  const layoutOf = (
    index: number,
    q: UserQuestion
  ): "tiles" | "list" | "chips" => {
    if (pictured(index)) {
      return "tiles";
    }
    return listed(q) ? "list" : "chips";
  };
  /** Whether `label` is question `index`'s recommended option: by its card, or Claude Code's mark on the label. */
  const recommendedAt = (index: number, label: string): boolean =>
    cardOf(index)?.recommend?.option === label || RECOMMENDED.test(label);

  /**
   * Focus to a question's tab stop: the option it last left from, or its
   * first; for a question with no options, its open field.
   */
  async function focusQuestion(index: number): Promise<void> {
    await tick();
    const stop = card?.querySelectorAll<HTMLElement>(QUESTION_STANDING)[index];
    (stop?.matches("[data-open-answer]")
      ? stop
      : stop?.querySelector<HTMLElement>('[tabindex="0"]')
    )?.focus();
  }

  // The ask before this one was answered from its card: this one takes the focus.
  $effect(() => {
    if (untrack(() => handOn && questions)) {
      handOn = false;
      focusQuestion(0);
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
        focusQuestion(0);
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
   * The digits move on to the first question still unanswered, and so does
   * focus when it is in the card: 1, 2, 1, Enter answers three questions,
   * as Space, Space, Space does from the chips.
   */
  function advance(): void {
    if (!questions) {
      return;
    }
    const next = questions.findIndex((q) => !isAnswered(q));
    if (next === -1) {
      return;
    }
    current = next;
    if (card?.contains(document.activeElement)) {
      focusQuestion(next);
    }
  }

  /** The options a question's chips show pressed, with Other while it holds the answer or its field is open. */
  function pressedOf(q: UserQuestion, index: number): string[] {
    const chosen = asList(answers[q.question]).filter((l) =>
      q.options.some((o) => o.label === l)
    );
    return otherPicked(q) || otherAt === index
      ? [...chosen, aimed[q.question] ? DIRECTION : OTHER]
      : chosen;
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
    current = index;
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
    advance();
  }

  /** A multi-select's options, as its group holds them; the reader's own words stay among them. */
  function setMulti(index: number, labels: string[]): void {
    const q = questions?.[index];
    if (!(q && answerable)) {
      return;
    }
    current = index;
    const own = otherPicked(q) ? [ownAnswer(q.question)] : [];
    answers = {
      ...answers,
      [q.question]: [
        ...labels.filter((l) => l !== OTHER && l !== DIRECTION),
        ...own,
      ],
    };
  }

  /**
   * "Other" and "Wrong direction" open the field instead of being picked:
   * the answer is what is written there, for this step alone, or saying the
   * whole approach is wrong.
   */
  function pressOther(event: MouseEvent, index: number, whole = false): void {
    event.preventDefault();
    const q = asked?.[index];
    if (q && answerable && !!aimed[q.question] !== whole) {
      const was = ownAnswer(q.question);
      aimed = { ...aimed, [q.question]: whole };
      writeOther(q, others[q.question] ?? "", was);
    }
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
  /** The questions whose own words say the whole direction is wrong ("Wrong direction"), by question text. */
  let aimed = $state<Record<string, boolean>>({});
  let otherField = $state<HTMLInputElement | null>(null);

  /** A question's own words as its answer: as written, or saying the whole direction is wrong; "" with none. */
  const ownAnswerOf = (question: string, text: string): string => {
    const own = text.trim();
    if (!own) {
      return "";
    }
    return aimed[question] ? askWords.wrongDirectionAnswer(own) : own;
  };
  const ownAnswer = (question: string): string =>
    ownAnswerOf(question, others[question] ?? "");

  /** Whether a question's answer is the reader's own words. */
  const otherPicked = (q: UserQuestion): boolean => {
    const own = ownAnswer(q.question);
    return !!own && isSelected(q.question, own);
  };

  /** The field's words become a question's answer, in place of `was`, what they answered before. */
  function writeOther(
    q: UserQuestion | undefined,
    text: string,
    was = q ? ownAnswer(q.question) : ""
  ): void {
    if (!q) {
      return;
    }
    const own = ownAnswerOf(q.question, text);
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
    current = index;
    otherAt = index;
    // Back to words already written: they are the answer again.
    writeOther(q, others[q.question] ?? "");
    await tick();
    otherField?.focus();
  }

  /**
   * The keys the field's line answers: Enter sends or moves on to the next
   * question still unanswered, Esc puts it down and hands focus back to its
   * question's chips. Shift+Tab out of it reaches those chips on its own:
   * they are the tab stop before it.
   */
  function otherKey(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (otherAt !== null) {
        focusQuestion(otherAt);
      }
      otherAt = null;
      return;
    }
    ownEnter(event);
  }

  /**
   * Enter in a field of the reader's own words: the card's answer once
   * every question has one, else on to the next question still unanswered.
   * A question with no options keys its open field with this alone: it has
   * no choices for Esc to hand the focus back to.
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
    if (allAnswered) {
      submitQuestion();
      return;
    }
    // Focus is still in the field here, so `advance` carries it on.
    advance();
    otherAt = null;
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
  /** The hub as this card reads it: the live client's, or a states file's stand-in. */
  const hub = hubSeam();
  /** An answer can reach the daemon that asked: the hub is live, and its machine. */
  const reachable = $derived(hub.state === "connected" && !offline);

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
  /** The wait line under the answer stands (`wait`): a refusal, or an answer that cannot reach the machine yet. */
  const waiting = $derived(
    (takeRefused ?? refused) !== null || !(out || reachable)
  );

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

  /**
   * Which question is being answered, said where the eye is: a hairline
   * rail on that question's lede, in the selection frame's ink, while
   * focus is in the card's options. Every question's keycaps look alike, so
   * with more than one question this is the one mark of where a digit
   * lands. It moves as focus does (a pick moves it on), gliding as the
   * house highlight's selection pill does; with reduced motion it is simply
   * there.
   */
  const ledes = $state<HTMLElement[]>([]);
  /** Focus is on one of the card's options. */
  let choosing = $state(false);
  let rail = $state<{ top: number; height: number } | null>(null);
  $effect(() => {
    const node = ledes[current];
    if (!(node && choosing && questions && questions.length > 1)) {
      rail = null;
      return;
    }
    const measure = () => {
      rail = { top: node.offsetTop, height: node.offsetHeight };
    };
    // Read now, and a change in the next frame (frameObserver): the rail is
    // placed on it.
    measure();
    const sizes = frameObserver(measure);
    sizes.observe(node);
    return () => sizes.disconnect();
  });

  let card = $state<HTMLElement | null>(null);
  /**
   * The card's inline inset, on each of its parts (its title, its body and
   * its foot) rather than on the card, so a body that scrolls clips at the
   * card's edge and the lifted rows in it draw their whole edge inside that
   * inset. Seated in a thread, the thread's own pad is the inset (and the
   * body does not scroll, `bodyScroll`).
   */
  const partInset = $derived(seated ? "" : "px-space-3");
  /**
   * The body scrolls in the grown card alone, which stands as tall as the
   * room over the pill allows, its edges fading only where there is more to
   * scroll to (the kit's `kit-edge-fade-block`); seated in a thread it is as
   * tall as it says, so it clips nothing and its rows draw their whole edge
   * on the thread's keyline.
   */
  const bodyScroll = $derived(
    seated ? "" : "overflow-y-auto overscroll-contain kit-edge-fade-block"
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
    "flex flex-none flex-wrap items-center justify-between gap-x-space-8 gap-y-space-2",
    seated ? "pt-space-2" : "pb-space-3",
  ]);
  /**
   * The body's room above and below what it holds, inside its scroller, so
   * the first and last rows' rings and lifts draw whole in its clip: over
   * it, the step under the title (`space-2`); under it, the card's one step
   * (`space-3`), the room the foot stands off it by, or the card's padding
   * under it when the card ends on its body. Seated in a thread, nothing
   * clips and the title's own margin stands it off.
   */
  const bodyFoot = $derived(seated ? "" : "pt-space-2 pb-space-3");

  /** Focus leaving a question: the rail stays only while it goes on to another of the card's. */
  function leaveQuestion(event: FocusEvent): void {
    choosing =
      event.relatedTarget instanceof Element &&
      !!card?.contains(event.relatedTarget) &&
      !!event.relatedTarget.closest(QUESTION_STANDING);
  }

  /** Enter on an option: the card's answer, once every question has one. */
  function enter(): void {
    if (allAnswered) {
      submitQuestion();
    }
  }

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
    const body =
      event.target instanceof Element
        ? event.target.closest('[data-slot="body"]')
        : null;
    if (body && body.scrollTop > 0) {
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

<!-- Under the buttons, one line when there is something the buttons cannot
     say: the session's machine or the socket cannot carry an answer yet, or
     the hub refused the one sent and said why. A live region, so the
     refusal is heard. -->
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
  {:else if !out && offline}
    <p data-slot="wait" class="basis-full type-meta text-tx-2" role="status">
      Machine offline, can't answer yet.
    </p>
  {:else if !(out || reachable)}
    <p data-slot="wait" class="basis-full type-meta text-tx-2" role="status">
      Reconnecting, can't answer yet.
    </p>
  {/if}
{/snippet}

<!-- The head: where the ask comes from, by the names he saw last, and how
     long it has waited (core ask-card.ts's first part, CawCo's own words),
     with where it stands among the asks waiting when there are several
     ("2 of 3"): they come one at a time. No word says what kind of ask it
     is: the card's body says what it asks. Its facts stand side by side
     (the kit's Facts), the project's folder in its hue and its name, the
     asking session's mark and name, the wait, a fact that doesn't fit
     starting the next line whole. The title, the body and the foot come up
     with the shape one after the other, out of a `--spacing-space-1` blur
     as they fade and rise, and sink back together as it folds, each a
     stagger after the one before (`--part`); the delay outranks the
     shorthand, which resets it. Tested in iOS 27.2 Safari on 2026-10-23
     with a ~1,000-character Bash command's card (probe-kit
     ios-safari-motion, long-ask): the page answered a script within 18ms
     throughout, and each part's filter read 4px, then part way (2.01px,
     0.39px), then none. -->
{#snippet title()}
  <h2
    class={[
      partInset,
      seated && "mb-space-2",
      "mark-line flex items-center gap-space-2 type-label text-tx opacity-0 blur-(length:--spacing-space-1) transition-fade-blur motion-safe:translate-y-space-2 group-data-prompt-shown/hitl:opacity-100 group-data-prompt-shown/hitl:translate-none group-data-prompt-shown/hitl:filter-none motion-safe:transition-fade-slide-blur group-data-prompt-shown/hitl:delay-(--part-delay)",
    ]}
    data-slot="where"
    style:--part="0"
    style:--part-delay="calc(var(--part) * calc(var(--duration-fast) / 2))"
  >
    <Facts class="min-w-0 shrink-100" tone="inherit">
      {#if project}
        <!-- Each fact stands on the words' baseline, its mark centred on
             them out of it, so the facts' line holds one baseline. -->
        <span
          class="inline-flex min-w-0 items-baseline gap-space-1"
          data-slot="project"
          style:--project-hue={markColour(project.hue)}
        >
          <IconFolder
            aria-hidden="true"
            class="size-icon-md flex-none self-center text-(--project-hue)"
          />
          <span class="min-w-0">{project.name}</span>
        </span>
      {/if}
      <span
        class="inline-flex min-w-0 items-baseline gap-space-2"
        data-slot="asker"
      >
        <!-- The asking session's own mark, as every session is drawn. -->
        <AgentMark
          agent={askingMark.agent ?? ""}
          class="flex-none self-center"
          data-slot="glyph"
          size="dot"
          state={askingMark.state}
        />
        <span class="min-w-0" data-slot="title">{presentation.asker}</span>
      </span>
      {#if waited}
        <span class="type-meta text-tx-2" data-slot="waited">{waited}</span>
      {/if}
    </Facts>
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
        class="touch-hit flex-none -my-space-1 ms-auto"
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
     allows (`--ask-max`, the composer's). -->
<section
  data-prompt-shown={shown || undefined}
  data-slot="hitl"
  aria-label={cardLabel}
  class={[
    "group/hitl flex flex-col",
    seated ? "pt-space-2" : "max-h-(--ask-max) pt-space-3",
  ]}
  ontouchcancel={() => {
    swipe = null;
  }}
  ontouchend={swipeEnd}
  ontouchstart={swipeStart}
  bind:this={card}
>
  {#if browserAsk}
    {@render title()}
    <!-- What the agent needs the person for, as a question's text, and the
         page's origin in code type: the person checks where they will be
         typing before they take over. -->
    <div
      data-slot="body"
      class={[
        partInset,
        bodyScroll,
        bodyFoot,
        "relative flex-auto min-h-0 min-w-0 opacity-0 blur-(length:--spacing-space-1) transition-fade-blur motion-safe:translate-y-space-2 group-data-prompt-shown/hitl:opacity-100 group-data-prompt-shown/hitl:translate-none group-data-prompt-shown/hitl:filter-none motion-safe:transition-fade-slide-blur group-data-prompt-shown/hitl:delay-(--part-delay)",
      ]}
      style:--part="1"
      style:--part-delay="calc(var(--part) * calc(var(--duration-fast) / 2))"
    >
      <p
        data-slot="lede"
        class="type-body text-tx max-w-measure wrap-anywhere text-pretty"
      >
        {browserAsk.reason}
      </p>
      <p
        data-slot="browser-meta"
        class="mt-space-2 min-w-0 type-meta text-tx-2"
      >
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
        class="mt-space-2"
        disabled={!answerable}
        oninput={(event) => writeOther(asked?.[0], event.currentTarget.value)}
        onkeydown={ownEnter}
        placeholder={askWords.yourAnswer}
        value={others[browserAsk.reason] ?? ""}
      />
      <!-- What the answer reaches, before the person commits to it: the
           permission card's own line for that. -->
      <p data-slot="detail" class="mt-space-2 type-body text-tx-2">
        No agent can see or use this browser until you hand it back.
      </p>
    </div>
    <div
      data-slot="foot"
      class={[
        footRow,
        "opacity-0 blur-(length:--spacing-space-1) transition-fade-blur motion-safe:translate-y-space-2 group-data-prompt-shown/hitl:opacity-100 group-data-prompt-shown/hitl:translate-none group-data-prompt-shown/hitl:filter-none motion-safe:transition-fade-slide-blur group-data-prompt-shown/hitl:delay-(--part-delay)",
      ]}
      style:--part="2"
      style:--part-delay="calc(var(--part) * calc(var(--duration-fast) / 2))"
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
        variant="primary"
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
      {@render title()}
    {/if}
    <!-- Every box sizes to the card: the body, and what stands in it, may
         shrink below its words' longest run, which then wraps
         (`overflow-wrap` on the lede and the labels) rather than pushing
         past the card. -->
    <!-- Under a finger its padding holds the last row's touch areas
         (touch-hit's reach past a 30px chip), which otherwise ran a pixel
         past the box and drew a scrollbar beside the options; in the grown
         card a step more than its foot, so the last option's 44px area and
         Answer's never meet (DESIGN.md, The 44 Touch Rule). -->
    <div
      data-slot="body"
      class={[
        partInset,
        bodyScroll,
        bodyFoot,
        seated ? "coarse:pb-(--hit-reach)" : "coarse:pb-space-4",
        "group/body relative flex-auto min-h-0 min-w-0 opacity-0 blur-(length:--spacing-space-1) transition-fade-blur motion-safe:translate-y-space-2 group-data-prompt-shown/hitl:opacity-100 group-data-prompt-shown/hitl:translate-none group-data-prompt-shown/hitl:filter-none motion-safe:transition-fade-slide-blur group-data-prompt-shown/hitl:delay-(--part-delay)",
      ]}
      data-railed={questions.length > 1 || undefined}
      style:--hit-reach={"calc((var(--spacing-control-lg) - var(--spacing-control-sm)) / 2)"}
      style:--part="1"
      style:--part-delay="calc(var(--part) * calc(var(--duration-fast) / 2))"
    >
      <!-- The live question's rail, on its lede's inline edge. -->
      {#if rail}
        <span
          data-slot="rail"
          aria-hidden="true"
          class="absolute top-0 {seated
            ? 'start-0'
            : 'start-space-3'} w-px bg-accent pointer-events-none motion-safe:transition-[translate,block-size] motion-safe:duration-(--duration-fast) motion-safe:ease-drawer"
          style:block-size="{rail.height}px"
          style:translate="0 {rail.top}px"
        ></span>
      {/if}
      <!-- What waits on the answer, then what changed since he left (core
           ask-card.ts's second and third parts): what is stopped and what
           goes on in the hub's words (core permission-presentation.ts
           `stanceOf`, the push's too), then the asker's own sentences,
           once for the whole ask, before its questions. -->
      {#if presentation.detail || askCard?.since}
        <div
          class="mb-space-3 flex min-w-0 flex-col gap-space-1 group-data-railed/body:ps-space-2"
          data-slot="context"
        >
          {#if presentation.detail}
            <p
              data-slot="waits"
              class="type-body text-tx-2 max-w-measure whitespace-pre-line wrap-anywhere text-pretty"
            >
              {presentation.detail}
            </p>
          {/if}
          {#if askCard?.since}
            <p
              data-slot="since"
              class="type-body text-tx max-w-measure wrap-anywhere text-pretty"
            >
              {askCard.since}
            </p>
          {/if}
        </div>
      {/if}
      {#each questions as q, qi (q.question)}
        {@const own = q.options.length}
        {@const asCard = cardOf(qi)}
        {@const tiles = pictured(qi)}
        {@const layout = layoutOf(qi, q)}
        {@const recommend = asCard?.recommend}
        <!-- The question itself, the card's headline (its fourth part):
             no word before it says what kind of ask it is. Every lede of a
             several-question ask stands off the rail's edge by the same
             step, railed or not, so nothing moves as the rail does. -->
        <p
          data-slot="lede"
          class={[
            "type-body font-medium text-tx max-w-measure wrap-anywhere text-pretty group-data-railed/body:ps-space-2",
            qi > 0 && "mt-space-4",
          ]}
          id="{claimId}-q{qi}"
          bind:this={ledes[qi]}
        >
          {q.question}
        </p>
        <!-- The thing he judges, once for the question: a picture, a
             command or a diff verbatim, a diagram. -->
        {#if asCard?.shows}
          <div class="mt-space-2 min-w-0" data-slot="shows">
            <AskShown
              instanceId={request.instanceId}
              place={{ ask: request.requestId, question: qi }}
              shown={asCard.shows}
            />
          </div>
        {/if}
        <!-- The asker's recommendation: the option, its one reason, and
             what it is unsure of that would change it. -->
        {#if recommend}
          <p
            data-slot="recommend"
            class="mt-space-2 type-body text-tx-2 max-w-measure wrap-anywhere text-pretty group-data-railed/body:ps-space-2"
          >
            {decisionsWords.advice(
              recommend.option.replace(RECOMMENDED, ""),
              recommend.why
            )}{#if recommend.doubt}{" "}<span data-slot="doubt"
                >{decisionsWords.doubt(recommend.doubt)}</span
              >{/if}
          </p>
        {/if}
        <!-- An option's words and keycap: in a list or a tile, its name
             with its marks (Recommended, Can't be undone) and what happens
             next under it on the row's text keyline, and the keycap at the
             row's end on the name's first line (the option row's
             `option-end`); in a chip row the same order, the keycap ending
             the chip as the second of its marks (`mark-icon`), so it
             stands on the label's first line as the chip's leading pick
             mark does, the chip's even room from the words on both sides of
             each. An option's label shrinks with its chip and wraps inside
             it. Under a finger there is no key to press, so no keycap: the
             words take the row. -->
        {@const anyMarked = q.options.some(
          (option, at) =>
            recommendedAt(qi, option.label) ||
            asCard?.options[at]?.irreversible === true
        )}
        {#snippet face(
          digit: number,
          label: string,
          next?: string,
          irreversible = false
        )}
          <!-- The option the asker recommends (by its card, or Claude
               Code's "(Recommended)" at its label's end) shows the kit's
               Recommended badge after its name; its answer is the label as
               it came. -->
          {@const recommended = recommendedAt(qi, label)}
          {@const name = label.replace(RECOMMENDED, "")}
          {#if layout !== "chips"}
            <!-- Its name, then its marks on a line of their own (in tiles,
                 a line every tile keeps while any option is marked, so
                 names, marks and what happens next line up across them),
                 then what happens next. -->
            <span class="block min-w-0"
              ><span
                data-slot="opt-label"
                class="block min-w-0 wrap-anywhere text-pretty">{name}</span
              >{#if recommended || irreversible || (layout === "tiles" && anyMarked)}<span
                  class="flex min-h-icon-lg flex-wrap items-center gap-space-1 py-space-1"
                  data-slot="opt-marks"
                  >{#if recommended}<Badge variant="brand"
                      ><span>{decisionsWords.recommended}</span></Badge
                    >{/if}{#if irreversible}<Badge variant="fail"
                      ><span>{decisionsWords.irreversible}</span></Badge
                    >{/if}</span
                >{/if}{#if next}<span
                  data-slot="opt-next"
                  class="block type-meta text-tx-2 wrap-anywhere text-pretty"
                  >{next}</span
                >{/if}</span
            ><span class="mark-cell coarse:hidden" data-slot="option-end"
              ><Kbd data-box look="keycap" reach="keyboard">{digit}</Kbd></span
            >
          {:else}
            <span
              data-slot="opt-label"
              class="min-w-0 wrap-anywhere text-pretty">{name}</span
            >{#if recommended}<Badge variant="brand"
                ><span>{decisionsWords.recommended}</span></Badge
              >{/if}{#if irreversible}<Badge variant="fail"
                ><span>{decisionsWords.irreversible}</span></Badge
              >{/if}<span class="mark-icon coarse:hidden" data-box
              ><Kbd data-box look="keycap">{digit}</Kbd></span
            >
          {/if}
        {/snippet}
        {#if own === 0}
          <!-- A question with no options: its answer is the reader's own
               words, so the field "Other" opens stands open in the
               options' place, the question's one tab stop. -->
          <Input
            data-open-answer
            aria-label={askWords.yourAnswerTo(q.question)}
            class="mt-space-2"
            disabled={!answerable}
            onfocusin={() => {
              current = qi;
              choosing = true;
            }}
            onfocusout={leaveQuestion}
            oninput={(event) => writeOther(q, event.currentTarget.value)}
            onkeydown={ownEnter}
            placeholder={askWords.yourAnswer}
            value={others[q.question] ?? ""}
          />
        {:else}
          <!-- One tab stop per question; focus in it makes it the one the
             digits answer, and the rail moves to it. The options are the
             kit's option group (ui/option-group: a row of option chips; in
             the list form one full-width row per option: its mark in the
             lead column, the words in the rest, which may shrink to nothing
             and wrap, and the keycap's cell at the row's end on the label's
             first line; options that show themselves, a look question's,
             the kit's tiles, each what it shows in its own well over its
             name and what happens next, as a reply's Pick draws them). The
             chips stand flush in a scroller that clips (the body), so each
             option's ring sits on its own border box (The One Ring Rule),
             as the kit's option draws it. The card only sets where it
             sits. Other answers this step in his own words; Wrong
             direction says the whole approach is wrong. -->
          <OptionGroup
            aria-labelledby="{claimId}-q{qi}"
            class="mt-space-3"
            {layout}
            multiple={q.multiSelect}
            onenter={enter}
            onfocusin={() => {
              current = qi;
              choosing = true;
            }}
            onfocusout={leaveQuestion}
            rows={tiles ? "shown" : undefined}
            style={tiles
              ? `--tiles-cols: ${tileTracks(Math.min(own, 2), "calc(var(--spacing) * 60)")}; --tiles-cols-phone: minmax(0, 1fr)`
              : undefined}
            bind:value={
              () => pressedOf(q, qi),
              (labels) =>
                q.multiSelect
                  ? setMulti(qi, labels)
                  : setSingle(
                      qi,
                      labels.find((l) => l !== OTHER && l !== DIRECTION) ?? ""
                    )
            }
          >
            {#each q.options as opt, i (opt.label)}
              {@const option = asCard?.options[i]}
              {#if tiles && option?.shows}
                {@const optionShows = option.shows}
                <OptionShown
                  digit={i < 9 ? i + 1 : undefined}
                  value={opt.label}
                >
                  {#snippet picture()}
                    <AskShown
                      compact
                      instanceId={request.instanceId}
                      place={{
                        ask: request.requestId,
                        question: qi,
                        option: i,
                      }}
                      shown={optionShows}
                    />
                  {/snippet}
                  {@render face(
                    i + 1,
                    opt.label,
                    opt.description?.trim(),
                    option.irreversible
                  )}
                </OptionShown>
              {:else}
                <OptionGroupItem
                  digit={i < 9 ? i + 1 : undefined}
                  value={opt.label}
                >
                  {@render face(
                    i + 1,
                    opt.label,
                    opt.description?.trim(),
                    option?.irreversible
                  )}
                </OptionGroupItem>
              {/if}
            {/each}
            <!-- The reader's own answer, written in the field it opens:
                 for this step, or saying the whole direction is wrong. Under
                 tiles, the kit's reply row of chips; in a list or a row of
                 chips, options like the others. -->
            {#if layout === "tiles"}
              <OptionReply
                replies={[
                  {
                    value: OTHER,
                    label: "Other",
                    digit: own + 1,
                    onclick: (event: MouseEvent) => pressOther(event, qi),
                  },
                  ...(askCard
                    ? [
                        {
                          value: DIRECTION,
                          label: askWords.wrongDirection,
                          digit: own + 2,
                          onclick: (event: MouseEvent) =>
                            pressOther(event, qi, true),
                        },
                      ]
                    : []),
                ].filter((reply) => reply.digit < 10)}
              />
            {:else}
              {#if own < 9}
                <OptionGroupItem
                  digit={own + 1}
                  onclick={(event) => pressOther(event, qi)}
                  value={OTHER}
                >
                  {@render face(own + 1, "Other")}
                </OptionGroupItem>
              {/if}
              {#if askCard && own < 8}
                <OptionGroupItem
                  digit={own + 2}
                  onclick={(event) => pressOther(event, qi, true)}
                  value={DIRECTION}
                >
                  {@render face(own + 2, askWords.wrongDirection)}
                </OptionGroupItem>
              {/if}
            {/if}
          </OptionGroup>
          {#if otherAt === qi}
            <!-- The reader's own answer, a field under the choices it stands
               in for, before the card's actions: the kit's field, on the
               step under the choices. -->
            <Input
              data-other
              aria-label={askWords.yourAnswerTo(q.question)}
              class="mt-space-2"
              disabled={!answerable}
              oninput={(event) => writeOther(q, event.currentTarget.value)}
              onkeydown={otherKey}
              placeholder={aimed[q.question]
                ? askWords.wrongDirection
                : askWords.yourAnswer}
              value={others[q.question] ?? ""}
              bind:ref={otherField}
            />
          {/if}
        {/if}
      {/each}
    </div>
    <!-- The answer row, only when it holds something: a card the press
         answers ends on its options, the card's padding under them. Under a
         finger the body's foot (`--hit-reach`) and the row's step keep the
         last option's 44px area clear of Answer's (DESIGN.md, The 44 Touch
         Rule). -->
    {#if !pressAnswers || waiting}
      <div
        data-slot="foot"
        class={[
          footRow,
          "opacity-0 blur-(length:--spacing-space-1) transition-fade-blur motion-safe:translate-y-space-2 group-data-prompt-shown/hitl:opacity-100 group-data-prompt-shown/hitl:translate-none group-data-prompt-shown/hitl:filter-none motion-safe:transition-fade-slide-blur group-data-prompt-shown/hitl:delay-(--part-delay)",
        ]}
        style:--part="2"
        style:--part-delay="calc(var(--part) * calc(var(--duration-fast) / 2))"
      >
        {#if !pressAnswers}
          <!-- Several questions or picks: the one act sends them. -->
          <Button
            variant="primary"
            fit="prompt-wide"
            disabled={disabledOf("answer") || !(out || allAnswered)}
            failed={failedOf("answer")}
            label="Answer"
            onclick={submitQuestion}
            pending={pendingOf("answer")}
            pendingLabel="Answering…"
            size="sm"
          />
        {/if}
        {@render wait()}
      </div>
    {/if}
  {:else}
    {@render title()}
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
        "relative flex-auto min-h-0 min-w-0 opacity-0 blur-(length:--spacing-space-1) transition-fade-blur motion-safe:translate-y-space-2 group-data-prompt-shown/hitl:opacity-100 group-data-prompt-shown/hitl:translate-none group-data-prompt-shown/hitl:filter-none motion-safe:transition-fade-slide-blur group-data-prompt-shown/hitl:delay-(--part-delay)",
      ]}
      style:--part="1"
      style:--part-delay="calc(var(--part) * calc(var(--duration-fast) / 2))"
    >
      <!-- What waits on the answer (core ask-card.ts's second part), in
           CawCo's words (core permission-presentation.ts `waits`): the
           session's turn stopped on it, or this call alone. -->
      {#if presentation.waits}
        <p
          data-slot="waits"
          class="mb-space-2 type-body text-tx-2 max-w-measure wrap-anywhere text-pretty"
        >
          {presentation.waits}
        </p>
      {/if}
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
          class="mt-space-1 type-body text-tx-2 whitespace-pre-line"
        >
          {presentation.detail}
        </p>
      {/if}
      <!-- The command under the reason, in the kit's code well, sunk a step
           into the card as every command and code block is: one line, cut
           with an ellipsis, until its chevron, inside the well, opens it
           whole. -->
      {#if command}
        <div
          class={wellVariants({
            look: "code",
            pad: "line",
            class: "group/cmd mt-space-2 flex items-start gap-space-2",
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
              class="touch-hit flex-none -my-space-1"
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
      <!-- The change itself, open: each diff stands to the token's share of
           the screen and scrolls inside it, so the answer row stays in
           reach. -->
      {#if presentation.changes.length > 0}
        <div class="mt-space-2 flex flex-col gap-space-2">
          {#each presentation.changes as change, i (i)}
            <DiffView
              cap="calc(0.4 * 100dvh)"
              filePath={change.path}
              newContent={change.after}
              oldContent={change.before}
            />
          {/each}
        </div>
      {/if}
      <!-- What joins a starting set and what leaves it: the count's rows
           as tables, the hub's, never an agent's text (SetChangeTable). -->
      {#if presentation.setTables && presentation.setTables.length > 0}
        <div class="mt-space-3 flex flex-col gap-space-3">
          {#each presentation.setTables as table (table.change)}
            <SetChangeTable {table} />
          {/each}
        </div>
      {/if}
      <!-- The rest of the input, shown rather than disclosed: each field's
           name over its value, values that run long scrolling in place. -->
      {#if presentation.fields.length > 0}
        <dl
          class={wellVariants({
            class: "mt-space-3 flex flex-col gap-space-2",
          })}
        >
          {#each presentation.fields as field, i (`${i}:${field.key}`)}
            <div
              data-slot="prompt-field"
              class="flex flex-col gap-space-1 min-w-0"
            >
              <dt class="type-label text-tx-2">
                {field.key}
              </dt>
              <!-- A sentence reads in the body's face; only code is mono. -->
              <dd
                class={[
                  "kit-edge-fade-block max-h-50 overflow-auto text-tx whitespace-pre-wrap break-words",
                  field.kind === "words" ? "type-body" : "type-code",
                ]}
                data-kind={field.kind}
              >
                {field.value}
              </dd>
            </div>
          {/each}
        </dl>
      {/if}
    </div>
    <div
      data-slot="foot"
      class={[
        footRow,
        "opacity-0 blur-(length:--spacing-space-1) transition-fade-blur motion-safe:translate-y-space-2 group-data-prompt-shown/hitl:opacity-100 group-data-prompt-shown/hitl:translate-none group-data-prompt-shown/hitl:filter-none motion-safe:transition-fade-slide-blur group-data-prompt-shown/hitl:delay-(--part-delay)",
      ]}
      style:--part="2"
      style:--part-delay="calc(var(--part) * calc(var(--duration-fast) / 2))"
    >
      <!-- JOURNEY §Triage: the full row width sits between grant and
           refusal. At --spacing-space-2 the two sat 7px apart, close enough that a
           hand aiming at Approve lands on Deny. The gap is unfillable on
           purpose — no third control belongs between a grant and a refusal
           — and --spacing-space-8 is the floor it never falls below when the row is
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
        label="Approve"
        onclick={() => answer("allow")}
        pending={pendingOf("allow")}
        pendingLabel="Approving…"
        size="sm"
        variant="primary"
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
        <div class="basis-full mt-space-6">
          <p class="type-body text-tx-2 mb-space-2 max-w-measure">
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
