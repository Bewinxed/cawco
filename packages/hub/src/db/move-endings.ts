import type { MoveEnded } from "@cawco/core/session/controls";
import { eq } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { moveEndings } from "./schema";

/**
 * What became of the background tasks of a session's process as CawCo ended
 * it (core `MoveEnded`: those that ended, and those that go on without it),
 * kept from the machine's word until the session is told at its next start
 * (account-carry.ts `tellEndedByMove`), so a hub
 * restart in between never loses it. One per session: what is said before
 * it is told adds to it; telling it takes it.
 */
export interface MoveEndingsDb {
  /** Task `taskId`, kept as going on, ended before `instanceId` was told of it: its end alone is told. */
  readonly dropKept: (instanceId: string, taskId: string) => void;
  readonly put: (instanceId: string, ended: MoveEnded) => void;
  /** Takes what was kept for `instanceId`: read once, then gone. */
  readonly take: (instanceId: string) => MoveEnded | undefined;
}

/** `before`, not told yet, with `now` said after it. */
const together = (before: MoveEnded | undefined, now: MoveEnded): MoveEnded => {
  const how = (now.kept ?? before?.kept)?.how;
  return {
    tasks: [...(before?.tasks ?? []), ...now.tasks],
    ...(how
      ? {
          kept: {
            how,
            commands: [
              ...(before?.kept?.commands ?? []),
              ...(now.kept?.commands ?? []),
            ],
          },
        }
      : {}),
  };
};

export const moveEndingsDb = (db: BunSQLiteDatabase): MoveEndingsDb => {
  const kept = (instanceId: string): MoveEnded | undefined =>
    db
      .select()
      .from(moveEndings)
      .where(eq(moveEndings.instanceId, instanceId))
      .get()?.ended;
  return {
    dropKept: (instanceId, taskId) => {
      const ended = kept(instanceId);
      const commands = ended?.kept?.commands.filter(
        (one) => one.taskId !== taskId
      );
      if (!(ended?.kept && commands)) {
        return;
      }
      const { how } = ended.kept;
      const left: MoveEnded = {
        tasks: ended.tasks,
        ...(commands.length > 0 ? { kept: { commands, how } } : {}),
      };
      if (left.kept || left.tasks.length > 0) {
        db.update(moveEndings)
          .set({ ended: left })
          .where(eq(moveEndings.instanceId, instanceId))
          .run();
      } else {
        db.delete(moveEndings)
          .where(eq(moveEndings.instanceId, instanceId))
          .run();
      }
    },
    put: (instanceId, now) => {
      const values = {
        ended: together(kept(instanceId), now),
        createdAt: new Date(),
      };
      db.insert(moveEndings)
        .values({ instanceId, ...values })
        .onConflictDoUpdate({ target: moveEndings.instanceId, set: values })
        .run();
    },
    take: (instanceId) => {
      const row = db
        .delete(moveEndings)
        .where(eq(moveEndings.instanceId, instanceId))
        .returning()
        .get();
      return row?.ended;
    },
  };
};
