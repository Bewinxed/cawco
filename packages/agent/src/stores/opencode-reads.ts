/**
 * OpenCode's own databases, read on the stores' thread (stores/worker.ts),
 * never on the agent's loop: one kept read-only connection per file.
 *
 * Each database is another process's live store: OpenCode's server writes
 * it the whole time, and on build-box it is multi-gigabyte under hundreds of
 * sessions' writes. Read on the loop, every open, prepare, page read and
 * wait of it was the loop's: the sign-ins read every config tick and the
 * session listing at each reattach were the last marked sections entered in
 * the agent's holds of 2026-10-25 (17:39–18:28, 42 of them, up to 33 s).
 * Here a slow read holds this thread alone, and the loop asks with a
 * deadline (stores/client.ts).
 *
 * Each connection is read-only (`SQLITE_OPEN_READONLY`): it takes no write
 * lock, and never checkpoints the other process's WAL ("An application can
 * initiate a checkpoint using any writable database connection",
 * https://www.sqlite.org/wal.html#application_initiated_checkpoints).
 * `busy_timeout` is {@link BUSY_MS}, waited out on this thread: a WAL read
 * is refused while "the last connection … is closing" or a crashed one's
 * "recovery" holds its exclusive lock (wal.html, "Sometimes Queries Return
 * SQLITE_BUSY In WAL Mode"); past it the read answers absent.
 *
 * A connection opens once and prepares each statement once (bun:sqlite
 * caches `query`): through a scratch fleet's 110 s, opening the machine's
 * database each read took 11 s and the prepares 30 s (Bun's CPU profile,
 * 2026-10-24). A file replaced under its path (a new database, a
 * conversion) is opened again: its device and inode are looked at on each
 * read. A file gone lets its connection go.
 */
import { Database } from "bun:sqlite";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import {
  opencodeDatabases,
  opencodeDataDir,
} from "@cawco/core/paths/harnesses";
import { z } from "zod";

/** How long a read waits out another process's lock on this thread before it answers absent. Our call: a commit's moment, well inside the loop's deadline for the read. */
const BUSY_MS = 1000;

interface Held {
  db: Database;
  dev: number;
  ino: number;
}

const held = new Map<string, Held>();

const forget = (path: string): void => {
  held.get(path)?.db.close();
  held.delete(path);
};

/** The kept read-only connection to the database at `path`; undefined when there is no file there. */
const connection = async (path: string): Promise<Database | undefined> => {
  let info: { dev: number; ino: number };
  try {
    info = await stat(path);
  } catch {
    forget(path);
    return;
  }
  const kept = held.get(path);
  if (kept && kept.dev === info.dev && kept.ino === info.ino) {
    return kept.db;
  }
  forget(path);
  const db = new Database(path, { readonly: true });
  db.exec(`PRAGMA busy_timeout = ${BUSY_MS}`);
  held.set(path, { db, dev: info.dev, ino: info.ino });
  return db;
};

/** A database that is there and could not be read, and why ({@link readDbOrFail}). */
class DbUnread extends Error {}

/**
 * `read` against `path`'s kept connection, or `absent` when there is no
 * database there: a database that is there and could not be read (a lock
 * held past {@link BUSY_MS}, a file that is no database) fails with why
 * ({@link DbUnread}), and lets the connection go, so the next read opens
 * afresh. For a read of the person's conversations, where "none" is an
 * answer the hub acts on (a catalog that proves a session gone, a
 * transcript shown empty), so a database that did not answer is never read
 * as one that holds none.
 */
