/**
 * New Session's Location, in its form on its fleet
 * (new-session-presses-live): on a phone the sheet's own step, on a desk
 * the chip's popover, each frame on what its presses leave it showing.
 */
import NewSessionPressesLive from "./new-session-presses-live.svelte";

const CHIP = "#session-location";
const BROWSE = "#session-browse";
/** The project's folder let go, so another can be picked. */
const OVERRIDE = '[data-slot="location-section-field"] #session-dir ~ button';
/** The step's first source, Repository. */
const REPOSITORY =
  '[data-slot="location-step"] [data-tab-index="0"] [data-hit]';

export default {
  title: "Spawn/New Session location",
  component: NewSessionPressesLive,
  args: { presses: [CHIP], again: 0 },
  parameters: { viewport: 390, crop: { selector: "[data-form-window]" } },
  async beforeEach() {
    const fleet = await import("./fixtures/new-session-fleet");
    const { standHub } = await import("../hub/hub-fixture");
    fleet.seedNewSession();
    await standHub(fleet.newSessionHub);
  },
};

/** On a phone: the step, on the folder the project works in. */
export const Step = {};

/** On a phone: the folders open, one of them to work in. */
export const Folders = { args: { presses: [CHIP, OVERRIDE, BROWSE] } };

/** On a phone: a repository to clone, and where it goes. */
export const Repository = { args: { presses: [CHIP, REPOSITORY] } };

/** On a desk: the chip's popover, its folders open. */
export const Desk = {
  args: { presses: [CHIP, OVERRIDE, BROWSE] },
  parameters: { viewport: 1440, crop: { selector: "[data-form-window]" } },
};
