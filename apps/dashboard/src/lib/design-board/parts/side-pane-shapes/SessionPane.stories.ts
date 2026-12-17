/**
 * The session's own pane beside a conversation (tsk-710, shaping), in the
 * real Shell over the parts' fleet (side-pane-live.svelte): a stack of
 * cards that open in place (the owner's pick of the two shapes). Each
 * story is a situation the pane opens in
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

/** What the session changed, every file's diff in one scroll under its pull request. */
export const OnChanges = {
  async beforeEach() {
    const { sideScenario } = await import("./side-scenario.svelte");
    sideScenario.scene = "diff";
  },
};

/** A change of forty-odd files across the app, one of them rewritten long. */
export const ManyChanges = {
  async beforeEach() {
    const { sideScenario } = await import("./side-scenario.svelte");
    sideScenario.scene = "many";
  },
};

/** Its pull request open, and no file differs from the base any more. */
export const NoFilesChanged = {
  async beforeEach() {
    const { sideScenario } = await import("./side-scenario.svelte");
    sideScenario.scene = "clean";
  },
};

/** A quiet session: one file changed and a plan, nothing else yet. */
export const Quiet = {
  async beforeEach() {
    const { sideScenario } = await import("./side-scenario.svelte");
    sideScenario.scene = "quiet";
  },
};

/** The pane put away, its switch over the conversation's corner. */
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
