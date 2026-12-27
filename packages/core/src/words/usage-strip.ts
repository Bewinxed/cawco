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
  /** Under the day and time an account's week runs out, before its reset. */
  weekOut: "when its week limit runs out",
  /** The same in a tile's sentence, before the day and time. */
  weekRunsOut: "Its week runs out",
  /** Before the account a session goes to next, its name after. */
  nextAccount: "then ",
  /** How long an account takes new sessions, or that it takes none. */
  takesFor: (time: string) => `takes new sessions for ${time}`,
  takesNone: "takes no new sessions",
  /** What an account's time runs to: the limit ("5-hour", "week") that stops new sessions on it. */
  untilStopped: (limit: string) =>
    `until its ${limit} limit stops new sessions`,
  stopped: (limit: string) => `its ${limit} limit stops new sessions`,
  /** Accounts that stand about level and trade new sessions every few minutes. */
  takeTurns: (names: readonly string[], from: string, to: string) =>
    `${listed(names)} take turns from ${from} to ${to}`,
  byTurns: (names: readonly string[], time: string) =>
    `${listed(names)} by turns for ${time}`,
  /** After either, of an account nothing runs on. */
  ifNow: " if it takes over now",
};
