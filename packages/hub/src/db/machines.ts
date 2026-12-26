/** Machines: each one's row, what its daemon reports, and re-keying and removing one. */

import type { AccountReport } from "@cawco/core/accounts";
import type { BinaryUpdateState } from "@cawco/core/binary-updates";
import type {
  KeptMachineCapabilities,
  MachineCapabilities,
  NamedMachineCapabilities,
} from "@cawco/core/capabilities";
import {
  type FleetItemStatus,
  type FleetSyncOutcome,
  type FleetSyncReport,
  machinePlatform,
} from "@cawco/core/fleet";
import type { HarnessReport, NamedHarnessReport } from "@cawco/core/harness";
import { type HarnessKind, harnessNamed } from "@cawco/core/harness/kinds";
import {
  type PermissionMode,
  permissionModeNamed,
} from "@cawco/core/harness/modes";
import {
  type MachinePath,
  MachinePathRefused,
  machinePath,
} from "@cawco/core/machine-path";
import type {
  BuildInfo,
  MachineFacts,
  MachineInventory,
} from "@cawco/core/protocol";
import {
  AccountKindSchema,
  HarnessReportSchema,
  MachineCapabilitySchema,
  MediaPathShape,
  PermissionModeShape,
  WorkspaceToolSchema,
} from "@cawco/core/stored-shapes";
import type { ToolStatus } from "@cawco/core/tools";
import {
  machinePauseWords,
  stoppedWords,
} from "@cawco/core/words/machine-pause";
import { and, asc, eq, getTableName, isNotNull, ne, sql } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import type { DbCore } from "./core";
import { foldersKept } from "./hub-settings";
import { GO_WITH_MACHINE, walkOwned } from "./owned-rows";
import {
  agentHarnesses,
  agents,
  agentTools,
  chosenModes,
  fleetWatchNotices,
  instances,
  projectPlaces,
  removedMachines,
  usageBuckets,
} from "./schema";
import type { AgentAuth } from "./stored-types";
import type { Tx } from "./tx";

/** How many rows moved, by what they are: what a re-key answers. */
type Moved = (what: string, count: number) => void;

/**
 * Rows of `table` whose `column` names `from`. Through `all`: bun-sqlite's
 * `get` of raw SQL answers the row as an array of values.
 */
const naming = (tx: Tx, column: SQLiteColumn, from: string) =>
  tx.all<{ n: number }>(
    sql`SELECT count(*) AS n FROM ${column.table} WHERE ${sql.identifier(column.name)} = ${from}`
  )[0]?.n ?? 0;

/** Whether the hub keeps a row for the machine. */
const machineKept = (tx: Tx, machineId: string): boolean =>
  tx
    .select({ machineId: agents.machineId })
    .from(agents)
    .where(eq(agents.machineId, machineId))
    .get() !== undefined;

/** An account a machine's harness report names, read: a kind this build does not know left out. */
export const accountReportOf = ({
  kind,
  ...account
}: NonNullable<NamedHarnessReport["accounts"]>[number]): AccountReport => {
  const named = AccountKindSchema.safeParse(kind);
  return named.success ? { ...account, kind: named.data } : account;
};

/**
 * A filed harness report (core `NamedHarnessReport`) read as a
 * {@link HarnessReport}: a permission mode or an account kind this build
 * does not know left out, and the report whole by its schema, so one whose
 * harness, sign-in word or refusal this build does not know is none it can
 * run (undefined).
 */
const harnessReportOf = ({
  accounts,
  capabilities,
  ...report
}: NamedHarnessReport): HarnessReport | undefined => {
  const parsed = HarnessReportSchema.safeParse({
    ...report,
    capabilities: {
      ...capabilities,
      permissionModes: capabilities.permissionModes.filter(
        (mode) => PermissionModeShape.safeParse(mode).success
      ),
    },
    ...(accounts ? { accounts: accounts.map(accountReportOf) } : {}),
  });
  return parsed.success ? parsed.data : undefined;
};

/**
 * What the hub keeps of what a machine reported it has installed (core
 * `KeptMachineCapabilities`), read, its platform the one its `os` names
 * (core `machinePlatform`): an item, a media path or a missing tool this
 * build does not know is left out.
 */
const capabilitiesOf = (
  { items, ...capabilities }: KeptMachineCapabilities,
  os: string
): MachineCapabilities => ({
  ...capabilities,
  platform: machinePlatform({ os }) ?? "",
  items: items.flatMap(({ media, missing, ...item }) => {
    const parsed = MachineCapabilitySchema.safeParse({
      ...item,
      ...(media !== undefined && MediaPathShape.safeParse(media).success
        ? { media }
        : {}),
      ...(missing
        ? {
            missing: missing.filter(
              (tool) => WorkspaceToolSchema.safeParse(tool).success
            ),
          }
        : {}),
    });
    return parsed.success ? [parsed.data] : [];
  }),
});

