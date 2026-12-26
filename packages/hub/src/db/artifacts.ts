import type { PreviewSource } from "@cawco/core/preview/protocol";
import { type SourceKey, sourceKeyOf } from "@cawco/core/preview/upstream";
import { workspaceIdKindOf } from "@cawco/core/workspace-id";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  isNotNull,
  isNull,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { chunksOf, isReadonlyArrayNonEmpty } from "effect/Array";
import { soon } from "../soon";
import { type ArtifactDraws, artifactDrawsDb } from "./artifact-draws";
import { idStarts } from "./id-starts";
import { inArray } from "./in-array";
import {
  artifactChanges,
  artifactRetired,
  artifacts,
  artifactUpdates,
  shownPreviews,
} from "./schema";
import type { Tx } from "./tx";

type StoredArtifact = typeof artifacts.$inferSelect;
type SourceColumn =
  | "sourcePage"
  | "sourceDir"
  | "sourcePort"
  | "sourcePath"
  | "sourceWorkspace"
  | "sourcePlace"
  | "sourceStageDir"
  | "sourceStageFile"
  | "sourceServeCommand"
  | "sourceServeCwd"
  | "sourcePin";

/**
 * A project's page, by its row: the project's by its name, whichever
 * session wrote it, and living as long as its source in the project's
 * folder (schema.ts `artifacts.instanceId`). A held next version is none.
 */
export const projectPage = sql`${artifacts.kind} = 'page' and ${artifacts.projectId} is not null and ${artifacts.heldFor} is null`;

/**
 * An artifact as everything reads it: what it shows as one
 * {@link PreviewSource}. Not whether it may wait on the person
 * (`mayWait`): that is Needs you's own mark of what its read may skip,
 * written by that read and by the trigger every write of the row fires
 * (schema.ts `artifacts.mayWait`), read through {@link ArtifactsDb.mayWait}.
 */
export type ArtifactRow = Omit<
  StoredArtifact,
  | SourceColumn
  | "mayWait"
  | "owedSeq"
  | "marksOwed"
  | "marksTried"
  | "answersOwed"
  | "answersTried"
> & {
  source: PreviewSource;
};

/**
 * An artifact a session owns: every kind but a project's page, which outlives
 * its session (schema.ts `artifacts.instanceId`).
 */
export type SessionArtifact = ArtifactRow & { instanceId: string };

/** Whether `row` is a session's own ({@link SessionArtifact}). */
export const isSessionArtifact = (row: ArtifactRow): row is SessionArtifact =>
  row.instanceId !== null;

/**
 * A port source's `workspace` by its kind (core workspace-id.ts): a clone's
 * id, kept as its key to its workspace row; a place's or a design folder's,
 * which have no workspace row to name, kept as itself.
 */
const workspaceColumnsOf = (
  source: PreviewSource
): Pick<StoredArtifact, "sourcePlace" | "sourceWorkspace"> => {
  const named = "port" in source ? (source.workspace ?? null) : null;
  if (named === null) {
    return { sourceWorkspace: null, sourcePlace: null };
  }
  switch (workspaceIdKindOf(named)) {
    case "place":
    case "design":
      return { sourceWorkspace: null, sourcePlace: named };
    case "clone":
    case undefined:
      return { sourceWorkspace: named, sourcePlace: null };
  }
};

/** A source as its columns keep it: one of page, dir or port set, the rest of its kind's beside it. */
const sourceColumnsOf = (
  source: PreviewSource
): Pick<StoredArtifact, SourceColumn> => ({
  sourcePage: "page" in source ? source.page : null,
  sourceDir: "dir" in source ? source.dir : null,
  sourcePort: "port" in source ? source.port : null,
  sourcePath: "page" in source ? null : (source.path ?? null),
  ...workspaceColumnsOf(source),
  sourceStageDir: "port" in source ? (source.stage?.dir ?? null) : null,
  sourceStageFile: "port" in source ? (source.stage?.file ?? null) : null,
  sourceServeCommand: "port" in source ? (source.serve?.command ?? null) : null,
  sourceServeCwd: "port" in source ? (source.serve?.cwd ?? null) : null,
  // Written only by a hub from before it kept folder previews' files; a
  // source written now names none ({@link ArtifactsDb.foldersToMove}).
  sourcePin: null,
});

/** A stored artifact with its source whole again. */
export const artifactOf = ({
  sourcePage,
  sourceDir,
  sourcePort,
  sourcePath,
  sourceWorkspace,
  sourcePlace,
  sourceStageDir,
  sourceStageFile,
  sourceServeCommand,
  sourceServeCwd,
  sourcePin: _sourcePin,
  mayWait: _mayWait,
  owedSeq: _owedSeq,
  marksOwed: _marksOwed,
  marksTried: _marksTried,
  answersOwed: _answersOwed,
  answersTried: _answersTried,
  ...row
}: StoredArtifact): ArtifactRow => {
  const path = sourcePath === null ? {} : { path: sourcePath };
  const workspace = sourceWorkspace ?? sourcePlace;
  const port = (): PreviewSource => ({
    port: sourcePort ?? 0,
    ...path,
    ...(sourceStageDir !== null && sourceStageFile !== null
      ? { stage: { dir: sourceStageDir, file: sourceStageFile } }
      : {}),
    ...(sourceServeCommand === null
      ? {}
      : { serve: { command: sourceServeCommand, cwd: sourceServeCwd ?? "." } }),
    ...(workspace === null ? {} : { workspace }),
  });
  const folder = (): PreviewSource =>
    sourceDir === null ? port() : { dir: sourceDir, ...path };
  return {
    ...row,
    source: sourcePage === null ? folder() : { page: sourcePage },
  };
};

/** One key's last change on an artifact: the seq it changed at, and who changed it. */
export interface ArtifactChange {
  by: "person" | "agent";
  key: string;
  seq: number;
}

