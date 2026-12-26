/** What is said of a row the hub's key doesn't open (core fleet.ts `FleetUnopened`): on a machine, in a session that waits for it, and where the rows are listed. */
import { andList } from "@cawco/providers/names";

const counted = (one: string, more: string) => (count: number) =>
  count === 1 ? `1 ${one}` : `${count} ${more}`;

/** What the hub keeps sealed, counted (hub db/seal-at-rest.ts). */
export const sealedWords = {
  browserSignIns: counted(
    "browser sign-in every project has",
    "browser sign-ins every project has"
  ),
  cloudflare: counted("Cloudflare token", "Cloudflare tokens"),
  connections: counted("connection", "connections"),
  jev: counted("Jev key", "Jev keys"),
  machines: counted("machine key", "machine keys"),
  openrouter: counted("OpenRouter key", "OpenRouter keys"),
  phones: counted("paired phone", "paired phones"),
  relay: counted("stream relay", "stream relays"),
  servers: counted("MCP server", "MCP servers"),
  settings: counted("Claude Code settings row", "Claude Code settings rows"),
  signIns: counted("MCP sign-in", "MCP sign-ins"),
  sshMachines: counted("SSH machine", "SSH machines"),
  webhooks: counted("webhook secret", "webhook secrets"),
} as const;

const SETTLE = "Write it again, turn it off or remove it.";

const KEY_FILE = "The hub's key file, ";

const keyFile = (file: string): string =>
  `${KEY_FILE}${file}, isn't the one these were sealed with. Put the old file back and start the hub again, before you write any row again`;

/** Whether `said` is what a machine says of a row the hub can't open: CawCo's own sentences, shown whole. */
export const saysUnopened = (said: string): boolean =>
  said === unopenedRowsWords.kept ||
  said === unopenedRowsWords.waits ||
  said === unopenedRowsWords.absent ||
  said.startsWith(KEY_FILE);

export const unopenedRowsWords = {
  /** On each machine, when the key is what is wrong: the same for every row, so it is said once. */
  key: (file: string) =>
    `${keyFile(file)}. Machines go on with the copies they have.`,
  /** On a machine that holds a copy. */
  kept: `The hub can't open it. This machine goes on with the copy it has. ${SETTLE}`,
  /** On a machine that never held these settings. */
  waits: `The hub can't open it, and this machine has no copy. Claude Code sessions it applies to wait to start. ${SETTLE}`,
  /** On a machine with no copy, where nothing waits for it. */
  absent: `The hub can't open it, and this machine has no copy, so sessions run without it. ${SETTLE}`,
  /** Why a session's start waits. */
  startWaits: (names: readonly string[], file: string | undefined) => {
    const rows = `the Claude Code settings ${names.length === 1 ? "row" : "rows"} ${andList(names.map((name) => `\`${name}\``))}`;
    const them = names.length === 1 ? "it" : "them";
    return `The hub can't open ${rows}, and this machine has no copy, so what ${them === "it" ? "it refuses" : "they refuse"} isn't known here. ${
      file
        ? `${keyFile(file)}.`
        : `Write ${them} again, turn ${them} off or remove ${them}: a running session can, or one on another agent.`
    }`;
  },
  /** Under a row, where the rows are listed. */
  listed:
    "The hub can't open it. Machines that have a copy go on with it; on any other, Claude Code sessions it applies to wait to start. Write it again, turn it off or remove it: none of those needs it opened.",
  listedLost:
    "The hub can't open it, and couldn't before this was said, so no machine has a copy and what it refused isn't in force. Write it again, turn it off or remove it: none of those needs it opened.",
  listedServer:
    "The hub can't open it. Machines that have a copy go on with it, and sessions elsewhere run without it. Write it again or remove it.",
  /** Ahead of the rows, when the key is what is wrong. */
  listedKey: (file: string, sealed: readonly string[]) =>
    `${keyFile(file)}: what is written now is sealed with the new one. It also opens ${andList(sealed)}.`,
} as const;
