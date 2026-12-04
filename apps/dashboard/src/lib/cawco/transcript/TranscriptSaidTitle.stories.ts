/**
 * Direction: the conversation says its connection in its own title, as a
 * messaging app says "Connecting…" where the chat's name stands. The tab's
 * title crosses to a glyph and a few words in the title's own box, cut at
 * its end, and back once all is well; the band under the bar, the lines
 * over the composer and the ask's wait line say nothing, and the turns
 * before these that couldn't be read are said where their bones stood. One
 * story per state, each change between two a flow move.
 */
import TranscriptStatesFrame from "./transcript-states-frame.svelte";

/** A move's play: the live pane taken to the destination's args where it stands, so its own motion plays. */
interface Play {
  update: (args: object) => Promise<void>;
}

export default {
  title: "Transcript/Said in the title",
  component: TranscriptStatesFrame,
  args: { situation: "Caught up", held: true, place: "title" },
};

/** The conversation open and caught up, a command waiting on my go. */
export const Live = {
  from: "Opening",
  args: { situation: "Caught up" },
  play: async ({ update }: Play) => {
    await update({ situation: "Caught up" });
  },
};

/** The conversation opening, its history on its way. */
export const Opening = { args: { situation: "Opening" } };

/** The conversation couldn't be read as it opened. */
export const OpenFailed = {
  from: "Opening",
  args: { situation: "Read failed", held: false },
  play: async ({ update }: Play) => {
    await update({ situation: "Read failed", held: false });
  },
};

/** The conversation's machine is offline as it opens. */
export const OpenOffline = {
  from: "Opening",
  args: { situation: "Machine offline", held: false },
  play: async ({ update }: Play) => {
    await update({ situation: "Machine offline", held: false });
  },
};

/** Scrolled to the top, the turns before these on their way. */
export const OlderTurnsComing = {
  from: "Live",
  args: { situation: "Older turns coming" },
  play: async ({ update }: Play) => {
    await update({ situation: "Older turns coming" });
  },
};

/** Scrolled to the top, and the turns before these couldn't be read. */
export const OlderTurnsFailed = {
  from: "OlderTurnsComing",
  args: { situation: "Older turns failed" },
  play: async ({ update }: Play) => {
    await update({ situation: "Older turns failed" });
  },
};

/** Asked again for the turns before these. */
export const OlderTurnsAgain = {
  from: "OlderTurnsFailed",
  args: { situation: "Older turns coming" },
  play: async ({ update }: Play) => {
    await update({ situation: "Older turns coming" });
  },
};

/** The turns before these came in. */
export const OlderTurnsIn = {
  from: "OlderTurnsComing",
  args: { situation: "Caught up" },
  play: async ({ update }: Play) => {
    await update({ situation: "Caught up" });
  },
};

/** The hub stopped answering, and the page is trying again. */
export const HubDropped = {
  from: "Live",
  args: { situation: "Hub dropped" },
  play: async ({ update }: Play) => {
    await update({ situation: "Hub dropped" });
  },
};

/** The hub answered again. */
export const HubBack = {
  from: "HubDropped",
  args: { situation: "Hub back" },
  play: async ({ update }: Play) => {
    await update({ situation: "Hub back" });
  },
};

/** The hub is restarting for an update. */
export const HubUpdating = {
  from: "Live",
  args: { situation: "Hub updating" },
  play: async ({ update }: Play) => {
    await update({ situation: "Hub updating" });
  },
};

/** The hub came back after its update. */
export const HubUpdated = {
  from: "HubUpdating",
  args: { situation: "Hub back" },
  play: async ({ update }: Play) => {
    await update({ situation: "Hub back" });
  },
};

/** Back with the hub, the conversation as it was. */
export const HubSettled = {
  from: "HubBack",
  args: { situation: "Caught up" },
  play: async ({ update }: Play) => {
    await update({ situation: "Caught up" });
  },
};

/** The agent's machine is reconnecting, so the newest turns wait for it. */
export const MachineReconnecting = {
  from: "Live",
  args: { situation: "Machine reconnecting" },
  play: async ({ update }: Play) => {
    await update({ situation: "Machine reconnecting" });
  },
};

/** The agent's machine is offline, so the newest turns wait for it. */
export const MachineOffline = {
  from: "MachineReconnecting",
  args: { situation: "Machine offline" },
  play: async ({ update }: Play) => {
    await update({ situation: "Machine offline" });
  },
};

/** The agent's machine came back, and the newest turns came in. */
export const MachineBack = {
  from: "MachineReconnecting",
  args: { situation: "Caught up" },
  play: async ({ update }: Play) => {
    await update({ situation: "Caught up" });
  },
};

/** The agent's machine is online again, and the newest turns came in. */
export const MachineOnline = {
  from: "MachineOffline",
  args: { situation: "Caught up" },
  play: async ({ update }: Play) => {
    await update({ situation: "Caught up" });
  },
};

/** The newest turns couldn't be read. */
export const ReadFailed = {
  from: "Live",
  args: { situation: "Read failed" },
  play: async ({ update }: Play) => {
    await update({ situation: "Read failed" });
  },
};

/** The newest turns were read again. */
export const ReadAgain = {
  from: "ReadFailed",
  args: { situation: "Caught up" },
  play: async ({ update }: Play) => {
    await update({ situation: "Caught up" });
  },
};

/** The work went on in another conversation. */
export const ContinuedElsewhere = {
  from: "Live",
  args: { situation: "Continued elsewhere" },
  play: async ({ update }: Play) => {
    await update({ situation: "Continued elsewhere" });
  },
};
