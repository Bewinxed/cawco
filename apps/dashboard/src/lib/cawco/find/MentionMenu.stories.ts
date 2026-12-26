/**
 * The @ menu open over the composer in a conversation (Component Story
 * Format 3, live components), on what the hub answers for the words typed
 * (mention-fixture.ts).
 */
import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import { holdPlaces, MENTIONS_HUB } from "./mention-fixture";
import MentionMenuLive from "./mention-menu-live.svelte";

export default {
  title: "Composer/@ menu",
  component: MentionMenuLive,
  args: { typed: "", again: 0 },
  async beforeEach() {
    await standHub({ http: MENTIONS_HUB });
    await holdPlaces();
  },
};

/** I typed "@": sessions, tasks and machines to name, the last at work first. */
export const Offered = {};

/** Two sessions share a title, and I want the one on the other machine. */
export const SameTitle = { args: { typed: "fix tray" } };

/** I typed "page", and it offers pages, routines, a commit, a file and a project too. */
export const EveryKind = { args: { typed: "page" } };

/** Nothing goes by the words I typed. */
export const NoMatch = { args: { typed: "nsenter" } };