const readDbOrFail = async <T>(
  path: string,
  absent: T,
  read: (db: Database) => T
): Promise<T> => {
  const db = await connection(path);
  if (!db) {
    return absent;
  }
  try {
    return read(db);
  } catch (error) {
    forget(path);
    throw new DbUnread(
      `OpenCode's database ${path} could not be read: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error }
    );
  }
};

/**
 * {@link readDbOrFail}, with a database that could not be read answered as
 * `absent` too (one 2.0 has not finished making, a lock held past
 * {@link BUSY_MS}): for OpenCode's own sign-ins, which the next tick reads
 * again.
 */
const readDb = <T>(
  path: string,
  absent: T,
  read: (db: Database) => T
): Promise<T> =>
  readDbOrFail(path, absent, read).catch((error: unknown) => {
    if (error instanceof DbUnread) {
      return absent;
    }
    throw error;
  });

/** The database of the machine's OpenCode server, where OpenCode's own sign-ins are. */
const machineDb = (): string => join(opencodeDataDir(), "opencode.db");

/** A root session as its server's database keeps it (2.0's `session_v2` row). */
export interface StoredSession {
  directory: string;
  id: string;
  time_created: number;
  time_updated: number;
  title: string | null;
  /** When the person last sent a message in it (its last `user` message's `time_created`); null when none. */
  wrote_at: number | null;
}

/** What the session listing narrows to: one directory's root sessions, or one session by id, root or not. */
export interface SessionQuery {
  directory?: string;
  id?: string;
}

const hasTable = (db: Database, name: string): boolean =>
  db
    .query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(name) !== null;

/** Whether a database holds sessions: one 2.0 is still making has no table of them yet. */
const holdsSessions = (db: Database): boolean => hasTable(db, "session_v2");

/**
 * The root sessions in the database at `path`, `query` narrowing them, each
 * with its last `user` message's time, in the one query. A database 2.0 is
 * still making (an account server's first start) has no sessions table yet,
 * and so no session; one that is there and could not be read fails
 * ({@link readDbOrFail}).
 *
 * The last user message is read through 2.0's index on `session_message`
 * (`session_id`, `time_created`, `id`: OpenCode's
 * `session_message_session_time_created_id_idx`), newest first, to the first
 * `user` row: a session's own rows, never the table. A user row in 2.0 is
 * the person's prompt; a tool's answer is in the assistant message's
 * content, not a row of its own.
 */
const sessionsIn = (
  path: string,
  query: SessionQuery
): Promise<StoredSession[]> =>
  readDbOrFail<StoredSession[]>(path, [], (db) => {
    if (!holdsSessions(db)) {
      return [];
    }
    return db
      .query<StoredSession, [string | null, string | null]>(
        `SELECT id, title, directory, time_created, time_updated,
             (SELECT m.time_created FROM session_message m
                WHERE m.session_id = session_v2.id AND m.type = 'user'
                ORDER BY m.time_created DESC LIMIT 1) AS wrote_at
           FROM session_v2
           WHERE (CASE WHEN ?2 IS NULL THEN parent_id IS NULL ELSE id = ?2 END)
             AND (?1 IS NULL OR directory = ?1)`
      )
      .all(query.directory ?? null, query.id ?? null);
  });

/** A fork's user messages, each by its id, with the id of the message it copied. */
export interface ForkCopies {
  copies: Record<string, string>;
  /** The session it was forked from. */
  of: string;
}

/** A session's `user` messages written by `until`, in its order. */
interface UserRow {
  id: string;
  time_created: number;
}

const userRowsIn = (
  path: string,
  sessionId: string,
  until: number
): Promise<UserRow[]> =>
  readDbOrFail<UserRow[]>(path, [], (db) =>
    db
      .query<UserRow, [string, number]>(
        `SELECT id, time_created FROM session_message
           WHERE session_id = ? AND type = 'user' AND time_created <= ?
           ORDER BY seq`
      )
      .all(sessionId, until)
  );

/** The databases on the machine that hold sessions ({@link holdsSessions}). */
const sessionDatabases = async (): Promise<string[]> => {
  const paths: string[] = [];
  for (const path of opencodeDatabases()) {
    if (await readDbOrFail(path, false, holdsSessions)) {
      paths.push(path);
    }
  }
  return paths;
};

/**
 * The sign-in OpenCode uses of each integration, as it picks it (2.6.7's own
 * read: `active`, then the newest). `active` is no yes or no: a sign-in it
 * imported from 1.x's `auth.json` has none, and is used all the same, so
 * asking for `active = 1` read everyone who came from 1.x as signed out.
 */
const IN_USE = `(
  SELECT *, row_number() OVER (
    PARTITION BY integration_id
    ORDER BY active DESC, time_created DESC, id DESC
  ) AS place FROM credential WHERE integration_id IS NOT NULL
) WHERE place = 1`;

/** One of the person's sign-ins as its row stands, and when that last changed. */
interface SignInRow {
  changed: number;
  id: string;
  integrationID: string;
  value: Record<string, unknown>;
}

const signInRows = (db: Database): SignInRow[] =>
  db
    .query<
      {
        id: string;
        integration_id: string;
        time_updated: number;
        value: string;
      },
      []
    >(
      `SELECT id, integration_id, value, time_updated FROM ${IN_USE} ORDER BY id`
    )
    .all()
    .map((row) => ({
      changed: row.time_updated,
      id: row.id,
      integrationID: row.integration_id,
      value: z.record(z.string(), z.unknown()).parse(JSON.parse(row.value)),
    }));

/** Whether a database holds sign-ins: one 2.0 has not made or converted yet has no table of them. */
export const holdsSignIns = (db: Database): boolean =>
  db
    .query(
      "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'credential'"
    )
    .get() !== null;

/** The sign-ins in use ({@link IN_USE}) whole, for the copies made of them (opencode-sign-ins.ts): a database that could not be read fails, and is never none. */
export const signInsInUse = (): Promise<SignInRow[]> =>
  readDbOrFail<SignInRow[]>(machineDb(), [], (db) =>
    holdsSignIns(db) ? signInRows(db) : []
  );

/** Every read the loop may ask of OpenCode's databases, by name. */
export const opencodeReads = {
  /** The id of every session in the database at `path`; none where there is no database. */
  heldIds: (path: string): Promise<string[]> =>
    readDbOrFail<string[]>(path, [], (db) =>
      holdsSessions(db)
        ? db
            .query<{ id: string }, []>("SELECT id FROM session_v2")
            .all()
            .map(({ id }) => id)
        : []
    ),

  /**
   * OpenCode's own sign-ins as their rows stand: each one's id and when it
   * last changed (a sign-in, a refresh, a switch, a removal all move it),
   * never their values; "absent" for a database 2.0 has not made yet.
   */
  ownRows: (): Promise<string> =>
    readDb(machineDb(), "absent", (db) =>
      JSON.stringify(
        db.query("SELECT id, time_updated FROM credential ORDER BY id").all()
      )
    ),

  /** When each of OpenCode's own sign-ins last changed, by credential id, never their values. */
  ownChanges: (): Promise<Record<string, number>> =>
    readDb(machineDb(), {}, (db) =>
      Object.fromEntries(
        db
          .query<{ id: string; time_updated: number }, []>(
            "SELECT id, time_updated FROM credential"
          )
          .all()
          .map((row) => [row.id, row.time_updated])
      )
    ),

  /** What kind each sign-in in use ({@link IN_USE}) is (`oauth`, `key`, …), by its integration: the type alone, never its value. */
  ownSignInTypes: (): Promise<Record<string, string>> =>
    readDb(machineDb(), {}, (db) =>
      Object.fromEntries(
        db
          .query<{ integration_id: string | null; type: string | null }, []>(
            `SELECT integration_id, json_extract(value, '$.type') AS type FROM ${IN_USE}`
          )
          .all()
          .flatMap((row) =>
            row.integration_id && row.type
              ? [[row.integration_id, row.type]]
              : []
          )
      )
    ),

  /**
   * The sign-ins in use ({@link IN_USE}) whole: each one's id, its integration and its value,
   * as the server's own `GET /api/credential` gives them from this table.
   * Read for the move of a login into a CawCo account, which takes the
   * value; none for a database 2.0 has not made yet.
   */
  ownCredentials: async (): Promise<
    { id: string; integrationID: string; value: Record<string, unknown> }[]
  > =>
    (await readDb<SignInRow[]>(machineDb(), [], signInRows)).map(
      ({ id, integrationID, value }) => ({ id, integrationID, value })
    ),

  /** The providers the sign-ins in use ({@link IN_USE}) are for (each one's integration), never their values. */
  ownIntegrations: (): Promise<string[]> =>
    readDb<string[]>(machineDb(), [], (db) =>
      db
        .query<{ integration_id: string | null }, []>(
          `SELECT integration_id FROM ${IN_USE}`
        )
        .all()
        .flatMap((row) => (row.integration_id ? [row.integration_id] : []))
    ),

  /**
   * The root sessions in every OpenCode database on the machine, the
   * machine's server's and each account's (core paths `opencodeDatabases`,
   * found here too), as the session list reads them, `query` narrowing them
   * to one directory or naming one session; each once (a session a move
   * left half-way is in two).
   */
  sessions: async (query: SessionQuery): Promise<StoredSession[]> => {
    const seen = new Map<string, StoredSession>();
    for (const path of opencodeDatabases()) {
      for (const session of await sessionsIn(path, query)) {
        if (!seen.has(session.id)) {
          seen.set(session.id, session);
        }
      }
    }
    return [...seen.values()];
  },

  /**
   * Whether anything waits in session `id`'s inbox for its next turn. A
   * database from before OpenCode kept an inbox (2.0's first tables had
   * none) holds nothing for it.
   */
  waits: async (id: string): Promise<boolean> => {
    for (const path of opencodeDatabases()) {
      const waits = await readDbOrFail<boolean>(
        path,
        false,
        (db) =>
          hasTable(db, "session_inbox") &&
          db
            .query("SELECT 1 FROM session_inbox WHERE session_id = ? LIMIT 1")
            .get(id) !== null
      );
      if (waits) {
        return true;
      }
    }
    return false;
  },

  /**
   * Which message each user message of fork `id` is a copy of; undefined for
   * a session that is no fork. A fork copies its origin's messages under new
   * ids, in their order, each created when its original was
   * (packages/core/src/session/projector.ts `projectFork`,
   * anomalyco/opencode v2.6.7), so a copy is the message of its origin
   * created at that moment; several created in one are taken in order. What
   * either was sent since the fork was made is no copy. An origin since
   * deleted, or rewound past a message, no longer says that message's id.
   */
  forkCopies: async (id: string): Promise<ForkCopies | undefined> => {
    const paths = await sessionDatabases();
    for (const path of paths) {
      const fork = await readDbOrFail<{
        fork_session_id: string;
        time_created: number;
      } | null>(path, null, (db) =>
        db
          .query<{ fork_session_id: string; time_created: number }, [string]>(
            "SELECT fork_session_id, time_created FROM session_v2 WHERE id = ? AND fork_session_id IS NOT NULL"
          )
          .get(id)
      );
      if (!fork) {
        continue;
      }
      const of = fork.fork_session_id;
      const originals = new Map<number, string[]>();
      for (const holder of paths) {
        const rows = await userRowsIn(holder, of, fork.time_created);
        for (const row of rows) {
          const same = originals.get(row.time_created) ?? [];
          originals.set(row.time_created, [...same, row.id]);
        }
        // A session a move left half-way is in two databases: one says it.
        if (rows.length > 0) {
          break;
        }
      }
      const copies: Record<string, string> = {};
      for (const copy of await userRowsIn(path, id, fork.time_created)) {
        const original = originals.get(copy.time_created)?.shift();
        if (original) {
          copies[copy.id] = original;
        }
      }
      return { of, copies };
    }
  },

  /**
   * The OpenCode 1.x database in `dataHome` (`<dataHome>/opencode/opencode.db`,
   * the same file 2.0 opens), copied whole beside itself before a 2.0 server
   * first starts on it, and the copy's path; undefined when there is nothing
   * of 1.x's to keep. 2.0 converts a 1.x database in place on its first
   * start, once and one way, adding its own tables beside 1.x's (settled
   * #10). Its sessions table, `session_v2`, is the one a 1.x database lacks:
   * 1.18.34's own schema already has `session_message`, `credential` and
   * `event` (observed on a database 1.18.34 made fresh), so a file with
   * `session_v2` is converted already, and a file 1.x never wrote (no
   * `message` table) holds no 1.x history. The copy is SQLite's own `VACUUM
   * INTO` on a read-only connection: "VACUUM (but not VACUUM INTO) is a
   * write operation", and "the generated output database is a consistent
   * snapshot of the original database" (https://www.sqlite.org/lang_vacuum.html).
   */
  backupV1: async (dataHome: string): Promise<string | undefined> => {
    const path = join(dataHome, "opencode", "opencode.db");
    if (!(await stat(path).catch(() => undefined))) {
      return;
    }
    const db = new Database(path, { readonly: true });
    try {
      db.exec(`PRAGMA busy_timeout = ${BUSY_MS}`);
      const tables = new Set(
        db
          .query<{ name: string }, []>(
            "SELECT name FROM sqlite_master WHERE type = 'table'"
          )
          .all()
          .map((row) => row.name)
      );
      if (tables.has("session_v2") || !tables.has("message")) {
        return;
      }
      const backup = `${path}.v1-backup-${new Date().toISOString().replaceAll(":", "-")}`;
      db.run("VACUUM INTO ?", [backup]);
      return backup;
    } finally {
      db.close();
    }
  },
};
