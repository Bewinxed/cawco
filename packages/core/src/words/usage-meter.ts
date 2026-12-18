/**
 * What the sidebar's usage meter says of the next five hours, in its row
 * and opened (dashboard usage/Runway.svelte).
 */
export const usageMeterWords = {
  /** What is left, as a time or in percent: "3h 20m left", "41% left". */
  left: (figure: string) => `${figure} left`,
  /** With no Claude account: what the other plans have left. */
  leftOn: (figure: string, plans: number, only: string) =>
    plans === 1
      ? `${figure} left on ${only}`
      : `${figure} left on ${plans} plans`,
  /** An account at its limit, or all of them. */
  back: (time: string | null) =>
    time === null ? "At limit" : `Back in ${time}`,
  /** An account signed in on no machine. */
  signedOut: "Signed out",
  /** Over the accounts in the order new sessions take them. */
  turns: "New sessions start on",
  /** How long the account in use takes them, and when each one after it does. */
  lasts: (time: string) => `For ${time}`,
  starts: (time: string) => `In ${time}`,
  /** The same, said of one account by itself. */
  takesFor: (time: string) => `New sessions for ${time}`,
  takesIn: (time: string) => `New sessions in ${time}`,
  /** When no account takes a new session any more, at today's pace. */
  runsOut: (time: string, short: boolean) =>
    short ? `Runs out in ${time}` : `Runs out in about ${time}`,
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
  resetsColumn: "Resets in",
  /** A limit of an account, in its tip. */
  fiveHours: "5 hours",
  week: "Week",
  month: "Month",
  limit: (name: string, left: string, resets: string | null) =>
    resets === null
      ? `${name}: ${left} left`
      : `${name}: ${left} left, resets in ${resets}`,
  /** In a bar's tip: sessions run on its account now. */
  runningNow: "In use now",
  /** Over what every account has left together. */
  together: "All accounts",
  /** The two ends of the next five hours. */
  now: "Now",
  horizon: "In 5 hours",
  /** The sheet's title on a phone. */
  title: "Usage limits",
  open: "Open usage",
  /** Beside the reason Claude has no limits to show. */
  signIn: "Sign in an account",
  /** The meter's own name, after its reading. */
  show: "Show each account",
};
