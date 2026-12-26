/**
 * Read-only SQL over a transcript index: what an agent's `find` runs with
 * `sql`, and what `describe` reads (hub find-tool.ts). Subpath export
 * `@cawco/jsonl-parser/log-query`; the hub checks a statement's shape with
 * it ({@link checkShape}) and each machine's query reader runs it
 * ({@link LogIndex}, agent search/host.ts).
 *
 * An agent's statement reads three views and nothing else:
 *
 * - `events`: one row per record of the index's `docs`, its structure and
 *   none of its words ({@link EVENTS});
 * - `calls`: one row per tool a record called;
 * - `matched`: the records `query`'s words match, with a score.
 *
 * Words stay with find's engine: no statement can read, test or build on a
 * record's text, thinking or tool output, because no view holds them. The
 * secret filter recognises a secret by its shape in whole sentences (hub
 * secret-filter.ts), and SQL over words defeats it two ways, both probed
 * for the spec (tsk-644, probes p1 and p11): an expression returns a secret
 * in a form no pattern sees (`CAST(text AS BLOB)`), and predicates alone
 * spell one out a character a statement (`text GLOB '????a*'`). SQLite's
 * authorizer names which columns and functions a statement uses, never
 * where (https://www.sqlite.org/c3ref/set_authorizer.html), so no list of
 * allowed functions closes the second. A row that selects `ref` brings its
 * record's words instead ({@link LogIndex.run}), which the hub filters.
 *
 * Each view's rows are the sessions of a scope table the hub fills per
 * query ({@link LogScope}): a purged session, a summariser's and any other
 * session find leaves out is in no scope, so in no row, count or match,
 * while the index still holds its words.
 *
 * What holds a statement to that (SQLite's own untrusted-SQL precautions,
 * https://www.sqlite.org/security.html §1.1):
 *
 * 1. The connection: `node:sqlite` opened `readOnly`, `limits.length`
 *    at SQLite's high-security 1,000,000 bytes and `limits.attach` 0.
 *    bun:sqlite, which the index's writer and its search readers use, has
 *    no authorizer and no limits (Bun 1.4.4); both modules are Bun's own and
 *    share its SQLite. `PRAGMA query_only` is left off: it refuses the
 *    temporary scope table and views too. `temp_store` stays at SQLite's
 *    file default: `SELECT DISTINCT output` over 400,000 records held 806 MB
 *    in memory and 22 MB with files (probe p6), and SQLite unlinks its
 *    temporary files as it opens them, so a killed reader leaves none.
 * 2. The shape database ({@link checkShape}): a statement is first prepared
 *    on an in-memory database that holds only the three views, under an
 *    authorizer that allows a SELECT, reads of those views and of
 *    `json_each` and `json_tree`, recursion, and SQLite's built-in functions
 *    by name. A statement that prepares there names nothing but the views,
 *    so on the index, where the same names are the real views, it reaches
 *    nothing else. The authorizer alone on the index cannot tell: a CTE's
 *    name arrives where a view's does (`WITH events AS (SELECT text FROM
 *    docs)`), and a flattened view's own reads name no view (probes p2, p4).
 * 3. The authorizer on the index ({@link indexAuthorizer}): while the
 *    statement is prepared and stepped, only reads, function calls and
 *    recursion, and the `PRAGMA data_version` FTS5 issues itself; every
 *    other PRAGMA, ATTACH, write, transaction and DDL is denied.
 * 4. One statement: `prepare` compiles the first and ignores the rest
 *    (probe p2), so anything but whitespace and `;` after it is refused.
 * 5. Rows: the statement is stepped for the page's rows and one more, then
 *    left; an integer past 2^53 is read as a BigInt and answered as text.
 *
 * Its time is bounded where it runs: the query reader is a process of its
 * own, killed at its limit (agent search/process.ts), since a statement
 * inside `sqlite3_step()` stops for nothing a JavaScript thread can send
 * and `node:sqlite` has no interrupt.
 *
 * On macOS, Bun runs the system's SQLite, as the index already does. The
 * views and the scope use what SQLite has had since 3.30 (`json_each`,
 * `json_extract`, FTS5's `bm25`, and `pragma_function_list` and
 * `pragma_module_list`, on by default since then); macOS 13, CawCo's
 * oldest (core agent-bundle.ts `LSMinimumSystemVersion`), ships 3.39. A
 * newer function an agent's statement calls may be missing there, and is
 * that machine's refusal.
 */
