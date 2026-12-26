/**
 * Which outside items each task names, and every comment carried between a
 * task and a source (core external-items.ts): one row per task and URL,
 * each pointing at its item's mirror row (db external-items.ts, schema
 * `external_items`), the one record of what the source holds of it. The
 * tracker sync (sync.ts) and the GitHub poller's reads and events
 * (links.ts) find a task here ({@link TaskLinksDb.byItem}).
 *
 * A task's rows follow its file: every time the file is indexed, its
 * `issue:` and `links:` URLs, and the pull requests and Actions runs its
 * `waits_on:` names, are the task's rows ({@link syncTaskLinks}), each new
 * one's item made from the URL alone (read from the source later), gone
 * ones taken out. So the file is the truth and the mirror is what the
 * source holds of each item. A plan step's wait on a pull request or run
 * is a row of its session's plan ({@link planLinkOwner}), kept with the
 * steps' rows the same way (db session-plans.ts `syncPlanLinks`), so the
 * item is read, and its wait settles, as a task's does.
 */
import type {
  ExternalComment,
  ExternalRef,
  ExternalState,
  LinkMode,
  TaskLinkSummary,
} from "@cawco/core/external-items";
import { isOneOf } from "@cawco/core/one-of";
import { waitTarget } from "@cawco/core/wait-targets";
import {
  FORGE_IDS,
  type ForgeId,
  type ItemRef,
  LINK_KINDS,
  type LinkKind,
  PROVIDER_IDS,
  type ProviderId,
} from "@cawco/providers/provider";
import { itemOfUrl } from "@cawco/providers/registry";
import { and, asc, desc, eq, isNotNull, type SQL, sql } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import {
  type ItemPatch,
  type ItemRow,
  mirrorRefOf,
  writeItemById,
} from "./external-items";
import { inArray } from "./in-array";
import { itemFor } from "./intake";
import {
  externalComments,
  externalItems,
  projectTasks,
  taskLinks,
} from "./schema";

type TaskLinkColumns = typeof taskLinks.$inferSelect;
export type ExternalCommentRow = typeof externalComments.$inferSelect;

/** A task's link with the item it names, as its mirror holds it. */
export interface LinkedItem {
  item: ItemRow;
  link: TaskLinkColumns;
}

/** A forge (a provider on one host) a project holds items on. */
export interface ForgeOfProject {
  host: string;
  projectId: string;
  provider: ForgeId;
}

/** A URL a task file names, and whether it is the file's `issue:`. */
export interface FileLink {
  record: boolean;
  url: string;
}

/** Whose rows a plan step's waits on pull requests and runs are: its session's plan, in the task's place. */
export const planLinkOwner = (instanceId: string): string =>
  `plan:${instanceId}`;

/** Whether a link row is a plan's ({@link planLinkOwner}), not a task's. */
export const isPlanLink = (link: Pick<TaskLinkColumns, "taskId">): boolean =>
  link.taskId.startsWith(planLinkOwner(""));

/** The pull requests and Actions runs of what a task or a plan's steps wait on, as the links their rows keep. */
export const waitLinks = (waits: readonly string[]): FileLink[] =>
  waits
    .filter((wait) => {
      const kind = waitTarget(wait)?.kind;
      return kind === "pr" || kind === "run";
    })
    .map((url) => ({ url, record: false }));

/** What an inbound thing names: an item by its number (GitHub, GitLab, Gitea), or by the source's own id (Linear). */
export type ItemKey =
  | {
      /** `owner/repo`, `group/sub/project`: a project may link items of more than one repository. */
      container?: string;
      /** The forge's host, where two hosts of one provider may hold the same path. */
      host?: string;
      kind?: LinkKind | "run";
      number: number;
      source: ProviderId;
    }
  | { externalId: string; source: ProviderId }
  /** Its mirror row (schema `external_items`), as the door names it. */
  | { itemId: string };

const DIGITS = /^\d+$/u;

