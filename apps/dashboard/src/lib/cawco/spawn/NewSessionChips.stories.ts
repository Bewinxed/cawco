/**
 * New Session's composer chips, in its real form on its fleet
 * (new-session-chips-live, fixtures/new-session-fleet.ts), drawn in either
 * look (`look`): where it runs as one chip read as an address, with
 * lifetime and context behind an icon beside Attach (`address`); or the
 * machine, project and location chips, with lifetime and context folded
 * into one chip at the row's end (`split`). Each story opens the form on
 * what it is about.
 */
import NewSessionChipsLive from "./new-session-chips-live.svelte";

export default {
  title: "Spawn/New Session chips",
  component: NewSessionChipsLive,
  args: { look: "split", scenario: "project", again: 0 },
  parameters: {
    viewport: 1440,
    crop: { selector: "[data-ns-popover]", pad: 8 },
  },
  // The fleet seeded and the hub reached before the form mounts, so it
  // opens in its first frame.
  async beforeEach() {
    const fleet = await import("./fixtures/new-session-fleet");
    const { standHub } = await import("../hub/hub-fixture");
    fleet.seedNewSession();
    await standHub(fleet.newSessionHub);
  },
};

/** Opened from cockpit: the project fills in the machine and its folder. */
export const ProjectPicked = { args: { scenario: "project" } };

/** Nothing picked yet: the machine is the one pick Start waits on. */
export const NothingPicked = { args: { scenario: "new" } };

/** A machine picked, no project and no folder yet. */
export const MachineOnly = { args: { scenario: "machine" } };

/** Opened as a spin-off: its lifetime changed from the default. */
export const Changed = { args: { scenario: "spin-off" } };

/** On a phone: the form as its bottom sheet, opened from cockpit. */
export const Phone = {
  args: { scenario: "project" },
  parameters: { viewport: 390, crop: { selector: "[data-ns-dialog]", pad: 0 } },
};
