/**
 * The write ledger (schema `external_writes`, writes.ts): what CawCo wrote
 * to an outside service, and the one reading of it the door makes, whether
 * an event is CawCo's own ({@link originOf}).
 *
 * An event is `ours` when:
 * - it is a comment CawCo posted: its own id, on its own host, is a
 *   `comment` row's (two Giteas, or two GitLabs, number their comments apart);
 * - its key is one a write of CawCo's named as its own doing (`events`): the
 *   close at the `closed_at` CawCo's update set, a label it put on, an item
 *   it opened, with a task behind it or none (usability feedback's issue,
 *   fleet watch's cause). Its own issue coming back is no one's news: it
 *   starts no session (event-routes.ts) and files no task (sync.ts
 *   `takeIssue`). 2026-12-06: a cause's triage filed CawCo's issue, whose
 *   opening came back, filed a task and started a session that found the
 *   task was its own source. A person's close of the same issue a moment
 *   later carries its own `closed_at`, its own key, and is theirs.
 */
import type {
  MirroredRef,
  ProviderId,
  SourceEvent,
} from "@cawco/providers/provider";
import { and, eq, isNotNull } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { externalWrites } from "./schema";
import type { InboundOrigin } from "./stored-types";

export type ExternalWriteRow = typeof externalWrites.$inferSelect;
export type ExternalWriteDraft = Omit<typeof externalWrites.$inferInsert, "id">;

/** The events that are a comment written on their item. */
const COMMENT_KINDS: ReadonlySet<string> = new Set([
  "comment.created",
  "discussion_comment.created",
]);

type Reader = Pick<BunSQLiteDatabase, "select">;

/** An item as the ledger names it. */
type WrittenItem = Pick<MirroredRef, "host" | "container" | "key"> & {
  provider: ProviderId;
};

/** The ledger's rows of one item: what CawCo made, changed or commented on it. */
const rowsOf = (db: Reader, item: WrittenItem): ExternalWriteRow[] =>
  db
    .select()
    .from(externalWrites)
    .where(
      and(
        eq(externalWrites.provider, item.provider),
        eq(externalWrites.host, item.host),
        eq(externalWrites.container, item.container.toLowerCase()),
        eq(externalWrites.key, item.key)
      )
    )
    .all();

/** A comment as the ledger names it: its service, the host it is on, and its own id there. */
interface WrittenComment {
  commentId: string;
  host: string;
  provider: ProviderId;
}

/** The row of a comment CawCo posted. */
const postedComment = (
  db: Reader,
  { commentId, host, provider }: WrittenComment
): ExternalWriteRow | undefined =>
  db
    .select()
    .from(externalWrites)
    .where(
      and(
        eq(externalWrites.provider, provider),
        eq(externalWrites.host, host),
        eq(externalWrites.commentId, commentId)
      )
    )
    .get();

/** The row of the item CawCo made (an issue or a pull request), newest first; undefined when CawCo made none. */
const madeItem = (
  db: Reader,
  item: WrittenItem
): ExternalWriteRow | undefined =>
  rowsOf(db, item)
    .filter((row) => row.kind === "issue" || row.kind === "pr")
    .sort((a, b) => b.at.getTime() - a.at.getTime())[0];

/** What an event is read for: what it happened to, when, what kind it is, and a comment's own id. */
export type OriginOf = Pick<SourceEvent, "comment" | "key" | "kind"> & {
  item: Pick<MirroredRef, "container" | "host" | "key" | "provider"> | null;
};

/** Who caused `event`: CawCo's own write, as the ledger names it, or someone outside. */
export const originOf = (db: Reader, event: OriginOf): InboundOrigin => {
  const { item } = event;
  if (!item || item.provider === "connection") {
    return "outside";
  }
  const written: WrittenItem = { ...item, provider: item.provider };
  if (COMMENT_KINDS.has(event.kind)) {
    return event.comment &&
      postedComment(db, {
        provider: written.provider,
        host: written.host,
        commentId: event.comment.id,
      })
      ? "ours"
      : "outside";
  }
  return rowsOf(db, written).some((row) => row.events.includes(event.key))
    ? "ours"
    : "outside";
};

/** The ledger's rows the door reads and the sync writes. */
export interface WritesDb {
  /** The task entries the sync carried out as comments: each entry's heading time, ms. */
  readonly carried: (projectId: string, taskId: string) => number[];
  /** The row of a comment CawCo posted; undefined for anyone else's. */
  readonly comment: (comment: WrittenComment) => ExternalWriteRow | undefined;
  /** The item CawCo made, newest first; undefined when it made none. */
  readonly made: (item: WrittenItem) => ExternalWriteRow | undefined;
  /** Who caused an event, as the ledger says now. */
  readonly origin: (event: OriginOf) => InboundOrigin;
  /** One write recorded; a comment recorded already (one write answered twice) stays as it was. */
  readonly record: (row: ExternalWriteDraft) => void;
}

export const writesDb = (db: BunSQLiteDatabase): WritesDb => ({
  carried: (projectId, taskId) =>
    db
      .select({ entryAt: externalWrites.entryAt })
      .from(externalWrites)
      .where(
        and(
          eq(externalWrites.projectId, projectId),
          eq(externalWrites.taskId, taskId),
          eq(externalWrites.kind, "comment"),
          isNotNull(externalWrites.entryAt)
        )
      )
      .all()
      .flatMap((row) => (row.entryAt === null ? [] : [row.entryAt])),
  comment: (comment) => postedComment(db, comment),
  made: (item) => madeItem(db, item),
  origin: (event) => originOf(db, event),
  record: (row) => {
    db.insert(externalWrites)
      .values({ ...row, id: crypto.randomUUID() })
      .onConflictDoNothing()
      .run();
  },
});
