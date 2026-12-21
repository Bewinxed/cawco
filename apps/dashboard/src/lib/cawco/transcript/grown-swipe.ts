/**
 * The drawer gesture of a card the composer has grown into: each card on the
 * composer's stack (ComposerStack `drawer`) and the @ menu's in the stack's
 * straight card (ComposerStack `straight`). Pulled down, the
 * card and what draws it go with the finger as one (motion/drag `rides`),
 * its words fading as it sinks into the pill; let go, it folds away or
 * stands back up, and it is dismissed once it has landed, so a finger
 * catches it until then. A card that no hand puts away gives a little and
 * comes back, its words whole. By the parts that size it (`sizes`), the same
 * pull makes it shorter first, down to its least.
 */
import {
  dragToDismiss,
  type Rider,
  type Sizes,
} from "#lib/platform/motion/drag.svelte.js";
import { holdingBy } from "../workspace/swiping.svelte";

/** What draws a card, as a finger takes the card. */
export interface Standing {
  /** How tall the card is laid out. */
  height: () => number;
  /** How much of its height it leaves standing, put away. */
  leaves: number;
  /** The hand is done with it: it stands where it stood, brought to the card's height. */
  rest: () => void;
  /** Drawn `at` px down toward the pill, under the hand. */
  sink: (at: number) => void;
  /** The card still stands in it: folding, or handed on, it is no longer the hand's. */
  stands: () => boolean;
}

/** The gesture of the card it is attached to; `standing` is read as a drag starts. */
export const swipeAway =
  ({
    dismiss,
    hold,
    scrolls,
    sizes,
    standing,
  }: {
    /** Puts it away; none where only its answer ends it. */
    dismiss?: () => void;
    /** A hand has taken hold of it, or let go. */
    hold?: (on: boolean) => void;
    /** A scroller in it not at its top keeps the finger. */
    scrolls?: boolean;
    sizes?: Sizes;
    standing: () => Standing | null;
  }) =>
  (card: HTMLElement): (() => void) =>
    dragToDismiss({
      dismiss,
      edge: "bottom",
      fade: dismiss && (() => card),
      hold: (on) => {
        // A second finger beside it is no pair for the deck of groups.
        holdingBy(card, on);
        hold?.(on);
      },
      rides: (): Rider | null => {
        const now = standing();
        if (!now) {
          return null;
        }
        const { height, leaves, rest, sink, stands } = now;
        return {
          reach: height() - leaves,
          stand: (at) => {
            if (stands()) {
              sink(at);
            }
          },
          rest: () => {
            if (stands()) {
              rest();
            }
          },
        };
      },
      scrolls,
      sizes,
    })(card);
