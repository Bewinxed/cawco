/**
 * The live Routines page (ViewRoutines) with Caw's suggestion of the unused
 * skills and servers routine, in the states the person meets it (Component
 * Story Format 3, live components), through its frame (ViewRoutinesFrame).
 * The page stands on one hub (hub/hub-fixture.ts) holding a Cawco-Dev for
 * each state, whose routes routines-fixture answers.
 */
import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import ViewRoutinesFrame from "./fixtures/ViewRoutinesFrame.svelte";
import { ROUTINES_HUB, SUGGESTIONS } from "./routines-fixture";

export default {
  title: "Routines/Routines page",
  component: ViewRoutinesFrame,
  args: { state: "offered" },
  parameters: { viewport: 1440 },
  async beforeEach() {
    await standHub({ http: ROUTINES_HUB });
  },
};

/** Caw suggests a routine as the last row of my list. */
export const Suggested = {};

/** I have no routines yet, and Caw suggests one. */
export const NoRoutinesYet = {
  args: { state: "empty", suggestions: SUGGESTIONS, canTalk: true },
};

/** I turned it on. It sits with my other routines. */
export const TurnedOn = { args: { state: "on" } };

/** On a phone: the block's name whole, its actions on the line under it. */
export const Phone = {
  args: { state: "on", canTalk: true },
  parameters: { viewport: 390 },
};

/** It ran on Monday and delivered. */
export const Ran = { args: { state: "ran" } };
