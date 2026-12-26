/**
 * A forgotten project's record brought to today's schema before any row of
 * it goes back (db forget.ts `restore`, project-trash.ts): the rows a
 * record keeps are its tables' rows as they stood when it was made, and
 * every migration since, its code steps with it, places them as it placed
 * the live database's.
 *
 * 1. The record's schema. A record names the migrations its hub had applied
 *    when it was made (`migrations`, as `__drizzle_migrations` records
 *    them), each found in this build's journal by identity (core
 *    migration-state.ts). A record made before it named them is placed by
 *    its own tables: the newest entry a hub stood at while records named
 *    none ({@link UNNAMED}) whose schema holds exactly each recorded table's
 *    recorded columns ({@link recordSchema}). Several fit only when nothing
 *    told them apart for these tables: each table defined the same, and no
 *    migration between them naming one of them in its SQL, since that one
 *    would write their rows. Else, as when none fits, the record is not
 *    placed and nothing of it goes back.
 * 2. A scratch database at that schema: the journal up to it applied by the
 *    hub's own migrator (db/migrate.ts `migrateTo`), its code steps with it,
 *    and the record's rows inserted there as they are, which is right at
 *    that schema.
 * 3. The migrator from there to this build's newest, as a hub's start runs
 *    it (`applyMigrations`, then `runOpenedSteps`): every SQL migration and
 *    every code step, the same functions.
 * 4. The project's rows read out of it as a forget today would read them
 *    (forget.ts `projectRowsAt`), for the live database's typed insert.
 *
 * Rows a restore held back are kept at the schema they were held at (its
 * `kept`, forget.ts) and named by its migrations, and a try of them again
 * takes the same steps, read out in step 4 from the rows themselves
 * (forget.ts `heldRowsAt`): the scratch database holds no project row.
 *
 * The scratch database lives in its own folder under the system's temporary
 * one, gone when the restore is.
 */
import { Database } from "bun:sqlite";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type AppliedRow,
  type JournalEntry,
  journalEntries,
  MIGRATIONS_DIR,
  migrationState,
} from "@cawco/core/migration-state";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { z } from "zod";
import { nextTurn } from "../next-turn";
import { openDrizzle } from "./connection";
import { type ProjectRows, sqliteValue } from "./forget";
import {
  applyMigrations,
  inOneTransaction,
  migrateTo,
  runOpenedSteps,
} from "./migrate";
import unnamedSchemas from "./unnamed-record-schemas.json";

/** The migrations a record's hub had applied when it was made, as `__drizzle_migrations` records each. */
export const RecordMigrationsSchema = z.array(
  z.object({ hash: z.string(), createdAt: z.number() }).strict()
);

/** Where a record's rows stand: the journal entries its hub had applied, or why that can't be told. */
export type RecordSchema =
  | {
      ok: true;
      /** The entries applied, in journal order. */
      journal: JournalEntry[];
      /** `marked`: the record names them; else the entry its columns placed it at. */
      found: "marked" | { tag: string };
    }
  /** The record names migrations this build does not have: a newer build made it. */
  | { ok: false; why: "newer"; unknown: AppliedRow[] }
  /** No entry's schema holds the record's tables with their columns. */
  | { ok: false; why: "none" }
  /** Several entries hold them, and something tells them apart for these tables. */
  | { ok: false; why: "several"; tags: string[] };

/**
 * The journal entries a hub stood at while it made records that name no
 * migration, by `idx`: from the build that first kept a record (12810a1052,
 * 2026-11-04) to the last before a record named them (2197bcf481,
 * 2026-11-15). Nightlies alone: 0.1.12 kept no record, and 0.1.13's name
 * theirs. Nothing in the trash is erased, so one may still be there.
 */
const UNNAMED = { first: 369, last: 421 };

/**
 * Each table over {@link UNNAMED}, as drizzle-kit's snapshots of those entries
 * hold it: its columns, by the entry its definition is from, and `null` from
 * the one that dropped it. A definition changed in anything (a type, a key, a
 * default) is another one, with the same columns or not. The entries are
 * applied everywhere, so this is written once.
 */
const UNNAMED_TABLES: Record<
  string,
  Record<string, string | null>
> = unnamedSchemas;

/** `table` as entry `idx` of {@link UNNAMED} leaves it: the entry its definition is from, and its columns. */
const definitionAt = (
  table: string,
  idx: number
): { columns: string[]; from: number } | undefined => {
  const [from, columns] =
    Object.entries(UNNAMED_TABLES[table] ?? {}).findLast(
      ([entry]) => Number(entry) <= idx
    ) ?? [];
  return columns
    ? { columns: columns.split(" "), from: Number(from) }
    : undefined;
};

/** An identifier as SQL quotes it. */
const quoted = (identifier: string): string =>
  `"${identifier.replaceAll('"', '""')}"`;

/** Whether the SQL names `table`, as a word of its own. */
const names = (text: string, table: string): boolean =>
  new RegExp(`(^|[^\\w])${RegExp.escape(table)}([^\\w]|$)`, "u").test(text);

