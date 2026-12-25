/**
 * The work items of the runs the hub started on other sessions' work, by
 * those sessions: the reading down of answerers.ts `workOf`. A check's
 * reviewer hangs under the session that runs the item it checks now, by the
 * item its parent id names (core triggers.ts `verifierParentId`), or, for a
 * check a chat asked of an artifact, the session that asked; a trigger's run
 * on a session (fleet watch's overseer), under that session.
 */

import { thingParentId, VERIFIER_PARENTS } from "@cawco/core/triggers";
import { type SQL, sql } from "drizzle-orm";
import { designChecks, instances, workItems } from "./schema";

/** The ids of the work items of the runs on `sessions`' work, as a subquery: each a lookup on the parent's index. */
export const runsOnWork = (sessions: readonly string[]): SQL => {
  const asked = sql`json_each(${JSON.stringify(sessions)})`;
  // `acceptance:<item>` and `acceptance:<item>:<session>`: `;` sorts right after `:`.
  const checking = (prefix: string): SQL =>
    sql`SELECT run.id FROM ${asked} one
      CROSS JOIN ${instances} worker ON worker.id = one.value
      CROSS JOIN ${workItems} run
        ON run.parent_instance_id >= ${prefix} || worker.work_item_id
        AND run.parent_instance_id < ${prefix} || worker.work_item_id || ';'`;
  return sql`(${checking(VERIFIER_PARENTS.acceptance)}
    UNION ${checking(VERIFIER_PARENTS.design)}
    UNION SELECT run.id FROM ${asked} one
      CROSS JOIN ${workItems} run
        ON run.parent_instance_id = ${thingParentId({ kind: "session", id: "" })} || one.value
    UNION SELECT verifier_item_id FROM ${designChecks}
      WHERE requester_id IN (SELECT value FROM ${asked}) AND verifier_item_id IS NOT NULL)`;
};