import { constants, DatabaseSync, type StatementSync } from "node:sqlite";
import {
  COLUMN_WEIGHTS,
  contextOf,
  MARKING,
  matchQueries,
  phrases,
  stretch,
  TURN_CHARS,
} from "./fts5.ts";
import type { DocAuthor } from "./text.ts";

/** One column of a view, as `describe` tells it. */
export interface LogColumn {
  /** What it holds, in one line. */
  holds: string;
  name: string;
  type: "INTEGER" | "REAL" | "TEXT";
}

/** One view an agent's statement reads, as `describe` tells it. */
export interface LogTable {
  columns: LogColumn[];
  holds: string;
  name: "calls" | "events" | "matched";
}

/** A column of `events` and the SQL that makes it over `docs` (`d`), the scope (`k`) and `strings`. */
interface Made extends LogColumn {
  sql: string;
}

/**
 * The SQL function that makes a record's ref: what `around` takes for it
 * (core find.ts `refOf`), registered on the query connection.
 */
const REF_FUNCTION = "cawco_ref";

/**
 * `events`' columns ({@link LogIndex}). The `strings` ids resolved to their
 * text, so no statement joins `strings`. Each `strings` join is a LEFT JOIN
 * on its primary key, which SQLite drops from a statement that reads none
 * of its columns (the omit-left-join optimisation). `ts` is
 * `coalesce(docs.ts, '')`, the index's own time order (fts5.ts `docs_key`):
 * with it, `ORDER BY ts DESC LIMIT 20` and a `ts` range answer from the
 * index in under 1 ms, where plain `docs.ts` sorted every record (probes
 * p3, p4).
 */
const EVENTS: Made[] = [
  {
    name: "id",
    type: "INTEGER",
    holds: "The record's number on its machine. Higher was written later.",
    sql: "d.id",
  },
  {
    name: "ref",
    type: "TEXT",
    holds:
      "What find's around takes for this record. A row that selects it comes back with the record's words.",
    sql: `${REF_FUNCTION}(k.conversation, d.doc_id, d.ts)`,
  },
  {
    name: "conversation",
    type: "TEXT",
    holds:
      "The session's id, as CawCo's tools and find's hits name it; <machine id>:<session> for a session CawCo never started.",
    sql: "k.conversation",
  },
  {
    name: "record",
    type: "TEXT",
    holds: "The record's id in its transcript: a ref's part between # and @.",
    sql: "d.doc_id",
  },
  {
    name: "project",
    type: "TEXT",
    holds: "The project's name. Null outside any.",
    sql: "k.project",
  },
  {
    name: "session",
    type: "TEXT",
    holds: "The harness's own session id.",
    sql: "s.value",
  },
  {
    name: "harness",
    type: "TEXT",
    holds: "claude-code, opencode, pi or agy.",
    sql: "h.value",
  },
  {
    name: "model",
    type: "TEXT",
    holds: "The model that wrote it. Null for the person's records.",
    sql: "m.value",
  },
  {
    name: "role",
    type: "TEXT",
    holds: "user or assistant, as the transcript has it.",
    sql: "r.value",
  },
  {
    name: "author",
    type: "TEXT",
    holds:
      "owner (the person), agent, report (a delegate's report) or injected (what a harness or CawCo put under the user's role).",
    sql: "a.value",
  },
  {
    name: "cwd",
    type: "TEXT",
    holds: "The folder the session ran in.",
    sql: "c.value",
  },
  {
    name: "ts",
    type: "TEXT",
    holds: "When it was written, ISO 8601 UTC. '' when the record has no time.",
    sql: "coalesce(d.ts, '')",
  },
  {
    name: "sidechain",
    type: "INTEGER",
    holds: "1 inside a subagent, else 0.",
    sql: "d.sidechain",
  },
  {
    name: "tools",
    type: "TEXT",
    holds: "The names of the tools it called, space-joined. Null when it called none.",
    sql: "d.tools",
  },
  {
    name: "text_chars",
    type: "INTEGER",
    holds: "How many characters it said.",
    sql: "length(d.text)",
  },
  {
    name: "thinking_chars",
    type: "INTEGER",
    holds: "How many characters it thought.",
    sql: "coalesce(length(d.thinking), 0)",
  },
  {
    name: "output_chars",
    type: "INTEGER",
    holds: "How many characters its tools answered.",
    sql: "coalesce(length(d.output), 0)",
  },
];

