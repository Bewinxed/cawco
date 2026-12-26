import { and, gte, lt, type SQL } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";

/**
 * Whether an id column begins with `prefix`, as a range, so the column's
 * index is read. SQLite's `LIKE` takes either case, which no index of these
 * columns holds, so it scans the table (sqlite.org/optoverview.html, "The
 * LIKE Optimization").
 */
export const idStarts = (
  column: SQLiteColumn,
  prefix: string
): SQL | undefined => and(gte(column, prefix), lt(column, `${prefix}￿`));
