/**
 * The swipe down that puts away a card the composer has grown into: a
 * parked ask's (grown-ask.svelte.ts) and the @ menu's
 * (grown-menu.svelte.ts). The card and the shape round it go with the
 * finger as one (motion/drag `rides`, GrownShape `sink`), its words fading
 * as it sinks into the pill; let go, it folds away or stands back up, and
 * it is dismissed once it has landed, so a finger catches it until then.
 */
import { dragToDismiss, type Rider } from "#lib/platform/motion/drag.svelte.js";
import { holdingBy } from "../workspace/swiping.svelte";
import type { GrownShape } from "./grown";

/** The shape a card stands in, as a finger takes the card. */
export interface Standing {
  /** How tall the card is laid out. */
  height: () => number;
  /** How much of its height it leaves standing, put away. */
  leaves: number;
  /** The shape is brought to the card's height: it changed under the hand, or the hand took it as it grew. */
  refit: () => void;
  shape: GrownShape;
  /** The card still stands in it: folding, or handed on, the shape is no longer the hand's. */
  stands: () => boolean;
}

/** The swipe of the card it is attached to; `standing` is read as a drag starts. */
export const swipeAway =
  ({
    dismiss,
    scrolls,
    standing,
  }: {
    dismiss: () => void;
    /** A scroller in it not at its top keeps the finger. */
    scrolls?: boolean;
    standing: () => Standing | null;
  }) =>
  (card: HTMLElement): (() => void) =>
    dragToDismiss({
      dismiss,
      edge: "bottom",
      fade: () => card,
      // A second finger beside it is no pair for the deck of groups.
      hold: (on) => holdingBy(card, on),
      rides: (): Rider | null => {
        const now = standing();
        if (!now) {
          return null;
        }
        const { height, leaves, refit, shape, stands } = now;
        return {
          reach: height() - leaves,
          stand: (at) => {
            if (stands()) {
              shape.sink(at);
            }
          },
          play: (path, target) =>
            stands() ? shape.sinkAlong(path, target) : [],
          rest: () => {
            if (!(stands() && shape.sunk)) {
              return;
            }
            shape.unsink();
            if (Math.abs(height() - shape.ext) >= 0.5) {
              refit();
            }
          },
        };
      },
      scrolls,
    })(card);
