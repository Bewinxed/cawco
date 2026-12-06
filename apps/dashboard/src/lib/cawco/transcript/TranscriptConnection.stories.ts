/**
 * Where a conversation's connection wave plays, picked on one live pane
 * (Component Story Format 3): a conversation under way, no ask and no
 * delegates, so the connection is the only thing that moves. `placement`
 * is the direction: the wave over the whole conversation, or rising from
 * under the composer.
 */
import ConnectionWaveFrame from "./connection-wave-frame.svelte";

export default {
  title: "Transcript/Connection wave",
  component: ConnectionWaveFrame,
  args: {
    placement: "Wave over the conversation",
    again: 0,
  },
};

/** The hub drops, the pane holds lost a beat, and the hub comes back. */
export const Pane = {
  name: "Connection lost, then back",
};
