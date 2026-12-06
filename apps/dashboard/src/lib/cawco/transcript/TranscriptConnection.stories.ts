/**
 * Where a conversation says its connection (opening, offline, reconnecting,
 * older turns loading, the hub dropped or updating), asked on one live pane
 * (Component Story Format 3): a handful of short turns, no ask and no
 * delegates, so the connection is the only thing that moves. `connection`
 * is the dial: turning it plays the pane's own move from the state before.
 * `placement` is the other dial: the tab's title, the composer's hint, or
 * as the app says it today. It opens on the hub dropped, a state every
 * placement says, so flipping placements shows the difference at rest.
 */
import TranscriptStatesFrame, {
  CONNECTION_STATES,
  PLACEMENTS,
} from "./transcript-states-frame.svelte";

export default {
  title: "Transcript/Where the connection is said",
  component: TranscriptStatesFrame,
  args: { connection: "Hub dropped", placement: "Today" },
  argTypes: {
    connection: { control: "select", options: Object.keys(CONNECTION_STATES) },
    placement: { control: "select", options: Object.keys(PLACEMENTS) },
  },
};

/** One pane: the connection dial sets its state, the placement dial where it is said. */
export const Pane = {};
