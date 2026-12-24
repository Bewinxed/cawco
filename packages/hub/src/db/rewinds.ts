import { eq, sql } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { instanceRewind } from "./schema";

/** The rewinds their machines have not answered for yet (schema.ts `instanceRewind`). */
export interface RewindsDb {
  /** A person took session `instanceId` back to message `atMessage`, over any rewind of it still waited on. */
  readonly ask: (instanceId: string, atMessage: string) => void;
  /** The session whose rewind the start under `requestId` carries; none when it carries none. */
  readonly carriedBy: (requestId: string) => string | undefined;
  /** The session's rewind is the hub's no more: its machine made it, or it was refused. */
  readonly drop: (instanceId: string) => void;
  /** The session's rewind goes with the start under `requestId`. */
  readonly goes: (instanceId: string, requestId: string) => void;
  /** The rewind the session still waits on, if any. */
  readonly of: (
    instanceId: string
  ) => { atMessage: string; rewindId: string } | undefined;
}

export const rewindsDb = (db: BunSQLiteDatabase): RewindsDb => {
  // Asked of every frame a session says (transcripts.ts `rewinding`).
  const waiting = db
    .select({
      atMessage: instanceRewind.atMessage,
      rewindId: instanceRewind.rewindId,
    })
    .from(instanceRewind)
    .where(eq(instanceRewind.instanceId, sql.placeholder("instanceId")))
    .prepare();
  return {
    ask: (instanceId, atMessage) => {
      const asked = {
        atMessage,
        rewindId: crypto.randomUUID(),
        requestId: null,
      };
      db.insert(instanceRewind)
        .values({ instanceId, ...asked })
        .onConflictDoUpdate({ target: instanceRewind.instanceId, set: asked })
        .run();
    },
    carriedBy: (requestId) =>
      db
        .select({ instanceId: instanceRewind.instanceId })
        .from(instanceRewind)
        .where(eq(instanceRewind.requestId, requestId))
        .get()?.instanceId,
    drop: (instanceId) => {
      db.delete(instanceRewind)
        .where(eq(instanceRewind.instanceId, instanceId))
        .run();
    },
    goes: (instanceId, requestId) => {
      db.update(instanceRewind)
        .set({ requestId })
        .where(eq(instanceRewind.instanceId, instanceId))
        .run();
    },
    of: (instanceId) => waiting.get({ instanceId }),
  };
};
