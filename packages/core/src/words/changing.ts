import type { ChangingQuestion } from "../changing";
import { clockWords, dayWords } from "./account-lines";

/** What a mark or a list says of either state, alone or after how many ("2 being worked on"). */
const STATE: Record<ChangingQuestion["state"], string> = {
  waiting: "waiting",
  working: "being worked on",
};

/** A time to come, with its day where that is not today. */
const whenWords = (at: number): string =>
  dayWords(at) === dayWords(Date.now())
    ? clockWords(at)
    : `${clockWords(at)}, ${dayWords(at)}`;

/** A title worked out of a state's words. */
const titled = (words: string): string =>
  `${words[0].toUpperCase()}${words.slice(1)}`;

/**
 * A question whose subject is being changed (core changing.ts): its state,
 * the same words wherever it shows, and what a question that came back says
 * first.
 */
export const changingWords = {
  /** What waits for a time to come, a step of a plan too. */
  waitingUntil: (at: number) => `Waiting until ${whenWords(at)}`,
  /** What waits for a thing, by what it is called or by its link. */
  waitingFor: (thing: string) => `Waiting for ${thing}`,
  /** After how many of them there are: "2 being worked on". */
  countWord: (state: ChangingQuestion["state"]) => STATE[state],
  /** Several of them, by their state: a list's title. */
  state: (state: ChangingQuestion["state"]) => titled(STATE[state]),
  /** One's state, whole in words: its row's mark, and a design's panel. */
  stateOf: ({ state, until }: Pick<ChangingQuestion, "state" | "until">) =>
    state === "waiting" && typeof until === "number"
      ? changingWords.waitingUntil(until)
      : titled(STATE[state]),
  /** The title of its card: his comments where they are what is worked on, their chips under it; what it waits for, by its link, where nobody works on it. */
  title: ({ comments, state, until }: ChangingQuestion) => {
    if (state === "waiting") {
      return typeof until === "string"
        ? changingWords.waitingFor(until)
        : changingWords.stateOf({ state, until });
    }
    if (comments.length === 0) {
      return changingWords.stateOf({ state, until });
    }
    return comments.length === 1
      ? "Working on your comment"
      : "Working on your comments";
  },
  /** What the work goes on until, before the thing's own chip. */
  until: "Until",
  /** The panel's state pressed: its question comes up, to answer as it stands. */
  showQuestion: "Show the question",
  /** A question that came back with no word from its session, where what it asks about did change. */
  back: "Changed since you were asked.",
  /** The same, of a question that waited on something: how that ended (`state`: "done", "merged"). */
  ended: (label: string, state: string) => `${label} is ${state}.`,
  /** The same, where that went wrong (`flag`: "closed unmerged"). */
  wentWrong: (label: string, flag: string) => `${label} ${flag}.`,
} as const;