/** An item a task links and the board draws (an issue, pull request or discussion), its source and kind narrowed. */
const linkOf = (
  item: ItemRow
): (ItemRow & { kind: LinkKind; provider: ProviderId }) | undefined =>
  isOneOf(LINK_KINDS, item.kind) && isOneOf(PROVIDER_IDS, item.provider)
    ? { ...item, kind: item.kind, provider: item.provider }
    : undefined;

/** A mirrored state as a link's: an Actions run's is none. */
const linkState = (state: ItemRow["state"]): ExternalState | null =>
  state === null || state === "running" || state === "green" || state === "red"
    ? null
    : state;

/** A row as the board draws it; undefined for a wait on an Actions run, which the board draws as a wait alone. */
export const refOf = ({ link, item }: LinkedItem): ExternalRef | undefined => {
  const shown = linkOf(item);
  return (
    shown && {
      source: shown.provider,
      kind: shown.kind,
      id: item.externalId,
      number: DIGITS.test(item.key) ? Number(item.key) : null,
      ref: item.ref,
      url: link.url,
      title: item.title,
      state: linkState(item.state),
      stateName: item.stateName,
      author: item.author,
      labels: item.labels,
      mode: link.mode,
      updatedAt:
        item.version !== null && DIGITS.test(item.version)
          ? Number(item.version)
          : null,
      syncedAt: item.readAt?.getTime() ?? null,
      problem: item.problem,
    }
  );
};

/** A row as a task's line on the board carries it; undefined for a wait on an Actions run. */
export const summaryOf = ({
  link,
  item,
}: LinkedItem): TaskLinkSummary | undefined => {
  const shown = linkOf(item);
  return (
    shown && {
      source: shown.provider,
      kind: shown.kind,
      ref: item.ref,
      state: linkState(item.state),
      url: link.url,
      mode: link.mode,
    }
  );
};

/** A comment row as a task's entry carries it. */
export const viaOf = (row: ExternalCommentRow): ExternalComment => ({
  source: row.source,
  externalId: row.externalId,
  url: row.url,
  author: row.author,
  at: row.at,
  editedAt: row.editedAt,
  direction: "in",
});

/** The record first, then the order the rows were made in. */
const recordFirst = sql`CASE WHEN ${taskLinks.mode} = 'record' THEN 0 ELSE 1 END`;

type Tx = Pick<BunSQLiteDatabase, "delete" | "insert" | "select" | "update">;

/**
 * The mode a task's link to `itemId` takes: `record` for its file's
 * `issue:` unless another task holds the item as its record, else the
 * mode it held, `related` for a new one or a record no longer named so.
 */
const modeOf = (
  tx: Pick<BunSQLiteDatabase, "select">,
  taskId: string,
  itemId: string,
  record: boolean,
  held: LinkMode | undefined
): LinkMode => {
  const holder =
    record &&
    tx
      .select({ taskId: taskLinks.taskId })
      .from(taskLinks)
      .where(and(eq(taskLinks.itemId, itemId), eq(taskLinks.mode, "record")))
      .get()?.taskId;
  if (record && (!holder || holder === taskId)) {
    return "record";
  }
  return held && held !== "record" ? held : "related";
};

/**
 * Makes a task's rows the URLs its file names: one made for each new URL,
 * its item's mirror row made from the URL alone (read from its source
 * later), the record's mode set on the file's `issue:` and taken off a URL
 * that is no longer it, and each URL the file no longer names taken out.
 * An item another task holds as its record stays this task's `related`
 * link. Runs inside the index's transaction (db `putTaskIndex`).
 */
