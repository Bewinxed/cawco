import type { DelegateAnswerer, SettledDelegateAsk } from "../protocol";
import type { ReachRight } from "../reach-rights";
import { unhandled } from "../unhandled";
import { unstopped } from "./ask-lines";

/**
 * What `delegate_list` with a `target` says of one delegate, as its parent
 * reads it (hub presenters/sessions.ts `delegatePeekWords`): who it is, what
 * it does now, its last steps, its context, what it has made and its last
 * words. Agent-facing words: no screen draws them.
 */
export const delegatePeekWords = {
  /** Its turn runs and a call is open: the call, and how long it has run. */
  nowStep: (step: string, lasted: string) => `Now: ${step}, for ${lasted}.`,
  /** Its turn runs between calls: it thinks or writes. */
  nowThinking: (since: string) =>
    `Now: thinking or writing, its last step ${since}.`,
  /** No turn runs. */
  nowIdle: (lasted: string) => `Now: idle for ${lasted}.`,
  /** Its session has ended. */
  nowEnded: "Now: ended.",
  stepsHeading: (shown: number) =>
    `Last ${shown === 1 ? "step" : `${shown} steps`}, newest first:`,
  stepsNone: "Steps: none yet.",
  stepsUnread: (why: string) =>
    `Steps: its transcript could not be read: ${why}`,
  /** A step whose call a hook changed before it ran: the hook, and what the call was about before, each null where not known. */
  changed: (hook: string | null, from: string | null) =>
    `changed by ${hook ?? "a hook"}${from === null ? "" : ` from ${from}`}`,
  /** A step that ended in an error. */
  failed: "failed",
  /** A step whose call was denied at its ask. */
  denied: "denied",
  /** A step whose result has not landed. */
  running: "running",
  /** More steps than the answer names. */
  stepsMore: (total: number) =>
    `${total} steps; detailed for all. Older steps: delegate_list with this target, response_format detailed and page 1, 2, … (50 a page, each with its time).`,
  /** The walk back through its transcript stopped before the page's steps. */
  stepsCut: (pages: number) =>
    `Only its newest ${pages} transcript pages were read; steps older than these are not counted.`,
  context: (tokens: string, share: string) =>
    `Context: ${tokens} tokens in its window${share}.`,
  contextShare: (percent: number, window: string) =>
    `, ${percent}% of its model's ${window}`,
  contextWindowUnknown: (why: string) =>
    `; its model's window is unknown (${why})`,
  contextNone:
    "Context: its harness has reported no figure for its window yet.",
  madeHeading: "Made so far:",
  commits: (count: number, subjects: readonly string[]) =>
    `- ${count === 1 ? "1 commit" : `${count} commits`} on no remote${subjects.length > 0 ? `: ${subjects.map((subject) => `“${subject}”`).join("; ")}` : ""}`,
  uncommitted: (count: number) =>
    `- ${count === 1 ? "1 uncommitted changed file" : `${count} uncommitted changed files`}`,
  outputs: (paths: readonly string[]) =>
    paths.length === 0
      ? "- nothing in $TMPDIR/outputs/"
      : `- in $TMPDIR/outputs/: ${paths.join(", ")}`,
  outputsUnread:
    "- its clone is closed, so its outputs folder and commit subjects were not read",
  handed: (links: readonly string[]) =>
    links.length === 0
      ? "- no artifact handed up to you"
      : `- handed up to you: ${links.join(", ")}`,
  madeUnread: (why: string) => `- its workspace could not be read: ${why}`,
  lastWords: (when: string, text: string) => `Last words (${when}): ${text}`,
  lastWordsNone: "Last words: none yet.",
};

/**
 * What a parent is told while its delegate waits on the person (hub
 * delegate-waits.ts): the ask the person alone holds, an ask it was handed
 * that went to the person, and how each ended. Its transcript draws each as
 * a note titled by its line (core injected.ts `delegateWaitNotice`); the
 * agent reads the body.
 */
