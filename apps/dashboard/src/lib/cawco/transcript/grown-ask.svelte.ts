/**
 * A parked ask (a permission, a question, a pick) is the composer itself
 * while it waits: it stands on the composer's stack (composer-stack.svelte.ts),
 * grown out of the pill as its front card, the pill under it still the
 * composer, its words and its Send in reach (the owner, 2026-12-06). What
 * this keeps is what is about asks alone: which one is drawn, whether the
 * reader folded it to its bar, the field's keys taken as it comes and given
 * back once it has folded. Which of those waiting it is, and the walk from
 * one to the next, is the run's (ask-run.svelte.ts).
 *
 * An ask the reader has minimized (minimized-cards.svelte.ts) leaves
 * the stack, its run with it: it folds back into the pill exactly as for an
 * answer, and stands as a one-line bar in the pill's own first row
 * (card-bar.svelte.ts), until the bar is pressed, when it comes up again. Nothing
 * is answered either way: the ask stays parked on the hub, as it does on
 * iOS. A hand folds it too, pulling the card down (ComposerStack `drawer`).
 */

import type { ChangingQuestion } from "@cawco/core/changing";
import type { ChoiceEntry } from "@cawco/core/choices";
import type { CanvasPiece, PreviewPiece } from "@cawco/core/option-pieces";
import {
  type ParkedCard,
  type ParkedDirection,
  type ParkedItem,
  type ParkedPick,
  parkedId,
} from "@cawco/core/parked";
import { questionsOf } from "@cawco/core/question";
import { plainReferences } from "@cawco/core/reference-faces";
import type { PermissionResult } from "@cawco/core/session-messages";
import { askWords } from "@cawco/core/words/asks";
import { parkedWords } from "@cawco/core/words/parked";
import { type Snippet, tick, untrack } from "svelte";
import { track } from "#lib/platform/track.js";
import { parkedCardReads } from "../decisions/host/card-props";
import type { AnswerHeard, HeardWidths } from "../decisions/host/page.svelte";
import type { RowDrawn } from "../decisions/host/row-drawn";
import {
  directionsDrawn,
  widestDrawn,
  widestKnown,
} from "../graph/directions-drawn";
import { minimizedCards } from "../minimized-cards.svelte";
import { cardDraws, cardRow, sharedRow, widerRow } from "../parked/card-row";
import type { PendingPermission } from "../stores/sessions.svelte";
import type { AskRun } from "./ask-run.svelte";
import { askSize } from "./ask-size.svelte";
import type { BarredCard } from "./card-bar.svelte";

