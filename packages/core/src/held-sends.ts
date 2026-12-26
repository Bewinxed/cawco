/**
 * What the person sent that no session has yet (hub triggers.ts): a task's
 * comment, or an
 * artifact whose session has ended sends to its project, which holds it
 * while no session can start there. It has left the person, so nothing is
 * owed or sent again, and nobody has it, so nothing says it is sent: every
 * surface says why it waits, until a session takes it.
 *
 * Two parts, both the hub's to write. Each send says of itself that it was
 * held: a page's Send (`meta.sentWaited`), a comment's delivery
 * (`Pin.waitedAt`). The artifact says whether what its project holds of it
 * still waits, and why (`meta.waits`): the project's held rows, said on the
 * artifact as they are kept, given to a session, or kept for another reason.
 * A task's comment is said to wait by its row alone, which names it, as the
 * task is read (hub tasks.ts `TaskView.comments`).
 */

/**
 * Why a project's held sends wait: its Caw is asleep (its triggers off), it
 * is past its spend cap, no machine of its is online, the one it would run
 * on is still checking which harnesses it runs, no folder of its can take the
 * work, the session that would have read them took no input, or (`stopped`)
 * the session they are for was stopped: it hears them as it next runs,
 * whatever starts it, and no switch of the project's stands in the way.
 */
export const HOLD_CAUSES = [
  "asleep",
  "cap",
  "checking",
  "folder",
  "machine",
  "session",
  "stopped",
] as const;
export type HoldCause = (typeof HOLD_CAUSES)[number];

/**
 * The session that heard a send, or wrote a reply (core comments/model.ts
 * `ThreadEntry.from`), as the hub stamps it: its id, and what it was called
 * then, for a view that doesn't hold the session. A send stamped before the
 * hub kept it names none, and is said to be sent alone.
 */
export interface SentTo {
  id: string;
  name: string;
}

/** What came of a send that went: the session that heard it, or its project holding it for one that will. */
export type SendTaken = { held: true } | { to: SentTo };

/** What an artifact's project holds of it (`meta.waits`): the oldest, by when it was held, and why. */
export interface HeldSends {
  at: string;
  cause: HoldCause;
  /** When it goes, in the hub's sentence: what kept the session that would have read it from starting, which says what to do (cause `session`), or its session's own machine by name (cause `machine`, hub away-sends.ts). */
  why?: string;
}

/** What a send held at `heldAt` waits for still, among what `waits` says is held; null once a session has it, or for one never held. */
export const waitsStill = (
  heldAt: string | undefined,
  waits: HeldSends | undefined
): HeldSends | null =>
  heldAt !== undefined && waits !== undefined && heldAt >= waits.at
    ? waits
    : null;

/** What a page's last Send waits for still ({@link waitsStill}); null once its session changed the page or asked anew since. */
export const pageWaits = (page: {
  revisedAt?: string;
  sentAt?: string;
  sentWaited?: true;
  waits?: HeldSends;
}): HeldSends | null =>
  page.sentWaited &&
  !(page.revisedAt && page.sentAt && page.revisedAt > page.sentAt)
    ? waitsStill(page.sentAt, page.waits)
    : null;
