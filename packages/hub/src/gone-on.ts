import type { InstanceRow } from "@cawco/core/protocol";

/**
 * What came of asking for a session's continuation (continuations.ts
 * `goOnOnce`): its job filed, the session going on already (nothing of what
 * was asked is in that one), or why it can't.
 */
export type GoneOn =
  { kind: "filed" } | { kind: "going-on" } | { kind: "refused"; why: string };

/** The person's words a conversation goes on from a summary for (server.ts `continueForWords`). */
export interface ContinuedForWords {
  /** What they say, for the summary to be written with. */
  focus: string;
  model?: string;
  /** Sends them to the session as any send of theirs: its uuid, or why it was not taken. */
  say: (row: InstanceRow) => { uuid: string } | { why: string };
}
