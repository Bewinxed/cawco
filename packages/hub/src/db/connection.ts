/**
 * EVERY QUERY OF THE HUB IS BUILT AND COMPILED CHEAPLY, WHOEVER WRITES IT.
 * drizzle 0.45 works a query out from nothing on each run: its dialect makes
 * a tree of small objects for every column named, joins their text through a
 * merge of objects per chunk, and its Bun driver compiles the text afresh
 * (`client.prepare`). In the hub's own CPU profiles of 2026-12-22/23 that was
 * 33% of its thread, against 17% running the statements; a session's whole
 * row cost 175 µs to read, 3 of them SQLite's.
 *
 * {@link openDrizzle} is the one way the hub opens drizzle (the lint rule
 * scripts/lint/drizzle-one-door.grit), so a query written as drizzle's docs
 * write it gets four things with no `.prepare()` of its own:
 * - its text is made in one pass over drizzle's tree ({@link
 *   OnePassDialect.sqlToQuery}). A chunk this file does not name is handed
 *   to drizzle by itself, so what it renders is always drizzle's own text;
 * - the columns it selects are named from text kept per column ({@link
 *   OnePassDialect.buildSelectQuery});
 * - its statement is Bun's cached one (`client.query`, as drizzle 1.0's Bun
 *   driver asks for it), compiled once while it stays among the
 *   {@link STATEMENTS_KEPT} last used;
 * - its rows are read by one list of readers ({@link FlatRowsQuery}).
 *
 * It extends the classes drizzle exports and patches nothing. `.prepare()`
 * still saves the tree, for a query that runs many times a second.
 */

