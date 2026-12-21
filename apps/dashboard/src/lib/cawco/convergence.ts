/**
 * What a machine's own frame data already says about whether it has converged
 * with the rest of the fleet — the board's answer to the Mac's 21-day silence
 * (see `.unlazy-liveness/gates/c2.md`): a build nobody can place and a sync stuck
 * on a decision nobody was asked to make. Every reader here is pure: given the frame data a
 * machine already carries, no reach into the network.
 */

import {
  FLEET_ACK_MS,
  type FleetItemStatus,
  type FleetSyncReport,
} from "@cawco/core/fleet";
import { type ReadFault, readFault } from "@cawco/core/fleet-fault-reason";
import { itemKindOf, projectItemOf } from "@cawco/core/fleet-items";
import { isHarnessConfigKind } from "@cawco/core/harness-config";
import type { AgentRow, BuildInfo } from "@cawco/core/protocol";
import { unhandled } from "@cawco/core/unhandled";
import { fleetFaultWords } from "@cawco/core/words/fleet-faults";
import { machineProblemWords } from "@cawco/core/words/machine-problems";

/** Whether a machine's own reported build is level with the hub's. */
export type BuildConvergence = "unknown" | "current" | "behind";

/**
 * `unknown` whenever either side has nothing to compare — most importantly a
 * machine that never reported a commit at all, which must never read as
 * "current" just because it also never read as "behind". That is the exact
 * shape of the incident this leaf exists to catch: 21 days of `commit: None`
 * rendering as nothing, rather than as the absence it is.
 */
export function buildConvergence(
  build: BuildInfo | undefined,
  hubBuild: BuildInfo | undefined
): BuildConvergence {
  if (!(build?.commit && hubBuild?.commit)) {
    return "unknown";
  }
  return build.commit === hubBuild.commit ? "current" : "behind";
}

/**
 * The fleet-sync failure readers that used to live here — `SyncFailure`,
 * `fleetSyncFailures` and `SYNC_FAILURE_ANCHOR` — now live in `fleet-faults.ts`
 * as `Fault`, `machineFaults` and `SCOPE_ANCHOR`. They were the same concept
 * twice: this file could say a row failed, and nothing anywhere could say WHY
 * or what to do about it. One vocabulary answers both, so this one is gone
 * rather than kept as its poorer half.
 */

/**
 * How long ago a machine's fleet report was taken, in ms — `undefined` for a
 * machine that has never synced at all. "11 days" is the number that would
 * have made the Mac's drift visible on day one; this is where it comes from.
 */
function fleetSyncAgeMs(
  fleet: FleetSyncReport | undefined,
  now: number = Date.now()
): number | undefined {
  return fleet ? Math.max(0, now - fleet.at) : undefined;
}

/**
 * Where a machine's fleet stands, from its row: the answer to the last delta
 * the hub sent it (`fleetSync`) and each item as its harnesses converge it
 * (`fleetItems`), read with the age of the last report it kept
 * ({@link fleetSyncAgeMs}). A missing report is never fine: a machine that
 * has answered nothing is `never`.
 */
export type SyncReading =
  | { state: "never" }
  | { state: "refused"; error: string }
  | { state: "unacknowledged"; ageMs: number | undefined }
  | { state: "setting-up"; done: number; total: number }
  | { state: "failed"; failed: FleetItemStatus[]; total: number }
  | { state: "converged"; ageMs: number | undefined };

/**
 * {@link SyncReading} of `machine` at any time, its fleet items read once:
 * only the report's age and the delta's wait are read off `now`. A reader of the
 * words' due time asks it at thirty-odd times on each read
 * (due-text `nextChange`), and the home's machine exceptions scanned every
 * machine's items anew at each of them.
 */
export function machineSyncOver(
  machine: Pick<AgentRow, "fleet" | "fleetItems" | "fleetSync">
): (now: number) => SyncReading {
  const { fleet, fleetSync: outcome } = machine;
  const items = Object.values(machine.fleetItems ?? {});
  const moving = items.filter(
    (item) => item.state === "pending" || item.state === "running"
  ).length;
  const failed = items.filter((item) => item.state === "failed");
  return (now) => {
    const ageMs = fleetSyncAgeMs(fleet, now);
    if (outcome?.state === "nacked") {
      return { state: "refused", error: outcome.error };
    }
    if (
      outcome?.state === "unacked" ||
      (outcome?.state === "sent" && now - outcome.sentAt > FLEET_ACK_MS)
    ) {
      return { state: "unacknowledged", ageMs };
    }
    if (moving > 0) {
      return {
        state: "setting-up",
        done: items.length - moving,
        total: items.length,
      };
    }
    if (failed.length > 0) {
      return { state: "failed", failed, total: items.length };
    }
    if (!outcome && ageMs === undefined && items.length === 0) {
      return { state: "never" };
    }
    return { state: "converged", ageMs };
  };
}

