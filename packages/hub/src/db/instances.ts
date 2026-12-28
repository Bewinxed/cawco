/** Session rows: opening, listing, ending, settling and what keeps one on the board. */

import { backoffWait } from "@cawco/core/backoff";
import {
  ANY_TYPE,
  type MayStart,
  type StartingSet,
  startsAny,
} from "@cawco/core/delegate-types";
import type { HubEnvelope } from "@cawco/core/envelopes";
import { CLAUDE } from "@cawco/core/harness/claude";
import {
  EFFORT_NONE,
  type EffortLevel,
  type HarnessKind,
  isEffortLevel,
  type SessionEffort,
} from "@cawco/core/harness/kinds";
import { harnessesWith, traitsOf } from "@cawco/core/harness/traits";
import { isMachinePath, type MachinePath } from "@cawco/core/machine-path";
import type {
  InstanceStatus,
  SessionCommands,
  SessionEndIntent,
  SessionOrigin,
  SessionTooling,
} from "@cawco/core/protocol";
import type { ForkStart, LastErrorKind } from "@cawco/core/relaunch";
import { DAY_MS } from "@cawco/core/time";
import { resolveSessionTitle } from "@cawco/core/title";
import { CONVERSATION_GONE } from "@cawco/core/words/session-ends";
import type { SessionWorkplace } from "@cawco/core/workspace/controls";
import {
  type AnyColumn,
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  gt,
  isNotNull,
  isNull,
  ne,
  not,
  notInArray,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import {
  chunksOf,
  isReadonlyArrayNonEmpty,
  type NonEmptyReadonlyArray,
} from "effect/Array";
import { z } from "zod";
import { nextTurn } from "../next-turn";
import { movedOwnFolder, repositoryOf } from "../own-folder";
import type { BoardChange } from "./board-log";
import { freeControlled } from "./control";
import type { DbCore } from "./core";
import { inArray } from "./in-array";
import { ownFolder, startedInColumn } from "./own-folder";
import type { FoldMoved } from "./owned-rows";
import { projectHoldingOf } from "./projects";
import {
  accounts,
  artifacts,
  instanceAliases,
  instanceConversations,
  instanceForkStart,
  instanceLaunchClone,
  instanceLaunchSkills,
  instanceMayStart,
  instanceStartingSet,
  instances,
  instanceTooling,
  limitEvents,
  lineAnchors,
  type PriorConversation,
  sentMessageBodies,
  sentMessages,
  workItems,
  workspaces,
} from "./schema";
import type { InstanceKind } from "./stored-types";
import type { Tx } from "./tx";

/** The harnesses a removed machine's sessions can be recovered from: those in a server that outlives the agent. */
const SERVER_HARNESSES = harnessesWith((traits) => traits.custody === "server");

/** The harnesses whose conversations live in an account's directory. */
const ACCOUNT_DIR_HARNESSES = harnessesWith((traits) => traits.accountDir);

/**
 * Statuses a live process can be wrongly filed under: a demotion while its
 * machine was unreachable, a spawn never confirmed, a nap its daemon has
 * since woken from. A machine's word that the process runs promotes them to
 * `running`; `stopped` and `discarded` are decisions, never overwritten.
 */
const MISFILED_LIVE = [
  "starting",
  "unknown",
  "sleeping",
  "error",
] as const satisfies InstanceStatus[];

/**
 * A row's promotion to a status a live process earns, on its machine's
 * word (a beat or a register listing it, custody holding it, its own
 * `init`). Its `lastError` stays: a launch that failed while its process
 * lived on (the CLI refusing the mode asked and going on in its default,
 * 2026-12-02) still says so once its machine finds that process, where a
 * clean launch's row says nothing, its launch having cleared it
 * (`openInstance`). Its `lastErrorKind` goes: each kind says what the
 * session can no longer do (resume its conversation, start, come back after
 * a restart), and what a row's sends and wakes decide by (`relaunchOf`),
 * which a live process disproves.
 */
const promotedTo = (status: "running" | "starting") =>
  ({ status, lastErrorKind: null }) as const;

/** A row whose session has no start standing ({@link InstancesDb.oweSpawn}). */
const NO_START = { owedSpawn: null, owedAt: null, startSentAt: null } as const;

/** A start that stands on its session's row ({@link InstancesDb.oweSpawn}); `sent`: on its way to its machine. */
export interface OwedStart {
  envelope: HubEnvelope<"spawn">;
  id: string;
  sent: boolean;
}

const END_PRIORITY: Record<SessionEndIntent, number> = {
  stop: 0,
  discard: 1,
  delete: 2,
  "delete-transcript": 3,
};

type InstanceRole = NonNullable<(typeof instances.$inferSelect)["role"]>;

/**
 * A session's stored row, its `cwd` named as {@link MachinePath}, which the
 * API's schema reads as the string it is on the wire, and its efforts
 * narrowed to the levels this build knows ({@link sessionEfforts}).
 */
type StoredInstanceRow = Omit<
  typeof instances.$inferSelect,
  "cwd" | "mayStartAny" | "startsWithAll" | "effort" | "chosenEffort"
> & {
  cwd: MachinePath;
  effort: SessionEffort | null;
  chosenEffort: EffortLevel | null;
  /** The delegate types it may start (core `MayStart`): `["any"]`, else the ones it names. */
  mayStart: MayStart;
  /** The skills and MCP servers it starts with (core `StartingSet`); null: everything installed. */
  startingSet: StartingSet | null;
  /** The folder it was started in ({@link startedInColumn}). */
  startedIn: MachinePath;
  /** Nobody ever wrote in its conversation ({@link unwrittenColumn}). */
  unwritten: boolean;
  /** What it was forked from, until it names a conversation of its own ({@link forkStartColumn}). */
  forkStart: ForkStart | null;
};

const NAMES = z.array(z.string());
const SET = z.object({ skills: NAMES, servers: NAMES });

/**
 * A session's lists as every read of its whole row carries them (core
 * `InstanceRow.mayStart`, `.startingSet`), off its two flags and its
 * {@link instanceMayStart} and {@link instanceStartingSet} rows, each list
 * in name order: `["any"]` when it may start any, else the types it names;
 * null when it starts with everything installed, else the skills and
 * servers its set names. SQLite builds each as JSON, read back here.
 */
const sessionLists = {
  mayStart:
    sql<MayStart>`CASE WHEN ${instances.mayStartAny} THEN json_array(${ANY_TYPE}) ELSE (SELECT json_group_array(${instanceMayStart.delegateType}) FROM ${instanceMayStart} WHERE ${instanceMayStart.instanceId} = ${instances.id}) END`.mapWith(
      (value: string): MayStart => NAMES.parse(JSON.parse(value))
    ),
  startingSet:
    sql<StartingSet | null>`CASE WHEN ${instances.startsWithAll} THEN NULL ELSE json_object('skills', json((SELECT json_group_array(${instanceStartingSet.name}) FROM ${instanceStartingSet} WHERE ${instanceStartingSet.instanceId} = ${instances.id} AND ${instanceStartingSet.kind} = 'skill')), 'servers', json((SELECT json_group_array(${instanceStartingSet.name}) FROM ${instanceStartingSet} WHERE ${instanceStartingSet.instanceId} = ${instances.id} AND ${instanceStartingSet.kind} = 'server'))) END`.mapWith(
      (value: string): StartingSet | null => SET.parse(JSON.parse(value))
    ),
};

/** A session whose start was refused for a place its machine has to have, and what says whether it has it (places-back.ts). */
export type AwaitingPlace = {
  cwd: string;
  harness: HarnessKind;
  id: string;
  machineId: string;
} & (
  | {
      /** The folder that has to stand: its own, or the repository its own is cut from. */
      folder: MachinePath | string;
      /** It works in a folder CawCo cut for it, so what holds those has to be there too. */
      own: boolean;
      waits: "folder";
    }
  | { waits: "store" }
);

/**
 * A session's row as the hub's readers take it: no hub-private column. What
 * its harness reported it has is not in it (schema.ts `instanceTooling`),
 * read by key alone ({@link DbShape.instanceTooling},
 * {@link DbShape.instanceCommands}).
 */
export type PublicInstanceRow = Omit<
  StoredInstanceRow,
  | "endIntent"
  | "endConfirmedAt"
  | "endReason"
  | "machineRemoved"
  | "scratchWorktree"
  | "folderGone"
  | "storeAway"
  | "launched"
  | "workplace"
  | "endRetryAt"
  | "endAttempts"
  | "owedSpawn"
  | "owedAt"
  | "startSentAt"
  | "freshStartAt"
  | "turnOpenAt"
  | "personStoppedAt"
> & {
  /** {@link stopRefusalColumn}, on a row read for the board; a stored row carries none. */
  stopRefusal?: string | null;
};

/**
 * A board row: a {@link PublicInstanceRow}, whether its work item is live
 * (null: it runs none), which the board reads to list it and never sends,
 * and the workspace that item runs in, which it sends (core
 * `InstanceRow.workspaceId`).
 */
export type BoardInstanceRow = PublicInstanceRow & {
  /** Its work item's headline once that ended done; null else. What the board lays over a hub-started session's row as its `concluded`. */
  workDone: string | null;
  workLive: boolean | null;
  workspaceId: string | null;
};

/** A session's whole row ({@link PublicInstanceRow}'s hub-private columns too). */
type OwnedInstanceRow = StoredInstanceRow;

/** How long a session that stopped moving stays in the listings the rails read. */
const STALE_AFTER_MS = DAY_MS;

/**
 * Whether a sleeping row stays listed however long it sleeps: a person's
 * session and Caw's are conversations to pick back up; a delegate's or a
 * check's only while its work item is live (`workLive`). One whose item has
 * ended (or that has none) is history, listed {@link STALE_AFTER_MS} after
 * it last moved, as a stopped row is.
 */
const sleepKeeps = (row: {
  origin: SessionOrigin;
  workLive: boolean | null;
}): boolean =>
  row.origin === "person" || row.origin === "project" || row.workLive === true;

/**
 * The listings' one clock-bound rule, for a row already read: running,
 * asleep where its sleep keeps it ({@link sleepKeeps}), or moved within
 * {@link STALE_AFTER_MS}. A row the board keeps leaves it by this as the
 * listing's own query would drop it, with no write.
 */
export const listedAt = (
  row: {
    origin: SessionOrigin;
    status: string;
    updatedAt: Date;
    workLive: boolean | null;
  },
  now: number
): boolean =>
  row.status === "running" ||
  (row.status === "sleeping" && sleepKeeps(row)) ||
  row.updatedAt.getTime() > now - STALE_AFTER_MS;

/**
 * Until when a row stays listed as it stands ({@link listedAt}): never
 * (null) while it runs or its sleep keeps it, else {@link STALE_AFTER_MS}
 * after it last moved. The board leaves a row by this time with no write.
 */
export const listedUntil = (row: {
  origin: SessionOrigin;
  status: string;
  updatedAt: Date;
  workLive: boolean | null;
}): number | null =>
  row.status === "running" || (row.status === "sleeping" && sleepKeeps(row))
    ? null
    : row.updatedAt.getTime() + STALE_AFTER_MS;

/**
 * What a session's harness reported it has (`tooling`, `commands`), kept
 * beside its row (schema.ts `instanceTooling`): each kept until an `init`
 * carries it again.
 */
const keepReported = (
  tx: Tx,
  id: string,
  tooling: SessionTooling | undefined,
  commands: SessionCommands | undefined
): void => {
  const reported = {
    ...(tooling ? { tooling } : {}),
    ...(commands ? { commands } : {}),
  };
  if (Object.keys(reported).length === 0) {
    return;
  }
  tx.insert(instanceTooling)
    .values({ instanceId: id, ...reported })
    .onConflictDoUpdate({ target: instanceTooling.instanceId, set: reported })
    .run();
};

const {
  mayStartAny: _mayStartAny,
  startsWithAll: _startsWithAll,
  ...storedColumns
} = getTableColumns(instances);

/**
 * A session's two efforts as every read of its row narrows them. Each
 * column keeps the level its harness named, as text: a newer harness may
 * name one this build does not know. A level this build knows reads as
 * itself (`none` too, for the effort read back); any other reads as null,
 * as an effort not read yet and one nobody chose, so a launch never asks a
 * harness for a level this build cannot name (launches.ts `bounded`).
 */
const sessionEfforts = {
  effort: sql<SessionEffort | null>`${instances.effort}`.mapWith(
    (value: string): SessionEffort | null =>
      value === EFFORT_NONE || isEffortLevel(value) ? value : null
  ),
  chosenEffort: sql<EffortLevel | null>`${instances.chosenEffort}`.mapWith(
    (value: string): EffortLevel | null => (isEffortLevel(value) ? value : null)
  ),
};

/**
 * Whether a session's conversation began with it and no message was ever
 * read in it: what core `relaunchOf` starts from nothing by. Off what its row
 * and its sends already say: it resumed none (`model_usage_seen` is `{}` from
 * a start with no key, and every harness's but Claude Code's stays so) and
 * forked none; no turn of it was ever heard, and it read no send, a quiet
 * note's included, which its harness stores.
 */
const unwrittenColumn =
  sql<boolean>`(${instances.turnEndedAt} IS NULL AND ${instances.turnOpenAt} IS NULL AND ${instances.forkedFrom} IS NULL AND ${instances.modelUsageSeen} = '{}' AND NOT EXISTS (SELECT 1 FROM ${sentMessages} WHERE ${sentMessages.instanceId} = ${instances.id} AND ${sentMessages.state} = 'read'))`.mapWith(
    (value: number | null) => value === 1
  );

const FORK_START = z.object({
  sessionKey: z.string().nullable(),
  atMessage: z.string().nullable(),
  endStands: z.number().transform((value) => value === 1),
});

/** The origin's row, beside the fork's own in {@link forkStartColumn}. */
const FORK_ORIGIN = "fork_origin";

/** `column` of the `instances` row named `row` in a statement that reads two of them: a single-table select names its columns bare. */
const columnOf = (row: string, column: AnyColumn) =>
  sql`${sql.identifier(row)}.${sql.identifier(column.name)}`;

/**
 * A fork's {@link instanceForkStart} (core `ForkStart`). Its origin's end
 * stands while the origin runs no turn and ended none since the fork's row
 * opened; of an origin the hub holds no row of, that isn't known, so it
 * doesn't.
 */
const forkStartColumn =
  sql<ForkStart | null>`(SELECT json_object('sessionKey', ${instanceForkStart.sessionKey}, 'atMessage', ${instanceForkStart.atMessage}, 'endStands', EXISTS (SELECT 1 FROM ${instances} AS ${sql.identifier(FORK_ORIGIN)} WHERE ${columnOf(FORK_ORIGIN, instances.id)} = ${columnOf("instances", instances.forkedFrom)} AND ${columnOf(FORK_ORIGIN, instances.turnOpenAt)} IS NULL AND (${columnOf(FORK_ORIGIN, instances.turnEndedAt)} IS NULL OR ${columnOf(FORK_ORIGIN, instances.turnEndedAt)} <= ${columnOf("instances", instances.createdAt)}))) FROM ${instanceForkStart} WHERE ${instanceForkStart.instanceId} = ${columnOf("instances", instances.id)})`.mapWith(
    (value: string): ForkStart => FORK_START.parse(JSON.parse(value))
  );

/** A {@link StoredInstanceRow}'s columns: every one, its lists read whole in place of their flags, its efforts narrowed, and the folder it was started in. */
const wholeColumns = {
  ...storedColumns,
  ...sessionLists,
  ...sessionEfforts,
  startedIn: startedInColumn,
  unwritten: unwrittenColumn,
  forkStart: forkStartColumn,
};

const {
  endRetryAt: _endRetryAt,
  endAttempts: _endAttempts,
  machineRemoved: _machineRemoved,
  scratchWorktree: _scratchWorktree,
  folderGone: _folderGone,
  storeAway: _storeAway,
  launched: _launched,
  workplace: _workplace,
  endReason: _endReason,
  endIntent: _endIntent,
  endConfirmedAt: _endConfirmedAt,
  owedSpawn: _owedSpawn,
  owedAt: _owedAt,
  startSentAt: _startSentAt,
  freshStartAt: _freshStartAt,
  turnOpenAt: _turnOpenAt,
  personStoppedAt: _personStoppedAt,
  ...ownColumns
} = wholeColumns;

/** Why its machine refused the stop it still owes ({@link DbShape.noteStopRefused}); null while none was, and once it ended. */
const stopRefusalColumn = sql<
  string | null
>`CASE WHEN ${instances.status} = 'stopping' AND ${instances.endAttempts} > 0 THEN ${instances.endReason} END`;

const publicColumns = { ...ownColumns, stopRefusal: stopRefusalColumn };

/**
 * The board's rows: each with whether its work item is live (starting or
 * running), which decides whether a delegate's or a check's sleep keeps it
 * listed ({@link listedAt}). Null on a row that runs no work item.
 */
const boardColumns = {
  ...publicColumns,
  workLive: sql<
    boolean | null
  >`CASE WHEN ${instances.workItemId} IS NULL THEN NULL ELSE EXISTS (SELECT 1 FROM ${workItems} WHERE ${workItems.id} = ${instances.workItemId} AND ${workItems.state} IN ('starting', 'running')) END`.mapWith(
    (value: number | null) => (value === null ? null : value === 1)
  ),
  // Its work item's headline once it ended done: a hub-started session's
  // conclusion (board.ts).
  workDone: sql<
    string | null
  >`(SELECT ${workItems.headline} FROM ${workItems} WHERE ${workItems.id} = ${instances.workItemId} AND ${workItems.state} = 'done')`,
  // The workspace its work item runs in: what Archive workspace names.
  workspaceId: sql<
    string | null
  >`(SELECT ${workItems.workspaceId} FROM ${workItems} WHERE ${workItems.id} = ${instances.workItemId})`,
};

const ownedColumns = wholeColumns;

/** A row its machine still holds: not removed, not discarded, not being ended (a stop keeps it). */
/** A row the hub keeps: not discarded, not ended for good, not on a removed machine. */
export const keptInstances = () =>
  and(
    eq(instances.machineRemoved, false),
    ne(instances.status, "discarded"),
    or(isNull(instances.endIntent), eq(instances.endIntent, "stop"))
  );

/** The folder at `path` on `machineId` a deleted session left behind (schema.ts `workspaces.sessionName`). */
const leftAt = (machineId: string, path: string) =>
  and(
    eq(workspaces.machineId, machineId),
    isNotNull(workspaces.sessionName),
    sql`${workspaces.path} = ${path}`
  );

/**
 * The own folder of `row`, whose session ends for good, filed as one it left
 * behind, to be settled and, while it holds work, listed (hub
 * own-folder-settle.ts): in the same step as the end, so no folder is left
 * that nothing names. Not one another session comes back to, nor one filed
 * already.
 */
const leaveOwnFolder = (tx: Tx, row: typeof instances.$inferSelect): void => {
  const folder = row.scratchWorktree;
  if (!folder) {
    return;
  }
  const { path, root } = folder;
  const goesOn = tx
    .select({ id: instances.id })
    .from(instances)
    .where(
      and(
        eq(instances.machineId, row.machineId),
        ne(instances.id, row.id),
        keptInstances(),
        isNull(instances.continuedInto),
        sql`${ownFolder("path")} = ${path}`
      )
    )
    .get();
  const filed = tx
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(leftAt(row.machineId, path))
    .get();
  if (goesOn || filed || !(isMachinePath(path) && isMachinePath(root))) {
    return;
  }
  tx.insert(workspaces)
    .values({
      id: row.id,
      machineId: row.machineId,
      repoRoot: root,
      path,
      // On whatever it stands: nothing of it lands.
      branch: "",
      base: "",
      state: "active",
      createdByInstanceId: row.parentInstanceId ?? row.id,
      sessionName: resolveSessionTitle({
        title: row.title ?? row.derivedTitle,
        cwd: folder.from ?? root,
        id: row.id,
      }),
    })
    .run();
};

/** What find's index reads: a kept row, but a summariser's. */
export const findable = () =>
  and(keptInstances(), ne(instances.kind, "summariser"));

/** The statuses a kept row stays listed in however long ago it moved. */
const LISTED_STATUSES = [
  // A move's row is work in hand however long its yes or its copy takes;
  // a stopping one however long its away machine takes to confirm.
  "running",
  "sleeping",
  "moving",
  "stopping",
] as const satisfies InstanceStatus[];

const listedInstances = () =>
  and(
    keptInstances(),
    or(
      inArray(instances.status, LISTED_STATUSES),
      gt(instances.updatedAt, new Date(Date.now() - STALE_AFTER_MS))
    )
  );

/**
 * {@link listedInstances} of one machine, each half a seek of its own: its
 * listed statuses by machine and status (`instances_machine_status`), and
 * what moved within {@link STALE_AFTER_MS} by its time (`instances_updated`,
 * the machine tested on each row found, its index left out by SQLite's unary
 * `+`). Written as one machine test beside the `or`, SQLite read every row
 * the machine ever had.
 */
const listedOn = (machineId: string) =>
  and(
    keptInstances(),
    or(
      and(
        eq(instances.machineId, machineId),
        inArray(instances.status, LISTED_STATUSES)
      ),
      and(
        sql`+${instances.machineId} = ${machineId}`,
        gt(instances.updatedAt, new Date(Date.now() - STALE_AFTER_MS))
      )
    )
  );

/**
 * A row as every listing hands it: one nobody named answers with the name
 * its first message gave it, so every listing — the rail, the tab strip,
 * the first server render — already carries it and no label changes once a
 * transcript loads. The column itself stays as it was: a given title is
 * still what wins here.
 */
const asListed = <
  Row extends {
    derivedTitle: string | null;
    title: string | null;
  },
>(
  row: Row
): Row => (row.title ? row : { ...row, title: row.derivedTitle });

/** What session `id` may start, off its flag and its rows (core `MayStart`); none when no row holds it. */
export const mayStartOf = (tx: Pick<Tx, "select">, id: string): MayStart =>
  tx
    .select({ mayStart: sessionLists.mayStart })
    .from(instances)
    .where(eq(instances.id, id))
    .get()?.mayStart ?? [];

/**
 * Writes what session `id` may start in place of what it had: its flag,
 * and the types it names when it may not start any.
 */
export const putMayStart = (
  tx: Pick<Tx, "delete" | "insert" | "update">,
  id: string,
  mayStart: MayStart
): void => {
  const any = startsAny(mayStart);
  tx.update(instances)
    .set({ mayStartAny: any })
    .where(eq(instances.id, id))
    .run();
  tx.delete(instanceMayStart).where(eq(instanceMayStart.instanceId, id)).run();
  if (!any && mayStart.length > 0) {
    tx.insert(instanceMayStart)
      .values(
        mayStart.map((delegateType) => ({ instanceId: id, delegateType }))
      )
      .onConflictDoNothing()
      .run();
  }
};

/**
 * Writes what session `id` starts with in place of what it had: null,
 * everything installed; else the skills and servers its set names.
 */
const putStartingSet = (
  tx: Pick<Tx, "delete" | "insert" | "update">,
  id: string,
  set: StartingSet | null
): void => {
  tx.update(instances)
    .set({ startsWithAll: set === null })
    .where(eq(instances.id, id))
    .run();
  tx.delete(instanceStartingSet)
    .where(eq(instanceStartingSet.instanceId, id))
    .run();
  const entries = set
    ? [
        ...set.skills.map((name) => ({
          instanceId: id,
          kind: "skill" as const,
          name,
        })),
        ...set.servers.map((name) => ({
          instanceId: id,
          kind: "server" as const,
          name,
        })),
      ]
    : [];
  if (entries.length > 0) {
    tx.insert(instanceStartingSet).values(entries).onConflictDoNothing().run();
  }
};

/** A session's prior conversations, oldest first. */
export const conversationsOf = (
  from: Pick<Tx, "select">,
  instanceId: string
): PriorConversation[] =>
  from
    .select()
    .from(instanceConversations)
    .where(eq(instanceConversations.instanceId, instanceId))
    .orderBy(asc(instanceConversations.ord))
    .all()
    .map((row) => ({
      sessionId: row.sessionId,
      harness: row.harness,
      model: row.model,
      accountId: row.accountId,
      endedAt: row.endedAt.getTime(),
      next: row.nextEventId,
    }));

/**
 * A session's prior conversations replaced by `list`, oldest first. An
 * account the hub no longer keeps is named as none: a session's own
 * account has no key, and a conversation's must not outlive its account.
 */
export const putConversations = (
  tx: Tx,
  instanceId: string,
  list: PriorConversation[]
): void => {
  tx.delete(instanceConversations)
    .where(eq(instanceConversations.instanceId, instanceId))
    .run();
  if (list.length === 0) {
    return;
  }
  const named = list.flatMap((one) => (one.accountId ? [one.accountId] : []));
  const known = new Set(
    named.length === 0
      ? []
      : tx
          .select({ id: accounts.id })
          .from(accounts)
          .where(inArray(accounts.id, named))
          .all()
          .map((row) => row.id)
  );
  tx.insert(instanceConversations)
    .values(
      list.map((one, ord) => ({
        instanceId,
        ord,
        sessionId: one.sessionId,
        harness: one.harness,
        model: one.model,
        accountId:
          one.accountId && known.has(one.accountId) ? one.accountId : null,
        endedAt: new Date(one.endedAt),
        nextEventId: one.next,
      }))
    )
    .run();
};

export interface InstancesDb {
  /** Keeps where one of the hub's lines stands ({@link lineAnchorsOf}); a line placed again keeps its newest place. */
  readonly anchorLine: (
    instanceId: string,
    lineId: string,
    after: readonly string[]
  ) => void;
  /** The sessions whose start waits for a place on their machines ({@link noteAwaits}). */
  readonly awaitingPlaces: () => AwaitingPlace[];
  /**
   * Rows by id as the board reads them, listed or not: the ancestors a
   * listed row nests under, which the board carries with it. Never one the
   * listings never show (discarded, being deleted, a removed machine's).
   */
  readonly boardAncestors: (ids: string[]) => BoardInstanceRow[];
  /**
   * What a session continued in a new session (`to`) hands it beside what
   * it directs (db/control.ts `handOverAll`), in one transaction: the
   * sessions it started with no work item that have not ended nest under
   * `to`; and its artifacts, as the session that holds them and as their
   * maker (the columns a fold moves, owned-rows.ts `FoldMoved`), so every
   * comment, pick and wake on one reaches `to`.
   */
  readonly carryOwn: (
    from: string,
    to: string
  ) => { artifacts: number; started: string[] };
  /**
   * The listed sessions under one of `parentIds`, as little of each as says
   * whether it goes on: an at-limit look's order reads which held session
   * has children (at-limit.ts `admissionOrder`), where it read and parsed
   * every listed row of the fleet.
   */
  readonly childrenOf: (parentIds: string[]) => {
    continuedInto: string | null;
    parentInstanceId: string;
    status: InstanceStatus;
  }[];
  /**
   * The effort the operator chose for the session: what its every launch asks
   * for. Written by a spawn that names one and by a `set-effort` its session
   * applied or had no process to answer, never by a reading
   * ({@link DbShape.noteInstanceEffort}).
   */
  readonly chooseEffort: (id: string, effort: EffortLevel) => void;
  /** Each listed Claude session on a machine with a conversation, and its account: no more of its row. */
  readonly claudeConversationsOn: (machineId: string) => {
    accountId: string | null;
    id: string;
    sessionId: string;
  }[];
  readonly clearEndConfirmation: (id: string) => void;
  /** A receipt for the current row's decision; deletes are finalized here. */
  readonly confirmInstanceEnd: (id: string, reason?: string) => void;
  /** Those of `machineId`'s sessions marked gone whose conversation, or the one a fork starts from, is among `sessionIds`, which it has: asleep again, unmarked. Their ids. */
  readonly conversationsBack: (
    machineId: string,
    sessionIds: readonly string[]
  ) => string[];
  /** Those of `machineId`'s Claude sessions at rest whose conversation is among `sessionIds`, which it has no more: marked gone. One nobody wrote in never had one stored, and starts afresh. Their ids, but for those marked already. */
  readonly conversationsGone: (
    machineId: string,
    sessionIds: readonly string[]
  ) => string[];
  /**
   * A machine's catalog's word on when each stored conversation last changed,
   * written onto its rows that are not live, but for those whose newest send
   * is a keep-alive (read as each chunk is written). Returns how many rows
   * the catalog moved.
   */
  readonly dateStoredSessions: (
    machineId: string,
    liveIds: string[],
    resumableAt?: Record<string, number>,
    /** Told once the dates, written a chunk a turn after this returns, are in. */
    written?: () => void
  ) => number;
  /** Every transcript's deletion owed on `machineId` is due now ({@link InstancesDb.noteEndFailure} sets its next try). */
  readonly deleteAgain: (machineId: string) => void;
  /** A cancelled move's held row leaves the board, while no spawn has taken it on. True when it went. */
  readonly dropMovingInstance: (id: string) => boolean;
  /** Each session of the machine whose end was asked and confirmed ({@link confirmInstanceEnd}), and that was not started since. */
  readonly endedIdsOn: (machineId: string) => string[];
  /** Persist the decision before its reconciler may send anything. */
  readonly endInstance: (
    id: string,
    intent: SessionEndIntent
  ) => typeof instances.$inferSelect | undefined;
  /** How session `id` is being ended, off its row alone: asked for every frame it says. Undefined for no such row. */
  readonly endIntentOf: (
    id: string
  ) => OwnedInstanceRow["endIntent"] | undefined;
  /**
   * The agent reported the session dead: what killed it, kept for late
   * readers, and its kind when what failed typed it (core `LastErrorKind`).
   * One that was stopped, and sent something since that can't start it yet
   * (`not-written`), stays stopped: its row says why that waits, until it
   * starts, is ended again, or this says that it never will.
   */
  readonly failInstance: (
    id: string,
    error: string,
    kind?: LastErrorKind
  ) => void;
  /** Transcript deletion follows confirmed process exit, never precedes it. */
  readonly finishTranscriptDelete: (id: string) => void;
  /** Every former id, by the id its session has now ({@link instanceIdOf}). */
  readonly formerIds: () => Record<string, string>;
  /**
   * The sessions that went on as one `machineId` runs, by the ids they had
   * ({@link wentOnAs}): what it keeps under those ids (files handed to one)
   * is still a session's.
   */
  readonly formersOn: (machineId: string) => string[];
  /**
   * The named rows, however old they are — the listing's staleness cut-off does
   * not apply here. A conversation the reader still has a tab open on is a row
   * they are entitled to an answer about, and the answer (what it is called) was
   * written down long before it aged out of the board. Discarded rows stay gone:
   * those were thrown away on purpose. Raw, so a caller can tell a given title
   * from a derived one.
   */
  readonly getInstancesByIds: (ids: string[]) => PublicInstanceRow[];
  /**
   * THE ONE READ OF WHICH SESSIONS KEEP A FOLDER CAWCO WOULD CLEAR, since
   * nothing brings it back to them: each whose folder is one of `folders` or in one,
   * or that works in `workspace` by the hub's word ({@link workplaceOf}),
   * whoever started it, newest first. Asleep or awake, archived too: an
   * archived one can be opened again. Not one it is made again for: a
   * delegate of `workspace`, by a work item it runs or ran, or a session whose own folder
   * it is. Nor one that never runs again: deleted, gone on as another
   * session, or a continuation's summariser, which read there once.
   */
  readonly guestsIn: (
    machineId: string,
    at: { folders: readonly string[]; workspace?: string }
  ) => PublicInstanceRow[];
  readonly hiddenSession: (id: string) => boolean;
  /**
   * A move's session on the board from the move's start (moves.ts): its row
   * under the id it starts under, `moving`, named by its New session title
   * or its first prompt's words. Its start's spawn ({@link openInstance})
   * takes the same row on. True when this wrote it.
   */
  readonly holdMovingInstance: (instance: {
    id: string;
    machineId: string;
    cwd: MachinePath;
    projectId: string;
    harness: HarnessKind;
    model?: string;
    permissionMode?: string;
    title?: string;
    derivedTitle?: string;
    at: Date;
  }) => boolean;
  /** Look up a single non-discarded instance by its harness sessionId. */
  readonly instanceBySessionId: (
    sessionId: string
  ) => PublicInstanceRow | undefined;
  /** What a session's newest `init` listed behind `/`; null when none listed any, undefined for no such row. */
  readonly instanceCommands: (id: string) => SessionCommands | null | undefined;
  /**
   * The session an id names now: a former id (a session the hub folded
   * into its continuation, {@link instanceAliases}) is the session it is
   * part of; any other id is itself. Every path that takes a
   * session id from outside — a send, a wake, a control, a tool's target, a
   * link — reads it here.
   */
  readonly instanceIdOf: (id: string) => string;
  /**
   * Every kept row that names `accountId`, however long ago it last moved
   * (a session stopped a week ago is still one a person can wake): what an
   * account's removal moves off it.
   */
  readonly instancesOnAccount: (accountId: string) => PublicInstanceRow[];
  /** The MCP servers and tools a session's newest `init` announced. */
  readonly instanceTooling: (id: string) => SessionTooling | null | undefined;
  /** The listed sessions whose keep-alive is on: the only ones it schedules. */
  readonly keepAliveInstances: () => PublicInstanceRow[];
  /** The repository the session was launched to clone, or undefined for one that clones none. */
  readonly launchCloneOf: (
    id: string
  ) => { baseDir: string; repo: string } | undefined;
  /**
   * The directory a row was launched in, which every spawn of it uses;
   * `"unknown"` when its machine had no record of its conversation; undefined
   * for a new id.
   */
  readonly launchDirOf: (
    id: string
  ) => { cwd: MachinePath } | { unknown: true } | undefined;
  /** The skills a session's first start named, in its order. */
  readonly launchSkillsOf: (id: string) => string[];
  /**
   * Where each of the hub's lines in a session's transcript stands, by the
   * line's block id: the rows it followed when first placed, the nearest
   * first (`line_anchors`).
   */
  readonly lineAnchorsOf: (instanceId: string) => Map<string, string[]>;
  /** Every listed row, as the board lays it. */
  readonly listBoardInstances: () => BoardInstanceRow[];
  /** {@link listBoardInstances}, of these ids only. */
  readonly listedBoardInstancesByIds: (ids: string[]) => BoardInstanceRow[];
  /** How many listed sessions this one started. */
  readonly listedChildCount: (parentInstanceId: string) => number;
  /** {@link listInstances}, of these ids only: by key, the same rows it would list. */
  readonly listedInstancesByIds: (ids: string[]) => PublicInstanceRow[];
  /**
   * Every listed row. A pass over the whole fleet only: what asks about one
   * session or a few reads them by key ({@link listedInstancesByIds}), since
   * each call reads and parses every row (2,600 of them, 2026-10-09).
   */
  readonly listInstances: () => PublicInstanceRow[];
  /** {@link listInstances}, of one machine's sessions alone. */
  readonly listInstancesOn: (machineId: string) => PublicInstanceRow[];
  /** The listed sessions running or starting on one machine. */
  readonly liveInstancesOn: (machineId: string) => PublicInstanceRow[];
  /** Where each live top-level mainline session works, and no more of it. */
  readonly liveMainlineFolders: () => {
    cwd: MachinePath;
    id: string;
    machineId: string;
  }[];
  /**
   * The listed sessions running or starting on one of `accountIds`: what a
   * provider's arrivals are read from (rebalance.ts `readProvider`), by
   * status (`instances_status_harness`), where {@link listInstances} read
   * and parsed every listed row of the fleet at every at-limit look.
   */
  readonly liveOnAccounts: (accountIds: string[]) => PublicInstanceRow[];
  /**
   * The person pressed Done on these sessions (an archive) at `at`; a null
   * `at` takes it back (unarchive). `updatedAt` stays, as {@link markSeen}'s.
   */
  readonly markDone: (instanceIds: string[], at: Date | null) => void;
  /**
   * An attach to a process sessiond still holds is on its way: a row filed
   * asleep, failed or unknown is `starting` until its `init` or a beat lists
   * it. Its launch (`spawnedAt`) and `updatedAt` are untouched: the process
   * is the same one, and it did nothing. Returns whether the row moved.
   */
  readonly markInstanceAttaching: (id: string) => boolean;
  /**
   * The daemon has spoken about one session — its `init` frame naming the SDK
   * conversation. That is first-hand word that a process exists, so a row still
   * at `starting` (or demoted while the machine was unreachable) is promoted
   * without waiting up to a beat for the heartbeat to say the same thing.
   * Returns whether the row moved.
   */
  readonly markInstanceLive: (id: string) => boolean;
  /**
   * The owner looked at these sessions (a tab in front) or archived them off
   * Finished, at `at`; a null `at` clears the mark (unarchive), which
   * every reader counts as never seen. `updatedAt` stays: being looked at is not
   * the session moving. Returns the rows it changed, to publish.
   */
  readonly markSeen: (
    instanceIds: string[],
    at: Date | null
  ) => (typeof instances.$inferSelect)[];
  /**
   * A session's folder moved with its project's (folder-moves.ts): it runs
   * in `cwd` on `machineId` from its next launch, its launch directory known
   * there. `ownFolder` is its own folder where the move put it, for one that
   * has one. Bookkeeping, as {@link patchInstance} is: its activity stays.
   */
  readonly moveInstanceFolder: (
    id: string,
    machineId: string,
    cwd: MachinePath,
    ownFolder?: import("@cawco/core/protocol").ScratchWorktree
  ) => void;
  /**
   * Gives the session its name. The owner's always lands; the session's own
   * (`set_title`) is refused once the owner has named it, and the answer
   * carries the owner's name. Undefined when there is no such session.
   */
  readonly nameInstance: (
    id: string,
    title: string,
    by: "owner" | "agent"
  ) =>
    | { named: true; row: PublicInstanceRow }
    | { named: false; row: PublicInstanceRow }
    | undefined;
  /** Whether no launch of session `id` was ever granted; one from before that was kept, by whether its harness ever named its conversation. */
  readonly neverLaunched: (id: string) => boolean;
  /** Session `id`, failed for a folder that is gone or for conversations that don't read, starts once that is there (schema `folderGone`, `storeAway`). */
  readonly noteAwaits: (id: string, place: AwaitingPlace["waits"]) => void;
  /**
   * The name the session's first user message gives it, for a row nobody named.
   * Write-once and never over a given title: a spawn's headline, or a custom
   * title arriving later, always wins. Returns whether it took, so the caller
   * only re-publishes when something actually moved.
   */
  readonly noteDerivedTitle: (id: string, derivedTitle: string) => boolean;
  readonly noteEndFailure: (id: string, error: string) => void;
  /**
   * The effort the session's agent read back from its harness (`EFFORT_READ`),
   * as the harness named it: a level this build does not know is kept, and
   * reads as null ({@link sessionEfforts}). Returns whether the row moved, so
   * a reading repeated at every turn's end does not re-publish the board. A
   * reading never moves the session's chosen effort ({@link DbShape.chooseEffort}).
   */
  readonly noteInstanceEffort: (id: string, effort: string) => boolean;
  /**
   * The SDK session an `init` frame named, so the row can be read back from —
   * with the directory it really opened in, which is the agent's word on where
   * the spawn's `cwd` resolved to, and the MCP servers and tools it announced
   * when it announced any. Its harness is its spawn's ({@link openInstance}).
   * A key that replaces another (a `/clear`, a fresh start, a relaunch that
   * could not resume) keeps the one it replaces among the session's prior
   * conversations ({@link priorConversations}): its transcript still reads
   * what was said there.
   */
  readonly noteInstanceSession: (
    id: string,
    sessionId: string,
    cwd?: MachinePath,
    tooling?: SessionTooling,
    commands?: SessionCommands,
    /** The project holding a folder on a machine (server.ts `projectAtFolder`); default {@link DbShape.projectHolding}. */
    placeAt?: (machineId: string, cwd: string) => string | undefined
  ) => void;
  /**
   * A launch of session `id` is granted, or it goes on in a folder another
   * ran in: whether it is known to be the first (schema `launched`), after
   * which its starts make no folder. A first one's reading of where it works,
   * `workplace`, is kept in the same write, so no crash comes between.
   */
  readonly noteLaunched: (id: string, workplace?: SessionWorkplace) => boolean;
  /** A stop still owed was refused by its machine, in its words: what the row says while it is tried again ({@link stopRefusalColumn}). */
  readonly noteStopRefused: (id: string, reason: string) => void;
  /**
   * The person wrote to the session at `at` (a send of theirs the hub
   * accepted): its `wroteAt`. False when the hub keeps no row for it.
   */
  readonly noteWrote: (id: string, at: Date) => boolean;
  readonly openInstance: (instance: {
    id: string;
    machineId: string;
    cwd: MachinePath;
    sessionId?: string;
    harness: HarnessKind;
    /**
     * Who started it (core `SessionOrigin`), from who asked: written as the
     * row opens and never after, so a restart, wake or relaunch of a row
     * keeps the one it opened with.
     */
    origin: SessionOrigin;
    /** Its project; a row that has one keeps it, whatever a later start names. */
    projectId?: string;
    parentInstanceId?: string;
    parentToolUseId?: string;
    /** What the spawn said the session is for; a row without one keeps whatever it had. */
    title?: string;
    kind: InstanceKind;
    /** The settled spawn mode; null only when the harness reports no modes. */
    permissionMode: string | null;
    model?: string;
    /**
     * Whether the hub chose `model` (schema `instances.hubModel`): named by
     * a start, which decides it for the row (a resume or fork that goes on
     * with its conversation's model is a person's choice); absent on a
     * restore, revive or relaunch of a row, which keeps what it had.
     */
    hubModel?: boolean;
    /**
     * The delegate types it may start (core `MayStart`). Absent at its first
     * spawn: a session nobody delegated work to, which may start any (none
     * for a work item's session or a summariser); absent later leaves what
     * it had.
     */
    mayStart?: MayStart;
    /** The work item the session runs; set once, at its spawn. */
    workItemId?: string;
    /** The toolset it runs in; set once, at its first spawn. */
    role?: InstanceRole;
    /** The delegate type it was started as, and where it came from; set at its first spawn. */
    delegateType?: { name: string; projectId?: string };
    /** Started clean (core `SpawnPayload.clean`); set at its first spawn, never after. */
    clean?: boolean;
    /**
     * What it starts with (core `SpawnPayload.startingSet`), null for
     * everything installed; set at its first spawn, never after.
     */
    startingSet: StartingSet | null;
    /** The skills its start named (core `SpawnPayload.skills`); set at its first spawn, never after. */
    skills?: readonly string[];
    /** The repository its start clones (core `SpawnPayload.bootstrap`); set at its first spawn, never after. */
    bootstrap?: { baseDir: string; repo: string };
    /** The account placement chose; a row that has one keeps it. */
    accountId?: string;
    /** The account its start named, as placed; a row that has one keeps it. */
    namedAccount?: string;
    /**
     * The session a fork branched from (its spawn resumed that one's
     * conversation under `fork`); set once, as the fork's row opens, so
     * everything that asks whose a session's delegates are reads it from its
     * first send on.
     */
    forkedFrom?: string;
    /** What that spawn resumed ({@link instanceForkStart}); kept as the fork's row opens, never changed after. */
    forkStart?: { atMessage: string | null; sessionKey: string };
    /**
     * A restore of the session's last launch: the turn that launch had open
     * ({@link instances.turnOpenAt}) stays, to be handed back. Every other
     * start is someone's own, and ends what was open.
     */
    keepTurn?: boolean;
  }) => void;
  /** The starts `machineId` has yet to bring up ({@link oweSpawn}), in the order they were asked for; `sent`: on their way to it. */
  readonly owedSpawns: (machineId: string) => OwedStart[];
  /** Puts a start the hub has taken on the row already written for it, where it stands until a process of it is up, or it is over ({@link takeOwedSpawn}). */
  readonly oweSpawn: (
    id: string,
    envelope: HubEnvelope<"spawn">,
    at: number
  ) => void;
  /** Whether the hub keeps the session's start: taken ({@link oweSpawn}), and not on its way to its machine. */
  readonly owesSpawn: (id: string) => boolean;
  /** `machineId`'s rows among `ids`, hidden and discarded ones too. */
  readonly ownedByIds: (
    machineId: string,
    ids: readonly string[]
  ) => OwnedInstanceRow[];
  /**
   * The fields a dashboard may move on a live row: "Keep" — a spin-off that
   * earned its place stops being treated as scratch — and the model and
   * permission mode the session confirmed (its effort is the agent's reading,
   * {@link DbShape.noteInstanceEffort}). Also where a
   * delegate's session takes on a follow-up: its new work item, and the
   * session that delegated it.
   */
  readonly ownedInstance: (
    id: string,
    machineId?: string
  ) => OwnedInstanceRow | undefined;
  /**
   * The rows a reconcile of `machineId` can act on (session-lifecycle.ts
   * `reconcile`): an end still owed or a transcript delete unfinished, a
   * session running or starting, a removed opencode session, and every row
   * `named` (the machine's custody, attached and pending). A row with none of
   * these is one the reconcile passes over.
   */
  readonly ownedToReconcile: (
    machineId: string,
    named: readonly string[]
  ) => OwnedInstanceRow[];
  /** Session `id`'s own folder; undefined for one that has none. */
  readonly ownFolderOf: (
    id: string
  ) => import("@cawco/core/protocol").ScratchWorktree | undefined;
  readonly patchInstance: (
    id: string,
    patch: {
      kind?: InstanceKind;
      permissionMode?: string;
      model?: string;
      /** Whether the hub chose its model (schema `instances.hubModel`). */
      hubModel?: boolean;
      workItemId?: string | null;
      parentInstanceId?: string;
      /**
       * The account it moves to at its old one's limit, or as its model
       * changes provider; null when its new model runs on no account.
       */
      accountId?: string | null;
      projectId?: string;
      /** The continuation its work item moved to: it never runs again. */
      continuedInto?: string;
    }
  ) => PublicInstanceRow | undefined;
  /** Whether the person stopped `id` and has not written to it since. */
  readonly personStopped: (id: string) => boolean;
  /** The harness conversations a session had before the one it runs now, oldest first (`instance_conversations`). */
  readonly priorConversations: (instanceId: string) => PriorConversation[];
  /**
   * The sessions of project `projectId` a process may stand for: kept, and
   * not ended, asleep, or their end asked and not confirmed
   * (project-stops.ts `mayRun` decides, by its machine's word too).
   */
  readonly projectMayRun: (projectId: string) => OwnedInstanceRow[];
  /** Every session of project `projectId`, hidden deletes and discarded rows included. */
  readonly projectOwnership: (projectId: string) => OwnedInstanceRow[];
  readonly reconcileHeartbeat: (
    machineId: string,
    liveIds: string[],
    /**
     * What is there or on its way: the processes sessiond still holds,
     * attached yet or not, and the sessions whose start stands
     * (launches.ts `startsOn`). None when the machine can't say: then
     * nothing it does not list is settled.
     */
    heldIds: string[] | undefined
  ) => { promoted: string[]; settled: StoredInstanceRow[] };
  /**
   * Marks every running instance on the machine that `liveIds` does not name as
   * unknown: those belong to a daemon that is gone, and the hub cannot tell
   * whether they outlived it. An empty list means the machine runs nothing.
   */
  readonly reconcileInstances: (machineId: string, liveIds: string[]) => void;
  /** A session's own folder as its machine says it stands; `dir` is where it now launches. One a deleted session left behind there is that session's no more. */
  readonly recordScratchWorktree: (
    id: string,
    worktree: import("@cawco/core/protocol").ScratchWorktree,
    dir: MachinePath
  ) => void;
  /** Where session `id` works, as its machine read it ({@link workplaceOf}): kept once, never read over. */
  readonly recordWorkplace: (id: string, workplace: SessionWorkplace) => void;
  /** `machineId`'s rows for sessions removed with a machine (`machineRemoved`). */
  readonly removedOn: (machineId: string) => OwnedInstanceRow[];
  /**
   * The repository of every own folder on `machineId` cut from `from`, or a
   * folder inside it, is under `to` from now on: its checkout moved on the
   * machine, and the folders stay where they are. Their machine points each
   * at it again before its next launch (agent own-folders.ts `recorded`).
   */
  readonly repointOwnFolders: (
    machineId: string,
    from: string,
    to: string
  ) => void;
  /**
   * Every session of `projectId` on `machineId` launched in folder `from`, or
   * a folder inside it, launches from now on in the same folder under `to`
   * (Locate folder, project-locate.ts): its next start resumes its
   * conversation there, which its machine files under that folder as it
   * starts (agent claude-sessions.ts `fileUnder`, pi-services.ts
   * `piFileUnder`, opencode.ts's `session.move`; Codex resumes by id with
   * the folder it is given). The ids of the rows it rewrote.
   */
  readonly repointSessions: (
    projectId: string,
    machineId: string,
    from: string,
    to: string
  ) => string[];
  readonly restoreRemovedSessions: (
    machineId: string,
    held: string[],
    complete: boolean
  ) => void;
  /**
   * The accounts a running session runs on, and nothing else of the rows:
   * read off the running rows by status (`instances_status_harness`), where
   * {@link listInstances} read and parsed every listed row of the fleet.
   */
  readonly runningAccountIds: () => string[];
  /** The listed sessions of one harness that are running. */
  readonly runningInstancesOf: (harness: HarnessKind) => PublicInstanceRow[];
  /** Every session id on `machineId`, and nothing else of them: a read of thousands of rows' every column held the hub's thread (hub-restart-load). */
  readonly sessionIdsOn: (machineId: string) => string[];
  /** Unfiltered ownership, including hidden deletes and discarded rows. */
  readonly sessionOwnership: (machineId?: string) => OwnedInstanceRow[];
  /** Puts sessions in a project: a session made a project, and its delegates. */
  readonly setInstancesProject: (ids: string[], projectId: string) => void;
  /**
   * The person stopped `id` (their Stop or interrupt) at `at`, or wrote to
   * it again (`null`): schema.ts `personStoppedAt`.
   */
  readonly setPersonStopped: (id: string, at: number | null) => void;
  /**
   * The returning daemon's word on its machine: `liveIds` are the sessions
   * it still carries. Answers the rows it settled, so the caller can drop
   * their parked questions, and put back those recent enough to be worth
   * reviving (the horizon and cap live in `server.ts`; this writes every
   * orphan to its resting state and lets the caller choose which of them to
   * restart). The rows come back as they were *before* the settle, so
   * `updatedAt` on them still says when the session last moved rather than
   * when this bookkeeping ran.
   */
  readonly settleInstances: (
    machineId: string,
    liveIds: string[],
    /**
     * The processes sessiond still holds for the machine, and the sessions
     * whose start stands (launches.ts `startsOn`). One its daemon has not
     * attached yet is alive, with an attach or a start on its way: it is
     * filed `starting`, never asleep. None when the machine can't say (a
     * keeper that does not answer): then nothing it does not list is settled.
     */
    heldIds: string[] | undefined,
    /**
     * When each of its stored conversations last changed, ms epoch by session
     * id. Written onto every non-live row it names, because it is the only
     * source in the fleet that knows when a sleeping session last *moved*
     * rather than when the hub last wrote something down about it.
     */
    resumableAt?: Record<string, number>
  ) => StoredInstanceRow[];
  /** Files a row's launch directory as read: `cwd` when its conversation named one, else unknown. */
  readonly settleLaunchDir: (id: string, cwd?: MachinePath) => void;
  /**
   * A held row's status as its move's stage says (`moving`, or `error` with
   * why), while no spawn has taken it on. True when it changed.
   */
  readonly settleMovingInstance: (
    id: string,
    status: "moving" | "error",
    lastError?: string
  ) => boolean;
  readonly settleRemovedSession: (id: string, present: boolean) => void;
  readonly settleUnavailableRecovery: (id: string) => boolean;
  /**
   * Files a session its machine put to sleep: `sleeping`, from any state that
   * claims a process. False when the row claimed none, or has no conversation
   * to wake from.
   */
  readonly sleepInstance: (id: string) => boolean;
  /**
   * The folder `path` on `machineId` stands for when it is inside a session's
   * own folder: the same folder of the checkout that one was cut from. What a
   * start there is cut from, and whose project it is. Undefined for a path in
   * no session's own folder.
   */
  readonly sourceOfOwnFolder: (
    machineId: string,
    path: string
  ) => string | undefined;
  /**
   * Folds every former session ({@link instanceAliases}) not yet folded into
   * the session it is now, one transaction each: what answered to it, what
   * it ran, what it was sent and wrote, its conversation (into
   * `conversations`, in the order the conversations started), and the sends
   * that failed only because one of its processes went away, owed again.
   * Its row goes, or, with a process that may still run, is ended (`delete`)
   * so its machine stops it first. What each fold did.
   */
  /**
   * Each continuation left half done by a hub before the one-session rule's
   * steps committed together (continuations.ts `oneSession`): a running session
   * (`targetId`) that opened on a `continued` line no conversation of it
   * names (its source was never folded into it), whose first send came from
   * a session still running and folded into nothing (`sourceId`). Each pair
   * is two sessions where one was meant.
   */
  readonly splitContinuations: () => { sourceId: string; targetId: string }[];
  /** The session's start, on its way until now, is the hub's to send again: its machine has nothing of it. */
  readonly startGoesAgain: (id: string) => void;
  /** Whether the session's start stands ({@link oweSpawn}), kept here or on its way. */
  readonly startStands: (id: string) => boolean;
  /** The session's start went to its machine, as `envelope`: it stands, on its way ({@link oweSpawn}). */
  readonly startWent: (
    id: string,
    envelope: HubEnvelope<"spawn">,
    at: number
  ) => void;
  /**
   * `running`/`starting` → `unknown` at the hub's start, answering how many
   * rows moved: this process holds no sockets on its first line, so it cannot
   * vouch for any of it. Same argument as {@link markAllAgentsOffline}, and for
   * the same reason: the read overlay would already answer `unknown`, but a
   * column nobody has to remember to distrust is worth one write at startup.
   */
  readonly sweepBootStatuses: () => number;
  /**
   * What every write moved on the board since the last call (the
   * connection's change log, db/board-log.ts), each once, and the log
   * emptied: what the board lays again.
   */
  readonly takeBoardChanges: () => BoardChange[];
  /** The session's start is over (a process of it is up, or it was refused): off its row. Whether one stood; true for exactly one caller. */
  readonly takeOwedSpawn: (id: string) => boolean;
  /**
   * The session moved. This is the only write anywhere that means it: every
   * other `updatedAt` on the table is a status change, which is the hub
   * writing down its own bookkeeping. Without it the column a rail draws ages
   * from says when a session was spawned or settled, never when it last said
   * anything — which is why a fleet of live sessions all read the same age.
   * Called off the daemon's pulse and throttled by the caller.
   */
  readonly touchInstanceActivity: (id: string) => void;
  /**
   * Whether `id`'s turn is under way, as the hub last heard: opened in the
   * launch it runs now (a turn opened before its last start is a cut one).
   */
  readonly turnOpen: (id: string) => boolean;
  /** Forgets where a line taken back stood. */
  readonly unanchorLine: (instanceId: string, lineId: string) => void;
  /**
   * The machine's sessions that nothing has ever put a name to, however old
   * they are — a stored conversation the hub could name off the machine's own
   * catalog, and the only rows worth spending a catalog read on. Empty is the
   * steady state, which is what makes that read free to offer.
   */
  readonly unnamedSessions: (machineId: string) => PublicInstanceRow[];
  /** A machine's rows from before `cwd` was pinned whose launch directory is still to be read. */
  readonly unreadLaunchDirs: (
    machineId: string
  ) => { id: string; sessionId: string; harness: HarnessKind }[];
  /** Cache bookkeeping never changes the session's activity timestamp. */
  readonly updateKeepAlive: (
    id: string,
    patch: Partial<
      Pick<
        ReturnType<InstancesDb["getInstancesByIds"]>[number],
        | "keepAliveEnabled"
        | "keepAliveSent"
        | "keepAliveStopped"
        | "cacheTtl"
        | "lastRequestAt"
        | "contextTokens"
        | "contextReadAt"
        | "cacheColdAt"
        | "cacheColdReason"
        | "cacheColdUnread"
        | "keepAliveTurn"
      >
    >
  ) => void;
  /** What session `id` waits for on its machine ({@link noteAwaits}). */
  readonly waitsForPlace: (id: string) => AwaitingPlace["waits"] | undefined;
  /**
   * Every session that went on as `id`, each before it back to the first:
   * folded into it ({@link instanceIdOf}), or standing and continued in it
   * ({@link InstanceRow.continuedInto}).
   */
  readonly wentOnAs: (id: string) => string[];
  /** Files a send's record as the hub accepted it: pending, or failed at once. */
  /** Where session `id` works, as its machine read it (schema `workplace`); undefined while the hub has no word of it. */
  readonly workplaceOf: (id: string) => SessionWorkplace | undefined;
}

export const instancesDb = (core: DbCore): InstancesDb => {
  const { db, dropInstances, revokeIdentities, artifactsWritten, takeChanges } =
    core;

  /**
   * One session's row by its id: read for every frame a machine sends (its
   * gate, its keep-alive check, its transcript's fan-out) and from hundreds
   * of places by one key, so each is prepared once. Built and prepared
   * afresh, drizzle's builder and SQLite's prepare were nearly all of a
   * frame's cost: build-box's hub, 2026-11-19, `ownedInstance` 546 of 571 ms
   * in drizzle's `_prepare`, `getInstancesByIds` 304 of 333 ms, at about
   * 35 frames a second. Still read each time, never kept: one row by its
   * primary key.
   */
  const sessionKey = sql.placeholder("id");
  const keptById = db
    .select(publicColumns)
    .from(instances)
    .where(and(eq(instances.id, sessionKey), keptInstances()))
    .prepare();
  const ownedById = db
    .select(ownedColumns)
    .from(instances)
    .where(eq(instances.id, sessionKey))
    .prepare();
  const endIntentOf = db
    .select({ endIntent: instances.endIntent })
    .from(instances)
    .where(eq(instances.id, sessionKey))
    .prepare();
  const ownedOnMachine = db
    .select(ownedColumns)
    .from(instances)
    .where(
      and(
        eq(instances.id, sessionKey),
        eq(instances.machineId, sql.placeholder("machineId"))
      )
    )
    .prepare();

  /**
   * The ids `of` selects, and every id that went on as one of them, each
   * before it back to the first: a former id a fold or a delete left
   * ({@link instanceAliases}), or a row standing that was continued into it.
   */
  const withFormers = (of: SQL): SQL =>
    sql`WITH RECURSIVE went(id) AS (
      ${of}
      UNION SELECT ${instanceAliases}.id FROM went JOIN ${instanceAliases} ON ${instanceAliases}.instance_id = went.id
      UNION SELECT before.id FROM went JOIN ${instances} AS before ON before.continued_into = went.id
    ) SELECT id FROM went`;
  const wentOn = (of: SQL): string[] =>
    db.all<{ id: string }>(withFormers(of)).map((row) => row.id);

  /**
   * The conversation a session's new key replaces (a `/clear`, a fresh
   * start, a relaunch under a new key) kept among its prior ones, last: its
   * file is read before the new one, as a continuation's is. Once: a key
   * already among them is not kept again.
   */
  const keepReplacedConversation = (
    tx: Tx,
    instanceId: string,
    held: {
      accountId: string | null;
      harness: HarnessKind;
      model: string | null;
      sessionId: string | null;
    },
    sessionId: string
  ): void => {
    const left = held.sessionId;
    if (!left || left === sessionId) {
      return;
    }
    const prior = conversationsOf(tx, instanceId);
    if (prior.some((one) => one.sessionId === left)) {
      return;
    }
    putConversations(tx, instanceId, [
      ...prior,
      {
        sessionId: left,
        harness: held.harness,
        model: held.model,
        accountId: held.accountId,
        endedAt: Date.now(),
        next: null,
      },
    ]);
  };

  /** A machine's rows filed under one of `statuses` whose process `listed` leaves out. */
  const claimingProcesses = (
    machineId: string,
    statuses: NonEmptyReadonlyArray<InstanceStatus>,
    listed: string[]
  ) =>
    db
      .select(wholeColumns)
      .from(instances)
      .where(
        and(
          eq(instances.machineId, machineId),
          eq(instances.machineRemoved, false),
          inArray(instances.status, statuses),
          listed.length > 0 ? notInArray(instances.id, listed) : undefined
        )
      )
      .all();

  /** Sessions whose newest send is read at once by {@link dateStoredSessions}: well inside SQLite's bound on a statement's parameters. */
  const DATED_CHUNK = 500;

  /**
   * Sessions dated in one statement, a turn apart: on the live database a
   * chunk of 500 took up to 670 ms, so 100 keeps each well inside a probe.
   */
  const DATES_WRITTEN_AT_ONCE = 100;

  /** Sessions whose date waits in a later chunk ({@link dateStoredSessions}): a call meanwhile leaves them to it. */
  const dating = new Set<string>();

  /** One chunk of sessions' dates, in one statement. */
  const writeDates = (chunk: { at: number; id: string }[]): void => {
    db.run(
      sql`WITH dated(id, at) AS (VALUES ${sql.join(
        chunk.map((row) => sql`(${row.id}, ${row.at})`),
        sql`, `
      )}) UPDATE instances SET updated_at = (SELECT at FROM dated WHERE dated.id = instances.id) WHERE id IN (SELECT id FROM dated)`
    );
  };

  /** Which of `sessions` sent a keep-alive last ({@link dateStoredSessions}). */
  const newestKeptAlive = (sessions: string[]): Set<string> => {
    // Whether each one's newest send is a keep-alive: its origin alone, read
    // in SQLite, never the whole body (a brief's words, kilobytes each). One
    // pass over each session's sends, grouped: a bare column beside max()
    // is read off the row that holds the max ("all bare columns in the
    // result set take values from an input row which also contains the
    // minimum or maximum", https://sqlite.org/lang_select.html, 2.5 Bare
    // columns in an aggregate query). The newest found by a
    // subquery per send read a session's every send once for each of them:
    // 45 s for the 5,206 sends of one, the hub's thread held all that time
    // through its machine's register (nightly 5224, 2026-10-23).
    const keptAlive = new Set<string>();
    for (const ids of chunksOf(sessions, DATED_CHUNK)) {
      for (const send of db
        .select({
          instanceId: sentMessages.instanceId,
          kind: sentMessages.originKind,
          name: sentMessages.originName,
          newest: sql<number>`max(${sentMessages.acceptedAt})`,
        })
        .from(sentMessages)
        .where(inArray(sentMessages.instanceId, ids))
        .groupBy(sentMessages.instanceId)
        .all()) {
        if (
          send.instanceId &&
          send.kind === "system" &&
          send.name === "keepalive"
        ) {
          keptAlive.add(send.instanceId);
        }
      }
    }
    return keptAlive;
  };

  /** `chunks` of dates written a turn apart, then `written` told ({@link dateStoredSessions}). */
  const writeDatesLater = (
    machineId: string,
    chunks: { at: number; id: string }[][],
    written?: () => void
  ): void => {
    if (chunks.length === 0) {
      return;
    }
    for (const chunk of chunks) {
      for (const row of chunk) {
        dating.add(row.id);
      }
    }
    const later = async () => {
      for (const chunk of chunks) {
        await nextTurn();
        try {
          // The transcript's mtime includes maintenance; it is not real
          // activity. Read here, a chunk's sessions at a time: all of a
          // machine's at once read 36,000 sends' bodies and held its
          // register 130 ms (a copy of the live database, 2026-10-24).
          const keptAlive = newestKeptAlive(chunk.map((row) => row.id));
          const dates = chunk.filter((row) => !keptAlive.has(row.id));
          if (dates.length > 0) {
            writeDates(dates);
          }
        } finally {
          for (const row of chunk) {
            dating.delete(row.id);
          }
        }
      }
      written?.();
    };
    later().catch((error: unknown) =>
      console.warn(
        `[hub] dating ${machineId}'s stored sessions stopped: ${error instanceof Error ? error.message : String(error)}; the next register dates them again`
      )
    );
  };

  const dateStoredSessions = (
    machineId: string,
    liveIds: string[],
    resumableAt?: Record<string, number>,
    written?: () => void
  ): number => {
    if (!resumableAt) {
      return 0;
    }
    const dated = db
      .select({
        id: instances.id,
        sessionId: instances.sessionId,
        updatedAt: instances.updatedAt,
      })
      .from(instances)
      .where(
        and(
          eq(instances.machineId, machineId),
          // Not the live ones: a running session's own frames are fresher than
          // any file the catalog looked at.
          eq(instances.machineRemoved, false),
          liveIds.length > 0 ? notInArray(instances.id, liveIds) : undefined,
          isNotNull(instances.sessionId)
        )
      )
      .all();
    // Only a row whose time the catalog moves is read further: its newest
    // send, a chunk's at a time as the chunk is written. Each row's newest send was read on its
    // own, moved or not: a statement prepared and run per session, 314 ms
    // for a machine's 3,024 at every register and heartbeat, the hub's
    // thread held all that time (hub-restart-load, 2026-10-23).
    const moving = dated.flatMap((row) => {
      const at = row.sessionId ? resumableAt[row.sessionId] : undefined;
      return at === undefined || at === row.updatedAt.getTime()
        ? []
        : [{ id: row.id, at }];
    });
    if (moving.length === 0) {
      return 0;
    }
    // Each chunk's rows in one statement, each a turn of the loop after the
    // last, so the hub answers between them and the register that asked
    // waits on none: 4,277 rows whose times all moved held the thread 0.9 s
    // in one go on a copy of the live database (2026-10-24).
    const chunks: (typeof moving)[] = [];
    for (let from = 0; from < moving.length; from += DATES_WRITTEN_AT_ONCE) {
      const chunk = moving
        .slice(from, from + DATES_WRITTEN_AT_ONCE)
        .filter((row) => !dating.has(row.id));
      if (chunk.length > 0) {
        chunks.push(chunk);
      }
    }
    writeDatesLater(machineId, chunks, written);
    return moving.length;
  };

  return {
    dateStoredSessions,
    // A confirmed end whose process its machine turns out to hold: owed again,
    // and stopping again until the machine confirms it.
    clearEndConfirmation: (id) => {
      db.update(instances)
        .set({
          endConfirmedAt: null,
          status: sql`CASE WHEN ${instances.status} = 'discarded' THEN 'discarded' ELSE 'stopping' END`,
        })
        .where(and(eq(instances.id, id), isNotNull(instances.endIntent)))
        .run();
    },
    instanceCommands: (id) =>
      db
        .select({ commands: instanceTooling.commands })
        .from(instanceTooling)
        .where(eq(instanceTooling.instanceId, id))
        .get()?.commands,
    instanceTooling: (id) =>
      db
        .select({ tooling: instanceTooling.tooling })
        .from(instanceTooling)
        .innerJoin(instances, eq(instances.id, instanceTooling.instanceId))
        .where(and(eq(instanceTooling.instanceId, id), keptInstances()))
        .get()?.tooling,
    endIntentOf: (id) => endIntentOf.get({ id })?.endIntent,
    ownedInstance: (id, machineId) =>
      machineId === undefined
        ? ownedById.get({ id })
        : ownedOnMachine.get({ id, machineId }),
    hiddenSession: (id) =>
      !!db
        .select({ id: instances.id })
        .from(instances)
        .where(
          and(
            or(eq(instances.id, id), eq(instances.sessionId, id)),
            or(
              eq(instances.machineRemoved, true),
              and(
                isNotNull(instances.endIntent),
                ne(instances.endIntent, "stop")
              )
            )
          )
        )
        .get(),
    recordScratchWorktree: (id, scratchWorktree, dir) =>
      db.transaction((tx) => {
        const row = tx
          .update(instances)
          .set({ scratchWorktree, cwd: dir })
          .where(eq(instances.id, id))
          .returning({ machineId: instances.machineId })
          .get();
        if (row) {
          tx.delete(workspaces)
            .where(leftAt(row.machineId, scratchWorktree.path))
            .run();
        }
      }),
    recordWorkplace: (id, workplace) => {
      db.update(instances)
        .set({ workplace })
        .where(and(eq(instances.id, id), isNull(instances.workplace)))
        .run();
    },
    noteLaunched: (id, workplace) =>
      db.transaction((tx) => {
        const first =
          tx
            .select({ launched: instances.launched })
            .from(instances)
            .where(eq(instances.id, id))
            .get()?.launched === false;
        tx.update(instances)
          .set({
            launched: true,
            ...(first && workplace
              ? {
                  workplace: sql`COALESCE(${instances.workplace}, ${JSON.stringify(workplace)})`,
                }
              : {}),
          })
          .where(eq(instances.id, id))
          .run();
        return first;
      }),
    guestsIn: (machineId, { folders, workspace }) => {
      const idsOf = (where: SQL | undefined): string[] =>
        db
          .select({ id: instances.id })
          .from(instances)
          .where(where)
          .all()
          .map(({ id }) => id);
      // Asked apart, each off an index of its own: as one question SQLite
      // read every session of the machine.
      const [first, ...others] = [
        ...(workspace === undefined
          ? []
          : idsOf(
              and(
                isNotNull(instances.workplace),
                sql`${instances.workplace} ->> '$.workspace.id' = ${workspace}`
              )
            )),
        ...folders.flatMap((folder) =>
          idsOf(
            and(
              eq(instances.machineId, machineId),
              // "0" comes after "/": all in it, and what is named between.
              sql`${instances.cwd} >= ${folder}`,
              sql`${instances.cwd} < ${`${folder}0`}`,
              or(
                sql`${instances.cwd} = ${folder}`,
                sql`${instances.cwd} > ${`${folder}/`}`
              ),
              sql`${ownFolder("path")} IS NOT ${folder}`
            )
          )
        ),
      ];
      if (first === undefined) {
        return [];
      }
      return db
        .select(publicColumns)
        .from(instances)
        .where(
          and(
            inArray(instances.id, [first, ...others]),
            eq(instances.machineId, machineId),
            isNull(instances.continuedInto),
            ne(instances.kind, "summariser"),
            keptInstances(),
            workspace === undefined
              ? undefined
              : sql`NOT EXISTS (SELECT 1 FROM ${workItems} WHERE ${workItems.workspaceId} = ${workspace} AND (${workItems.id} = ${instances.workItemId} OR ${workItems.instanceId} = ${instances.id}))`
          )
        )
        .orderBy(desc(instances.createdAt))
        .all()
        .map(asListed);
    },
    neverLaunched: (id) => {
      const row = db
        .select({
          launched: instances.launched,
          sessionId: instances.sessionId,
        })
        .from(instances)
        .where(eq(instances.id, id))
        .get();
      return !!row && !(row.launched ?? row.sessionId !== null);
    },
    noteAwaits: (id, place) => {
      db.update(instances)
        .set(place === "folder" ? { folderGone: true } : { storeAway: true })
        .where(eq(instances.id, id))
        .run();
    },
    waitsForPlace: (id) => {
      const row = db
        .select({
          folderGone: instances.folderGone,
          storeAway: instances.storeAway,
        })
        .from(instances)
        .where(and(eq(instances.id, id), eq(instances.status, "error")))
        .get();
      if (row?.folderGone) {
        return "folder";
      }
      return row?.storeAway ? "store" : undefined;
    },
    awaitingPlaces: () =>
      db
        .select({
          cwd: instances.cwd,
          folderGone: instances.folderGone,
          harness: instances.harness,
          id: instances.id,
          machineId: instances.machineId,
          own: instances.scratchWorktree,
        })
        .from(instances)
        .where(
          and(
            or(eq(instances.folderGone, true), eq(instances.storeAway, true)),
            eq(instances.status, "error"),
            eq(instances.machineRemoved, false),
            isNull(instances.endIntent)
          )
        )
        .all()
        .map(({ folderGone, own, ...row }): AwaitingPlace =>
          folderGone
            ? {
                ...row,
                folder: own?.root ?? row.cwd,
                own: own !== null,
                waits: "folder",
              }
            : { ...row, waits: "store" }
        ),
    workplaceOf: (id) =>
      db
        .select({ workplace: instances.workplace })
        .from(instances)
        .where(eq(instances.id, id))
        .get()?.workplace ?? undefined,
    noteEndFailure: (id, error) => {
      const row = db.select().from(instances).where(eq(instances.id, id)).get();
      if (!row?.endIntent) {
        return;
      }
      db.update(instances)
        .set({
          lastError: error,
          lastErrorKind: null,
          endReason: error,
          endAttempts: row.endAttempts + 1,
          // From 30 s, doubling to 5 min. Owed until done: the person asked
          // for it, and is told once it keeps failing (session-lifecycle.ts).
          endRetryAt: new Date(
            Date.now() +
              backoffWait(
                { firstMs: 30_000, mostMs: 300_000 },
                row.endAttempts + 1
              )
          ),
        })
        .where(eq(instances.id, id))
        .run();
    },
    deleteAgain: (machineId) => {
      db.update(instances)
        .set({ endRetryAt: null })
        .where(
          and(
            eq(instances.machineId, machineId),
            eq(instances.endIntent, "delete-transcript")
          )
        )
        .run();
    },
    settleRemovedSession: (id, present) =>
      db.transaction((tx) => {
        const row = tx
          .select()
          .from(instances)
          .where(eq(instances.id, id))
          .get();
        if (!row?.machineRemoved) {
          return;
        }
        if (present) {
          tx.update(instances)
            .set({ machineRemoved: false })
            .where(eq(instances.id, id))
            .run();
        } else {
          dropInstances(tx, [id]);
        }
      }),
    restoreRemovedSessions: (machineId, held, complete) =>
      db.transaction((tx) => {
        const removed = tx
          .select()
          .from(instances)
          .where(
            and(
              eq(instances.machineId, machineId),
              eq(instances.machineRemoved, true)
            )
          )
          .all();
        const present = new Set(held);
        for (const row of removed) {
          if (present.has(row.id)) {
            tx.update(instances)
              .set({ machineRemoved: false })
              .where(eq(instances.id, row.id))
              .run();
          } else if (complete && traitsOf(row.harness).listsAllConversations) {
            dropInstances(tx, [row.id]);
          }
        }
      }),
    projectMayRun: (projectId) =>
      db
        .select(ownedColumns)
        .from(instances)
        .where(
          and(
            eq(instances.projectId, projectId),
            eq(instances.machineRemoved, false),
            or(
              and(
                isNotNull(instances.endIntent),
                isNull(instances.endConfirmedAt),
                ne(instances.status, "discarded")
              ),
              and(
                isNull(instances.endIntent),
                inArray(instances.status, [
                  "starting",
                  "running",
                  "unknown",
                  "sleeping",
                ])
              )
            )
          )
        )
        .all(),
    projectOwnership: (projectId) =>
      db
        .select(ownedColumns)
        .from(instances)
        .where(eq(instances.projectId, projectId))
        .all(),
    sessionOwnership: (machineId) =>
      db
        .select(ownedColumns)
        .from(instances)
        .where(
          machineId === undefined
            ? undefined
            : eq(instances.machineId, machineId)
        )
        .all(),
    sessionIdsOn: (machineId) =>
      db
        .select({ id: instances.id })
        .from(instances)
        .where(eq(instances.machineId, machineId))
        .all()
        .map((row) => row.id),
    endedIdsOn: (machineId) =>
      db
        .select({ id: instances.id })
        .from(instances)
        .where(
          and(
            eq(instances.machineId, machineId),
            inArray(instances.status, ["stopped", "discarded"]),
            isNotNull(instances.endIntent),
            isNotNull(instances.endConfirmedAt)
          )
        )
        .all()
        .map((row) => row.id),
    ownedByIds: (machineId, ids) => {
      const named = [...new Set(ids)];
      return isReadonlyArrayNonEmpty(named)
        ? db
            .select(ownedColumns)
            .from(instances)
            .where(
              and(
                eq(instances.machineId, machineId),
                inArray(instances.id, named)
              )
            )
            .all()
        : [];
    },
    removedOn: (machineId) =>
      db
        .select(ownedColumns)
        .from(instances)
        .where(
          and(
            eq(instances.machineId, machineId),
            eq(instances.machineRemoved, true)
          )
        )
        .all(),
    // Found by ids first, each kind by its own index (migration 0448:
    // `instances_ends_owed`, `instances_removed`, `instances_machine_status`),
    // so a heartbeat reads the rows it reconciles and no other of its
    // machine's, then read whole by id.
    ownedToReconcile: (machineId, named) => {
      const ids = new Set<string>(named);
      // An end still owed, or a transcript's delete still to finish.
      for (const { id } of db
        .select({ id: instances.id })
        .from(instances)
        .where(
          and(
            eq(instances.machineId, machineId),
            isNotNull(instances.endIntent),
            or(
              isNull(instances.endConfirmedAt),
              eq(instances.endIntent, "delete-transcript")
            )
          )
        )
        .all()) {
        ids.add(id);
      }
      // A removed opencode session, which the reconcile recovers.
      if (isReadonlyArrayNonEmpty(SERVER_HARNESSES)) {
        for (const { id } of db
          .select({ id: instances.id })
          .from(instances)
          .where(
            and(
              eq(instances.machineId, machineId),
              eq(instances.machineRemoved, true),
              inArray(instances.harness, SERVER_HARNESSES)
            )
          )
          .all()) {
          ids.add(id);
        }
      }
      // What an opencode stop names as claimed, besides `named`.
      for (const { id } of db
        .select({ id: instances.id })
        .from(instances)
        .where(
          and(
            inArray(instances.status, ["running", "starting"]),
            eq(instances.machineId, machineId)
          )
        )
        .all()) {
        ids.add(id);
      }
      const found = [...ids];
      return isReadonlyArrayNonEmpty(found)
        ? db
            .select(ownedColumns)
            .from(instances)
            .where(
              and(
                inArray(instances.id, found),
                // By key: the machine tested on each row found, its index
                // left out (SQLite's unary `+`), which with no statistics
                // the planner took and read every row of the machine.
                sql`+${instances.machineId} = ${machineId}`
              )
            )
            .all()
        : [];
    },
    endInstance: (id, intent) =>
      db.transaction(
        // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: precedence and never-started confirmation share the persist-first transaction
        (tx) => {
          const row = tx
            .select()
            .from(instances)
            .where(eq(instances.id, id))
            .get();
          if (!row) {
            return;
          }
          const next =
            row.endIntent && END_PRIORITY[row.endIntent] > END_PRIORITY[intent]
              ? row.endIntent
              : intent;
          const neverStarted =
            traitsOf(row.harness).startsWithoutConversation &&
            !row.sessionId &&
            !row.scratchWorktree &&
            next !== "discard";
          let confirmedAt = row.endIntent === next ? row.endConfirmedAt : null;
          // An end asked again has not been refused yet.
          let endReason = confirmedAt ? row.endReason : null;
          if (neverStarted) {
            confirmedAt = new Date();
            endReason = "never started";
          }
          // The one place an end's status is filed: `stopping` until its
          // machine confirms the process gone ({@link confirmInstanceEnd}),
          // which files it `stopped` or `discarded`.
          let status: Extract<
            InstanceStatus,
            "discarded" | "stopped" | "stopping"
          > = "stopping";
          if (row.status === "discarded") {
            status = "discarded";
          } else if (confirmedAt) {
            status = "stopped";
          }
          const ended = tx
            .update(instances)
            .set({
              endIntent: next,
              endConfirmedAt: confirmedAt,
              endReason,
              endRetryAt: null,
              endAttempts: 0,
              // Ended, it starts no more, however long its machine is away.
              ...NO_START,
              // A start that waited said that the session goes on by itself:
              // with the wait, its words go.
              ...(row.lastErrorKind === "not-written"
                ? { lastError: null, lastErrorKind: null }
                : {}),
              keepAliveEnabled: false,
              keepAliveTurn: null,
              keepAliveStopped: null,
              status,
              updatedAt: new Date(),
            })
            .where(eq(instances.id, id))
            .returning()
            .get();
          if (status !== "stopping") {
            revokeIdentities(tx, [id]);
          }
          // A session that ends directs nothing: what it did is the person's.
          freeControlled(tx, [id]);
          if (neverStarted && next === "delete") {
            dropInstances(tx, [id]);
          }
          return ended;
        }
      ),
    noteStopRefused: (id, reason) => {
      db.update(instances)
        .set({
          endReason: reason,
          endAttempts: sql`${instances.endAttempts} + 1`,
        })
        .where(
          and(
            eq(instances.id, id),
            isNotNull(instances.endIntent),
            isNull(instances.endConfirmedAt)
          )
        )
        .run();
    },
    confirmInstanceEnd: (id, reason) =>
      db.transaction((tx) => {
        const row = tx
          .select()
          .from(instances)
          .where(eq(instances.id, id))
          .get();
        if (!row?.endIntent) {
          return;
        }
        tx.update(instances)
          .set({
            endConfirmedAt: new Date(),
            // The tries of its stop; a transcript's deletion counts its own.
            endAttempts: 0,
            ...(reason ? { endReason: reason } : {}),
            status: row.endIntent === "discard" ? "discarded" : "stopped",
          })
          .where(eq(instances.id, id))
          .run();
        // Its process is gone: what it held grants nothing from here.
        revokeIdentities(tx, [id]);
        if (row.endIntent !== "stop") {
          leaveOwnFolder(tx, row);
        }
        if (row.endIntent === "delete") {
          dropInstances(tx, [id]);
        }
      }),
    finishTranscriptDelete: (id) =>
      db.transaction((tx) => {
        const row = tx
          .select()
          .from(instances)
          .where(eq(instances.id, id))
          .get();
        if (row?.endIntent === "delete-transcript" && row.endConfirmedAt) {
          dropInstances(tx, [id]);
        }
      }),
    updateKeepAlive: (id, patch) => {
      db.update(instances)
        .set({
          ...patch,
          ...(patch.keepAliveEnabled === true
            ? {
                keepAliveEnabled: sql`CASE WHEN ${instances.status} IN ('stopping', 'stopped', 'discarded', 'error') THEN 0 ELSE 1 END`,
              }
            : {}),
        })
        .where(eq(instances.id, id))
        .run();
    },
    listBoardInstances: () =>
      db
        .select(boardColumns)
        .from(instances)
        .where(listedInstances())
        .all()
        .map(asListed),
    openInstance: ({
      id,
      machineId,
      cwd,
      sessionId,
      harness,
      origin,
      projectId,
      parentInstanceId,
      parentToolUseId,
      title,
      kind,
      permissionMode,
      model,
      hubModel,
      mayStart,
      workItemId,
      role,
      delegateType,
      clean = false,
      startingSet,
      skills = [],
      bootstrap,
      accountId,
      namedAccount,
      forkedFrom,
      forkStart,
      keepTurn = false,
      // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: opens (or reuses) the one live row for a conversation across every optional field a spawn can carry — see the "one conversation, one live row" invariant below.
    }) => {
      const now = new Date();
      const existing = db
        .select()
        .from(instances)
        .where(eq(instances.id, id))
        .get();
      if (existing && existing.machineId !== machineId) {
        throw new Error(
          `Instance ${id} belongs to machine ${existing.machineId}, not ${machineId}.`
        );
      }
      if (existing?.machineRemoved) {
        throw new Error(
          `Instance ${id} is awaiting its removed machine's complete custody reading.`
        );
      }
      if (existing?.endIntent && existing.endIntent !== "stop") {
        throw new Error(
          `Instance ${id} is being deleted and cannot be reopened.`
        );
      }
      // Same refusal as noteInstanceSession below: a spawn whose resume key is
      // the instance id itself carries confusion, not identity. Treat it as
      // absent so the row is born session-less instead of self-pointing.
      const cleanSessionId =
        sessionId && sessionId !== id ? sessionId : undefined;

      // One conversation, one live row.
      //
      // A session already being answered by a live process must not get a
      // second one: two rows in the rail for the same chat, two processes
      // writing one transcript, and a reader who cannot tell which is which.
      if (cleanSessionId) {
        const live = db
          .select()
          .from(instances)
          .where(
            and(
              eq(instances.sessionId, cleanSessionId),
              ne(instances.id, id),
              inArray(instances.status, ["running", "starting"])
            )
          )
          .get();
        if (live) {
          return;
        }
      }
      // A row opened with no list is a session nobody delegated work to
      // (core `SpawnPayload.mayStart`), which may start any; one that runs a
      // work item, or a continuation's summariser, never chose any and
      // starts none (migration 0397 reads a row from before it the same).
      const opened =
        mayStart ?? (workItemId || kind === "summariser" ? [] : [ANY_TYPE]);
      // Its first spawn: no row yet, or one held for a move and never spawned.
      const first = !existing || existing.spawnedAt === null;
      db.insert(instances)
        .values({
          id,
          machineId,
          cwd,
          sessionId: cleanSessionId,
          harness,
          origin,
          projectId,
          parentInstanceId,
          parentToolUseId,
          title,
          ...(title ? { titleSource: "agent" as const } : {}),
          kind,
          permissionMode,
          model,
          hubModel: hubModel === true,
          workItemId,
          role,
          delegateType: delegateType?.name,
          delegateTypeProject: delegateType?.projectId,
          clean,
          accountId,
          namedAccount,
          forkedFrom,
          // A fresh conversation has spent nothing; a resumed one's spend so
          // far is unknown until its first result says it.
          modelUsageSeen: cleanSessionId ? null : {},
          // `starting`, not `running` — this row is written when a spawn is
          // *issued*, and issuing a spawn is not evidence that a process exists.
          // Writing `running` here is the original sin behind the 178-vs-42
          // gap: every spawn the hub ever sent, including the fire-and-forget
          // restores at register, minted a row asserting a live process that
          // nothing had confirmed and nothing would ever re-check. Promotion to
          // `running` comes from the daemon's own word — its heartbeat listing
          // the id, or the session's `init` frame — and from nowhere else.
          status: "starting",
          launched: false,
          createdAt: now,
          updatedAt: now,
          spawnedAt: now,
        })
        .onConflictDoUpdate({
          target: instances.id,
          // No `cwd`: a row keeps the directory it was launched in, and every
          // spawn of it is sent there (`launchDirOf`).
          set: {
            kind,
            permissionMode,
            ...(model ? { model } : {}),
            ...(hubModel === undefined ? {} : { hubModel }),
            // A session keeps the account it started on: its transcript and
            // its prompt cache are that account's.
            ...(accountId
              ? {
                  accountId: sql`COALESCE(${instances.accountId}, ${accountId})`,
                }
              : {}),
            ...(namedAccount
              ? {
                  namedAccount: sql`COALESCE(${instances.namedAccount}, ${namedAccount})`,
                }
              : {}),
            // A fork stays the fork of the session it branched from.
            ...(forkedFrom
              ? {
                  forkedFrom: sql`COALESCE(${instances.forkedFrom}, ${forkedFrom})`,
                }
              : {}),
            // `updatedAt` deliberately absent: a restore or relaunch re-issues
            // an existing session, so its last-activity time is whatever it
            // already was; stamping it here dated every restored session to the
            // daemon reconnect instant.
            status: "starting",
            folderGone: false,
            storeAway: false,
            spawnedAt: now,
            ...(keepTurn ? {} : { turnOpenAt: null }),
            // The start this opens it for takes the place of any before it.
            ...NO_START,
            endIntent: null,
            endConfirmedAt: null,
            endReason: null,
            endRetryAt: null,
            endAttempts: 0,
            lastError: null,
            lastErrorKind: null,
            ...(cleanSessionId ? { sessionId: cleanSessionId } : {}),
            // A start with no conversation to resume begins one from nothing.
            ...(cleanSessionId ? {} : { modelUsageSeen: {} }),
            harness,
            // One project per session, written as it first opened: a later
            // start of the row gives it one only while it has none.
            ...(projectId
              ? {
                  projectId: sql`COALESCE(${instances.projectId}, ${projectId})`,
                }
              : {}),
            ...(parentInstanceId ? { parentInstanceId } : {}),
            ...(parentToolUseId ? { parentToolUseId } : {}),
            // A re-issued spawn's title never replaces the owner's name.
            ...(title
              ? {
                  title: sql`CASE WHEN ${instances.titleSource} = 'owner' THEN ${instances.title} ELSE ${title} END`,
                  titleSource: sql`CASE WHEN ${instances.titleSource} = 'owner' THEN 'owner' ELSE 'agent' END`,
                }
              : {}),
          },
        })
        .run();
      // Its lists: both written by its first spawn; what it may start
      // again whenever a start says it (a leaf's empty list included),
      // its set never after. Until they are, the row's flags read narrow.
      db.transaction((tx) => {
        if (first) {
          putMayStart(tx, id, opened);
          putStartingSet(tx, id, startingSet);
          if (skills.length > 0) {
            tx.insert(instanceLaunchSkills)
              .values(
                skills.map((name, position) => ({
                  instanceId: id,
                  position,
                  name,
                }))
              )
              .onConflictDoNothing()
              .run();
          }
          if (bootstrap) {
            tx.insert(instanceLaunchClone)
              .values({ instanceId: id, ...bootstrap })
              .onConflictDoNothing()
              .run();
          }
          if (forkStart) {
            tx.insert(instanceForkStart)
              .values({ instanceId: id, ...forkStart })
              .onConflictDoNothing()
              .run();
          }
        } else if (mayStart !== undefined) {
          putMayStart(tx, id, mayStart);
        }
      });
    },
    holdMovingInstance: ({
      id,
      machineId,
      cwd,
      projectId,
      harness,
      model,
      permissionMode,
      title,
      derivedTitle,
      at,
    }) =>
      db
        .insert(instances)
        .values({
          id,
          machineId,
          cwd,
          projectId,
          harness,
          model,
          permissionMode,
          title,
          ...(title ? { titleSource: "agent" as const } : {}),
          derivedTitle,
          kind: "mainline",
          status: "moving",
          launched: false,
          createdAt: at,
          updatedAt: at,
        })
        .onConflictDoNothing({ target: instances.id })
        .returning({ id: instances.id })
        .all().length > 0,
    settleMovingInstance: (id, status, lastError) =>
      db
        .update(instances)
        .set({ status, lastError: lastError ?? null, lastErrorKind: null })
        .where(
          and(
            eq(instances.id, id),
            isNull(instances.spawnedAt),
            inArray(instances.status, ["moving", "error"]),
            ne(instances.status, status)
          )
        )
        .returning({ id: instances.id })
        .all().length > 0,
    dropMovingInstance: (id) =>
      db.transaction((tx) => {
        const held = tx
          .select({ id: instances.id })
          .from(instances)
          .where(
            and(
              eq(instances.id, id),
              isNull(instances.spawnedAt),
              inArray(instances.status, ["moving", "error"])
            )
          )
          .get();
        if (held) {
          dropInstances(tx, [id]);
        }
        return held !== undefined;
      }),
    nameInstance: (id, title, by) => {
      const visible = db
        .select({ id: instances.id })
        .from(instances)
        .where(and(eq(instances.id, id), keptInstances()))
        .get();
      if (!visible) {
        return;
      }
      // `updatedAt` deliberately untouched, as with `noteDerivedTitle`:
      // naming a row is not the session moving.
      const [named] = db
        .update(instances)
        .set({ title, titleSource: by })
        .where(
          by === "owner"
            ? eq(instances.id, id)
            : and(
                eq(instances.id, id),
                or(
                  isNull(instances.titleSource),
                  ne(instances.titleSource, "owner")
                )
              )
        )
        .returning(publicColumns)
        .all();
      if (named) {
        return { named: true, row: named };
      }
      const row = db
        .select(publicColumns)
        .from(instances)
        .where(
          and(
            eq(instances.id, id),
            or(isNull(instances.endIntent), eq(instances.endIntent, "stop"))
          )
        )
        .get();
      return row ? { named: false, row } : undefined;
    },
    noteDerivedTitle: (id, derivedTitle) => {
      if (!derivedTitle) {
        return false;
      }
      // `updatedAt` deliberately untouched: naming a row is not the session
      // moving, and the listings age rows out on that column.
      const written = db
        .update(instances)
        .set({ derivedTitle })
        .where(
          and(
            eq(instances.id, id),
            isNull(instances.title),
            isNull(instances.derivedTitle)
          )
        )
        .returning({ id: instances.id })
        .all();
      return written.length > 0;
    },
    // `updatedAt` untouched, as wherever the hub files a process as gone: the
    // session did nothing, and that column says when it last did.
    sleepInstance: (id) =>
      db
        .update(instances)
        .set({ status: "sleeping", lastError: null, lastErrorKind: null })
        .where(
          and(
            eq(instances.id, id),
            isNotNull(instances.sessionId),
            inArray(instances.status, ["running", "starting", "unknown"])
          )
        )
        .returning({ id: instances.id })
        .all().length > 0,
    touchInstanceActivity: (id) => {
      db.update(instances)
        .set({ updatedAt: new Date() })
        .where(eq(instances.id, id))
        .run();
    },
    failInstance: (id, error, kind) => {
      // A spin-off that was thrown away stays thrown away: its teardown can
      // fail long after the session did, and it is not coming back as a row.
      db.update(instances)
        .set({
          status: "error",
          lastError: error,
          lastErrorKind: kind ?? null,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(instances.id, id),
            ne(instances.status, "discarded"),
            isNull(instances.endIntent)
          )
        )
        .run();
      db.update(instances)
        .set({ lastError: error, lastErrorKind: kind ?? null })
        .where(
          and(
            eq(instances.id, id),
            eq(instances.endIntent, "stop"),
            isNotNull(instances.endConfirmedAt),
            kind === "not-written"
              ? undefined
              : eq(instances.lastErrorKind, "not-written")
          )
        )
        .run();
    },
    // Bookkeeping, never the session moving: `updatedAt` stays (it is
    // activity, `touchInstanceActivity`, or a status change). Stamped here, a
    // sign-in that carried every session to an account read sessions asleep
    // for weeks as "active 1m ago", and kept stopped ones listed a day more.
    setPersonStopped: (id, at) => {
      db.update(instances)
        .set({ personStoppedAt: at })
        .where(eq(instances.id, id))
        .run();
    },
    personStopped: (id) => {
      const at = db
        .select({ at: instances.personStoppedAt })
        .from(instances)
        .where(eq(instances.id, id))
        .get()?.at;
      return at !== null && at !== undefined;
    },
    turnOpen: (id) => {
      const row = db
        .select({
          turnOpenAt: instances.turnOpenAt,
          spawnedAt: instances.spawnedAt,
        })
        .from(instances)
        .where(eq(instances.id, id))
        .get();
      return (
        !!row &&
        row.turnOpenAt !== null &&
        row.turnOpenAt >= Number(row.spawnedAt ?? 0)
      );
    },
    sourceOfOwnFolder: (machineId, path) => {
      const top = sql`${ownFolder("path")}`;
      const own = db
        .select({ folder: instances.scratchWorktree })
        .from(instances)
        .where(
          and(
            eq(instances.machineId, machineId),
            isNotNull(instances.scratchWorktree),
            or(
              sql`${top} = ${path}`,
              sql`substr(${path}, 1, length(${top}) + 1) = ${top} || '/'`
            )
          )
        )
        .get()?.folder;
      if (!own) {
        return;
      }
      const { dir, from, path: under, root } = own;
      return from && (path === dir || path.startsWith(`${dir}/`))
        ? `${from}${path.slice(dir.length)}`
        : `${root}${path.slice(under.length)}`;
    },
    ownFolderOf: (id) =>
      db
        .select({ folder: instances.scratchWorktree })
        .from(instances)
        .where(eq(instances.id, id))
        .get()?.folder ?? undefined,
    repointOwnFolders: (machineId, from, to) => {
      const moved = (path: string): string =>
        path === from || path.startsWith(from.endsWith("/") ? from : `${from}/`)
          ? `${to}${path.slice(from.length)}`
          : path;
      for (const { id, folder } of db
        .select({ id: instances.id, folder: instances.scratchWorktree })
        .from(instances)
        .where(
          and(
            eq(instances.machineId, machineId),
            isNotNull(instances.scratchWorktree)
          )
        )
        .all()) {
        const repository = folder && repositoryOf(folder);
        if (folder && repository && moved(repository) !== repository) {
          db.update(instances)
            .set({ scratchWorktree: movedOwnFolder(folder, moved) })
            .where(eq(instances.id, id))
            .run();
        }
      }
      // Those deleted sessions left behind point there too.
      for (const { id, repoRoot } of db
        .select({ id: workspaces.id, repoRoot: workspaces.repoRoot })
        .from(workspaces)
        .where(
          and(
            eq(workspaces.machineId, machineId),
            isNotNull(workspaces.sessionName)
          )
        )
        .all()) {
        const there = moved(repoRoot);
        if (there !== repoRoot && isMachinePath(there)) {
          db.update(workspaces)
            .set({ repoRoot: there })
            .where(eq(workspaces.id, id))
            .run();
        }
      }
    },
    moveInstanceFolder: (id, machineId, cwd, ownFolderThere) => {
      db.update(instances)
        .set({
          machineId,
          cwd,
          launchDir: "known",
          // What one machine read says nothing of a folder on another, which
          // reads it as the session first starts there.
          workplace: sql`CASE WHEN ${instances.machineId} = ${machineId} THEN ${instances.workplace} END`,
          ...(ownFolderThere ? { scratchWorktree: ownFolderThere } : {}),
        })
        .where(eq(instances.id, id))
        .run();
    },
    repointSessions: (projectId, machineId, from, to) => {
      const inside = from.endsWith("/") ? from : `${from}/`;
      return db
        .update(instances)
        .set({
          cwd: sql`${to} || substr(${instances.cwd}, ${from.length + 1})`,
        })
        .where(
          and(
            eq(instances.projectId, projectId),
            eq(instances.machineId, machineId),
            or(
              sql`${instances.cwd} = ${from}`,
              sql`substr(${instances.cwd}, 1, ${inside.length}) = ${inside}`
            )
          )
        )
        .returning({ id: instances.id })
        .all()
        .map((row) => row.id);
    },
    patchInstance: (id, patch) =>
      db
        .update(instances)
        .set(patch)
        .where(eq(instances.id, id))
        .returning(publicColumns)
        .get(),
    instanceIdOf: (id) =>
      db
        .select({ instanceId: instanceAliases.instanceId })
        .from(instanceAliases)
        .where(eq(instanceAliases.id, id))
        .get()?.instanceId ?? id,
    formerIds: () =>
      Object.fromEntries(
        db
          .select({ id: instanceAliases.id, now: instanceAliases.instanceId })
          .from(instanceAliases)
          .all()
          .map((row) => [row.id, row.now])
      ),
    wentOnAs: (id) => wentOn(sql`SELECT ${id}`).filter((one) => one !== id),
    formersOn: (machineId) => {
      const here = sql`SELECT id FROM ${instances} WHERE machine_id = ${machineId}`;
      return db
        .all<{ id: string }>(sql`${withFormers(here)} EXCEPT ${here}`)
        .map((row) => row.id);
    },
    priorConversations: (instanceId) => conversationsOf(db, instanceId),
    lineAnchorsOf: (instanceId) =>
      new Map(
        db
          .select({ lineId: lineAnchors.lineId, after: lineAnchors.after })
          .from(lineAnchors)
          .where(eq(lineAnchors.instanceId, instanceId))
          .all()
          .map((row) => [row.lineId, row.after])
      ),
    anchorLine: (instanceId, lineId, after) => {
      db.insert(lineAnchors)
        .values({ instanceId, lineId, after: [...after] })
        .onConflictDoUpdate({
          target: [lineAnchors.instanceId, lineAnchors.lineId],
          set: { after: [...after] },
        })
        .run();
    },
    unanchorLine: (instanceId, lineId) => {
      db.delete(lineAnchors)
        .where(
          and(
            eq(lineAnchors.instanceId, instanceId),
            eq(lineAnchors.lineId, lineId)
          )
        )
        .run();
    },
    carryOwn: (from, to) =>
      db.transaction((tx) => {
        const started = tx
          .update(instances)
          .set({ parentInstanceId: to })
          .where(
            and(
              eq(instances.parentInstanceId, from),
              isNull(instances.workItemId),
              inArray(instances.status, [
                "moving",
                "starting",
                "running",
                "sleeping",
              ])
            )
          )
          .returning({ id: instances.id })
          .all()
          .map((row) => row.id);
        // The columns a fold moves of an artifact (owned-rows.ts), those and
        // no others: the keys are held to them by the type.
        const carriedByColumn = {
          instance_id: () =>
            tx
              .update(artifacts)
              .set({ instanceId: to })
              .where(eq(artifacts.instanceId, from))
              .returning({ id: artifacts.id })
              .all(),
          made_by: () =>
            tx
              .update(artifacts)
              .set({ madeBy: to })
              .where(eq(artifacts.madeBy, from))
              .returning({ id: artifacts.id })
              .all(),
        } satisfies Record<
          FoldMoved<typeof artifacts>["_"]["name"],
          () => { id: string }[]
        >;
        const carriedIds = new Set(
          Object.values(carriedByColumn).flatMap((carry) =>
            carry().map((row) => row.id)
          )
        );
        const carriedArtifacts = carriedIds.size;
        if (carriedArtifacts > 0) {
          artifactsWritten([...carriedIds]);
        }
        return {
          artifacts: carriedArtifacts,
          started,
        };
      }),
    splitContinuations: () => {
      const live = and(
        isNull(instances.endIntent),
        notInArray(instances.status, ["stopped", "discarded", "error"])
      );
      const running = new Set(
        db
          .select({ id: instances.id })
          .from(instances)
          .where(live)
          .all()
          .map((row) => row.id)
      );
      const folded = new Set(
        db
          .select({ id: instanceAliases.id })
          .from(instanceAliases)
          .all()
          .map((row) => row.id)
      );
      const lines = new Map<string, string[]>();
      for (const event of db
        .select({ id: limitEvents.id, instanceId: limitEvents.instanceId })
        .from(limitEvents)
        .where(eq(limitEvents.kind, "continued"))
        .all()) {
        if (running.has(event.instanceId)) {
          lines.set(event.instanceId, [
            ...(lines.get(event.instanceId) ?? []),
            event.id,
          ]);
        }
      }
      return [...lines].flatMap(([targetId, ids]) => {
        const named = new Set(
          conversationsOf(db, targetId).flatMap((one) =>
            one.next ? [one.next] : []
          )
        );
        if (ids.every((id) => named.has(id))) {
          return [];
        }
        const [first] = db
          .select({ body: sentMessageBodies.body })
          .from(sentMessages)
          .innerJoin(
            sentMessageBodies,
            eq(sentMessageBodies.uuid, sentMessages.uuid)
          )
          .where(eq(sentMessages.instanceId, targetId))
          .orderBy(asc(sentMessages.acceptedAt))
          .limit(1)
          .all();
        const origin = first?.body?.origin;
        const sourceId =
          origin?.kind === "peer" ? origin.fromSession : undefined;
        return sourceId &&
          sourceId !== targetId &&
          running.has(sourceId) &&
          !folded.has(sourceId)
          ? [{ sourceId, targetId }]
          : [];
      });
    },
    markSeen: (instanceIds, at) =>
      isReadonlyArrayNonEmpty(instanceIds)
        ? db
            .update(instances)
            .set({ seenAt: at })
            .where(inArray(instances.id, instanceIds))
            .returning()
            .all()
        : [],
    markDone: (instanceIds, at) => {
      if (isReadonlyArrayNonEmpty(instanceIds)) {
        db.update(instances)
          .set({ doneAt: at })
          .where(inArray(instances.id, instanceIds))
          .run();
      }
    },
    noteWrote: (id, at) =>
      db
        .update(instances)
        .set({ wroteAt: at })
        .where(eq(instances.id, id))
        .returning({ id: instances.id })
        .all().length > 0,
    // `updatedAt` deliberately untouched: a reading is not the session moving.
    noteInstanceEffort: (id, effort) =>
      db
        .update(instances)
        .set({ effort })
        .where(
          and(
            eq(instances.id, id),
            or(isNull(instances.effort), ne(instances.effort, effort))
          )
        )
        .returning({ id: instances.id })
        .all().length > 0,
    // `updatedAt` untouched for the same reason: a choice is not the session moving.
    chooseEffort: (id, effort) => {
      db.update(instances)
        .set({ chosenEffort: effort })
        .where(eq(instances.id, id))
        .run();
    },
    noteInstanceSession: (
      id,
      sessionId,
      cwd,
      tooling,
      commands,
      placeAt = (machineId: string, folder: string) =>
        projectHoldingOf(db, machineId, folder)
    ) => {
      // A harness key naming the row itself is confusion, never identity: hub
      // ids are hub-minted, harness sids are harness-minted, and the two only
      // meet when a caller echoed the instance id back as the session key
      // (dashboard fallback reads do exactly this — see SessionPane's
      // readHistory). Storing it poisons the row permanently: every later
      // restore re-addresses the bogus key. Refuse it loudly and keep whatever
      // the row already had.
      if (sessionId === id) {
        console.warn(
          `[hub] refused self session_id for ${id}: a harness session is never its own instance`
        );
        return;
      }
      // Naming its conversation is liveness, not the session doing something.
      // The directory is taken from the first `init` only — the spawn's own
      // directory as the machine resolved it (`~` expanded). Every later `init`
      // carries wherever the CLI has since `cd`'d to, which is not where the
      // session lives.
      db.transaction((tx) => {
        const before = tx
          .select({
            sessionId: instances.sessionId,
            projectId: instances.projectId,
            machineId: instances.machineId,
            parentInstanceId: instances.parentInstanceId,
            harness: instances.harness,
            model: instances.model,
            accountId: instances.accountId,
            unwritten: unwrittenColumn,
          })
          .from(instances)
          .where(eq(instances.id, id))
          .get();
        // A row its start found no project for, and whose folder only its
        // machine could resolve (a `~` start), is placed by that folder now:
        // the place holding it most closely, once. A session under a parent
        // keeps its parent's, none included.
        const placed =
          cwd &&
          before &&
          before.sessionId === null &&
          before.projectId === null &&
          before.parentInstanceId === null
            ? placeAt(before.machineId, cwd)
            : undefined;
        // One nobody wrote in was never stored: nothing of it to read.
        if (before && !before.unwritten) {
          keepReplacedConversation(tx, id, before, sessionId);
        }
        tx.update(instances)
          .set({
            sessionId,
            ...(cwd
              ? {
                  cwd: sql`CASE WHEN ${instances.sessionId} IS NULL THEN ${cwd} ELSE ${instances.cwd} END`,
                }
              : {}),
            ...(placed
              ? {
                  projectId: sql`COALESCE(${instances.projectId}, ${placed})`,
                }
              : {}),
          })
          .where(eq(instances.id, id))
          .run();
        // A fork that names its conversation has one of its own.
        tx.delete(instanceForkStart)
          .where(eq(instanceForkStart.instanceId, id))
          .run();
        if (before) {
          keepReported(tx, id, tooling, commands);
        }
      });
    },
    launchSkillsOf: (id) =>
      db
        .select({ name: instanceLaunchSkills.name })
        .from(instanceLaunchSkills)
        .where(eq(instanceLaunchSkills.instanceId, id))
        .orderBy(asc(instanceLaunchSkills.position))
        .all()
        .map(({ name }) => name),
    launchCloneOf: (id) =>
      db
        .select({
          repo: instanceLaunchClone.repo,
          baseDir: instanceLaunchClone.baseDir,
        })
        .from(instanceLaunchClone)
        .where(eq(instanceLaunchClone.instanceId, id))
        .get(),
    launchDirOf: (id) => {
      const row = db
        .select({ cwd: instances.cwd, launchDir: instances.launchDir })
        .from(instances)
        .where(eq(instances.id, id))
        .get();
      if (!row) {
        return;
      }
      return row.launchDir === "unknown" ? { unknown: true } : { cwd: row.cwd };
    },
    unreadLaunchDirs: (machineId) =>
      db
        .select({
          id: instances.id,
          sessionId: instances.sessionId,
          harness: instances.harness,
        })
        .from(instances)
        .where(
          and(
            eq(instances.machineId, machineId),
            eq(instances.launchDir, "unread"),
            isNotNull(instances.sessionId)
          )
        )
        .all()
        .flatMap((row) =>
          row.sessionId ? [{ ...row, sessionId: row.sessionId }] : []
        ),
    settleLaunchDir: (id, cwd) => {
      db.update(instances)
        .set(cwd ? { launchDir: "known", cwd } : { launchDir: "unknown" })
        .where(eq(instances.id, id))
        .run();
    },
    // The daemon went away: its sessions may or may not still be alive out there.
    // `updatedAt` deliberately untouched: the hub losing the daemon socket is
    // not the session doing anything.
    oweSpawn: (id, envelope, at) => {
      db.update(instances)
        .set({ owedSpawn: envelope, owedAt: at, startSentAt: null })
        .where(eq(instances.id, id))
        .run();
    },
    startWent: (id, envelope, at) => {
      db.update(instances)
        .set({ owedSpawn: envelope, startSentAt: at })
        .where(eq(instances.id, id))
        .run();
    },
    startGoesAgain: (id) => {
      db.update(instances)
        .set({ startSentAt: null })
        .where(eq(instances.id, id))
        .run();
    },
    startStands: (id) =>
      db
        .select({ id: instances.id })
        .from(instances)
        .where(and(eq(instances.id, id), isNotNull(instances.owedSpawn)))
        .get() !== undefined,
    owesSpawn: (id) =>
      db
        .select({ id: instances.id })
        .from(instances)
        .where(
          and(
            eq(instances.id, id),
            isNotNull(instances.owedSpawn),
            isNull(instances.startSentAt)
          )
        )
        .get() !== undefined,
    owedSpawns: (machineId) =>
      db
        .select({
          id: instances.id,
          envelope: instances.owedSpawn,
          sentAt: instances.startSentAt,
        })
        .from(instances)
        .where(
          and(
            eq(instances.machineId, machineId),
            isNotNull(instances.owedSpawn)
          )
        )
        .orderBy(asc(instances.owedAt), asc(instances.id))
        .all()
        .flatMap(({ id, envelope, sentAt }) => {
          // The column keeps any verb, as it always took one: one kept
          // under another is no start the hub wrote.
          if (envelope?.verb !== "spawn") {
            return [];
          }
          const { verb, ...kept } = envelope;
          return [{ id, envelope: { ...kept, verb }, sent: sentAt !== null }];
        }),
    takeOwedSpawn: (id) =>
      db
        .update(instances)
        .set(NO_START)
        .where(and(eq(instances.id, id), isNotNull(instances.owedSpawn)))
        .returning({ id: instances.id })
        .all().length > 0,
    conversationsBack: (machineId, sessionIds) => {
      if (!isReadonlyArrayNonEmpty(sessionIds)) {
        return [];
      }
      // Found by the conversations' own ids, never off the thousands of rows
      // a machine has in `error`: a few are named at each write of a transcript.
      const on = [
        ...db
          .select({ id: instances.id })
          .from(instances)
          .where(inArray(instances.sessionId, sessionIds))
          .all(),
        // A fork with none of its own yet, whose origin's was gone.
        ...db
          .select({ id: instances.id })
          .from(instanceForkStart)
          .innerJoin(instances, eq(instances.id, instanceForkStart.instanceId))
          .where(
            and(
              inArray(instanceForkStart.sessionKey, sessionIds),
              isNull(instances.sessionId)
            )
          )
          .all(),
      ].map((row) => row.id);
      return isReadonlyArrayNonEmpty(on)
        ? db
            .update(instances)
            .set({ status: "sleeping", lastError: null, lastErrorKind: null })
            .where(
              and(
                inArray(instances.id, on),
                eq(instances.machineId, machineId),
                eq(instances.status, "error"),
                eq(instances.lastErrorKind, "conversation-gone")
              )
            )
            .returning({ id: instances.id })
            .all()
            .map((row) => row.id)
        : [];
    },
    conversationsGone: (machineId, sessionIds) =>
      isReadonlyArrayNonEmpty(sessionIds)
        ? db
            .update(instances)
            .set({
              status: "error",
              lastError: CONVERSATION_GONE,
              lastErrorKind: "conversation-gone",
            })
            .where(
              and(
                eq(instances.machineId, machineId),
                eq(instances.machineRemoved, false),
                eq(instances.harness, CLAUDE.kind),
                inArray(instances.status, ["sleeping", "error"]),
                isNull(instances.endIntent),
                isNull(instances.owedSpawn),
                or(
                  isNull(instances.lastErrorKind),
                  ne(instances.lastErrorKind, "conversation-gone")
                ),
                not(unwrittenColumn),
                inArray(instances.sessionId, sessionIds)
              )
            )
            .returning({ id: instances.id })
            .all()
            .map((row) => row.id)
        : [],
    reconcileInstances: (machineId, liveIds) => {
      db.update(instances)
        .set({ status: "unknown" })
        .where(
          and(
            eq(instances.machineId, machineId),
            // A start that stands is not a process that went away.
            isNull(instances.owedSpawn),
            inArray(instances.status, ["running", "starting"]),
            liveIds.length > 0 ? notInArray(instances.id, liveIds) : undefined
          )
        )
        .run();
    },
    // The daemon is back and authoritative: a session it no longer carries has
    // no process any more, and is settled so it stays on the board instead of
    // ghosting. Whether its conversation is still there no listing says
    // (kept-conversations.ts): one that is not says so as it starts.
    settleInstances: (machineId, liveIds, heldIds, resumableAt) => {
      // First, the ones it *does* carry. A dropped socket marks every session on
      // the machine `unknown` (see `reconcileInstances`), because from the hub's
      // side a daemon that vanished tells you nothing about the processes it
      // left behind. But the daemon coming back and naming them is exactly the
      // answer that was missing, and without this nothing ever undoes the
      // demotion: one hub restart moved every live session on a machine into
      // "not running" permanently, where the rail files it under history.
      if (isReadonlyArrayNonEmpty(liveIds)) {
        // `updatedAt` deliberately untouched, same rule as `sweepBootStatuses`
        // below: the hub learning that a row it had misfiled is alive is the
        // hub correcting itself, not the session doing anything. Stamping it
        // here dated every live session on the machine to the register.
        db.update(instances)
          .set(promotedTo("running"))
          .where(
            and(
              eq(instances.machineId, machineId),
              // Every state a live process can be wrongly filed under — a
              // demotion while the machine was unreachable, a spawn never
              // confirmed, a nap the daemon has since woken from. Not
              // `stopped`/`discarded`: those are decisions, and a daemon still
              // holding a process the operator asked to end is a bug to fix on
              // the daemon, not a status to overwrite here.
              inArray(instances.status, MISFILED_LIVE),
              inArray(instances.id, liveIds)
            )
          )
          .run();
      }

      const orphans = claimingProcesses(
        machineId,
        ["running", "starting", "unknown"],
        liveIds
      );

      const held = new Set(heldIds);
      for (const row of orphans) {
        // Whether its process runs is not known: neither is how it stands.
        if (!heldIds) {
          continue;
        }
        // Its process outlived the daemon that let go of it, and the attach
        // the caller sends next is how it comes back (`restore`). A process
        // is no nap: filed asleep, the asks its attach replays were refused
        // at admission, and its CLI waited on a question nobody was shown.
        // Any other is asleep, not broken: a red row for a restart nobody
        // needed to hear about made a real failure indistinguishable from a
        // nap. It carries no `lastError` because nothing went wrong.
        db.update(instances)
          .set(
            held.has(row.id)
              ? promotedTo("starting")
              : { status: "sleeping", lastError: null, lastErrorKind: null }
          )
          .where(eq(instances.id, row.id))
          .run();
      }

      // Last, the truth about when each of these sessions actually moved.
      dateStoredSessions(machineId, liveIds, resumableAt);

      return orphans;
    },
    // Every 15 seconds, the machine says what it is actually carrying. This is
    // the only place `running` is minted from evidence rather than intent.
    reconcileHeartbeat: (machineId, liveIds, heldIds) => {
      const promoted = isReadonlyArrayNonEmpty(liveIds)
        ? db
            .update(instances)
            // `updatedAt` untouched for the same reason the status filter
            // below omits `running`: a promotion is the hub agreeing with the
            // beat, not the session moving. It used to be stamped here, which
            // dated every session the beat corrected to the beat itself.
            .set(promotedTo("running"))
            .where(
              and(
                // Found by the ids the beat names: `+` keeps SQLite off
                // the machine's and the status's indexes (sqlite.org/
                // optoverview.html, "The unary + operator"), by which it
                // walked every session the machine ever stopped, 7 ms a beat.
                sql`+${instances.machineId} = ${machineId}`,
                eq(instances.machineRemoved, false),
                inArray(instances.id, liveIds),
                // Note the omission of `running`: a row already at `running`
                // that the beat lists has not moved, and writing it anyway
                // would touch it every 15s, erasing the one column that says
                // when a session last did something.
                inArray(sql`+${instances.status}`, MISFILED_LIVE)
              )
            )
            .returning({ id: instances.id })
            .all()
            .map((row) => row.id)
        : [];

      // The beat's silence, which is the half that was missing. A row claiming a
      // process the machine neither lists nor holds, attached or still being
      // attached, has no process; the only question left is whether the
      // conversation outlived it.
      // A `starting` row whose start is on its way or kept is in `heldIds`:
      // its start settles it (launches.ts `launchGoes`), never a beat that
      // was read before it arrived.
      const gone = heldIds
        ? claimingProcesses(
            machineId,
            ["running", "starting", "unknown"],
            [...new Set([...liveIds, ...heldIds])]
          )
        : [];

      // `updatedAt` deliberately absent: the hub concluding that a process
      // vanished is not the session doing anything. One that never named a
      // conversation comes back fresh under its id (core `relaunchOf`), as
      // `settleInstances` files it: asleep, nothing lost.
      for (const row of gone) {
        db.update(instances)
          .set({ status: "sleeping", lastError: null, lastErrorKind: null })
          .where(eq(instances.id, row.id))
          .run();
      }
      return { promoted, settled: gone };
    },
    // A process coming up is liveness, not the session doing something.
    markInstanceLive: (id) =>
      db
        .update(instances)
        .set(promotedTo("running"))
        .where(
          and(eq(instances.id, id), inArray(instances.status, MISFILED_LIVE))
        )
        .returning({ id: instances.id })
        .all().length > 0,
    markInstanceAttaching: (id) =>
      db
        .update(instances)
        .set(promotedTo("starting"))
        .where(
          and(
            eq(instances.id, id),
            inArray(instances.status, ["unknown", "sleeping", "error"])
          )
        )
        .returning({ id: instances.id })
        .all().length > 0,
    settleUnavailableRecovery: (id) => {
      const row = db.select().from(instances).where(eq(instances.id, id)).get();
      if (!row || (row.status !== "starting" && row.status !== "unknown")) {
        return false;
      }
      // Resumed on its conversation, or fresh when it never named one.
      db.update(instances)
        .set({ status: "sleeping", lastError: null, lastErrorKind: null })
        .where(eq(instances.id, id))
        .run();
      return true;
    },
    // `updatedAt` is deliberately untouched by both halves: reclassifying a row
    // is the hub admitting what it does not know, not the session doing
    // anything, and `updatedAt` is what the restore horizon reads to tell a
    // session that stopped a minute ago from one that stopped last Tuesday.
    // Stamping it here would make every row on the machine look freshly alive.
    sweepBootStatuses: () =>
      db
        .update(instances)
        .set({ status: "unknown" })
        .where(
          and(
            isNull(instances.owedSpawn),
            inArray(instances.status, ["running", "starting"])
          )
        )
        .returning({ id: instances.id })
        .all().length,
    // A discarded spin-off is gone for good, and a row that has not moved in a
    // day is history no rail has a use for — a running one stays whatever its
    // age, and so does a sleeping one: it is a conversation the fleet can pick
    // back up, and the tab strip's SSR load has to find it or the session it
    // opens reads "no messages yet". `sleeping` used to survive the cut by
    // having its `updatedAt` touched on every register instead, which kept it
    // listed at the price of every age in the rail reading the same.
    listInstances: () =>
      db
        .select(publicColumns)
        .from(instances)
        .where(listedInstances())
        .all()
        .map(asListed),
    listInstancesOn: (machineId) =>
      db
        .select(publicColumns)
        .from(instances)
        .where(and(eq(instances.machineId, machineId), listedInstances()))
        .all()
        .map(asListed),
    instancesOnAccount: (accountId) =>
      db
        .select(publicColumns)
        .from(instances)
        .where(and(eq(instances.accountId, accountId), keptInstances()))
        .all()
        .map(asListed),
    listedInstancesByIds: (ids) =>
      isReadonlyArrayNonEmpty(ids)
        ? db
            .select(publicColumns)
            .from(instances)
            .where(and(listedInstances(), inArray(instances.id, ids)))
            .all()
            .map(asListed)
        : [],
    listedBoardInstancesByIds: (ids) =>
      isReadonlyArrayNonEmpty(ids)
        ? db
            .select(boardColumns)
            .from(instances)
            .where(and(listedInstances(), inArray(instances.id, ids)))
            .all()
            .map(asListed)
        : [],
    boardAncestors: (ids) =>
      isReadonlyArrayNonEmpty(ids)
        ? db
            .select(boardColumns)
            .from(instances)
            .where(and(inArray(instances.id, ids), keptInstances()))
            .all()
            .map(asListed)
        : [],
    takeBoardChanges: () => {
      const seen = new Map<string, BoardChange>();
      for (const change of takeChanges.all()) {
        seen.set(`${change.kind} ${change.id}`, change);
      }
      return [...seen.values()];
    },
    listedChildCount: (parentInstanceId) =>
      db
        .select({ n: sql<number>`count(*)` })
        .from(instances)
        .where(
          and(
            listedInstances(),
            eq(instances.parentInstanceId, parentInstanceId)
          )
        )
        .get()?.n ?? 0,
    liveMainlineFolders: () =>
      db
        .select({
          id: instances.id,
          machineId: instances.machineId,
          cwd: instances.cwd,
        })
        .from(instances)
        .where(
          and(
            listedInstances(),
            eq(instances.kind, "mainline"),
            isNull(instances.parentInstanceId),
            inArray(instances.status, ["running", "starting", "sleeping"])
          )
        )
        .all(),
    liveInstancesOn: (machineId) =>
      db
        .select(publicColumns)
        .from(instances)
        .where(
          and(
            listedInstances(),
            eq(instances.machineId, machineId),
            inArray(instances.status, ["running", "starting"])
          )
        )
        .all()
        .map(asListed),
    claudeConversationsOn: (machineId) =>
      isReadonlyArrayNonEmpty(ACCOUNT_DIR_HARNESSES)
        ? db
            .select({
              id: instances.id,
              sessionId: sql<string>`${instances.sessionId}`,
              accountId: instances.accountId,
            })
            .from(instances)
            .where(
              and(
                listedOn(machineId),
                inArray(instances.harness, ACCOUNT_DIR_HARNESSES),
                isNotNull(instances.sessionId)
              )
            )
            .all()
        : [],
    runningAccountIds: () =>
      db
        .selectDistinct({ accountId: sql<string>`${instances.accountId}` })
        .from(instances)
        .where(
          and(
            eq(instances.status, "running"),
            isNotNull(instances.accountId),
            keptInstances()
          )
        )
        .all()
        .map((row) => row.accountId),
    childrenOf: (parentIds) =>
      isReadonlyArrayNonEmpty(parentIds)
        ? db
            .select({
              continuedInto: instances.continuedInto,
              parentInstanceId: sql<string>`${instances.parentInstanceId}`,
              status: instances.status,
            })
            .from(instances)
            .where(
              and(
                inArray(instances.parentInstanceId, parentIds),
                listedInstances()
              )
            )
            .all()
        : [],
    liveOnAccounts: (accountIds) =>
      isReadonlyArrayNonEmpty(accountIds)
        ? db
            .select(publicColumns)
            .from(instances)
            .where(
              and(
                inArray(instances.status, ["running", "starting"]),
                inArray(instances.accountId, accountIds),
                listedInstances()
              )
            )
            .all()
            .map(asListed)
        : [],
    runningInstancesOf: (harness) =>
      db
        .select(publicColumns)
        .from(instances)
        .where(
          and(
            listedInstances(),
            eq(instances.status, "running"),
            eq(instances.harness, harness)
          )
        )
        .all()
        .map(asListed),
    keepAliveInstances: () =>
      db
        .select(publicColumns)
        .from(instances)
        .where(and(listedInstances(), eq(instances.keepAliveEnabled, true)))
        .all()
        .map(asListed),
    getInstancesByIds: (ids) => {
      if (!isReadonlyArrayNonEmpty(ids)) {
        return [];
      }
      if (ids.length === 1) {
        return keptById.all({ id: ids[0] });
      }
      return db
        .select(publicColumns)
        .from(instances)
        .where(and(inArray(instances.id, ids), keptInstances()))
        .all();
    },
    instanceBySessionId: (sessionId) =>
      db
        .select(publicColumns)
        .from(instances)
        .where(and(eq(instances.sessionId, sessionId), keptInstances()))
        .limit(1)
        .all()[0],
    unnamedSessions: (machineId) =>
      db
        .select(publicColumns)
        .from(instances)
        .where(
          and(
            eq(instances.machineId, machineId),
            ne(instances.status, "discarded"),
            isNull(instances.title),
            isNull(instances.derivedTitle),
            isNotNull(instances.sessionId),
            or(isNull(instances.endIntent), eq(instances.endIntent, "stop"))
          )
        )
        .all(),
    setInstancesProject: (ids, projectId) => {
      if (isReadonlyArrayNonEmpty(ids)) {
        // Bookkeeping, never the sessions moving: `updatedAt` stays, as in
        // `patchInstance`, or a project made for an old folder read every
        // session in it as active now.
        db.update(instances)
          .set({ projectId })
          .where(inArray(instances.id, ids))
          .run();
      }
    },
  };
};
