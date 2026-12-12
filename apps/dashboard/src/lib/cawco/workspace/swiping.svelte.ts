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
