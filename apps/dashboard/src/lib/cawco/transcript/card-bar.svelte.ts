/**
 * A card of the composer's stack folded to its bar, a one-line button in the
 * pill's own first row (Composer `asked`): the run of asks, and the away
 * note. Folding and coming back are one thing for both, whether by the
 * card's own minimize, a hand that pulls it down (ComposerStack `drawer`) or
 * a message sent under it, and settle nothing.
 */
import { tick, untrack } from "svelte";
import type { Attachment } from "svelte/attachments";
import { dur } from "#lib/platform/motion/curves.svelte.js";

/** What of its card on the stack a bar reads. */
export interface BarredCard {
  /** Its height read now, on the layout of what has just set it. */
  readHeight: () => void;
  /** It stands whole over the pill, or is on its way: a fold asked now has it to bring down. */
  readonly stands: boolean;
}

export interface CardBarParts {
  /** Its card on the stack in the conversation written to; none while it stands on none. */
  card: () => BarredCard | undefined;
  /** Keeps the card folded (minimized-cards.svelte.ts). */
  fold: () => void;
  folded: () => boolean;
  /** The keys that were in the card going down go to `to`, on the layout of the frame that draws it (ComposerStack `handBack`). */
  handBack: (to: HTMLElement | null) => void;
  /** Brings the card back up. */
  raise: () => void;
}

export class CardBar {
  /** Its button in the pill. */
  chip = $state<HTMLButtonElement>();
  /**
   * On that button. Never `bind:this={of.fold.chip}`: Svelte reads such a
   * path again as it takes the element down, to know where to write its null,
   * and with it all the bar was handed (Composer `bar`), its words among them.
   * A bar goes because its question has gone, so they were asked of no
   * question, and what that threw took the whole composer down.
   */
  readonly keepChip: Attachment<HTMLButtonElement> = (node) => {
    this.chip = node;
    return () => {
      if (this.chip === node) {
        this.chip = undefined;
      }
    };
  };
  readonly #parts: CardBarParts;
  /** The last fold was a hand's, which brought the card down to the bar's place itself. */
  #byHand: boolean;

  constructor(parts: CardBarParts) {
    this.#parts = parts;
    this.#byHand = false;
    // Up again, however it was brought: the next fold is its own.
    $effect.pre(() => {
      if (!parts.folded()) {
        untrack(() => {
          this.#byHand = false;
        });
      }
    });
  }

  /**
   * Folds the card to the bar; keys that were in it follow it there, on the
   * layout of the frame that draws the fold (ComposerStack `handBack`):
   * focused in the fold's own flush, the bar shown in it was styled ahead of
   * the frame to be found focusable (8ms at 4x CPU, 390). Asked once the
   * fold's flush has run, over what the card itself hands back. A finger's
   * swipe leaves focus where it was, so no ring is drawn under a touch.
   */
  async fold({ byHand = false } = {}): Promise<void> {
    this.#byHand = byHand;
    this.#parts.fold();
    await tick();
    this.#parts.handBack(this.chip ?? null);
  }

  /** The card comes back up. */
  raise(): void {
    this.#parts.raise();
  }

  /** How long the card folding now still covers the bar's place, ms: its whole fold; none once a hand has folded it there, or where it never stood. */
  get foldLeft(): number {
    return this.#parts.card()?.stands && !this.#byHand
      ? dur("--duration-slow")
      : 0;
  }
}
