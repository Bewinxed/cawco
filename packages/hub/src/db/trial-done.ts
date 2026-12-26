/**
 * What the hub had already done as an update's trial was rolled back, kept
 * (undone-trial.ts). A tool call it ran, an approved action it called, a
 * routine's slot it fired, an event it handled, a comment it posted, a push
 * it sent: each is done once because a row says it was, and the database the
 * rollback puts back is from before those rows. Without them the hub does
 * each again. So they are the trial's: a row it added goes in, one it changed
 * is written over, one it took away goes.
 *
 * Where a row can't be taken (the build that was undone keeps it some other
 * way), whether the thing was done isn't known, and what can't be taken back
 * is not done again by itself ({@link leaveUndone}): a tool call sent again
 * is answered that it was not run again, an approved action waits for the
 * person to look, and a routine goes on from its next slot.
 *
 * What the person set up or changed during the update (a project, a
 * connection, a route, a relay, a setting) is no such row, and is not taken.
 */
import { trialWords } from "@cawco/core/words/undone-trial";
import { eq, getTableName, lte, type SQL, sql } from "drizzle-orm";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import { Cron } from "effect";
import { ElysiaStatus } from "elysia";
import { cronOf } from "../routine-schedule";
import { cascadesOf, type SchemaTables } from "./forget";
import {
  acceptanceChecks,
  actions,
  askPushes,
  cardSettlings,
  connectionSecrets,
  connections,
  designChecks,
  doneRoutesOwed,
  externalComments,
  externalItems,
  externalWrites,
  fleetMcpOauth,
  fleetWatchCauses,
  folderMoves,
  heldTriggers,
  inboundEvents,
  loginMoves,
  moves,
  notificationCleared,
  notificationSent,
  projectPlaces,
  projectTaskEdges,
  projectTaskFields,
  projectTaskLabels,
  projectTaskOutputs,
  projectTasks,
  queuedTaskStarts,
  routineFindings,
  stagePlaces,
  stageTrees,
  taskCommentIds,
  taskInput,
  taskLinks,
  taskRuns,
  taskTriggerChecks,
  taskTriggers,
  taskWaitFlags,
  toolCallKeys,
  trackerLinkSyncedLabels,
  trackerLinks,
  watchCursors,
  workspaceCreates,
} from "./schema";
import { keysLost } from "./tool-call-keys";
import {
  columnsBoth,
  type Look,
  name,
  type RowsTaken,
  type Store,
  takeRows,
} from "./trial-rows";

/** The tables whose rows say what the hub has done, each whole. */
const DONE: readonly SQLiteTable[] = [
  // Calls the person approved: each goes at most once by its row's state.
  actions,
  // Routines: a slot fires by its run's insert, and its trigger says the next.
  taskTriggers,
  taskRuns,
  taskTriggerChecks,
  // Each finding a routine filed as a task: one is filed once while it is open.
  routineFindings,
  // Work asked for that has started since, or waits to.
  queuedTaskStarts,
  heldTriggers,
  taskInput,
  // Reviewers and deciders already sent out, and what they answered.
  acceptanceChecks,
  designChecks,
  cardSettlings,
  fleetWatchCauses,
  // What came in from outside, what was filed of it, and what CawCo wrote there.
  inboundEvents,
  externalItems,
  externalComments,
  externalWrites,
  taskLinks,
  trackerLinks,
  trackerLinkSyncedLabels,
  // What the person was told, and what they sent under an id of their own.
  askPushes,
  notificationSent,
  notificationCleared,
  taskWaitFlags,
  taskCommentIds,
  // The task files' index: their folder was not put back, and a file in
  // another stage than its row has the row's written into it (tasks.ts
  // `strayStage`), which would undo every move made since.
  projectTasks,
  projectTaskEdges,
  projectTaskLabels,
  projectTaskOutputs,
  projectTaskFields,
  doneRoutesOwed,
  // Jobs on the machines' folders and sign-ins, and where they left them.
  moves,
  folderMoves,
  projectPlaces,
  stagePlaces,
  stageTrees,
  workspaceCreates,
  loginMoves,
];

/** Sign-ins whose tokens the hub trades for new ones, the old ones ended by it: the newest stands, of those here before. */
const RENEWED: readonly SQLiteTable[] = [
  connections,
  connectionSecrets,
  fleetMcpOauth,
];

/** The project a row is of, in the tables that name one. */
const PROJECT = "project_id";

/**
 * Whether what row `row` of `table` goes with is in `schema`: its project,
 * and every row it hangs off by a key that deletes. So nothing of a project
 * made in the trial is looked for, and nothing goes with one deleted in it,
 * which is back. Undefined when the trial keeps one of those some other way.
 */
