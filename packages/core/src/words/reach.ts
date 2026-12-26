import { REACH_RIGHTS, type ReachRight } from "../reach-rights";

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

/** A session's line, as every tool and refusal names it (hub reach.ts). */
const LINE = "your line (you, the sessions above you and those under you)";

/** Who sees another's work without a grant (reach.ts `see`), said once for every tool and refusal. */
const SEES = `You see the work of ${LINE}, your project's when you lead it, what its cold sessions left, and what a grant or a link handed to you names.`;

/** Who copies and runs in another's work without a grant (reach.ts `copy`). */
const COPIES =
  "You copy and run in your own work, the work of sessions under you, your project's when you lead it, and what a copy grant names.";

/** Who messages another session without a grant (reach.ts `message`). */
const MESSAGES = `You message ${LINE} and your project's lead; any other session takes a message grant.`;

/** The grant model, one line on every tool that writes, asks for or lists a grant. */
const GRANTS =
  "A grant is one delegate's alone: its parent writes it with reach_grant, or by allowing the delegate's reach_ask with answer_delegate, and revokes it with reach_grant. A parent grants only what it reaches with that right itself; the person may allow any reach_ask, on the delegate's card.";

/** How a tool's parameter names another agent's work: never a machine, which is no one's. */
const WORK =
  "a session, workspace, work item or artifact, by its handle, id or cawco: link";

/** What each right lets its holder do, as a `right` parameter says it. */
const RIGHTS =
  "see: read its files, artifacts and report. copy: copy its tree or run a command there. message: handoff to its session.";

/** Who grants what a parent can't reach: `above`, a session above it, by its title and handle, or the person alone. A session's own work is no one's to grant but a session above the delegate. */
const whoCan = (above: string | null): string =>
  above
    ? `${above}, above you, can, with reach_grant; so can the person.`
    : "No session above you can either: only the person can allow it.";

/** {@link reachWords.askBody} read back: the right, the thing as it was named, its short id apart, and why. */
const ASK_BODY =
  /^reach_ask: the right to (see|copy and run in|message) (.+?)(?: \(([0-9a-f]{8})\))?\. Why: ([\s\S]*)$/u;

/**
 * A reach ask's body as the parent's transcript holds it, read back for the
 * person: what it asks, on what (`kind` and `name` as the hub said them),
 * and why. Null for any other ask's body.
 */
export const reachAskRead = (
  body: string
): {
  id: string | null;
  kind: string;
  name: string;
  reason: string;
  right: ReachRight;
} | null => {
  const [, said, thing, id, reason] = ASK_BODY.exec(body.trim()) ?? [];
  const right = REACH_RIGHTS.find((one) => rightSaid[one] === said);
  if (!(right && thing)) {
    return null;
  }
  const [kind = "", ...name] = thing.split(" ");
  return {
    id: id ?? null,
    kind,
    name: name.join(" "),
    reason: reason ?? "",
    right,
  };
};

