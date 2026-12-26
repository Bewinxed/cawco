/**
 * The hub's database left as one whole file: its write-ahead log (hub
 * db/wal.ts) emptied into it. Committed work lies in `<db>-wal` until a
 * checkpoint moves it, and a hub ends on SIGTERM without one (hub
 * lifetime.ts), so the log stays beside the file. Moved without its log the
 * database lacks that work; with another database put in its place, SQLite
 * plays the log into that one ("database disk image is malformed").
 */
import type { Database } from "bun:sqlite";

/**
 * Empties the log of the database on `client` into its file
 * (`wal_checkpoint(TRUNCATE)`), and answers whether it did: another
 * connection that reads or writes can keep the checkpoint short of the end,
 * and the log then stays as it was.
 */
export const emptyWal = (client: Database): boolean => {
  const checkpoint = client.prepare<{ busy: number }, []>(
    "PRAGMA wal_checkpoint(TRUNCATE)"
  );
  try {
    return checkpoint.get()?.busy === 0;
  } finally {
    checkpoint.finalize();
  }
};

/**
 * `client` closed with its log emptied ({@link emptyWal}, whose answer it
 * gives). SQLite checkpoints on the last connection's close by itself, but
 * Bun "releases the underlying connection (and the database file handle) once
 * the last outstanding `.prepare()` statement is finalized"
 * (bun.com/docs/runtime/sqlite), and the hub holds prepared statements
 * (`takeChanges`, drizzle's), so that close can come late or never before the
 * process ends; this checkpoints while the hub still closes. On macOS, Bun's
 * SQLite is Apple's, "built with persistent WAL enabled": the `-wal` and
 * `-shm` stay after the last close, and only this empties the log.
 */
export const closeWal = (client: Database): boolean => {
  try {
    return emptyWal(client);
  } finally {
    client.close();
  }
};