/**
 * What may change on an artifact after it is made: never its id, project,
 * kind, birth or origin (its origin only through {@link ArtifactsDb.handOrigin}),
 * and never what serves it (its machine and source only through
 * {@link ArtifactsDb.resource}, which tells the preview that serves it).
 * Its session changes only for a project's page another session of the
 * project makes again ({@link ArtifactsDb.projectPage}).
 */
type ArtifactPatch = Partial<
  Omit<
    ArtifactRow,
    | "id"
    | "projectId"
    | "kind"
    | "createdAt"
    | "origin"
    | "machineId"
    | "source"
  >
>;

/** What serves an artifact: the machine (none for what the hub serves) and its source. */
export type ArtifactServed = Pick<ArtifactRow, "machineId" | "source">;

/**
 * The key of what a machine serves artifact `row` from (core
 * `sourceKeyOf`); null for what the hub serves itself (a page, a canvas, a
 * browser), or a row no machine holds.
 */
const rowSourceKey = (row: ArtifactServed): SourceKey | null =>
  row.machineId && "port" in row.source
    ? sourceKeyOf({ machineId: row.machineId, source: row.source })
    : null;

/**
 * An artifact whose source moved to another key ({@link ArtifactsDb.resource}):
 * its id, the origin its row pointed at as it moved, what served it
 * `before`, and the keys it moved `from` and `to`.
 */
export interface SourceMoved {
  before: ArtifactServed;
  from: SourceKey | null;
  id: string;
  origin: string;
  to: SourceKey | null;
}

/** What an artifact's doc owes its session, each as a short name of the set, null when nothing (artifacts/owed.ts `owedBy`). */
export interface Owed {
  answers: string | null;
  marks: string | null;
}

/** What an update's doc owes its session: read when the update `moved` a part that says so, or the row was not judged at its last seq. */
export interface OwedRead {
  moved: boolean;
  read: (row: ArtifactRow) => Owed;
}

/** {@link Owed} as the row's columns keep it. */
const owedColumns = ({ marks, answers }: Owed) => ({
  marksOwed: marks,
  answersOwed: answers,
});

/** An artifact's update log as its compaction weighs it (artifacts/docs.ts `logOwesSnapshot`): how many updates, their bytes, and the first's (the snapshot it started from, when it was compacted). */
export interface LogSize {
  bytes: number;
  count: number;
  first: number;
}

/** How many rows one step of a walk reads ({@link ArtifactsDb.walk}). Our call: a few ms of the loop. */
const WALK_ROWS = 100;