/**
 * What a machine's row says of its fleet, in a word or two; `null` when
 * there is nothing to say here: every item converged, or what went wrong is
 * a problem of the fleet's, said once over the machines
 * (machine-problems.svelte.ts). The age is the last report's, said by `span`
 * (the home's "4m", "2d").
 */
export function syncNotice(
  reading: SyncReading,
  span: (ms: number) => string
): string | null {
  switch (reading.state) {
    case "never":
      return "never synced";
    case "unacknowledged": {
      if (reading.ageMs === undefined) {
        return "sync unanswered, never synced";
      }
      const said = span(reading.ageMs);
      return `sync unanswered, last synced ${said === "now" ? "just now" : `${said} ago`}`;
    }
    case "setting-up":
      return `setting up ${reading.done}/${reading.total}`;
    case "refused":
    case "failed":
    case "converged":
      return null;
    default:
      unhandled("reading", reading);
  }
}

/** A harness config row's key, `<kind>:<name>` and a placed copy's `@<place id>`, in words. */
function harnessConfigWords(key: string): string {
  const colon = key.indexOf(":");
  const kind = key.slice(0, colon);
  const at = key.indexOf("@", colon);
  const name = key.slice(colon + 1, at < 0 ? undefined : at);
  return colon > 0 && isHarnessConfigKind(kind)
    ? fleetFaultWords.harnessConfigRow(kind, name)
    : key;
}

/** What leads a server's name in {@link itemWords}. */
const SERVER_WORDS = "MCP server ";

/**
 * What a fleet item is, in words: "MCP server chrome-devtools", "skill show",
 * "the memory". Every kind is named below, so a kind added to core's
 * `FleetItemKind` fails the types here until it has its words.
 */
function itemWords(id: string): string {
  const kind = itemKindOf(id);
  const key =
    projectItemOf(id)?.key ??
    (id.includes(":") ? id.slice(id.indexOf(":") + 1) : "");
  const name = key.includes("@") ? key.slice(0, key.lastIndexOf("@")) : key;
  switch (kind) {
    case "mcp":
    case "projectMcp":
      return `${SERVER_WORDS}${name}`;
    case "skill":
    case "projectSkill":
      return `skill ${name}`;
    case "marketplace":
      return `marketplace ${name}`;
    case "plugin":
    case "pluginPayload":
      return `plugin ${name}`;
    case "memory":
      return "the memory";
    case "memoryDoc":
    case "projectMemory":
      return `memory document ${key}`;
    case "hook":
    case "projectHook":
      return `hook ${key}`;
    case "harnessConfig":
    case "projectHarnessConfig":
      return harnessConfigWords(key);
    case "projectCheckout":
      return "the project's checkout";
    case "policy":
      return "the fleet's denied tools";
    // A kind this build does not know (a newer machine's): its id as it is.
    case undefined:
      return id;
  }
}

/** A fleet item that didn't set up on its machine: what its fault line says it by. */
export type FleetFault = Pick<FleetItemStatus, "error" | "id">;

/** A machine's fleet items that didn't set up (`fleetItems`), each as its fault line reads it. */
export function fleetFaults(
  items: Record<string, FleetItemStatus> | undefined
): FleetFault[] {
  return Object.values(items ?? {}).flatMap((item) =>
    item.state === "failed"
      ? [{ id: item.id, ...(item.error ? { error: item.error } : {}) }]
      : []
  );
}

/**
 * One machine's failed items gathered by the cause each gave, the group with
 * most items first: what Show details says of that machine.
 */
interface FailureGroup {
  /** The harnesses it failed on and why, read down from what the machine said; `undefined` when it said nothing. */
  cause: ReadFault | undefined;
  /** The items, in their words' order. */
  items: FleetFault[];
}

/** What identifies a cause: items that read the same group together. */
const causeKey = (cause: ReadFault | undefined): string =>
  cause ? JSON.stringify([cause.harnesses, cause.reason]) : "";

