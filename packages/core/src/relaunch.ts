/**
 * How a session with no process comes back, and why a failed one never
 * does: its failure's kind, the words a person reads, and the relaunch every
 * revive decides by.
 */

import { traitsOf } from "./harness/traits";
import { unhandled } from "./unhandled";
import { continuedWords } from "./words/relaunch";
import { CONVERSATION_GONE, FORK_POINT_UNKEPT } from "./words/session-ends";

/**
 * What a session's failure was, typed where it is found, beside the words
 * (`lastError`) a person reads. Every decision about a failed row reads this,
 * never the words:
 * - `conversation-gone` — the conversation it would resume is not in its
 *   harness's store ({@link CONVERSATION_GONE}): it does not run on it, and
 *   a new session is how its work goes on. The mark goes once its machine
 *   has the conversation again (hub kept-conversations.ts `seen`);
 * - `restart-lost` — a hub before 2026-12-28 found it in no listing of its
 *   daemon's after a restart. A listing proves no absence, so nothing files
 *   it any more, and a row that has it resumes;
 * - `start-refused` — the hub would not restore it: its account or its
 *   settings cannot run on its machine (hub server.ts `restore`). It stays
 *   so, unrestored, until they can;
 * - `not-written` — its start needs what its machine could not give: a file
 *   that could not be written, on a full disk or in a folder that takes no
 *   write (agent disk-full.ts `startUnwritten`); its harness's store of
 *   conversations, which does not read now ({@link FailureKind}
 *   `store-unread`); or its own folder, gone (`folder-gone`). Nothing of the
 *   session is at fault, so all it was sent waits for its next start.
 * A failure no producer typed has none. The hub stores it on the session's
 * row, and a rollback leaves out a whole row with a value the build before
 * can't read (hub db/undone-trial.ts): a kind added here would keep the
 * session itself out. What need not outlast the failure is a
 * {@link FailureKind} alone.
 */
export type LastErrorKind =
  "conversation-gone" | "not-written" | "restart-lost" | "start-refused";

/**
 * What a machine says a failure was: a {@link LastErrorKind}, or
 * `workspace-copy-broken`, the copy the session's workspace works in gone from
 * its machine or no copy of its own any more (agent boundary/ensure.ts
 * `refuseGone`). The hub says what that workspace held with the failure as it
 * hears it, and stores no kind of it; `folder-gone`, no folder standing
 * where the session works (agent start-folder.ts); or `store-unread`, the
 * store its conversation is in not to be read now (agent
 * conversation-store.ts `startWaits`). The hub files those two as
 * `not-written`, and starts the session again once the folder stands or the
 * store reads (hub places-back.ts).
 */
export type FailureKind =
  LastErrorKind | "folder-gone" | "store-unread" | "workspace-copy-broken";

/** An error that carries its {@link FailureKind} from where it is made to the hub that files it. */
export class KindedError extends Error {
  readonly lastErrorKind: FailureKind;
  constructor(lastErrorKind: FailureKind, message: string) {
    super(message);
    this.name = "KindedError";
    this.lastErrorKind = lastErrorKind;
  }
}

/**
 * A conversation its harness no longer stores, which restarting cannot
 * bring back: its words, and its kind. Claude Code's missing transcript and
 * OpenCode's session no database on its machine holds are both this.
 */
export const conversationGone = (): KindedError =>
  new KindedError("conversation-gone", CONVERSATION_GONE);

/**
 * Whether a row the hub refused to restore still stands refused: filed
 * `error` with the kind `start-refused`, whatever words its refusal said
 * then or says now. Its restore fails it once, not on every boot.
 */
export const startRefused = (row: {
  lastErrorKind?: LastErrorKind | null;
  status: string;
}): boolean => row.status === "error" && row.lastErrorKind === "start-refused";

/** Every {@link LastErrorKind}, for a reader of one off the wire. */
const LAST_ERROR_KINDS: readonly LastErrorKind[] = [
  "conversation-gone",
  "not-written",
  "restart-lost",
  "start-refused",
];

