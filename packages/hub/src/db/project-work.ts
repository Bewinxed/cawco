/**
 * What a project deleted for good leaves outside its own rows (project-delete.ts):
 * the sessions started from it and the workspaces its work items and its
 * places' stages were cut in, read so each can be removed on its machine,
 * then the work items and workspace rows themselves dropped once their
 * clones are gone. Its own rows go as a forget takes them (forget.ts).
 */

import type { MachinePath } from "@cawco/core/machine-path";
import type { WaitWitness } from "@cawco/core/task-views";
import type { PickedPlace } from "@cawco/core/work-place";
import type {
  FolderRemake,
  WorkspaceCut,
} from "@cawco/core/workspace/controls";
import {
  and,
  asc,
  desc,
  eq,
  exists,
  getTableColumns,
  gte,
  isNotNull,
  isNull,
  ne,
  notExists,
  or,
  sql,
} from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { isReadonlyArrayNonEmpty } from "effect/Array";
import type { DbCore } from "./core";
import { idStarts } from "./id-starts";
import { inArray } from "./in-array";
import { keepChanges } from "./item-changes";
import { runsOnWork } from "./runs-on-work";
import {
  instances,
  queuedTaskStarts,
  queuedWorkItemGlobs,
  queuedWorkItems,
  sessionPlanSteps,
  workItemGlobs,
  workItemLandings,
  workItemOutputs,
  workItems,
  workItemTexts,
  workItemWaits,
  workspaceCreates,
  workspaces,
} from "./schema";
import type {
  ItemBlock,
  QueuedRequest,
  WorkLanding,
  WorkspaceState,
} from "./stored-types";
import { isTaskAttempt } from "./task-attempts";

/** A session of the project, as its removal needs it. */
export interface HeldSession {
  /** Whether it was asked to end already (a stop, a delete), and how. */
  endIntent: string | null;
  id: string;
  machineId: string;
}

/** A workspace of the project, as its removal needs it. */
export interface HeldWorkspace {
  /** The folders on its machine that hold what it needs to come back, or what was let go of with it (schema.ts `workspaces.carry`, `headCarry`). */
  carries: string[];
  /** A host-scope delegate's: no clone of its own. */
  host: boolean;
  id: string;
  machineId: string;
  path: string;
  state: WorkspaceState;
}

export interface ProjectWorkDb {
  /** The project's work items, and each of `workspaceIds` no other work item names, gone. */
  readonly drop: (projectId: string, workspaceIds: readonly string[]) => void;
  /**
   * The sessions whose `project_id` is the project's, with `formerly`
   * (sessions a forget unlinked, still unlinked), and the workspaces its
   * work items or its places' stages (`placeIds`) were cut in.
   */
  readonly held: (
    projectId: string,
    placeIds: readonly string[],
    formerly: readonly string[]
  ) => { sessions: HeldSession[]; workspaces: HeldWorkspace[] };
}

export const projectWorkDb = (db: BunSQLiteDatabase): ProjectWorkDb => ({
  held: (projectId, placeIds, formerly) => {
    const sessions = db
      .select({
        id: instances.id,
        machineId: instances.machineId,
        endIntent: instances.endIntent,
      })
      .from(instances)
      .where(
        or(
          eq(instances.projectId, projectId),
          isReadonlyArrayNonEmpty(formerly)
            ? and(inArray(instances.id, formerly), isNull(instances.projectId))
            : undefined
        )
      )
      .all();
    const items = db
      .select({ id: workItems.workspaceId })
      .from(workItems)
      .where(eq(workItems.projectId, projectId));
    const rows = db
      .select()
      .from(workspaces)
      .where(
        or(
          inArray(workspaces.id, items),
          placeIds.length > 0
            ? inArray(workspaces.stageFor, [...placeIds])
            : undefined
        )
      )
      .all();
    return {
      sessions,
      workspaces: rows.map((row) => ({
        carries: [
          ...new Set(
            [row.carry, row.headCarry, row.putAway?.carry].filter(
              (carry) => typeof carry === "string"
            )
          ),
        ],
        host: row.host,
        id: row.id,
        machineId: row.machineId,
        path: row.path,
        state: row.state,
      })),
    };
  },
  drop: (projectId, workspaceIds) => {
    db.transaction((tx) => {
      tx.delete(workItems).where(eq(workItems.projectId, projectId)).run();
      if (workspaceIds.length > 0) {
        tx.delete(workspaces)
          .where(
            and(
              inArray(workspaces.id, [...workspaceIds]),
              notExists(
                tx
                  .select({ one: sql`1` })
                  .from(workItems)
                  .where(eq(workItems.workspaceId, workspaces.id))
              )
            )
          )
          .run();
      }
    });
  },
});

export type WorkItemRow = typeof workItems.$inferSelect;

/**
 * A work item's long words (schema.ts `workItemTexts`): its brief, report,
 * summary and group digest, read by key apart from its row.
 */
export type WorkItemTexts = Omit<
  typeof workItemTexts.$inferSelect,
  "workItemId"
>;

/** What an item that has no row of words reads as: none of its words kept. */
const NO_TEXTS: WorkItemTexts = {
  brief: "",
  result: null,
  summary: null,
  digest: null,
  handedIn: null,
  cameTo: null,
};

/**
 * Whether an item is blocked ({@link itemBlockOf}): by a block that reads,
 * or by one that did not read as blocks became columns (schema.ts
 * `workItems.blockedUnread`), which holds it blocked all the same.
 */
export const isBlocked = (
  item: Pick<WorkItemRow, "blockedKind" | "blockedUnread">
): boolean => item.blockedKind !== null || item.blockedUnread !== null;

/** An item's block as its columns hold it; null when it has none that reads. */
export const itemBlockOf = (
  item: Pick<WorkItemRow, "blockedKind" | "blockedName" | "blockedSince">
): ItemBlock | null =>
  item.blockedKind !== null &&
  item.blockedName !== null &&
  item.blockedSince !== null
    ? {
        kind: item.blockedKind,
        name: item.blockedName,
        since: item.blockedSince.getTime(),
      }
    : null;

