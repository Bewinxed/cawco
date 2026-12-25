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
import { getTableName, type SQL, sql } from "drizzle-orm";
import { LIVE } from "../work-item-state";
import { cascadesOf, putRowsBack, rowsAt, type SchemaTables } from "./forget";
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
import {
  type Look,
  name,
  type RowsTaken,
  type Store,
  takeRows,
  trialColumns,
} from "./trial-rows";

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

/** One table of the sessions' own: its row `"table"` is of a session (or hangs off a row) that `schema` has. */
type Own = Required<Pick<Look, "of" | "table">>;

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

/** Which of the trial's changed rows of `table` are taken: none it left failed ({@link failedThere}), and a send's words while it is pending. */
const changesTaken = (table: string): Look["changed"] => {
  if (table === SEND_WORDS) {
    return (row) =>
      sql`${row}.uuid in (select uuid from now.sent_messages where state = 'pending')`;
  }
  return (row) => {
    const failed = failedThere(row).get(table);
    return failed ? sql`not (${failed})` : undefined;
  };
};

/**
 * What the sessions of `db` did in the trial, taken into it. `trial` has
 * `db`'s file attached as `now` (undone-trial.ts).
 */
export const takeWork = (
  db: Store,
  trial: Store,
  tables: SchemaTables
): RowsTaken =>
  takeRows(db, trial, tables, [
    ...ownTables(db).map(({ of, table }): Look => ({
      changed: changesTaken(table),
      never: [
        ...(NEVER_GONE.has(table) ? (["gone"] as const) : []),
        ...(table === SEND_WORDS ? (["added", "gone"] as const) : []),
      ],
      of,
      table,
    })),
    // A new session's own row, and what else is new with it, is undone-trial.ts `bringOver`'s.
    {
      changed: changesTaken(getTableName(instances)),
      never: ["added", "gone"],
      table: getTableName(instances),
    },
    { never: ["gone"], table: getTableName(workspaces) },
    {
      never: ["changed", "gone"],
      of: (row, schema) =>
        sql`${row}.${name(artifacts.instanceId.name)} in (select id from ${name(schema)}.instances)`,
      table: getTableName(artifacts),
    },
  ]);
