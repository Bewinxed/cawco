import type { ReachRight } from "../reach-rights";

/**
 * What the hub says of who reaches another agent or its work (hub reach.ts,
 * reach-calls.ts, places.ts): the refusals that name the ask, `reach_grant`
 * and `reach_ask` as their tools describe themselves and answer, and what
 * a grant tells its delegate. Agent-facing words: no screen draws them.
 */

/** A right as a sentence names it. */
const rightSaid: Record<ReachRight, string> = {
  see: "see",
  copy: "copy and run in",
  message: "message",
};

/** The `reach_ask` call that asks for `right` on `at`. */
const askCall = (right: ReachRight, at: string) =>
  `reach_ask(at="${at}", right="${right}", reason)`;

export const reachWords = {
  rightSaid,
  /** A tool refused the caller sight of `said`, named by the handle `at`. */
  seeRefused: (said: string, at: string) =>
    `You don't reach ${said}: only your own line (you, the sessions above you and those under you), your project's lead, or a session granted it does. Ask your parent for it with ${askCall("see", at)}.`,
  /** A tool refused the caller a copy of `said`, or a command run there. */
  copyRefused: (said: string, at: string) =>
    `You can't copy or run in ${said}: only a session above its work, your project's lead, or a session granted it can. Ask your parent for it with ${askCall("copy", at)}.`,
  /** `handoff` refused the caller a message to session `said`. */
  messageRefused: (said: string, at: string) =>
    `You can't message ${said}: a delegate messages the sessions above and under it and its project's lead, and others only once its parent grants it. Ask your parent for it with ${askCall("message", at)}.`,

  grantTool: {
    description:
      "Grants one of your delegates the right to see, copy and run in, or message another agent or its work, or revokes it. Use it when a delegate must build on or talk to another agent's work.",
    delegate: "Your delegate, at any depth under you: its handle or id.",
    at: "The other agent, or its workspace, work item or artifact: any handle.",
    right:
      "see: read its files and artifacts. copy: copy its tree or run a command there. message: handoff to its session.",
    revoke: "true takes the grant back; without right, every right on it.",
  },
  askTool: {
    description:
      "Asks your parent for the right to see, copy and run in, or message another agent or its work. Use it when a tool refused you another agent's work or session.",
    at: "The other agent, or its workspace, work item or artifact: any handle.",
    right:
      "see: read its files and artifacts. copy: copy its tree or run a command there. message: handoff to its session.",
    reason: "Why your work needs it, in one line.",
  },

  /** `reach_grant` wrote a new grant. */
  granted: (delegate: string, right: ReachRight, said: string) =>
    `${delegate} may ${rightSaid[right]} ${said} from now, until you revoke it.`,
  /** `reach_grant` found the same grant standing and refreshed it. */
  refreshed: (delegate: string, right: ReachRight, said: string) =>
    `${delegate} already held the right to ${rightSaid[right]} ${said}; the grant stands, dated now.`,
  /** `reach_grant` with `revoke` took grants back. */
  revoked: (delegate: string, rights: readonly ReachRight[], said: string) =>
    `${delegate} may no longer ${rights.map((right) => rightSaid[right]).join(", ")} ${said} by a grant.`,
  /** `reach_grant` with `revoke` found none of the caller's to take back. */
  noneToRevoke: (delegate: string, said: string) =>
    `No grant you or a session under you made lets ${delegate} reach ${said}.`,
  /** Grants on the thing stand that the caller did not make, nor a session under it. */
  othersStand: (count: number) =>
    `${count === 1 ? "1 grant" : `${count} grants`} on it from a session above you or the person still stand; only they revoke them.`,
  /** The grantee was told of the grant, or why not. */
  told: "It was told.",
  untold: (why: string) => `It was not told: ${why}`,

  /** `reach_grant` named a delegate in another project. */
  otherProject: (delegate: string) =>
    `${delegate} works in another project: you grant reach only to delegates of your own project.`,
  /** The caller would grant a right it does not hold itself. */
  grantorUnreached: (right: ReachRight, said: string) =>
    `You can't ${rightSaid[right]} ${said} yourself, so you can't grant it.`,
  /** A message right names a thing no session works in now. */
  noSession: (said: string) =>
    `${said} has no session working there now to message.`,
  /** A machine is no agent's work. */
  machine: (said: string) =>
    `${said} is a machine, no agent's work: name a session, workspace, work item or artifact.`,
  /** A `reach_grant` without a right that grants. */
  rightNeeded:
    "Name the right to grant: see, copy or message. Only a revoke goes without one.",

  /** `reach_ask` from a session that reaches it already. */
  reachedAlready: (right: ReachRight, said: string) =>
    `You may ${rightSaid[right]} ${said} already: go on.`,
  /** `reach_ask` from a session with no parent to ask. */
  noParent:
    "You have no parent session to ask: only a delegate asks its parent for reach.",
  /** `reach_ask` whose parent no message can reach now. */
  parentAway: (parent: string) =>
    `Your parent ${parent} can't be reached now, so nothing was asked. Go on with what you can reach.`,
  /** `reach_ask` handed to the parent. */
  asked: (parent: string, right: ReachRight, said: string) =>
    `Asked your parent ${parent} for the right to ${rightSaid[right]} ${said}. Its answer reaches you as a message; work that doesn't need it goes on meanwhile.`,
  /** The ask as the parent reads it in its "[delegate-ask ...]" message. */
  askBody: (right: ReachRight, said: string, reason: string) =>
    `reach_ask: the right to ${rightSaid[right]} ${said}. Why: ${reason}`,
  askInstruction:
    "Answer it with answer_delegate(target, requestId): allowed as asked grants it, as reach_grant would, and deny=true refuses it. Revoke a grant later with reach_grant and revoke=true.",

  /** What the delegate is told of a grant made to it. */
  toldGranted: (grantor: string, right: ReachRight, said: string, at: string) =>
    `${grantor} granted you the right to ${rightSaid[right]} ${said} (at="${at}").`,
  /** What the delegate is told of grants revoked. */
  toldRevoked: (grantor: string, rights: readonly ReachRight[], said: string) =>
    `${grantor} revoked your right to ${rights.map((right) => rightSaid[right]).join(", ")} ${said}.`,
  /** What the delegate is told when its parent denies its ask. */
  toldDenied: (parent: string, right: ReachRight, said: string) =>
    `${parent} refused your ask to ${rightSaid[right]} ${said}. Go on without it, or ask it why with handoff.`,
  /** `answer_delegate` refused a reach ask. */
  denied: (delegate: string, right: ReachRight, said: string) =>
    `Refused ${delegate} the right to ${rightSaid[right]} ${said}.`,
  /** `answer_delegate` with `forward` on a reach ask. */
  askKept:
    "A reach ask is yours to answer: only a delegate's parent grants its reach. Answer it with answer_delegate(target, requestId), or deny=true.",
  /** `answer_delegate` on a reach ask its delegate asked of another session. */
  askNotYours: (requestId: string) =>
    `${requestId} was asked of another session; that session answers it.`,
  /** `answer_delegate` on a reach ask whose delegate or thing is gone. */
  askGone: (requestId: string) =>
    `${requestId} names a delegate or a thing the hub no longer holds.`,
  /** The person answered a request that is no delegate's reach ask. */
  askUnknown: (requestId: string) =>
    `${requestId} is no delegate's reach ask the hub holds.`,
  /** `answer_delegate` on a reach ask already answered. */
  askSettled: (requestId: string) =>
    `${requestId} waits on no one now: it was answered.`,

  /** `delegate_list`'s heading over the grants standing under the caller. */
  listHeading:
    "Reach granted under you (reach_grant with revoke=true takes one back):",
  /** One standing grant as `delegate_list` lists it. */
  listLine: (
    delegate: string,
    right: ReachRight,
    said: string,
    by: string,
    when: string
  ) =>
    `- ${delegate} may ${rightSaid[right]} ${said}, granted by ${by} ${when}`,
  /** The person granted it (a link in their message). */
  byPerson: "the person",
  /** The person as a sentence's grantor, answering a delegate's reach ask on its card. */
  thePerson: "The person",
};
