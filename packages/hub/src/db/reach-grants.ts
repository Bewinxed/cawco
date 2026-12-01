/**
 * What sessions may reach outside their delegation trees (schema.ts
 * `reachGrants`), and the writes the hub made into a workspace for someone
 * other than its session, owed to that session's next message (schema.ts
 * `untoldWrites`).
 */
import type { ReachRight } from "@cawco/core/reach-rights";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { reachGrants, untoldWrites } from "./schema";

/** One standing grant: who holds it, and what it lets them do. */
export interface StandingGrant {
  grantee: string;
  right: ReachRight;
  thing: string;
}

/** A write owed to a workspace's session: its file, and who it was made for. */
export interface UntoldWrite {
  by: string;
  file: string;
}

export interface ReachGrantsDb {
  /**
   * `grantee` holds `right` on `thing` from now, granted by `grantor` (null:
   * the person); nothing new when an unrevoked grant of that right stands.
   */
  readonly grant: (grant: {
    grantee: string;
    grantor: string | null;
    right: ReachRight;
    thing: string;
  }) => void;
  /** The grants standing (not revoked) on any of `things`. */
  readonly standing: (things: readonly string[]) => StandingGrant[];
  /** Workspace `workspaceId`'s writes owed to its session, oldest first, taken: they are said once. */
  readonly takeWrites: (workspaceId: string) => UntoldWrite[];
  /** A write owed to workspace `workspaceId`'s session. */
  readonly writeUntold: (workspaceId: string, write: UntoldWrite) => void;
}

export const reachGrantsDb = (db: BunSQLiteDatabase): ReachGrantsDb => ({
  standing: (things) =>
    things.length === 0
      ? []
      : db
          .select({
            grantee: reachGrants.grantee,
            right: reachGrants.right,
            thing: reachGrants.thing,
          })
          .from(reachGrants)
          .where(
            and(
              inArray(reachGrants.thing, [...things]),
              isNull(reachGrants.revokedAt)
            )
          )
          .all(),
  grant: ({ grantee, grantor, right, thing }) => {
    const stands = db
      .select({ id: reachGrants.id })
      .from(reachGrants)
      .where(
        and(
          eq(reachGrants.thing, thing),
          eq(reachGrants.grantee, grantee),
          eq(reachGrants.right, right),
          isNull(reachGrants.revokedAt)
        )
      )
      .get();
    if (stands) {
      return;
    }
    db.insert(reachGrants)
      .values({ id: crypto.randomUUID(), grantee, grantor, right, thing })
      .run();
  },
  takeWrites: (workspaceId) =>
    db.transaction((tx) => {
      const rows = tx
        .select({ by: untoldWrites.by, file: untoldWrites.file })
        .from(untoldWrites)
        .where(eq(untoldWrites.workspaceId, workspaceId))
        .orderBy(asc(untoldWrites.at))
        .all();
      if (rows.length > 0) {
        tx.delete(untoldWrites)
          .where(eq(untoldWrites.workspaceId, workspaceId))
          .run();
      }
      return rows;
    }),
  writeUntold: (workspaceId, { by, file }) => {
    db.insert(untoldWrites)
      .values({ id: crypto.randomUUID(), workspaceId, file, by })
      .run();
  },
});
