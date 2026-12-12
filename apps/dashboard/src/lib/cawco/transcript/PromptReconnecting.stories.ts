/**
 * The ask in the composer's grown shape (Prompt.stories.ts) while the hub
 * is away: the page's socket open and the hub's board never sent
 * (hub/hub-fixture.ts `reach`), so the page is still reaching the hub.
 */

import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import Prompt from "./Prompt.svelte";
import { ASK_ARGS } from "./prompt-ask-fixture";

export default {
  title: "Transcript/Ask, hub away",
  component: Prompt,
  args: ASK_ARGS,
  parameters: { viewport: 400 },
  async beforeEach() {
    await standHub({ reach: "unreached" });
  },
};

/** The hub away: Caw's ask held, its buttons dimmed, Reconnecting under them. */
export const Reconnecting = {};
