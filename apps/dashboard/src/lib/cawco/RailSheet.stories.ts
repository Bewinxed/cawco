/**
 * The kit's Sheet (Component Story Format 3, live components) in a frame of
 * its own (rail-sheet-frame), as the app opens it: the phone's sidebar, open
 * from the left over its scrim, the real Sidebar in it. It stands beside the
 * Sidebar, not in the kit's folder, since the kit imports nothing that
 * imports the kit.
 */
import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import RailSheetFrame from "./rail-sheet-frame.svelte";

export default {
  title: "Kit/Sheet",
  component: RailSheetFrame,
  args: { height: 720 },
  parameters: { viewport: 390 },
  // The hub reached (hub/hub-fixture.ts): it takes every command and answers no control, so the rail reads its rows as live.
  async beforeEach() {
    await standHub({});
  },
};

/** Open from the left, as the phone's navigation. */
export const FromTheLeft = {};
