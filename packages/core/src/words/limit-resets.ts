import type { LimitResetOutcome, LimitResetWait } from "../usage/types";

/** Names in a sentence: "the 5 hours and the week". */
const listed = (names: readonly string[]): string =>
  new Intl.ListFormat("en", { type: "conjunction" }).format(names);

/**
 * What the usage screens say of an account's unused resets (dashboard
 * usage/AccountResets.svelte), and of using one.
 */
export const limitResetWords = {
  /** Over an account's resets, and how many beside its limits. A limit's own clock is never called a reset beside these: it is "full again". */
  title: "Resets to use",
  held: (count: number) =>
    count === 1 ? "1 reset to use" : `${count} resets to use`,
  /** What one does, by the limits it clears ("week", "5 hours"): "Refills the week". */
  refills: (limits: readonly string[]) =>
    `Refills ${limits.length > 0 ? listed(limits.map((limit) => `the ${limit}`)) : "its limits"}`,
  left: (count: number) => `${count} left`,
  /** When it can last be used: "use by tomorrow 09:00". */
  useBy: (when: string) => `use by ${when}`,
  use: "Use",
  /** The button's whole name, read out: "Use a reset on Personal: refills the week". */
  useOn: (refills: string, account: string) =>
    `Use a reset on ${account}: ${refills.charAt(0).toLowerCase()}${refills.slice(1)}`,
  /** Why one can't be used now, in its button's place. */
  waits: {
    "needs-limit": "Only at a limit",
    "other-limit": "Doesn’t refill the limit reached",
    cooldown: "Another was just used",
    paused: "Paused",
    unavailable: "Can’t be used now",
  } satisfies Record<LimitResetWait, string>,
  ask: {
    title: (account: string) => `Use a reset on ${account}?`,
    /** What one limit goes to, from what it has left where that is known. */
    clears: (limit: string, left: string | null) =>
      left === null
        ? `Its ${limit} limit goes back to 100% left.`
        : `Its ${limit} limit goes from ${left} left to 100%.`,
    clearsUnnamed: "Its limits go back to 100% left.",
    givesBackWeek: "What Fable used goes back into the week.",
    last: "It’s the last one, and this can’t be undone.",
    more: (left: number) => `${left} more after it. This can’t be undone.`,
    confirm: "Use reset",
    pending: "Using…",
  },
  /** What came of a use, under the resets, or under its question where it can go again. */
  outcome: {
    used: "Reset used.",
    "already-used": "It was already used. Nothing more was used.",
    "not-needed": "No limit it refills is reached. Nothing was used.",
    cooldown: "Another was just used. Nothing more was used.",
    gone: "It’s no longer offered. Nothing was used.",
    refused: "It didn’t go through. Nothing was used.",
    unknown:
      "No answer came, so it may have been used. Trying again never uses a second one.",
  } satisfies Record<LimitResetOutcome, string>,
};
