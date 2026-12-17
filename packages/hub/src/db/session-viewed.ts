import { and, eq } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { sessionViewed } from "./schema";

/** The files of a session's changes the person marked viewed (schema `sessionViewed`). */
export interface SessionViewedDb {
  /** Each file marked, by its path, with the digest it was viewed at. */
  readonly of: (instanceId: string) => Record<string, string>;
  /** Marks file `path` viewed at `digest`, in place of what it was viewed at before; null takes its mark away. */
  readonly set: (
    instanceId: string,
    path: string,
    digest: string | null
  ) => void;
}

export const sessionViewedDb = (db: BunSQLiteDatabase): SessionViewedDb => ({
  of: (instanceId) =>
    Object.fromEntries(
      db
        .select({ path: sessionViewed.path, digest: sessionViewed.digest })
        .from(sessionViewed)
        .where(eq(sessionViewed.instanceId, instanceId))
        .all()
        .map(({ path, digest }) => [path, digest])
    ),
  set: (instanceId, path, digest) => {
    if (digest === null) {
      db.delete(sessionViewed)
        .where(
          and(
            eq(sessionViewed.instanceId, instanceId),
            eq(sessionViewed.path, path)
          )
        )
        .run();
      return;
    }
    db.insert(sessionViewed)
      .values({ instanceId, path, digest })
      .onConflictDoUpdate({
        target: [sessionViewed.instanceId, sessionViewed.path],
        set: { digest },
      })
      .run();
  },
});