export const delegateWaitWords = {
  /** The note's kind, as the parent's transcript draws it. */
  noteKind: "Delegate",
  /** The note's title, by what it tells; the words of a chip too, `who` naming a session it waits on. */
  waitsLine: (delegate: string, who = "the person") =>
    `${delegate} waits on ${who}`,
  /** A run the hub started on another session's work (a check's reviewer), said to the session that answers for it: whose work it is. */
  standsOn: (run: string, work: string) =>
    `CawCo started ${run} on the work of ${work}, which you direct, so what it asks comes to you. It reports to CawCo.`,
  /** Such a run named in a notice: itself, and whose work it is on. */
  onWorkOf: (run: string, work: string) => `${run} (on the work of ${work})`,
  /** What a finished session is told while the check of its work waits: `waits`, each a {@link listed}. */
  checkWaits: (waits: readonly string[]) =>
    `The check ${waits.join("; and ")}. That is theirs to answer, not yours.`,
  /** The builder's chip while its check waits, whole: what holds it (`held`, "being checked by Advisor"), then the wait ({@link listed}). */
  heldWaits: (held: string, waits: string) => `${held}, which ${waits}`,
  /**
   * A delegate's open questions in `delegate_list` (hub answer-waits.ts):
   * `who` is to answer them, and `what`, each a {@link listedCard} or a
   * {@link listedAsk}.
   */
  listed: (who: string, what: string) => `waits on ${who}: ${what}`,
  /** One card in {@link listed}, by its link; `since`: how long ago it was put, when known. */
  listedCard: (link: string, since: string | null) =>
    since === null ? link : `${link} (asked ${since})`,
  /** One ask in {@link listed}, `what` quoted, with the request `answer_delegate` names it by. */
  listedAsk: (what: string, request: string, since: string | null) =>
    `the ask ${what} (${[`request ${request}`, ...(since === null ? [] : [`asked ${since}`])].join(", ")})`,
  /** Who answers an ask routed to its asker's parent, in {@link listed}. */
  theController: "the session that directs it, by answer_delegate",
  /** The reader itself, of an ask routed to it, in {@link listed}. */
  theReader: "you, by answer_delegate",
  /** What a question off the person's list waits on, in {@link listed} (hub changing.ts). */
  theChange: "the change of what it asks the person about",
  /** What a sign-in the person made waits on, in {@link listed}: whether its session holds the tools. */
  itsMachine: "its own machine",
  personsNowLine: (delegate: string) => `${delegate}'s ask is the person's now`,
  endedLine: (delegate: string, persons: boolean) =>
    `${delegate}'s ask to ${persons ? "the person" : "you"} ended`,
  tookOverLine: (delegate: string) =>
    `The person took over ${delegate}'s browser`,
  /** An ask only the person answers: a browser to take over, or anything else. */
  browserHeld: (delegate: string, origin: string, reason: string) =>
    `Your delegate ${delegate} asked the person to take over its browser on ${origin}: “${reason}”.`,
  held: (delegate: string, what: string) =>
    `Your delegate ${delegate} asked the person: “${what}”.`,
  personOnly:
    "Only the person can answer it, so answer_delegate is refused for it. Its work waits on them: tell them if they may not have seen it, and plan around the wait. You hear here when it ends.",
  /** An ask handed to the parent that went to the person: forwarded, or unread while the parent could read nothing. */
  personsNow: (delegate: string, request: string) =>
    `The ask of your delegate ${delegate} (request ${request}), which you had not answered, waits on the person now, on every screen and their phone. You may still answer it with answer_delegate. You hear here when it ends.`,
  /** Beside a report that waited for its reader's machine while its work item went on: how to read it. */
  reportSince: (again: boolean) =>
    again
      ? "This report waited while your machine was away. Its work was taken up again since and has ended again: this says how it stood then, and its later report how it stands."
      : "This report waited while your machine was away. Its work was taken up again since and is not finished: this says how it stood then, not how it stands.",
  /** How the ask ended, after what it asked. */
  ended: (delegate: string, what: string, how: string) =>
    `The ask “${what}” of your delegate ${delegate} ended: ${how}`,
  approved: (by: string) => `${by} approved it.`,
  denied: (by: string) => `${by} denied it.`,
  answered: (by: string) =>
    `${by} answered it; your delegate reads the answer.`,
  declined: (by: string) =>
    `${by} declined it; your delegate was told their words.`,
  /** Who answered, by where: the person on a named device, the person, another session. */
  thePersonOn: (device: string) => `the person, on ${device},`,
  thePerson: "the person",
  /** An approval its delegate had open as it entered Full Send. */
  fullSend: "Full Send",
  harness: "it was answered in its session's own interface.",
  tookOver:
    "the person took over its browser. Its browser tools are refused until they hand it back; you hear here when they do.",
  handedBack: (origin: string | null) =>
    `the person handed its browser back${origin ? ` on ${origin}` : ""}, and your delegate goes on.`,
  connected: "the person signed the hub in, and your delegate goes on.",
  withdrawn: "it was withdrawn before anyone answered it.",
  /**
   * An ask the hub closed on its own because it no longer applied (`why`:
   * the hub's reason, a sentence with no stop): what the parent weighs in
   * deciding whether to ask or propose again from where things stand now.
   */
  closed: (why: string) =>
    `CawCo closed it before anyone answered, as it no longer applies: ${unstopped(why)}.`,
  /** An ask its delegate took back, or put again in a newer one (`why`: its own words). */
  tookBack: (why: string) =>
    `your delegate took it back before anyone answered: ${unstopped(why)}.`,
  /** An ask another session of the project closed, with what it gave as evidence. */
  closedBySession: (why: string) =>
    `another session of its project closed it before anyone answered: ${unstopped(why)}.`,
  /** An ask that ended across a hub restart, told as the next hub starts. */
  endedWithHub: "it ended as the hub restarted; nobody answered it.",
  /** Settled by the hub with no answer it can name (a move whose job ended). */
  settled: "it no longer waits on anyone.",
  /** A parent's answer_delegate to an ask only the person answers, refused. */
  refused:
    "That ask waits on the person; only they answer it. Tell them, or plan around the wait.",
};

