/**
 * What a conversation says of its connection, its machine and its catch-up,
 * in the one place a design direction gives it (the dashboard's
 * pane-said.svelte.ts): a few words, short enough to stand where a tab's
 * title or a field's hint stands, the glyph beside them saying the rest.
 * Proposed for the owner's pick on the transcript-states design graph; the
 * copy pass decides them before they land.
 */
export const paneSaidWords = {
  /** The hub stopped answering and the page tries again. */
  reconnecting: "Reconnecting…",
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
  /** The newest turns couldn't be read; a press reads them again. */
  behind: "Not caught up",
  /** The newest turns are on their way after a switch. */
  catchingUp: "Catching up…",
  /** Said with a state a press answers, to a screen reader. */
  pressToRetry: "press to try again",
  /** The field's hint while what is sent waits for the hub. */
  waits: (said: string) => `${said} Your message waits`,
};
