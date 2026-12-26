/**
 * A new hub's front door (Onboarding) on New Session's fleet: its request,
 * the folders found on the computer, and the way to any other, a popover on
 * a desk and a sheet on a phone.
 */
import { presses } from "../hub/story-presses";
import Onboarding from "./Onboarding.svelte";

/** The last card pressed, and then Browse in what it opened: the folders, listed. */
const openOther = presses("#first-run-folder", "#session-browse");

export default {
  title: "First run/Onboarding",
  component: Onboarding,
  parameters: { viewport: 390 },
  async beforeEach() {
    const fleet = await import("../spawn/fixtures/new-session-fleet");
    const { standHub } = await import("../hub/hub-fixture");
    fleet.seedNewSession();
    await standHub(fleet.newSessionHub);
  },
};

/** On a phone: the first request, and the folder it runs in. */
export const Phone = {};

/** On a phone: another folder, picked in its sheet. */
export const PhoneOther = { from: "Phone", play: openOther };

/** On a desk: the first request, and the folder it runs in. */
export const Desk = { parameters: { viewport: 1440 } };

/** On a desk: another folder, picked in the card's popover. */
export const DeskOther = {
  parameters: { viewport: 1440 },
  play: openOther,
};