/** How an item that is over ended, after "had". */
const ITEM_OVER: Partial<Record<string, string>> = {
  cancelled: "been cancelled",
  done: "finished",
  failed: "failed",
};

/** What `answer_delegate` says became of an answer, after whose ask it answered (hub delegation-sends.ts `answerAsk`). */
export const delegateAnswerWords = {
  /** The delegate's process is up: the answer is in its turn, or starts one. */
  reaches: "It reads the answer in its running turn, or as its next.",
  /** The delegate is at rest: the hub keeps the answer and starts it. */
  wakes: "It was asleep: the hub keeps the answer and wakes it with it.",
  unreached: (why: string) =>
    `The answer is recorded, but did not reach it: ${why}.`,
  /** Its item ended before the answer: how. */
  itemOver: (state: string, error: string | null) =>
    `Its work item had ${ITEM_OVER[state] ?? `ended ${state}`}${error ? `: ${unstopped(error.split("\n")[0])}` : ""}.`,
  /** Refused: the ask is closed, or its session takes no turn again. */
  notRecorded: "Your answer was not recorded and nothing was sent.",
  /** What the delegate reads of a call its parent denied. */
  denied: "Your parent session denied this call, so it did not run.",
  /** What it reads of a question its parent closed with no answer. */
  dismissed: "Your parent session closed this question without answering it.",
};

/** Dollars as the hub says money: "$4.17". */
const usd = (dollars: number): string => `$${dollars.toFixed(2)}`;

/** Tokens as a context is said: "120k tokens". */
const tokenCount = (count: number): string =>
  `${Math.round(count / 1000).toLocaleString("en")}k tokens`;

/** A turn's cost as `delegate_list` reads it (hub delegation-tree.ts `TurnCost`). */
interface TurnCost {
  cache: "warm" | "cold" | "unknown";
  tokens: number | null;
  usd: number | null;
}

/** A context's size, or that its harness reported none. */
const contextOf = (cost: TurnCost): string =>
  cost.tokens === null ? "context unread" : tokenCount(cost.tokens);

/**
 * What `delegate_list` says a turn costs by recorded usage (hub
 * presenters/sessions.ts `delegateListWords`), so its reader weighs its own
 * next turn, a delegate taken up again, and a fresh delegate's first turn
 * before it delegates. Agent-facing words: no screen draws them.
 */
