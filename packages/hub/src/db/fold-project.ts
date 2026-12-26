/**
 * What a fold of one project into another (db/projects.ts `foldProject`)
 * does with rows a plain move of their project's column would not carry
 * whole: ones that name a task of it by its number in words or in a
 * thing's id, and ones both projects may hold under one key. Each runs in
 * the fold's own transaction.
 */
import { thingParentId } from "@cawco/core/triggers";
import { and, eq, max } from "drizzle-orm";
import { storeName } from "./page-stores";
import {
  delegateEvents,
  fleetWatchCauses,
  folderMoves,
  heldTriggers,
  instances,
  pageStoreUpdates,
} from "./schema";
import type { Tx } from "./tx";

/** A fold under way: the project folded, the one that keeps its rows, and each of its tasks' numbers there. */
export interface FoldOf {
  dupId: string;
  keepId: string;
  taskIds: ReadonlyMap<string, string>;
}

/**
 * What a fold makes of a parent id that names a thing of the project folded
 * (core `thingParentId`): one of its tasks by its number in the kept
 * project, the project itself by the kept one's id, and a task that did not
 * come by the project. Any other id is as it was.
 */
export const thingsNow = (
  dupId: string,
  keepId: string,
  taskIds: ReadonlyMap<string, string>
): ((parentId: string) => string) => {
  const project = thingParentId({ kind: "project", id: keepId });
  const things = new Map<string, string>([
    [thingParentId({ kind: "project", id: dupId }), project],
  ]);
  for (const [was, now] of taskIds) {
    things.set(
      thingParentId({ kind: "task", id: was }),
      thingParentId({ kind: "task", id: now })
    );
  }
  const tasks = thingParentId({ kind: "task", id: "" });
  return (parentId) =>
    things.get(parentId) ?? (parentId.startsWith(tasks) ? project : parentId);
};

/** The parent ids of `sessions`, and of what is kept of their reports, each as `thingNow` ({@link thingsNow}) makes it. */
export const foldParents = (
  tx: Tx,
  sessions: readonly string[],
  thingNow: (parentId: string) => string
): void => {
  for (const id of sessions) {
    const parent = tx
      .select({ id: instances.parentInstanceId })
      .from(instances)
      .where(eq(instances.id, id))
      .get()?.id;
    const now = parent ? thingNow(parent) : parent;
    if (parent && now && now !== parent) {
      tx.update(instances)
        .set({ parentInstanceId: now })
        .where(eq(instances.id, id))
        .run();
      tx.update(delegateEvents)
        .set({ parentInstanceId: now })
        .where(
          and(
            eq(delegateEvents.instanceId, id),
            eq(delegateEvents.parentInstanceId, parent)
          )
        )
        .run();
    }
  }
};

/** A task link's or a to-do link's path in words: `task/<project>/tsk-12`. */
const TASK_NAMED = /\b(task|todo)\/([^/\s)]+)\/(tsk-\d+)/gu;

/** `words` with each link to a task of the project folded naming the task it is now. */
const relinked = ({ dupId, keepId, taskIds }: FoldOf, words: string): string =>
  words.replace(TASK_NAMED, (link, kind: string, project: string, task) => {
    const now = project === dupId ? taskIds.get(task) : undefined;
    return now ? `${kind}/${keepId}/${now}` : link;
  });

/**
 * The triggers held on the project folded, the kept one's: what the person
 * wrote on a task, a report, an event no session has read yet. One about a
 * task is about the task it is now, its links with it; one whose task did
 * not come is about the project.
 */
export const foldHeldTriggers = (tx: Tx, fold: FoldOf): void => {
  const { dupId, keepId, taskIds } = fold;
  for (const held of tx
    .select()
    .from(heldTriggers)
    .where(eq(heldTriggers.projectId, dupId))
    .all()) {
    const task =
      held.thingKind === "task" ? taskIds.get(held.thingId) : undefined;
    const ofProject =
      (held.thingKind === "task" && !task) ||
      (held.thingKind === "project" && held.thingId === dupId);
    tx.update(heldTriggers)
      .set({
        projectId: keepId,
        thingKind: ofProject ? "project" : held.thingKind,
        thingId: ofProject ? keepId : (task ?? held.thingId),
        thingName: relinked(fold, held.thingName),
        what: relinked(fold, held.what),
        delta: relinked(fold, held.delta),
        pieces:
          held.pieces?.map((piece) => ({
            ...piece,
            text: relinked(fold, piece.text),
          })) ?? null,
        personSaid:
          held.personSaid?.map((words) => relinked(fold, words)) ?? null,
      })
      .where(eq(heldTriggers.id, held.id))
      .run();
  }
};

