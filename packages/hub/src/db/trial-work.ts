/**
 * What the sessions of the hub's database did during an update's trial that
 * was rolled back, kept (undone-trial.ts): their processes ran on through the
 * update and the rollback, so the rows the trial left of them are the ones
 * that are true, and the copy the rollback put back is minutes old.
 *
 * - Their credentials ({@link takeCredentials}). A session started again in
 *   the trial holds the one minted for that start, which the copy does not
 *   know: its machine then stopped it, and its work item failed. One the
 *   trial revoked or replaced stays revoked.
 * - Everything else that is theirs ({@link takeWork}): what was sent to them
 *   and by them, what they asked, their work items and workspaces, delegates
 *   they queued. A row the trial added goes in, one it changed is
 *   written over, one it took away goes.
 *
 * Every row is read by this build's own schema (forget.ts), as the trial's
 * may differ: a value it can't read leaves the row the copy had. What the
 * build that was undone may have broken is not taken: a session, its work
 * item or a message that failed in the trial is as it was before it, and is
 * tried again.
 */
import type { Database } from "bun:sqlite";
import { getTableName, type SQL, sql } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { LIVE } from "../work-item-state";
import {
  cascadesOf,
  putRowsBack,
  putRowsOver,
  type Root,
  rowsAt,
  rowsUnder,
  type SchemaTables,
} from "./forget";
import { OWNED_ROWS, type OwnedRow } from "./owned-rows";
import {
  artifacts,
  continuations,
  instances,
  queuedTaskStarts,
  queuedWorkItems,
  sentMessageBodies,
  sentMessages,
  sessionIdentities,
  treeStops,
  workItems,
  workspaces,
} from "./schema";

type Store = BunSQLiteDatabase & { $client: Database };

const name = (identifier: string): SQL => sql`${sql.identifier(identifier)}`;

/** The columns of `table` in the trial's schema; none for a table a later build dropped. */
export const trialColumns = (trial: Store, table: string): string[] =>
  trial.$client
    .query<{ name: string }, [string]>("select name from pragma_table_info(?)")
    .all(table)
    .map((column) => column.name);

/**
 * Every session of `db` as the trial left its credentials: by hash, installed
 * and on its way, and none for a session it left none. Whole or not at all: a
 * trial whose schema keeps them some other way says nothing this build reads.
 */
export const takeCredentials = (
  db: Store,
  trial: Store,
  tables: SchemaTables
): void => {
  const table = getTableName(sessionIdentities);
  const kept = new Set(trialColumns(trial, table));
  if (
    ![
      sessionIdentities.instanceId,
      sessionIdentities.credentialHash,
      sessionIdentities.pendingHash,
    ].every((column) => kept.has(column.name))
  ) {
    throw new Error("its sessions' credentials are kept some other way");
  }
  const rows = rowsAt(trial, [
    {
      table,
      where: sql`${name(sessionIdentities.instanceId.name)} in (select id from now.instances)`,
    },
  ]);
  db.transaction((tx) => {
    tx.delete(sessionIdentities).run();
    putRowsBack(tx, rows, tables);
  });
};

/** Columns naming the session a row is of, beside those that go with a session (owned-rows.ts `drop`): its work, and what it has under way. */
const WORKED: readonly OwnedRow["column"][] = [
  workItems.instanceId,
  queuedWorkItems.parentInstanceId,
  queuedTaskStarts.parentInstanceId,
  continuations.sourceInstanceId,
  treeStops.instanceId,
];

/** Tables whose rows stay here though the trial has them no more: a project deleted in it took its work items, and is back. */
const NEVER_GONE: ReadonlySet<string> = new Set([getTableName(workItems)]);

/**
 * What each send says, most of a hub's database: written as its send is,
 * which brings it or takes it along, and again only while that is pending.
 * So no other is read, or a hub of a gigabyte starts 20 s later (300,000
 * sends of 4 KB, 2026-12-25).
 */
const SEND_WORDS = getTableName(sentMessageBodies);