export interface MachinesDb {
  /** The machine's fleet report, as its last sync said it; undefined before it has. */
  readonly agentFleet: (machineId: string) => FleetSyncReport | undefined;
  /** The machine's fleet generation and the fingerprint of what it was to hold at it (hub fleet-sync.ts); generation 0 for a machine never sent one. */
  readonly agentFleetGeneration: (machineId: string) => {
    fingerprint: string | null;
    generation: number;
  };
  /** Each fleet item as the machine converges it, by item id; empty before it has said. */
  readonly agentFleetItems: (
    machineId: string
  ) => Record<string, FleetItemStatus>;
  /** The machine's reports of the harnesses this hub runs ({@link harnessesByMachine}); undefined when it has none. */
  readonly agentHarnesses: (machineId: string) => HarnessReport[] | undefined;
  /** A machine's last-known tool status by id; empty for one that never reported. */
  readonly agentTools: (machineId: string) => Record<string, ToolStatus>;
  /** Files `mode` as the one the person last chose for `harness` on `machineId`. */
  readonly chooseMode: (
    machineId: string,
    harness: HarnessKind,
    mode: PermissionMode
  ) => void;
  /** The permission mode the person last chose for `harness` on `machineId` (schema `chosenModes`); none when never, or when it is none CawCo offers. */
  readonly chosenMode: (
    machineId: string,
    harness: string
  ) => PermissionMode | undefined;
  /**
   * The accounts signed in for Codex on each machine that has said them, as
   * it last did, through the hub's restart. A machine that never has is not
   * among them.
   */
  readonly codexAccountsOn: () => ReadonlyMap<string, readonly string[]>;
  /** The accounts whose Codex sign-out waits on each machine for the Codex sessions there, through the hub's restart; no machine with none. */
  readonly codexLeavingOn: () => ReadonlyMap<string, readonly string[]>;
  /**
   * Forgets a machine's entry, its places and its current limit reading;
   * hidden session ownership remains until its stored delete decisions are
   * confirmed by that machine. Spend and limit history stay, because they
   * happened. A project whose primary checkout was there moves it to its
   * next checkout, or has none yet; every project keeps its folder on the
   * hub, so none goes. Its name and the time are kept in `removed_machines`:
   * what reads of the rows that still name it say it was. Answers which
   * sessions went, for the confirm's receipt.
   */
  readonly deleteMachine: (machineId: string) => {
    instanceIds: string[];
  };
  /**
   * Each harness's reports on each machine (db `agentHarnesses`), every
   * machine's, or those of `machineIds`: what a picker or a start reads of
   * what the fleet's harnesses offer, without any machine's other cells.
   */
  readonly harnessesOn: (
    machineIds?: readonly string[]
  ) => Map<string, HarnessReport[]>;
  /** Keeps `state` as the machine's binary update state as it last said it ({@link keptBinaryUpdates}). */
  readonly keepBinaryUpdate: (
    machineId: string,
    state: BinaryUpdateState
  ) => void;
  /**
   * Each machine's binary update state as its agent last said it, and when
   * the hub last heard from it (schema `agents.binaryUpdate`): every
   * machine that ever said one, or `machineId`'s alone.
   */
  readonly keptBinaryUpdates: (machineId?: string) => {
    lastSeenAt: number | null;
    machineId: string;
    state: BinaryUpdateState;
  }[];
  /**
   * What the machine can do, as its last report said
   * ({@link machineInventory}'s `machineCapabilities` alone): read without
   * its fleet, its tools and its harnesses, for a look that wants only this.
   */
  readonly machineCapabilities: (
    machineId: string
  ) => MachineCapabilities | undefined;
  /**
   * Every machine's facts (core `MachineFacts`, `hostsHub` aside), in the
   * order they joined: core `machineCalled` numbers machines that share a
   * name by it. Small columns only: no machine's tools, harness reports or
   * fleet document is read.
   */
  readonly machineFacts: () => MachineFacts[];
  /** One machine's facts ({@link machineFacts}); undefined when the hub knows none. */
  readonly machineFactsOf: (machineId: string) => MachineFacts | undefined;
  /** The home folder `machineId`'s daemon reported; null when it has not, or the hub has no such machine. */
  readonly machineHome: (machineId: string) => string | null;
  /** What one machine has installed and reports (core `MachineInventory`); undefined when the hub knows none. */
  readonly machineInventory: (
    machineId: string
  ) => MachineInventory | undefined;
  /** Whether the hub keeps a row for the machine. */
  readonly machineKnown: (machineId: string) => boolean;
  /**
   * `raw` as a path on `machineId` ({@link machinePath}), against the home
   * that machine's daemon reported. Every path a person or a session names
   * for a machine comes through here before anything stores or runs in it.
   * A path it will not make answers its {@link MachinePathRefused}, the
   * sentence the caller refuses with.
   */
  readonly machinePathOn: (
    machineId: string,
    raw: string
  ) => MachinePath | MachinePathRefused;
  /** When the hub last heard from the machine (epoch ms); null when never, undefined when it knows none. */
  readonly machineSeen: (machineId: string) => number | null | undefined;
  /** `at`: when it was last heard. */
  readonly markAgentOffline: (machineId: string, at: Date) => void;
  /** The machine answered its welcome (hub fleet-sync.ts): it is online. */
  readonly markAgentReady: (machineId: string) => void;
  /**
   * Every row back to `offline`, for the one moment it is unconditionally true:
   * hub startup. The `status` column only ever goes to `offline` from the socket
   * close handler, and a hub that died — crashed, was restarted, was upgraded —
   * ran no close handlers, so every machine it was holding is left claiming
   * `online` in a database the new process has never spoken to. This process
   * holds no sockets until a daemon registers, so on the first line of its life
   * the honest value for every row is `offline`; presence is re-earned by a
   * register, not inherited from a previous life.
   *
   * `lastSeenAt` is deliberately NOT touched: when the machine was last heard
   * from is history, and history survives a restart. Only reachability is reset.
   */
  readonly markAllAgentsOffline: () => void;
  /**
   * What each harness on the machine can do, as its daemon's report beat
   * said: every harness the beat names is replaced, and one it leaves out
   * keeps its last report, since its daemon could not read it this time.
   * Each is filed by the machine's own name for its harness, one this hub
   * does not run included (core `NamedHarnessReport`).
   */
  readonly mergeAgentHarnesses: (
    machineId: string,
    harnesses: NamedHarnessReport[]
  ) => void;
  /** A whole report: every id it names is replaced, every other cell survives. */
  readonly mergeAgentTools: (machineId: string, statuses: ToolStatus[]) => void;
  /** Every machine by its id and hostname, in {@link machineFacts}' order: what a machine's name is read from. */
  readonly namedMachines: () => { hostname: string; machineId: string }[];
  /**
   * A machine that re-joined under a new id (its id follows its hostname,
   * core machine-id.ts) is the machine it was: every row that named `from`
   * names `to`, in one transaction. Its machine row moves whole unless `to`
   * has one already (then `to`'s stands); a row keyed by machine that `to`
   * already holds (its key, a place, a sign-in, a usage bucket) stays `to`'s,
   * and `from`'s goes. A check that named `from` by id names `to`. Answers
   * how many rows moved, by table.
   */
  readonly rekeyMachine: (from: string, to: string) => Record<string, number>;
  /** The machines the person removed ({@link deleteMachine}), by id. */
  readonly removedMachines: () => (typeof removedMachines.$inferSelect)[];
  /**
   * A machine's word on Claude, as a beat's Claude report says it (a keychain
   * unlocked from the dashboard, a login gone under it). Answers whether the
   * row moved.
   */
  readonly setAgentAuth: (machineId: string, auth: AgentAuth) => boolean;
  /** What the machine has installed, as its latest capabilities beat said; its platform is its `os`'s, not kept twice. */
  readonly setAgentCapabilities: (
    machineId: string,
    capabilities: NamedMachineCapabilities
  ) => void;
  /** A machine's own account of what it came to, from the sync it just answered. */
  readonly setAgentFleet: (machineId: string, report: FleetSyncReport) => void;
  /** The machine's fleet generation and the fingerprint of what it is to hold at it (hub fleet-sync.ts). */
  readonly setAgentFleetGeneration: (
    machineId: string,
    generation: number,
    fingerprint: string
  ) => void;
  /** Each fleet item as the machine converges it (hub fleet-sync.ts), by item id. */
  readonly setAgentFleetItems: (
    machineId: string,
    items: Record<string, FleetItemStatus>
  ) => void;
  /** What became of the last delta the hub sent the machine (hub fleet-sync.ts). */
  readonly setAgentFleetSync: (
    machineId: string,
    outcome: FleetSyncOutcome
  ) => void;
  readonly setAgentToolCell: (machineId: string, status: ToolStatus) => void;
  /** The accounts signed in for Codex on the machine, in place of what it said before. Answers whether they moved. */
  readonly setCodexAccounts: (
    machineId: string,
    accountIds: Iterable<string>
  ) => boolean;
  /** The accounts whose Codex sign-out waits on the machine, in place of those that did. */
  readonly setCodexLeaving: (
    machineId: string,
    accountIds: Iterable<string>
  ) => void;
  /**
   * Pauses a machine until `until`, with what the pause stopped as it began,
   * or ends its pause (null, null); false when no such machine (machine-pause.ts).
   */
  readonly setMachinePause: (
    machineId: string,
    until: Date | null,
    stopped: number | null
  ) => boolean;
  readonly touchAgent: (machineId: string) => void;
  /**
   * A machine registered: its row, and off the removed list if it was on it.
   * A register carries no word on Claude and no capabilities (each follows on
   * a beat of its own: {@link setAgentAuth}, {@link setAgentCapabilities}), so
   * the row keeps what it had of both; a new row's auth is `unknown`.
   */
  readonly upsertAgent: (agent: {
    machineId: string;
    hostname: string;
    os: string;
    /** Set by a seed, never by a register. */
    auth?: AgentAuth;
    /** Absent from a register with nothing new to say about it; the row keeps what it had. */
    build?: BuildInfo;
    /** The machine's home folder, absolute; absent from a daemon that does not say it. */
    home?: string;
    /**
     * Online at once: a seed, or an agent of an older contract. One that
     * speaks this hub's is online once it answers its welcome
     * ({@link markAgentReady}); until then it reads offline.
     */
    online?: boolean;
  }) => void;
}

