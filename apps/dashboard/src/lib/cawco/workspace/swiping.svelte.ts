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

/** `owner`'s gesture is moving conversations, or has stopped. */
export function swipingBy(owner: object, on: boolean): void {
  if (on) {
    moving.add(owner);
  } else {
    moving.delete(owner);
  }
}

/** A hand is moving conversations now; read in an effect, it is heard as it starts and stops. */
export const swiping = {
  get now(): boolean {
    return moving.size > 0;
  },
};
