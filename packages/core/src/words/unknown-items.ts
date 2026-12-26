/** What a machine says of an item of the fleet its CawCo is too old to read (agent fleet-ledger.ts): on that machine's row, shown whole. */

const START = "This machine's CawCo doesn't know ";

/** Whether `said` is what a machine says of an item it doesn't know. */
export const saysUnknown = (said: string): boolean => said.startsWith(START);

export const unknownItemWords = {
  /** What of the item isn't known: its kind, a value it names, or how a part of it is written. */
  kind: "this kind of row",
  value: (field: string, value: string) => `the ${field} "${value}"`,
  form: (field: string) => `this form of ${field}`,
  /** On a machine that holds the version before it. */
  kept: (what: string) =>
    `${START}${what} yet. It goes on with the version it has, and takes this one once CawCo is updated here.`,
  /** On a machine that holds none. */
  absent: (what: string) =>
    `${START}${what} yet, so sessions here run without it. It takes it once CawCo is updated here.`,
} as const;
