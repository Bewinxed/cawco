/**
 * Where a conversation's connection wave plays, picked on one live pane
 * (Component Story Format 3): a handful of short turns, no ask and no
 * delegates, so the connection is the only thing that moves. It plays the
 * whole arc the wave is judged on: the hub drops and the wave goes out,
 * the pane holds lost while its line is read, and the hub comes back and
 * the wave with it. `placement` is the direction: the wave over the whole
 * conversation, or rising from under the composer. Every state the
 * connection comes to is TranscriptConnectionStates.stories.ts.
 */
import TranscriptStatesFrame from "./transcript-states-frame.svelte";

export default {
  title: "Transcript/Connection waves",
  component: TranscriptStatesFrame,
  args: {
    placement: "Wave over the conversation",
    again: 0,
  },
};

/** The hub drops, the pane holds lost a beat, and the hub comes back: the arc the wave's placement is picked on. */
export const Pane = {
  name: "Connection lost, then back",
  args: { connection: "Hub dropped", after: "Hub back" },
};
