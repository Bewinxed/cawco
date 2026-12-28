/**
 * THE CONTROL CONNECTION READS BY KEY, AND SAYS SO AT RUNTIME. The hub's own
 * connection serves the thread every request, machine frame and timer waits
 * on; a statement on it that reads a large table whole costs that table on
 * every run. On 2026-11-18/19 such reads (a beat's reconcile filtered on an
 * unindexed column, a find's names rebuilt from every row) kept the hub's
 * thread pinned (tsk-391). A lint rule refuses an unkeyed `.all()` in the
 * source (scripts/lint/control-loop-keyed-reads.grit); a `where` SQLite still
 * answers by scanning, and raw SQL, only the plan shows.
 *
 * So once the hub listens ({@link StatementPlans.arm}), each statement the
 * connection prepares is explained once (`EXPLAIN QUERY PLAN`,
 * sqlite.org/eqp.html: "SCAN" is a full scan of a table or an index,
 * "SEARCH" a read by key). One that scans a large table without a `LIMIT`
 * is told to whoever hears it: the hub's law `control-reads-keyed`
 * (core invariant.ts), which logs it by name and files it as a defect task
 * (law-tasks.ts).
 *
 * SQLite keeps no statistics here (nothing runs ANALYZE), so a plan is the
 * same on a new hub's empty table as on a large one's: a scan is told by
 * what the statement could use, never by how many rows there are. Two plans
 * say SCAN and read no table whole:
 * - `where state = ?` explained with nothing bound, over a partial index of
 *   `state = 'pending'`: SQLite can't tell the index holds the rows asked
 *   for until it is handed the value, and plans the run again once it is. So
 *   a statement with parameters that scans is judged as it first runs, on
 *   the values it runs with.
 * - a scan of a {@link QUEUES} index, whole, is of what is owed alone.
 *
 * A statement prepared before the hub listens and kept (a store's own
 * `.prepare()`, made as the store is) is asked for once, then only run: it is
 * judged as it first runs from then on, so what only the boot ran is not.
 *
 * A statement is known by its text with each list of
 * parameters made one (`IN (?, ?, ?)` is `IN (?)`), so a lookup of three ids
 * and one of three hundred are explained once between them; at most
 * {@link EXPLAINED_MOST} are kept.
 */
import type { Database, SQLQueryBindings, Statement } from "bun:sqlite";
import { isRecord } from "@cawco/core/is-record";

/**
 * The tables whose whole read costs the hub: the ones that grow with the
 * fleet's history (157 MB of sessions, 188 MB of send bodies, 118 MB of
 * doc updates and 84 MB of delegate events on the live hub, 2026-11-19).
 */
const LARGE_TABLES = [
  "instances",
  "instance_tooling",
  "instance_conversations",
  "sent_messages",
  "sent_message_bodies",
  "work_items",
  "work_item_texts",
  "work_item_commits",
  "work_item_files",
  "delegate_events",
  "completed_turns",
  "artifacts",
  "artifact_updates",
  "artifact_changes",
  "turn_usage",
  "usage_buckets",
  "usage_limit_history",
  "limit_events",
  "session_lines",
  "capability_calls",
  "tool_call_keys",
  "inbound_events",
  "task_runs",
] as const;

/** A table whose whole read costs the hub: an empty list never reaches a read of one (in-array.ts). */
export type LargeTable = (typeof LARGE_TABLES)[number];

const LARGE: ReadonlySet<string> = new Set(LARGE_TABLES);

/**
 * The partial indexes that hold a large table's rows only while something is
 * owed on them (db/schema.ts): each row leaves as it is handled, so reading
 * one whole costs what waits, never the table. A partial index that keeps
 * its rows (every page of a project) is none.
 */
const QUEUES: ReadonlySet<string> = new Set([
  "artifacts_answers_to_send",
  "artifacts_marks_to_deliver",
  "artifacts_may_wait",
  "delegate_events_pending",
  "inbound_events_unprocessed",
  "instances_ends_owed",
  "instances_spawn_owed",
  "sent_messages_pending",
]);

/** How many statements' plans are kept as explained: past it, new ones go unexplained, and the log says so once. */
const EXPLAINED_MOST = 5000;

/** What a statement reads its rows by, as SQLite planned it (`EXPLAIN QUERY PLAN`'s `detail`). */
const SCAN = /^SCAN (\w+)(?: USING (?:COVERING )?INDEX (\w+))?/u;
/** A list of bound parameters, however long: one key for every length. */
const PARAMETER_LIST = /\(\s*\?(?:\s*,\s*\?)*\s*\)/gu;
/** What only reads or writes by statement and is no query: nothing to explain. */
const NOT_A_QUERY =
  /^\s*(?:PRAGMA|BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE|CREATE|DROP|ALTER|ANALYZE|VACUUM|ATTACH|DETACH|EXPLAIN)\b/iu;
/** What runs a prepared statement, each with its values. */
const RUNS = ["all", "get", "iterate", "run", "values"] as const;
const LIMITED = /\bLIMIT\b/iu;

/** A statement that reads a large table whole. */
export interface StatementScan {
  /** The plan's own line for it, as SQLite said it. */
  detail: string;
  /** The statement, as the connection was handed it. */
  sql: string;
  table: string;
}

