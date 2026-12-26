import { and, eq, exists, gt, isNull, lte, or, sql } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { ownerDevices, previewPasses, previewPassOrigins } from "./schema";

type PreviewPassRow = typeof previewPasses.$inferSelect;

/** A pass that stands, and whether it is a paired browser's: its cookie proves less than the app's own (preview-access.ts). */
export type LivePass = PreviewPassRow & { browser: boolean };

/**
 * A pass as an entry gives it: its row's own fields, and the origins it
 * opens: `every` for the person's, a session's origin keys for its own.
 */
export type PreviewPassGiven = Omit<
  PreviewPassRow,
  "opensEvery" | "scopeUnread"
> & { opens: "every" | readonly string[] };

/**
 * Host mode's passes (preview-access.ts), one row per browser that entered:
 * the person's, which opens every origin, and each session's own from
 * `artifact_browse` (its `instanceId`), which opens the origins its
 * `preview_pass_origins` rows name.
 */
export interface PreviewPassesDb {
  /** When pass `id` ends, as its row says; undefined once it is gone. */
  readonly endOf: (id: string) => Date | undefined;
  /**
   * The live pass whose token hashes to `tokenHash`, when it opens origin
   * `key`: the person's opens every one, and alone learns of a name nobody
   * holds (`key` undefined); a session's, the origins its rows name.
   * Undefined once it lapsed, was revoked, never was, or opens none such.
   */
  readonly live: (
    tokenHash: string,
    now: Date,
    key: string | undefined
  ) => LivePass | undefined;
  /** Session `instanceId`'s passes, each with the artifact it was given for (null: a picture's). */
  readonly ofSession: (
    instanceId: string
  ) => { artifactId: string | null; id: string }[];
  /**
   * A pass given at an entry, `replacing` (the token hash the browser
   * presented, if any) gone in the same write, and every lapsed pass with
   * it. False, and nothing kept, when its device is no longer paired.
   */
  readonly open: (
    pass: PreviewPassGiven,
    replacing: { tokenHash: string; until: Date } | null
  ) => boolean;
  /** Whether the person holds a live pass on device `deviceId` (null: a trusted hub's). */
  readonly person: (deviceId: string | null, now: Date) => boolean;
  /**
   * Every pass of paired device `deviceId`, every pass of session
   * `instanceId`, the one named `id`, or the one whose token hashes to
   * `tokenHash`, is gone; how many went.
   */
  readonly revoke: (by: PassesNamed) => number;
  /** The pass was used at `at`. */
  readonly touch: (id: string, at: Date) => void;
}

/** The passes a revoke takes. */
type PassesNamed =
  | { deviceId: string }
  | { id: string }
  | { instanceId: string }
  | { tokenHash: string };

/** The column `by` names, and its value. */
const revoked = (by: PassesNamed) => {
  if ("deviceId" in by) {
    return eq(previewPasses.deviceId, by.deviceId);
  }
  if ("id" in by) {
    return eq(previewPasses.id, by.id);
  }
  return "instanceId" in by
    ? eq(previewPasses.instanceId, by.instanceId)
    : eq(previewPasses.tokenHash, by.tokenHash);
};

/** `ended` is told each time a pass goes, or is to end sooner than it was. */
export const previewPassesDb = (
  db: BunSQLiteDatabase,
  ended: () => void = () => undefined
): PreviewPassesDb => ({
  endOf: (id) =>
    db
      .select({ at: previewPasses.expiresAt })
      .from(previewPasses)
      .where(eq(previewPasses.id, id))
      .get()?.at,
  live: (tokenHash, now, key) => {
    const found = db
      .select({ pass: previewPasses, kind: ownerDevices.kind })
      .from(previewPasses)
      .leftJoin(ownerDevices, eq(ownerDevices.id, previewPasses.deviceId))
      .where(
        and(
          eq(previewPasses.tokenHash, tokenHash),
          gt(previewPasses.expiresAt, now),
          or(
            eq(previewPasses.opensEvery, true),
            key === undefined
              ? undefined
              : exists(
                  db
                    .select({ one: sql`1` })
                    .from(previewPassOrigins)
                    .where(
                      and(
                        eq(previewPassOrigins.passId, previewPasses.id),
                        eq(previewPassOrigins.originKey, key)
                      )
                    )
                )
          )
        )
      )
      .get();
    return found && { ...found.pass, browser: found.kind === "browser" };
  },
  ofSession: (instanceId) =>
    db
      .select({ artifactId: previewPasses.artifactId, id: previewPasses.id })
      .from(previewPasses)
      .where(eq(previewPasses.instanceId, instanceId))
      .all(),
  person: (deviceId, now) =>
    db
      .select({ id: previewPasses.id })
      .from(previewPasses)
      .where(
        and(
          deviceId === null
            ? isNull(previewPasses.deviceId)
            : eq(previewPasses.deviceId, deviceId),
          isNull(previewPasses.instanceId),
          eq(previewPasses.opensEvery, true),
          gt(previewPasses.expiresAt, now)
        )
      )
      .get() !== undefined,
  open: ({ opens, ...row }, replacing) => {
    const given = db.transaction((tx) => {
      tx.delete(previewPasses)
        .where(lte(previewPasses.expiresAt, row.createdAt))
        .run();
      if (replacing) {
        tx.update(previewPasses)
          .set({ expiresAt: replacing.until })
          .where(
            and(
              eq(previewPasses.tokenHash, replacing.tokenHash),
              gt(previewPasses.expiresAt, replacing.until)
            )
          )
          .run();
      }
      if (
        row.deviceId &&
        !tx
          .select({ id: ownerDevices.id })
          .from(ownerDevices)
          .where(eq(ownerDevices.id, row.deviceId))
          .get()
      ) {
        return false;
      }
      tx.insert(previewPasses)
        .values({ ...row, opensEvery: opens === "every", scopeUnread: null })
        .run();
      if (opens !== "every" && opens.length > 0) {
        tx.insert(previewPassOrigins)
          .values(opens.map((originKey) => ({ passId: row.id, originKey })))
          .onConflictDoNothing()
          .run();
      }
      return true;
    });
    if (replacing) {
      ended();
    }
    return given;
  },
  revoke: (by) => {
    const gone = db
      .delete(previewPasses)
      .where(revoked(by))
      .returning({ id: previewPasses.id })
      .all().length;
    if (gone > 0) {
      ended();
    }
    return gone;
  },
  touch: (id, at) => {
    db.update(previewPasses)
      .set({ lastSeenAt: at })
      .where(eq(previewPasses.id, id))
      .run();
  },
});
