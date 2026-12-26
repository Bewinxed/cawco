/**
 * What the composer's two cards of an ask are given: a question, a
 * permission or a browser ask (Prompt), and a parked pick (ParkedPrompt).
 * Each holds a composer of its own, for an answer in the person's own words
 * (OwnAnswer), and stands on the composer's stack, which draws it from what
 * it is handed (composer-parts.ts); so what they take is said here, below
 * both.
 */

import type { ChangingQuestion } from "@cawco/core/changing";
import type { ChoiceEntry } from "@cawco/core/choices";
import type { CanvasPiece, PreviewPiece } from "@cawco/core/option-pieces";
import type {
  ParkedCard,
  ParkedDirection,
  ParkedItem,
  ParkedPick,
} from "@cawco/core/parked";
import type { PermissionResult } from "@cawco/core/session-messages";
import type { Component, Snippet } from "svelte";
import type { AnswerHeard } from "../decisions/host/page.svelte";
import type { PendingPermission } from "../stores/sessions.svelte";
import type { AskRun } from "./ask-run.svelte";

export interface PromptProps {
  /** Who asks, as the conversation names its agent ("Caw" in a project's conversation). */
  asker?: string;
  /** The other session that asks it, by name (a delegate's ask, stood here); null where the conversation's own agent asks, whose mark says which it is. */
  from?: string | null;
  /**
   * Submits this card's answer and hands back the id of the command it went
   * out as — what the wait line reads its stage from. `null` when nothing
   * could be submitted, which leaves the line saying only what the latch and
   * the socket already say.
   */
  onanswer: (result: PermissionResult) => string | null;
  /**
   * Folds the card down to its bar over the composer, answering nothing
   * (minimized-cards.svelte.ts). Given for a question, and for any ask
   * with others waiting; a card without it has no minimize control.
   */
  onminimize?: () => void;
  /** A browser ask taken over: where the person goes to see the browser, when it is not here (Composer `ontaken`). */
  ontaken?: () => void;
  /** The conversation whose composer it grew in: its project is the one the card names. */
  pane?: string;
  request: PendingPermission;
  /** The asks waiting on its conversation, which its head walks; none outside a composer. */
  run?: AskRun;
  /**
   * The card stands under the reply that asks it, in a pin's thread
   * (shaping tsk-521), which already says who asks: no title and no
   * padding of its own. `card`: in a session's card (SessionCard), which
   * names the session: no title, no room of its own over it, a
   * permission's command whole, and what is asked the one line in the
   * label's weight, its options' names in the body's.
   */
  seated?: "thread" | "card" | null;
  /** Whether its controls are the person's: the card stands whole in front (StackCard `up`). */
  shown?: boolean;
  /** What it asks about is being worked on, its card up all the same (core changing.ts). */
  workedOn?: ChangingQuestion;
}

export interface ParkedPromptProps {
  asker?: string;
  /** Its artifact's choices as its doc holds them now: a pick or note made where it lives shows here at once. */
  choices: Record<string, ChoiceEntry>;
  /** A direction of the pick, drawn from its design's build (DirectionDrawing), and what hears it answer where it is the one story that does. */
  drawing: Snippet<[ParkedPick, ParkedDirection, AnswerHeard | undefined]>;
  /** It was answered where it lives while it stood here: what was picked there, said before the composer folds. */
  elsewhere?: string | null;
  /** The other session that asks it, by name (a delegate's ask, stood here); null where the conversation's own agent asks, whose mark says which it is. */
  from?: string | null;
  /** The item, as the hub listed it. */
  item: ParkedItem;
  /** Answered here: the composer folds back and the next comes in. */
  onanswered: () => void;
  /** A card's options picked, its note, or its dials' values under their own key: kept on its page; a sentence when it was not. */
  onchoose: (
    card: string,
    change: { options: string[] } | { note: string } | { value: unknown }
  ) => string | null;
  /** Folds it down to its bar over the composer, answering nothing. */
  onminimize?: () => void;
  /** Its design opened at full size on its graph, at a direction or as it stands, on the panel of the conversation on screen; a sentence when it was not. */
  onopen: (key: string | null) => Promise<string | null>;
  /** A direction picked, by its key: the graph's `picked`; a sentence when it was not kept. */
  onpick: (key: string) => string | null;
  /** Answered here in the person's own words, with no pick: kept on its artifact; a sentence when it was not. */
  onwords: (words: string) => string | null;
  /** The conversation whose composer it grew in. */
  pane?: string;
  /** A canvas or a live preview an option of a card shows (parked/CardPiece). */
  piece: Snippet<[ParkedCard, CanvasPiece | PreviewPiece]>;
  /** The asks waiting on its conversation, which its head walks; none outside a composer. */
  run?: AskRun;
  /** Whether its controls are the person's: the card stands whole in front (StackCard `up`). */
  shown?: boolean;
  /** What it asks about is being worked on, its card up all the same (core changing.ts): its head says so. */
  workedOn?: ChangingQuestion;
}

/** The open questions of a pin's thread, and how each is answered (preview/pin-questions.ts). */
export interface PinQuestions {
  /** The card each is drawn by: the conversation's question card. */
  Card: Component<PromptProps>;
  /** Question `ask` answered: the id of the command it went out as, or null when it is no longer open. */
  onanswer: (ask: string, result: PermissionResult) => string | null;
  /** Each open question, by its ask's id. */
  questions: Record<string, PendingPermission>;
}