/**
 * Where a retired workspace's clone was as it went, as its columns hold it
 * (core `WorkspaceCut`); null when it has none that reads: never said, or
 * kept as not read (`headUnread`), or a folder workspace's, which was on no
 * commit ({@link remakeOf}).
 */
export const headOf = (
  workspace: Pick<WorkspaceRow, "headBranch" | "headCarry" | "headCommit">
): WorkspaceCut | null =>
  workspace.headBranch !== null && workspace.headCommit
    ? {
        branch: workspace.headBranch,
        commit: workspace.headCommit,
        ...(workspace.headCarry === null ? {} : { carry: workspace.headCarry }),
      }
    : null;

/** What a retired folder workspace is made again with, as its columns hold it: its carry, on no commit. Null when it has none. */
export const remakeOf = ({
  headCarry,
  headCommit,
}: Pick<WorkspaceRow, "headCarry" | "headCommit">): FolderRemake | null =>
  headCarry !== null && !headCommit ? { carry: headCarry } : null;

/** Where a workspace is made again as its columns hold it ({@link headOf}, {@link remakeOf}), a head kept as not read replaced. */
export const headColumns = (head: WorkspaceCut | FolderRemake | null) => ({
  headBranch: head && "commit" in head ? head.branch : null,
  headCommit: head && "commit" in head ? head.commit : null,
  headCarry: head?.carry ?? null,
  headUnread: null,
});

/**
 * Whether any of an item's work landed: its landing recorded the commit
 * pushed, or its landing is there and did not read as landings became
 * columns (schema.ts `workItems.landedUnread`), which holds it landed so it
 * is never landed again.
 */
export const landedWork = (
  item: Pick<WorkItemRow, "landedSha" | "landedUnread">
): boolean => item.landedSha !== null || item.landedUnread !== null;

/**
 * A change to a work item: its columns; and `landed`, what a landing that
 * pushed something put where, written to its landing's columns, the record
 * it replaces cleared.
 */
export type WorkItemChange = Partial<
  Pick<WorkItemTexts, "cameTo" | "digest" | "handedIn" | "result" | "summary">
> &
  Partial<
    Pick<
      WorkItemRow,
      | "state"
      | "headline"
      | "error"
      | "acceptance"
      | "briefOwed"
      | "endedBlocked"
      | "endedAt"
      | "landingSince"
      | "landingPhase"
      | "landingPush"
      | "blockedKind"
      | "blockedName"
      | "blockedSince"
      | "blockedUnread"
      | "lastTurnAt"
      | "made"
      | "submission"
      | "heldAt"
      | "stoppingAt"
      | "prUrl"
      | "groupReportedAt"
      | "turns"
      | "instanceId"
      | "origin"
      | "stoppedBy"
      | "taskResult"
      | "providerAgainAt"
      | "providerDeadline"
      | "providerSaid"
      | "step"
      | "waitedMs"
      | "waitingSince"
    >
  > & { landed?: WorkLanding };

/**
 * A work item at a task as dispatch and the task reads take it: its row and
 * the cards and pins it was dispatched on ({@link workItemWaits}), in the
 * order kept; what of them did not read is its `waitsUnread`.
 */
export type WorkItemAttempt = WorkItemRow & {
  /** The folder its workspace was cut from, and its machine. */
  placeMachineId: string;
  placePath: string;
  waitedOn: WaitWitness[];
};

/** A landing's columns on its work item, the record it replaces cleared. */
const landedColumns = (landed: WorkLanding) => ({
  landedSha: landed.sha,
  landedOnto: landed.onto,
  landedAt: landed.at === undefined ? null : new Date(landed.at),
  landedUnread: null,
});

/** A landing kept beside the item's earlier ones ({@link workItemLandings}); answers its columns on the item, whose newest it is. */
const keepLanding = (
  tx: Pick<BunSQLiteDatabase, "insert" | "select">,
  itemId: string,
  landed: WorkLanding
) => {
  const last = tx
    .select({ seq: workItemLandings.seq })
    .from(workItemLandings)
    .where(eq(workItemLandings.itemId, itemId))
    .orderBy(desc(workItemLandings.seq))
    .limit(1)
    .get();
  tx.insert(workItemLandings)
    .values({
      itemId,
      seq: (last?.seq ?? 0) + 1,
      sha: landed.sha,
      onto: landed.onto,
      at: new Date(landed.at ?? Date.now()),
    })
    .run();
  return landedColumns(landed);
};

type QueuedTaskStartRow = typeof queuedTaskStarts.$inferSelect;

/**
 * What a queued delegate's row holds of its request in its own columns and
 * rows: the globs it owns, the task it starts, and the ids it stands under
 * (the row's own id, and a session id minted as it was queued).
 */
export interface QueuedPlace {
  owns?: string[];
  queuedAs: { id: string; instanceId: string };
  task?: { id: string; projectId: string };
}

/** A queued delegate's request whole: the call as kept, and what its columns and rows hold of it. */
export type QueuedCall = QueuedRequest & QueuedPlace;

/**
 * A queued delegate as the queue hands it out: its request whole again,
 * the task, session id and globs it stands under put back in it from their
 * columns and rows. Held, `requestUnread` is its request as it was stored,
 * which did not read when the column gained its schema (migration 0405),
 * and `request` is what its columns and rows hold alone: it never starts.
 */
export type QueuedWorkItemRow = Pick<
  typeof queuedWorkItems.$inferSelect,
  "id" | "parentInstanceId" | "queuedAt" | "step" | "title"
> &
  (
    | { request: QueuedCall; requestUnread: null }
    | {
        request: QueuedPlace;
        requestUnread: string;
        /** When its parent was told it is held; null: not yet. */
        heldToldAt: Date | null;
      }
  );

/** Its paths named as {@link MachinePath}, which the API's schema reads as the string it is on the wire. */
export type WorkspaceRow = Omit<
  typeof workspaces.$inferSelect,
  "path" | "repoRoot"
