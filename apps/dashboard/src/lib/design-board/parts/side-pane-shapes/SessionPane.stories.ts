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

/** The agent added 53 skills, and I open Changes to see what they are. */
export const NewSkills = {
  async beforeEach() {
    const { sideScenario } = await import("./side-scenario.svelte");
    sideScenario.scene = "skills";
  },
};

/** The 53 skills with the pane drawn in to 400 px, a few of them viewed. */
export const NewSkillsNarrow = {
  async beforeEach() {
    const { sideScenario } = await import("./side-scenario.svelte");
    sideScenario.scene = "narrow";
  },
};

/** The 53 skills with the pane drawn out to 700 px. */
export const NewSkillsWide = {
  async beforeEach() {
    const { sideScenario } = await import("./side-scenario.svelte");
    sideScenario.scene = "roomy";
  },
};

/** The agent changed 844 files, and I open Changes to see where. */
export const WideChange = {
  async beforeEach() {
    const { sideScenario } = await import("./side-scenario.svelte");
    sideScenario.scene = "wide";
  },
};

/** I am part-way through the 844 files, 172 of them viewed. */
export const PartWay = {
  async beforeEach() {
    const { sideScenario } = await import("./side-scenario.svelte");
    sideScenario.scene = "partway";
  },
};

/** Git could not read what changed. */
export const Unread = {
  async beforeEach() {
    const { sideScenario } = await import("./side-scenario.svelte");
    sideScenario.scene = "unread";
  },
};

/** The change is larger than the page can hold. */
export const TooLarge = {
  async beforeEach() {
    const { sideScenario } = await import("./side-scenario.svelte");
    sideScenario.scene = "large";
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
