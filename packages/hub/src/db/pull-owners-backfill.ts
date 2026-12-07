/**
 * The pull requests sessions opened before the hub recorded who opens one
 * (0518 `session_pulls`), each recorded once on the session that opened it,
 * as the hub opens its store (db/migrate.ts's `opened` step). Each was found
 * in its session's transcript: a forge CLI's create in its shell, or a
 * connection's `create_pull_request`. A session the hub does not hold is
 * skipped and named in the log. The rows go in as the hub's own recording
 * does (hub session-pulls.ts `own`): under the project the session's records
 * live in, with no mark, so the poll's first follow of each is a baseline
 * (links.ts `followOne`) and raises nothing.
 */
import { FLEET_PROJECT_ID } from "@cawco/core/fleet-project";
import type { PullVia } from "@cawco/core/session-pulls";
import { shortId } from "@cawco/core/short-id";
import { itemOfUrl } from "@cawco/providers/registry";
import { eq } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { itemFor } from "./intake";
import { dataMigrations, instances, sessionPulls, workItems } from "./schema";

/** Each request, the session that opened it, how and when (transcript time). */
const OPENED: readonly {
  at: string;
  session: string;
  url: string;
  via: PullVia;
}[] = [
  {
    url: "https://github.com/huntabyte/vaul-svelte/pull/143",
    session: "60e6e125-05f1-4655-befd-565fb19e4cfd",
    via: "connection",
    at: "2026-12-05T16:03:58Z",
  },
  {
    url: "https://github.com/inokawa/virtua/pull/1068",
    session: "43a1f6f7-6b5e-4224-abae-d719137304f1",
    via: "shell",
    at: "2026-12-05T10:56:35Z",
  },
  {
    url: "https://github.com/inokawa/virtua/pull/1067",
    session: "43a1f6f7-6b5e-4224-abae-d719137304f1",
    via: "shell",
    at: "2026-12-05T10:52:23Z",
  },
  {
    url: "https://github.com/elysiajs/eden/pull/280",
    session: "5e7f341a-ef40-4b53-a8d0-793687b09b20",
    via: "shell",
    at: "2026-11-20T11:52:10Z",
  },
  {
    url: "https://github.com/elysiajs/eden/pull/279",
    session: "5c638046-6a7f-48fd-b2f8-2fbde7fb80ad",
    via: "shell",
    at: "2026-11-20T09:20:10Z",
  },
  {
    url: "https://github.com/excalidraw/excalidraw/pull/12561",
    session: "9f997798-96af-48e7-9237-25dcdcd425b2",
    via: "shell",
    at: "2026-11-06T06:04:38Z",
  },
  {
    url: "https://github.com/auvred/golar/pull/48",
    session: "493b9930-7362-40d2-8360-dc3d51392d9c",
    via: "shell",
    at: "2026-11-05T20:14:57Z",
  },
  ...[47, 46, 45, 44, 43, 42].map((n) => ({
    url: `https://github.com/auvred/golar/pull/${n}`,
    session: "23cb5219-f410-4369-83d2-2e1d1fa3e6a7",
    via: "shell" as const,
    at: "2026-10-23T18:00:00Z",
  })),
  ...[41, 40, 39].map((n) => ({
    url: `https://github.com/auvred/golar/pull/${n}`,
    session: "23cb5219-f410-4369-83d2-2e1d1fa3e6a7",
    via: "shell" as const,
    at: "2026-10-23T17:59:00Z",
  })),
  {
    url: "https://github.com/Leonxlnx/unlazy/pull/41",
    session: "8ddfd8a7-104e-46e9-883d-d926e37a7fad",
    via: "shell",
    at: "2026-10-13T10:00:42Z",
  },
];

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

/** The requests above recorded on their sessions, once, under the step's name. */
export const backfillPullOwnersOnce = (
  db: BunSQLiteDatabase,
  name: string
): void => {
  if (
    db.select().from(dataMigrations).where(eq(dataMigrations.name, name)).get()
  ) {
    return;
  }
  const written: string[] = [];
  const skipped: string[] = [];
  db.transaction((tx) => {
    for (const opened of OPENED) {
      const ref = itemOfUrl(opened.url);
      const projectId = recordsProject(tx, opened.session);
      if (!(ref?.kind === "pr" && projectId)) {
        skipped.push(`${opened.url} (${shortId(opened.session)})`);
        continue;
      }
      const item = itemFor(tx, projectId, ref);
      const made = tx
        .insert(sessionPulls)
        .values({
          instanceId: opened.session,
          projectId,
          itemId: item.id,
          url: ref.url,
          via: opened.via,
          ownedAt: new Date(opened.at),
        })
        .onConflictDoNothing()
        .returning({ itemId: sessionPulls.itemId })
        .all();
      if (made.length > 0) {
        written.push(`${ref.url} (${shortId(opened.session)})`);
      }
    }
    tx.insert(dataMigrations).values({ name, at: new Date() }).run();
  });
  console.info(
    `[session-pulls] recorded ${written.length} of ${OPENED.length} pull requests on the sessions that opened them${written.length > 0 ? `: ${written.join(", ")}` : ""}`
  );
  // A hub that holds none of these sessions (any hub but the one they ran
  // on) has nothing to name.
  if (written.length > 0 && skipped.length > 0) {
    console.info(
      `[session-pulls] no such session on this hub, not recorded: ${skipped.join(", ")}`
    );
  }
};
