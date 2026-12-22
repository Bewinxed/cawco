/** A session's own folder (core `ScratchWorktree`) as SQL reads it, and the folder the session was started in. */
import type { MachinePath } from "@cawco/core/machine-path";
import { sql } from "drizzle-orm";
import { instances } from "./schema";

/** One field of a session's own folder (core `ScratchWorktree`), as SQLite reads it. */
export const ownFolder = (field: "dir" | "from" | "path" | "root") =>
  sql`json_extract(${instances.scratchWorktree}, ${sql.raw(`'$.${field}'`)})`;

/**
 * The folder a session was started in (core `InstanceRow.startedIn`), which
 * every match of a session to a project's place reads: the one its own
 * folder was cut from the repository of, else the folder it runs in. A
 * folder cut before its start was kept beside it is placed by where it lies
 * in its worktree.
 */
export const startedInColumn = sql<MachinePath>`CASE WHEN ${instances.scratchWorktree} IS NULL THEN ${instances.cwd} ELSE COALESCE(${ownFolder("from")}, ${ownFolder("root")} || substr(${instances.cwd}, length(${ownFolder("path")}) + 1)) END`;
