/**
 * What a session's tray says of a pull or merge request the session owns
 * (core session-pulls.ts; the dashboard's DelegateTray): where it stands in
 * one word on its chip, and whole in its panel.
 */
import type { OPEN_STANDINGS, SessionPull } from "../session-pulls";
import { externalItemWords } from "./external-items";

export const sessionPullWords = {
  /** A request's checks on its head commit, as its panel says them while it is open. */
  checks: {
    pending: "checks running",
    green: "checks passed",
    red: "checks failed",
  },
  /** A request's review decision, as its panel says it while it is open. */
  review: {
    none: "waiting for review",
    required: "waiting for review",
    changes: "changes requested",
    approved: "approved",
  },
  /** Where an open request stands, as its chip says it (core `pullStanding`); a read not made yet says nothing. */
  standing: {
    reading: "",
    unread: "unread",
    changes: "changes",
    failed: "failed",
    draft: "draft",
    checks: "checks",
    approved: "approved",
    review: "review",
  } satisfies Record<(typeof OPEN_STANDINGS)[number], string>,
  /** A request the hub has not read yet, or could not. */
  unread: "not read yet",
  /** A request's state, its review and its checks, as its panel and its accessible name say them. */
  state: (pull: SessionPull): string => {
    if (pull.state === null) {
      return pull.problem ?? sessionPullWords.unread;
    }
    const state = externalItemWords.state[pull.state].toLowerCase();
    if (pull.state !== "open" && pull.state !== "draft") {
      return state;
    }
    const review =
      pull.state === "open" || pull.review === "changes"
        ? sessionPullWords.review[pull.review ?? "none"]
        : null;
    const checks = pull.checks ? sessionPullWords.checks[pull.checks] : null;
    return [state, review, checks].filter(Boolean).join(", ");
  },
  /** A request's short name on its chip: its repository's last part and its ref (`virtua#81`). */
  short: (pull: Pick<SessionPull, "ref" | "repo">): string =>
    `${pull.repo.split("/").at(-1) ?? pull.repo}${pull.ref}`,
  /** The link out from its panel. */
  open: (short: string) => `Open ${short}`,
} as const;