/** One table of the sessions' own, and whether its row `"table"` is of a session (or hangs off a row) that `schema`, one of the two databases, has. */
interface Own {
  readonly of: (row: SQL, schema: "main" | "now") => SQL;
  readonly table: string;
}

/** Every table of the sessions' own: those naming a session, and those that hang off one by a key that deletes. */
const ownTables = (db: Store): Own[] => {
  const columns = [
    ...(OWNED_ROWS as readonly OwnedRow[]).flatMap(({ column, drop }) =>
      drop === "delete" ? [column] : []
    ),
    ...WORKED,
  ];
  const own = new Map<string, Own>();
  const add = (one: Own): void => {
    const had = own.get(one.table);
    own.set(
      one.table,
      had
        ? {
            table: one.table,
            of: (row, schema) =>
              sql`(${had.of(row, schema)} or ${one.of(row, schema)})`,
          }
        : one
    );
  };
  for (const column of columns) {
    add({
      table: getTableName(column.table),
      of: (row, schema) =>
        sql`${row}.${name(column.name)} in (select id from ${name(schema)}.instances)`,
    });
  }
  const edges = cascadesOf(db);
  const above = new Set([getTableName(instances), ...own.keys()]);
  for (const parent of above) {
    for (const edge of edges.filter((one) => one.parent === parent)) {
      if (own.has(edge.child) || edge.child === getTableName(artifacts)) {
        continue;
      }
      own.set(edge.child, {
        table: edge.child,
        of: (row, schema) =>
          sql`exists (select 1 from ${name(schema)}.${name(parent)} as up where ${sql.join(
            edge.to.map(
              (to, at) =>
                sql`up.${name(to)} = ${row}.${name(edge.from[at] ?? "")}`
            ),
            sql` and `
          )})`,
      });
      above.add(edge.child);
    }
  }
  return [...own.values()];
};

/** What the trial left failed that is left as it was here, by table: `row` the trial's, `here` this one's. */
const failedThere = (row: SQL): ReadonlyMap<string, SQL> => {
  const live = sql.join(
    [...LIVE].map((state) => sql`${state}`),
    sql`, `
  );
  return new Map([
    [
      getTableName(instances),
      sql`${row}.status = 'error' and here.status <> 'error'`,
    ],
    [
      getTableName(sentMessages),
      sql`${row}.state = 'failed' and here.state = 'pending' and ${row}.replaced_by is null`,
    ],
    // Its session's failure is the item's; one whose workspace went since can't go on in it.
    [
      getTableName(workItems),
      sql`${row}.state = 'failed' and here.state in (${live})
        and exists (select 1 from main.instances as i join now.instances as was on was.id = i.id
          where i.id = ${row}.instance_id and i.status = 'error' and was.status <> 'error')
        and exists (select 1 from main.workspaces as w where w.id = ${row}.workspace_id and w.state = 'active')`,
    ],
  ]);
};

/** The keys of table `table` in this build's schema, and its other columns, those the trial's has too; undefined when the trial has no such table by those keys. */
const columnsBoth = (
  db: Store,
  trial: Store,
  table: string
): { keys: string[]; others: string[] } | undefined => {
  const there = new Set(trialColumns(trial, table));
  const here = db.$client
    .query<{ name: string; pk: number }, [string]>(
      "select name, pk from pragma_table_info(?)"
    )
    .all(table);
  const keys = here.flatMap((one) => (one.pk > 0 ? [one.name] : []));
  return keys.length > 0 && keys.every((key) => there.has(key))
    ? {
        keys,
        others: here.flatMap((one) =>
          one.pk === 0 && there.has(one.name) ? [one.name] : []
        ),
      }
    : undefined;
};

