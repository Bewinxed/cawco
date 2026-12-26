import type { Database } from "bun:sqlite";
import { errnoCode } from "@cawco/core/absent";
import type { Deleted } from "@cawco/core/fleet";
import { and, eq, gte, lt, type SQL, sql } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { z } from "zod";
import { inArray } from "./in-array";
import {
  configTrash,
  connectionAreas,
  connectionProjects,
  connectionSecrets,
  connections,
  delegateTypeConnections,
  delegateTypeDenyTools,
  delegateTypeMayStart,
  delegateTypeSkills,
  delegateTypeStartingSet,
  delegateTypes,
  fleetAgents,
  fleetHarnessConfig,
  fleetHooks,
  fleetMcpOauth,
  fleetMcpSessions,
  fleetMemory,
  fleetMemoryDocAreas,
  fleetMemoryDocProjects,
  fleetMemoryDocs,
  fleetMemoryDocTypes,
  marketplaces,
  mcpServerPlatforms,
  mcpServers,
  pluginFiles,
  plugins,
  ruleState,
  rules,
  skillFiles,
  skills,
  watchCursors,
  watches,
} from "./schema";
import { TrashedRowsSchema } from "./stored-shapes";
import type { TrashedRows, TrashKind } from "./stored-types";
import type { Tx } from "./tx";
import { type Rehomed, rehome, unrehome } from "./watches";

/**
 * How long a deleted config item can be brought back whole: past the life
 * of the dashboard's Undo toast (sonner's 4 s, paused while a pointer rests
 * on it or the tab is hidden), which closes when this runs out.
 */
const UNDO_MS = 60_000;

/** What a config delete answers: core's {@link Deleted}, the entry the dashboard's Undo names. */
export interface Undoable extends Deleted {
  /** Always true: what every delete has answered since before the trash. */
  ok: boolean;
}

export const undoable = (restore: number): Undoable => ({
  ok: true,
  restore,
  restorableForMs: UNDO_MS,
});

/** An entry's rows as the trash keeps them. */
const TrashRows = z.array(TrashedRowsSchema);

/** One trash entry, its rows parsed. */
export interface TrashedEntry {
  id: number;
  rows: z.output<typeof TrashRows>;
}

/**
 * The trash's entries of `kinds`, each as its rows parse, for a migration
 * step that moves them to a new shape on the driver's connection; one that
 * does not parse is not the step's to move.
 */
export const trashedEntries = (
  client: Database,
  kinds: readonly TrashKind[]
): TrashedEntry[] =>
  client
    .query<{ id: number; rows: string }, string[]>(
      `SELECT id, rows FROM config_trash WHERE kind IN (${kinds.map(() => "?").join(", ")}) ORDER BY id`
    )
    .all(...kinds)
    .flatMap((entry) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(entry.rows);
      } catch {
        return [];
      }
      const rows = TrashRows.safeParse(parsed);
      return rows.success ? [{ id: entry.id, rows: rows.data }] : [];
    });

/** What a delete names: the item, by its kind and key. */
type TrashItem =
  | { kind: Exclude<TrashKind, "memory">; key: string }
  /** The main memory file, with the documents it links (`docs`), which go with it. */
  | { kind: "memory"; key: string; docs: readonly string[] };

/** What a restore came to. */
type Untrashed =
  | { kind: TrashKind; key: string; ok: true }
  /** Its window passed, or it was never trashed. */
  | { ok: false; why: "gone" }
  /** Something of the same key was made while it waited; that one stays. */
  | { ok: false; why: "taken" }
  /**
   * The project or area that bound it went while it waited, so it cannot
   * come back as it was: nothing comes back bound to what is gone, or
   * wider than it went (a document whose projects all went would reach
   * every project).
   */
  | { ok: false; why: "unbound" };

/**
 * The tables whose rows narrow an item to some projects (a memory
 * document's projects and areas): an item that had some and gets none back
 * would come back reaching every project, so it does not come back.
 */
const NARROWING = new Set([
  "fleet_memory_doc_projects",
  "fleet_memory_doc_areas",
]);

/** The refusal a restore is rolled back with when what bound the item went. */
class Unbound extends Error {}

/** SQLite's code for a key naming a row that is not there. */
const FOREIGN_KEY = new Set(["SQLITE_CONSTRAINT_FOREIGNKEY"]);

