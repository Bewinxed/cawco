/**
 * The pull requests, merge requests and issues each session owns (schema
 * `session_pulls`, hub session-items.ts): written once as the session opens
 * one or takes one over (hub take-over.ts), read by the
 * poll that follows it (links.ts `readLinks`), by the router that hands an
 * update on it to its owner (event-routes.ts), and by the board, which lays
 * the requests on their session's row.
 *
 * An item is followed while it is open, whoever is left to hear of it: what
 * happens on an archived session's item is told to the nearest open session
 * above it (triggers.ts), and with every one of them archived it is recorded
 * on the item, which is then read less often (links.ts `QUIET_MS`).
 */

import { isOneOf } from "@cawco/core/one-of";
import { type OwnedVia, TAKEN_OVER } from "@cawco/core/session-items";
import type { SessionPull } from "@cawco/core/session-pulls";
import { unhandled } from "@cawco/core/unhandled";
import {
  type ChecksState,
  FORGE_IDS,
  type ItemRef,
  type ProviderId,
  type ReviewDecision,
} from "@cawco/providers/provider";
import { and, desc, eq, type SQL, sql } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { type ItemRow, mirrorRefOf } from "./external-items";
import { inArray } from "./in-array";
import { itemFor } from "./intake";
import { externalItems, instances, sessionPulls } from "./schema";
import type { ForgeOfProject } from "./task-links";

/** Where the follow of an item stands, as the poll keeps it between reads: its head, checks and review are a request's alone, null on an issue. */
export interface ItemMark {
  checks: ChecksState | null;
  checksEtag: string | null;
  checksFailed: string[];
  head: string | null;
  review: ReviewDecision | null;
}

/** An owned item's mark, and from when what happens on it is told, ms (schema `told_from`): where its first follow reads from. */
export interface OwnedMark extends ItemMark {
  toldFrom: number;
}

/** A session that owns an item: under which project, how it came to, and from when what happens on it is told to it, ms (schema `told_from`). */
export interface ItemOwner {
  id: string;
  projectId: string;
  toldFrom: number;
  via: OwnedVia;
}

/** What the board and a session's own reads say of a request's state: a pull request's alone. */
const pullState = (state: ItemRow["state"]): SessionPull["state"] => {
  switch (state) {
    case "open":
    case "draft":
    case "merged":
    case "closed":
      return state;
    case "canceled":
      return "closed";
    case "running":
    case "green":
    case "red":
    case null:
      return null;
    default:
      return unhandled("pull request state", state);
  }
};

export interface SessionItemsDb {
  /**
   * The project's items on `forge` its sessions own, each with whether
   * someone may still hear of it ({@link heard}): the items the poll follows
   * there.
   */
  readonly followed: (
    projectId: string,
    forge: { host: string; provider: ProviderId }
  ) => { heard: boolean; item: ItemRow }[];
  /** Each project and forge with an item a session owns: where the poll's follows go. */
  readonly forges: () => ForgeOfProject[];
  /** Where the follow of item `itemId` stands, and from when its first owner is told of it; undefined when no session owns it. */
  readonly markOf: (itemId: string) => OwnedMark | undefined;
  /** The requests each session owns, oldest first, by session; a session that owns none is left out. */
  readonly ofSessions: (ids: readonly string[]) => Map<string, SessionPull[]>;
  /**
   * `instanceId` owns the item `ref` names, kept under `projectId`, which
   * it opened or took over at `at`; answers whether it is new (a session
   * that owns it already writes nothing). Where the item's follow stands is
   * the item's, so a later owner's row starts with it.
   */
  readonly own: (input: {
    at: Date;
    instanceId: string;
    projectId: string;
    ref: ItemRef;
    via: OwnedVia;
  }) => boolean;
  /**
   * The sessions that own the project's item at `url`, whether over or not:
   * the last to take it over first, as no open session answered for it
   * then, then those that opened it, the first first.
   */
  readonly owners: (projectId: string, url: string) => ItemOwner[];
  /** The sessions that own the item `ref` names, in any project, in the order of {@link owners}. */
  readonly ownersAnywhere: (ref: ItemRef) => ItemOwner[];
  /** The follow of item `itemId` moved to `mark`; `moved`: what its owners' rows show of it changed, so their rows are laid again. */
  readonly setMark: (itemId: string, mark: ItemMark, moved: boolean) => void;
  /** Whether sessions own item `itemId` and each of them, and every one above it, is archived: what happens on it is told to no one. */
  readonly unheard: (itemId: string) => boolean;
}

/** The session that owns an item, or one above it (its `parent_instance_id`, and up), is not archived. */
const heard = sql<number>`EXISTS (
  WITH RECURSIVE line(id) AS (
    SELECT ${sessionPulls.instanceId}
    UNION SELECT below.parent_instance_id FROM line JOIN ${instances} AS below ON below.id = line.id
      WHERE below.parent_instance_id IS NOT NULL
  ) SELECT 1 FROM line JOIN ${instances} AS one ON one.id = line.id
    WHERE one.status <> 'discarded'
)`;

const MARK = {
  head: sessionPulls.head,
  checks: sessionPulls.checks,
  checksEtag: sessionPulls.checksEtag,
  checksFailed: sessionPulls.checksFailed,
  review: sessionPulls.review,
};

