/**
 * New Session's footer (SessionFooter): lifetime and memory as the kit's
 * segment switches, then Start. The form on its fleet
 * (new-session-chips-live), opened from cockpit, each frame on what its
 * presses leave the footer showing.
 */
import { presses } from "../hub/story-presses";
import NewSessionChipsLive from "./new-session-chips-live.svelte";

/** The footer's n-th switch, from 1: lifetime, then memory. */
const SWITCH = (n: number) =>
  `[data-ns-footer] [data-slot="segment-switch"]:nth-of-type(${n})`;

export default {
  title: "Spawn/New Session footer",
  component: NewSessionChipsLive,
  args: { scenario: "project", again: 0 },
  parameters: { viewport: 1440, crop: { selector: "[data-form-window]" } },
  async beforeEach() {
    const fleet = await import("./fixtures/new-session-fleet");
    const { standHub } = await import("../hub/hub-fixture");
    fleet.seedNewSession();
    await standHub(fleet.newSessionHub);
  },
};

/** Persistent and with memory, as the form opens. */
export const Footer = {};

/** Persistent's own segment pressed: Ephemeral now. */
export const PickedPressed = {
  play: presses(`${SWITCH(1)} [data-state="on"]`),
};

/** The flame pressed: Ephemeral now. */
export const OtherPressed = {
  play: presses(`${SWITCH(1)} [data-state="off"]`),
};

/** Memory pressed twice: back to with memory. */
export const PressedTwice = { play: presses(SWITCH(2), SWITCH(2)) };

/** On a phone: the footer's own line. */
export const Phone = {
  parameters: { viewport: 390, crop: { selector: "[data-form-window]" } },
};
