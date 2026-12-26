/** The trees an artifact's doc may say a stage runs in (schema.ts `stageTrees`), by the tree's id. */
import { eq } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { stageTrees } from "./schema";

export interface StageTreesDb {
  readonly drop: (id: string) => void;
  /** Whether a doc of tree `id` may say a stage runs. */
  readonly has: (id: string) => boolean;
  readonly keep: (id: string, machineId: string) => void;
  /** The ids of machine `machineId`'s. */
  readonly on: (machineId: string) => string[];
}

export const stageTreesDb = (db: BunSQLiteDatabase): StageTreesDb => ({
  drop: (id) => {
    db.delete(stageTrees).where(eq(stageTrees.id, id)).run();
  },
  has: (id) =>
    db.select().from(stageTrees).where(eq(stageTrees.id, id)).get() !==
    undefined,
  keep: (id, machineId) => {
    db.insert(stageTrees)
      .values({ id, machineId })
      .onConflictDoUpdate({ target: stageTrees.id, set: { machineId } })
      .run();
  },
  on: (machineId) =>
    db
      .select({ id: stageTrees.id })
      .from(stageTrees)
      .where(eq(stageTrees.machineId, machineId))
      .all()
      .map(({ id }) => id),
});
