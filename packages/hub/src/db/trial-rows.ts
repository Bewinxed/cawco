/**
 * Rows of the database an update's trial left, taken into the one its
 * rollback put back (undone-trial.ts): found where they are, by key, and only
 * those that differ are read, each through this build's own schema
 * (forget.ts), as the trial's may be another. What a table's rows are taken
 * for is its caller's: the sessions' own (trial-work.ts), and what the hub
 * had already done (trial-done.ts).
 */
import type { Database } from "bun:sqlite";
import { type SQL, sql } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import {
  putRowsBack,
  putRowsOver,
  type Root,
  rowsAt,
  rowsUnder,
  type SchemaTables,
} from "./forget";

export type Store = BunSQLiteDatabase & { $client: Database };

export const name = (identifier: string): SQL =>
  sql`${sql.identifier(identifier)}`;

/** The columns of `table` in the trial's schema; none for a table a later build dropped. Its own (`main`): the pragma would else answer for a table of `now`'s. */
export const trialColumns = (trial: Store, table: string): string[] =>
  trial.$client
    .query<{ name: string }, [string]>(
      "select name from pragma_table_info(?, 'main')"
    )
    .all(table)
    .map((column) => column.name);

/** The keys of table `table` in this build's schema, and its other columns, those the trial's has too; undefined when the trial has no such table by those keys. */
export const columnsBoth = (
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

/** One table looked through, and which of its rows are taken. */
export interface Look {
  /** Which of the trial's changed rows are taken, `row` the trial's and `here` this one's; every one when left out. */
  readonly changed?: (row: SQL) => SQL | undefined;
  /** The kinds of difference not looked for. */
  readonly never?: readonly ("added" | "changed" | "gone")[];
  /**
   * Whether row `row` is one of what the look is for, as `schema` has it:
   * the trial's `main`, or `now`, this one. An added row is taken when it is
   * by `now`, and a row goes when it is by `main`. Every added row and none
   * that went when left out.
   */
  readonly of?: (row: SQL, schema: "main" | "now") => SQL;
  readonly table: string;
}

/** What {@link takeRows} came to, in rows. */
export interface RowsTaken {
  added: number;
  changed: number;
  gone: number;
  /** Rows this build's schema or keys did not take. */
  left: number;
  /** The tables not wholly taken: with a row left, or that the trial keeps some other way. */
  short: ReadonlySet<string>;
}

const total = (counts: Readonly<Record<string, number>>): number =>
  Object.values(counts).reduce((sum, count) => sum + count, 0);

/** The rows that went in the trial: their keys, and the values of them. */
interface Gone {
  readonly keys: readonly string[];
  readonly rows: readonly unknown[][];
  readonly table: string;
}

/** What `look` finds that differs; undefined when the trial keeps its table some other way. */
const differing = (
  db: Store,
  trial: Store,
  { changed, never = [], of, table }: Look
): { added?: Root; changed?: Root; gone?: Gone } | undefined => {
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
  const found: ReturnType<typeof differing> = {};
  if (!never.includes("added")) {
    found.added = {
      table,
      where: sql`${of ? of(row, "now") : sql`1`} and not exists (${here})`,
    };
  }
  if (!never.includes("changed") && others.length > 0) {
    const differs = sql.join(
      others.map((one) => sql`here.${name(one)} is not ${row}.${name(one)}`),
      sql` or `
    );
    const taken = changed?.(row);
    found.changed = {
      table,
      where: sql`exists (${here} and (${differs})${taken ? sql` and ${taken}` : sql``})`,
    };
  }
  if (!never.includes("gone") && of) {
    found.gone = {
      keys,
      rows: trial.values<unknown[]>(
        sql`select ${sql.join(
          keys.map((key) => sql`here.${name(key)}`),
          sql`, `
        )} from now.${row} as here where ${of(sql`here`, "main")}
          and not exists (select 1 from main.${row} where ${isSame})`
      ),
      table,
    };
  }
  return found;
};

/**
 * What differs in the tables of `looks` between `db` and what the trial left,
 * taken into it: a row the trial added goes in, with what hangs off it, one
 * it changed is written over, and one it took away goes. `trial` has `db`'s
 * file attached as `now`.
 */
export const takeRows = (
  db: Store,
  trial: Store,
  tables: SchemaTables,
  looks: readonly Look[]
): RowsTaken => {
  const added: Root[] = [];
  const changed: Root[] = [];
  const gone: Gone[] = [];
  const short = new Set<string>();
  for (const look of looks) {
    const found = differing(db, trial, look);
    if (!found) {
      short.add(look.table);
      continue;
    }
    added.push(...(found.added ? [found.added] : []));
    changed.push(...(found.changed ? [found.changed] : []));
    gone.push(...(found.gone ? [found.gone] : []));
  }
  const news = rowsUnder(trial, added);
  const over = rowsAt(trial, changed);
  return db.transaction((tx): RowsTaken => {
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
    const left = [...put.held.map((row) => row.table), ...written.left];
    for (const table of left) {
      short.add(table);
    }
    return {
      added: total(put.back),
      changed: written.put,
      gone: went,
      left: left.length,
      short,
    };
  });
};
