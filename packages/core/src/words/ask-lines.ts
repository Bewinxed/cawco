/** What the hub answers an agent about an ask: recorded, closed, not shown. */

import type { CardWaits } from "../ask-card";
import { QUESTION_UNSHOWN } from "../ask-tools";
import type { AskAnswer, AskedQuestion, AskRecord } from "../asks";
import { clockWords, dayWords } from "./account-lines";
import { decisionsWords } from "./decisions";

/** What an ask the hub could not show says to the session that asked it, with why. */
export const unshownAskMessage = (question: boolean, why: string): string =>
  `${question ? QUESTION_UNSHOWN : "This permission request couldn't be shown"} (${why}).`;

/** Why an ask that left unanswered did, when the work item it belonged to ended. */
export const askWorkEndedWhy = "its work item ended";

/** What a session is told when an ask of its is taken back, or refused, because its work item ended. */
export const askWorkEndedWords =
  "Your work item ended, so nobody is asked: an ask lasts only as long as its work.";

/** Why the hub could not show an ask whose fields it could not read, said to the session that sent it; `fields` are dotted paths. */
export const unreadAskWords = (fields: readonly string[]): string =>
  `the hub could not read the ask: ${fields.join(", ") || "its whole body"} ${fields.length > 1 ? "are" : "is"} missing or of the wrong kind`;

/**
 * What a session is told of an ask of its whose stored record no longer
 * reads (hub asks.ts `boot`): withdrawn unanswered, nothing it asked ran,
 * and asking again puts it to the person afresh.
 */
export const askUnreadWords = (id: string): string =>
  `Your ask ${id} was withdrawn unanswered: its stored record no longer reads, so it can't be shown or answered. Nothing it asked ran. If you still need it, ask again.`;

/** What an approve ask's call answers at once, in one paragraph. */
export const askRecordedWords = (ask: { id: string; link: string }): string =>
  `Recorded as ${ask.link}: it waits on the person. Carry on with work independent of it; the answer arrives as a message that names it, and the hub runs the call once he approves. With nothing else to do, end your turn: the answer wakes you.`;

/**
 * What a harness's own prompt is refused with while its answer waits
 * elsewhere (hub ask-routing.ts `releaseTurns`): the call did not run, who
 * it waits on, and that the session goes on without working around it.
 * `form`: the prompt asked for answers, not for leave. `subagent`: a
 * subagent made the call, and the answer goes to the session it works for.
 */
export const promptWaitsWords = (
  link: string,
  how: { form: boolean; routed: boolean; subagent: boolean }
): string => {
  const who = how.routed
    ? "your parent session, which answers it or forwards it to the person"
    : "the person, who is not on this chat now";
  const then = how.form
    ? "make this same call again when it comes, and their answers go to it"
    : "if they approve, make this same call again then, and it runs without asking";
  const answer = how.subagent
    ? "The answer goes to the session that started you, not to you: say in your final answer which call waits, and what it was for."
    : `The answer arrives as a message; ${then}. With nothing else to do, end your turn: the answer wakes you.`;
  return `This call did not run: ${link} waits on ${who}. Nobody has refused it. Don't get the same thing done another way (another command, tool or session), and don't make the call again before the answer. Carry on with work independent of it. ${answer}`;
};

/**
 * What a question's `ask` call answers at once: where it went (the person,
 * or a delegate's parent), its request id, the open questions of the asker
 * it replaced, and what waits on the answer or what goes ahead.
 */
export const askQuestionWords = (
  link: string,
  asked: AskedQuestion,
  how: { id: string; replaced: readonly string[]; routed: boolean }
): string => {
  const to = how.routed
    ? "your parent session, which answers it or forwards it to the person"
    : "the person";
  const replaced =
    how.replaced.length > 0
      ? ` It replaces your earlier ${how.replaced.join(", ")}, now closed.`
      : "";
  const head = `Asked ${to} as ${link} (request ${how.id}).${replaced}`;
  return asked.blocks
    ? `${head} What you said is stopped waits on the answer, which arrives as a message naming it. Meanwhile do only work independent of it; with none left, end your turn: the answer wakes you. If it stops applying, withdraw it with question_close.`
    : `${head} Go ahead with what you said goes on; if the answer differs, it arrives as a message naming it and you change course.`;
};

