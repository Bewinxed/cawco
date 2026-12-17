/**
 * Where a request a session's changes go to stands, as the pane's Changes
 * says it: core `pullStanding`, the one word the tray's chip said, and its
 * ink (a reviewer's ask for changes waits on the person, failing checks or
 * a failed read fail, running checks are live, an approval is done; waiting
 * for review, a draft and a read not made yet are quiet). A merged or closed
 * one has ended: the check, a closed one's in quiet ink.
 */
import {
  type OPEN_STANDINGS,
  type PullStanding,
  pullStanding,
  type SessionPull,
} from "@cawco/core/session-pulls";

const INK: Record<(typeof OPEN_STANDINGS)[number], string> = {
  reading: "text-tx-2",
  unread: "text-danger",
  changes: "text-needs",
  failed: "text-danger",
  draft: "text-tx-2",
  checks: "text-live",
  approved: "text-success",
  review: "text-tx-2",
};

export type PullFace =
  | { ended: true; standing: PullStanding; muted: boolean }
  | {
      ended: false;
      standing: (typeof OPEN_STANDINGS)[number];
      ink: string;
    };

/** A request's face: ended with its check, or open with its standing and its ink. */
export function pullFace(pull: SessionPull): PullFace {
  const standing = pullStanding(pull);
  if (standing === "merged" || standing === "closed") {
    return { ended: true, standing, muted: standing === "closed" };
  }
  return { ended: false, standing, ink: INK[standing] };
}
