/**
 * A conversation's pane through everything that can happen to it while it
 * is open (Component Story Format 3, live components): the connection band
 * under the bar, the real conversation pane and its composer, over the
 * parts' fleet. The live story's one dial moves the pane from state to
 * state, so each change plays the pane's own move; each other story mounts
 * the same pane at one state, for reading.
 */
import TranscriptStatesLive from "./transcript-states-live.svelte";

export default {
  title: "Transcript/States",
  component: TranscriptStatesLive,
  args: { situation: "Caught up", again: 0 },
};

/** The conversation open and caught up, a command waiting on my go. */
export const Live = {};

/** The conversation opening, its history on its way. */
export const Opening = { args: { situation: "Opening" } };

/** Scrolled to the top, the turns before these on their way. */
export const OlderTurnsComing = { args: { situation: "Older turns coming" } };

/** Scrolled to the top, and the turns before these couldn't be read. */
export const OlderTurnsFailed = { args: { situation: "Older turns failed" } };

/** The hub stopped answering, and the page is trying again. */
export const HubDropped = { args: { situation: "Hub dropped" } };

/** The hub is restarting for an update. */
export const HubUpdating = { args: { situation: "Hub updating" } };

/** The hub came back after its update. */
export const HubBack = { args: { situation: "Hub back" } };

/** The agent's machine is reconnecting, so the newest turns wait for it. */
export const MachineReconnecting = {
  args: { situation: "Machine reconnecting" },
};

/** The agent's machine is offline, so the newest turns wait for it. */
export const MachineOffline = { args: { situation: "Machine offline" } };

/** The newest turns couldn't be read. */
export const ReadFailed = { args: { situation: "Read failed" } };

/** The work went on in another conversation. */
export const ContinuedElsewhere = {
  args: { situation: "Continued elsewhere" },
};
