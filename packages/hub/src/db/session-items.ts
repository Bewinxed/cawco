/**
 * The pull requests, merge requests and issues each session owns (schema
 * `session_pulls`, hub session-items.ts): written once as the session opens one, read by the
 * poll that follows it (links.ts `readLinks`), by the router that hands an
 * update on it to its owner (event-routes.ts), and by the board, which lays
 * the requests on their session's row.
 *
 * An item is followed while it is open and a session that owns it is not
 * archived (its status `discarded`): an archived session hears nothing, and
 * nothing is read for it.
 */

import { isOneOf } from "@cawco/core/one-of";
import type { OpenedVia } from "@cawco/core/session-items";
import type { SessionPull } from "@cawco/core/session-pulls";
import { unhandled } from "@cawco/core/unhandled";
import {
  type ChecksState,
  FORGE_IDS,
  type ItemRef,
  type ProviderId,
  type ReviewDecision,
} from "@cawco/providers/provider";
import { and, eq, ne, sql } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import type { ItemRow } from "./external-items";
import { inArray } from "./in-array";
import { itemFor } from "./intake";
import { externalItems, instances, sessionPulls } from "./schema";
import type { ForgeOfProject } from "./task-links";

/** Where the follow of an item stands, as the poll keeps it between reads: its head, checks and review are a request's alone, null on an issue. */
export interface ItemMark {
  checks: ChecksState | null;
  checksEtag: string | null;
  head: string | null;
  review: ReviewDecision | null;
}

/** An owned item's mark, and from when what happens on it is told, ms (schema `told_from`): where its first follow reads from. */
export interface OwnedMark extends ItemMark {
  toldFrom: number;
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
   * The project's items on `forge` a session owns and is not archived:
   * the items the poll follows there.
   */
  readonly followed: (
    projectId: string,
    forge: { host: string; provider: ProviderId }
  ) => ItemRow[];
  /** Each project and forge a session that is not archived owns an item on: where the poll's follows go. */
  readonly forges: () => ForgeOfProject[];
  /** Where the follow of item `itemId` stands, and from when it is told; undefined when no session owns it. */
  readonly markOf: (itemId: string) => OwnedMark | undefined;
  /** The requests each session owns, oldest first, by session; a session that owns none is left out. */
  readonly ofSessions: (ids: readonly string[]) => Map<string, SessionPull[]>;
  /**
   * `instanceId` owns the item `ref` names, kept under `projectId`, which
   * it opened at `at`; answers whether it is new (a session that owns it
   * already writes nothing).
   */
  readonly own: (input: {
    at: Date;
    instanceId: string;
    projectId: string;
    ref: ItemRef;
    via: OpenedVia;
  }) => boolean;
  /** The sessions that own the project's item at `url`, none of them archived, the first owner first. */
  readonly owners: (projectId: string, url: string) => string[];
  /** The follow of item `itemId` moved to `mark`; `moved`: what its owners' rows show of it changed, so their rows are laid again. */
  readonly setMark: (itemId: string, mark: ItemMark, moved: boolean) => void;
}

/** A session that is not archived. */
const notArchived = ne(instances.status, "discarded");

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
      .selectDistinct({ item: externalItems })
      .from(sessionPulls)
      .innerJoin(externalItems, eq(externalItems.id, sessionPulls.itemId))
      .innerJoin(instances, eq(instances.id, sessionPulls.instanceId))
      .where(
        and(
          eq(sessionPulls.projectId, projectId),
          eq(externalItems.provider, forge.provider),
          sql`lower(${externalItems.host}) = lower(${forge.host})`,
          notArchived
        )
      )
      .all();
    return rows.map((row) => row.item);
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
      .innerJoin(instances, eq(instances.id, sessionPulls.instanceId))
      .where(notArchived)
      .all()
      .flatMap((row) =>
        isOneOf(FORGE_IDS, row.provider)
          ? [{ ...row, provider: row.provider }]
          : []
      ),
  markOf: (itemId) => {
    const kept = db
      .select({
        toldFrom: sessionPulls.toldFrom,
        head: sessionPulls.head,
        checks: sessionPulls.checks,
        checksEtag: sessionPulls.checksEtag,
        review: sessionPulls.review,
      })
      .from(sessionPulls)
      .where(eq(sessionPulls.itemId, itemId))
      .orderBy(sessionPulls.ownedAt)
      .get();
    return kept && { ...kept, toldFrom: kept.toldFrom.getTime() };
  },
  owners: (projectId, url) =>
    db
      .select({ id: sessionPulls.instanceId })
      .from(sessionPulls)
      .innerJoin(externalItems, eq(externalItems.id, sessionPulls.itemId))
      .innerJoin(instances, eq(instances.id, sessionPulls.instanceId))
      .where(
        and(
          eq(sessionPulls.projectId, projectId),
          eq(externalItems.url, url),
          notArchived
        )
      )
      .orderBy(sessionPulls.ownedAt)
      .all()
      .map((row) => row.id),
  own: ({ at, instanceId, projectId, ref, via }) =>
    db.transaction((tx) => {
      const item = itemFor(tx, projectId, ref);
      const made = tx
        .insert(sessionPulls)
        .values({
          instanceId,
          projectId,
          itemId: item.id,
          url: ref.url,
          via,
          ownedAt: at,
          toldFrom: at,
        })
        .onConflictDoNothing()
        .returning({ itemId: sessionPulls.itemId })
        .all();
      return made.length > 0;
    }),
  setMark: (itemId, mark, moved) => {
    db.update(sessionPulls)
      .set({ ...mark, ...(moved ? { movedAt: new Date() } : {}) })
      .where(eq(sessionPulls.itemId, itemId))
      .run();
  },
});
