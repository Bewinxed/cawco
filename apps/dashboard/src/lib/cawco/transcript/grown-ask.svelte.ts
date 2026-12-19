/**
 * A parked ask (a permission, a question, a pick) is the composer itself
 * while it waits: it stands on the composer's stack (composer-stack.svelte.ts),
 * grown out of the pill as its front card, the pill under it still the
 * composer, its words and its Send in reach (the owner, 2026-12-06). What
 * this keeps is what is about asks alone: which one is drawn, whether the
 * reader folded it to its bar, its place in the run ("2 of 3"), the field's
 * keys taken as it comes and given back once it has folded, and the
 * finger's pull that folds it.
 *
 * A question the reader has minimized (minimized-asks.svelte.ts) leaves
 * the stack: it folds back into the pill exactly as for an answer, and the
 * question stands as a one-line bar, the pill's own first row
 * (`askedBar`), until the bar is pressed, when it comes up again. Nothing
 * is answered either way: the ask stays parked on the hub, as it does on
 * iOS. A finger folds it too, pulling the card down (`swipe`): the card's
 * ground goes with it as far as the top of the bar it leaves, where the
 * fold takes it on.
 */
import type { ChoiceEntry } from "@cawco/core/choices";
import {
  type ParkedDirection,
  type ParkedItem,
  type ParkedPick,
  parkedId,
} from "@cawco/core/parked";
import { questionsOf } from "@cawco/core/question";
import type { PermissionResult } from "@cawco/core/session-messages";
import { type Snippet, tick, untrack } from "svelte";
import { dur } from "#lib/platform/motion/curves.svelte.js";
import { track } from "#lib/platform/track.js";
import { minimizedAsks } from "../minimized-asks.svelte";
import type { PendingPermission } from "../stores/sessions.svelte";
import { askSize } from "./ask-size.svelte";
import type { ComposerDraft } from "./composer-draft.svelte";
import { type Standing, swipeAway } from "./grown-swipe";

/** What every ask parked on a composer carries. */
interface AskCommon {
  /**
   * It waited before the page came, which is still arriving. `folds` where
   * the page folds what waited on arrival (a phone's screen): it stands as
   * its bar, folded in the pill, until the page knows what waited.
   * `stands` elsewhere: the composer grows into it from the stack's build,
   * as it will once the page knows, so it never rises after the page.
   */
  arriving?: "folds" | "stands";
  /** Who asks, as the conversation names its agent ("Caw" in a project's conversation). */
  asker: string;
  /** The asks waiting behind this one, by their ids (`askIdOf`). */
  behind: readonly string[];
}

/**
 * A pick the session put to the person outside a tool call (core
 * parked.ts): a design's directions or a decision card, answered in the
 * composer as where it lives (ParkedPrompt) or in the person's own words.
 * It folds to its bar as a question does.
 */
export interface ParkedAsk extends AskCommon {
  /** Its artifact's choices as its doc holds them now. */
  choices: Record<string, ChoiceEntry>;
  /** A direction of a pick, drawn from its design's build (DirectionDrawing). */
  drawing: Snippet<[ParkedPick, ParkedDirection]>;
  /** Picked where it lives while it stood here: what, said before it folds. */
  elsewhere: string | null;
  item: ParkedItem;
  kind: "parked";
  onanswered: () => void;
  onchoose: (
    card: string,
    change: { options: string[] } | { note: string }
  ) => string | null;
  /**
   * Its design opened at full size on its graph, at direction `key` (none:
   * as it stands), on the panel of the conversation the composer writes to,
   * whichever session made the design: the card's open and each option's
   * expand. Why it was not opened, in words, else null.
   */
  onopen: (key: string | null) => Promise<string | null>;
  onpick: (file: string) => string | null;
  /** Answered in the person's own words, with no pick; a sentence when it was not kept. */
  onwords: (words: string) => string | null;
}

/**
 * A permission or a question the session's turn is parked on: the
 * composer grows into it until it is answered or withdrawn.
 */
export interface PermissionAsk extends AskCommon {
  kind?: "permission";
  /** Submits its answer; the id of the command it went out as (Prompt). */
  onanswer: (result: PermissionResult) => string | null;
  /**
   * A browser ask taken over from here that a delegate asked: the hub
   * opened the browser in that delegate's panel, and this takes the
   * person there (Prompt).
   */
  ontaken?: () => void;
  request: PendingPermission;
}

/**
 * The ask a conversation has parked on its composer, the first of those
 * waiting: the composer grows into it until it is answered or withdrawn.
 */
export type ComposerAsk = PermissionAsk | ParkedAsk;

/** An ask's id, one per ask whatever its kind: what its minimize and its place in the run name it by. */
export const askIdOf = (ask: ComposerAsk): string =>
  ask.kind === "parked" ? parkedId(ask.item) : ask.request.requestId;