> & { path: MachinePath; repoRoot: MachinePath };

export interface WorkRowsDb {
  /** A machine's active workspaces with a clone: an item there is live, or the hub has not settled it since. Never a host-scope row (schema.ts `workspaces.host`). */
  readonly activeWorkspacesOn: (machineId: string) => WorkspaceRow[];
  /** A machine's archived workspaces at any of `paths`: each one whose clone its machine still has. Never a host-scope row. */
  readonly archivedWorkspacesAt: (
    machineId: string,
    paths: readonly MachinePath[]
  ) => WorkspaceRow[];
  /** Records ownership before sending a create; a restart discards anything still unfiled. */
  readonly beginWorkspaceCreate: (id: string, machineId: string) => void;
  /** The live work items that are blocked ({@link isBlocked}), oldest first. */
  readonly blockedWorkItems: () => WorkItemRow[];
  /**
   * Work item `itemId` moves from session `from` to session `to`, a
   * continuation of it: the item and `to`'s row name each other, and
   * `from`'s row no longer names it.
   */
  readonly carryWorkItem: (itemId: string, from: string, to: string) => void;
  /**
   * The ids of every session any of these started with itself as its
   * `parentInstanceId`, a work item or none (a harness's subagent, OpenCode's
   * `delegate`): delegation-tree.ts `sessionsUnder`.
   */
  readonly childIdsOfParents: (parentInstanceIds: string[]) => string[];
  /** Files a work item as the hub accepted it, the globs it owns, the outputs it declares and the cards and pins it was dispatched on with it in one transaction. */
  readonly createWorkItem: (
    item: typeof workItems.$inferInsert & {
      /** The brief it starts with, kept with its words (schema.ts `workItemTexts`). */
      brief: string;
      outputs?: string[] | null;
      owns?: string[] | null;
      waitedOn?: readonly WaitWitness[] | null;
    }
  ) => WorkItemRow;
  /** Files a workspace whose checkout its machine has just made. */
  readonly createWorkspace: (
    workspace: typeof workspaces.$inferInsert
  ) => WorkspaceRow;
  /**
   * The items a session delegated, oldest first: the live ones, those that
   * ended at or after `endedSince`, and, `onPlan`, every ended one that
   * stands on a step its plan has now.
   */
  readonly delegatedItemsOf: (
    sessionId: string,
    ended: { onPlan: boolean; since: Date }
  ) => WorkItemRow[];
  /** Forgets a task's queued start, if it had one. */
  readonly dropQueuedTaskStart: (projectId: string, taskId: string) => void;
  readonly dropQueuedWorkItem: (id: string) => void;
  readonly finishWorkspaceCreate: (id: string) => void;
  /**
   * The landing gate's clones on `machineId` not archived yet: workspaces a
   * hub before 2026-11-17 cut to run a gate step for another (`checks_for`
   * set), which workspaces.ts `closeGateClones` lets go of.
   */
  readonly gateClonesOn: (machineId: string) => WorkspaceRow[];
  /** A parent's items in one group that no combined report has carried yet, oldest first. */
  readonly groupWorkItems: (
    parentInstanceId: string,
    group: string
  ) => WorkItemRow[];
  /** The active workspaces whose starter was told another session keeps them (schema.ts `workspaces.guestTold`). */
  readonly guestWorkspaces: () => WorkspaceRow[];
  /** Marks when a held queued delegate's parent was told it is held: it is told once. */
  readonly heldToldQueued: (id: string, at: Date) => void;
  /** Every machine's held workspaces (schema.ts `WorkspaceState`), the folders deleted sessions left behind among them, newest first. */
  readonly heldWorkspaces: () => WorkspaceRow[];
  /** A machine's active host-scope workspaces (schema.ts `workspaces.host`): an item there is live, or the hub has not settled it since. */
  readonly hostWorkspacesOn: (machineId: string) => WorkspaceRow[];
  /**
   * The sessions of the work items `parentInstanceIds` delegated, each once:
   * their ids alone, never the items' briefs and reports, which a delegation
   * tree's walk has no use for (3,134 items read whole took 200 ms a walk).
   */
  readonly itemSessionsOfParents: (parentInstanceIds: string[]) => string[];
  /** The work items of the runs the hub started on the work of `sessions` (runs-on-work.ts): their checks' reviewers among them. */
  readonly itemsOnWorkOf: (sessions: readonly string[]) => WorkItemRow[];
  /** Each landing of a work item, oldest first (schema.ts `workItemLandings`). */
  readonly landingsOf: (
    itemId: string
  ) => (typeof workItemLandings.$inferSelect)[];
  /** The work items, live or ended, whose session's `finish_item` turn has not been heard to end (`last_turn_at`). */
  readonly lastTurnWorkItems: () => WorkItemRow[];
  /** The live work items (starting or running) that own files, each with its globs: one join on `work_item_globs`. */
  readonly liveOwningWorkItems: () => {
    globs: string[];
    item: WorkItemRow;
  }[];
  /** Every work item still `starting`/`running`, fleet-wide. */
  readonly liveWorkItems: () => WorkItemRow[];
  /** The work items a session delegated that are still `starting`/`running`. */
  readonly liveWorkItemsOf: (parentInstanceId: string) => WorkItemRow[];
  /** Of {@link liveWorkItems}, those whose workspace is on `machineId`, in one read, oldest first. */
  readonly liveWorkItemsOn: (machineId: string) => WorkItemRow[];
  /** The ids of a machine's workspaces with a clone and a live work item (starting or running), or one of `landing`'s items (the items whose landing runs now). */
  readonly liveWorkspacesOn: (
    machineId: string,
    landing: readonly string[]
  ) => string[];
  /** Stamps a task's attempt as sent back unmet (work_items `unmetAt`): Jev did not show its acceptance criteria met. */
  readonly markAttemptUnmet: (itemId: string) => void;
  /**
   * The work items `parentInstanceId` delegated that own files and are
   * live or reported (`starting`, `running`, `done`), each with its globs,
   * newest first: whose session may already hold a new call's work
   * (work-items.ts `warmOwner`).
   */
  readonly owningWorkItemsOf: (parentInstanceId: string) => {
    globs: string[];
    item: WorkItemRow;
  }[];
  /** The step of its parent's plan a queued delegate stands on (work-items.ts `placeOnSteps`). */
  readonly placeQueued: (id: string, step: string | null) => void;
  /**
   * Every work item that is an attempt at one of the project's tasks, or at
   * task `taskId` alone (an indexed lookup), newest first (dispatch.ts).
   */
  readonly projectAttempts: (
    projectId: string,
    taskId?: string
  ) => WorkItemAttempt[];
  /** Every work item of the project, newest first (handed-inputs.ts names one by its handle). */
  readonly projectWorkItems: (projectId: string) => WorkItemRow[];
  /** Every hook start waiting for a slot in the project, oldest first (dispatch.ts). */
  readonly queuedTaskStarts: (projectId: string) => QueuedTaskStartRow[];
  /** `delegate` calls waiting for files a live item owns, oldest first. */
  readonly queuedWorkItems: () => QueuedWorkItemRow[];
  /** Queues a hook's start, or replaces the one its task already had, a held one included. */
  readonly queueTaskStart: (
    row: Omit<
      QueuedTaskStartRow,
      | "asked"
      | "askedUnread"
      | "placeNeed"
      | "placeRunsOn"
      | "queuedAt"
      | "retry"
      | "why"
    > & {
      asked?: QueuedTaskStartRow["asked"];
      placeNeed?: QueuedTaskStartRow["placeNeed"];
      placeRunsOn?: QueuedTaskStartRow["placeRunsOn"];
      /** When it was first queued, for one queued again as it was; now otherwise. */
      queuedAt?: Date;
      retry?: boolean;
      why?: QueuedTaskStartRow["why"];
    }
  ) => QueuedTaskStartRow;
  readonly queueWorkItem: (row: {
    id: string;
    parentInstanceId: string;
    request: QueuedCall;
    step: string | null;
    title: string;
  }) => QueuedWorkItemRow;
  readonly runningDelegateCounts: () => Map<string, number>;
  /**
   * A workspace's source folder, moved with it (folder-moves.ts): on its own
   * machine, or, for one with no clone left, on the machine the folder went to.
   */
  /** The sessions of {@link WorkRowsDb.itemsOnWorkOf}, each once: their ids alone. */
  readonly sessionsOnWorkOf: (sessions: readonly string[]) => string[];
  readonly setWorkspaceRoot: (
    id: string,
    machineId: string,
    repoRoot: MachinePath
  ) => void;
  /** Everything the attempts at a task landed. */
  readonly taskLandings: (
    projectId: string,
    taskId: string
  ) => { onto: string | null; sha: string }[];
  /** Moves a work item; the hub is its only writer. A landing it says is kept beside those before it, and what a report says it changed as rows (item-changes.ts). */
  readonly updateWorkItem: (
    id: string,
    change: WorkItemChange
  ) => WorkItemRow | undefined;
  /** Records what the workspace's machine says of its boundary, its archive, what it holds, or where its clone's HEAD was when it retired. */
  readonly updateWorkspace: (
    id: string,
    change: Partial<
      Pick<
        WorkspaceRow,
        | "base"
        | "boundaryPid"
        | "branch"
        | "carry"
        | "closingAt"
        | "cutAt"
        | "cutFromCommit"
        | "cutFromLanded"
        | "cutFromWorkspace"
        | "guestTold"
        | "headBranch"
        | "landingHeard"
        | "landingOpen"
        | "mocksCommit"
        | "outputsTold"
        | "headCarry"
        | "headCommit"
        | "headUnread"
        | "heldAt"
        | "holding"
        | "movedUntold"
        | "putAway"
        | "settleToldAt"
        | "state"
        | "tmp"
      >
    >
  ) => WorkspaceRow | undefined;
  readonly workItem: (id: string) => WorkItemRow | undefined;
  /** The newest work item whose landing opened or found the pull request at `url`. */
  readonly workItemByPrUrl: (url: string) => WorkItemRow | undefined;
  /** The globs a work item owns; none when it claims nothing. */
  readonly workItemGlobs: (itemId: string) => string[];
  /** The outputs a work item declared, in the order it declared them; none when it declared none. */
  readonly workItemOutputs: (itemId: string) => string[];
  /** Where each of these work items runs and why there, by its id; one placed for no reason of its own is not in it. */
  readonly workItemPlaces: (ids: string[]) => Map<string, PickedPlace>;
  /** A workspace's items, newest first. */
  readonly workItemsIn: (workspaceId: string) => WorkItemRow[];
  /** The work items an id or its prefix names, as {@link workspacesNamed} reads a workspace's. */
  readonly workItemsNamed: (idOrPrefix: string) => WorkItemRow[];
  /** Every work item any of these sessions delegated, newest first (delegation-tree.ts). */
  readonly workItemsOfParents: (parentInstanceIds: string[]) => WorkItemRow[];
  /** A work item's long words, by its id ({@link WorkItemTexts}); none kept for an id with no row of them. */
  readonly workItemTexts: (id: string) => WorkItemTexts;
  /** The cards and pins a work item was dispatched on, in the order kept; none when it waited on none. */
  readonly workItemWaits: (itemId: string) => WaitWitness[];
  /** Unfiled creates to discard when this machine next registers. */
  readonly workspaceCreatesOn: (
    machineId: string
  ) => (typeof workspaceCreates.$inferSelect)[];
  /**
   * The outputs a workspace's items declared, each once: `left`, those of an
   * item that is not done, and `handedOver`, the others: an item is done
   * only with its outputs in its project's folder.
   */
  readonly workspaceOutputs: (workspaceId: string) => {
    handedOver: string[];
    left: string[];
  };
  /** The workspaces cut `from` workspace `workspaceId` (schema.ts `workspaces.cutFromWorkspace`), in any state. */
  readonly workspacesCutFrom: (workspaceId: string) => WorkspaceRow[];
  /**
   * Every workspace on `machineId` made from `root` or a folder inside it,
   * whatever its state: what a move of that folder rewrites the source of
   * (folder-moves.ts). Never a host-scope row.
   */
  readonly workspacesFrom: (machineId: string, root: string) => WorkspaceRow[];
  /** The workspaces an id names: itself exactly, else every one it prefixes. */
  readonly workspacesNamed: (idOrPrefix: string) => WorkspaceRow[];
}