import { Database, type Statement } from "bun:sqlite";
import {
  Column,
  getTableColumns,
  is,
  Param,
  Placeholder,
  SQL,
  sql,
  Table,
} from "drizzle-orm";
import { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import {
  PreparedQuery,
  SQLiteBunSession,
} from "drizzle-orm/bun-sqlite/session";
import { NoopLogger } from "drizzle-orm/logger";
import type { ExtractTablesWithRelations } from "drizzle-orm/relations";
import {
  type DriverValueDecoder,
  Name,
  type Query,
  type QueryWithTypings,
  StringChunk,
} from "drizzle-orm/sql/sql";
import { SQLiteColumn } from "drizzle-orm/sqlite-core/columns/common";
import { SQLiteSyncDialect } from "drizzle-orm/sqlite-core/dialect";
import type { SQLiteSelectConfig } from "drizzle-orm/sqlite-core/query-builders/select.types";
import type {
  PreparedQueryConfig,
  SQLiteExecuteMethod,
} from "drizzle-orm/sqlite-core/session";
import { Subquery } from "drizzle-orm/subquery";

type SelectedFields = NonNullable<SQLiteSelectConfig["fieldsFlat"]>;

/** A statement's text and its values, as they are written out. */
interface Written {
  params: unknown[];
  text: string;
}

/** How a field stands in what a query selects: drizzle's `cast` of a bigint kept as numeric is drizzle's to write. */
const CAST_COLUMN = "SQLiteNumericBigInt";

class OnePassDialect extends SQLiteSyncDialect {
  /** Each table's and column's own text, as drizzle writes it. */
  readonly #names = new WeakMap<object, string>();
  /** Each column's name without its table's: how a select of one table names it. */
  readonly #alone = new WeakMap<object, string>();

  override sqlToQuery(tree: SQL, invokeSource?: "indexes"): QueryWithTypings {
    if (invokeSource) {
      return super.sqlToQuery(tree, invokeSource);
    }
    const written: Written = { params: [], text: "" };
    this.#write(tree, written);
    return { params: written.params, sql: written.text };
  }

  /**
   * drizzle's own select, its columns handed over already named: a run of
   * the query's own columns is one piece of text, and any other field (an
   * expression, a subquery, a column of a table the query does not read,
   * which drizzle refuses) is drizzle's as it was.
   */
  override buildSelectQuery(config: SQLiteSelectConfig): SQL {
    return super.buildSelectQuery({
      ...config,
      fieldsFlat: this.#selected(config),
    });
  }

  #selected({ fields, fieldsFlat, joins, table }: SQLiteSelectConfig) {
    const tables: unknown[] = [table];
    for (const join of joins ?? []) {
      tables.push(join.table);
    }
    const names = tables.length === 1 ? this.#alone : this.#names;
    const selected: SelectedFields = [];
    let run = "";
    const endRun = () => {
      if (run) {
        selected.push({ field: sql.raw(run), path: [] });
        run = "";
      }
    };
    const add = (name: string, field: unknown): void => {
      if (field instanceof SQLiteColumn) {
        if (field.columnType !== CAST_COLUMN && tables.includes(field.table)) {
          run += `${run && ", "}${this.#nameOf(field, names)}`;
          return;
        }
      } else if (!(
        is(field, SQL) ||
        is(field, SQL.Aliased) ||
        is(field, Subquery)
      )) {
        if (field instanceof Object) {
          addAll(is(field, Table) ? getTableColumns(field) : field);
        }
        return;
      }
      endRun();
      selected.push({ field, path: [name] });
    };
    const addAll = (record: object): void => {
      for (const [name, field] of Object.entries(record)) {
        add(name, field);
      }
    };
    if (fieldsFlat) {
      for (const { field, path } of fieldsFlat) {
        add(path.join("->"), field);
      }
    } else {
      addAll(fields);
    }
    endRun();
    return selected;
  }

  /** `named`'s text as `names` keeps it, made once. */
  #nameOf(named: Column | Table, names = this.#names): string {
    let name = names.get(named);
    if (name === undefined) {
      name =
        names === this.#alone && is(named, Column)
          ? this.escapeName(named.name)
          : super.sqlToQuery(sql`${named}`).sql;
      names.set(named, name);
    }
    return name;
  }

  /** Writes `chunk` as drizzle's `buildQueryFromSourceParams` does, in its order of cases. */
  #write(chunk: unknown, written: Written): void {
    if (chunk instanceof StringChunk) {
      written.text += chunk.value.join("");
    } else if (chunk instanceof Name) {
      written.text += this.escapeName(chunk.value);
    } else if (Array.isArray(chunk)) {
      written.text += "(";
      for (const [at, one] of chunk.entries()) {
        written.text += at > 0 ? ", " : "";
        this.#write(one, written);
      }
      written.text += ")";
    } else if (
      chunk instanceof SQL &&
      !Reflect.get(chunk, "shouldInlineParams")
    ) {
      for (const one of chunk.queryChunks) {
        this.#write(one, written);
      }
    } else if (chunk instanceof Column || chunk instanceof Table) {
      written.text += this.#nameOf(chunk);
    } else if (chunk !== undefined) {
      this.#writeValue(chunk, written);
    }
  }

  /** Writes a value where it stands, or hands drizzle a chunk {@link #write} has no case for. */
  #writeValue(chunk: unknown, written: Written): void {
    if (chunk instanceof Param && !is(chunk.value, Placeholder)) {
      const value =
        chunk.value === null
          ? null
          : chunk.encoder.mapToDriverValue(chunk.value);
      if (is(value, SQL)) {
        this.#write(value, written);
        return;
      }
      written.text += "?";
      written.params.push(value);
    } else if (chunk instanceof Object) {
      const { params, sql: text } = super.sqlToQuery(sql`${chunk}`);
      written.text += text;
      written.params.push(...params);
    } else {
      written.text += "?";
      written.params.push(chunk);
    }
  }
}

/**
 * How many statements each connection of this thread keeps compiled, the
 * last used. Bun's own is 20, and the hub asks about 1,100 different queries,
 * a list of ids of each length being one more. A kept statement weighs 2 KB
 * (one column) to 40 KB (a session's 66), measured on Bun 1.4.5.
 */
// @limit measured: the hub's ~1,100 query sites with room for its lists' lengths, at 2 to 40 KB each
const STATEMENTS_KEPT = 2000;
// Bun's documented setting (docs/runtime/sqlite.mdx), which its types leave out.
Object.assign(Database, { MAX_QUERY_CACHE_SIZE: STATEMENTS_KEPT });

