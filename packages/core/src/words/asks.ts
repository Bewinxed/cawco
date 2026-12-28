/**
 * What an ask says, wherever it stands (its card in the transcript, its row
 * in Needs you, the peek): its title, its answer field, a browser ask's
 * Take over. The dashboard and the app render them from here (the app as
 * `Words.Asks`, CawCoCore/Words.generated.swift).
 */
import type { BrowserSharers, SignInShare } from "../browser";
import { commonWords } from "./common";

/** An origin as a person reads it: its host. */
const hostOf = (origin: string): string =>
  URL.canParse(origin) ? new URL(origin).host : origin;

export const askWords = {
  /** A browser ask's consequence, before the person hands it over. */
  browserHeld: "Hidden from agents until you hand it back.",
  /** The card's title where the conversation's own agent asks: its mark says who. */
  permission: "Permission request",
  question: "Question",
  browserHelp: "Needs your help in the browser",
  /** The same where another session asks, and as a screen reader names any. */
  permissionFrom: (who: string) => `Permission request from ${who}`,
  questionFrom: (who: string) => `Question from ${who}`,
  browserAskFrom: (who: string) => `${who} needs your help in the browser`,
  /** A browser ask's field: the person's words for the agent, sent with their answer. */
  noteFor: (who: string) => `Note for ${who}…`,
  /** A plan's yes: the agent leaves plan mode and starts on it, and while it goes. */
  goAhead: "Go ahead",
  goingAhead: "Going ahead…",
  /** A browser ask, as Needs you names its kind. */
  browserAsk: "Browser ask",
  /** The clip or the design a question shows, as the press that opens it. */
  openShown: (name: string) => `Open ${name}`,
  /** A clip with no words of its own, as {@link askWords.openShown} names it. */
  shownClip: "clip",
  /** A design with no story named, as {@link askWords.openShown} names it. */
  shownDesign: "design",
  /** A browser ask's yes, and while it goes. */
  takeOver: "Take over",
  takingOver: "Taking over…",
  /** A take-over the hub refused: what it said goes between. */
  cantTakeOver: "Couldn't take over.",
  stillWaiting: "The agent is still waiting; try Take over again.",
  /**
   * A connect ask (hub connect-asks.ts), the card in the transcript at the
   * call that asked: its name, as a screen reader names it, first asked and
   * asked again once its sign-in ended.
   */
  connectAskFrom: (who: string) => `Connect ask from ${who}`,
  reconnectAskFrom: (who: string) => `Reconnect ask from ${who}`,
  /** A connect ask, as Needs you names its kind. */
  connectAsk: "Connect ask",
  /** The card's head: who connects to what. */
  connectTitle: (server: string) => `Connect ${server} to Caw&Co`,
  reconnectTitle: (server: string) => `Reconnect ${server} to Caw&Co`,
  /** What the sign-in reads and can't do, by the access it asks for. */
  readReach: "Reads what you can see there. Can't change anything.",
  writeReach: "Reads and changes what you can there.",
  /** A reconnect's access, held from the last sign-in. */
  asBefore: (access: string) => `${access}, as before.`,
  readOnly: "Read-only",
  readWrite: "Read & write",
  /** Who keeps the sign-in, and for how long. */
  connectReach: (server: string) =>
    `The hub keeps the sign-in for the fleet: every session with ${server} gets it until you remove it on the MCP page.`,
  /** Its yes, first asked and asked again, and its no, and while each goes. */
  connect: (server: string) => `Connect ${server}`,
  reconnect: (server: string) => `Reconnect ${server}`,
  notNow: "Not now",
  declining: "Declining…",
  signingIn: (server: string) => `Signing in to ${server}…`,
  /** Under the address while the provider's page is open. */
  /** Connect's label while its sign-in is under way: a fresh one, in a new tab. */
  connectAgain: commonWords.signInAgain,
  connectWaiting: (server: string) =>
    `Finish in the ${server} tab. This card waits for it.`,
  /** The beat in the card once the hub has signed in, before it becomes the record. */
  connectedAs: (who: string) => `Connected as ${who}`,
  connected: "Connected",
  /**
   * A sign-in that did not come back, in the card's centre, in the error
   * formula: what happened, then what is safe and the way on.
   */
  connectRefused: (server: string) => `Couldn't start the ${server} sign-in.`,
  connectPageExpired: (server: string) =>
    `${server}'s sign-in page expired before it finished.`,
  connectFailedNext: (who: string) =>
    `Nothing was connected, and ${who} is still waiting. Try again opens the sign-in again.`,
  connectRefusedNext: (who: string) =>
    `Nothing was connected, and ${who} is still waiting. Show details has what the hub said; Try again starts it again.`,
  /** Not now, refused on its way: what refused it goes after. */
  cantSendAnswer: "Couldn't send that answer.",
  /**
   * Why the hub closed a proposal to a project file on its own (hub
   * memory.ts `closeStale`): the file changed under it, so it no longer
   * applies. Kept in the closing commit's message, and said to whoever
   * hears the ask end.
   */
  proposalClosed: (path: string) =>
    `${path} changed after it was proposed, and the proposal no longer applies to it`,
  /**
   * What the proposing session reads when its proposal closed so: under
   * the ask's origin, which wakes it as an answer does.
   */
  proposalClosedTold: (id: string, path: string) =>
    `Your proposal ${id} is closed: ${path} changed after you proposed it, and the proposal no longer applies to it. Nothing was written, and it no longer waits on the person. Read ${path} as it is now; if the change is still wanted, propose it again from that.`,
  /**
   * The line the person reads of that notice in the proposing session's
   * transcript, where the closed card stood.
   */
  proposalClosedLine: (path: string) =>
    `Proposal closed: ${path} changed under it`,
  /**
   * Approve pressed on a proposal whose file changed in the moment before
   * (an edit not yet committed, or a commit landing with the press): the
   * hub closes it then, said after "Couldn't send that answer." as the card
   * leaves.
   */
  proposalClosedOnAnswer: (path: string) =>
    `${path} changed since this was proposed, so the proposal no longer applied and CawCo closed it.`,
  /** Said after {@link proposalClosedOnAnswer} when its proposing session was told. */
  proposerTold: (proposer: string) =>
    `${proposer} was told, to propose again from what the file says now.`,
  /**
   * A design proposal kept by a hub from before proposals kept what they
   * were proposed against: closed as the hub starts, since whether it still
   * applies can't be told. Its why, what its session reads, and its line.
   */
  proposalUnbased:
    "it was made before CawCo kept what a proposal is made against, so whether it still applies can't be told",
  proposalUnbasedTold: (id: string) =>
    `Your design proposal ${id} is closed: it was made before CawCo kept what a proposal is made against, so whether it still applies can't be told. Nothing was written, and it no longer waits on the person. If the change is still wanted, propose it again.`,
  proposalUnbasedLine: "Proposal closed: made before CawCo kept its base",
  /**
   * A design change the person approved that the hub could not write on the
   * default branch yet, said to the sessions above its proposer: the line,
   * and what follows "ended:" (`why`: the refusal, a sentence).
   */
  proposalOwedLine: "Approved change isn't in the project yet",
  /** `why` is whole sentences, its own stop included. */
  proposalOwed: (why: string) =>
    `the person approved it, but it isn't on the default branch yet. CawCo keeps trying. Reason: ${why}`,
  /**
   * The same, as the person who approved it reads it on a notification:
   * what they approved (`what`, its proposer's one line) and why it isn't in
   * (`why`, one of the four below, whole sentences).
   */
  approvalNotIn: (what: string, why: string) =>
    `“${what}” is approved, but isn't in the project yet. ${why}`,
  approvalPushRefused:
    "The project only takes changes through review. CawCo keeps trying, and you can make the change yourself.",
  approvalNoCheckout:
    "No machine has a copy of the project now. CawCo writes it once one does.",
  approvalPullRefused:
    "The project only takes changes through review, and no machine has a sign-in that can submit it. CawCo keeps trying. Sign in to the project's code host on a machine in CawCo, or make the change yourself.",
  approvalBranchRefused:
    "The project only takes changes through review, and a rule on its code host blocked CawCo from submitting it for review. CawCo keeps trying. Change that rule, or make the change yourself.",
  /**
   * A design change the person approved that went through a pull request
   * CawCo opened (`url`), where the project takes changes by one: its title
   * and body, then, once the review closed it unmerged, its why (its caller
   * ends the sentence), what its proposer reads, its line in the transcript
   * and the notification the person who approved it gets, naming the change
   * (`what`, its proposer's one line).
   */
  approvalPullTitle: (what: string) => `Design system: ${what}`,
  approvalPullBody: (what: string, files: readonly string[]) =>
    `An AI agent proposed this change to the design system (“${what}”), and the user running CawCo approved it.\n\nReview it as usual: merge it to accept the change, edit it here, or close it to turn the change down. CawCo will not apply it another way.\n\nFiles: ${files.join(", ")}`,
  approvalPullClosed: (url: string) =>
    `the person approved it, but the pull request CawCo opened for it, ${url}, was closed without merging. The approved change was dropped`,
  approvalPullClosedTold: (id: string, url: string) =>
    `Your design proposal ${id} is closed: the person approved your change, but the pull request CawCo opened for it, ${url}, was closed without merging, so it was dropped. Check why it was closed; if the change is still wanted, propose it again.`,
  approvalPullClosedLine: "Approved change dropped: the review turned it down",
  approvalPullClosedNotice: (what: string) =>
    `“${what}” was approved, then dropped: the review turned it down`,
  /**
   * A design change the person approved whose pull request was merged with
   * the file saying something else: what the review merged stands. Its why
   * (its caller ends the sentence), what its proposer reads, its line in the
   * transcript, and the notification the person who approved it gets, naming
   * the change (`what`, its proposer's one line).
   */
  approvalMergedWithout: (path: string) =>
    `the person approved it, but the pull request that carried it was merged with ${path} saying something else. The approved change was dropped; what the review merged stands`,
  approvalMergedWithoutTold: (id: string, path: string) =>
    `Your design proposal ${id} is closed: the pull request that carried it was merged, and ${path} says something else now. The person approved your change, but what the review merged stands, so it was dropped. Read ${path} as it is now; if the change is still wanted, propose it again from that.`,
  approvalMergedWithoutLine:
    "Approved change dropped: the review finished with a different version",
  approvalMergedWithoutNotice: (what: string) =>
    `“${what}” was approved, then dropped: the review finished with a different version`,
  /**
   * The notification the person who approved a change (`what`, its
   * proposer's one line) gets when it closed before it could be written:
   * `path` changed under it, or it was proposed before proposals kept their
   * base. Each ends in its own stop.
   */
  approvalStaleNotice: (what: string, path: string) =>
    `“${what}” was approved, then dropped: ${path} changed, so it no longer fits. Ask the agent to propose it again, or make the change yourself.`,
  approvalUnbasedNotice: (what: string) =>
    `“${what}” was approved, then dropped: it was proposed before a CawCo update, so CawCo can't tell whether it still fits. Ask the agent to propose it again, or make the change yourself.`,
  /** While the session's machine is offline. */
  connectOffline: "The machine is offline, so it can't connect yet.",
  /**
   * The line an answer is recorded by where it arrived, in the tool row's form:
   * connected, as whom and with what access; not connected; and a kept
   * sign-in that later lapsed.
   */
  recordConnected: (server: string) => `Connected ${server}`,
  recordConnectedAs: (server: string, who: string) =>
    `Connected ${server} as ${who}`,
  recordReadOnly: "read-only",
  recordReadWrite: "read and write",
  recordNotConnected: (server: string) => `${server} not connected`,
  recordExpired: "sign-in expired",
  /**
   * A connect ask refused before any card, as the asking agent reads it:
   * the server's tools are denied to its session, by its delegate type or
   * by the fleet's own denied tools, so a sign-in would bring it nothing.
   */
  connectDeniedByType: (server: string, type: string) =>
    `${server}'s tools are denied to this session by its delegate type ${type}. Tell the person, or ask your parent for a delegate whose type allows them.`,
  connectDeniedByFleet: (server: string) =>
    `${server}'s tools are denied to every session by the fleet's denied tools. Tell the person; the fleet's list is theirs to change.`,
  /**
   * A connect ask whose sign-in landed, answered from the asking session's
   * own take of it (hub connect-asks.ts): its tools did not reach the
   * session, in its harness's words, or its machine did not say in time; or
   * the session had no process to take it, and this message starts one.
   */
  connectNotTaken: (server: string, said: string) =>
    `Signed in to ${server}, but its tools did not reach this session: ${said}. The sign-in is kept: a new session gets them.`,
  connectTakeUnanswered: (server: string) =>
    `Signed in to ${server}, but this session's machine did not say whether its tools arrived. Search for them before calling one.`,
  /** The session asked for a server signed in to already, which its harness takes only as the session starts again, once this turn ends. */
  connectAtNextStart: (server: string) =>
    `Signed in to ${server} already. Its tools reach this session as it starts again, once this turn ends. To go on with them, set a wait on a step of your plan (todo_write, within "1m") and end the turn.`,
  connectAsleep: (server: string) =>
    `Signed in to ${server}. This session was not running then, so this message started it with ${server} signed in. Search for its tools before calling one; if they are missing, call connect_ask for ${server} again: it asks nobody now, and says what this session holds.`,
  /** The record's tail, the server's name, opens the MCP page. */
  recordOnMcpPage: (server: string) => `${server} on the MCP page`,
  /** A question's answer, sent. */
  answer: "Answer",
  /** Several questions in one ask, answered one at a time: on to the next, and back to the one before. */
  nextQuestion: "Next",
  previousQuestion: "Back",
  /** Which of them the card shows, beside its words. */
  part: (at: number, of: number) => `Part ${at} of ${of}`,
  /** An ask's place among all those its conversation's list holds, in its card's head: as drawn, and read out. */
  place: (at: number, of: number) => `${at} of ${of}`,
  /** To the ask on either side of it. */
  previous: "Previous question",
  next: "Next question",
  /** Folds an ask, and those waiting with it, to their bar on the composer. */
  minimize: "Minimize",
  /** The bar's name, by what it asks: brings it back up. */
  showQuestion: (who: string, what: string) =>
    `Show the question from ${who}: ${what}`,
  showRequest: (who: string, what: string) =>
    `Show the request from ${who}: ${what}`,
  /** A question card's grips on a desk, read out: its height, and the split between what is read and the answer. */
  resizeCard: "Resize the question",
  resizeColumns: "Resize the context beside the question",
  /** The field a question is answered in, in the person's own words: its name, and its hint. */
  yourAnswer: { name: "Your answer", hint: "Your answer…" },
  yourAnswerTo: (question: string) => `Your answer to: ${question}`,
  /** A long command's toggle, either way. */
  wholeCommand: "Show the whole command",
  commandOnOneLine: "Show the command on one line",
};