const standing = (
  db: Store,
  trial: Store,
  edges: ReturnType<typeof cascadesOf>,
  table: string
): Look["of"] | undefined => {
  const its = edges.filter((edge) => edge.child === table);
  if (its.some(({ parent }) => !columnsBoth(db, trial, parent))) {
    return;
  }
  const both = columnsBoth(db, trial, table);
  const ofProject =
    both !== undefined && [...both.keys, ...both.others].includes(PROJECT);
  return (row, schema) => {
    const conditions: SQL[] = its.map(({ from, parent, to }) => {
      const unnamed = from.map((column) => sql`${row}.${name(column)} is null`);
      const isParent = from.map(
        (column, at) => sql`up.${name(to[at] ?? "")} = ${row}.${name(column)}`
      );
      return sql`(${sql.join(unnamed, sql` or `)} or exists (select 1 from ${name(schema)}.${name(parent)} as up where ${sql.join(isParent, sql` and `)}))`;
    });
    if (ofProject) {
      const project = sql`${row}.${name(PROJECT)}`;
      conditions.push(
        sql`(${project} is null or ${project} in (select id from ${name(schema)}.projects))`
      );
    }
    return conditions.length > 0 ? sql.join(conditions, sql` and `) : sql`1`;
  };
};

/** The tool calls the trial's hub took, by key, with their answers: one it was running is told as interrupted, as any restart tells it (tool-call-keys.ts). */
export const takeCalls = (
  db: Store,
  trial: Store,
  tables: SchemaTables
): RowsTaken =>
  takeRows(db, trial, tables, [
    { never: ["gone"], table: getTableName(toolCallKeys) },
  ]);

/** What the trial's hub did ({@link DONE}), taken into `db`; the trial has `db`'s file attached as `now`. */
export const takeDone = (
  db: Store,
  trial: Store,
  tables: SchemaTables
): RowsTaken => {
  const edges = cascadesOf(db);
  const unread = new Set<string>();
  const looks = (list: readonly SQLiteTable[]): Look[] =>
    list.flatMap((each): Look[] => {
      const table = getTableName(each);
      const of = standing(db, trial, edges, table);
      if (!of) {
        unread.add(table);
        return [];
      }
      return [{ of, table }];
    });
  const did = takeRows(db, trial, tables, [
    ...looks(DONE),
    ...RENEWED.map((each): Look => ({
      never: ["added", "gone"],
      table: getTableName(each),
    })),
  ]);
  const short = new Set([...did.short, ...unread]);
  // Where each poll stands goes with what it read: an event or item not
  // taken is read again from where the poll stood before.
  if (
    [inboundEvents, externalItems].some((one) => short.has(getTableName(one)))
  ) {
    return { ...did, short: short.add(getTableName(watchCursors)) };
  }
  const stood = takeRows(db, trial, tables, looks([watchCursors]));
  return {
    added: did.added + stood.added,
    changed: did.changed + stood.changed,
    gone: did.gone + stood.gone,
    left: did.left + stood.left,
    short: new Set([...short, ...stood.short, ...unread]),
  };
};

/**
 * What can't be taken back, of the tables `short` (every one when left out)
 * whose rows of the trial are not all known, is not done again by itself.
 */
export const leaveUndone = (
  db: Store,
  part: "calls" | "done",
  short?: ReadonlySet<string>
): void => {
  const isUnknown = (table: SQLiteTable): boolean =>
    short === undefined || short.has(getTableName(table));
  const now = new Date();
  if (part === "calls") {
    if (isUnknown(toolCallKeys)) {
      keysLost(db, now);
    }
    return;
  }
  if (isUnknown(actions)) {
    for (const { id, service } of db
      .select({ id: actions.id, service: actions.service })
      .from(actions)
      .where(eq(actions.state, "approved"))
      .all()) {
      db.update(actions)
        .set({
          state: "unknown",
          endedAt: now,
          error: trialWords.actionUnknown(service),
        })
        .where(eq(actions.id, id))
        .run();
    }
  }
  if (isUnknown(taskTriggers) || isUnknown(taskRuns)) {
    for (const { cron, id, timeZone } of db
      .select({
        cron: taskTriggers.cron,
        id: taskTriggers.id,
        timeZone: taskTriggers.timeZone,
      })
      .from(taskTriggers)
      .where(lte(taskTriggers.nextSlot, now))
      .all()) {
      const schedule = cron && timeZone ? cronOf(cron, timeZone) : undefined;
      db.update(taskTriggers)
        .set({
          nextSlot:
            schedule === undefined || schedule instanceof ElysiaStatus
              ? null
              : Cron.next(schedule, now),
        })
        .where(eq(taskTriggers.id, id))
        .run();
    }
  }
};