export const reachWords = {
  rightSaid,
  /** A tool's `at` that names where it reads or runs: any place, a machine included (hub places.ts). */
  place:
    "A session, workspace, work item, artifact or machine, by its handle, id or cawco: link",
  /** A tool's parameter that names another agent's work, mid-sentence: never a machine. */
  work: WORK,
  sees: SEES,
  copies: COPIES,
  messages: MESSAGES,
  grants: GRANTS,
  /**
   * What every session launches with, after how a thing is named (core
   * references.ts `REFERENCE_GUIDANCE`): how a tool takes it back, and the
   * reach rule in one sentence.
   */
  guidance: `A tool takes any of them by that link, its handle or its id, and the place it reads or runs in as \`at\`. You reach ${LINE} and, as its lead, your project; anything else takes a grant, which a delegate asks its parent for with reach_ask.`,
  /** A tool refused the caller sight of `said`, named by the handle `at`. */
  seeRefused: (said: string, at: string) =>
    `You don't see ${said}. ${SEES} Ask your parent for it with ${askCall("see", at)}.`,
  /** A tool refused the caller a copy of `said`, or a command run there. */
  copyRefused: (said: string, at: string) =>
    `You can't copy or run in ${said}. ${COPIES} Ask your parent for it with ${askCall("copy", at)}.`,
  /** `handoff` refused the caller a message to session `said`. */
  messageRefused: (said: string, at: string) =>
    `You can't message ${said}. ${MESSAGES} Ask your parent for it with ${askCall("message", at)}.`,

  grantTool: {
    description: `Grants one of your delegates the right to see, copy and run in, or message work outside its line, or revokes it. Use it when a delegate must build on or talk to another agent's work. ${GRANTS}`,
    delegate:
      "Your delegate, at any depth under you and in your project: its handle, id or cawco: link.",
    at: `The other agent's work: ${WORK}. A message grant names the session working there.`,
    right: RIGHTS,
    revoke:
      "true takes back the grants you or a session under you made on `at`: `right` alone, or every right without it.",
  },
  askTool: {
    description: `Asks your parent for the right to see, copy and run in, or message work outside your line. Use it when a tool refused you another agent's work or session; the answer arrives as a message. ${GRANTS}`,
    at: `The other agent's work: ${WORK}. A message right names the session working there.`,
    right: RIGHTS,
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
  /**
   * The caller would grant a right it does not hold itself, on an ask still
   * `waiting` or on its own; `above`, the nearest session above it that holds
   * the right, which can.
   */
  grantorUnreached: (
    right: ReachRight,
    said: string,
    above: string | null,
    waiting: boolean
  ) =>
    [
      `You can't ${rightSaid[right]} ${said} yourself, so you can't grant it.`,
      whoCan(above),
      waiting
        ? "The ask still waits for the person on the delegate's card."
        : "The person allows it on the delegate's card once the delegate asks with reach_ask.",
    ].join(" "),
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
  asked: (
    parent: string,
    right: ReachRight,
    said: string,
    onlyPerson: boolean
  ) =>
    onlyPerson
      ? `Asked for the right to ${rightSaid[right]} ${said}. Your parent ${parent} was told but can't reach it itself, so it waits for the person to allow. The answer reaches you as a message; work that doesn't need it goes on meanwhile.`
      : `Asked your parent ${parent} for the right to ${rightSaid[right]} ${said}. Its answer reaches you as a message; work that doesn't need it goes on meanwhile.`,
  /** The ask as the parent reads it in its "[delegate-ask ...]" message. */
  askBody: (right: ReachRight, said: string, reason: string) =>
    `reach_ask: the right to ${rightSaid[right]} ${said}. Why: ${reason}`,
  askInstruction:
    "Answer it with answer_delegate(target, requestId): allowed as asked grants it, as reach_grant would, and deny=true refuses it. Revoke a grant later with reach_grant and revoke=true.",

  /** The same, where the parent can't reach the thing with that right: it leaves the ask to who can ({@link whoCan}). */
  askNotYourGrant: (right: ReachRight, above: string | null) =>
    `This one isn't yours to allow: you can't ${rightSaid[right]} it yourself. ${whoCan(above)} It waits for the person on the delegate's card, and the delegate hears the answer. Leave it to them and go on.`,

  /** What the delegate is told of a grant made to it. */
  toldGranted: (grantor: string, right: ReachRight, said: string, at: string) =>
    `${grantor} allowed you to ${rightSaid[right]} ${said} (at="${at}").`,
  /** What the delegate is told of grants revoked. */
  toldRevoked: (grantor: string, rights: readonly ReachRight[], said: string) =>
    `${grantor} revoked your right to ${rights.map((right) => rightSaid[right]).join(", ")} ${said}.`,
  /** What the delegate is told when its parent denies its ask. */
  toldDenied: (parent: string, right: ReachRight, said: string) =>
    `${parent} denied your ask to ${rightSaid[right]} ${said}. Continue without it, or ask why with handoff.`,
  /** `answer_delegate` refused a reach ask. */
  denied: (delegate: string, right: ReachRight, said: string) =>
    `Refused ${delegate} the right to ${rightSaid[right]} ${said}.`,
  /** `answer_delegate` with `forward` on a reach ask. */
  askKept:
    "A reach ask is yours to answer: only a delegate's parent grants its reach. Answer it with answer_delegate(target, requestId), or deny=true.",
  /** `answer_delegate` with `forward` on a reach ask the person alone can allow: it waits on them already. */
  askWithPerson:
    "This reach ask waits for the person already, on the delegate's card: you can't reach the thing yourself, so there is nothing to forward. Go on.",
  /** `answer_delegate` on a reach ask its delegate asked of another session. */
  askNotYours: (requestId: string) =>
    `${requestId} was asked of another session; that session answers it.`,
  /** `answer_delegate` on a reach ask whose delegate or thing is gone. */
  askGone: (requestId: string) =>
    `${requestId} names a delegate or a thing the hub no longer holds.`,
  /** The person answered a request that is no delegate's reach ask. */
  askUnknown: (requestId: string) =>
    `No open delegate reach ask matches ${requestId}.`,
  /** `answer_delegate` on a reach ask already answered. */
  askSettled: (requestId: string) =>
    `${requestId} waits on no one now: it was answered.`,

  /** `answer_delegate`, or the person, on a reach ask whose delegate's work ended before any answer. */
  askWithdrawn: (requestId: string) =>
    `${requestId} waits on no one now: its delegate's work ended before it was answered.`,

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
