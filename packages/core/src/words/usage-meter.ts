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