export const workRowsDb = (core: DbCore): WorkRowsDb => {
  const { db } = core;

  return {
    carryWorkItem: (itemId, from, to) =>
      db.transaction((tx) => {
        tx.update(workItems)
          .set({ instanceId: to })
          .where(eq(workItems.id, itemId))
          .run();
        tx.update(instances)
          .set({ workItemId: itemId })
          .where(eq(instances.id, to))
          .run();
        tx.update(instances)
          .set({ workItemId: null })
          .where(and(eq(instances.id, from), eq(instances.workItemId, itemId)))
          .run();
      }),
    projectAttempts: (projectId, taskId) => {
      const ofTasks = and(
        eq(workItems.projectId, projectId),
        taskId === undefined
          ? isNotNull(workItems.taskId)
          : eq(workItems.taskId, taskId)
      );
      const items = db
        .select({
          ...getTableColumns(workItems),
          placeMachineId: workspaces.machineId,
          placePath: workspaces.repoRoot,
        })
        .from(workItems)
        .innerJoin(workspaces, eq(workspaces.id, workItems.workspaceId))
        .where(and(ofTasks, isTaskAttempt()))
        .orderBy(desc(workItems.createdAt), desc(workItems.id))
        .all();
      const witnesses = new Map<string, WaitWitness[]>();
      for (const { itemId, target, value } of db
        .select({
          itemId: workItemWaits.itemId,
          target: workItemWaits.target,
          value: workItemWaits.value,
        })
        .from(workItemWaits)
        .innerJoin(workItems, eq(workItems.id, workItemWaits.itemId))
        .where(ofTasks)
        .orderBy(sql`${workItemWaits}.rowid`)
        .all()) {
        witnesses.set(itemId, [
          ...(witnesses.get(itemId) ?? []),
          { target, value },
        ]);
      }
      return items.map((item) => ({
        ...item,
        waitedOn: witnesses.get(item.id) ?? [],
      }));
    },
    projectWorkItems: (projectId) =>
      db
        .select()
        .from(workItems)
        .where(eq(workItems.projectId, projectId))
        .orderBy(desc(workItems.createdAt), desc(workItems.id))
        .all(),
    queuedTaskStarts: (projectId) =>
      db
        .select()
        .from(queuedTaskStarts)
        .where(eq(queuedTaskStarts.projectId, projectId))
        .orderBy(asc(queuedTaskStarts.queuedAt), asc(queuedTaskStarts.taskId))
        .all(),
    queueTaskStart: (row) =>
      db
        .insert(queuedTaskStarts)
        .values(row)
        .onConflictDoUpdate({
          target: [queuedTaskStarts.projectId, queuedTaskStarts.taskId],
          set: {
            stage: row.stage,
            parentInstanceId: row.parentInstanceId,
            why: row.why ?? "cap",
            retry: row.retry ?? false,
            origin: row.origin,
            asked: row.asked ?? null,
            askedUnread: null,
            placeNeed: row.placeNeed ?? null,
            placeRunsOn: row.placeRunsOn ?? null,
            queuedAt: row.queuedAt ?? new Date(),
          },
        })
        .returning()
        .get(),
    dropQueuedTaskStart: (projectId, taskId) => {
      db.delete(queuedTaskStarts)
        .where(
          and(
            eq(queuedTaskStarts.projectId, projectId),
            eq(queuedTaskStarts.taskId, taskId)
          )
        )
        .run();
    },
    workItemByPrUrl: (url) =>
      db
        .select()
        .from(workItems)
        .where(eq(workItems.prUrl, url))
        .orderBy(desc(workItems.createdAt))
        .limit(1)
        .get(),
    markAttemptUnmet: (itemId) => {
      db.update(workItems)
        .set({ unmetAt: new Date() })
        .where(eq(workItems.id, itemId))
        .run();
    },
    beginWorkspaceCreate: (id, machineId) => {
      db.insert(workspaceCreates).values({ id, machineId }).run();
    },
    finishWorkspaceCreate: (id) => {
      db.delete(workspaceCreates).where(eq(workspaceCreates.id, id)).run();
    },
    workspaceCreatesOn: (machineId) =>
      db
        .select()
        .from(workspaceCreates)
        .where(eq(workspaceCreates.machineId, machineId))
        .all(),
    createWorkspace: (workspace) =>
      db.transaction((tx) => {
        const row = tx
          .insert(workspaces)
          .values({ cutAt: new Date(), ...workspace })
          .returning()
          .get();
        tx.delete(workspaceCreates)
          .where(eq(workspaceCreates.id, workspace.id))
          .run();
        return row;
      }),
    workspacesNamed: (idOrPrefix) => {
      const exact = db
        .select()
        .from(workspaces)
        .where(eq(workspaces.id, idOrPrefix))
        .all();
      return exact.length
        ? exact
        : db
            .select()
            .from(workspaces)
            .where(idStarts(workspaces.id, idOrPrefix))
            .all();
    },
    workItemsNamed: (idOrPrefix) => {
      const exact = db
        .select()
        .from(workItems)
        .where(eq(workItems.id, idOrPrefix))
        .all();
      return exact.length
        ? exact
        : db
            .select()
            .from(workItems)
            .where(idStarts(workItems.id, idOrPrefix))
            .all();
    },
    createWorkItem: ({ brief, outputs, owns, waitedOn, ...item }) =>
      db.transaction((tx) => {
        const row = tx.insert(workItems).values(item).returning().get();
        tx.insert(workItemTexts).values({ workItemId: row.id, brief }).run();
        const owned = [...new Set(owns ?? [])];
        if (owned.length > 0) {
          tx.insert(workItemGlobs)
            .values(owned.map((glob) => ({ itemId: row.id, glob })))
            .run();
        }
        const declared = [...new Set(outputs ?? [])];
        if (declared.length > 0) {
          tx.insert(workItemOutputs)
            .values(declared.map((path) => ({ itemId: row.id, path })))
            .run();
        }
        if (waitedOn?.length) {
          tx.insert(workItemWaits)
            .values(
              waitedOn.map(({ target, value }) => ({
                itemId: row.id,
                target,
                value,
              }))
            )
            .onConflictDoNothing()
            .run();
        }
        return row;
      }),
    workItemPlaces: (ids) =>
      new Map(
        isReadonlyArrayNonEmpty(ids)
          ? db
              .select({
                id: workItems.id,
                machineId: workspaces.machineId,
                path: workspaces.repoRoot,
                reason: workItems.placeReason,
                need: workItems.placeNeed,
              })
              .from(workItems)
              .innerJoin(workspaces, eq(workspaces.id, workItems.workspaceId))
              .where(inArray(workItems.id, ids))
              .all()
              .flatMap(({ id, reason, ...place }) =>
                reason ? [[id, { ...place, reason }] as const] : []
              )
          : []
      ),
    workItem: (id) =>
      db.select().from(workItems).where(eq(workItems.id, id)).get(),
    workItemTexts: (id) =>
      db
        .select({
          brief: workItemTexts.brief,
          result: workItemTexts.result,
          summary: workItemTexts.summary,
          digest: workItemTexts.digest,
          handedIn: workItemTexts.handedIn,
          cameTo: workItemTexts.cameTo,
        })
        .from(workItemTexts)
        .where(eq(workItemTexts.workItemId, id))
        .get() ?? NO_TEXTS,
    workItemGlobs: (itemId) =>
      db
        .select({ glob: workItemGlobs.glob })
        .from(workItemGlobs)
        .where(eq(workItemGlobs.itemId, itemId))
        .orderBy(sql`rowid`)
        .all()
        .map(({ glob }) => glob),
    workItemOutputs: (itemId) =>
      db
        .select({ path: workItemOutputs.path })
        .from(workItemOutputs)
        .where(eq(workItemOutputs.itemId, itemId))
        .orderBy(sql`rowid`)
        .all()
        .map(({ path }) => path),
    workItemWaits: (itemId) =>
      db
        .select({ target: workItemWaits.target, value: workItemWaits.value })
        .from(workItemWaits)
        .where(eq(workItemWaits.itemId, itemId))
        .orderBy(sql`rowid`)
        .all(),
    workspaceOutputs: (workspaceId) => {
      const declared = db
        .select({ path: workItemOutputs.path, state: workItems.state })
        .from(workItemOutputs)
        .innerJoin(workItems, eq(workItems.id, workItemOutputs.itemId))
        .where(eq(workItems.workspaceId, workspaceId))
        .orderBy(sql`${workItemOutputs}.rowid`)
        .all();
      const left = new Set(
        declared.filter((one) => one.state !== "done").map((one) => one.path)
      );
      // One that a later item declared again and never handed over is left,
      // and so is a folder's file, or the folder of one.
      const isLeft = (path: string): boolean =>
        [...left].some(
          (one) =>
            one === path ||
            one.startsWith(`${path}/`) ||
            path.startsWith(`${one}/`)
        );
      return {
        handedOver: [...new Set(declared.map((one) => one.path))].filter(
          (path) => !isLeft(path)
        ),
        left: [...left],
      };
    },
    liveOwningWorkItems: () => {
      const owning = new Map<string, { globs: string[]; item: WorkItemRow }>();
      for (const { item, glob } of db
        .select({ item: workItems, glob: workItemGlobs.glob })
        .from(workItemGlobs)
        .innerJoin(workItems, eq(workItems.id, workItemGlobs.itemId))
        .where(inArray(workItems.state, ["starting", "running"]))
        .orderBy(asc(workItems.createdAt), sql`${workItemGlobs}.rowid`)
        .all()) {
        const known = owning.get(item.id);
        if (known) {
          known.globs.push(glob);
        } else {
          owning.set(item.id, { item, globs: [glob] });
        }
      }
      return [...owning.values()];
    },
    owningWorkItemsOf: (parentInstanceId) => {
      const owning = new Map<string, { globs: string[]; item: WorkItemRow }>();
      for (const { item, glob } of db
        .select({ item: workItems, glob: workItemGlobs.glob })
        .from(workItemGlobs)
        .innerJoin(workItems, eq(workItems.id, workItemGlobs.itemId))
        .where(
          and(
            eq(workItems.parentInstanceId, parentInstanceId),
            inArray(workItems.state, ["starting", "running", "done"])
          )
        )
        .orderBy(desc(workItems.createdAt), sql`${workItemGlobs}.rowid`)
        .all()) {
        const known = owning.get(item.id);
        if (known) {
          known.globs.push(glob);
        } else {
          owning.set(item.id, { item, globs: [glob] });
        }
      }
      return [...owning.values()];
    },
    workItemsIn: (workspaceId) =>
      db
        .select()
        .from(workItems)
        .where(eq(workItems.workspaceId, workspaceId))
        .orderBy(desc(workItems.createdAt))
        .all(),
    runningDelegateCounts: () => {
      const live = db
        .select({ parent: workItems.parentInstanceId })
        .from(workItems)
        .where(inArray(workItems.state, ["starting", "running"]))
        .all();
      // The live items' parents and theirs, a generation at a time by key:
      // the sessions above live work, never every session's row.
      const parents = new Map<string, string | null>();
      let next = [...new Set(live.map((item) => item.parent))];
      while (isReadonlyArrayNonEmpty(next)) {
        for (const row of db
          .select({ id: instances.id, parent: instances.parentInstanceId })
          .from(instances)
          .where(inArray(instances.id, next))
          .all()) {
          parents.set(row.id, row.parent);
        }
        next = [
          ...new Set(
            next.flatMap((id) => {
              const parent = parents.get(id);
              return parent && !parents.has(parent) ? [parent] : [];
            })
          ),
        ];
      }
      const counts = new Map<string, number>();
      for (const item of live) {
        const visited = new Set<string>();
        let parent: string | null | undefined = item.parent;
        while (parent && !visited.has(parent)) {
          visited.add(parent);
          counts.set(parent, (counts.get(parent) ?? 0) + 1);
          parent = parents.get(parent);
        }
      }
      return counts;
    },
    liveWorkItems: () =>
      db
        .select()
        .from(workItems)
        .where(inArray(workItems.state, ["starting", "running"]))
        .orderBy(workItems.createdAt)
        .all(),
    liveWorkItemsOn: (machineId) =>
      db
        .select(getTableColumns(workItems))
        .from(workItems)
        .innerJoin(workspaces, eq(workspaces.id, workItems.workspaceId))
        .where(
          and(
            inArray(workItems.state, ["starting", "running"]),
            eq(workspaces.machineId, machineId)
          )
        )
        .orderBy(workItems.createdAt)
        .all(),
    blockedWorkItems: () =>
      db
        .select()
        .from(workItems)
        .where(
          and(
            or(
              isNotNull(workItems.blockedKind),
              isNotNull(workItems.blockedUnread)
            ),
            inArray(workItems.state, ["starting", "running"])
          )
        )
        .orderBy(workItems.createdAt)
        .all(),
    groupWorkItems: (parentInstanceId, group) =>
      db
        .select()
        .from(workItems)
        .where(
          and(
            eq(workItems.parentInstanceId, parentInstanceId),
            eq(workItems.group, group),
            isNull(workItems.groupReportedAt)
          )
        )
        .orderBy(workItems.createdAt)
        .all(),
    // A queued request's `owns` is its globs' rows, put back as it reads.
    queuedWorkItems: () => {
      const globs = new Map<string, string[]>();
      for (const { queuedId, glob } of db
        .select()
        .from(queuedWorkItemGlobs)
        .orderBy(sql`rowid`)
        .all()) {
        globs.set(queuedId, [...(globs.get(queuedId) ?? []), glob]);
      }
      return db
        .select()
        .from(queuedWorkItems)
        .orderBy(asc(queuedWorkItems.queuedAt), asc(queuedWorkItems.id))
        .all()
        .map(
          ({
            projectId,
            taskId,
            queuedInstanceId,
            request,
            requestUnread,
            heldToldAt,
            ...row
          }): QueuedWorkItemRow => {
            const owned = globs.get(row.id);
            const place: QueuedPlace = {
              ...(owned ? { owns: owned } : {}),
              ...(projectId && taskId
                ? { task: { id: taskId, projectId } }
                : {}),
              queuedAs: { id: row.id, instanceId: queuedInstanceId },
            };
            // The table's check keeps exactly one of the two set.
            return request === null
              ? {
                  ...row,
                  request: place,
                  requestUnread: requestUnread ?? "",
                  heldToldAt,
                }
              : {
                  ...row,
                  request: { ...request, ...place },
                  requestUnread: null,
                };
          }
        );
    },
    // What the queue reads of a request is columns and rows; the rest of it
    // is kept as `delegate` made it.
    queueWorkItem: ({ request, ...row }) =>
      db.transaction((tx) => {
        const { owns, task, queuedAs, ...rest } = request;
        const queued = tx
          .insert(queuedWorkItems)
          .values({
            ...row,
            request: rest,
            projectId: task?.projectId ?? null,
            taskId: task?.id ?? null,
            queuedInstanceId: queuedAs.instanceId,
          })
          .returning()
          .get();
        const owned = [...new Set(owns ?? [])];
        if (owned.length > 0) {
          tx.insert(queuedWorkItemGlobs)
            .values(owned.map((glob) => ({ queuedId: queued.id, glob })))
            .run();
        }
        return {
          id: queued.id,
          parentInstanceId: queued.parentInstanceId,
          title: queued.title,
          step: queued.step,
          queuedAt: queued.queuedAt,
          request,
          requestUnread: null,
        };
      }),
    heldToldQueued: (id, at) => {
      db.update(queuedWorkItems)
        .set({ heldToldAt: at })
        .where(eq(queuedWorkItems.id, id))
        .run();
    },
    placeQueued: (id, step) => {
      db.update(queuedWorkItems)
        .set({ step })
        .where(eq(queuedWorkItems.id, id))
        .run();
    },
    dropQueuedWorkItem: (id) => {
      db.delete(queuedWorkItems).where(eq(queuedWorkItems.id, id)).run();
    },
    liveWorkItemsOf: (parentInstanceId) =>
      db
        .select()
        .from(workItems)
        .where(
          and(
            eq(workItems.parentInstanceId, parentInstanceId),
            inArray(workItems.state, ["starting", "running"])
          )
        )
        .all(),
    lastTurnWorkItems: () =>
      db.select().from(workItems).where(isNotNull(workItems.lastTurnAt)).all(),
    workItemsOfParents: (parentInstanceIds) =>
      isReadonlyArrayNonEmpty(parentInstanceIds)
        ? db
            .select()
            .from(workItems)
            .where(inArray(workItems.parentInstanceId, parentInstanceIds))
            .orderBy(desc(workItems.createdAt))
            .all()
        : [],
    itemSessionsOfParents: (parentInstanceIds) =>
      isReadonlyArrayNonEmpty(parentInstanceIds)
        ? db
            .selectDistinct({ id: workItems.instanceId })
            .from(workItems)
            .where(inArray(workItems.parentInstanceId, parentInstanceIds))
            .all()
            .map((row) => row.id)
        : [],
    itemsOnWorkOf: (sessions) =>
      sessions.length === 0
        ? []
        : db
            .select()
            .from(workItems)
            .where(sql`${workItems.id} IN ${runsOnWork(sessions)}`)
            .orderBy(desc(workItems.createdAt))
            .all(),
    sessionsOnWorkOf: (sessions) =>
      sessions.length === 0
        ? []
        : db
            .selectDistinct({ id: workItems.instanceId })
            .from(workItems)
            .where(sql`${workItems.id} IN ${runsOnWork(sessions)}`)
            .all()
            .map((row) => row.id),
    childIdsOfParents: (parentInstanceIds) =>
      isReadonlyArrayNonEmpty(parentInstanceIds)
        ? db
            .select({ id: instances.id })
            .from(instances)
            .where(inArray(instances.parentInstanceId, parentInstanceIds))
            .all()
            .map((row) => row.id)
        : [],
    delegatedItemsOf: (sessionId, { onPlan, since }) =>
      db
        .select()
        .from(workItems)
        .where(
          and(
            eq(workItems.parentInstanceId, sessionId),
            or(
              inArray(workItems.state, ["starting", "running"]),
              gte(workItems.endedAt, since),
              onPlan
                ? exists(
                    db
                      .select({ id: sessionPlanSteps.id })
                      .from(sessionPlanSteps)
                      .where(
                        and(
                          eq(sessionPlanSteps.instanceId, sessionId),
                          eq(sessionPlanSteps.id, workItems.step)
                        )
                      )
                  )
                : undefined
            )
          )
        )
        .orderBy(workItems.createdAt)
        .all(),
    updateWorkItem: (
      id,
      { landed, result, summary, digest, handedIn, cameTo, ...change }
    ) =>
      db.transaction((tx) => {
        const words = { cameTo, digest, handedIn, result, summary };
        if (Object.values(words).some((word) => word !== undefined)) {
          tx.update(workItemTexts)
            .set(words)
            .where(eq(workItemTexts.workItemId, id))
            .run();
        }
        if (result !== undefined) {
          keepChanges(tx, id, result);
        }
        const set = {
          ...change,
          ...(landed ? keepLanding(tx, id, landed) : {}),
        };
        return Object.keys(set).length > 0
          ? tx
              .update(workItems)
              .set(set)
              .where(eq(workItems.id, id))
              .returning()
              .get()
          : tx.select().from(workItems).where(eq(workItems.id, id)).get();
      }),
    landingsOf: (id) =>
      db
        .select()
        .from(workItemLandings)
        .where(eq(workItemLandings.itemId, id))
        .orderBy(workItemLandings.seq)
        .all(),
    taskLandings: (projectId, taskId) =>
      db
        .select({ onto: workItemLandings.onto, sha: workItemLandings.sha })
        .from(workItemLandings)
        .innerJoin(workItems, eq(workItems.id, workItemLandings.itemId))
        .where(
          and(eq(workItems.projectId, projectId), eq(workItems.taskId, taskId))
        )
        .all(),
    workspacesFrom: (machineId, root) =>
      db
        .select()
        .from(workspaces)
        .where(
          and(eq(workspaces.machineId, machineId), eq(workspaces.host, false))
        )
        .all()
        .filter(
          (row) => row.repoRoot === root || row.repoRoot.startsWith(`${root}/`)
        ),
    setWorkspaceRoot: (id, machineId, repoRoot) => {
      db.update(workspaces)
        .set({ machineId, repoRoot })
        .where(eq(workspaces.id, id))
        .run();
    },
    activeWorkspacesOn: (machineId) =>
      db
        .select()
        .from(workspaces)
        .where(
          and(
            eq(workspaces.machineId, machineId),
            eq(workspaces.state, "active"),
            eq(workspaces.host, false),
            isNull(workspaces.sessionName)
          )
        )
        .all(),
    archivedWorkspacesAt: (machineId, paths) =>
      paths.length === 0
        ? []
        : db
            .select()
            .from(workspaces)
            .where(
              and(
                eq(workspaces.machineId, machineId),
                eq(workspaces.state, "archived"),
                eq(workspaces.host, false),
                isNull(workspaces.sessionName),
                inArray(workspaces.path, [...paths])
              )
            )
            .all(),
    guestWorkspaces: () =>
      db
        .select()
        .from(workspaces)
        .where(
          and(eq(workspaces.state, "active"), isNotNull(workspaces.guestTold))
        )
        .all(),
    heldWorkspaces: () =>
      db
        .select()
        .from(workspaces)
        .where(eq(workspaces.state, "held"))
        .orderBy(desc(workspaces.createdAt))
        .all(),
    hostWorkspacesOn: (machineId) =>
      db
        .select()
        .from(workspaces)
        .where(
          and(
            eq(workspaces.machineId, machineId),
            eq(workspaces.state, "active"),
            eq(workspaces.host, true)
          )
        )
        .all(),
    liveWorkspacesOn: (machineId, landing) =>
      db
        .selectDistinct({ id: workspaces.id })
        .from(workItems)
        .innerJoin(workspaces, eq(workspaces.id, workItems.workspaceId))
        .where(
          and(
            eq(workspaces.machineId, machineId),
            eq(workspaces.host, false),
            or(
              inArray(workItems.state, ["starting", "running"]),
              isReadonlyArrayNonEmpty(landing)
                ? inArray(workItems.id, landing)
                : undefined
            )
          )
        )
        .all()
        .map((row) => row.id),
    gateClonesOn: (machineId) =>
      db
        .select()
        .from(workspaces)
        .where(
          and(
            eq(workspaces.machineId, machineId),
            isNotNull(workspaces.checksFor),
            ne(workspaces.state, "archived")
          )
        )
        .all(),
    workspacesCutFrom: (workspaceId) =>
      db
        .select()
        .from(workspaces)
        .where(eq(workspaces.cutFromWorkspace, workspaceId))
        .all(),
    updateWorkspace: (id, change) =>
      db
        .update(workspaces)
        .set(change)
        .where(eq(workspaces.id, id))
        .returning()
        .get(),
  };
};
