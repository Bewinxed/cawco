/**
 * What the dashboard calls a row a machine could not apply, by the section of
 * its fleet report the row is said in (the dashboard's fleet-faults.ts). The
 * app draws none of it, so it is not written into it (scripts/words-swift.ts).
 */

import { andList } from "@cawco/providers/names";
import type { FaultCause, FleetReportSection } from "../fleet";
import { type FaultReason, isServerDown } from "../fleet-fault-reason";
import type { HarnessKind } from "../harness/kinds";
import { harnessName } from "../harness/kinds";
import { type HarnessConfigKind, harnessConfigLabel } from "../harness-config";

const TRAILING_STOP = /\.$/u;

/** A remote server a gateway answers for with `status`: said the same on the MCP page, a machine's fault line and a session's notice. */
const notAnswering = (server: string, status: number): string =>
  `${server} isn't answering (HTTP ${status})`;

/** Why, after the colon: a status code or a word for the cause; the machine's own plain words where it said no more. */
const because = (reason: Exclude<FaultReason, { said: string }>): string => {
  if ("status" in reason) {
    return isServerDown(reason.status)
      ? notAnswering("its server", reason.status)
      : `its server answered ${reason.status}`;
  }
  if ("word" in reason) {
    return reason.word === "timeout"
      ? "its server didn't answer (timeout)"
      : "its server refused the connection";
  }
  return reason.text.replace(TRAILING_STOP, "");
};

/** What a fault is called, why it happened, and what the person does about it. */
export interface FaultCopy {
  fix: string;
  title: string;
  why: string;
}

/** Each section's row, singular, in a sentence. */
const noun = {
  mcp: "MCP server",
  marketplaces: "marketplace",
  plugins: "plugin",
  skills: "skill",
  memory: "memory",
  memoryDocs: "memory document",
  hooks: "hook",
  harnessConfig: "harness setting",
} satisfies Record<FleetReportSection, string>;

/** What the fault's error output opens under, which a fix can point at. */
const ERROR_DETAILS = "Error details";

