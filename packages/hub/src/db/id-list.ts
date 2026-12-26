import { sql } from "drizzle-orm";
import type { NonEmptyReadonlyArray } from "effect/Array";

/** A list of ids, as a statement's `IN (...)` holds them; never an empty one, as in-array.ts says. */
export const idList = (ids: NonEmptyReadonlyArray<string>) =>
  sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `
  );