/** What an ask asks, in one line: its bar's words while it is minimized. */
export const askSummaryOf = (ask: ComposerAsk): string => {
  if (ask.kind === "parked") {
    return ask.item.kind === "directions"
      ? ask.item.ask
      : ask.item.card.question;
  }
  const [first] = questionsOf(ask.request.toolName, ask.request.input) ?? [];
  return first?.question || first?.header || ask.request.presentation.summary;
};

/** A question has something to read before its answer: its context (Prompt `reads`). */
export const questionReads = (
  question: { context?: string } | undefined
): boolean => !!question?.context?.trim();

/** A pick has something to read beside its answer: a card's reason (ParkedPrompt `reads`). */
export const parkedReads = (item: ParkedItem): boolean =>
  item.kind === "card" && !!item.card.why;

/**
 * The ask has something to read beside its answer as it first stands (its
 * first question's context, a card's reason): known from what it asks, so
 * the page's HTML draws the composer as wide as the card it reads will
 * stand it (ComposerStack `reads`, Composer `wide`).
 */
export const askReadsOf = (ask: ComposerAsk): boolean =>
  ask.kind === "parked"
    ? parkedReads(ask.item)
    : questionReads(questionsOf(ask.request.toolName, ask.request.input)?.[0]);

/** The ask can fold to its bar: a question, or a pick parked here. */
export const askParksOf = (ask: ComposerAsk): boolean =>
  ask.kind === "parked" ||
  !!questionsOf(ask.request.toolName, ask.request.input);

/**
 * The ask stands as its bar, folded in the pill on the composer's stack:
 * the reader minimized it, or it waited before the page came on a screen
 * that folds what waited (`arriving`).
 */
export const askFoldedOf = (ask: ComposerAsk): boolean =>
  askParksOf(ask) &&
  (ask.arriving === "folds" || minimizedAsks.has(askIdOf(ask)));

/** The key an ask stands on the composer's stack by. */
export const askKeyOf = (ask: ComposerAsk): string => `ask:${askIdOf(ask)}`;

export interface GrownAskParts {
  /** The ask parked on this conversation; none with none. */
  ask: () => ComposerAsk | null;
  /** The ask's card on the composer's stack in the conversation written to, by its key (`askKeyOf`); none while it stands on none. */
  card: (key: string) => AskCard | undefined;
  draft: () => ComposerDraft;
  field: () => HTMLDivElement | null;
  /** The keys that were in a card going down go to `to`, on the layout of the frame that draws it (ComposerStack `handBack`). */
  handBack: (key: string, to: HTMLElement | null) => void;
  /** The card a hand pulls down, by its key: its ground goes with the hand (ComposerStack `hold`). */
  hold: (key: string) => Omit<Standing, "leaves"> | null;
  /** The composer's stack holds an ask in the conversation written to, from its arrival until its fold has landed. */
  holds: () => boolean;
  shell: () => HTMLElement | undefined;
}

/** What of its card on the stack an ask reads. */
interface AskCard {
  /** Its body, as tall as it lays out. */
  body: HTMLElement | null;
  /** The card, which the keys may be in. */
  el: HTMLElement | null;
  height: number | null;
}