/** The rows artifacts/ keeps: the list, and each document's update log. */
export interface ArtifactsDb {
  /**
   * The artifacts that ask the person (needs.ts `asksPerson`) a start sends
   * the answers of: each that owes answers not yet tried, and each whose doc
   * moved since the hub last judged it, by `artifacts_answers_to_send`.
   */
  readonly answersToSend: () => string[];
  /** The answers of artifact `id`'s set `tried` were not sent: a start leaves them until the set changes. */
  readonly answersTried: (id: string, tried: string | null) => void;
  /**
   * Appends one update to an artifact's log at the artifact's next seq, and
   * moves the row's seq, the keys it changed (a page's `state` keys, a
   * canvas's element ids) with who changed each, `updatedAt`, and what the
   * doc owes its session ({@link OwedRead}), in one transaction; the seq it
   * was kept at.
   */
  readonly append: (
    id: string,
    update: Uint8Array,
    changed: Record<string, "person" | "agent">,
    owed: OwedRead
  ) => number;
  /**
   * The session's artifact of that kind and name, not held: an agent's
   * create's, or with `composer` the person's own composer canvas of it
   * (schema.ts `artifacts.composer`). Neither finds the other's.
   */
  readonly byName: (
    instanceId: string,
    kind: ArtifactRow["kind"],
    name: string,
    composer?: boolean
  ) => ArtifactRow | undefined;
  /** The artifact whose row points at preview origin `origin` (schema.ts `artifacts.origin`). */
  readonly byOrigin: (origin: string) => ArtifactRow | undefined;
  /** An artifact's keys' last changes: those after seq `after`, by `by`, when named. */
  readonly changes: (
    id: string,
    where?: { after?: number; by?: ArtifactChange["by"] }
  ) => ArtifactChange[];
  /** Replaces the log with one snapshot, at the seq the log had reached. */
  readonly compact: (id: string, snapshot: Uint8Array) => void;
  /**
   * Replaces the log with one snapshot only while it still stands at seq
   * `seq`, a doc read from its log outside the docs in memory
   * (artifacts/stored-logs.ts); with `changed`, the snapshot holds a write
   * of the hub's own, and lands at the next seq, which the row moves to.
   * Whether it was replaced.
   */
  readonly compactAt: (
    id: string,
    seq: number,
    snapshot: Uint8Array,
    changed: boolean
  ) => boolean;
  /** Every design graph, none a held next version, the newest worked on first. */
  readonly components: () => ArtifactRow[];
  /**
   * A new row, its preview origin minted with it (schema.ts
   * `artifacts.origin`), whatever `row` was copied from; `composer` only on
   * the person's own composer canvas (schema.ts `artifacts.composer`).
   */
  readonly create: (
    row: Omit<ArtifactRow, "composer" | "origin"> & { composer?: boolean }
  ) => ArtifactRow;
  /** A design graph's last draw of each states file, kept beside its doc (artifact-draws.ts). */
  readonly draws: ArtifactDraws;
  /** Folder preview `id`'s pin's files moved in, or found gone: its pin named no more ({@link foldersToMove}). */
  readonly folderMoved: (id: string) => void;
  /** The folder previews on machine `machineId` that name no pin ({@link foldersToMove}), held next versions too: their ids. */
  readonly foldersOn: (machineId: string) => string[];
  /**
   * The folder previews on machine `machineId` whose files a hub from
   * before it kept them left in a pin's copy there (schema.ts
   * `artifacts.sourcePin`), held next versions too, each with its pin:
   * what artifacts/folder-move.ts moves in as the machine registers.
   */
  readonly foldersToMove: (machineId: string) => { id: string; pin: string }[];
  readonly get: (id: string) => ArtifactRow | undefined;
  /**
   * Artifact `id` takes the preview origin of `held`, its next version,
   * as its parent opens it (artifacts service.ts `promote`), and `held`
   * takes the artifact's: the version's origin, where its address was
   * handed out, answers for the artifact from now on, and the artifact's
   * own ends with the version's row, which goes next
   * ({@link artifactEvents} `onArtifactsGone`). Both repointed in one write, nothing renamed.
   */
  readonly handOrigin: (held: string, id: string) => void;
  /** The next version held for artifact `id` (`heldFor`), if one waits. */
  readonly heldOf: (id: string) => ArtifactRow | undefined;
  /** Every artifact a next version is held for, in one read. */
  readonly heldTargets: () => Set<string>;
  /** The first artifact's id after `after` (all of them from the start, with null), by key: every artifact walked one at a time. */
  readonly idAfter: (after: string | null) => string | undefined;
  /** The ids of {@link ArtifactsDb.ofInstance}'s rows, in its order. */
  readonly idsOfInstance: (instanceId: string) => string[];
  /** Artifact `id`'s log as its compaction weighs it, read by key without its updates' bytes. */
  readonly logSize: (id: string) => LogSize;
  /**
   * The artifacts a start delivers: each that owes marks not yet tried, and
   * each whose doc moved since the hub last judged it (schema.ts
   * `artifacts.owedSeq`), none a held next version, by
   * `artifacts_marks_to_deliver`.
   */
  readonly marksToDeliver: () => string[];
  /** The marks of artifact `id`'s set `tried` were not taken: a start leaves them until the set changes. */
  readonly marksTried: (id: string, tried: string | null) => void;
  /**
   * The artifacts that may wait on the person (schema.ts
   * `artifacts.mayWait`), oldest first, off `artifacts_may_wait`, none a held
   * next version: every one that waits is among them, with those written
   * since Needs you last read them.
   */
  readonly mayWait: () => ArtifactRow[];
  /** The artifacts whose id is, or begins with, `idOrPrefix`, a held next version among them. */
  readonly named: (idOrPrefix: string) => ArtifactRow[];
  /** A session's artifacts, newest first; never a held next version, as no list below holds one. */
  readonly ofInstance: (instanceId: string) => ArtifactRow[];
  /**
   * The artifacts any of `instanceIds` holds, newest first, in one read
   * however many sessions are named: a delegation tree of 1,600 sessions,
   * read one session at a time, held the hub for seconds.
   */
  readonly ofInstances: (instanceIds: readonly string[]) => ArtifactRow[];
  /** The artifacts a session made into another's panel (`madeBy`), newest first. */
  readonly ofMaker: (instanceId: string) => ArtifactRow[];
  /** A project's artifacts, any of its sessions', newest first. */
  readonly ofProject: (projectId: string) => ArtifactRow[];
  /** The artifacts session `instanceId` holds or made that owe marks or answers, none a held next version; `marks`, whether it owes marks. */
  readonly owingOf: (instanceId: string) => { id: string; marks: boolean }[];
  /** Every decision page (kind `page`), none a held next version: what shows other artifacts as its pieces. Oldest first, by its kind. */
  readonly pages: () => ArtifactRow[];
  /** Of {@link pages}, those that may wait on the person: {@link mayWait}'s, and one to try, which waits by its Send and is not marked. */
  readonly pagesMayWait: () => ArtifactRow[];
  /** Every page whose `state` took a change: the docs that may hold picks. */
  readonly picked: () => ArtifactRow[];
  /**
   * The artifacts, any session's, that show what workspace or place
   * `workspace` serves: a port preview or a sheet naming it
   * (`source.workspace`). Every session's shown preview (shown_previews) is
   * one of these rows, so this covers what panels show. A held next
   * version is one too: a server it shows stays up for it.
   */
  readonly previewing: (workspace: string) => ArtifactRow[];
  /** The ids of every artifact machine `machineId` serves or kept the files of: a port preview, a sheet, a folder preview (by `artifacts_machine_dir`). */
  readonly previewsOn: (machineId: string) => string[];
  /** A project's page of a name, whichever session wrote it, or none now ({@link projectPage}). */
  readonly projectPage: (
    projectId: string,
    name: string
  ) => ArtifactRow | undefined;
  /** Removes an artifact and its log, a next version held for it too ({@link dropArtifacts}). */
  readonly remove: (id: string) => void;
  /**
   * THE ONE WRITE OF WHAT SERVES AN ARTIFACT: its machine and source set,
   * and, when that moves it to another source key ({@link rowSourceKey}),
   * the move told once the write is done ({@link artifactEvents} `onSourceMoved`), so
   * the preview that serves its origin follows the row (hub
   * preview-service.ts). Undefined when no row has that id.
   */
  readonly resource: (
    id: string,
    served: ArtifactServed
  ) =>
    | { from: SourceKey | null; row: ArtifactRow; to: SourceKey | null }
    | undefined;
  /**
   * What the hub let go each time it replaced the artifact's doc
   * (schema.ts `artifactRetired`, core doc-swap.ts `Retired`); null for a
   * doc never replaced.
   */
  readonly retired: (id: string) => Uint8Array | null;
  /** What a workspace on one of `machineIds` serves, oldest first, by its machine; none a held next version. */
  readonly servedOn: (machineIds: ReadonlySet<string>) => ArtifactRow[];
  /** What artifact `id`'s doc, read as it stands, owes its session. */
  readonly setOwed: (id: string, owed: Owed) => void;
  /**
   * Replaces each log with its `snapshot`, a new doc holding the old one's
   * live content alone, and keeps its `retired`, the record of what it let
   * go (artifacts/shed.ts), all in one transaction: a doc and its held next
   * version are shed together or not at all.
   */
  readonly shed: (logs: readonly ShedLog[]) => void;
  /** Keeps `artifactId` as what session `instanceId`'s panel shows, in place of any other, as the show `revision` (`PreviewTarget.revision`). */
  readonly show: (
    instanceId: string,
    artifactId: string,
    revision: string,
    show: string
  ) => void;
  /** Every session's shown artifact, with its row, its show's revision and its show (each null on a row kept before it was): what the hub serves after a restart. */
  readonly shown: () => {
    artifact: ArtifactRow;
    instanceId: string;
    revision: string | null;
    show: string | null;
  }[];
  /** Session `instanceId`'s panel shows nothing. */
  readonly unshow: (instanceId: string) => void;
  /** Every artifact with no title: one made before titles were kept (artifact-titles.ts). */
  readonly untitled: () => ArtifactRow[];
  readonly update: (
    id: string,
    patch: ArtifactPatch
  ) => ArtifactRow | undefined;
  /** The first update of artifact `id`'s log past seq `after`, by key: a log read one update at a time. */
  readonly updateAfter: (
    id: string,
    after: number
  ) => { seq: number; update: Uint8Array } | undefined;
  /** An artifact's log, in order: what its document is loaded from. */
  readonly updates: (id: string) => Uint8Array[];
  /**
   * Artifacts `ids` may not wait on the person, as Needs you just read them
   * from their rows and docs: its read skips them until their row is
   * written again (the `artifacts_may_wait_moved` trigger). Tells no
   * listener: nothing anyone reads of the row moved.
   */
  readonly waitsNot: (ids: readonly string[]) => void;
  /**
   * The first artifacts after `after` (null: from the start) by key, at most
   * {@link WALK_ROWS}, none a held next version: how a start's sweep reads
   * every one, a turn of the loop between, never all in one read.
   */
  readonly walk: (after: string | null) => ArtifactRow[];
}