function failureGroups(faults: readonly FleetFault[]): FailureGroup[] {
  const byCause = Map.groupBy(faults, (item) => {
    const said = item.error?.trim();
    return said ? causeKey(readFault(said)) : "";
  });
  return [...byCause.values()]
    .map((group) => {
      const said = group[0]?.error?.trim();
      return {
        cause: said ? readFault(said) : undefined,
        items: group.toSorted((a, b) =>
          itemWords(a.id).localeCompare(itemWords(b.id))
        ),
      };
    })
    .sort((a, b) => b.items.length - a.items.length);
}

/**
 * A group's reason, in the error formula: one sentence naming the item (or
 * the count), the harnesses it failed on and why, with the status or the
 * word for it. The machine's raw reply is never printed.
 */
function failureReason(group: FailureGroup): string {
  const [first] = group.items;
  const what =
    group.items.length === 1 && first
      ? itemWords(first.id)
      : `${group.items.length} items`;
  return group.cause
    ? fleetFaultWords.sentence(what, group.cause.harnesses, group.cause.reason)
    : `${what} didn't set up. The machine gave no reason.`;
}

/** A group's Show details: each item by name, one to a line; none for a group of one, which its reason names. */
function failureDetails(group: FailureGroup): string | undefined {
  return group.items.length > 1
    ? group.items.map((item) => itemWords(item.id)).join("\n")
    : undefined;
}

/** One failure of the fleet's items, and each machine it is on with its items there. */
export interface SharedFailure {
  /** What tells it from every other: its reason and its first item, which no other cause of that reason holds. */
  cause: string;
  /** The items, each once, in their words' order. */
  ids: string[];
  machines: Map<string, FleetFault[]>;
}

/** Why an item failed, apart from the harnesses it failed on: "" where the machine gave no reason. */
const reasonKey = ({ error }: FleetFault): string =>
  JSON.stringify((error && readFault(error.trim()).reason) || "");

/**
 * Every machine's failed items gathered by cause: failures that give one
 * reason are one cause while they share a machine (141 items refused by one
 * full disk) or an item (a server down for every machine that asked it).
 * The cause on most machines comes first.
 */
export function sharedFailures(
  fleet: readonly { faults: readonly FleetFault[]; machineId: string }[]
): SharedFailure[] {
  const byReason = Map.groupBy(
    fleet.flatMap(({ faults, machineId }) =>
      faults.map((fault) => ({ fault, machineId }))
    ),
    ({ fault }) => reasonKey(fault)
  );
  return [...byReason]
    .flatMap(([reason, same]) => {
      let causes: (typeof same)[] = [];
      for (const one of same) {
        const joins = (cause: typeof same) =>
          cause.some(
            ({ fault, machineId }) =>
              machineId === one.machineId || fault.id === one.fault.id
          );
        const { joined = [], apart = [] } = Object.groupBy(causes, (cause) =>
          joins(cause) ? "joined" : "apart"
        );
        causes = [...apart, [...joined.flat(), one]];
      }
      return causes.map((cause) => {
        const ids = [...new Set(cause.map(({ fault }) => fault.id))].sort(
          (a, b) => itemWords(a).localeCompare(itemWords(b))
        );
        return {
          cause: `${ids[0]}:${reason}`,
          ids,
          machines: new Map(
            [...Map.groupBy(cause, (one) => one.machineId)].map(
              ([machineId, on]) => [machineId, on.map(({ fault }) => fault)]
            )
          ),
        };
      });
    })
    .sort((a, b) => b.machines.size - a.machines.size);
}

const isServer = (id: string): boolean => {
  const kind = itemKindOf(id);
  return kind === "mcp" || kind === "projectMcp";
};

/** What didn't set up, in a few words: the one item by name (a server by its own alone), or how many. */
export function failureTitle(ids: readonly string[]): string {
  const [first] = ids;
  if (ids.length !== 1 || first === undefined) {
    return machineProblemWords.items(ids.length, ids.every(isServer));
  }
  const words = itemWords(first);
  return machineProblemWords.item(
    isServer(first)
      ? words.slice(SERVER_WORDS.length)
      : words.charAt(0).toUpperCase() + words.slice(1)
  );
}

/** What one machine said of its items: each cause's sentence, and the items under it when it names only how many. */
export const failureSaid = (faults: readonly FleetFault[]): string =>
  failureGroups(faults)
    .map((group) =>
      [failureReason(group), failureDetails(group)]
        .filter((part) => part !== undefined)
        .join("\n")
    )
    .join("\n");