export class GrownAsk {
  /** The minimized question's bar. */
  askedChip = $state<HTMLButtonElement>();
  readonly #parts: GrownAskParts;
  /** The questions the parked ask puts, if it is a question. */
  readonly askQuestions = $derived.by(() => {
    const ask = this.#parts.ask();
    return ask && ask.kind !== "parked"
      ? questionsOf(ask.request.toolName, ask.request.input)
      : null;
  });
  /** The parked ask can fold to its bar: a question, or a pick parked here. */
  readonly askParks = $derived.by(
    () => !!this.askQuestions || this.#parts.ask()?.kind === "parked"
  );
  /** The parked ask stands as its bar: the reader minimized it here, or the page it waited for is still arriving (`arriving`). */
  readonly minimized = $derived.by(() => {
    const ask = this.#parts.ask();
    return !!(ask && askFoldedOf(ask));
  });
  /** The ask the composer grows into: the parked one, unless it is minimized. */
  readonly grownAsk = $derived.by(() =>
    this.minimized ? null : this.#parts.ask()
  );
  /** The composer holds an ask on its stack, from its arrival until its fold has landed. */
  readonly askOpen = $derived.by(() => this.#parts.holds());
  readonly askId = $derived(this.grownAsk ? askIdOf(this.grownAsk) : null);
  /** Where the ask grown into stands in its run: "2 of 3". */
  readonly askPlace = $derived.by(() => {
    const { grownAsk } = this;
    const run = this.#parts.draft().askRun;
    return grownAsk
      ? { at: run + 1, of: run + 1 + grownAsk.behind.length }
      : null;
  });
  /**
   * A swipe down on the card minimizes it (grown-swipe.ts): on
   * the card of an ask that folds to its bar (Prompt, ParkedPrompt). A
   * scroller in it not at its top keeps the finger.
   */
  readonly swipe = swipeAway({
    dismiss: () => {
      this.#handFolded = true;
      this.minimizeAsk();
    },
    scrolls: true,
    standing: () => this.#standing(),
  });
  /** The card last minimized was folded down to its bar's place by a hand. */
  #handFolded: boolean;
  /** The field had the keys when the ask came up: it has them back after. */
  #askRefocus: boolean;

  constructor(parts: GrownAskParts) {
    this.#parts = parts;
    this.#askRefocus = false;
    this.#handFolded = false;

    // Another ask to grow into: the run's count goes on, what else grows
    // out of the pill puts itself away, and the field's keys are taken.
    let was: string | null = null;
    $effect(() => {
      const id = this.askId;
      untrack(() => {
        if (id === was) {
          return;
        }
        const came = was === null && id !== null;
        was = id;
        this.#countRun();
        if (id === null) {
          // Minimized, the question folds away but is still parked: the
          // keys stay where the reader put them, on the bar.
          if (this.minimized) {
            this.#askRefocus = false;
          }
          return;
        }
        this.#handFolded = false;
        if (came) {
          const field = parts.field();
          if (field && document.activeElement === field) {
            this.#askRefocus = true;
            field.blur();
          }
        }
      });
    });

    // The divider the person holds (AskDivider) sets what is read's width,
    // and so the height a card at its own takes: the card takes it in the
    // same frame, as the event's effects flush. Heard from the card's
    // resize, it stood a frame behind. The stack lands every move at once
    // meanwhile (`still`).
    $effect(() => {
      track(askSize.read);
      untrack(() => {
        const ask = this.grownAsk;
        if (!(ask && askSize.dragging)) {
          return;
        }
        const entry = parts.card(askKeyOf(ask));
        if (entry?.body) {
          entry.height = entry.body.offsetHeight;
        }
      });
    });

    // Its fold has landed: the run is ended, unless only put down, and
    // the keys go back to the field they came from.
    let open = false;
    $effect(() => {
      const stood = open;
      open = this.askOpen;
      if (open || !stood) {
        return;
      }
      untrack(() => {
        if (!this.minimized) {
          this.#parts.draft().askRun = 0;
        }
        if (this.#askRefocus) {
          this.#askRefocus = false;
          // Once the field's label is no longer inert: focus does not land
          // in an inert subtree.
          tick().then(() => {
            if (!this.askOpen) {
              this.#parts.field()?.focus();
            }
          });
        }
      });
    });
  }

  /**
   * The run's count goes on by one as the ask taken up last is done: it no
   * longer waits, up front or behind. One that only stepped back for another
   * (a row of what waits pressed, a newer one over a folded one) still does,
   * and is counted when it is answered.
   */
  #countRun(): void {
    const ask = this.#parts.ask();
    const draft = this.#parts.draft();
    const up = ask ? askIdOf(ask) : null;
    const last = draft.askTaken;
    if (ask && last !== null && last !== up && !ask.behind.includes(last)) {
      draft.askRun += 1;
    }
    draft.askTaken = up;
  }

  /**
   * Folds ask `ask` (by default the one grown into) to its bar; keys that
   * were in its card follow it there, on the layout of the frame that draws
   * the fold (ComposerStack `handBack`): focused in the fold's own flush, the
   * bar shown in it was styled ahead of the frame to be found focusable (8ms
   * at 4x CPU, 390). Asked once the fold's flush has run, over what the card
   * itself hands back. A finger's swipe leaves focus where it was, so no
   * ring is drawn under a touch.
   */
  async minimizeAsk(ask = this.#parts.ask()): Promise<void> {
    if (!ask) {
      return;
    }
    minimizedAsks.set(askIdOf(ask), true);
    await tick();
    this.#parts.handBack(askKeyOf(ask), this.askedChip ?? null);
  }

  /** The card under the hand: its ground goes with it until its fold takes it on. */
  #standing(): Standing | null {
    const ask = this.grownAsk;
    const shell = this.#parts.shell();
    if (!(ask && shell)) {
      return null;
    }
    const held = this.#parts.hold(askKeyOf(ask));
    if (!held) {
      return null;
    }
    const style = getComputedStyle(shell);
    return {
      ...held,
      // The row the bar adds to the pill, with the step under it.
      leaves:
        Number.parseFloat(style.getPropertyValue("--spacing-row-compact")) +
        Number.parseFloat(style.getPropertyValue("--spacing-items")),
    };
  }

  /** How long the card minimized now still covers the bar's place, ms: its whole fold, none once a hand has folded it there. */
  get foldLeft(): number {
    return this.#handFolded ? 0 : dur("--duration-slow");
  }

  restoreAsk(): void {
    const ask = this.#parts.ask();
    if (ask) {
      minimizedAsks.set(askIdOf(ask), false);
    }
  }
}
