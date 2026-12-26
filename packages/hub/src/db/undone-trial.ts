/**
 * What went on during an update's trial that was rolled back, kept: here, the
 * sessions started in it; first what the sessions that were there before did
 * in it, their credentials among it (trial-work.ts), and the tool calls the
 * hub took; last what the hub itself did (trial-done.ts).
 *
 * A rollback puts the hub's database back as it was before the update (cli
 * binary-apply.ts `rollBack`), so the hub that starts on it has no row of a
 * session started in the trial: its process ran on under its keeper with
 * nobody shown it, the machine naming it at every register and the hub
 * reading past a name it didn't know. The database the trial left is kept
 * beside this one (core update-copies.ts `movedAside`). As the hub opens its
 * database after a rollback, before anything reads it, every session there
 * and not here is brought over with all that is its own: what goes with a
 * session when it is deleted (owned-rows.ts), its work item and workspace,
 * its artifacts, and what hangs off each by a foreign key. The machine's
 * register then finds its row, and takes its process back as any other's.
 *
 * Each row goes in through this build's own schema (forget.ts `putRowsBack`),
 * since the trial's may differ: a column this build lacks is left out, and a
 * row it cannot read, or whose key a row here holds, stays out. A session
 * whose own row doesn't read, or whose work item is another session's here
 * (the one it went on from, which has it back), can't go on: what of its row
 * reads is kept, so it is listed with its conversation, and its end is owed
 * to its machine, saying why.
 *
 * Once per rollback, in one transaction with the mark that says so: a
 * session deleted since is not brought back by the next start. One that
 * fails says so, changes nothing, and is tried at the next start. What the
 * sessions before it did, and the hub, is taken at the first start alone,
 * whatever comes of it: a later one would write the trial's rows over what
 * they did since.
 */
import { Database } from "bun:sqlite";
import { statSync } from "node:fs";
import { readTrial, readUpdateState } from "@cawco/core/binary-installation";
import { movedAside } from "@cawco/core/update-copies";
import { trialWords } from "@cawco/core/words/undone-trial";
import { and, eq, getTableName, sql } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { isReadonlyArrayNonEmpty } from "effect/Array";
import { openDrizzle } from "./connection";
import {
  putReadable,
  putRowsBack,
  type Root,
  rowsUnder,
  type SchemaTables,
} from "./forget";
import { inArray } from "./in-array";
import { OWNED_ROWS, type OwnedRow } from "./owned-rows";
import { artifacts, instances, workItems, workspaces } from "./schema";
import { leaveUndone, takeCalls, takeDone } from "./trial-done";
import { trialColumns } from "./trial-rows";
import { takeCredentials, takeWork } from "./trial-work";

/** What of the trial is taken at the first start after its rollback, each part by itself. */
type Part = "calls" | "credentials" | "done" | "work";

/** What the hub's store does for it, inside its transaction. */
export interface UndoneTrialDeps {
  readonly dataMigrated: (name: string) => boolean;
  /** Owes session `id`'s end to its machine, `why` in its transcript. */
  readonly end: (id: string, why: string) => void;
  readonly markDataMigrated: (name: string) => void;
  readonly tables: SchemaTables;
}

/** The build whose trial was rolled back last, while that is this machine's last update: the rollback under way, or the one that finished. */
const undoneVersion = async (): Promise<string | undefined> => {
  const trial = await readTrial();
  if (trial) {
    return trial.decision === "roll-back" ? trial.version : undefined;
  }
  const landed = (await readUpdateState())?.landed;
  return landed?.outcome === "rolled-back" ? landed.version : undefined;
};

/** The database at `aside` is the trial's, moved from `path`: there, and not the file `path` still names (a copy that could not go back in). */
const leftAside = (path: string, aside: string): number | undefined => {
  const left = statSync(aside, { throwIfNoEntry: false });
  const live = statSync(path, { throwIfNoEntry: false });
  return left && !(live?.ino === left.ino && live.dev === left.dev)
    ? left.ino
    : undefined;
};

/** Values an `in` list carries at most. */
const CHUNK = 200;

/** `column` naming one of `ids`, as a walk's roots. */
const rootsNaming = (
  column: OwnedRow["column"],
  ids: readonly string[]
): Root[] => {
  const roots: Root[] = [];
  for (let at = 0; at < ids.length; at += CHUNK) {
    roots.push({
      table: getTableName(column.table),
      // The column by its name alone: the trial's schema may be another.
      where: sql`${sql.identifier(column.name)} in (${sql.join(
        ids.slice(at, at + CHUNK).map((id) => sql`${id}`),
        sql`, `
      )})`,
    });
  }
  return roots;
};

/** Every id of `table` on `db`. */
const idsOf = (db: Database, table: "instances" | "workspaces"): string[] =>
  db
    .query<{ id: string }, []>(`select id from ${table}`)
    .all()
    .map(({ id }) => id);

/** Everything that is sessions `ids`' own in the trial's database, `here` the workspaces this one has already. */
const rowsOf = (
  trial: BunSQLiteDatabase & { $client: Database },
  ids: readonly string[],
  here: ReadonlySet<string>
) => {
  const held = new Set(ids);
  const items = trial.$client
    .query<{ session: string; workspace: string }, []>(
      "select workspace_id as workspace, instance_id as session from work_items"
    )
    .all()
    .filter(({ session }) => held.has(session));
  const cut = [...new Set(items.map(({ workspace }) => workspace))].filter(
    (id) => !here.has(id)
  );
  const own = (OWNED_ROWS as readonly OwnedRow[]).filter(
    ({ column, drop }) =>
      (drop === "delete" || drop === "custom") &&
      trialColumns(trial, getTableName(column.table)).includes(column.name)
  );
  return rowsUnder(trial, [
    ...rootsNaming(instances.id, ids),
    ...own.flatMap(({ column }) => rootsNaming(column, ids)),
    ...rootsNaming(workspaces.id, cut),
    ...rootsNaming(workItems.instanceId, ids),
    ...rootsNaming(artifacts.instanceId, ids),
  ]);
};

