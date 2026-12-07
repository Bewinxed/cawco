/**
 * A session's status in one word, as its row's accessible name and the
 * finder's state say it beside its mark (dashboard session-status.ts).
 */
export const sessionStatusWords = {
  live: "Working",
  done: "Finished",
  fail: "Failed",
  idle: "Idle",
  away: "Unreachable",
  /** A session stopped at its account's limit. */
  stalled: "Stopped at its limit",
};
