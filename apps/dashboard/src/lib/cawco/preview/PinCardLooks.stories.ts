/**
 * A comment pin's card on a previewed page, in the two looks the owner
 * picks between (Component Story Format 3, live components): `look` is the
 * direction, poured out of its pill as today, or the kit's popover on its
 * own mark. Each story is a situation he meets with the thread open; the
 * opening and closing stories play their move, again on each press of
 * Play again. The fixture is pin-card-looks-live.svelte.
 */
import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import PinCardLooksLive from "./pin-card-looks-live.svelte";

export default {
  title: "Comments/A pin's card",
  component: PinCardLooksLive,
  args: { look: "poured", play: "open", reply: "", slowed: false, again: 0 },
  parameters: { viewport: "desk" },
  // The hub reached (hub/hub-fixture.ts): the thread's session is read off it.
  async beforeEach() {
    await standHub({});
  },
};

/** Pin 4's thread open beside its price. */
export const ThreadOpen = {};

/** A reply half typed in the thread. */
export const Replying = {
  args: {
    reply: "Moved the per-seat line up a pixel so it shares the price's",
  },
};

/** The pin pressed: its card opens. */
export const Opening = { args: { play: "opens" } };

/** Its card coming out of the pin, held early in the move so the shape it makes can be seen. */
export const ComingOut = { args: { play: "opens", slowed: true } };

/** Close pressed: its card goes. */
export const Closing = { args: { play: "closes" } };