export interface TrashDb {
  /**
   * Moves the item and every row that hangs off it out of the live tables
   * into the trash, in one transaction; what waited there past
   * {@link UNDO_MS} goes for good. Answers the trash entry's id, or
   * undefined when there is no such item.
   */
  readonly put: (item: TrashItem, at: number) => number | undefined;
  /**
   * Puts an item trashed at `at` − {@link UNDO_MS} or later back, every
   * column as it was. A row that hangs off it and can no longer stand (the
   * session or project it named went meanwhile) stays gone, as a cascade
   * would have taken it; but an item whose binding went (its own row names
   * a project or area gone since, or it was narrowed to some and none is
   * left) does not come back at all (`unbound`): it never widens.
   */
  readonly take: (id: number, at: number) => Untrashed;
}

/** One table's share of an item, the rows `where` picks; `kept` false: deleted, not kept. */
interface Part {
  kept: boolean;
  table: string;
  where: SQL;
}

/** The rows of `table` that `where` picks, by the table's name in the database. */
const part = (table: string, where: SQL, kept = true): Part => ({
  kept,
  table,
  where,
});

/** The GitHub watches a connection reads that only the poller reads: no tracker binding syncs them. */
const watchesOf = (connection: string): SQL =>
  sql`${watches.provider} = 'github' and ${watches.sync} = 'off' and ${watches.connection} = ${connection}`;

/**
 * The trash entry's record of the GitHub watches a connection's removal
 * moved to another connection (db/watches.ts `rehome`), one row a move,
 * which its Undo moves back (`unrehome`). Not a table: no row is put back
 * from it.
 */
const MOVED = "watches:moved";

/** A move as the trash keeps it. */
const movedRow = (move: Rehomed): Record<string, string | null> => ({
  id: move.id,
  projectId: move.projectId,
  container: move.container,
  field: move.field,
  from: move.from,
  to: move.to,
});

/** A move's row as the trash keeps it ({@link movedRow}). */
const RehomedRowSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  container: z.string(),
  field: z.enum(["connection", "pollerConnection"]),
  from: z.string().nullable(),
  to: z.string().nullable(),
});

/** A kept move read back; nothing for a row that is not one. */
const rehomedOf = (row: Record<string, string | number | null>): Rehomed[] => {
  const read = RehomedRowSchema.safeParse(row);
  return read.success ? [read.data] : [];
};

/** Whether any row of `share` is there. */
const isThere = (tx: Tx, share: Part): boolean =>
  tx.all(sql`select 1 from ${sql.identifier(share.table)} where ${share.where}`)
    .length > 0;

/**
 * A connection's GitHub watches moved to the connection each project
 * follows by from now, before its parts are read: the trash takes only
 * those left with none, and its Undo moves the rest back. Nothing for any
 * other item.
 */
const movedFor = (tx: Tx, item: TrashItem): Rehomed[] => {
  if (item.kind !== "connection") {
    return [];
  }
  const moved = rehome(tx, item.key, undefined, true);
  for (const move of moved.filter((one) => one.field === "connection")) {
    console.log(
      `[trash] project ${move.projectId}: ${move.container} ${move.to ? `polled with ${move.to}` : "no longer polled"}, in place of ${item.key}`
    );
  }
  return moved;
};

