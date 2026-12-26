/** Names in a sentence: "Work and Personal". */
const listed = (names: readonly string[]): string =>
  new Intl.ListFormat("en", { type: "conjunction" }).format(names);

/**
 * What the usage strip and its rings say of Claude's accounts (dashboard
 * usage/rings.ts): the figure past the five-hour window, and the next
 * account in line.
 */
export const usageStripWords = {
  /** A time past the five hours the window reads ahead. */
  beyondWindow: "5h+",
  /** Before the account a session goes to next, its name after. */
  nextAccount: "then ",
  /** How long an account takes new sessions, or that it takes none. */
  takesFor: (time: string) => `takes new sessions for ${time}`,
  takesNone: "takes no new sessions",
  /** What an account's time runs to: the limit ("5-hour", "week") that stops new sessions on it. */
  untilStopped: (limit: string) =>
    `until its ${limit} limit stops new sessions`,
  /** Beside the day and time a week runs out. */
  weekRunsOut: "its week runs out at this pace",
  /** Beside the day and time the last account runs out, where every one does. */
  lastRunsOut: "the last account runs out at this pace",
  /** Beside a time past the five hours: what it counts to, on an account and on a plan. */
  untilStop: "until new sessions stop",
  untilOut: "until it runs out",
  /** Beside the time a spent limit ("5-hour limit", "week") takes. */
  untilFull: (limit: string) => `until its ${limit} is full again`,
  /** When a limit is full again: a day and time, or how long. */
  fullAgain: (when: string) => `full again ${when}`,
  fullAgainIn: (time: string) => `full again in ${time}`,
  /** Which of a week's seven days it is on. */
  dayOf: (day: number) => `day ${day} of 7`,
  /** What a limit has left. */
  left: (share: number) => `${share}% left`,
  stopped: (limit: string) => `its ${limit} limit stops new sessions`,
  /** Accounts that stand about level and trade new sessions every few minutes. */
  takeTurns: (names: readonly string[], from: string, to: string) =>
    `${listed(names)} take turns from ${from} to ${to}`,
  byTurns: (names: readonly string[], time: string) =>
    `${listed(names)} by turns for ${time}`,
  /** After either, of an account nothing runs on. */
  ifNow: " if it takes over now",
};