/**
 * Fleet watch's causes, the kept project's. A cause of both, the same error
 * met in each, is one: its verdict the one given last, its task and issue
 * the kept project's where it has one, else the duplicate's, its times both
 * ends of the two. Its hits move beside it.
 */
export const foldCauses = (tx: Tx, { dupId, keepId }: FoldOf): void => {
  for (const cause of tx
    .select()
    .from(fleetWatchCauses)
    .where(eq(fleetWatchCauses.projectId, dupId))
    .all()) {
    const at = (projectId: string) =>
      and(
        eq(fleetWatchCauses.projectId, projectId),
        eq(fleetWatchCauses.fingerprint, cause.fingerprint)
      );
    const kept = tx.select().from(fleetWatchCauses).where(at(keepId)).get();
    if (!kept) {
      tx.update(fleetWatchCauses)
        .set({ projectId: keepId })
        .where(at(dupId))
        .run();
      continue;
    }
    const judged =
      (cause.decidedAt?.getTime() ?? 0) > (kept.decidedAt?.getTime() ?? 0)
        ? cause
        : kept;
    const filed = kept.taskId ? kept : cause;
    tx.update(fleetWatchCauses)
      .set({
        verdict: judged.verdict,
        finding: judged.finding,
        decidedAt: judged.decidedAt,
        taskId: filed.taskId,
        taskProjectId: filed.taskProjectId,
        issueUrl: kept.issueUrl ?? cause.issueUrl,
        firstAt: cause.firstAt < kept.firstAt ? cause.firstAt : kept.firstAt,
        lastAt: cause.lastAt > kept.lastAt ? cause.lastAt : kept.lastAt,
      })
      .where(at(keepId))
      .run();
    tx.delete(fleetWatchCauses).where(at(dupId)).run();
  }
};

/** The moves of the folded project's folder, the kept one's, each of a place it has now: `placeNow` gives a place's id there. */
export const foldFolderMoves = (
  tx: Tx,
  { dupId, keepId }: FoldOf,
  placeNow: (placeId: string) => string
): void => {
  for (const move of tx
    .select()
    .from(folderMoves)
    .where(eq(folderMoves.projectId, dupId))
    .all()) {
    tx.update(folderMoves)
      .set({
        projectId: keepId,
        placeId: placeNow(move.placeId),
        state: {
          ...move.state,
          places: move.state.places.map((place) =>
            place.projectId === dupId
              ? {
                  ...place,
                  projectId: keepId,
                  placeId: placeNow(place.placeId),
                }
              : place
          ),
        },
      })
      .where(eq(folderMoves.id, move.id))
      .run();
  }
};

/**
 * What the folded project's pages keep in their shared store, after the
 * kept project's own updates: a Yjs document takes both logs, in any
 * order, as one.
 */
export const foldPageStore = (tx: Tx, { dupId, keepId }: FoldOf): void => {
  const store = storeName({ scope: "project", id: keepId });
  let seq =
    tx
      .select({ seq: max(pageStoreUpdates.seq) })
      .from(pageStoreUpdates)
      .where(eq(pageStoreUpdates.store, store))
      .get()?.seq ?? 0;
  for (const row of tx
    .select({ seq: pageStoreUpdates.seq, store: pageStoreUpdates.store })
    .from(pageStoreUpdates)
    .where(eq(pageStoreUpdates.projectId, dupId))
    .orderBy(pageStoreUpdates.seq)
    .all()) {
    seq += 1;
    tx.update(pageStoreUpdates)
      .set({ projectId: keepId, seq, store })
      .where(
        and(
          eq(pageStoreUpdates.store, row.store),
          eq(pageStoreUpdates.seq, row.seq)
        )
      )
      .run();
  }
};
