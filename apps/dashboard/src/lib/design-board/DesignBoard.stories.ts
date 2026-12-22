/**
 * CawCo's design system board (Component Story Format 3, live components):
 * every kit component the shipped dashboard draws, each in the states its
 * own states file holds, each drawn once, in the scheme and at the width the
 * graph's selectors set.
 */
import { REFERENCES_HUB } from "#lib/cawco/fixtures/references.js";
import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import DesignBoard from "./DesignBoard.svelte";

export default {
  title: "Design system/Board",
  component: DesignBoard,
};

/** Every live kit component in its states, each drawn once. */
export const Board = {
  // The workspace started as the app starts it (start.ts), so the stores
  // that follow its tabs have them to follow when the conversation frame
  // reads its transcript.
  async beforeEach() {
    const { startWorkspace } =
      await import("#lib/cawco/workspace/workspace.svelte.js");
    startWorkspace();
    // The hub reached (hub/hub-fixture.ts): the asks the board draws are
    // live, their buttons as the person presses them, and the
    // conversation's chips read their records.
    await standHub({ http: REFERENCES_HUB });
  },
};
