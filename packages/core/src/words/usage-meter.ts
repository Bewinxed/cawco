/**
 * What the sidebar's usage meter says: its bars' tips, and its opened list
 * (dashboard usage/Runway.svelte).
 */
export const usageMeterWords = {
  /** What is left, as a time or in percent: "3h 20m left", "41% left". */
  left: (figure: string) => `${figure} left`,
  /** An account at its limit, or all of them. */
  back: (time: string | null) =>
    time === null ? "At limit" : `Back in ${time}`,
  /** An account signed in on no machine. */
  signedOut: "Signed out",
  /** When no account takes a new session any more, at today's pace. */
  runsOut: (time: string, short: boolean) =>
    short ? `Runs out in ${time}` : `Runs out in about ${time}`,
  /** Every account runs out at its pace: when the last does, and which is full again first. */
  allOut: (when: string) => `The last account runs out ${when}`,
  fullAgain: (name: string, when: string) => `${name} is full again ${when}`,
  /** Under an account whose week runs out at its pace before it is full again. */
  weekRunsOut: (when: string) => `Week runs out ${when}`,
  /** Nothing in the next five hours runs out. */
  lasts5h: "Lasts 5h or more",
  /** Every account is at its limit: when the first is back. */
  firstBack: (time: string) => `First back in ${time}`,
  /** The account it comes back on, under the time it runs out. */
  backOn: (name: string, time: string) => `${name} is back in ${time}`,
  /** Why no new session starts on an account: its limit, or the reserve it keeps of it. */
  reached: (limit: string, reserve: boolean) =>
    `${limit === "week" ? "Weekly" : limit} ${reserve ? "reserve" : "limit"} reached`,
  /** Over the opened list's two columns. */
  leftColumn: "Left",
  resetsColumn: "Full again in",
  /** A limit of an account, in its tip. */
  fiveHours: "5 hours",
  week: "Week",
  month: "Month",
  limit: (name: string, left: string, resets: string | null) =>
    resets === null
      ? `${name}: ${left} left`
      : `${name}: ${left} left, full again in ${resets}`,
  /** A reading out of date, under its account: how old it is, or that none came. */
  estimate: (ago: string | null) =>
    ago === null
      ? "Estimate: no reading yet"
      : `Estimate: last reading ${ago} ago`,
  /** The account new sessions start on, in its tip and the opened list. */
  startsHere: "New sessions start here",
  /** In a bar's tip: sessions run on its account now. */
  runningNow: "In use now",
  /** The sheet's title on a phone. */
  title: "Usage limits",
  open: "Open usage",
  /** Beside the reason Claude has no limits to show. */
  signIn: "Sign in an account",
  /** The meter's own name, after its reading. */
  show: "Show each account",
};
