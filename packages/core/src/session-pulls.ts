/**
 * The pull and merge requests a session owns (core session-items.ts), as
 * its row on the board carries them: each one's state, checks and review as
 * the hub's follow last read them.
 */
import type { ChecksState, ReviewDecision } from "@cawco/providers/provider";

/** A request's checks on its head commit, as the last read found them. */
export const CHECKS_STATES = [
  "pending",
  "green",
  "red",
] as const satisfies readonly ChecksState[];

/** A request's review decision, as the follow keeps it (providers `ReviewDecision`). */
export const REVIEW_DECISIONS = [
  "none",
  "required",
  "changes",
  "approved",
] as const satisfies readonly ReviewDecision[];

/** One request a session owns, as its row on the board carries it. */
export interface SessionPull {
  /** Its checks on its head commit; null before they were read, or when it has none. */
  checks: ChecksState | null;
  /** Its head commit, whole, as its follow last read it; null before one did. */
  head: string | null;
  /** When its follow last found it changed (its state, checks or review), ms; null before it did. */
  movedAt: number | null;
  /** When the session opened it, or took it over, ms. */
  ownedAt: number;
  /** Why the hub could not read it, in the forge's words; null when it could. */
  problem: string | null;
  /** `#12` on GitHub and Gitea, `!7` on GitLab. */
  ref: string;
  /** `owner/repo` as its forge names it. */
  repo: string;
  /** Its review decision; null before it was read, or on a forge whose decision the hub does not read. */
  review: ReviewDecision | null;
  /** Null until the hub has read it. */
  state: "open" | "draft" | "merged" | "closed" | null;
  /** Empty until the hub has read it. */
  title: string;
  url: string;
}

/**
 * Where an open request stands, as its chip says it in one word, the first
 * that holds: not read yet (`reading`), or the hub could not (`unread`); a
 * reviewer asked for changes; its checks failed; a draft; checks running;
 * approved; else it waits for review. A merged or closed one has ended.
 */
export const OPEN_STANDINGS = [
  "reading",
  "unread",
  "changes",
  "failed",
  "draft",
  "checks",
  "approved",
  "review",
] as const;
export type PullStanding =
  (typeof OPEN_STANDINGS)[number] | "merged" | "closed";

/** Where a request stands ({@link OPEN_STANDINGS}). */
export const pullStanding = (
  pull: Pick<SessionPull, "checks" | "problem" | "review" | "state">
): PullStanding => {
  if (pull.state === null) {
    return pull.problem === null ? "reading" : "unread";
  }
  if (pull.state === "merged" || pull.state === "closed") {
    return pull.state;
  }
  if (pull.review === "changes") {
    return "changes";
  }
  if (pull.checks === "red") {
    return "failed";
  }
  if (pull.state === "draft") {
    return "draft";
  }
  if (pull.checks === "pending") {
    return "checks";
  }
  return pull.review === "approved" ? "approved" : "review";
};
