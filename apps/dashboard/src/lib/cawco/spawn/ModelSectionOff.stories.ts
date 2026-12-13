/**
 * New Session's model list when a harness the machine lacks is pressed on
 * its rail: the form on its fleet (new-session-presses-live over
 * new-session-chips-live, fixtures/new-session-fleet.ts, where build-box
 * reports OpenCode not installed), opened from cockpit, each frame on what
 * its presses leave the list showing.
 */
import NewSessionPressesLive from "./new-session-presses-live.svelte";

/** The rail's harness of this name. */
const rail = (name: string) =>
  `[data-slot="model"] [role="radio"][aria-label="${name}"]`;

export default {
  title: "Spawn/Model list, a harness not installed",
  component: NewSessionPressesLive,
  args: { presses: [], again: 0 },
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
export const NotInstalled = { args: { presses: [rail("OpenCode")] } };

/** Back to Claude Code from OpenCode: its models again. */
export const BackToModels = {
  args: { presses: [rail("OpenCode"), rail("Claude Code")] },
};

/** On to pi from OpenCode: pi's models. */
export const OnToPi = { args: { presses: [rail("OpenCode"), rail("pi")] } };

/** OpenCode on a phone: the form as its bottom sheet. */
export const NotInstalledPhone = {
  args: { presses: [rail("OpenCode")] },
  parameters: {
    viewport: 390,
    crop: { selector: '[data-slot="drawer-content"]' },
  },
};
