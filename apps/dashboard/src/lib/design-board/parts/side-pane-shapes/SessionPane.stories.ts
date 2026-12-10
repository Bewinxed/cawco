/**
 * The session's own pane beside a conversation (tsk-710, shaping), in the
 * real Shell over the parts' fleet (side-pane-live.svelte). Its two shapes
 * are the graph's directions (`shape`): a tab per kind, or a stack of
 * cards that open in place. Each story is a situation the pane opens in
 * (side-scenario); at a phone's width the same stories draw the pane as
 * the bottom sheet from the conversation's bar.
 */
import SidePaneLive from "./side-pane-live.svelte";

export default {
  title: "Session pane",
  component: SidePaneLive,
  parameters: { viewport: 1440 },
};

/** Everything the session has besides its conversation, the pane open beside it. */
export const Open = {
  async beforeEach() {
    const { sideScenario } = await import("./side-scenario.svelte");
    sideScenario.scene = "open";
  },
};

/** The preview open in the pane, the page live beside the conversation. */
export const OnPreview = {
  async beforeEach() {
    const { sideScenario } = await import("./side-scenario.svelte");
    sideScenario.scene = "preview";
  },
};

/** One changed file's diff open in the pane. */
export const OnDiff = {
  async beforeEach() {
    const { sideScenario } = await import("./side-scenario.svelte");
    sideScenario.scene = "diff";
  },
};

/** A quiet session: one file changed and a plan, nothing else yet. */
export const Quiet = {
  async beforeEach() {
    const { sideScenario } = await import("./side-scenario.svelte");
    sideScenario.scene = "quiet";
  },
};

/** The pane put away, its kinds a strip of glyphs and counts. */
export const PutAway = {
  async beforeEach() {
    const { sideScenario } = await import("./side-scenario.svelte");
    sideScenario.scene = "collapsed";
  },
};

/** Caw's panel floating over the screen, the pane beside the conversation. */
export const CawOver = {
  async beforeEach() {
    const { sideScenario } = await import("./side-scenario.svelte");
    sideScenario.scene = "caw";
  },
};
