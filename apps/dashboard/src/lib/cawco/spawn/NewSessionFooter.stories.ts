/**
 * New Session's footer (SessionFooter): lifetime and memory as the kit's
 * segment switches, then Start. The form on its fleet
 * (new-session-presses-live over new-session-chips-live), opened from
 * cockpit, each frame on what its presses leave the footer showing.
 */
import NewSessionPressesLive from "./new-session-presses-live.svelte";

/** The footer's n-th switch, from 1: lifetime, then memory. */
const SWITCH = (n: number) =>
  `[data-ns-footer] [data-slot="segment-switch"]:nth-of-type(${n})`;

export default {
  title: "Spawn/New Session footer",
  component: NewSessionPressesLive,
  args: { presses: [], again: 0 },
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
  args: { presses: [`${SWITCH(1)} [data-state="on"]`] },
};

/** The flame pressed: Ephemeral now. */
export const OtherPressed = {
  args: { presses: [`${SWITCH(1)} [data-state="off"]`] },
};

/** Memory pressed twice: back to with memory. */
export const PressedTwice = { args: { presses: [SWITCH(2), SWITCH(2)] } };

/** On a phone: the footer's own line. */
export const Phone = {
  parameters: { viewport: 390, crop: { selector: "[data-form-window]" } },
};
