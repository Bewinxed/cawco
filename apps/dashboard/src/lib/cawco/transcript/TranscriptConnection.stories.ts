/**
 * How a conversation shows its connection lost, as a distortion wave that
 * leaves it grey and dimmed, asked on one live pane (Component Story Format
 * 3): a handful of short turns, no ask and no delegates, so the connection
 * is the only thing that moves. `connection` is the dial: turning it plays
 * the pane's own move from the state before, the wave going out as the
 * connection drops and coming back as it returns. `placement` is the
 * direction: the wave over the whole conversation, or rising from under
 * the composer. It opens on the hub dropped, so each direction's wave plays
 * as it is shown.
 */
import TranscriptStatesFrame, {
  CONNECTION_STATES,
  PLACEMENTS,
} from "./transcript-states-frame.svelte";

export default {
  title: "Transcript/Connection waves",
  component: TranscriptStatesFrame,
  args: {
    connection: "Hub dropped",
    placement: "Wave over the conversation",
    again: 0,
  },
  argTypes: {
    connection: { control: "select", options: Object.keys(CONNECTION_STATES) },
    placement: { control: "select", options: Object.keys(PLACEMENTS) },
  },
};

/** One pane: the connection dial sets its state, the direction where its wave runs. */
export const Pane = {};