/** Each kind's parts, by its key: its own table first. */
const PARTS: Record<Exclude<TrashKind, "memory">, (key: string) => Part[]> = {
  rule: (key) => [
    part("rules", eq(rules.id, key)),
    part("rule_state", eq(ruleState.ruleId, key)),
  ],
  hook: (key) => [part("fleet_hooks", eq(fleetHooks.id, key))],
  harnessConfig: (key) => [
    part("fleet_harness_config", eq(fleetHarnessConfig.id, key)),
  ],
  // Its files come back with it.
  skill: (key) => [
    part("skills", eq(skills.name, key)),
    part("skill_files", eq(skillFiles.skillName, key)),
  ],
  plugin: (key) => [
    part("plugins", eq(plugins.id, key)),
    part("plugin_files", eq(pluginFiles.pluginId, key)),
  ],
  marketplace: (key) => [part("marketplaces", eq(marketplaces.name, key))],
  agent: (key) => [part("fleet_agents", eq(fleetAgents.name, key))],
  mcp: (key) => [
    part("mcp_servers", eq(mcpServers.name, key)),
    // Where it runs comes back with it.
    part("mcp_server_platforms", eq(mcpServerPlatforms.serverName, key)),
    // Its sign-in comes back with it.
    part("fleet_mcp_oauth", eq(fleetMcpOauth.name, key)),
    // A relay session's upstream went with the server: a session opens a
    // new one.
    part("fleet_mcp_sessions", eq(fleetMcpSessions.server, key), false),
  ],
  // Its lists come back with it.
  delegateType: (key) => [
    part("delegate_types", eq(delegateTypes.name, key)),
    part("delegate_type_may_start", eq(delegateTypeMayStart.typeName, key)),
    part("delegate_type_skills", eq(delegateTypeSkills.typeName, key)),
    part("delegate_type_deny_tools", eq(delegateTypeDenyTools.typeName, key)),
    part(
      "delegate_type_connections",
      eq(delegateTypeConnections.typeName, key)
    ),
    part(
      "delegate_type_starting_set",
      eq(delegateTypeStartingSet.typeName, key)
    ),
  ],
  memoryDoc: (key) => docParts([key]),
  connection: (key) => [
    part("connections", eq(connections.name, key)),
    // Its secrets come back with it, sealed as they were.
    part(
      "connection_secrets",
      sql`${connectionSecrets.connectionId} in (select ${connections.id} from ${connections} where ${eq(connections.name, key)})`
    ),
    part(
      "connection_projects",
      sql`${connectionProjects.connectionId} in (select ${connections.id} from ${connections} where ${eq(connections.name, key)})`
    ),
    part(
      "connection_areas",
      sql`${connectionAreas.connectionId} in (select ${connections.id} from ${connections} where ${eq(connections.name, key)})`
    ),
    // The GitHub watches it read for a project's poller alone stop, and
    // come back with it, cursors and all, to a project that has watched
    // that repository no other way meanwhile. A watch a tracker binding
    // syncs stays, as the binding does.
    part("watches", watchesOf(key)),
    part(
      "watch_cursors",
      sql`${watchCursors.watchId} in (select ${watches.id} from ${watches} where ${watchesOf(key)})`
    ),
  ],
};

/** The item's parts, its own table first. */
const partsOf = (item: TrashItem): Part[] =>
  item.kind === "memory"
    ? [
        part("fleet_memory", eq(fleetMemory.id, item.key)),
        ...(item.docs.length > 0 ? docParts(item.docs) : []),
      ]
    : PARTS[item.kind](item.key);

/** Memory documents with their delegate types and projects. */
const docParts = (paths: readonly string[]): Part[] => [
  part("fleet_memory_docs", inArray(fleetMemoryDocs.path, [...paths])),
  part("fleet_memory_doc_types", inArray(fleetMemoryDocTypes.path, [...paths])),
  part(
    "fleet_memory_doc_projects",
    inArray(fleetMemoryDocProjects.path, [...paths])
  ),
  part("fleet_memory_doc_areas", inArray(fleetMemoryDocAreas.path, [...paths])),
];

/**
 * The columns that hold bytes, by table: the trash keeps each one's value
 * as base64 text ({@link keepable}) and puts the bytes back
 * ({@link putBack}).
 */
const BYTES: Readonly<Record<string, readonly string[]>> = {
  skill_files: ["content"],
  plugin_files: ["content"],
};

/** A driver value the trash can keep as JSON, bytes as base64 where {@link BYTES} names them; anything else is refused by name. */
const keepable = (
  table: string,
  row: Record<string, unknown>
): Record<string, string | number | null> =>
  Object.fromEntries(
    Object.entries(row).map(([column, value]) => {
      if (value instanceof Uint8Array && BYTES[table]?.includes(column)) {
        return [column, Buffer.from(value).toString("base64")];
      }
      if (
        value !== null &&
        typeof value !== "string" &&
        typeof value !== "number"
      ) {
        throw new Error(
          `${table}.${column} holds a ${typeof value}, which the trash cannot keep`
        );
      }
      return [column, value];
    })
  );

/** A row the trash kept, as the driver writes it: bytes put back from their base64. */
const putBack = (
  table: string,
  row: Record<string, string | number | null>
): Record<string, string | number | Buffer | null> =>
  Object.fromEntries(
    Object.entries(row).map(([column, value]) => [
      column,
      typeof value === "string" && BYTES[table]?.includes(column)
        ? Buffer.from(value, "base64")
        : value,
    ])
  );

const insert = (
  tx: Tx,
  table: string,
  kept: Record<string, string | number | null>
) => {
  const row = putBack(table, kept);
  const columns = Object.keys(row);
  tx.run(
    sql`insert into ${sql.identifier(table)} (${sql.join(
      columns.map((column) => sql.identifier(column)),
      sql`, `
    )}) values (${sql.join(
      columns.map((column) => sql`${row[column]}`),
      sql`, `
    )})`
  );
};

