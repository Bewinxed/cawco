/** Which work items are attempts at a task: a project's attempts and find's tasks read the same ones. */
import { VERIFIER_PARENTS } from "@cawco/core/triggers";
import { and, isNotNull, sql } from "drizzle-orm";
import { workItems } from "./schema";

/**
 * A routine's runs are read from its ledger, capped (routines.ts): their
 * work items stay out of a task's attempts. A check's verifier (core
 * triggers.ts `verifierParentId`) is no attempt: it never blocks the real
 * attempt's end from moving its task.
 */
export const isTaskAttempt = () =>
  and(
    isNotNull(workItems.taskId),
    sql`coalesce(${workItems.parentInstanceId}, '') NOT LIKE 'routine:%'`,
    ...Object.values(VERIFIER_PARENTS).map(
      (prefix) =>
        sql`coalesce(${workItems.parentInstanceId}, '') NOT LIKE ${`${prefix}%`}`
    )
  );