export const syncTaskLinks = (
  tx: Tx,
  projectId: string,
  taskId: string,
  wanted: FileLink[]
): void => {
  const ofTask = and(
    eq(taskLinks.projectId, projectId),
    eq(taskLinks.taskId, taskId)
  );
  const held = new Map(
    tx
      .select()
      .from(taskLinks)
      .where(ofTask)
      .all()
      .map((row) => [row.url, row])
  );
  const named = new Map<string, boolean>();
  for (const { url, record } of wanted) {
    named.set(url, record || (named.get(url) ?? false));
  }
  const gone = [...held.keys()].filter((url) => !named.has(url));
  if (gone.length > 0) {
    tx.delete(taskLinks)
      .where(and(ofTask, inArray(taskLinks.url, gone)))
      .run();
  }
  for (const [url, record] of named) {
    const item = itemOfUrl(url);
    if (!item) {
      continue;
    }
    const row = held.get(url);
    const itemId = row?.itemId ?? itemFor(tx, projectId, item).id;
    const mode = modeOf(tx, taskId, itemId, record, row?.mode);
    if (row) {
      if (row.mode !== mode) {
        tx.update(taskLinks)
          .set({ mode })
          .where(and(ofTask, eq(taskLinks.url, url)))
          .run();
      }
      continue;
    }
    tx.insert(taskLinks)
      .values({ projectId, taskId, url, mode, itemId })
      .onConflictDoNothing()
      .run();
  }
};

/** The rows sync.ts and links.ts keep: links with their items, and comments carried. */
/** What names a carried comment: its project, its source and host, and its own id there. */
export type CommentKey = Pick<
  ExternalCommentRow,
  "externalId" | "host" | "projectId" | "source"
>;

/** The row of one carried comment. */
const commentAt = (key: CommentKey) =>
  and(
    eq(externalComments.projectId, key.projectId),
    eq(externalComments.source, key.source),
    eq(externalComments.host, key.host),
    eq(externalComments.externalId, key.externalId)
  );

export interface TaskLinksDb {
  /**
   * THE matcher: the links naming an item, each task's record first and
   * then by task number. Nothing reads a text field. `held`: `board` (the
   * default) only tasks the board holds, so an archived or deleted task
   * takes nothing; `any` every row, a plan's included: what the tracker
   * sync asks before it files a task for an issue, and what a wait reads.
   */
  readonly byItem: (
    projectId: string,
    item: ItemKey,
    held?: "any" | "board"
  ) => LinkedItem[];
  /** One carried comment; undefined while it was never carried. */
  readonly comment: (key: CommentKey) => ExternalCommentRow | undefined;
  /** A task's carried comments, either way. */
  readonly comments: (
    projectId: string,
    taskId: string
  ) => ExternalCommentRow[];
  /** Each project and forge some task or plan links an item on: where the poll's link reads go. */
  readonly forges: () => ForgeOfProject[];
  /**
   * What the mirror holds of the item `ref` names, in any project, the row
   * read last: a linked result's state (linked.ts). Undefined while no
   * project reads it.
   */
  readonly mirrored: (ref: ItemRef) => ItemRow | undefined;
  /** Every link of the project's tasks and plans, each task's record first: what the board's index and the poll's reads read. */
  readonly ofProject: (projectId: string) => LinkedItem[];
  /** A task's links, its record first. */
  readonly ofTask: (projectId: string, taskId: string) => LinkedItem[];
  /** Keeps a comment carried, once: a second of the same id writes nothing. */
  readonly putComment: (row: ExternalCommentRow) => void;
  /** A task's record link; undefined while it has none. */
  readonly record: (
    projectId: string,
    taskId: string
  ) => LinkedItem | undefined;
  /** THE writer over an item a link names (db external-items.ts `writeItemById`); answers whether its state or title moved. */
  readonly revise: (itemId: string, revision: ItemPatch) => boolean;
  readonly updateComment: (
    key: CommentKey,
    patch: Partial<Pick<ExternalCommentRow, "author" | "editedAt" | "url">>
  ) => void;
}