/** An artifact row that went, and the preview origin it pointed at (schema.ts `artifacts.origin`). */
export interface GoneArtifact {
  id: string;
  /** The machine that served it, and what it was served from (a served preview's server): each let go once no row names it. */
  machineId: string | null;
  name: string;
  origin: string;
  source: PreviewSource;
}

/** What deletes rows: the database, or a transaction of it. */
export type Deleter = Pick<BunSQLiteDatabase, "delete" | "select">;

/**
 * Every artifact `where` names deleted, and each next version held for one
 * (`heldFor`, which its foreign key cascades): their ids and preview
 * origins, every one, read before the delete, since a cascade returns
 * nothing. The one way an artifact's row goes; {@link artifactEvents} wraps
 * it (`dropArtifacts`) to tell `onArtifactsGone` of them once the write is
 * done.
 */
const dropArtifactRows = (
  tx: Deleter,
  where: SQL | undefined
): GoneArtifact[] => {
  // No condition names no row: never every artifact.
  if (!where) {
    return [];
  }
  const named = tx.select({ id: artifacts.id }).from(artifacts).where(where);
  const gone = tx
    .select()
    .from(artifacts)
    .where(or(where, inArray(artifacts.heldFor, named)))
    .all()
    .map(artifactOf)
    .map(({ id, machineId, name, origin, source }): GoneArtifact => ({
      id,
      machineId,
      name,
      origin,
      source,
    }));
  if (gone.length > 0) {
    tx.delete(artifacts).where(where).run();
  }
  return gone;
};

/** One artifact's log as a shed leaves it ({@link ArtifactsDb.shed}): its one snapshot, and the record of what it let go. */
export interface ShedLog {
  id: string;
  retired: Uint8Array;
  snapshot: Uint8Array;
}

/** Each of `logs` replaced as {@link replaceLog} replaces one, in one transaction ({@link ArtifactsDb.shed}). */
export const shedLogs = (db: BunSQLiteDatabase, logs: readonly ShedLog[]) => {
  db.transaction((tx) => {
    for (const { id, snapshot, retired } of logs) {
      replaceLog(tx, id, snapshot, retired);
    }
  });
};

/**
 * An artifact's log replaced, inside transaction `tx`, by one snapshot at
 * the seq it had reached, and `retired`, when given, kept as the record of
 * a shed doc ({@link ArtifactsDb.shed}).
 */
const replaceLog = (
  tx: Tx,
  id: string,
  snapshot: Uint8Array,
  retired: Uint8Array | null
) => {
  const row = tx.select().from(artifacts).where(eq(artifacts.id, id)).get();
  if (!row) {
    return;
  }
  tx.delete(artifactUpdates).where(eq(artifactUpdates.artifactId, id)).run();
  tx.insert(artifactUpdates)
    .values({ artifactId: id, seq: row.seq, update: snapshot })
    .run();
  if (retired) {
    tx.insert(artifactRetired)
      .values({ artifactId: id, retired })
      .onConflictDoUpdate({
        target: artifactRetired.artifactId,
        set: { retired },
      })
      .run();
  }
};