/** What a call that asked the person to act past its card says of the wait, after what it asked and before how to take it back. */
const ACT_ENDS =
  "With nothing else to do, end your turn: the answer wakes you. If it stops applying, withdraw it with question_close.";

/** What a `connect_ask` call answers at once: the sign-in asked for, and how its answer comes. */
export const connectAskedWords = (
  ask: { id: string; link: string },
  server: string
): string =>
  `Asked the person as ${ask.link} (request ${ask.id}). Carry on with work that needs none of ${server}'s tools. The answer arrives as a message that names it: once they have signed in, whether this session holds the tools, or that they said not now. ${ACT_ENDS}`;

/** What a `browser_ask` call answers at once: the take-over asked for, how its answer comes, and that the browser is theirs meanwhile. */
export const browserAskedWords = (ask: { id: string; link: string }): string =>
  `Asked the person as ${ask.link} (request ${ask.id}). Leave that page as it is, and carry on with work that needs no browser: from their take-over until they hand it back, your browser tools may be refused. The answer arrives as a message that names it: the browser handed back, or their decline. ${ACT_ENDS}`;

/** A recommendation in one line: the option by its label, why, and what its asker is unsure of; an older question's names the option alone. */
export const recommendedWords = (recommended: {
  doubt?: string;
  option: string;
  why?: string;
}): string =>
  [
    `${decisionsWords.adviceLead} ${recommended.option}.`,
    recommended.why,
    recommended.doubt ? `${decisionsWords.doubtLead} ${recommended.doubt}` : "",
  ]
    .filter(Boolean)
    .join(" ");

/** A sentence's own stop at its end. */
const STOPPED = /[.!?…]$/u;

/**
 * The card's line of what waits on its answer (core ask-card.ts
 * `CardWaits`): what is stopped, then what goes on, each the asker's own
 * sentence; undefined when it said neither.
 */
export const askStanceLine = (waits: CardWaits): string | undefined =>
  [waits.stopped, waits.goesOn]
    .map((said) => said?.trim() ?? "")
    .filter(Boolean)
    .map((said) => (STOPPED.test(said) ? said : `${said}.`))
    .join(" ") || undefined;

/** The stop a sentence ends with. */
const ENDING_STOP = /[.]$/u;

/** Words an agent gave as a reason, to stand inside a sentence that ends itself: their own stop off. */
export const unstopped = (words: string): string =>
  words.trim().replace(ENDING_STOP, "");

/** Why an answer to an ask's questions is not taken: these have none. */
export const askUnansweredWords = (questions: readonly string[]): string =>
  `No answer was given to ${questions.map((one) => `“${one}”`).join(", ")}. Each question of an ask needs its own, so nothing was recorded.`;

/** Who gave an answer, as a refusal names them. */
const answererWords = (by: AskAnswer): string => {
  if (by.name) {
    return by.name;
  }
  switch (by.via) {
    case "page":
      return "a dashboard";
    case "app":
      return "the app";
    case "session":
      return "a session";
    case "harness":
      return "the harness";
    case "fullSend":
      return "Full Send";
    case "words":
      return "a session quoting the person";
    default:
      return by.via satisfies never;
  }
};

/** Why a second answer to an ask is refused. */
export const askClosedWords = (ask: AskRecord): string => {
  if (ask.answer) {
    const { at, by, result } = ask.answer;
    // Answered by an act past the card, which is nobody's button.
    if (result.behavior === "allow" && ask.asked.kind === "browser") {
      return `The person took over the browser for that ask at ${dayWords(at)} ${clockWords(at)}.`;
    }
    if (result.behavior === "allow" && ask.asked.kind === "connect") {
      return `The person signed in for that ask at ${dayWords(at)} ${clockWords(at)}.`;
    }
    return `That ask was already answered by ${answererWords(by)} at ${dayWords(at)} ${clockWords(at)}.`;
  }
  return `That ask was closed: ${unstopped(ask.withdrawn?.why ?? "its session ended")}.`;
};

/**
 * What waits on a permission, in CawCo's words: the asking session's turn,
 * stopped on it, or that call alone while the session carries on.
 */
export const permissionWaitsLine = (
  asker: string,
  stance: "goesOn" | "stopped"
): string =>
  stance === "stopped"
    ? `${asker} is stopped until you answer.`
    : `Only this call waits on your answer; ${asker} carries on with other work.`;