/** Why session `id`, brought over, can't go on; undefined when it can. */
const misfit = (
  db: BunSQLiteDatabase,
  id: string
): "unread" | "work" | undefined => {
  const row = db
    .select({ item: instances.workItemId })
    .from(instances)
    .where(eq(instances.id, id))
    .get();
  if (!row) {
    return "unread";
  }
  const its =
    row.item === null ||
    db
      .select({ id: workItems.id })
      .from(workItems)
      .where(and(eq(workItems.id, row.item), eq(workItems.instanceId, id)))
      .get() !== undefined;
  return its ? undefined : "work";
};

/** Brings over `trial`'s sessions that `db` has no row of. */
const bringOver = (
  db: BunSQLiteDatabase & { $client: Database },
  trial: BunSQLiteDatabase & { $client: Database },
  { end, tables }: UndoneTrialDeps
): { ended: number; kept: number; lost: string[] } => {
  const here = new Set(idsOf(db.$client, "instances"));
  const ids = idsOf(trial.$client, "instances").filter((id) => !here.has(id));
  const came = { ended: 0, kept: 0, lost: [] as string[] };
  if (!isReadonlyArrayNonEmpty(ids)) {
    return came;
  }
  const rows = rowsOf(trial, ids, new Set(idsOf(db.$client, "workspaces")));
  db.transaction((tx) => putRowsBack(tx, rows, tables));
  for (const id of ids) {
    const why = misfit(db, id);
    if (why === undefined) {
      came.kept += 1;
      continue;
    }
    if (
      why === "unread" &&
      !db.transaction((tx) =>
        putReadable(tx, rows, instances, (cells) => cells.id === id)
      )
    ) {
      came.lost.push(id);
      continue;
    }
    end(id, trialWords.ended[why]);
    came.ended += 1;
  }
  // A project whose Caw conversation began in the trial has it back.
  const talks = trial.$client
    .query<{ project: string; session: string }, []>(
      "select id as project, conversation_instance_id as session from projects where conversation_instance_id is not null"
    )
    .all();
  const back = new Set(
    db
      .select({ id: instances.id })
      .from(instances)
      .where(inArray(instances.id, ids))
      .all()
      .map((row) => row.id)
  );
  for (const { project, session } of talks) {
    if (back.has(session)) {
      db.$client.run(
        "update projects set conversation_instance_id = ? where id = ? and conversation_instance_id is null",
        [session, project]
      );
    }
  }
  return came;
};

/** Brings over the sessions the last rollback left behind, once ({@link bringOver}), into the database at `path`, open as `db`. Never throws: the hub starts whatever came of it. */
export const takeUpUndoneTrial = async (
  db: BunSQLiteDatabase & { $client: Database },
  path: string,
  deps: UndoneTrialDeps
): Promise<void> => {
  try {
    const version = await undoneVersion();
    const aside = version === undefined ? "" : movedAside(path, version);
    const file = version === undefined ? undefined : leftAside(path, aside);
    if (version === undefined || file === undefined) {
      return;
    }
    const mark = `undone-trial:${version}:${file}`;
    if (deps.dataMigrated(mark)) {
      return;
    }
    // Read-write and never written: a read-only open of a WAL database with
    // no `-shm` beside it is refused on macOS's SQLite.
    const trial = openDrizzle(new Database(aside, { readwrite: true }));
    try {
      let attached = false;
      /** `take` in one transaction with its mark, marked even when it fails, and `otherwise` with it then; `db`'s file attached to the trial's as `now` first. */
      const once = (
        part: Part,
        take: () => void,
        otherwise?: () => void
      ): void => {
        const name = `${mark}:${part}`;
        if (deps.dataMigrated(name)) {
          return;
        }
        try {
          if (!attached) {
            trial.$client.run("attach database ? as now", [path]);
            attached = true;
          }
          db.transaction(() => {
            take();
            deps.markDataMigrated(name);
          });
        } catch (error) {
          deps.markDataMigrated(name);
          otherwise?.();
          console.error(
            `[hub] ${trialWords.notTaken[part](version, error instanceof Error ? error.message : String(error))}`
          );
        }
      };
      once("credentials", () => takeCredentials(db, trial, deps.tables));
      once(
        "calls",
        () => {
          leaveUndone(db, "calls", takeCalls(db, trial, deps.tables).short);
        },
        () => leaveUndone(db, "calls")
      );
      once("work", () => {
        console.info(
          `[hub] ${trialWords.workTaken(version, takeWork(db, trial, deps.tables))}`
        );
      });
      let came: ReturnType<typeof bringOver>;
      try {
        came = db.transaction(() => {
          const brought = bringOver(db, trial, deps);
          deps.markDataMigrated(mark);
          return brought;
        });
      } finally {
        // After the sessions it names are here, and whatever came of them.
        once(
          "done",
          () => {
            const did = takeDone(db, trial, deps.tables);
            leaveUndone(db, "done", did.short);
            console.info(`[hub] ${trialWords.doneTaken(version, did)}`);
          },
          () => leaveUndone(db, "done")
        );
      }
      console.info(`[hub] ${trialWords.broughtOver(version, came)}`);
      if (came.lost.length > 0) {
        console.error(`[hub] ${trialWords.lost(aside, came.lost)}`);
      }
    } finally {
      trial.$client.close();
    }
  } catch (error) {
    console.error(
      `[hub] ${trialWords.failed(error instanceof Error ? error.message : String(error))}`
    );
  }
};