/** The owners of the items `where` names, the last to take one over first, then its openers, the first first. */
const ownersWhere = (
  db: BunSQLiteDatabase,
  where: SQL | undefined
): ItemOwner[] =>
  db
    .select({
      id: sessionPulls.instanceId,
      projectId: sessionPulls.projectId,
      toldFrom: sessionPulls.toldFrom,
      via: sessionPulls.via,
      takenOver: sessionPulls.takenOver,
    })
    .from(sessionPulls)
    .innerJoin(externalItems, eq(externalItems.id, sessionPulls.itemId))
    .where(where)
    .orderBy(
      desc(sql`iif(${sessionPulls.takenOver}, ${sessionPulls.ownedAt}, 0)`),
      sessionPulls.ownedAt
    )
    .all()
    .map(({ takenOver, ...row }) => ({
      ...row,
      toldFrom: row.toldFrom.getTime(),
      // `via` holds what 0.1.24 reads (rollback-keeps.ts `VIA_KEEP`).
      via: takenOver ? TAKEN_OVER : row.via,
    }));

export const sessionItemsDb = (db: BunSQLiteDatabase): SessionItemsDb => ({
  ofSessions: (ids) => {
    const by = new Map<string, SessionPull[]>();
    if (ids.length === 0) {
      return by;
    }
    const rows = db
      .select({ pull: sessionPulls, item: externalItems })
      .from(sessionPulls)
      .innerJoin(externalItems, eq(externalItems.id, sessionPulls.itemId))
      .where(
        and(
          inArray(sessionPulls.instanceId, [...ids]),
          eq(externalItems.kind, "pr")
        )
      )
      .orderBy(sessionPulls.ownedAt)
      .all();
    for (const { pull, item } of rows) {
      const shown: SessionPull = {
        url: pull.url,
        repo: item.container,
        ref: item.ref,
        title: item.title,
        state: pullState(item.state),
        checks: pull.checks,
        review: pull.review,
        head: pull.head,
        ownedAt: pull.ownedAt.getTime(),
        movedAt: pull.movedAt?.getTime() ?? null,
        problem: item.problem,
      };
      by.set(pull.instanceId, [...(by.get(pull.instanceId) ?? []), shown]);
    }
    return by;
  },
  followed: (projectId, forge) => {
    const rows = db
      .select({ item: externalItems, heard: sql<number>`max(${heard})` })
      .from(sessionPulls)
      .innerJoin(externalItems, eq(externalItems.id, sessionPulls.itemId))
      .where(
        and(
          eq(sessionPulls.projectId, projectId),
          eq(externalItems.provider, forge.provider),
          sql`lower(${externalItems.host}) = lower(${forge.host})`
        )
      )
      .groupBy(externalItems.id)
      .all();
    return rows.map((row) => ({ item: row.item, heard: row.heard === 1 }));
  },
  forges: () =>
    db
      .selectDistinct({
        projectId: sessionPulls.projectId,
        provider: externalItems.provider,
        host: sql<string>`lower(${externalItems.host})`,
      })
      .from(sessionPulls)
      .innerJoin(externalItems, eq(externalItems.id, sessionPulls.itemId))
      .all()
      .flatMap((row) =>
        isOneOf(FORGE_IDS, row.provider)
          ? [{ ...row, provider: row.provider }]
          : []
      ),
  markOf: (itemId) => {
    const kept = db
      .select({ toldFrom: sessionPulls.toldFrom, ...MARK })
      .from(sessionPulls)
      .where(eq(sessionPulls.itemId, itemId))
      .orderBy(sessionPulls.ownedAt)
      .get();
    return kept && { ...kept, toldFrom: kept.toldFrom.getTime() };
  },
  owners: (projectId, url) =>
    ownersWhere(
      db,
      and(eq(sessionPulls.projectId, projectId), eq(externalItems.url, url))
    ),
  ownersAnywhere: (ref) => {
    const { provider, host, container, kind, key } = mirrorRefOf(ref);
    return ownersWhere(
      db,
      and(
        eq(externalItems.provider, provider),
        eq(externalItems.host, host),
        eq(externalItems.container, container),
        eq(externalItems.kind, kind),
        eq(externalItems.key, key)
      )
    );
  },
  own: ({ at, instanceId, projectId, ref, via }) =>
    db.transaction((tx) => {
      const item = itemFor(tx, projectId, ref);
      const mark = tx
        .select(MARK)
        .from(sessionPulls)
        .where(eq(sessionPulls.itemId, item.id))
        .limit(1)
        .get();
      const made = tx
        .insert(sessionPulls)
        .values({
          instanceId,
          projectId,
          itemId: item.id,
          url: ref.url,
          via,
          takenOver: via === TAKEN_OVER,
          ownedAt: at,
          toldFrom: at,
          ...mark,
        })
        .onConflictDoNothing()
        .returning({ itemId: sessionPulls.itemId })
        .all();
      return made.length > 0;
    }),
  unheard: (itemId) =>
    db
      .select({ heard: sql<number | null>`max(${heard})` })
      .from(sessionPulls)
      .where(eq(sessionPulls.itemId, itemId))
      .get()?.heard === 0,
  setMark: (itemId, mark, moved) => {
    db.update(sessionPulls)
      .set({ ...mark, ...(moved ? { movedAt: new Date() } : {}) })
      .where(eq(sessionPulls.itemId, itemId))
      .run();
  },
});