/** What every ask parked on a composer carries. */
interface AskCommon {
  /**
   * It waited before the person came to its conversation. `folds` on a
   * screen that folds what waited (a phone's): it stands as its bar, folded
   * in the pill, while its conversation isn't in front and until the page
   * knows what waited. `stands` elsewhere, while the page is still arriving:
   * the composer grows into it from the stack's build, as it will once the
   * page knows, so it never rises after the page.
   */
  arriving?: "folds" | "stands";
  /** Who asks, as the conversation names its agent ("Caw" in a project's conversation). */
  asker: string;
  /** The other session that asks it, by name; null where the conversation's own agent does. */
  from: string | null;
  /** Its bar pressed while it stands folded by `arriving`, which no minimize of the reader's made. */
  onraise?: () => void;
  /** Every ask waiting with it, itself among them, and the walk between them. */
  run: AskRun;
  /** What it asks about is being worked on, its card up all the same: its head says so (core changing.ts). */
  workedOn?: ChangingQuestion;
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
  /** A direction of a pick, drawn from its design's build (DirectionDrawing), and what hears it answer where its story does. */
  drawing: Snippet<[ParkedPick, ParkedDirection, AnswerHeard | undefined]>;
  /** Picked where it lives while it stood here: what, said before it folds. */
  elsewhere: string | null;
  item: ParkedItem;
  kind: "parked";
  onanswered: () => void;
  onchoose: (
    card: string,
    change: { options: string[] } | { note: string } | { value: unknown }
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
  /** A canvas or a live preview an option of a card shows, drawn from what the hub says of it now (parked/CardPiece). */
  piece: Snippet<[ParkedCard, CanvasPiece | PreviewPiece]>;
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
 * The ask a conversation's composer stands at, one of those waiting: the
 * composer grows into it until it is answered or withdrawn.
 */
export type ComposerAsk = PermissionAsk | ParkedAsk;

/** An ask's id, one per ask whatever its kind: what its minimize and its run name it by. */
export const askIdOf = (ask: ComposerAsk): string =>
  ask.kind === "parked" ? parkedId(ask.item) : ask.request.requestId;

/** What an ask asks, in one line: its bar's words while it is minimized. */
export const askSummaryOf = (ask: ComposerAsk): string => {
  if (ask.kind === "parked") {
    return plainReferences(
      ask.item.kind === "directions" ? ask.item.ask : ask.item.card.question
    );
  }
  const [first] = questionsOf(ask.request.toolName, ask.request.input) ?? [];
  return (
    plainReferences(first?.question ?? "") ||
    first?.header ||
    ask.request.presentation.summary
  );
};

/** An ask's bar's and small form's name: brings it back up. */
export const askShowsOf = (ask: ComposerAsk): string => {
  const summary = askSummaryOf(ask);
  if (ask.kind === "parked") {
    return parkedWords.minimizedLabel(ask.asker, summary);
  }
  return questionsOf(ask.request.toolName, ask.request.input)
    ? askWords.showQuestion(ask.asker, summary)
    : askWords.showRequest(ask.asker, summary);
};

/** A question has something to read before its answer: its context (Prompt `reads`). */
export const questionReads = (
  question: { context?: string } | undefined
): boolean => !!question?.context?.trim();

/** A pick has something to read beside its answer: the reason of a card of words (ParkedPrompt `reads`). A card that shows something gives it the width, its reason under the options as on its page. */
export const parkedReads = (item: ParkedItem): boolean =>
  item.kind === "card" &&
  parkedCardReads(item.card).length > 0 &&
  !cardDraws(item);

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

/**
 * The row of drawings `item` puts side by side, as the hub knows their
 * sizes, and as their wells say them once they have (`heard`; what a card's
 * options share, `shared`); null for a
 * card of words, whole screens (named, never drawn here), and a row whose
 * widths nobody knows yet.
 */
export const rowDrawnOf = (
  item: ParkedItem,
  heard?: HeardWidths,
  shared?: HeardWidths
): RowDrawn | null => {
  if (item.kind === "card") {
    return widerRow(cardRow(item, heard), sharedRow(item, shared));
  }
  const widest = heard
    ? widestDrawn(item.directions, heard)
    : widestKnown(item.directions);
  return item.pick !== "enlarged" && widest > 0
    ? {
        count: directionsDrawn(item.directions).length,
        of: "designs",
        widest,
      }
    : null;
};

/** The row of drawings the ask puts side by side as it first stands, as the hub knows their sizes: the composer's first paint stands wide enough for it (ComposerStack `widened`). */
export const askDrawsOf = (ask: ComposerAsk): RowDrawn | null =>
  ask.kind === "parked" ? rowDrawnOf(ask.item) : null;

/**
 * The ask can fold to its bar: a question, a pick parked here, or any ask
 * with others waiting, whose run folds whole. A permission alone holds its
 * agent's turn, and stands until it is answered.
 */
export const askParksOf = (ask: ComposerAsk): boolean =>
  ask.kind === "parked" ||
  ask.run.waiting.length > 1 ||
  !!questionsOf(ask.request.toolName, ask.request.input);

/**
 * The ask stands as its bar, folded in the pill on the composer's stack:
 * the reader minimized it, or it waited before the person came on a screen
 * that folds what waited (`arriving`).
 */
export const askFoldedOf = (ask: ComposerAsk): boolean =>
  askParksOf(ask) &&
  (ask.arriving === "folds" || minimizedCards.has(askIdOf(ask)));

/** The key an ask stands on the composer's stack by. */
export const askKeyOf = (ask: ComposerAsk): string => `ask:${askIdOf(ask)}`;

export interface GrownAskParts {
  /** The ask parked on this conversation; none with none. */
  ask: () => ComposerAsk | null;
  /** The ask's card on the composer's stack in the conversation written to, by its key (`askKeyOf`); none while it stands on none. */
  card: (key: string) => BarredCard | undefined;
  field: () => HTMLDivElement | null;
  /** The composer's stack holds an ask in the conversation written to, from its arrival until its fold has landed. */
  holds: () => boolean;
}

export class GrownAsk {
  readonly #parts: GrownAskParts;
  /** The parked ask can fold to its bar (`askParksOf`). */
  readonly askParks = $derived.by(() => {
    const ask = this.#parts.ask();
    return !!ask && askParksOf(ask);
  });
  /** The parked ask stands as its bar: the reader minimized it here, or it waited before they came (`arriving`). */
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
  /** The field had the keys when the ask came up: it has them back after. */
  #askRefocus: boolean;

  constructor(parts: GrownAskParts) {
    this.#parts = parts;
    this.#askRefocus = false;

    // Another ask to grow into: what else grows out of the pill puts itself
    // away, and the field's keys are taken.
    let was: string | null = null;
    $effect(() => {
      const id = this.askId;
      untrack(() => {
        if (id === was) {
          return;
        }
        const came = was === null && id !== null;
        was = id;
        if (id === null) {
          // Minimized, the question folds away but is still parked: the
          // keys stay where the reader put them, on the bar.
          if (this.minimized) {
            this.#askRefocus = false;
          }
          return;
        }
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
        parts.card(askKeyOf(ask))?.readHeight();
      });
    });

    // Its fold has landed: the keys go back to the field they came from.
    let open = false;
    $effect(() => {
      const stood = open;
      open = this.askOpen;
      if (open || !stood) {
        return;
      }
      untrack(() => {
        if (this.#askRefocus) {
          this.#askRefocus = false;
          // Once the field's label is no longer inert: focus does not land
          // in an inert subtree.
          tick().then(() => {
            // Never under a finger, where it brings up the keyboard unasked.
            if (!this.askOpen && matchMedia("(pointer: fine)").matches) {
              this.#parts.field()?.focus();
            }
          });
        }
      });
    });
  }
}
