/**
 * Why what finished work made could not be read now (core linked.ts; hub
 * linked.ts, landed-diff.ts): each a reason, said after what it is of.
 */
import { shortSha } from "../short-id";

export const linkedWords = {
  /** The workspace the work ran in is not on record. */
  noWorkspace: "its workspace is not on record",
  /** The machine its workspace's checkout is on is not connected. */
  machineAway: "the machine its checkout is on is not connected",
  /** Its repository's remote did not answer a fetch. */
  remoteSilent: "its remote did not answer",
  /** Neither its checkout nor its remote has the commit. */
  commitMissing: "the commit is not in its checkout or on its remote",
  /** git failed and said nothing. */
  gitExited: (code: number): string => `git exited ${code}`,
  /** git answered with no diff in what it said. */
  diffUnsaid: "git's answer held no diff",
  /** origin, fetched, does not hold the landed commit. */
  notOnOrigin: (sha: string): string =>
    `origin does not hold commit ${shortSha(sha)}`,
  /** A pushed branch shares no history with its base. */
  noSharedHistory: (sha: string, base: string): string =>
    `commit ${shortSha(sha)} shares no history with origin/${base}`,
} as const;
