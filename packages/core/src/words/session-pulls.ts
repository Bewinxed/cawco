/**
 * What a session's tray says of a pull or merge request the session owns
 * (core session-pulls.ts; the dashboard's DelegateTray): its state, and its
 * checks while it is open.
 */
import type { SessionPull } from "../session-pulls";
import { externalItemWords } from "./external-items";

export const sessionPullWords = {
  /** A request's checks on its head commit, as its chip's note says them while it is open. */
  checks: {
    pending: "checks running",
    green: "checks passed",
    red: "checks failed",
  },
  /** A request the hub has not read yet, or could not. */
  unread: "not read yet",
  /** A request's state and its checks, as its chip and its panel say them. */
  state: (pull: SessionPull): string => {
    if (pull.state === null) {
      return pull.problem ?? sessionPullWords.unread;
    }
    const state = externalItemWords.state[pull.state].toLowerCase();
    const open = pull.state === "open" || pull.state === "draft";
    return open && pull.checks
      ? `${state}, ${sessionPullWords.checks[pull.checks]}`
      : state;
  },
  /** A request's short name on its chip: its repository's last part and its ref (`virtua#81`). */
  short: (pull: Pick<SessionPull, "ref" | "repo">): string =>
    `${pull.repo.split("/").at(-1) ?? pull.repo}${pull.ref}`,
  /** The link out from its panel. */
  open: (short: string) => `Open ${short} on its forge`,
} as const;
