/**
 * What a conversation says of its connection (the dashboard's
 * pane-said.svelte.ts): a few words, short enough for the row over the
 * composer's field or the field's hint, the glyph beside them saying the
 * rest. The copy pass decides them before they land on main.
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
  /** The page is on an older wire than the hub's: it hears and sends nothing until it updates. */
  outOfDate: "This page is out of date",
  /** The same, while the dashboard does not serve the new build yet. */
  newVersion: "Waiting for CawCo's new version",
  /** The hub is there, and what came after the rows on screen could not be read. */
  notCaughtUp: "Not caught up",
  /** The conversation's machine is on its way back. */
  machineBack: (machine: string) => `${machine} reconnecting…`,
  /** The conversation's machine is offline. */
  machineOffline: (machine: string) => `${machine} offline`,
  /** The field's hint while what is sent waits for the connection. */
  waits: "Your message waits",
};
