import type { InstanceRow } from "@cawco/core/protocol";
import type { WorkInFlight } from "@cawco/core/session/controls";
import type { ContinuationRow } from "./db/continuations";
import type { ContinueRequest, PreparedContinuation } from "./db/stored-types";
import type { AnyProblem } from "./refusal";

/** Why a session can't go on from a summary: in words, or as the problem its route answers. */
export type NotGoingOn = string | AnyProblem;

/** What a continuation's job is filed with (continuations.ts `goOnOnce`). */
export interface ContinuationFiling {
  /** The work in flight its source holds, which ending it would lose: the job waits for that first. */
  inFlight?: WorkInFlight | undefined;
  prepared: PreparedContinuation;
  request: ContinueRequest;
}

/**
 * What came of asking for a session's continuation (continuations.ts
 * `goOnOnce`): its job filed, the session going on already (nothing of what
 * was asked is in that one), or why it can't.
 */
export type GoneOn<Why extends NotGoingOn = string> =
  | { kind: "filed"; job: ContinuationRow }
  | { kind: "going-on" }
  | { kind: "refused"; why: Why };

/** {@link GoneOn}'s `going-on`, said to whoever asked for another. */
export const GOING_ON =
  "It is already going on from a summary. Nothing was started: ask again once that has ended.";

/** The person's words a conversation goes on from a summary for (server.ts `continueForWords`). */
export interface ContinuedForWords {
  /** What they say, for the summary to be written with. */
  focus: string;
  model?: string;
  /** Sends them to the session as any send of theirs: its uuid, or why it was not taken. */
  say: (row: InstanceRow) => { uuid: string } | { why: string };
}
