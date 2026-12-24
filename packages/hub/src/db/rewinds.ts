import { eq } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { instanceRewind } from "./schema";

/** The rewinds their machines have not answered for yet (schema.ts `instanceRewind`). */
export interface RewindsDb {
  /** The start that went under `requestId` was answered: the session whose rewind it carried, which is the hub's no more; none when it carried none. */
  readonly answered: (requestId: string) => string | undefined;
  /** A person took session `instanceId` back to message `atMessage`, over any rewind of it still waited on. */
  readonly ask: (instanceId: string, atMessage: string) => void;
  /** The session's rewind is refused before its start went. */
  readonly drop: (instanceId: string) => void;
  /** The session's rewind goes with the start under `requestId`. */
  readonly goes: (instanceId: string, requestId: string) => void;
  /** The rewind the session still waits on, if any. */
  readonly of: (
    instanceId: string
  ) => { atMessage: string; rewindId: string } | undefined;
}

export const rewindsDb = (db: BunSQLiteDatabase): RewindsDb => ({
  answered: (requestId) => {
    const carried = db
      .select({ instanceId: instanceRewind.instanceId })
      .from(instanceRewind)
      .where(eq(instanceRewind.requestId, requestId))
      .get();
    if (!carried) {
      return;
    }
    db.delete(instanceRewind)
      .where(eq(instanceRewind.requestId, requestId))
      .run();
    return carried.instanceId;
  },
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
  of: (instanceId) =>
    db
      .select({
        atMessage: instanceRewind.atMessage,
        rewindId: instanceRewind.rewindId,
      })
      .from(instanceRewind)
      .where(eq(instanceRewind.instanceId, instanceId))
      .get(),
});
