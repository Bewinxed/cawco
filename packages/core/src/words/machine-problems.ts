/**
 * What the machines list says is wrong across the fleet, each cause once
 * (dashboard machine-problems.svelte.ts): what is wrong, where, and what
 * comes next. What a machine or a server answered, word for word, stands
 * under Show details. The app draws none of it, so it is not written into
 * it (scripts/words-swift.ts).
 */

import { andList } from "@cawco/providers/names";

export const machineProblemWords = {
  /** The group's name and any surface's count of it. */
  count: (problems: number) =>
    `${problems} ${problems === 1 ? "problem" : "problems"}`,
  /** Where: every machine, one by name, or how many. */
  everyMachine: "All machines",
  machines: (names: readonly string[]) =>
    names.length === 1 ? names.join("") : `${names.length} machines`,
  /** How many of them are offline, beside the count. */
  offline: (machines: number) => `${machines} offline`,
  /** A problem whose machines are all offline: when it can be retried. */
  retryOnceBack: (machines: number) =>
    machines === 1
      ? "Offline. Retry once it's back."
      : "Offline. Retry once they're back.",
  retry: "Retry",
  /** Takes the command that installs what is missing. */
  copy: "Copy",
  /** A server waiting on the fleet's one sign-in. */
  signIn: (server: string) => `${server} needs a sign-in`,
  /** Fleet items that didn't set up: the one by name, or how many. */
  item: (name: string) => `${name} didn't set up`,
  items: (count: number, servers: boolean) =>
    `${count} ${servers ? "MCP servers" : "items"} didn't set up`,
  /** Tools a workspace needs and the machine lacks, by package. */
  missing: (packages: readonly string[]) =>
    packages.length > 2
      ? `Missing ${packages.length} tools`
      : `Missing ${andList(packages)}`,
  /** The last fleet change refused; the hub sends it again. */
  changeRefused: "Fleet change refused",
  changeSentAgain: "It's sent again automatically.",
  /** An update that did not land, by how it ended (dashboard updates/model.ts `UpdateFailure`). */
  update: {
    "rolled-back": "Update rolled back",
    "not-installed": "Update didn't install",
    "cannot-start": "Sessions can't start",
    unconfirmed: "Update isn't confirmed",
  },
  /** A failed update that needs nothing from the person. */
  updateRetries: "It retries automatically.",
  /** An install, or calling one off, that the hub refused. */
  installRefused: "Update didn't start",
  cancelRefused: "Update wasn't called off",
};
