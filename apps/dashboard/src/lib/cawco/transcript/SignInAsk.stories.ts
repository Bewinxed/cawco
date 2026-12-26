/**
 * An agent's sign-in request, grown out of the composer (Component Story
 * Format 3, live components), with who stays signed in.
 */
import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import { SIGN_IN_ALONE, SIGN_IN_ASK } from "./gate-fixtures";
import ParkedPromptLive from "./parked-prompt-live.svelte";

export default {
  title: "Composer/Sign-in request",
  component: ParkedPromptLive,
  args: { items: [], gate: SIGN_IN_ASK, height: 820 },
  async beforeEach() {
    await standHub({});
  },
};

/** An agent asks you to sign in: the whole project stays signed in unless you change it. */
export const SignIn = {};

/** The agent asked to keep it to itself, and says why. */
export const AgentAsksForLess = { args: { gate: SIGN_IN_ALONE } };
