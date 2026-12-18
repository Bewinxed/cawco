/**
 * Whether a hand is moving conversations on the phone: a group's tab swipe
 * (gesture.svelte.ts, from the claim until its settle lands) or the deck's
 * two fingers between groups (deck.svelte.ts, from the lift until it sets
 * down). Work no one is waiting on that would run in the frames of the
 * gesture waits for it: a connection wave lands where it was going instead
 * of drawing (wave/distortion-wave.svelte.ts).
 */
import { SvelteSet } from "svelte/reactivity";

/** The gestures moving conversations now, each by its own key. */
const moving = new SvelteSet<object>();

/** The swipes a finger has hold of now, each by its own key: from its claim until it lifts. */
const held = new SvelteSet<object>();

/** What waits for the hands to stop (`whenStill`), in the order it was asked. */
const waiting: (() => void)[] = [];

/** `owner`'s gesture is moving conversations, or has stopped. */
export function swipingBy(owner: object, on: boolean): void {
  if (on) {
    moving.add(owner);
    return;
  }
  moving.delete(owner);
  if (moving.size === 0) {
    for (const then of waiting.splice(0)) {
      then();
    }
  }
}

/** A finger has taken hold of `owner`'s swipe, or let go of it. */
export function holdingBy(owner: object, on: boolean): void {
  if (on) {
    held.add(owner);
  } else {
    held.delete(owner);
  }
}

/**
 * Whether a finger has hold of a swipe: a second one beside it is no pair
 * for the deck, and no pane is built under it (PaneHost). Read in an effect,
 * it is heard as the finger takes hold and lets go.
 */
export const swipeHeld = (): boolean => held.size > 0;

/** Runs `then` now if no hand moves conversations, else once the last gesture has landed. */
export function whenStill(then: () => void): void {
  if (moving.size === 0) {
    then();
  } else {
    waiting.push(then);
  }
}

/** A hand is moving conversations now; read in an effect, it is heard as it starts and stops. */
export const swiping = {
  get now(): boolean {
    return moving.size > 0;
  },
};