/** What `item` names among the mirror's rows. */
const itemNamed = (item: ItemKey): SQL | undefined => {
  if ("itemId" in item) {
    return eq(externalItems.id, item.itemId);
  }
  return "externalId" in item
    ? and(
        eq(externalItems.provider, item.source),
        eq(externalItems.externalId, item.externalId)
      )
    : and(
        eq(externalItems.provider, item.source),
        eq(externalItems.key, String(item.number)),
        item.kind
          ? eq(externalItems.kind, item.kind)
          : inArray(externalItems.kind, LINK_KINDS),
        item.container
          ? eq(externalItems.container, item.container.toLowerCase())
          : undefined,
        item.host
          ? sql`lower(${externalItems.host}) = lower(${item.host})`
          : undefined
      );
};

export const taskLinksDb = (db: BunSQLiteDatabase): TaskLinksDb => {
  const linked = () =>
    db
      .select({ link: taskLinks, item: externalItems })
      .from(taskLinks)
      .innerJoin(externalItems, eq(externalItems.id, taskLinks.itemId));
  // Read with every project's index (task-index.ts): prepared once.
  const linkedOfProject = linked()
    .where(eq(taskLinks.projectId, sql.placeholder("projectId")))
    .orderBy(recordFirst, sql`${taskLinks}.rowid`)
    .prepare();
  return {
    mirrored: (named) => {
      const ref = mirrorRefOf(named);
      return db
        .select()
        .from(externalItems)
        .where(
          and(
            eq(externalItems.provider, ref.provider),
            eq(externalItems.host, ref.host),
            eq(externalItems.container, ref.container),
            eq(externalItems.kind, ref.kind),
            eq(externalItems.key, ref.key),
            isNotNull(externalItems.readAt)
          )
        )
        .orderBy(desc(externalItems.readAt))
        .limit(1)
        .get();
    },
    byItem: (projectId, item, held = "board") => {
      const where = and(eq(taskLinks.projectId, projectId), itemNamed(item));
      return held === "any"
        ? linked()
            .where(where)
            .orderBy(recordFirst, sql`${taskLinks}.rowid`)
            .all()
        : linked()
            .innerJoin(
              projectTasks,
              and(
                eq(projectTasks.projectId, taskLinks.projectId),
                eq(projectTasks.id, taskLinks.taskId)
              )
            )
            .where(where)
            .orderBy(recordFirst, asc(projectTasks.number))
            .all();
    },
    comment: (key) =>
      db.select().from(externalComments).where(commentAt(key)).get(),
    comments: (projectId, taskId) =>
      db
        .select()
        .from(externalComments)
        .where(
          and(
            eq(externalComments.projectId, projectId),
            eq(externalComments.taskId, taskId)
          )
        )
        .all(),
    ofTask: (projectId, taskId) =>
      linked()
        .where(
          and(eq(taskLinks.projectId, projectId), eq(taskLinks.taskId, taskId))
        )
        .orderBy(recordFirst, sql`${taskLinks}.rowid`)
        .all(),
    forges: () =>
      db
        .selectDistinct({
          projectId: taskLinks.projectId,
          provider: externalItems.provider,
          host: sql<string>`lower(${externalItems.host})`,
        })
        .from(taskLinks)
        .innerJoin(externalItems, eq(externalItems.id, taskLinks.itemId))
        .where(inArray(externalItems.provider, [...FORGE_IDS]))
        .all()
        .flatMap((row) =>
          isOneOf(FORGE_IDS, row.provider)
            ? [{ ...row, provider: row.provider }]
            : []
        ),
    ofProject: (projectId) => linkedOfProject.all({ projectId }),
    putComment: (row) => {
      db.insert(externalComments).values(row).onConflictDoNothing().run();
    },
    revise: (itemId, revision) =>
      db.transaction(
        (tx) => writeItemById(tx, itemId, revision)?.moved ?? false
      ),
    record: (projectId, taskId) =>
      linked()
        .where(
          and(
            eq(taskLinks.projectId, projectId),
            eq(taskLinks.taskId, taskId),
            eq(taskLinks.mode, "record")
          )
        )
        .get(),
    updateComment: (key, patch) => {
      db.update(externalComments).set(patch).where(commentAt(key)).run();
    },
  };
};