/** The views an agent's statement reads, as `describe` tells them. */
export const LOG_TABLES: readonly LogTable[] = [
  {
    name: "events",
    holds: "One row per transcript record: its structure, never its words.",
    columns: EVENTS.map(({ sql: _sql, ...column }) => column),
  },
  {
    name: "calls",
    holds: "One row per tool a record called.",
    columns: [
      { name: "id", type: "INTEGER", holds: "The record's events.id." },
      { name: "tool", type: "TEXT", holds: "The tool's name." },
    ],
  },
  {
    name: "matched",
    holds:
      "The records whose words hold every word of the call's query, in what was said, thought, called or returned. Empty without a query.",
    columns: [
      { name: "id", type: "INTEGER", holds: "The record's events.id." },
      {
        name: "score",
        type: "REAL",
        holds: "How well it matched: BM25, higher is better.",
      },
    ],
  },
];

/** What an agent's statement may read: the three views. */
const VIEW_NAMES: ReadonlySet<string> = new Set(LOG_TABLES.map((table) => table.name));
/** The table-valued functions a statement may read beside them: JSON's. */
const TABLE_FUNCTIONS = new Set(["json_each", "json_tree"]);
/**
 * Built-in functions a statement may not call: one loads code, one writes
 * to SQLite's error log. Every other built-in reads only its arguments.
 */
const DENIED_FUNCTIONS = new Set(["load_extension", "sqlite_log"]);
/** FTS5 asks the index this of itself while a MATCH runs. */
const FTS_PRAGMA = "data_version";

/** What a statement's caller is refused with: SQLite's own words, or ours. */
export class LogRefused extends Error {}

/** A statement's rows end here: anything after the first statement but whitespace and `;` is a second. */
const TRAILING = /^[\s;]*$/u;

/**
 * The shape database: in memory, holding only the views' names and columns
 * ({@link shapeViews}), its authorizer the one {@link checkShape} reads.
 * Made once a process, at its first check.
 */
let shape:
  | {
      db: DatabaseSync;
      /** Why the last statement prepared there was refused, as the refusal says it. */
      denied: string | null;
    }
  | undefined;

/** The three views as constant rows of the same names and columns: what the shape database holds. */
const shapeViews = (): string =>
  LOG_TABLES.map(
    (table) =>
      `CREATE TEMP VIEW ${table.name} AS SELECT ${table.columns
        .map((column) => `CAST(NULL AS ${column.type}) AS ${column.name}`)
        .join(", ")} WHERE 0;`,
  ).join("\n");

/** The authorizer's action codes by number, for a refusal to name. */
const ACTIONS = new Map(
  Object.entries(constants).flatMap(([name, code]) =>
    name.startsWith("SQLITE_") && typeof code === "number"
      ? [[code, name.slice("SQLITE_".length).toLowerCase()] as const]
      : [],
  ),
);