export const artifactsDb = (
  db: BunSQLiteDatabase,
  {
    /** {@link dropArtifactRows}, its ids told once the write is done ({@link artifactEvents}). */
    dropArtifacts: drop,
    /** A source moved by {@link ArtifactsDb.resource}, told once the write is done ({@link artifactEvents}). */
    sourceMoved: moved,
    /** A row made or changed by {@link ArtifactsDb.create} or {@link ArtifactsDb.update} ({@link artifactEvents}). */
    artifactsWritten: written,
  }: ArtifactEvents
): ArtifactsDb => {
  /*
   * One artifact's row by its id or its origin, and a session's rows: read
   * from many places, and several times for each open preview the board
   * lists, so each is prepared once (as instances.ts `keptById`). Built and
   * prepared afresh, they were most of the read of 124 open previews, which
   * held the hub's thread for 185 to 325 ms (2026-12-22). Still read each
   * time, never kept.
   */
  const storedById = db
    .select()
    .from(artifacts)
    .where(eq(artifacts.id, sql.placeholder("id")))
    .prepare();
  const storedByOrigin = db
    .select()
    .from(artifacts)
    .where(eq(artifacts.origin, sql.placeholder("origin")))
    .prepare();
  const storedOfInstance = db
    .select()
    .from(artifacts)
    .where(
      and(
        eq(artifacts.instanceId, sql.placeholder("instanceId")),
        isNull(artifacts.heldFor)
      )
    )
    .orderBy(desc(artifacts.createdAt))
    .prepare();
  const idsOfInstance = db
    .select({ id: artifacts.id })
    .from(artifacts)
    .where(
      and(
        eq(artifacts.instanceId, sql.placeholder("instanceId")),
        isNull(artifacts.heldFor)
      )
    )
    .orderBy(desc(artifacts.createdAt))
    .prepare();

  return {
    append: (id, update, changed, owed) =>
      db.transaction((tx) => {
        const row = tx
          .select()
          .from(artifacts)
          .where(eq(artifacts.id, id))
          .get();
        if (!row) {
          throw new Error(`No artifact ${id}.`);
        }
        const seq = row.seq + 1;
        tx.insert(artifactUpdates)
          .values({ artifactId: id, seq, update })
          .run();
        for (const [key, by] of Object.entries(changed)) {
          tx.insert(artifactChanges)
            .values({ artifactId: id, key, seq, by })
            .onConflictDoUpdate({
              target: [artifactChanges.artifactId, artifactChanges.key],
              set: { seq, by },
            })
            .run();
        }
        tx.update(artifacts)
          .set({
            seq,
            updatedAt: new Date(),
            owedSeq: seq,
            ...(owed.moved || row.owedSeq !== row.seq
              ? owedColumns(owed.read(artifactOf(row)))
              : {}),
          })
          .where(eq(artifacts.id, id))
          .run();
        return seq;
      }),
    // The pattern names its type: TypeScript 7.1 no longer types a defaulted
    // binding pattern from the interface (TS7031, microsoft/TypeScript#64431).
    changes: (id, { after, by }: Parameters<ArtifactsDb["changes"]>[1] = {}) =>
      db
        .select({
          key: artifactChanges.key,
          seq: artifactChanges.seq,
          by: artifactChanges.by,
        })
        .from(artifactChanges)
        .where(
          and(
            eq(artifactChanges.artifactId, id),
            after === undefined ? undefined : gt(artifactChanges.seq, after),
            by === undefined ? undefined : eq(artifactChanges.by, by)
          )
        )
        .all(),
    byName: (instanceId, kind, name, composer = false) => {
      const row = db
        .select()
        .from(artifacts)
        .where(
          and(
            eq(artifacts.instanceId, instanceId),
            eq(artifacts.kind, kind),
            eq(artifacts.name, name),
            eq(artifacts.composer, composer),
            isNull(artifacts.heldFor)
          )
        )
        .get();
      return row && artifactOf(row);
    },
    retired: (id) =>
      db
        .select({ retired: artifactRetired.retired })
        .from(artifactRetired)
        .where(eq(artifactRetired.artifactId, id))
        .get()?.retired ?? null,
    shed: (logs) => shedLogs(db, logs),
    compact: (id, snapshot) =>
      db.transaction((tx) => replaceLog(tx, id, snapshot, null)),
    draws: artifactDrawsDb(db),
    compactAt: (id, seq, snapshot, changed) =>
      db.transaction((tx) => {
        const row = tx
          .select({ seq: artifacts.seq, owedSeq: artifacts.owedSeq })
          .from(artifacts)
          .where(eq(artifacts.id, id))
          .get();
        if (row?.seq !== seq) {
          return false;
        }
        const at = changed ? seq + 1 : seq;
        tx.delete(artifactUpdates)
          .where(eq(artifactUpdates.artifactId, id))
          .run();
        tx.insert(artifactUpdates)
          .values({ artifactId: id, seq: at, update: snapshot })
          .run();
        if (changed) {
          // A snapshot says what the log said: judged before, judged still.
          tx.update(artifacts)
            .set({
              seq: at,
              ...(row.owedSeq === seq ? { owedSeq: at } : {}),
            })
            .where(eq(artifacts.id, id))
            .run();
        }
        return true;
      }),
    updateAfter: (id, after) =>
      db
        .select({ seq: artifactUpdates.seq, update: artifactUpdates.update })
        .from(artifactUpdates)
        .where(
          and(
            eq(artifactUpdates.artifactId, id),
            gt(artifactUpdates.seq, after)
          )
        )
        .orderBy(asc(artifactUpdates.seq))
        .limit(1)
        .get(),
    logSize: (id) => {
      const size = db
        .select({
          count: sql<number>`count(*)`,
          bytes: sql<number>`coalesce(sum(length(${artifactUpdates.update})), 0)`,
        })
        .from(artifactUpdates)
        .where(eq(artifactUpdates.artifactId, id))
        .get();
      const first = db
        .select({ bytes: sql<number>`length(${artifactUpdates.update})` })
        .from(artifactUpdates)
        .where(eq(artifactUpdates.artifactId, id))
        .orderBy(asc(artifactUpdates.seq))
        .limit(1)
        .get();
      return {
        count: size?.count ?? 0,
        bytes: size?.bytes ?? 0,
        first: first?.bytes ?? 0,
      };
    },
    idAfter: (after) =>
      db
        .select({ id: artifacts.id })
        .from(artifacts)
        .where(after === null ? undefined : gt(artifacts.id, after))
        .orderBy(asc(artifacts.id))
        .limit(1)
        .get()?.id,
    create: ({ source, ...row }) => {
      const made = db
        .insert(artifacts)
        .values({
          ...row,
          ...sourceColumnsOf(source),
          // Minted here, never copied: a held version's row is made from its
          // artifact's whole, and its origin is its own.
          origin: crypto.randomUUID(),
        })
        .returning()
        .get();
      written([made.id]);
      return artifactOf(made);
    },
    get: (id) => {
      const row = storedById.get({ id });
      return row && artifactOf(row);
    },
    named: (idOrPrefix) =>
      db
        .select()
        .from(artifacts)
        .where(idStarts(artifacts.id, idOrPrefix))
        .all()
        .map(artifactOf),
    byOrigin: (origin) => {
      const row = storedByOrigin.get({ origin });
      return row && artifactOf(row);
    },
    handOrigin: (held, id) => {
      db.transaction((tx) => {
        const of = (one: string) =>
          tx
            .select({ origin: artifacts.origin })
            .from(artifacts)
            .where(eq(artifacts.id, one))
            .get()?.origin;
        const theirs = of(held);
        const ours = of(id);
        if (theirs === undefined || ours === undefined) {
          return;
        }
        // Each origin is one row's (`artifacts_origin`): the version's stands
        // apart for the one statement between.
        tx.update(artifacts)
          .set({ origin: crypto.randomUUID() })
          .where(eq(artifacts.id, held))
          .run();
        tx.update(artifacts)
          .set({ origin: theirs })
          .where(eq(artifacts.id, id))
          .run();
        tx.update(artifacts)
          .set({ origin: ours })
          .where(eq(artifacts.id, held))
          .run();
      });
    },
    heldOf: (id) => {
      const row = db
        .select()
        .from(artifacts)
        .where(eq(artifacts.heldFor, id))
        .get();
      return row && artifactOf(row);
    },
    heldTargets: () =>
      new Set(
        db
          .select({ heldFor: artifacts.heldFor })
          .from(artifacts)
          .where(isNotNull(artifacts.heldFor))
          .all()
          .flatMap((row) => (row.heldFor ? [row.heldFor] : []))
      ),
    idsOfInstance: (instanceId) =>
      idsOfInstance.all({ instanceId }).map((row) => row.id),
    ofInstance: (instanceId) =>
      storedOfInstance.all({ instanceId }).map(artifactOf),
    ofMaker: (instanceId) =>
      db
        .select()
        .from(artifacts)
        .where(and(eq(artifacts.madeBy, instanceId), isNull(artifacts.heldFor)))
        .orderBy(desc(artifacts.createdAt))
        .all()
        .map(artifactOf),
    ofInstances: (instanceIds) =>
      isReadonlyArrayNonEmpty(instanceIds)
        ? db
            .select()
            .from(artifacts)
            .where(
              and(
                inArray(artifacts.instanceId, instanceIds),
                isNull(artifacts.heldFor)
              )
            )
            .orderBy(desc(artifacts.createdAt))
            .all()
            .map(artifactOf)
        : [],
    walk: (after) =>
      db
        .select()
        .from(artifacts)
        .where(
          and(
            isNull(artifacts.heldFor),
            after === null ? undefined : gt(artifacts.id, after)
          )
        )
        .orderBy(asc(artifacts.id))
        .limit(WALK_ROWS)
        .all()
        .map(artifactOf),
    servedOn: (machineIds) => {
      const machines = [...machineIds];
      return isReadonlyArrayNonEmpty(machines)
        ? db
            .select()
            .from(artifacts)
            .where(
              and(
                inArray(artifacts.machineId, machines),
                isNotNull(artifacts.sourceWorkspace),
                isNull(artifacts.heldFor)
              )
            )
            .orderBy(asc(artifacts.createdAt))
            .all()
            .map(artifactOf)
        : [];
    },
    mayWait: () =>
      db
        .select()
        .from(artifacts)
        .where(and(eq(artifacts.mayWait, true), isNull(artifacts.heldFor)))
        .orderBy(asc(artifacts.createdAt))
        .all()
        .map(artifactOf),
    waitsNot: (ids) => {
      for (const some of chunksOf(ids, 500)) {
        db.update(artifacts)
          .set({ mayWait: false })
          .where(inArray(artifacts.id, some))
          .run();
      }
    },
    untitled: () =>
      db
        .select()
        .from(artifacts)
        .where(eq(artifacts.title, ""))
        .all()
        .map(artifactOf),
    picked: () =>
      db
        .select()
        .from(artifacts)
        .where(
          and(
            eq(artifacts.kind, "page"),
            inArray(
              artifacts.id,
              db
                .selectDistinct({ id: artifactChanges.artifactId })
                .from(artifactChanges)
            )
          )
        )
        .all()
        .map(artifactOf),
    components: () =>
      db
        .select()
        .from(artifacts)
        .where(and(eq(artifacts.kind, "component"), isNull(artifacts.heldFor)))
        .orderBy(desc(artifacts.updatedAt))
        .all()
        .map(artifactOf),
    pages: () =>
      db
        .select()
        .from(artifacts)
        .where(and(eq(artifacts.kind, "page"), isNull(artifacts.heldFor)))
        .orderBy(asc(artifacts.createdAt))
        .all()
        .map(artifactOf),
    pagesMayWait: () =>
      db
        .select()
        .from(artifacts)
        .where(
          and(
            eq(artifacts.kind, "page"),
            isNull(artifacts.heldFor),
            or(eq(artifacts.mayWait, true), eq(artifacts.does, "try"))
          )
        )
        .orderBy(asc(artifacts.createdAt))
        .all()
        .map(artifactOf),
    ofProject: (projectId) =>
      db
        .select()
        .from(artifacts)
        .where(
          and(eq(artifacts.projectId, projectId), isNull(artifacts.heldFor))
        )
        .orderBy(desc(artifacts.createdAt))
        .all()
        .map(artifactOf),
    projectPage: (projectId, name) => {
      const row = db
        .select()
        .from(artifacts)
        .where(
          and(
            projectPage,
            eq(artifacts.projectId, projectId),
            eq(artifacts.name, name)
          )
        )
        .get();
      return row && artifactOf(row);
    },
    foldersToMove: (machineId) =>
      db
        .select({ id: artifacts.id, pin: artifacts.sourcePin })
        .from(artifacts)
        .where(
          and(
            eq(artifacts.machineId, machineId),
            isNotNull(artifacts.sourceDir),
            isNotNull(artifacts.sourcePin)
          )
        )
        .all()
        .flatMap(({ id, pin }) => (pin === null ? [] : [{ id, pin }])),
    foldersOn: (machineId) =>
      db
        .select({ id: artifacts.id })
        .from(artifacts)
        .where(
          and(
            eq(artifacts.machineId, machineId),
            isNotNull(artifacts.sourceDir),
            isNull(artifacts.sourcePin)
          )
        )
        .all()
        .map((row) => row.id),
    folderMoved: (id) => {
      db.update(artifacts)
        .set({ sourcePin: null })
        .where(eq(artifacts.id, id))
        .run();
    },
    previewing: (workspace) =>
      db
        .select()
        .from(artifacts)
        .where(
          or(
            eq(artifacts.sourceWorkspace, workspace),
            eq(artifacts.sourcePlace, workspace)
          )
        )
        .orderBy(desc(artifacts.createdAt))
        .all()
        .map(artifactOf),
    previewsOn: (machineId) =>
      db
        .select({ id: artifacts.id })
        .from(artifacts)
        .where(
          and(
            eq(artifacts.machineId, machineId),
            or(isNotNull(artifacts.sourcePort), isNotNull(artifacts.sourceDir))
          )
        )
        .all()
        .map((row) => row.id),
    remove: (id) => {
      drop(db, eq(artifacts.id, id));
    },
    resource: (id, { machineId, source }) => {
      const was = db.select().from(artifacts).where(eq(artifacts.id, id)).get();
      if (!was) {
        return;
      }
      const before = artifactOf(was);
      const stored = db
        .update(artifacts)
        .set({ machineId, ...sourceColumnsOf(source) })
        .where(eq(artifacts.id, id))
        .returning()
        .get();
      if (!stored) {
        return;
      }
      const row = artifactOf(stored);
      const from = rowSourceKey(before);
      const to = rowSourceKey(row);
      if (from !== to) {
        moved({
          id,
          origin: before.origin,
          before: { machineId: before.machineId, source: before.source },
          from,
          to,
        });
      }
      return { row, from, to };
    },
    show: (instanceId, artifactId, revision, show) => {
      db.insert(shownPreviews)
        .values({ instanceId, artifactId, revision, show })
        .onConflictDoUpdate({
          target: shownPreviews.instanceId,
          set: { artifactId, revision, show },
        })
        .run();
    },
    shown: () =>
      db
        .select({
          instanceId: shownPreviews.instanceId,
          revision: shownPreviews.revision,
          show: shownPreviews.show,
          artifact: artifacts,
        })
        .from(shownPreviews)
        .innerJoin(artifacts, eq(artifacts.id, shownPreviews.artifactId))
        .all()
        .map(({ instanceId, revision, show, artifact }) => ({
          instanceId,
          revision,
          show,
          artifact: artifactOf(artifact),
        })),
    marksTried: (id, tried) => {
      if (tried === null) {
        return;
      }
      db.update(artifacts)
        .set({ marksTried: tried })
        .where(and(eq(artifacts.id, id), eq(artifacts.marksOwed, tried)))
        .run();
    },
    answersTried: (id, tried) => {
      if (tried === null) {
        return;
      }
      db.update(artifacts)
        .set({ answersTried: tried })
        .where(and(eq(artifacts.id, id), eq(artifacts.answersOwed, tried)))
        .run();
    },
    answersToSend: () =>
      db
        .select({ id: artifacts.id })
        .from(artifacts)
        .where(
          and(
            isNull(artifacts.heldFor),
            sql`${artifacts.does} in ('pick', 'judge')`,
            sql`(${artifacts.owedSeq} <> ${artifacts.seq} or (${artifacts.answersOwed} is not null and ${artifacts.answersOwed} is not ${artifacts.answersTried}))`,
            sql`trim(${artifacts.ask}) <> ''`
          )
        )
        .orderBy(artifacts.createdAt)
        .all()
        .map(({ id }) => id),
    owingOf: (instanceId) =>
      db
        .select({ id: artifacts.id, marks: artifacts.marksOwed })
        .from(artifacts)
        .where(
          and(
            or(
              eq(artifacts.instanceId, instanceId),
              eq(artifacts.madeBy, instanceId)
            ),
            isNull(artifacts.heldFor),
            or(isNotNull(artifacts.marksOwed), isNotNull(artifacts.answersOwed))
          )
        )
        .all()
        .map(({ id, marks }) => ({ id, marks: marks !== null })),
    marksToDeliver: () =>
      db
        .select({ id: artifacts.id })
        .from(artifacts)
        .where(
          and(
            isNull(artifacts.heldFor),
            sql`(${artifacts.owedSeq} <> ${artifacts.seq} or (${artifacts.marksOwed} is not null and ${artifacts.marksOwed} is not ${artifacts.marksTried}))`
          )
        )
        .orderBy(artifacts.createdAt)
        .all()
        .map(({ id }) => id),
    setOwed: (id, owed) => {
      db.update(artifacts)
        .set({ ...owedColumns(owed), owedSeq: sql`${artifacts.seq}` })
        .where(
          and(
            eq(artifacts.id, id),
            sql`(${artifacts.owedSeq} <> ${artifacts.seq} or ${artifacts.marksOwed} is not ${owed.marks} or ${artifacts.answersOwed} is not ${owed.answers})`
          )
        )
        .run();
    },
    unshow: (instanceId) => {
      db.delete(shownPreviews)
        .where(eq(shownPreviews.instanceId, instanceId))
        .run();
    },
    update: (id, patch) => {
      const row = db
        .update(artifacts)
        .set(patch)
        .where(eq(artifacts.id, id))
        .returning()
        .get();
      if (row) {
        written([row.id]);
      }
      return row && artifactOf(row);
    },
    updates: (id) =>
      db
        .select({ update: artifactUpdates.update })
        .from(artifactUpdates)
        .where(eq(artifactUpdates.artifactId, id))
        .orderBy(asc(artifactUpdates.seq))
        .all()
        .map((row) => row.update),
  };
};