/**
 * The schema `rows` stand at: `migrations` resolved against this build's
 * journal, or, for a record made before records named them, the newest
 * entry of {@link UNNAMED} that holds each recorded table with exactly its
 * recorded columns, when nothing tells the entries that fit apart for those
 * tables (as above).
 */
export const recordSchema = (
  rows: ProjectRows,
  migrations: readonly AppliedRow[] | undefined
): RecordSchema => {
  const journal = journalEntries();
  if (migrations) {
    const { pending, unknown } = migrationState(migrations, journal);
    if (unknown.length > 0) {
      return { ok: false, why: "newer", unknown };
    }
    return {
      ok: true,
      journal: journal.filter((entry) => !pending.includes(entry)),
      found: "marked",
    };
  }
  const recorded = rows.tables.map((kept) => ({
    table: kept.table,
    columns: new Set(kept.columns),
  }));
  /** Each entry, whether it fits, and which definition of each recorded table it holds. */
  const read = journal
    .filter(({ idx }) => idx >= UNNAMED.first && idx <= UNNAMED.last)
    .map((entry) => {
      const held = recorded.map(({ table, columns }) => ({
        columns,
        definition: definitionAt(table, entry.idx),
      }));
      return {
        entry,
        fits: held.every(
          ({ columns, definition }) =>
            definition?.columns.length === columns.size &&
            definition.columns.every((column) => columns.has(column))
        ),
        shape: held.map(({ definition }) => definition?.from).join(),
      };
    });
  const fit = read.filter((one) => one.fits);
  const oldest = fit.at(0);
  const newest = fit.at(-1);
  if (!(oldest && newest)) {
    return { ok: false, why: "none" };
  }
  const between = journal.filter(
    (entry) => entry.idx > oldest.entry.idx && entry.idx <= newest.entry.idx
  );
  const apart =
    fit.some((one) => one.shape !== newest.shape) ||
    read.some(
      (one) =>
        !one.fits &&
        one.entry.idx > oldest.entry.idx &&
        one.entry.idx < newest.entry.idx
    ) ||
    between.some((entry) => {
      const text = readFileSync(
        join(MIGRATIONS_DIR, `${entry.tag}.sql`),
        "utf8"
      );
      return recorded.some(({ table }) => names(text, table));
    });
  if (apart) {
    return {
      ok: false,
      why: "several",
      tags: fit.map((one) => one.entry.tag),
    };
  }
  return {
    ok: true,
    journal: journal.filter((entry) => entry.idx <= newest.entry.idx),
    found: { tag: newest.entry.tag },
  };
};

/** A record's rows at today's schema, or the recorded column its record's schema does not have. */
export type MigratedRows =
  { ok: true; tables: ProjectRows["tables"] } | { ok: false; missing: string };

/**
 * `rows` brought from `journal` (the record's schema, {@link recordSchema})
 * to this build's newest on a scratch database, and read out of it by
 * `readOut` (as above: forget.ts `projectRowsAt` for a forgotten project's
 * record, `heldRowsAt` for the rows a restore held back). A migration that
 * throws on them throws here, and nothing of the record goes back.
 */
export const migratedRows = async (
  rows: ProjectRows,
  journal: readonly JournalEntry[],
  readOut: (db: BunSQLiteDatabase) => ProjectRows["tables"]
): Promise<MigratedRows> => {
  const dir = mkdtempSync(join(tmpdir(), "cawco-restore-"));
  const path = join(dir, "record.db");
  const db = openDrizzle(new Database(path));
  try {
    await migrateTo(db, db.$client, path, journal);
    // Rows go in as the record keeps them, naming rows the live database
    // holds (its sessions, its accounts): no key is checked here.
    db.$client.run("PRAGMA foreign_keys = OFF");
    const placed = rows.tables.map((kept) => {
      const columns = new Map(
        db.$client
          .query<{ hidden: number; name: string }, [string]>(
            "SELECT name, hidden FROM pragma_table_xinfo(?)"
          )
          .all(kept.table)
          .map((column) => [column.name, column.hidden])
      );
      return { columns, kept };
    });
    for (const { columns, kept } of placed) {
      const missing = kept.columns.find((column) => !columns.has(column));
      if (missing !== undefined) {
        return { ok: false, missing: `${kept.table}.${missing}` };
      }
    }
    // One commit for them all: each row's own waited on the disk, 12.6 s
    // for a project of 774 tasks.
    await inOneTransaction(db.$client, async () => {
      for (const { columns, kept } of placed) {
        // A generated column is made again from what it is generated from.
        const used = kept.columns.flatMap((column, at) =>
          columns.get(column) === 0 ? [{ column, at }] : []
        );
        const insert = db.$client.query(
          `INSERT INTO ${quoted(kept.table)} (${used.map((one) => quoted(one.column)).join(", ")}) VALUES (${used.map(() => "?").join(", ")})`
        );
        for (const row of kept.rows) {
          insert.run(...used.map((one) => sqliteValue(row[one.at])));
        }
        await nextTurn();
      }
    });
    await applyMigrations(db, db.$client, path);
    runOpenedSteps(db);
    return { ok: true, tables: readOut(db) };
  } finally {
    db.$client.close();
    rmSync(dir, { recursive: true, force: true });
  }
};
