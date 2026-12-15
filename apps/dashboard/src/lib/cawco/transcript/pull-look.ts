/**
 * How a pull or merge request a session owns looks by where it stands
 * (core `pullStanding`), wherever it is drawn: the tray's chip
 * (DelegateTray) and the recap's changelog (RecapRecords). A reviewer's ask
 * for changes waits on the person, failing checks or a failed read fail,
 * running checks are live, an approval is done; waiting for review, a draft
 * and a read not made yet are quiet.
 */
import { OPEN_STANDINGS } from "@cawco/core/session-pulls";
import { sessionPullWords } from "@cawco/core/words/session-pulls";

/** An open request's ink, on its mark and its word alike. */
export const PULL_INK: Record<(typeof OPEN_STANDINGS)[number], string> = {
  reading: "text-tx-2",
  unread: "text-danger",
  changes: "text-needs",
  failed: "text-danger",
  draft: "text-tx-2",
  checks: "text-live",
  approved: "text-success",
  review: "text-tx-2",
};

/** The standings a request says in words: a read not made yet says none. */
export const PULL_WORDS = OPEN_STANDINGS.filter(
  (one) => sessionPullWords.standing[one] !== ""
);
