/**
 * New Session's model list when a harness the machine lacks is pressed on
 * its rail: the form on its fleet (new-session-chips-live,
 * fixtures/new-session-fleet.ts, where build-box reports OpenCode not
 * installed), opened from cockpit, each frame on what its presses leave the
 * list showing.
 */
import { presses } from "../hub/story-presses";
import NewSessionChipsLive from "./new-session-chips-live.svelte";

/** The rail's harness of this name. */
const rail = (name: string) =>
  `[data-slot="model"] [role="radio"][aria-label="${name}"]`;

export default {
  title: "Spawn/Model list, a harness not installed",
  component: NewSessionChipsLive,
  args: { scenario: "project", again: 0 },
  parameters: { viewport: 1440, crop: { selector: "[data-form-window]" } },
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
export const NotInstalled = { play: presses(rail("OpenCode")) };

/** Back to Claude Code from OpenCode: its models again. */
export const BackToModels = {
  play: presses(rail("OpenCode"), rail("Claude Code")),
};

/** On to pi from OpenCode: pi's models. */
export const OnToPi = { play: presses(rail("OpenCode"), rail("pi")) };

/** pi with no model picked, and no account that can take one it lists: the list whole, and why under it. */
export const NoneForPi = { play: presses(rail("pi")) };

/** The same on a phone: beside Start, the short of it. */
export const NoneForPiPhone = {
  play: presses(rail("pi")),
  parameters: {
    viewport: 390,
    crop: { selector: "[data-form-window]" },
  },
};

/** OpenCode on a phone: the form as its bottom sheet. */
export const NotInstalledPhone = {
  play: presses(rail("OpenCode")),
  parameters: {
    viewport: 390,
    crop: { selector: "[data-form-window]" },
  },
};