/** SQLite's codes for a key taken: the item's name or id is in use again. */
const TAKEN = new Set([
  "SQLITE_CONSTRAINT_PRIMARYKEY",
  "SQLITE_CONSTRAINT_UNIQUE",
]);

/**
 * Whether `error` carries one of `codes`. Drizzle wraps the driver's error
 * ("Failed to run the query …"), so its code is looked for down the cause
 * chain.
 */
const coded = (error: unknown, codes: ReadonlySet<string>): boolean => {
  for (let at: unknown = error; at instanceof Error; at = at.cause) {
    if (codes.has(errnoCode(at) ?? "")) {
      return true;
    }
  }
  return false;
};

/** Whether `error` is a key taken: the item's name or id is in use again. */
const taken = (error: unknown): boolean => coded(error, TAKEN);

/**
 * The item's own rows back, whole or not at all: one naming a project or
 * area gone since is its binding gone (`Unbound`).
 */
const putOwnBack = (tx: Tx, own: TrashedRows): void => {
  for (const row of own.rows) {
    try {
      tx.transaction((inner) => insert(inner, own.table, row));
    } catch (error) {
      if (coded(error, FOREIGN_KEY)) {
        throw new Unbound(own.table, { cause: error });
      }
      throw error;
    }
  }
};

/**
 * What hangs off the item back, each row that can still stand; a row naming
 * something gone since stays gone with it. An item narrowed to some
 * projects that gets none of them back is unbound (`Unbound`).
 */
const putHangingBack = (tx: Tx, hanging: readonly TrashedRows[]): void => {
  let narrowed = 0;
  let narrowedBack = 0;
  for (const each of hanging) {
    const narrows = NARROWING.has(each.table);
    for (const row of each.rows) {
      narrowed += narrows ? 1 : 0;
      try {
        tx.transaction((inner) => insert(inner, each.table, row));
        narrowedBack += narrows ? 1 : 0;
      } catch {
        // What it named went while it waited: it stays gone with it.
      }
    }
  }
  if (narrowed > 0 && narrowedBack === 0) {
    throw new Unbound("every project it was narrowed to went");
  }
};

export const trashDb = (db: BunSQLiteDatabase): TrashDb => ({
  put: (item, at) =>
    db.transaction((tx) => {
      tx.delete(configTrash)
        .where(lt(configTrash.deletedAt, new Date(at - UNDO_MS)))
        .run();
      const parts = partsOf(item);
      // No row of its own: there is no such item.
      if (!(parts[0] && isThere(tx, parts[0]))) {
        return;
      }
      const moved = movedFor(tx, item);
      const kept: TrashedRows[] = parts
        .filter((each) => each.kept)
        .map((each) => ({
          table: each.table,
          rows: tx
            .all<Record<string, unknown>>(
              sql`select * from ${sql.identifier(each.table)} where ${each.where}`
            )
            .map((row) => keepable(each.table, row)),
        }));
      // What hangs off the item goes first, so nothing is left pointing at
      // a row that is gone.
      for (const each of parts.toReversed()) {
        tx.run(
          sql`delete from ${sql.identifier(each.table)} where ${each.where}`
        );
      }
      return tx
        .insert(configTrash)
        .values({
          kind: item.kind,
          key: item.key,
          rows:
            moved.length > 0
              ? [...kept, { table: MOVED, rows: moved.map(movedRow) }]
              : kept,
          deletedAt: new Date(at),
        })
        .returning({ id: configTrash.id })
        .get().id;
    }),

  take: (id, at) => {
    try {
      return db.transaction((tx): Untrashed => {
        const entry = tx
          .select()
          .from(configTrash)
          .where(
            and(
              eq(configTrash.id, id),
              gte(configTrash.deletedAt, new Date(at - UNDO_MS))
            )
          )
          .get();
        if (!entry) {
          return { ok: false, why: "gone" };
        }
        const [own, ...hanging] = entry.rows;
        if (own) {
          putOwnBack(tx, own);
        }
        putHangingBack(
          tx,
          hanging.filter((each) => each.table !== MOVED)
        );
        unrehome(
          tx,
          hanging.flatMap((each) =>
            each.table === MOVED ? each.rows.flatMap(rehomedOf) : []
          )
        );
        tx.delete(configTrash).where(eq(configTrash.id, id)).run();
        return { ok: true, kind: entry.kind, key: entry.key };
      });
    } catch (error) {
      if (error instanceof Unbound) {
        return { ok: false, why: "unbound" };
      }
      if (taken(error)) {
        return { ok: false, why: "taken" };
      }
      throw error;
    }
  },
});