const shapeDb = () => {
  if (shape) {
    return shape;
  }
  const db = new DatabaseSync(":memory:", {
    limits: { length: 1_000_000, attach: 0 },
  });
  db.exec(shapeViews());
  const builtins = new Set(
    db
      .prepare("SELECT DISTINCT name FROM pragma_function_list WHERE builtin = 1")
      .all()
      .map((row) => String(row.name)),
  );
  // What a name in a statement can reach on any database besides the views:
  // the schema tables and the table-valued functions SQLite builds in.
  const builtinTables = new Set(
    db
      .prepare("SELECT name FROM pragma_module_list")
      .all()
      .map((row) => String(row.name)),
  );
  const reaches = (name: string): boolean =>
    name.startsWith("sqlite_") || name.startsWith("pragma_") || builtinTables.has(name);
  const made = { db, denied: null as string | null };
  db.setAuthorizer((action, first, second, database) => {
    switch (action) {
      case constants.SQLITE_SELECT:
      case constants.SQLITE_RECURSIVE:
        return constants.SQLITE_OK;
      case constants.SQLITE_READ:
        // A read in no database is a recursive CTE's of its own rows, or a
        // count of a table's rows that names no column: allowed unless its
        // name is one of SQLite's own tables.
        if (
          first !== null &&
          (VIEW_NAMES.has(first) ||
            TABLE_FUNCTIONS.has(first) ||
            (database === null && !reaches(first)))
        ) {
          return constants.SQLITE_OK;
        }
        made.denied = `${first ?? "a table"} is not one of events, calls and matched`;
        return constants.SQLITE_DENY;
      case constants.SQLITE_FUNCTION:
        if (second !== null && builtins.has(second) && !DENIED_FUNCTIONS.has(second)) {
          return constants.SQLITE_OK;
        }
        made.denied = `${second ?? "that function"}() is not a function a statement may call`;
        return constants.SQLITE_DENY;
      default:
        made.denied = `${ACTIONS.get(action) ?? "that"} is not a read; only one SELECT runs`;
        return constants.SQLITE_DENY;
    }
  });
  shape = made;
  return made;
};

/**
 * Whether `sql` is one SELECT of the views alone: prepared on the shape
 * database (never run), so a statement that names anything else, writes,
 * or is two statements is refused before an index is touched. Throws
 * {@link LogRefused} with SQLite's own message, and what was denied when its
 * authorizer denied it.
 */
export const checkShape = (sql: string): void => {
  const at = shapeDb();
  if (!sql.trim()) {
    throw new LogRefused("no statement");
  }
  at.denied = null;
  let statement: StatementSync;
  try {
    statement = at.db.prepare(sql);
  } catch (error) {
    const said = error instanceof Error ? error.message : String(error);
    throw new LogRefused(at.denied ? `${said}: ${at.denied}` : said);
  }
  const first = statement.sourceSQL;
  if (!(sql.startsWith(first) && TRAILING.test(sql.slice(first.length)))) {
    throw new LogRefused("one statement a call");
  }
};

/**
 * The index's authorizer while an agent's statement is prepared and
 * stepped: reads and function calls, and nothing that has an effect.
 */
const indexAuthorizer = (action: number, first: string | null): number => {
  switch (action) {
    case constants.SQLITE_SELECT:
    case constants.SQLITE_READ:
    case constants.SQLITE_FUNCTION:
    case constants.SQLITE_RECURSIVE:
      return constants.SQLITE_OK;
    case constants.SQLITE_PRAGMA:
      return first === FTS_PRAGMA ? constants.SQLITE_OK : constants.SQLITE_DENY;
    default:
      return constants.SQLITE_DENY;
  }
};

/**
 * Which sessions a query's views hold, and each one's CawCo identity: what
 * the hub sends with each query (hub views/find-engine.ts `scopeOn`).
 */
export interface LogScope {
  /**
   * The sessions the hub holds on this machine: each harness session id,
   * the conversation id CawCo's tools name it by, its project's name.
   */
  held: [session: string, conversation: string, project: string | null][];
  /** Only the held sessions are in scope (a call narrowed to a project); otherwise every session the index holds, less {@link leftOut}. */
  heldOnly?: boolean;
  /** Harness session ids find leaves out on this machine: purged, the hub's own. */
  leftOut: string[];
  /** This machine's id: a session the hub never started is `<machine id>:<session>`. */
  machineId: string;
}

/** What narrows `events`, as it narrows a search: one author, a window, the words `matched` holds. */
export interface LogFilter {
  author?: DocAuthor;
  /** Only records written at or before this ISO time; one with no time is left out. */
  before?: string;
  /** `matched`'s words. */
  query?: string;
  /** Only records written at or after this ISO time. */
  since?: string;
}