/** The trial's rows of `table` that differ in one of `others` from the row by their key here, `here` that row: none it left failed ({@link failedThere}). */
const changedThere = (
  table: string,
  here: SQL,
  others: readonly string[]
): SQL => {
  const row = name(table);
  const differs = sql.join(
    others.map((one) => sql`here.${name(one)} is not ${row}.${name(one)}`),
    sql` or `
  );
  const failed = failedThere(row).get(table);
  const open =
    table === SEND_WORDS
      ? sql`${row}.uuid in (select uuid from now.sent_messages where state = 'pending') and `
      : sql``;
  return sql`${open}exists (${here} and (${differs})${failed ? sql` and not (${failed})` : sql``})`;
};

/** What {@link takeWork} came to, in rows. */
export interface WorkTaken {
  added: number;
  changed: number;
  gone: number;
  /** Rows this build's schema or keys did not take. */
  left: number;
}

const total = (counts: Readonly<Record<string, number>>): number =>
  Object.values(counts).reduce((sum, count) => sum + count, 0);

/**
 * What the sessions of `db` did in the trial, taken into it. `trial` has
 * `db`'s file attached as `now` (undone-trial.ts), so the rows that differ
 * are found where they are, by key, and only those are read.
 */
export const takeWork = (
  db: Store,
  trial: Store,
  tables: SchemaTables
): WorkTaken => {
  const added: Root[] = [];
  const changed: Root[] = [];
  const gone: { keys: string[]; rows: unknown[][]; table: string }[] = [];
  /** Finds what differs in `table`, `of` its rows when given; `never` a kind of difference not looked for. */
  const look = (
    table: string,
    of: Own["of"] | undefined,
    never: ReadonlySet<"added" | "changed" | "gone">
  ): void => {
    const both = columnsBoth(db, trial, table);
    if (!both) {
      return;
    }
    const { keys, others } = both;
    const row = name(table);
    const isSame = sql.join(
      keys.map((key) => sql`here.${name(key)} = ${row}.${name(key)}`),
      sql` and `
    );
    const here = sql`select 1 from now.${row} as here where ${isSame}`;
    if (!never.has("added")) {
      const its = of ? of(row, "now") : sql`1`;
      added.push({ table, where: sql`${its} and not exists (${here})` });
    }
    if (!never.has("changed") && others.length > 0) {
      changed.push({ table, where: changedThere(table, here, others) });
    }
    if (!never.has("gone") && of) {
      const rows = trial.values<unknown[]>(
        sql`select ${sql.join(
          keys.map((key) => sql`here.${name(key)}`),
          sql`, `
        )} from now.${row} as here where ${of(sql`here`, "main")}
          and not exists (select 1 from main.${row} where ${isSame})`
      );
      if (rows.length > 0) {
        gone.push({ keys, rows, table });
      }
    }
  };
  const own = ownTables(db);
  for (const { of, table } of own) {
    look(
      table,
      of,
      new Set([
        ...(NEVER_GONE.has(table) ? (["gone"] as const) : []),
        ...(table === SEND_WORDS ? (["added", "gone"] as const) : []),
      ])
    );
  }
  // A new session's own row, and what else is new with it, is undone-trial.ts `bringOver`'s.
  look(getTableName(instances), undefined, new Set(["added", "gone"]));
  look(getTableName(workspaces), undefined, new Set(["gone"]));
  look(
    getTableName(artifacts),
    (row, schema) =>
      sql`${row}.${name(artifacts.instanceId.name)} in (select id from ${name(schema)}.instances)`,
    new Set(["changed", "gone"])
  );
  const news = rowsUnder(trial, added);
  const over = rowsAt(trial, changed);
  return db.transaction((tx): WorkTaken => {
    let went = 0;
    for (const { keys, rows, table } of gone) {
      for (const row of rows) {
        went += tx.all(
          sql`delete from ${name(table)} where ${sql.join(
            keys.map((key, at) => sql`${name(key)} = ${row[at]}`),
            sql` and `
          )} returning 1`
        ).length;
      }
    }
    const put = putRowsBack(tx, news, tables);
    const written = putRowsOver(tx, over, tables);
    return {
      added: total(put.back),
      changed: written.put,
      gone: went,
      left: put.held.length + written.left,
    };
  });
};