export interface ArtifactListenersDb {
  /**
   * `listener` hears the artifacts that went, each with the preview origin
   * its row pointed at, a next version held for one included, once the
   * write that deleted them is done: the service's discard, a session's
   * delete, a project's delete or fold (`dropArtifacts`, the one way an
   * artifact row goes).
   */
  readonly onArtifactsGone: (listener: (gone: GoneArtifact[]) => void) => void;
  /**
   * `listener` hears which artifact rows were made, changed or deleted,
   * as the write happens: every write of the table is one of these
   * (`artifactsDb` create and update, `dropArtifacts`). Needs you's lane
   * reads again on it (artifacts/lane.ts `moved`).
   */
  readonly onArtifactsWritten: (
    listener: (ids: readonly string[]) => void
  ) => void;
  /**
   * `listener` hears each artifact whose source moved to another key, with
   * what served it before, once the write that moved it is done: the one
   * write of an artifact's machine and source (artifacts.ts `resource`),
   * so the preview serving its origin follows the row (hub
   * preview-service.ts), as `onArtifactsGone` ends it.
   */
  readonly onSourceMoved: (listener: (move: SourceMoved) => void) => void;
}

/** What every write of an artifact row tells, and who hears it. */
export interface ArtifactEvents {
  /** What the store hands on as its own members (`onArtifactsGone` and the rest). */
  readonly artifactListeners: ArtifactListenersDb;
  /** Tells whoever hears of a row written (`onArtifactsWritten`). */
  readonly artifactsWritten: (ids: readonly string[]) => void;
  /** {@link dropArtifactRows}, its ids told once the write is done: the one way an artifact row goes. */
  readonly dropArtifacts: (tx: Deleter, where: SQL | undefined) => void;
  /** Tells whoever hears of a source moved (`onSourceMoved`). */
  readonly sourceMoved: (move: SourceMoved) => void;
}