/** One statement asked of the index, and the page of its rows. */
export interface LogAsk extends LogFilter {
  /** How many rows. */
  limit: number;
  /** Rows stepped past before the page starts. */
  offset: number;
  scope: LogScope;
  sql: string;
}

/** A cell as it is answered: a BLOB as its size, an integer past 2^53 as text. */
export type LogCell = string | number | null;

/** A record's words, as a row that selects its `ref` brings them: each column cut to {@link TURN_CHARS}. */
export interface LogWords {
  author: string;
  /**
   * With a query, the words around its best match, its matched tokens
   * between 「 and 」, as a search's moment carries them (fts5.ts
   * `contextOf`); absent when the record holds none of them.
   */
  context?: string;
  output: string | null;
  role: string;
  text: string;
  thinking: string | null;
  tools: string | null;
}

/** A page of a statement's rows on one machine. */
export interface LogRows {
  columns: string[];
  /** More rows follow this page. */
  hasMore: boolean;
  rows: LogCell[][];
  /** Each row's record's words, by its first `ref` column; null for a row with no ref, or one whose record is gone. Absent when no column is named `ref`. */
  words?: (LogWords | null)[];
}

/** How many of the newest records `describe`'s values are read from: the search's own recent tier (fts5.ts `RECENT_TIERS`). */
const DESCRIBE_SAMPLE = 20_000;
/** How many tool names `describe` lists, most called first. */
const DESCRIBE_TOOLS = 30;

/** What `describe` reads of one machine's index, under the call's scope. */
export interface LogHeld {
  /** The newest record's time, ISO; null for none. */
  last: string | null;
  /** The oldest record's time, ISO; null for none. */
  first: string | null;
  records: number;
  /** How many of the newest records {@link values} were read from. */
  sample: number;
  /** How many tool names were seen past the {@link DESCRIBE_TOOLS} listed. */
  toolsMore: number;
  /** The values seen in the sample, with how many records hold each, most first. */
  values: Record<"author" | "harness" | "model" | "tool", [string, number][]>;
}

/** How a record's ref is made and read: core find.ts's, which the hub reads back. */
export interface LogRefs {
  /** `<conversation>#<record>@<seconds, base 36>`; without a time, `<conversation>#<record>`. */
  make: (conversation: string, record: string, at: number | null) => string;
  /** A ref read back; null for none. */
  read: (ref: string) => { at?: number; conversation: string; record: string } | null;
}

/** An ISO time as a literal in SQL: it is validated as one first. */
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/u;

/** `value` as an SQL string literal. */
const literal = (value: string): string => `'${value.replaceAll("'", "''")}'`;

/** An ISO time as a literal, or the refusal. */
const timeLiteral = (value: string): string => {
  if (!ISO.test(value)) {
    throw new LogRefused(`${value} is no ISO 8601 UTC time`);
  }
  return literal(value);
};

/** The `docs_key` range a ref's time is sought in, ms either side: a ref's time is to the second. */
const REF_MARGIN_MS = 2000;

/** A cell of an agent's statement as it is answered ({@link LogCell}). */
const cellOf = (value: unknown): LogCell => {
  if (value === null || typeof value === "string" || typeof value === "number") {
    return value;
  }
  if (typeof value === "bigint") {
    return Number.isSafeInteger(Number(value)) ? Number(value) : String(value);
  }
  if (value instanceof Uint8Array) {
    return `[${value.byteLength}-byte blob]`;
  }
  return String(value);
};

/**
 * Every session id the index holds, by its `strings` id: one seek of
 * `docs_conversation` (its leading column is the session) per session,
 * where `SELECT DISTINCT session` reads the whole index. 20 ms against 78
 * on a copy of buildpc-example1's 2,351,613 records and 10,202 sessions
 * (2026-12-03).
 */
const SESSIONS_HELD = `WITH RECURSIVE held(session) AS (
  SELECT (SELECT min(session) FROM main.docs)
  UNION ALL
  SELECT (SELECT min(session) FROM main.docs WHERE session > held.session) FROM held WHERE held.session IS NOT NULL
) SELECT session FROM held WHERE session IS NOT NULL`;

/**
 * One machine's transcript index, opened for agents' statements. One
 * statement at a time; each fills the scope and makes the views anew.
 */
