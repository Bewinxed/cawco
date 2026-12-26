/**
 * What sessions may reach outside their delegation trees (schema.ts
 * `reachGrants`), and the writes the hub made into a tree for someone other
 * than the sessions working there, owed to each one's next message
 * (schema.ts `untoldWrites`).
 */
import type { ReachRight } from "@cawco/core/reach-rights";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { inArray } from "./in-array";
import { reachGrants, untoldWrites } from "./schema";

/** One standing grant: who holds it, and what it lets them do. */
export interface StandingGrant {
  grantee: string;
  right: ReachRight;
  thing: string;
}

/** A standing grant whole: also who granted it (null: the person), when, and its row's id. */
export interface GrantRow extends StandingGrant {
  at: Date;
  grantor: string | null;
  id: string;
}

/** A write owed to a session working where it was made: its file, and who it was made for. */
export interface UntoldWrite {
  by: string;
  file: string;
}

export interface ReachGrantsDb {
  /**
   * `grantee` holds `right` on `thing` from now, granted by `grantor` (null:
   * the person). When an unrevoked grant of that right stands, that row is
   * refreshed (granted now, by `grantor`) and no second is made: answers
   * which it was.
   */
  readonly grant: (grant: {
    grantee: string;
    grantor: string | null;
    right: ReachRight;
    thing: string;
  }) => "granted" | "refreshed";
  /** Grant rows `ids` revoked now: `reaches` reads none of them from here on. */
  readonly revoke: (ids: readonly string[]) => void;
  /** The grants standing (not revoked) on any of `things`. */
  readonly standing: (things: readonly string[]) => StandingGrant[];
  /** The grants standing to any of `grantees`, newest first. */
  readonly standingTo: (grantees: readonly string[]) => GrantRow[];
  /** The writes owed to session `instanceId`, oldest first, taken: they are said once. */
  readonly takeWrites: (instanceId: string) => UntoldWrite[];
  /** A write owed to each of sessions `instanceIds`. */
  readonly writeUntold: (
    instanceIds: readonly string[],
    write: UntoldWrite
  ) => void;
}

/** A grant row's columns as {@link GrantRow} names them. */
const GRANT_COLUMNS = {
  at: reachGrants.at,
  grantee: reachGrants.grantee,
  grantor: reachGrants.grantor,
  id: reachGrants.id,
  right: reachGrants.right,
  thing: reachGrants.thing,
};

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
      db.update(reachGrants)
        .set({ at: new Date(), grantor })
        .where(eq(reachGrants.id, stands.id))
        .run();
      return "refreshed";
    }
    db.insert(reachGrants)
      .values({ id: crypto.randomUUID(), grantee, grantor, right, thing })
      .run();
    return "granted";
  },
  revoke: (ids) => {
    if (ids.length > 0) {
      db.update(reachGrants)
        .set({ revokedAt: new Date() })
        .where(
          and(inArray(reachGrants.id, [...ids]), isNull(reachGrants.revokedAt))
        )
        .run();
    }
  },
  standingTo: (grantees) =>
    grantees.length === 0
      ? []
      : db
          .select(GRANT_COLUMNS)
          .from(reachGrants)
          .where(
            and(
              inArray(reachGrants.grantee, [...grantees]),
              isNull(reachGrants.revokedAt)
            )
          )
          .orderBy(desc(reachGrants.at))
          .all(),
  takeWrites: (instanceId) =>
    db.transaction((tx) => {
      const rows = tx
        .select({ by: untoldWrites.by, file: untoldWrites.file })
        .from(untoldWrites)
        .where(eq(untoldWrites.instanceId, instanceId))
        .orderBy(asc(untoldWrites.at))
        .all();
      if (rows.length > 0) {
        tx.delete(untoldWrites)
          .where(eq(untoldWrites.instanceId, instanceId))
          .run();
      }
      return rows;
    }),
  writeUntold: (instanceIds, { by, file }) => {
    if (instanceIds.length === 0) {
      return;
    }
    db.insert(untoldWrites)
      .values(
        instanceIds.map((instanceId) => ({
          id: crypto.randomUUID(),
          instanceId,
          file,
          by,
        }))
      )
      .run();
  },
});