export const artifactEvents = (db: BunSQLiteDatabase): ArtifactEvents => {
  /** Who hears of an artifact row written ({@link DbShape.onArtifactsWritten}). */
  const writtenListeners = new Set<(ids: readonly string[]) => void>();

  const artifactsWritten = (ids: readonly string[]): void => {
    for (const listener of writtenListeners) {
      listener(ids);
    }
  };

  /** Who hears of the artifacts that went ({@link DbShape.onArtifactsGone}). */
  const goneListeners = new Set<(gone: GoneArtifact[]) => void>();

  /** Artifacts a write deleted, not yet told, by id. */
  let goneNoted: Map<string, GoneArtifact> | undefined;

  /**
   * The artifacts noted gone, told once the write is done (a microtask:
   * every transaction here runs synchronously, so none is open then), and
   * only those no row answers to: a write rolled back deleted nothing.
   */
  const tellGone = (): void => {
    const noted = [...(goneNoted?.values() ?? [])];
    goneNoted = undefined;
    const kept = new Set<string>();
    for (const some of chunksOf(
      noted.map((one) => one.id),
      500
    )) {
      for (const row of db
        .select({ id: artifacts.id })
        .from(artifacts)
        .where(inArray(artifacts.id, some))
        .all()) {
        kept.add(row.id);
      }
    }
    const gone = noted.filter((one) => !kept.has(one.id));
    if (gone.length === 0) {
      return;
    }
    for (const listener of goneListeners) {
      try {
        listener(gone);
      } catch (error) {
        console.error("[artifacts] telling a delete failed", error);
      }
    }
  };

  /**
   * Every artifact `where` names deleted, its held next versions with it
   * (artifacts.ts {@link dropArtifactRows}), and noted for
   * {@link DbShape.onArtifactsGone}: the one way an artifact row goes, a
   * session's, a project's or the service's discard.
   */
  const dropArtifacts = (tx: Deleter, where: SQL | undefined): void => {
    const gone = dropArtifactRows(tx, where);
    if (gone.length === 0) {
      return;
    }
    artifactsWritten(gone.map((one) => one.id));
    if (!goneNoted) {
      goneNoted = new Map();
      soon(tellGone);
    }
    for (const one of gone) {
      goneNoted.set(one.id, one);
    }
  };

  /** Who hears of the sources that moved ({@link DbShape.onSourceMoved}). */
  const movedListeners = new Set<(move: SourceMoved) => void>();

  /**
   * A source moved (artifacts.ts `resource`), told once the write is done:
   * a microtask, as {@link tellGone}'s, so no transaction is open then.
   */
  const sourceMoved = (move: SourceMoved): void => {
    soon(() => {
      for (const listener of movedListeners) {
        try {
          listener(move);
        } catch (error) {
          console.error("[artifacts] telling a source move failed", error);
        }
      }
    });
  };

  return {
    artifactsWritten,
    dropArtifacts,
    sourceMoved,
    artifactListeners: {
      onArtifactsGone: (listener) => {
        goneListeners.add(listener);
      },
      onArtifactsWritten: (listener) => {
        writtenListeners.add(listener);
      },
      onSourceMoved: (listener) => {
        movedListeners.add(listener);
      },
    },
  };
};