/** The browser an agent shares, by who it shares it with (core `sharersOf`): the middle one of who can use a sign-in. */
const SHARED: Record<BrowserSharers, { browser: string; name: string }> = {
  project: { browser: "this project's browser", name: "This project" },
  projectless: {
    browser: "the shared browser",
    name: "Other chats",
  },
};

/** A refusal that says what to press next itself. */
const SAYS_NEXT = new RegExp(
  `\\b(?:take over again|pick (?:${Object.values(SHARED)
    .map(({ name }) => name)
    .join("|")}))\\b`,
  "iu"
);

/** Who keeps a sign-in made in an agent's browser. */
export const signInShareWords = {
  title: (who: string, site: string) =>
    `${who} needs you to sign in to ${site}`,
  /** Its title where the conversation's own agent asks: its mark says who. */
  ownTitle: (site: string) => `Needs you to sign in to ${site}`,
  label: "Who can use this sign-in",
  name: (share: SignInShare, sharers: BrowserSharers): string =>
    ({
      agent: "This agent",
      project: SHARED[sharers].name,
      everyone: "All projects",
    })[share],
  /** What the pick's name leaves out, said under it; `machine`, the one the chat runs on. */
  means: (
    share: SignInShare,
    sharers: BrowserSharers,
    machine: string
  ): string | null => {
    if (share === "agent") {
      return "Signs out when this chat ends.";
    }
    return share === "project" && sharers === "projectless"
      ? `Chats without a project on ${machine}.`
      : null;
  },
  suggested: (why: string) => `The agent suggested this: “${why}”`,
  /** The refusal of a take-over whose page opened elsewhere in the browser of those who keep the sign-in: said on the ask's card before anything is typed, where the pick still stands. */
  pageMoved: (
    asked: string,
    landed: string | null,
    share: SignInShare,
    sharers: BrowserSharers
  ): string => {
    const where =
      share === "project" ? SHARED[sharers].browser : "a new browser";
    const goes = landed
      ? `In ${where}, ${hostOf(asked)} goes to ${hostOf(landed)}`
      : `In ${where}, ${hostOf(asked)} doesn't open`;
    const instead =
      share === "project"
        ? "."
        : `, or pick ${SHARED[sharers].name} to keep the current page.`;
    return `${goes}, so you may have to start signing in again. Take over again to continue${instead}`;
  },
  /** The refusal of a pick its machine's agent can't keep. */
  olderMachine: (machine: string, sharers: BrowserSharers) =>
    `Update CawCo on ${machine} to use this, or pick ${SHARED[sharers].name}.`,
  /** The refusal of a sign-in that needs a browser of its own, on a machine that has none to give. */
  noPlace: (most: number, sharers: BrowserSharers) =>
    `All ${most} browsers on this machine are in use. Pick ${SHARED[sharers].name} to share one.`,
  /** Whether a take-over's refusal says what to press next itself: it is shown as it is. */
  saysNext: (refusal: string): boolean => SAYS_NEXT.test(refusal),
};
