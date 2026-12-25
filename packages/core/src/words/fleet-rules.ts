/** What is said of the fleet's rules on a machine whose file of them was damaged or isn't there yet (agent fleet-converger.ts `#rulesAtStart`). */
export const fleetRulesWords = {
  /** A start that waits for them: what happens, then why. */
  startWaits: (why: string) =>
    `This session starts once its machine has the fleet's rules, and starts by itself then. ${why}`,
  /** Why: the file is damaged, and the machine keeps no copy of what the hub last sent. */
  damaged:
    "Its rules file is damaged, and the hub hasn't sent the rules again yet.",
  /** Why: a machine that has just joined. */
  neverSent: "The hub hasn't sent them yet.",
  /** On the machine's row, by what is in force there. */
  onMachine: {
    hub: "rules file damaged, new sessions wait",
    kept: "rules file was damaged, restored",
  },
} as const;