export const fleetFaultWords = {
  notAnswering,
  noun,
  /** Each cause that is known, in the person's terms; one that isn't is {@link fleetFaultWords.unknown}. */
  causes: {
    "auth-discovery": {
      title: "CawCo couldn't find out how to sign in to this server",
      why: "The server didn't answer when CawCo asked.",
      fix: "Check the server's address, then save it again.",
    },
    "needs-auth": {
      title: "This server needs sign-in",
      why: "There is no working sign-in for it.",
      fix: "Open the server and sign in. That covers every agent that can use it.",
    },
    "server-down": {
      title: "This server isn't answering",
      why: "Its address is right, but the server is stopped or the computer it runs on is off.",
      fix: "Start the server, then sync this machine.",
    },
    "cli-too-old": {
      title: "Claude Code on this machine is too old",
      why: "It doesn't have an option CawCo needs, so nothing was installed.",
      fix: "Update Claude Code on this machine, then sync it.",
    },
    "cli-missing": {
      title: "Claude Code isn't installed on this machine",
      why: "CawCo needs it to check whether each MCP server connects.",
      fix: "Install Claude Code on this machine, then sync it.",
    },
    "ssh-refused": {
      title: "Git couldn't sign in to download this",
      why: "The plugin's address uses SSH, and this machine has no key or token that is accepted. An expired gh login does this too.",
      fix: "Fetch it again: CawCo downloads it once and sends it to every machine, so this one needs no sign-in.",
    },
    drifted: {
      title: "This was changed on the machine",
      why: "Somebody edited the copy there, so CawCo left it alone.",
      fix: "Adopt this machine's copy for every machine, or replace it with the one the others have.",
    },
    absent: {
      title: "This is gone from the machine",
      why: "CawCo put it there, and something on the machine removed or replaced it.",
      fix: "Sync this machine to put it back.",
    },
    unparsable: {
      title: "A settings file on this machine has a mistake in it",
      why: "CawCo can't read the file, so it changed nothing in it.",
      fix: `Correct the file named under ${ERROR_DETAILS}, then sync this machine.`,
    },
    unwritable: {
      title: "A settings file on this machine couldn't be saved",
      why: "The file may be write-protected, or the disk full.",
      fix: "Check the file's permissions and the free space, then sync this machine.",
    },
    "timed-out": {
      title: "This took too long",
      why: "A server, a download or an install didn't finish in time.",
      fix: "Check this machine's network and that the server is running, then sync this machine.",
    },
    "no-checkout": {
      title: "This machine doesn't have the project",
      why: "This is set up for one project only, and that project isn't on this machine.",
      fix: "Clone the project on this machine, or set this up for every machine.",
    },
    "missing-bytes": {
      title: "The files didn't reach this machine",
      why: "It was told about this version, but no files came with it.",
      fix: "Fetch it again to send them.",
    },
    "unsafe-path": {
      title: "This was blocked because it isn't safe",
      why: "One of its files would be saved outside its own folder.",
      fix: "Use a source you trust, or remove it.",
    },
    unfetchable: {
      title: "CawCo couldn't download this",
      why: "The source may be private, gone or misspelled, or its marketplace isn't linked. No machine has this version.",
      fix: "Correct the source or link its marketplace, then fetch it again.",
    },
  } satisfies Record<Exclude<FaultCause, "unknown">, FaultCopy>,
  /** A row that wasn't set up for a reason CawCo doesn't know: the error itself where there is one, shown between `why` and `fix`. */
  unknown: (
    scope: FleetReportSection,
    count: number,
    machine: string,
    error: boolean
  ): FaultCopy => ({
    title:
      count === 1
        ? `This ${noun[scope]} couldn't be set up`
        : `${count} ${noun[scope]}s couldn't be set up`,
    why: error
      ? `The error on ${machine}:`
      : `${machine} didn't give a reason.`,
    fix: error
      ? `Correct this on ${machine}, then sync it.`
      : `Sync ${machine}. If it still fails, check the ${noun[scope]}'s settings.`,
  }),
  /** The affected rows' heading: "MCP server:", "Plugins:". */
  affected: (scope: FleetReportSection, count: number) =>
    `${noun[scope].charAt(0).toUpperCase()}${noun[scope].slice(1)}${count === 1 ? "" : "s"}:`,
  errorDetails: ERROR_DETAILS,
  sync: "Sync this machine",
  /** Beside a sync that can't be pressed. */
  syncsWhenBack: "This machine is offline. It syncs when it's back.",
  syncing: (machine: string) =>
    `Syncing. This goes away once ${machine} is up to date.`,
  fetchAll: (count: number) => `Fetch all ${count} again`,
  fetched: "Downloaded. The machines get it now.",
  stillUnfetched: (count: number) => `${count} still couldn't be downloaded.`,
  adopted: (machine: string) => `Every machine gets ${machine}'s copy now.`,
  replaced: (machine: string) => `${machine} gets the shared copy now.`,
  /** The copies of Claude Code found on a machine, and the one CawCo ran. */
  claudeCopies: "Claude Code on this machine",
  claudeUsed: "used here",
  claudeShadowed:
    "A newer version is installed too, but this one comes first on the PATH. Updating won't help until that changes.",
  /** The affected rows a fault names, past its first few: pressed, it names every one. */
  showAll: (count: number) => `Show all ${count}`,
  /** A harness config row by its kind and name: "Claude Code settings strict". */
  harnessConfigRow: (kind: HarnessConfigKind, name: string) =>
    `${harnessConfigLabel(kind)} ${name}`,
  /** One fault in a sentence: what didn't set up, on which harnesses, and why. */
  sentence: (
    what: string,
    harnesses: readonly HarnessKind[],
    reason: FaultReason | undefined
  ): string => {
    if (reason && "said" in reason) {
      return `${what}: ${reason.said}`;
    }
    const on =
      harnesses.length > 0
        ? ` on ${andList(harnesses.map((harness) => harnessName(harness)))}`
        : "";
    const why = reason ? `: ${because(reason)}` : "";
    return `${what} didn't set up${on}${why}.`;
  },
};