const NO_LOG = new NoopLogger();

/** Reads one stored value as its field's type; undefined where the stored value is it. */
type ReadValue = ((value: unknown) => unknown) | undefined;

interface Read {
  name: string;
  read: ReadValue;
}

const asStored = Column.prototype.mapFromDriverValue;

/** What drizzle reads a selected field's value with (its `mapResultRow`): the column, or the expression's own decoder. */
const readerOf = (field: SelectedFields[number]["field"]): ReadValue => {
  if (is(field, Column)) {
    return field.mapFromDriverValue === asStored
      ? undefined
      : (value) => field.mapFromDriverValue(value);
  }
  let expression: object = field;
  if (is(field, SQL.Aliased)) {
    expression = field.sql;
  } else if (is(field, Subquery)) {
    expression = field._.sql;
  }
  const decoder: DriverValueDecoder<unknown, unknown> = Reflect.get(
    expression,
    "decoder"
  );
  return (value) => decoder.mapFromDriverValue(value);
};

/**
 * drizzle's prepared query for rows whose every field stands at the top (a
 * select of one table, or of named fields): how each value is read is worked
 * out once a query, where drizzle's `mapResultRow` works it out for every
 * value of every row.
 */
class FlatRowsQuery<
  T extends Omit<PreparedQueryConfig, "run">,
> extends PreparedQuery<T> {
  readonly #selected: SelectedFields;
  #reads: Read[] | undefined;

  constructor(
    statement: Statement,
    query: Query,
    fields: SelectedFields,
    executeMethod: SQLiteExecuteMethod
  ) {
    super(statement, query, NO_LOG, fields, executeMethod, true);
    this.#selected = fields;
  }

  override all(given?: Record<string, unknown>): T["all"] {
    return this.#rows(given).map((row) => this.#rowOf(row));
  }

  override get(given?: Record<string, unknown>): T["get"] {
    const [row] = this.#rows(given);
    return row && this.#rowOf(row);
  }

  #rows(given: Record<string, unknown> | undefined): unknown[][] {
    return this.values(given) as unknown[][];
  }

  #rowOf(row: unknown[]): Record<string, unknown> {
    this.#reads ??= this.#selected.map(({ field, path }) => ({
      name: path[0] ?? "",
      read: readerOf(field),
    }));
    const made: Record<string, unknown> = {};
    for (const [at, { name, read }] of this.#reads.entries()) {
      const value = row[at];
      made[name] = value === null || !read ? value : read(value);
    }
    return made;
  }
}

class KeptStatementsSession extends SQLiteBunSession<
  Record<string, never>,
  ExtractTablesWithRelations<Record<string, never>>
> {
  readonly #client: Database;

  constructor(client: Database, dialect: SQLiteSyncDialect) {
    super(client, dialect, undefined);
    this.#client = client;
  }

  /** drizzle's own, but for `client.query` where it asks `client.prepare`, and flat rows read by {@link FlatRowsQuery}. */
  override prepareQuery<T extends Omit<PreparedQueryConfig, "run">>(
    query: Query,
    fields: SelectedFields | undefined,
    executeMethod: SQLiteExecuteMethod,
    isResponseInArrayMode: boolean,
    customResultMapper?: (rows: unknown[][]) => unknown
  ): PreparedQuery<T> {
    const statement = this.#client.query(query.sql);
    if (fields?.every(({ path }) => path.length === 1) && !customResultMapper) {
      return new FlatRowsQuery<T>(statement, query, fields, executeMethod);
    }
    return new PreparedQuery<T>(
      statement,
      query,
      NO_LOG,
      fields,
      executeMethod,
      isResponseInArrayMode,
      customResultMapper
    );
  }
}

/** Opens drizzle on `client`: the one way the hub does. */
export const openDrizzle = (
  client: Database
): BunSQLiteDatabase & { $client: Database } => {
  const dialect = new OnePassDialect();
  const session = new KeptStatementsSession(client, dialect);
  return Object.assign(
    new BunSQLiteDatabase("sync", dialect, session, undefined),
    { $client: client }
  );
};
