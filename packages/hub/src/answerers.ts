/**
 * THE ONE RULE OF WHO ANSWERS FOR A SESSION: whose word settles what it
 * asks, who sees it wait, and who stands above it.
 *
 * It is the session that directs the work it stands on ({@link workOf}).
 * Any session stands on its own work, so a delegate's is its parent (core
 * `controllerOf`). A run the hub started on another session's work stands
 * on that work: a check's reviewer on the work it checks, fleet watch's
 * overseer on the session it was started about. So a reviewer's ask goes
 * where its worker's own would, never to the worker: it doesn't approve
 * what its own judge does. Null is the person: nobody but them directs that
 * work, or the run stands on no session's (a routine's, a task's, an
 * artifact's).
 *
 * Each reader takes the rule from here: where an ask goes and who hears of
 * it (ask-routing.ts `delegateAskParent`), who may answer it
 * (delegation-sends.ts), a session's line (reach.ts `above`,
 * delegation-tree.ts `lineSessions`), and what a check waits on
 * (check-waits.ts). Read down, from a session to the runs on its work, it is
 * db/runs-on-work.ts.
 *
 * It says nothing of whose a run is. A run the hub started still reports to
 * the hub, and its cost, its account and its stop follow its parent and its
 * work item, never this.
 */

import { controllerOf } from "@cawco/core/controller";
import type { InstanceRow } from "@cawco/core/protocol";
import { hubParentOf, sessionThingOf } from "@cawco/core/triggers";
import type { DbShape } from "./db";

type AnswerersDb = Pick<DbShape, "getInstancesByIds" | "workItem">;

const rowOf = (
  db: AnswerersDb,
  id: string | null | undefined
): InstanceRow | undefined => (id ? db.getInstancesByIds([id])[0] : undefined);

/** The session the run whose parent id is `parentId` was started on: the one a check's item runs in now (else the one it ran in as the check began), or the one a trigger is about. */
export const startedOn = (
  db: AnswerersDb,
  parentId: string | null | undefined
): string | undefined => {
  const parent = hubParentOf(parentId);
  return parent?.kind === "verifier"
    ? (db.workItem(parent.itemId)?.instanceId ?? parent.builder)
    : sessionThingOf(parentId);
};

/** The session whose work `row` stands on: `row` itself, or, for a run the hub started on another session's work, that one. */
export const workOf = (db: AnswerersDb, row: InstanceRow): InstanceRow => {
  const seen = new Set([row.id]);
  let at = row;
  for (;;) {
    const on = rowOf(db, startedOn(db, at.parentInstanceId));
    if (!on || seen.has(on.id)) {
      return at;
    }
    seen.add(on.id);
    at = on;
  }
};

/** The session that answers for `row` (this module's rule); undefined when the person does. */
export const answererOf = (
  db: AnswerersDb,
  row: InstanceRow
): InstanceRow | undefined => rowOf(db, controllerOf(workOf(db, row)));

/** Every session above `row`, nearest first: the one that answers for it, the one that answers for that, up to one the person does. */
export const answerersOf = (
  db: AnswerersDb,
  row: InstanceRow
): InstanceRow[] => {
  const above: InstanceRow[] = [];
  const seen = new Set([row.id]);
  let up = answererOf(db, row);
  while (up && !seen.has(up.id)) {
    above.push(up);
    seen.add(up.id);
    up = answererOf(db, up);
  }
  return above;
};
