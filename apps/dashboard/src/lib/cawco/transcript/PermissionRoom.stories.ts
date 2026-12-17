/**
 * A permission over the conversation (Component Story Format 3, live): the
 * real composer grown into what its agent waits on (parked-prompt-live.svelte),
 * each long enough to scroll inside its card, the conversation in view over it
 * and its answers in view under it.
 */

import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import { BROWSER, LONG_COMMAND, LONG_EDIT, PLAN } from "./gate-fixtures";
import ParkedPromptLive from "./parked-prompt-live.svelte";
import { ASK_ARGS } from "./prompt-ask-fixture";
import { TRIM_REQUEST } from "./set-change-fixture";

export default {
  title: "Composer/Permission",
  component: ParkedPromptLive,
  args: { items: [], gate: LONG_EDIT, height: 820 },
  // The hub reached (hub/hub-fixture.ts): the page's socket met at the
  // network's edge, its board sent.
  async beforeEach() {
    await standHub({});
  },
};

/** An edit of a whole function, its diff scrolling between the line and the answers. */
export const LongEdit = {};

/** A command of many lines, with a standing grant offered. */
export const LongCommand = { args: { gate: LONG_COMMAND } };

/** A plan to read before the work starts. */
export const Plan = { args: { gate: PLAN } };

/** 43 skills and servers to leave a starting set. */
export const LongTable = { args: { gate: TRIM_REQUEST } };

/** A short command: the card is as tall as it says. */
export const ShortCommand = { args: { gate: ASK_ARGS.request } };

/** The agent needs me in its browser. */
export const Browser = { args: { gate: BROWSER } };