/** Every needs-you notice that names machine `from`, `to` now: by its session's machine, and by that of each folder it says where to find. Folders that don't read stay as they are. */
const moveNotices = (tx: Tx, from: string, to: string, note: Moved): void => {
  const renamed = (id: string): string => (id === from ? to : id);
  const { folders, instanceId, machineId } = fleetWatchNotices;
  const rows = tx
    .select({
      folders: sql<string | null>`${folders}`,
      instanceId,
      machineId,
    })
    .from(fleetWatchNotices)
    .all();
  for (const row of rows) {
    const kept = foldersKept(row.folders) ?? [];
    const named = kept.some((one) => one.machineId === from);
    if (!(named || row.machineId === from)) {
      continue;
    }
    tx.update(fleetWatchNotices)
      .set({
        machineId: renamed(row.machineId),
        ...(named
          ? {
              folders: kept.map((one) => ({
                ...one,
                machineId: renamed(one.machineId),
              })),
            }
          : {}),
      })
      .where(eq(instanceId, row.instanceId))
      .run();
    note("fleet_watch_notices", 1);
  }
};

export const machinesDb = (core: DbCore): MachinesDb => {
  const { db } = core;

  /**
   * The machine's row, with what its daemon last reported, onto `to`, unless
   * `to` registered already: then that row is the current one, and `from`'s
   * goes with its reports.
   */
  const moveMachineRow = (tx: Tx, from: string, to: string, note: Moved) => {
    const row = tx
      .select()
      .from(agents)
      .where(eq(agents.machineId, from))
      .get();
    if (row && !machineKept(tx, to)) {
      tx.insert(agents)
        .values({ ...row, machineId: to })
        .run();
      note("agents", 1);
      note("agent_tools", naming(tx, agentTools.machineId, from));
      tx.update(agentTools)
        .set({ machineId: to })
        .where(eq(agentTools.machineId, from))
        .run();
      note("agent_harnesses", naming(tx, agentHarnesses.machineId, from));
      tx.update(agentHarnesses)
        .set({ machineId: to })
        .where(eq(agentHarnesses.machineId, from))
        .run();
    }
    tx.delete(agentTools).where(eq(agentTools.machineId, from)).run();
    tx.delete(agentHarnesses).where(eq(agentHarnesses.machineId, from)).run();
    tx.delete(agents).where(eq(agents.machineId, from)).run();
  };

  /** A tool's row as the status the wire carries: what it does not say is left out. */
  const toolStatusOf = (row: typeof agentTools.$inferSelect): ToolStatus => ({
    id: row.toolId,
    state: row.state,
    at: row.at.getTime(),
    ...(row.version === null ? {} : { version: row.version }),
    ...(row.method === null ? {} : { method: row.method }),
    ...(row.detail === null ? {} : { detail: row.detail }),
    ...(row.copy === null ? {} : { copy: row.copy }),
    ...(row.wants === null ? {} : { wants: row.wants }),
    ...(row.triedAt === null ? {} : { triedAt: row.triedAt.getTime() }),
    ...(row.goingTo === null ? {} : { to: row.goingTo }),
    ...(row.startedBy === null ? {} : { startedBy: row.startedBy }),
  });

  /** Each machine's tool statuses by catalog id; one machine's with `machineId`. */
  const toolsByMachine = (
    machineId?: string
  ): Map<string, Record<string, ToolStatus>> => {
    const byMachine = new Map<string, Record<string, ToolStatus>>();
    for (const row of db
      .select()
      .from(agentTools)
      .where(
        machineId === undefined
          ? undefined
          : eq(agentTools.machineId, machineId)
      )
      .all()) {
      byMachine.set(row.machineId, {
        ...byMachine.get(row.machineId),
        [row.toolId]: toolStatusOf(row),
      });
    }
    return byMachine;
  };

  const toolsOf = (machineId: string): Record<string, ToolStatus> =>
    toolsByMachine(machineId).get(machineId) ?? {};

  /** Each status over the machine's cell for its tool, the rest kept, in one transaction. */
  const putToolCells = (machineId: string, statuses: ToolStatus[]): void => {
    db.transaction((tx) => {
      // A machine the hub keeps no row for has no cells to keep.
      if (!machineKept(tx, machineId)) {
        return;
      }
      for (const status of statuses) {
        const cell = {
          state: status.state,
          version: status.version ?? null,
          method: status.method ?? null,
          detail: status.detail ?? null,
          copy: status.copy ?? null,
          wants: status.wants ?? null,
          triedAt:
            status.triedAt === undefined ? null : new Date(status.triedAt),
          goingTo: status.to ?? null,
          startedBy: status.startedBy ?? null,
          at: new Date(status.at),
        };
        tx.insert(agentTools)
          .values({ machineId, toolId: status.id, ...cell })
          .onConflictDoUpdate({
            target: [agentTools.machineId, agentTools.toolId],
            set: cell,
          })
          .run();
      }
    });
  };

  /**
   * Each machine's harness reports, in the order each was first reported;
   * one machine's with `machineId`. A row keeps the machine's report in its
   * own words (core `NamedHarnessReport`), read here ({@link harnessReportOf}):
   * one this hub can read is among `known`; any other's harness is among
   * `unknown`, by the machine's name for it, a harness this hub cannot run.
   */
  const harnessesByMachine = (
    machineId?: string
  ): {
    known: Map<string, HarnessReport[]>;
    unknown: Map<string, string[]>;
  } => {
    const known = new Map<string, HarnessReport[]>();
    const unknown = new Map<string, string[]>();
    for (const row of db
      .select()
      .from(agentHarnesses)
      .where(
        machineId === undefined
          ? undefined
          : eq(agentHarnesses.machineId, machineId)
      )
      .orderBy(sql`rowid`)
      .all()) {
      const report = harnessReportOf(row.report);
      if (report) {
        known.set(row.machineId, [...(known.get(row.machineId) ?? []), report]);
      } else {
        unknown.set(row.machineId, [
          ...(unknown.get(row.machineId) ?? []),
          row.harness,
        ]);
      }
    }
    return { known, unknown };
  };

  /**
   * Each machine's chosen permission mode by harness (schema `chosenModes`).
   * A mode is kept as text, as a start named it; one CawCo does not offer
   * (core `permissionModeNamed`) is no choice the form can open on, and is
   * left out, as {@link DbShape.chosenMode} leaves it.
   */
  const chosenModesByMachine = (
    machineId?: string
  ): Map<string, Partial<Record<HarnessKind, PermissionMode>>> => {
    const byMachine = new Map<
      string,
      Partial<Record<HarnessKind, PermissionMode>>
    >();
    for (const row of db
      .select()
      .from(chosenModes)
      .where(
        machineId === undefined
          ? undefined
          : eq(chosenModes.machineId, machineId)
      )
      .all()) {
      const mode = permissionModeNamed(row.permissionMode);
      if (mode) {
        byMachine.set(row.machineId, {
          ...byMachine.get(row.machineId),
          [row.harness]: mode,
        });
      }
    }
    return byMachine;
  };

  /** The columns a machine's facts are read from: no report among them. */
  const factColumns = {
    machineId: agents.machineId,
    hostname: agents.hostname,
    os: agents.os,
    auth: agents.auth,
    build: agents.build,
    home: agents.home,
    pausedUntil: agents.pausedUntil,
    pauseStoppedCommands: agents.pauseStoppedCommands,
    pauseStoppedUnread: agents.pauseStoppedUnread,
    createdAt: agents.createdAt,
  };

  /** Machines' facts as {@link MachinesDb.machineFacts} answers them; with `machineId`, that machine's modes alone are read. */
  const factsOf = (
    rows: {
      auth: AgentAuth;
      build: BuildInfo | null;
      createdAt: Date;
      home: string | null;
      hostname: string;
      machineId: string;
      os: string;
      pausedUntil: Date | null;
      pauseStoppedCommands: number;
      pauseStoppedUnread: string | null;
    }[],
    machineId?: string
  ): MachineFacts[] => {
    const modes = chosenModesByMachine(machineId);
    return rows.map((row) => {
      const chosen = modes.get(row.machineId);
      return {
        machineId: row.machineId,
        hostname: row.hostname,
        os: row.os,
        auth: row.auth,
        joinedAt: row.createdAt.getTime(),
        pausedUntil: row.pausedUntil?.getTime() ?? null,
        pauseStopped:
          row.pauseStoppedUnread === null
            ? (stoppedWords(row.pauseStoppedCommands) ?? null)
            : machinePauseWords.stoppedUncounted,
        ...(row.build ? { build: row.build } : {}),
        ...(row.home ? { home: row.home } : {}),
        ...(chosen ? { chosenModes: chosen } : {}),
      };
    });
  };

  return {
    machineHome: (machineId) =>
      db
        .select({ home: agents.home })
        .from(agents)
        .where(eq(agents.machineId, machineId))
        .get()?.home ?? null,
    machinePathOn: (machineId, raw) => {
      const agent = db
        .select({ home: agents.home, hostname: agents.hostname })
        .from(agents)
        .where(eq(agents.machineId, machineId))
        .get();
      try {
        return machinePath(agent?.home, raw, agent?.hostname ?? machineId);
      } catch (error) {
        if (error instanceof MachinePathRefused) {
          return error;
        }
        throw error;
      }
    },
    agentHarnesses: (machineId) =>
      harnessesByMachine(machineId).known.get(machineId),
    chosenMode: (machineId, harness) => {
      const kind = harnessNamed(harness);
      return kind
        ? permissionModeNamed(
            db
              .select({ mode: chosenModes.permissionMode })
              .from(chosenModes)
              .where(
                and(
                  eq(chosenModes.machineId, machineId),
                  eq(chosenModes.harness, kind)
                )
              )
              .get()?.mode
          )
        : undefined;
    },
    chooseMode: (machineId, harness, mode) => {
      const row = {
        machineId,
        harness,
        permissionMode: mode,
        chosenAt: new Date(),
      };
      db.insert(chosenModes)
        .values(row)
        .onConflictDoUpdate({
          target: [chosenModes.machineId, chosenModes.harness],
          set: { permissionMode: mode, chosenAt: row.chosenAt },
        })
        .run();
    },
    upsertAgent: ({
      machineId,
      hostname,
      os,
      auth,
      build,
      home,
      online = true,
    }) => {
      const lastSeenAt = new Date();
      const status = online ? "online" : "offline";
      db.insert(agents)
        .values({
          machineId,
          hostname,
          os,
          ...(auth ? { auth } : {}),
          status,
          lastSeenAt,
          build,
          home,
        })
        .onConflictDoUpdate({
          target: agents.machineId,
          set: {
            hostname,
            os,
            ...(auth ? { auth } : {}),
            status,
            lastSeenAt,
            ...(build ? { build } : {}),
            ...(home ? { home } : {}),
          },
        })
        .run();
      // A removed machine whose agent starts again is on the fleet again.
      db.delete(removedMachines)
        .where(eq(removedMachines.machineId, machineId))
        .run();
    },
    markAgentReady: (machineId) => {
      db.update(agents)
        .set({ status: "online", lastSeenAt: new Date() })
        .where(eq(agents.machineId, machineId))
        .run();
    },
    setAgentCapabilities: (
      machineId,
      { platform: _platform, ...machineCapabilities }
    ) => {
      db.update(agents)
        .set({ machineCapabilities })
        .where(eq(agents.machineId, machineId))
        .run();
    },
    codexAccountsOn: () =>
      new Map(
        db
          .select({ machineId: agents.machineId, said: agents.codexAccounts })
          .from(agents)
          .all()
          .flatMap(({ machineId, said }) => (said ? [[machineId, said]] : []))
      ),
    codexLeavingOn: () =>
      new Map(
        db
          .select({ machineId: agents.machineId, waiting: agents.codexLeaving })
          .from(agents)
          .all()
          .flatMap(({ machineId, waiting }) =>
            waiting.length > 0 ? [[machineId, waiting]] : []
          )
      ),
    setCodexLeaving: (machineId, accountIds) => {
      db.update(agents)
        .set({ codexLeaving: [...new Set(accountIds)].toSorted() })
        .where(eq(agents.machineId, machineId))
        .run();
    },
    setCodexAccounts: (machineId, accountIds) => {
      const codexAccounts = [...new Set(accountIds)].toSorted();
      return db.transaction((tx) => {
        const row = tx
          .select({ said: agents.codexAccounts })
          .from(agents)
          .where(eq(agents.machineId, machineId))
          .get();
        if (!row || Bun.deepEquals(row.said, codexAccounts)) {
          return false;
        }
        tx.update(agents)
          .set({ codexAccounts })
          .where(eq(agents.machineId, machineId))
          .run();
        return true;
      });
    },
    setAgentAuth: (machineId, auth) =>
      db
        .update(agents)
        .set({ auth })
        .where(and(eq(agents.machineId, machineId), ne(agents.auth, auth)))
        .returning({ machineId: agents.machineId })
        .all().length > 0,
    // A beat says the machine is there, not that it is ready: only its
    // register (an older contract) or its welcome's answer puts it online.
    touchAgent: (machineId) => {
      db.update(agents)
        .set({ lastSeenAt: new Date() })
        .where(eq(agents.machineId, machineId))
        .run();
    },
    markAgentOffline: (machineId, at) => {
      db.update(agents)
        .set({ status: "offline", lastSeenAt: at })
        .where(eq(agents.machineId, machineId))
        .run();
    },
    // No `lastSeenAt` here, unlike its single-machine sibling above: that write
    // means "I just heard from it", and starting up is not hearing from anyone.
    markAllAgentsOffline: () => {
      db.update(agents).set({ status: "offline" }).run();
    },
    agentTools: toolsOf,
    // The cells reported replace their own; a tool the report did not name
    // keeps what it had.
    mergeAgentTools: (machineId, statuses) => {
      putToolCells(machineId, statuses);
    },
    // The harnesses reported replace their own rows; every other harness
    // stays as it was. Each in place, so a report the same as the last
    // writes nothing the board hears (db/board-log.ts): a new harness is read
    // after the ones the machine reported before.
    mergeAgentHarnesses: (machineId, reports) => {
      db.transaction((tx) => {
        if (!machineKept(tx, machineId)) {
          return;
        }
        for (const report of new Map(
          reports.map((one) => [one.harness, one])
        ).values()) {
          tx.insert(agentHarnesses)
            .values({ machineId, harness: report.harness, report })
            .onConflictDoUpdate({
              target: [agentHarnesses.machineId, agentHarnesses.harness],
              set: { report },
            })
            .run();
        }
      });
    },
    setAgentToolCell: (machineId, status) => {
      putToolCells(machineId, [status]);
    },
    // Its id and hostname alone: a machine named in a sentence read every
    // machine's row whole (its fleet, its harnesses, its tools), once per
    // session an account wake named, at each hub start on a copy of the
    // live database.
    namedMachines: () =>
      db
        .select({ machineId: agents.machineId, hostname: agents.hostname })
        .from(agents)
        .orderBy(asc(agents.createdAt), asc(agents.machineId))
        .all(),
    setAgentFleet: (machineId, report) => {
      db.update(agents)
        .set({ fleet: report })
        .where(eq(agents.machineId, machineId))
        .run();
    },
    setAgentFleetItems: (machineId, items) => {
      db.update(agents)
        .set({ fleetItems: items })
        .where(eq(agents.machineId, machineId))
        .run();
    },
    agentFleetGeneration: (machineId) => {
      const row = db
        .select({
          generation: agents.fleetGeneration,
          fingerprint: agents.fleetFingerprint,
        })
        .from(agents)
        .where(eq(agents.machineId, machineId))
        .get();
      return row ?? { generation: 0, fingerprint: null };
    },
    setAgentFleetGeneration: (machineId, generation, fingerprint) => {
      db.update(agents)
        .set({ fleetGeneration: generation, fleetFingerprint: fingerprint })
        .where(eq(agents.machineId, machineId))
        .run();
    },
    setAgentFleetSync: (machineId, outcome) => {
      db.update(agents)
        .set({ fleetSync: outcome })
        .where(eq(agents.machineId, machineId))
        .run();
    },
    // A pause moved while it lasts keeps what it stopped already, and adds
    // what it stopped this time.
    setMachinePause: (machineId, until, stopped) => {
      const row = db
        .select({
          commands: agents.pauseStoppedCommands,
          unread: agents.pauseStoppedUnread,
        })
        .from(agents)
        .where(eq(agents.machineId, machineId))
        .get();
      if (!row) {
        return false;
      }
      // Ended, nothing it stopped is said any more, a count kept as not
      // read included.
      db.update(agents)
        .set({
          pausedUntil: until,
          pauseStoppedCommands: (until ? row.commands : 0) + (stopped ?? 0),
          pauseStoppedUnread: until ? row.unread : null,
        })
        .where(eq(agents.machineId, machineId))
        .run();
      return true;
    },
    machineFacts: () =>
      factsOf(
        db
          .select(factColumns)
          .from(agents)
          // Join order: core `machineCalled` numbers machines that share a name by it.
          .orderBy(asc(agents.createdAt), asc(agents.machineId))
          .all()
      ),
    machineFactsOf: (machineId) => {
      const row = db
        .select(factColumns)
        .from(agents)
        .where(eq(agents.machineId, machineId))
        .get();
      return row ? factsOf([row], machineId)[0] : undefined;
    },
    machineKnown: (machineId) =>
      db
        .select({ machineId: agents.machineId })
        .from(agents)
        .where(eq(agents.machineId, machineId))
        .get() !== undefined,
    machineSeen: (machineId) => {
      const row = db
        .select({ lastSeenAt: agents.lastSeenAt })
        .from(agents)
        .where(eq(agents.machineId, machineId))
        .get();
      return row ? (row.lastSeenAt?.getTime() ?? null) : undefined;
    },
    keptBinaryUpdates: (machineId) =>
      db
        .select({
          machineId: agents.machineId,
          binaryUpdate: agents.binaryUpdate,
          lastSeenAt: agents.lastSeenAt,
        })
        .from(agents)
        .where(
          and(
            isNotNull(agents.binaryUpdate),
            machineId === undefined
              ? undefined
              : eq(agents.machineId, machineId)
          )
        )
        .orderBy(asc(agents.createdAt))
        .all()
        .flatMap((row) =>
          row.binaryUpdate
            ? [
                {
                  machineId: row.machineId,
                  state: row.binaryUpdate,
                  lastSeenAt: row.lastSeenAt?.getTime() ?? null,
                },
              ]
            : []
        ),
    keepBinaryUpdate: (machineId, state) => {
      db.update(agents)
        .set({ binaryUpdate: state })
        .where(eq(agents.machineId, machineId))
        .run();
    },
    machineInventory: (machineId) => {
      const row = db
        .select({
          os: agents.os,
          fleet: agents.fleet,
          fleetSync: agents.fleetSync,
          fleetItems: agents.fleetItems,
          machineCapabilities: agents.machineCapabilities,
        })
        .from(agents)
        .where(eq(agents.machineId, machineId))
        .get();
      if (!row) {
        return;
      }
      const reports = harnessesByMachine(machineId);
      const harnesses = reports.known.get(machineId);
      const unknownHarnesses = reports.unknown.get(machineId);
      return {
        machineId,
        tools: toolsOf(machineId),
        ...(row.fleet ? { fleet: row.fleet } : {}),
        ...(row.fleetSync ? { fleetSync: row.fleetSync } : {}),
        ...(row.fleetItems ? { fleetItems: row.fleetItems } : {}),
        ...(harnesses ? { harnesses } : {}),
        ...(unknownHarnesses ? { unknownHarnesses } : {}),
        ...(row.machineCapabilities
          ? {
              machineCapabilities: capabilitiesOf(
                row.machineCapabilities,
                row.os
              ),
            }
          : {}),
      };
    },
    machineCapabilities: (machineId) => {
      const row = db
        .select({
          os: agents.os,
          machineCapabilities: agents.machineCapabilities,
        })
        .from(agents)
        .where(eq(agents.machineId, machineId))
        .get();
      return row?.machineCapabilities
        ? capabilitiesOf(row.machineCapabilities, row.os)
        : undefined;
    },
    harnessesOn: (machineIds) => {
      if (machineIds === undefined) {
        return harnessesByMachine().known;
      }
      const known = new Map<string, HarnessReport[]>();
      for (const machineId of new Set(machineIds)) {
        const reports = harnessesByMachine(machineId).known.get(machineId);
        if (reports) {
          known.set(machineId, reports);
        }
      }
      return known;
    },
    agentFleet: (machineId) =>
      db
        .select({ fleet: agents.fleet })
        .from(agents)
        .where(eq(agents.machineId, machineId))
        .get()?.fleet ?? undefined,
    agentFleetItems: (machineId) =>
      db
        .select({ fleetItems: agents.fleetItems })
        .from(agents)
        .where(eq(agents.machineId, machineId))
        .get()?.fleetItems ?? {},
    deleteMachine: (machineId) =>
      db.transaction((tx) => {
        const ids = tx
          .select({ id: instances.id })
          .from(instances)
          .where(eq(instances.machineId, machineId))
          .all()
          .map((row) => row.id);
        // Removing a machine never touches its processes or records end intent.
        tx.update(instances)
          .set({ machineRemoved: true })
          .where(eq(instances.machineId, machineId))
          .run();
        // What it was called and when it went, for the rows that keep its id.
        const named = tx
          .select({ hostname: agents.hostname })
          .from(agents)
          .where(eq(agents.machineId, machineId))
          .get();
        if (named) {
          const removed = {
            machineId,
            hostname: named.hostname,
            removedAt: new Date(),
          };
          tx.insert(removedMachines)
            .values(removed)
            .onConflictDoUpdate({
              target: removedMachines.machineId,
              set: removed,
            })
            .run();
        }
        // A project whose primary checkout was on the machine moves it to
        // its next checkout, the oldest; with none left it has no checkout
        // yet, and its folder on the hub stays where every project's is.
        const orphaned = tx
          .select({ projectId: projectPlaces.projectId })
          .from(projectPlaces)
          .where(
            and(
              eq(projectPlaces.machineId, machineId),
              eq(projectPlaces.isPrimary, true)
            )
          )
          .all();
        for (const { column } of GO_WITH_MACHINE) {
          tx.run(
            sql`DELETE FROM ${column.table} WHERE ${sql.identifier(column.name)} = ${machineId}`
          );
        }
        for (const { projectId } of orphaned) {
          const [next] = tx
            .select()
            .from(projectPlaces)
            .where(
              and(
                eq(projectPlaces.projectId, projectId),
                eq(projectPlaces.kind, "checkout")
              )
            )
            .orderBy(asc(projectPlaces.createdAt), asc(projectPlaces.id))
            .limit(1)
            .all();
          if (next) {
            tx.update(projectPlaces)
              .set({ isPrimary: true })
              .where(eq(projectPlaces.id, next.id))
              .run();
          }
        }
        // Its own row goes last: the rows above named it.
        tx.delete(agents).where(eq(agents.machineId, machineId)).run();
        return { instanceIds: ids };
      }),
    rekeyMachine: (from, to) =>
      db.transaction((tx) => {
        const moved: Record<string, number> = {};
        const note: Moved = (what, count) => {
          if (count > 0) {
            moved[what] = (moved[what] ?? 0) + count;
          }
        };
        walkOwned(
          "rekey",
          {
            agents: () => moveMachineRow(tx, from, to, note),
            fleet_watch_notices: () => moveNotices(tx, from, to, note),
            // A bucket's id leads with its machine's (`putUsageBuckets`), so a
            // re-report from the new id lands on the bucket it moved to.
            usage_buckets: () => {
              note("usage_buckets", naming(tx, usageBuckets.machineId, from));
              tx.run(
                sql`UPDATE OR IGNORE ${usageBuckets} SET machine_id = ${to}, id = ${to} || substr(id, ${from.length + 1}) WHERE machine_id = ${from} AND substr(id, 1, ${from.length + 1}) = ${`${from}:`}`
              );
              tx.run(
                sql`UPDATE OR IGNORE ${usageBuckets} SET machine_id = ${to} WHERE machine_id = ${from}`
              );
              tx.run(
                sql`DELETE FROM ${usageBuckets} WHERE machine_id = ${from}`
              );
            },
          },
          ({ column, rekey }) => {
            const name = column.table;
            const by = sql.identifier(column.name);
            const before = naming(tx, column, from);
            tx.run(
              sql`UPDATE OR IGNORE ${name} SET ${by} = ${to} WHERE ${by} = ${from}`
            );
            if (rekey === "keyed") {
              tx.run(sql`DELETE FROM ${name} WHERE ${by} = ${from}`);
            }
            note(getTableName(name), before);
          }
        );
        return moved;
      }),
    removedMachines: () => db.select().from(removedMachines).all(),
  };
};
