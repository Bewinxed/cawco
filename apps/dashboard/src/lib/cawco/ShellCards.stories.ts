/**
 * The shell's cards (Component Story Format 3, live components), each open in
 * the real Shell over the parts' fleet with a conversation in front
 * (shell-cards-live.svelte): Jump from each place it opens, and the machines
 * from a control and in the screen's middle. Caw's own card is a phone's
 * (Parts, CawPanel).
 */
import ShellCardsLive from "./shell-cards-live.svelte";

export default {
  title: "Shell/Cards",
  component: ShellCardsLive,
  args: { card: "jump", from: "search" },
  parameters: { viewport: 1440 },
  async beforeEach() {
    // Which card stands is the page's one store (bar-glass): held in this
    // story's own runner, so each opens in its own frame alone.
    await import("#lib/cawco/bar-glass.svelte.js");
    const { sideScenario } =
      await import("#lib/design-board/parts/side-pane-shapes/side-scenario.svelte.js");
    sideScenario.scene = "collapsed";
  },
};

/** Jump, pressed open from the search control. */
export const JumpFromSearch = {};

/** Jump, called with ⌘K while he types in the composer. */
export const JumpFromComposer = { args: { from: "composer" } };

/** Jump, called with ⌘K while nothing is focused. */
export const JumpInTheMiddle = { args: { from: null } };

/** Caw's panel, from his head; a desk opens it from Ask Caw. */
export const Caw = {
  args: { card: "caw", from: "control" },
  parameters: { viewport: 390 },
};

/** The machines, asked for where no control stands for them. */
export const Machines = { args: { card: "machines", from: null } };
