/**
 * Where a conversation says its connection (opening, offline, reconnecting,
 * older turns loading, the hub dropped or updating), asked on one live pane
 * (Component Story Format 3): a handful of short turns, no ask and no
 * delegates, so the connection is the only thing that moves. `connection`
 * is the dial: turning it plays the pane's own move from the state before.
 * Each story is one direction, one place it is said.
 */
import TranscriptStatesFrame, {
  CONNECTION_STATES,
  PLACEMENTS,
} from "./transcript-states-frame.svelte";

export default {
  title: "Transcript/Where the connection is said",
  component: TranscriptStatesFrame,
  args: { connection: "Caught up", placement: "Today" },
  argTypes: {
    connection: { control: "select", options: Object.keys(CONNECTION_STATES) },
    placement: { control: "select", options: Object.keys(PLACEMENTS) },
  },
};

/** The conversation's tab title turns to a glyph and a few words, in its own box. */
export const InTheTitle = { args: { placement: "In the title" } };

/** The composer's hint says it, where you type. */
export const InTheComposer = { args: { placement: "In the composer" } };

/** As the app says it today: the band under the bar and the lines over the composer. */
export const Today = { args: { placement: "Today" } };
