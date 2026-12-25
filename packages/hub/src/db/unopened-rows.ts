/**
 * The fleet's rows whose sealed value the hub's key doesn't open: a Claude
 * Code settings row's settings, an MCP server's config. Such a row is still a
 * row: the machines go on with the copy they hold (core fleet.ts
 * `FleetUnopened`), and it is said until it is written again, turned off or
 * removed, or its key is back.
 */
import { eq, max, sql } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { hubSecrets } from "../secret-box";
import {
  agents,
  dataMigrations,
  fleetHarnessConfig,
  mcpServers,
  sealedUnder,
} from "./schema";
import { SECRET_COLUMNS } from "./seal-at-rest";

type Reads = Pick<BunSQLiteDatabase, "all" | "select">;

/** A sealed fleet row: when it was last known sealed, and whether it opens. */
interface SealedRow {
  at: number;
  id: string;
  marked: boolean;
  opens: boolean;
  table: "mcp" | "settings";
}

const sealedRows = (db: Reads): SealedRow[] => [
  ...db
    .select()
    .from(fleetHarnessConfig)
    .where(eq(fleetHarnessConfig.kind, "claudeSettings"))
    .all()
    .map((row) => ({
      at: row.updatedAt.getTime(),
      id: row.id,
      marked: row.unopenedBefore,
      opens: row.settings !== null,
      table: "settings" as const,
    })),
  ...db
    .select()
    .from(mcpServers)
    .all()
    .map((row) => ({
      at: row.createdAt.getTime(),
      id: row.name,
      marked: row.unopenedBefore,
      opens: row.config !== null,
      table: "mcp" as const,
    })),
];

/** What the hub keeps sealed, by what a person calls it, and how much of it opens. */
interface SealedCount {
  opened: number;
  unopened: number;
  what: (typeof SECRET_COLUMNS)[number]["what"];
}

const sealedCounts = (db: Reads): SealedCount[] =>
  SECRET_COLUMNS.filter(({ columns }) => columns.length > 0).map(
    ({ columns, table, what }) => {
      const opens = db
        .all<Record<string, string | null>>(
          sql.raw(`SELECT ${columns.join(", ")} FROM ${table}`)
        )
        .flatMap((row) => {
          const values = Object.values(row).filter((value) => value !== null);
          return values.length > 0
            ? [values.every((value) => hubSecrets().opens(value))]
            : [];
        });
      const opened = opens.filter(Boolean).length;
      return { opened, unopened: opens.length - opened, what };
    }
  );

/** The hub's key file is not the one its rows were sealed under, and all that waits for that one. */
export interface KeyFault {
  file: string;
  sealed: { count: number; what: SealedCount["what"] }[];
}

/**
 * Whether it is the key that is wrong, not the rows: this key is not the one
 * the fleet's rows last opened under ({@link settleUnopened}). A database no
 * start has settled yet doesn't say, so its rows do: each that doesn't open
 * was sealed before this key file was there, and none from before it opens;
 * or nothing the hub keeps sealed opens at all.
 */
export const keyFaultOf = (db: Reads): KeyFault | undefined => {
  const rows = sealedRows(db);
  const shut = rows.filter(({ opens }) => !opens);
  if (shut.length === 0) {
    return;
  }
  const { name, path, since } = hubSecrets();
  const counts = sealedCounts(db);
  const under = db.select().from(sealedUnder).get()?.keyName;
  // A server's row keeps when it was made, not when it was last saved: one
  // that opens may have been saved again under this key, and says nothing.
  const byItsRows = (): boolean =>
    (shut.length > 1 && counts.every(({ opened }) => opened === 0)) ||
    (shut.every(({ at }) => at < since) &&
      !rows.some(
        ({ at, opens, table }) => opens && table === "settings" && at < since
      ));
  return (under === undefined ? byItsRows() : under !== name)
    ? {
        file: path,
        sealed: counts.flatMap(({ unopened, what }) =>
          unopened > 0 ? [{ count: unopened, what }] : []
        ),
      }
    : undefined;
};

/**
 * As the hub starts: a marked row that opens again loses its mark, and the
 * key every row opens under is kept, at every start. And once in a database's life (`name`), the rows that already didn't
 * open before this build are marked: no machine holds them any more, as the
 * builds before left such a row out of what machines are sent.
 *
 * Already, by what the database and the key file say, never by its being the
 * first start alone, which a restored backup has too: the hub was in use
 * under this very key, heard from a machine since the key file was made; for
 * a row sealed since then, whatever else is sealed opens.
 */
export const settleUnopened = (db: BunSQLiteDatabase, name: string): void => {
  db.transaction((tx) => {
    const mark = ({ id, table }: SealedRow, unopenedBefore: boolean): void => {
      if (table === "settings") {
        tx.update(fleetHarnessConfig)
          .set({ unopenedBefore })
          .where(eq(fleetHarnessConfig.id, id))
          .run();
        return;
      }
      tx.update(mcpServers)
        .set({ unopenedBefore })
        .where(eq(mcpServers.name, id))
        .run();
    };
    const rows = sealedRows(tx);
    for (const row of rows.filter(({ marked, opens }) => marked && opens)) {
      mark(row, false);
    }
    if (rows.every(({ opens }) => opens)) {
      const under = { keyName: hubSecrets().name, at: new Date() };
      tx.insert(sealedUnder)
        .values({ id: "fleet", ...under })
        .onConflictDoUpdate({ target: sealedUnder.id, set: under })
        .run();
    }
    if (
      tx
        .select()
        .from(dataMigrations)
        .where(eq(dataMigrations.name, name))
        .get()
    ) {
      return;
    }
    tx.insert(dataMigrations).values({ name, at: new Date() }).run();
    const shut = rows.filter(({ opens }) => !opens);
    if (shut.length === 0) {
      return;
    }
    const heard = tx
      .select({ at: max(agents.lastSeenAt) })
      .from(agents)
      .get()?.at;
    const { since } = hubSecrets();
    if (!heard || heard.getTime() <= since) {
      return;
    }
    const others = sealedCounts(tx).some(({ opened }) => opened > 0);
    for (const row of shut.filter(({ at }) => at < since || others)) {
      mark(row, true);
    }
  });
};