export const delegateCostWords = {
  /** The answer's first line: the reader's own next turn, by its recent turns. */
  own: (cost: TurnCost) =>
    cost.usd === null
      ? `Your next turn: unpriced (${cost.cache === "unknown" ? "cache state unknown" : "none of yours recorded yet"}), ${contextOf(cost)}.`
      : `Your next turn: ${usd(cost.usd)} by your recent turns, ${contextOf(cost)}, cache ${cost.cache}.`,
  /** The second: each type's fresh first turn, `starts` from {@link delegateCostWords.freshType}. */
  fresh: (starts: readonly string[]) =>
    `A fresh delegate's first turn, the median of recorded ones (sessions): ${starts.join(", ")}.`,
  /** One type's fresh first turn: its median and the sessions it rests on, or none. */
  freshType: (type: string, first: { sessions: number; usd: number } | null) =>
    first
      ? `${type} ${usd(first.usd)} (${first.sessions})`
      : `${type} no recorded first turn`,
  /** What taking a delegate up again costs: its next turn while warm, resuming its context once cold. */
  reentry: (cost: TurnCost) => {
    switch (cost.cache) {
      case "warm":
        return cost.usd === null
          ? `next turn unpriced (none of its own recorded yet), ${contextOf(cost)}`
          : `next turn ${usd(cost.usd)}, ${contextOf(cost)}`;
      case "cold":
        return cost.usd === null
          ? `resuming unpriced (${contextOf(cost)} or its rates unread)`
          : `resuming writes ${contextOf(cost)} for ${usd(cost.usd)}`;
      case "unknown":
        return `taking it up unpriced (cache state unknown), ${contextOf(cost)}`;
      default:
        return unhandled("cache state", cost.cache);
    }
  },
};

/** Who answered an ask, after what they answered. */
const answeredBy: Record<DelegateAnswerer, string> = {
  person: "by you",
  session: "by an agent",
};

/** How a delegate's ask that waits no more ended, beside its line in its parent's transcript: a question is answered, anything else allowed, by whom where that is known. A reach ask (`reach`) is withdrawn only as its delegate's work ends (hub reach-calls.ts `withdrawEnded`). */
export const delegateAskSettledWord = (
  {
    by,
    requestKind,
    status,
  }: Pick<SettledDelegateAsk, "by" | "requestKind" | "status">,
  reach: boolean
): string => {
  const question = requestKind === "question";
  const said = (answer: string) =>
    by ? `${answer} ${answeredBy[by]}` : answer;
  switch (status) {
    case "answered":
      return said(question ? "answered" : "approved");
    case "denied":
      return said(question ? "declined" : "denied");
    case "withdrawn":
      return reach ? "delegate ended" : "withdrawn";
    default:
      return unhandled("ask status", status);
  }
};

/** What a delegate asks to do to a thing, before the thing's name: what allowing it lets it do (reach-rights.ts). */
const asksTo: Record<ReachRight, string> = {
  see: "asks to read the files, artifacts and report of",
  copy: "asks to copy files from and run commands in",
  message: "asks to send messages to",
};

/**
 * What a delegate's card says of its reach ask (hub reach-calls.ts), which
 * the person answers there as its parent would: the person-facing words.
 */
export const delegateReachWords = {
  asksTo,
  /** The ask in one line of text: who asks, what for, and the thing by its name. */
  asks: (delegate: string, right: ReachRight, thing: string) =>
    `${delegate} ${asksTo[right]} ${thing}`,
  /** The same after the asker's name, said already: "Asks to read …". */
  asked: (right: ReachRight, thing: string) =>
    `Asks${asksTo[right].slice("asks".length)} ${thing}`,
  /** The thing it asks for, while its name is read or when none is known. */
  unnamed: "another session",
  /** Whose answer it waits on: the session it was asked of can't allow it, or can as well. */
  onlyYou:
    "Only you can approve this. This session has no access to it either.",
  youOrSession: "You or this session can answer.",
  allow: "Approve",
  deny: "Deny",
  allowing: "Approving…",
  denying: "Denying…",
  /** The button's accessible name: the act and the ask it answers. */
  allowAsk: (ask: string) => `Approve: ${ask}`,
  denyAsk: (ask: string) => `Deny: ${ask}`,
  /** The hub refused the person's answer. */
  refused: "Answer rejected",
};
