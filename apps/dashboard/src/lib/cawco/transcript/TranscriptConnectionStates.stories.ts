/**
 * Every state a conversation's connection comes to, one live pane each
 * (Component Story Format 3): a handful of short turns, no ask and no
 * delegates. Each story opens caught up and comes to its state, playing
 * the pane's own move to it, the wave over the conversation where the
 * state loses the hub or the machine.
 */
import TranscriptStatesFrame from "./transcript-states-frame.svelte";

export default {
  title: "Transcript/Connection states",
  component: TranscriptStatesFrame,
  args: {
    placement: "Wave over the conversation",
    again: 0,
  },
};

/** Every turn read and the hub answering: nothing to say. */
export const CaughtUp = {
  name: "Caught up",
  args: { connection: "Caught up" },
};

/** The conversation opening, its turns on their way. */
export const Opening = {
  name: "Opening",
  args: { connection: "Opening" },
};

/** Its first read failed, so there is nothing to show yet. */
export const CouldntOpen = {
  name: "Couldn't open",
  args: { connection: "Couldn't open" },
};

/** Opened while its machine is away, with no turns read. */
export const OfflineAsItOpens = {
  name: "Offline as it opens",
  args: { connection: "Offline as it opens" },
};

/** Scrolled to its first turn while the ones before it come in. */
export const OlderTurnsLoading = {
  name: "Older turns loading",
  args: { connection: "Older turns loading" },
};

/** The turns before the first could not be read. */
export const OlderTurnsFailed = {
  name: "Older turns failed",
  args: { connection: "Older turns failed" },
};

/** The hub stopped answering: the wave goes out and holds. */
export const HubDropped = {
  name: "Hub dropped",
  args: { connection: "Hub dropped" },
};

/** The hub restarting into an update: the wave goes out and holds. */
export const HubUpdating = {
  name: "Hub updating",
  args: { connection: "Hub updating" },
};

/** The hub answering again after it was away: the wave comes back. */
export const HubBack = {
  name: "Hub back",
  args: { connection: "Hub back" },
};

/** Its machine stopped answering and is being tried again. */
export const MachineReconnecting = {
  name: "Machine reconnecting",
  args: { connection: "Machine reconnecting" },
};

/** Its machine stayed away. */
export const MachineOffline = {
  name: "Machine offline",
  args: { connection: "Machine offline" },
};

/** The newest turns could not be read. */
export const NewestTurnsFailed = {
  name: "Newest turns failed",
  args: { connection: "Newest turns failed" },
};

/** The conversation went on in another session. */
export const ContinuedElsewhere = {
  name: "Continued elsewhere",
  args: { connection: "Continued elsewhere" },
};
