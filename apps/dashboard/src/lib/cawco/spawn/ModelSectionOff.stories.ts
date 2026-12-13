/**
 * New Session's model list when a harness the machine lacks is pressed on
 * its rail: the form on its fleet (model-off-live over
 * new-session-chips-live, fixtures/new-session-fleet.ts, where build-box
 * reports OpenCode not installed), opened from cockpit, each frame on what
 * its presses leave the list showing.
 */
import ModelOffLive from "./model-off-live.svelte";

export default {
  title: "Spawn/Model list, a harness not installed",
  component: ModelOffLive,
  args: { pressed: [], again: 0 },
  parameters: { viewport: 1440, crop: { selector: '[data-slot="model"]' } },
  async beforeEach() {
    const fleet = await import("./fixtures/new-session-fleet");
    const { standHub } = await import("../hub/hub-fixture");
    fleet.seedNewSession();
    await standHub(fleet.newSessionHub);
  },
};

/** Claude Code's models, as the form opens. */
export const Models = {};

/** OpenCode pressed: it isn't on build-box, and Install puts it there. */
export const NotInstalled = { args: { pressed: ["OpenCode"] } };

/** Back to Claude Code from OpenCode: its models again. */
export const BackToModels = {
  args: { pressed: ["OpenCode", "Claude Code"] },
};

/** On to pi from OpenCode: pi's models. */
export const OnToPi = { args: { pressed: ["OpenCode", "pi"] } };

/** OpenCode on a phone: the form as its bottom sheet. */
export const NotInstalledPhone = {
  args: { pressed: ["OpenCode"] },
  parameters: {
    viewport: 390,
    crop: { selector: '[data-slot="drawer-content"]' },
  },
};
