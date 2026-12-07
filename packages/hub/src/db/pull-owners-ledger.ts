/**
 * The pull and merge requests CawCo's write ledger says a session opened
 * (`external_writes`: kind `pr`, by `session:<id>`, its opening one of the
 * events it caused), each recorded once on that session as the hub opens
 * its store (db/migrate.ts's `opened` step): those opened before the hub
 * recorded who opens one (0518 `session_pulls`). A forge_post's
 * `change-request.open` and a connection's write are recorded there alike,
 * so the way is `ledger`. A session the hub no longer holds is passed over.
 * Each row goes in as the hub's own recording does (hub session-pulls.ts
 * `own`): under the project the session's records live in, with no mark, so
 * the poll's first follow of it is a baseline (links.ts `followOne`) and
 * raises nothing.
 */
import { FLEET_PROJECT_ID } from "@cawco/core/fleet-project";
import { eventKeys } from "@cawco/providers/event-keys";
import { itemOfUrl } from "@cawco/providers/registry";
import { and, eq, isNull, like } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { itemFor } from "./intake";
import {
  dataMigrations,
  externalWrites,
  instances,
  sessionPulls,
  workItems,
} from "./schema";

const BY_SESSION = "session:";

/** The project session `id`'s records live in (records-project.ts `recordsProjectOf`); undefined for a session the hub does not hold. */
const recordsProject = (
  db: Pick<BunSQLiteDatabase, "select">,
  id: string
): string | undefined => {
  const row = db
    .select({
      projectId: instances.projectId,
      workItemId: instances.workItemId,
    })
    .from(instances)
    .where(eq(instances.id, id))
    .get();
  if (!row) {
    return;
  }
  const ofItem = row.workItemId
    ? db
        .select({ projectId: workItems.projectId })
        .from(workItems)
        .where(eq(workItems.id, row.workItemId))
        .get()?.projectId
    : null;
  return row.projectId ?? ofItem ?? FLEET_PROJECT_ID;
};

/** The ledger's requests recorded on the sessions that opened them, once, under the step's name. */
export const ownLedgerPullsOnce = (
  db: BunSQLiteDatabase,
  name: string
): void => {
  if (
    db.select().from(dataMigrations).where(eq(dataMigrations.name, name)).get()
  ) {
    return;
  }
  let recorded = 0;
  let gone = 0;
  db.transaction((tx) => {
    const opened = tx
      .select({
        by: externalWrites.by,
        key: externalWrites.key,
        url: externalWrites.url,
        events: externalWrites.events,
        at: externalWrites.at,
      })
      .from(externalWrites)
      .where(
        and(
          eq(externalWrites.kind, "pr"),
          isNull(externalWrites.commentId),
          like(externalWrites.by, `${BY_SESSION}%`)
        )
      )
      .orderBy(externalWrites.at)
      .all()
      .filter((row) => row.events.includes(eventKeys.opened("pr", row.key)));
    for (const row of opened) {
      const instanceId = row.by.slice(BY_SESSION.length);
      const ref = itemOfUrl(row.url);
      const projectId = recordsProject(tx, instanceId);
      if (!(ref?.kind === "pr" && projectId)) {
        gone += 1;
        continue;
      }
      const item = itemFor(tx, projectId, ref);
      recorded += tx
        .insert(sessionPulls)
        .values({
          instanceId,
          projectId,
          itemId: item.id,
          url: ref.url,
          via: "ledger",
          ownedAt: row.at,
        })
        .onConflictDoNothing()
        .returning({ itemId: sessionPulls.itemId })
        .all().length;
    }
    tx.insert(dataMigrations).values({ name, at: new Date() }).run();
  });
  console.info(
    `[session-pulls] ${recorded} request(s) the write ledger says a session opened recorded on it${gone > 0 ? `; ${gone} passed over, their session gone` : ""}`
  );
};
