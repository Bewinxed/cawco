/**
 * What a conversation says of its connection while a wave dims it (the
 * dashboard's pane-said.svelte.ts): a few words, short enough for one quiet
 * line or a field's hint, the glyph beside them saying the rest. Proposed
 * for the owner's pick on the transcript-states design graph; the copy pass
 * decides them before they land.
 */
export const paneSaidWords = {
  /** The hub stopped answering and the page tries again. */
  reconnecting: "Connection lost. Reconnecting…",
  /** The hub restarts for an update it announced. */
  updating: "Updating…",
  /** The hub answered again after the update. */
  updated: "Updated",
  /** The hub answered again after an outage. */
  connected: "Connected",
  /** The conversation's machine is on its way back. */
  machineBack: (machine: string) => `${machine} reconnecting…`,
  /** The conversation's machine is offline. */
  machineOffline: (machine: string) => `${machine} offline`,
  /** The field's hint while what is sent waits for the connection. */
  waits: (said: string) => `${said} Your message waits`,
};