/** `value` as a {@link LastErrorKind}, when it is one. */
export const asLastErrorKind = (value: unknown): LastErrorKind | undefined =>
  LAST_ERROR_KINDS.find((kind) => kind === value);

/** The {@link FailureKind} an error carries, when its maker typed it. */
export const lastErrorKindOf = (error: unknown): FailureKind | undefined =>
  error instanceof KindedError ? error.lastErrorKind : undefined;

/**
 * What a fork was started from (its spawn's `resume`), which the hub keeps
 * until the fork names a conversation of its own.
 */
export interface ForkStart {
  /** The message it was made at; null: its origin's end as it was made. */
  atMessage: string | null;
  /** Whether its origin's end is still the one it was made at: no turn of it since. */
  endStands: boolean;
  /** The conversation it was made from; null for a fork from before the hub kept it. */
  sessionKey: string | null;
}

/**
 * How a session with no process comes back: on its conversation by its key;
 * a fork whose start ended before it had a conversation of its own, forked
 * again from the same conversation at the same point ({@link ForkStart});
 * fresh under the same id when nobody ever wrote in one, so there is nothing
 * to lose: its harness never said init (no key), or named a conversation it
 * stores only with its first message and none was read (Codex, pi: core
 * descriptor.ts `keepsUnwritten`); or not at all when its
 * conversation existed and is gone, when the point a fork was made at can't
 * be told any more, or when a continuation took its work item on
 * ({@link InstanceRow.continuedInto}): two sessions never work one item in
 * one workspace. The one decision for every revive: a relaunch or rewind
 * from the dashboard, the hub's wake for a send, and a relaunch on another
 * account at a limit.
 */
export type Relaunch =
  | { kind: "resume"; sessionKey: string }
  | { kind: "fork"; sessionKey: string; atMessage?: string }
  | { kind: "fresh" }
  | { kind: "refused"; reason: string };

/** A fork started again as it was made, where that is still known. */
const forkedAgain = ({
  sessionKey,
  atMessage,
  endStands,
}: ForkStart): Relaunch => {
  if (sessionKey && atMessage) {
    return { kind: "fork", sessionKey, atMessage };
  }
  return sessionKey && endStands
    ? { kind: "fork", sessionKey }
    : { kind: "refused", reason: FORK_POINT_UNKEPT };
};

export const relaunchOf = (row: {
  continuedInto?: string | null;
  /** What it was forked from, while it has no conversation of its own ({@link InstanceRow.forkStart}); absent where that isn't known. */
  forkStart?: ForkStart | null;
  harness: string;
  lastErrorKind?: LastErrorKind | null;
  sessionId: string | null;
  /** Its conversation began with it and no message was ever read in it ({@link InstanceRow.unwritten}); absent where that isn't known, and it resumes. */
  unwritten?: boolean;
}): Relaunch => {
  if (row.continuedInto) {
    return { kind: "refused", reason: continuedWords(row.continuedInto) };
  }
  if (row.unwritten && !traitsOf(row.harness).keepsUnwritten) {
    return { kind: "fresh" };
  }
  if (row.lastErrorKind === "conversation-gone") {
    return { kind: "refused", reason: CONVERSATION_GONE };
  }
  if (row.sessionId) {
    return { kind: "resume", sessionKey: row.sessionId };
  }
  return row.forkStart ? forkedAgain(row.forkStart) : { kind: "fresh" };
};

/** What a start on `plan` resumes (`SpawnPayload.resume`): nothing for one from nothing. */
export const resumeOf = (
  plan: Relaunch
): { resume?: { atMessage?: string; fork?: boolean; sessionKey: string } } => {
  switch (plan.kind) {
    case "resume":
      return { resume: { sessionKey: plan.sessionKey } };
    case "fork":
      return {
        resume: {
          sessionKey: plan.sessionKey,
          fork: true,
          ...(plan.atMessage ? { atMessage: plan.atMessage } : {}),
        },
      };
    case "fresh":
    case "refused":
      return {};
    default:
      return unhandled("resume", plan);
  }
};