export class LogIndex {
  readonly #db: DatabaseSync;
  readonly #refs: LogRefs;

  constructor(path: string, refs: LogRefs) {
    this.#refs = refs;
    this.#db = new DatabaseSync(path, {
      readOnly: true,
      limits: { length: 1_000_000, attach: 0 },
      timeout: 1000,
    });
    this.#db.function(REF_FUNCTION, { deterministic: true }, (conversation, record, ts) =>
      refs.make(
        String(conversation),
        String(record),
        typeof ts === "string" ? Date.parse(ts) || null : null,
      ),
    );
    this.#db.exec(`
      CREATE TEMP TABLE scope (session INTEGER PRIMARY KEY, conversation TEXT NOT NULL, project TEXT);
      CREATE INDEX temp.scope_conversation ON scope (conversation);
      CREATE TEMP TABLE left_out (session TEXT PRIMARY KEY) WITHOUT ROWID;
      ${MARKING}
    `);
  }

  /** A `meta` value of the index, or null. */
  meta(key: string): string | null {
    const row = this.#db.prepare("SELECT value FROM main.meta WHERE key = ?").get(key);
    return typeof row?.value === "string" ? row.value : null;
  }

  /**
   * The scope table filled for `scope`: the held sessions with their
   * conversation ids and projects, then (unless held only) every other
   * session the index holds, named `<machine id>:<session>`; none of
   * `scope.leftOut`. A session is bound at a time, in one transaction: the
   * connection's length limit holds for what the hub binds too, and a whole
   * scope as one JSON list passed it at about 11,000 sessions.
   */
  #fill(scope: LogScope): void {
    const db = this.#db;
    db.exec("BEGIN");
    try {
      db.exec("DELETE FROM temp.scope; DELETE FROM temp.left_out");
      const leave = db.prepare("INSERT OR IGNORE INTO temp.left_out (session) VALUES (?)");
      for (const session of scope.leftOut) {
        leave.run(session);
      }
      const hold = db.prepare(
        `INSERT OR IGNORE INTO temp.scope (session, conversation, project)
         SELECT id, ?2, ?3 FROM main.strings
         WHERE value = ?1 AND value NOT IN (SELECT session FROM temp.left_out)`,
      );
      for (const [session, conversation, project] of scope.held) {
        hold.run(session, conversation, project);
      }
      if (!scope.heldOnly) {
        db.prepare(
          `INSERT OR IGNORE INTO temp.scope (session, conversation, project)
           SELECT t.id, ?1 || ':' || t.value, NULL
           FROM (${SESSIONS_HELD}) h JOIN main.strings t ON t.id = h.session
           WHERE t.value NOT IN (SELECT session FROM temp.left_out)`,
        ).run(scope.machineId);
      }
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  /** The three views made anew for `filter`: its window and author inside `events`, its words in `matched`. */
  #views(filter: LogFilter): void {
    const where = ["1"];
    if (filter.since !== undefined) {
      where.push(`coalesce(d.ts, '') >= ${timeLiteral(filter.since)}`);
    }
    if (filter.before !== undefined) {
      where.push(`coalesce(d.ts, '') > '' AND coalesce(d.ts, '') <= ${timeLiteral(filter.before)}`);
    }
    if (filter.author !== undefined) {
      where.push(
        `d.author = (SELECT id FROM main.strings WHERE value = ${literal(filter.author)})`,
      );
    }
    const words = matchQueries(filter.query ?? "", true).words;
    const matched =
      words.length > 0
        ? `SELECT docs_fts.rowid AS id, -bm25(docs_fts, ${COLUMN_WEIGHTS}) AS score
           FROM main.docs_fts JOIN temp.events e ON e.id = docs_fts.rowid
           WHERE docs_fts MATCH ${literal(phrases(words, false, " "))}`
        : "SELECT CAST(NULL AS INTEGER) AS id, CAST(NULL AS REAL) AS score WHERE 0";
    // A tool name is a JSON string of its own: `tools` space-joined made a
    // JSON array, its backslashes and quotes escaped.
    const toolsArray = `'["' || replace(replace(replace(e.tools, '\\', '\\\\'), '"', '\\"'), ' ', '","') || '"]'`;
    this.#db.exec(`
      DROP VIEW IF EXISTS temp.matched;
      DROP VIEW IF EXISTS temp.calls;
      DROP VIEW IF EXISTS temp.events;
      CREATE TEMP VIEW events AS
        SELECT ${EVENTS.map((column) => `${column.sql} AS ${column.name}`).join(", ")}
        FROM main.docs d
        JOIN temp.scope k ON k.session = d.session
        LEFT JOIN main.strings s ON s.id = d.session
        LEFT JOIN main.strings h ON h.id = d.harness
        LEFT JOIN main.strings m ON m.id = d.model
        LEFT JOIN main.strings r ON r.id = d.role
        LEFT JOIN main.strings a ON a.id = d.author
        LEFT JOIN main.strings c ON c.id = d.cwd
        WHERE ${where.join(" AND ")};
      CREATE TEMP VIEW calls AS
        SELECT e.id AS id, j.value AS tool
        FROM temp.events e, json_each(${toolsArray}) j
        WHERE e.tools IS NOT NULL AND e.tools <> '';
      CREATE TEMP VIEW matched AS ${matched};
    `);
  }

  /**
   * One page of `ask.sql`'s rows: the statement checked on the shape
   * database, then prepared and stepped on the index under its authorizer,
   * the scope and views made for this ask first. A row with a `ref` column
   * comes with its record's words ({@link LogWords}). Throws
   * {@link LogRefused} for a statement refused, and SQLite's own error for
   * one that fails as it runs.
   */
  run(ask: LogAsk): LogRows {
    checkShape(ask.sql);
    this.#fill(ask.scope);
    this.#views(ask);
    const db = this.#db;
    const rows: LogCell[][] = [];
    let columns: string[];
    let hasMore = false;
    db.setAuthorizer(indexAuthorizer);
    try {
      const statement = db.prepare(ask.sql);
      statement.setReadBigInts(true);
      statement.setReturnArrays(true);
      columns = statement.columns().map((column) => column.name);
      let stepped = 0;
      for (const row of statement.iterate()) {
        stepped += 1;
        if (stepped <= ask.offset) {
          continue;
        }
        if (rows.length === ask.limit) {
          hasMore = true;
          break;
        }
        rows.push((Array.isArray(row) ? row : Object.values(row)).map(cellOf));
      }
    } finally {
      db.setAuthorizer(null);
    }
    const refAt = columns.indexOf("ref");
    return {
      columns,
      rows,
      hasMore,
      ...(refAt < 0 ? {} : { words: this.#words(rows, refAt, ask.query) }),
    };
  }

  /** Each row's record's words, by its ref in column `refAt`; with a query, the words around its best match too. */
  #words(rows: LogCell[][], refAt: number, query: string | undefined): (LogWords | null)[] {
    // A ref's time seeks the record in the index's time order (fts5.ts
    // `docs_key`); a ref without one is a record with no time, keyed ''.
    const columns = `SELECT r.value AS role, a.value AS author, d.tools, d.text, d.thinking, d.output
       FROM main.docs d
       JOIN temp.scope k ON k.session = d.session
       LEFT JOIN main.strings r ON r.id = d.role
       LEFT JOIN main.strings a ON a.id = d.author`;
    const timed = this.#db.prepare(
      `${columns} WHERE coalesce(d.ts, '') BETWEEN ?3 AND ?4 AND d.doc_id = ?2 AND k.conversation = ?1 LIMIT 1`,
    );
    const untimed = this.#db.prepare(
      `${columns} WHERE coalesce(d.ts, '') = '' AND d.doc_id = ?2 AND k.conversation = ?1 LIMIT 1`,
    );
    const words = query ? matchQueries(query, true).words : [];
    return rows.map((row) => {
      const cell = row[refAt];
      const ref = typeof cell === "string" ? this.#refs.read(cell) : null;
      if (!ref) {
        return null;
      }
      const doc = (
        ref.at === undefined
          ? untimed.get(ref.conversation, ref.record)
          : timed.get(
              ref.conversation,
              ref.record,
              new Date(ref.at - REF_MARGIN_MS).toISOString(),
              new Date(ref.at + 1000 + REF_MARGIN_MS).toISOString(),
            )
      ) as
        | {
            author: string;
            output: string | null;
            role: string;
            text: string;
            thinking: string | null;
            tools: string | null;
          }
        | undefined;
      if (!doc) {
        return null;
      }
      const context = words.length > 0 ? this.#contextOf(doc, words) : undefined;
      return {
        author: doc.author,
        role: doc.role,
        text: doc.text.slice(0, TURN_CHARS),
        thinking: doc.thinking?.slice(0, TURN_CHARS) ?? null,
        tools: doc.tools,
        output: doc.output?.slice(0, TURN_CHARS) ?? null,
        ...(context === undefined ? {} : { context }),
      };
    });
  }

  /**
   * A record's words around the best match of `words`, its matched tokens
   * marked by the index's own tokenizer: each column cut to its stretch
   * around them and marked in the connection's own FTS table, as a search
   * marks a moment (fts5.ts `#marked`, `contextOf`).
   */
  #contextOf(
    doc: { output: string | null; text: string; thinking: string | null },
    words: string[],
  ): string | undefined {
    const db = this.#db;
    const lower = words.map((word) => word.toLowerCase());
    db.exec("DELETE FROM temp.marking");
    db.prepare(
      "INSERT INTO temp.marking (rowid, text, thinking, tools, output) VALUES (1, ?, ?, NULL, ?)",
    ).run(stretch(doc.text, lower) ?? "", stretch(doc.thinking, lower), stretch(doc.output, lower));
    const marked = db
      .prepare(
        `SELECT highlight(marking, 0, '「', '」') AS text,
                highlight(marking, 1, '「', '」') AS thinking,
                highlight(marking, 3, '「', '」') AS output
         FROM temp.marking WHERE marking MATCH ?`,
      )
      .get(phrases(words, false, " OR ")) as
      | { output: string | null; text: string | null; thinking: string | null }
      | undefined;
    db.exec("DELETE FROM temp.marking");
    return marked ? contextOf({ ...marked, text: marked.text ?? "" }) : undefined;
  }

  /**
   * What the index holds under `scope` and `filter`: how many records, from
   * when to when, and the values its newest {@link DESCRIBE_SAMPLE} records
   * hold for harness, model, author and tool, most first.
   */
  describe(scope: LogScope, filter: LogFilter): LogHeld {
    this.#fill(scope);
    this.#views(filter);
    const db = this.#db;
    const span = db
      .prepare(
        "SELECT count(*) AS records, min(nullif(ts, '')) AS first, max(nullif(ts, '')) AS last FROM temp.events",
      )
      .get() as { first: string | null; last: string | null; records: number };
    const sample = `SELECT * FROM temp.events ORDER BY id DESC LIMIT ${DESCRIBE_SAMPLE}`;
    const counted = (column: "author" | "harness" | "model") =>
      db
        .prepare(
          `SELECT ${column} AS value, count(*) AS n FROM (${sample}) WHERE ${column} IS NOT NULL GROUP BY 1 ORDER BY 2 DESC`,
        )
        .all()
        .map((row) => [String(row.value), Number(row.n)] as [string, number]);
    const tools = db
      .prepare(
        `SELECT c.tool AS value, count(*) AS n FROM temp.calls c
         WHERE c.id IN (SELECT id FROM (${sample})) GROUP BY 1 ORDER BY 2 DESC`,
      )
      .all()
      .map((row) => [String(row.value), Number(row.n)] as [string, number]);
    const read = db.prepare(`SELECT count(*) AS n FROM (${sample})`).get() as { n: number };
    return {
      records: span.records,
      first: span.first,
      last: span.last,
      sample: read.n,
      values: {
        harness: counted("harness"),
        model: counted("model"),
        author: counted("author"),
        tool: tools.slice(0, DESCRIBE_TOOLS),
      },
      toolsMore: Math.max(0, tools.length - DESCRIBE_TOOLS),
    };
  }

  close(): void {
    this.#db.close();
  }
}
