/**
 * The font switcher in use (Component Story Format 3, live components): the
 * real shell over the parts' fleet (fleet.ts), a conversation open in front,
 * with the Font menu in the rail's settings beside the theme switch. A pick
 * there turns every part to the set's faces at once.
 */
import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import { partsHub } from "#lib/design-board/parts/fleet.js";
import FontSwitcherPart from "./font-switcher-part.svelte";

export default {
  title: "Parts/Font switcher",
  component: FontSwitcherPart,
  parameters: { viewport: 1440 },
  // The parts' hub (fleet.ts): each read a part makes answered, every other read in flight.
  async beforeEach() {
    await standHub(partsHub);
  },
};

/** The screen in the house set, Source Sans 3 with Source Code Pro. */
export const Screen = {};
