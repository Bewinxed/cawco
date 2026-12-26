/**
 * A LARGE TABLE IS NEVER ASKED FOR THE ROWS OF AN EMPTY LIST. No row can
 * answer, drizzle writes such a list as `false`, and SQLite plans the read
 * that is left as a scan of the table: the hub's law `control-reads-keyed`,
 * broken by a question with no answer (statement-plans.ts). So a list that
 * may be empty is a type error here on a large table's column, and its
 * caller says what none of them is before it asks (effect's
 * `isReadonlyArrayNonEmpty`). drizzle's own `inArray` takes any list, and a
 * lint rule (scripts/lint/in-array-names-some.grit) keeps it to this file.
 */
import {
  type Column,
  inArray as drizzleInArray,
  type GetColumnData,
  type SQL,
  type SQLWrapper,
} from "drizzle-orm";
import type { NonEmptyReadonlyArray } from "effect/Array";
import type { LargeTable } from "./statement-plans";

/** What `TColumn` may be looked up by: a subquery, or a list, which on a large table's names something. */
type ListFor<TColumn extends Column> =
  | SQLWrapper
  | (TColumn["_"]["tableName"] extends LargeTable
      ? NonEmptyReadonlyArray<GetColumnData<TColumn, "raw">>
      : readonly GetColumnData<TColumn, "raw">[]);

interface InArray {
  <TColumn extends Column>(column: TColumn, values: ListFor<TColumn>): SQL;
  /** An expression says no table, so it is held to a large one's rule. */
  (expression: SQL, values: NonEmptyReadonlyArray<unknown>): SQL;
}

export const inArray: InArray = drizzleInArray;
