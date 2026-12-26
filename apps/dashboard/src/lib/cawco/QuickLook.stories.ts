/**
 * A quick look at a session from its row in the sidebar (Component Story
 * Format 3, live components), in the real Shell: the card beside the row, or
 * at the window's right when it is too tall to stand there. Each story rests
 * the pointer on the session in one state; every other row answers it too.
 */
import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import type { LookedAt } from "./quick-look-fixture";
import QuickLookLive from "./quick-look-live.svelte";

/** The hub with each session's transcript, and the session looked at. */
const at = (session: LookedAt) => async () => {
  const fixture = await import("./quick-look-fixture");
  const { partsHub, seedAccounts } =
    await import("#lib/design-board/parts/fleet.js");
  await standHub({
    http: [
      fixture.quickLookTranscripts,
      fixture.quickLookAnswers,
      ...(partsHub.http ?? []),
    ],
  });
  seedAccounts();
  fixture.looking.at = session;
};

export default {
  title: "Quick look",
  component: QuickLookLive,
  args: { again: 0 },
  parameters: { viewport: 1440 },
};

/** Four things wait for me in one session. */
export const Several = { beforeEach: at("several") };

/** The last thing it said is too long to stand beside its row. */
export const TooTall = {
  beforeEach: at("tall"),
  parameters: { viewport: 900 },
};

/** It asked me one question. */
export const Asked = { beforeEach: at("asked") };

/** It waits for me to approve a command. */
export const Approval = { beforeEach: at("approval") };

/** A session it started asked me something. */
export const DelegateAsked = {
  beforeEach: at("delegateAsked"),
};

/** It's at work. */
export const Working = { beforeEach: at("working") };

/** It finished. */
export const Finished = { beforeEach: at("finished") };

/** It failed. */
export const Failed = { beforeEach: at("failed") };
