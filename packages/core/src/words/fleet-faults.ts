/**
 * What the dashboard calls a row a machine could not apply, by the section of
 * its fleet report the row is said in (the dashboard's fleet-faults.ts). The
 * app draws none of it, so it is not written into it (scripts/words-swift.ts).
 */

import { andList } from "@cawco/providers/names";
import type { FleetReportSection } from "../fleet";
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

export const fleetFaultWords = {
  notAnswering,
  /** Each section's row, singular, in a sentence. */
  noun: {
    mcp: "MCP server",
    marketplaces: "marketplace",
    plugins: "plugin",
    skills: "skill",
    memory: "memory",
    memoryDocs: "memory document",
    hooks: "hook",
    harnessConfig: "harness setting",
  } satisfies Record<FleetReportSection, string>,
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
