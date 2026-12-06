/**
 * How a conversation's connection wave looks, picked on one live pane
 * (Component Story Format 3): a conversation under way, no ask and no
 * delegates, so the connection is the only thing that moves. The wave
 * rises from under the composer; `look` is the direction: a clean bend, a
 * heat haze, or the wave turned down.
 */
import ConnectionWaveFrame from "./connection-wave-frame.svelte";

export default {
  title: "Transcript/Connection wave",
  component: ConnectionWaveFrame,
  args: {
    look: "Turned down",
    again: 0,
  },
};

/** The hub drops, the pane holds lost a beat, and the hub comes back. */
export const Pane = {
  name: "Connection lost, then back",
};
