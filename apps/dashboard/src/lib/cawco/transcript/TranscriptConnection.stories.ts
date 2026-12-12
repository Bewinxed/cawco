/**
 * A conversation's connection wave on one live pane (Component Story Format
 * 3): a conversation under way, no ask and no delegates, so the connection
 * is the only thing that moves. The wave rises from under the composer, and
 * the composer grows a row that says the state while it is lost.
 */
import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import { partsHub } from "#lib/design-board/parts/fleet.js";
import ConnectionWaveFrame from "./connection-wave-frame.svelte";

export default {
  title: "Transcript/Connection wave",
  component: ConnectionWaveFrame,
  args: {
    again: 0,
  },
  // The parts' hub (fleet.ts): each read a part makes answered, every other read in flight.
  async beforeEach() {
    await standHub(partsHub);
  },
};

/** The hub drops, the pane holds lost a beat, and the hub comes back. */
export const Pane = {
  name: "Connection lost, then back",
};