export interface StatementPlans {
  /** From now on, each statement prepared or run is explained once: what the hub ran before it listened (its migrations, its boot) is not. */
  arm: () => void;
  /** Hears each scan found; those found before it are heard at once. */
  hear: (listener: (scan: StatementScan) => void) => void;
}

/** The large table `sql`'s plan reads whole, when it reads one so; undefined when it reads by key. */
const scanOf = (
  explain: () => string[],
  sql: string
): StatementScan | undefined => {
  if (NOT_A_QUERY.test(sql) || LIMITED.test(sql)) {
    return;
  }
  let plan: string[];
  try {
    plan = explain();
  } catch {
    // A statement SQLite cannot explain alone (one of several in a string):
    // its own run fails or answers as it would have.
    return;
  }
  for (const detail of plan) {
    const [, table, index] = SCAN.exec(detail) ?? [];
    if (table && LARGE.has(table) && !(index && QUEUES.has(index))) {
      return { detail, sql, table };
    }
  }
};

/**
 * Explains each statement `client` prepares, once, from {@link
 * StatementPlans.arm} on ({@link scanOf}).
 */
export const explainStatements = (client: Database): StatementPlans => {
  const explained = new Set<string>();
  /** The statements looked at: Bun hands the same one out again for the same text (connection.ts). */
  const looked = new WeakSet<Statement>();
  /** The statements prepared before `arm`, each with its text: let go once armed. */
  const early = new Map<Statement, string>();
  const listeners: ((scan: StatementScan) => void)[] = [];
  const found: StatementScan[] = [];
  let armed = false;
  let full = false;
  const prepare = client.prepare.bind(client);
  const query = client.query.bind(client);
  /**
   * Each line of `sql`'s plan, as SQLite says it, with `values` bound. The EXPLAIN statement is
   * finalized as soon as it is read: on Bun 1.4.4 (SQLite 3.53.4) an
   * `EXPLAIN QUERY PLAN` of a write, read whole by `.all()`, still counts as
   * a write in progress on the connection until it is finalized, so every
   * COMMIT until the collector took it failed "cannot commit transaction -
   * SQL statements in progress" (a session's credential ACK and a landing,
   * 2026-11-19).
   */
  const explain = (sql: string, values: SQLQueryBindings[] = []): string[] => {
    const statement = prepare(`EXPLAIN QUERY PLAN ${sql}`);
    try {
      return statement
        .all(...values)
        .flatMap((row) =>
          isRecord(row) && typeof row.detail === "string" ? [row.detail] : []
        );
    } finally {
      statement.finalize();
    }
  };

  const tell = (scan: StatementScan): void => {
    found.push(scan);
    for (const listener of listeners) {
      listener(scan);
    }
  };

  /** Whether the statement `sql` is still to be explained: true once for each, and for none past {@link EXPLAINED_MOST}. */
  const first = (sql: string): boolean => {
    const key = sql.replace(PARAMETER_LIST, "(?)");
    if (explained.has(key)) {
      return false;
    }
    if (explained.size >= EXPLAINED_MOST) {
      if (!full) {
        full = true;
        console.warn(
          `[db] ${EXPLAINED_MOST} statements explained on the hub's connection; new ones go unexplained until it restarts`
        );
      }
      return false;
    }
    explained.add(key);
    return true;
  };

  /** Hands `judge` the values `statement` next runs with, once, ahead of the run. */
  const asNextRun = (
    statement: Statement,
    judge: (values: SQLQueryBindings[]) => void
  ): void => {
    const own = RUNS.map((name) => [name, statement[name]] as const);
    for (const [name, run] of own) {
      Object.assign(statement, {
        [name]: (...values: SQLQueryBindings[]) => {
          for (const [each, was] of own) {
            Object.assign(statement, { [each]: was });
          }
          judge(values);
          return Reflect.apply(run, statement, values);
        },
      });
    }
  };

  /** `sql` judged on the values it is run with. */
  const judgeWith = (sql: string, values: SQLQueryBindings[]): void => {
    const scan = scanOf(() => explain(sql, values), sql);
    if (scan) {
      tell(scan);
    }
  };

  const look = (statement: Statement, sql: string): void => {
    if (!armed) {
      early.set(statement, sql);
      return;
    }
    if (looked.has(statement)) {
      return;
    }
    looked.add(statement);
    if (!first(sql)) {
      return;
    }
    const scan = scanOf(() => explain(sql), sql);
    if (!scan) {
      return;
    }
    if (statement.paramsCount > 0) {
      // Its plan scans with nothing bound: judged on what it is run with.
      asNextRun(statement, (values) => judgeWith(sql, values));
    } else {
      tell(scan);
    }
  };

  Object.assign(client, {
    prepare: (sql: string, ...rest: unknown[]): Statement => {
      const statement = Reflect.apply(prepare, client, [sql, ...rest]);
      look(statement, sql);
      return statement;
    },
    query: (sql: string): Statement => {
      const statement = query(sql);
      look(statement, sql);
      return statement;
    },
  });

  return {
    arm: () => {
      armed = true;
      for (const [statement, sql] of early) {
        asNextRun(statement, (values) => {
          if (first(sql)) {
            judgeWith(sql, values);
          }
        });
      }
      early.clear();
    },
    hear: (listener) => {
      listeners.push(listener);
      for (const scan of found) {
        listener(scan);
      }
    },
  };
};
