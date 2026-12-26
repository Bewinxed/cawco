/**
 * What the preview server reads of the hub's database: on a connection of
 * its own, opened read-only, beside the hub's writer ("readers do not block
 * writers and a writer does not block readers", sqlite.org/wal.html). Each
 * read is by key: an origin's port rows and the mode, one artifact, the
 * artifact a session's panel shows, one pass, one document, one machine's
 * name.
 */
import { Database } from "bun:sqlite";
import { machineLabel } from "@cawco/core/machine-names";
import { previewWords } from "@cawco/core/words/preview";
import { and, eq, isNull, or, type SQL, sql } from "drizzle-orm";
import { DB_PATH } from "../config";
import {
  type ArtifactDocumentRow,
  documentOf,
  documentStands,
} from "../db/artifact-documents";
import { type ArtifactRow, artifactOf } from "../db/artifacts";
import { openDrizzle } from "../db/connection";
import { pageKeysOf } from "../db/hub-auth";
import { type LivePass, previewPassesDb } from "../db/preview-passes";
import {
  artifactOrigin,
  originOfKey,
  previewsDb,
  projectOfOrigin,
  projectOrigin,
} from "../db/previews";
import {
  agents,
  artifactDocuments,
  artifacts,
  shownPreviews,
} from "../db/schema";

/** How long a read waits out the hub's write lock, ms: a checkpoint's. Our call. */
const BUSY_MS = 2000;

/** Every origin's port, read both ways. */
export interface PortRows {
  byKey: ReadonlyMap<string, number>;
  byPort: ReadonlyMap<number, string>;
}

export const openPreviewStore = (path = DB_PATH) => {
  const client = new Database(path, { readonly: true });
  client.run(`PRAGMA busy_timeout = ${BUSY_MS}`);
  const db = openDrizzle(client);
  const previews = previewsDb(db);
  const passes = previewPassesDb(db);
  const pageKeys = pageKeysOf(db);

  /** Moves with each write another connection commits (sqlite.org/pragma.html#pragma_data_version). */
  const version = client.query<{ data_version: number }, []>(
    "PRAGMA data_version"
  );
  let rowsRead: { at: number | undefined; rows: PortRows } | null = null;
  /** The port rows as they stand now, read again only once the database was written. */
  const portRows = (): PortRows => {
    const at = version.get()?.data_version;
    if (at === undefined || rowsRead?.at !== at) {
      const all = previews.ports();
      rowsRead = {
        at,
        rows: {
          byKey: new Map(all.map(({ key, port }) => [key, port])),
          byPort: new Map(all.map(({ key, port }) => [port, key])),
        },
      };
    }
    return rowsRead.rows;
  };

  const artifact = (id: string): ArtifactRow | undefined => {
    const row = db.select().from(artifacts).where(eq(artifacts.id, id)).get();
    return row && artifactOf(row);
  };

  const byOrigin = (origin: string): ArtifactRow | undefined => {
    const row = db
      .select()
      .from(artifacts)
      .where(eq(artifacts.origin, origin))
      .get();
    return row && artifactOf(row);
  };

  /** Whether a page `of` picks out (a session's, a project's, the one its own origin serves) shows piece `piece` (its document's `shows`). */
  const pageOfShows = (of: SQL, piece: string): boolean =>
    db
      .select({ id: artifacts.id })
      .from(artifacts)
      .innerJoin(
        artifactDocuments,
        eq(artifactDocuments.artifactId, artifacts.id)
      )
      .where(
        and(
          of,
          eq(artifacts.kind, "page"),
          sql`EXISTS (SELECT 1 FROM json_each(${artifactDocuments.shows}) WHERE json_each.value = ${piece})`
        )
      )
      .get() !== undefined;

  /** The project whose origin serves artifact `row` (a project's page, not a held version); undefined for anything else (hub artifact-pages.ts `pageProject`). */
  const pageProject = (row: ArtifactRow): string | undefined =>
    row.kind === "page" && row.projectId !== null && row.heldFor === null
      ? row.projectId
      : undefined;

  /**
   * Whether `row` is a page that runs code that isn't CawCo's (hub artifacts
   * service `runsCode`): its document built with no program, an HTML page's,
   * or showing a design graph. It stands on its own origin alone. Until its
   * document is built it reads as none, and is answered as not built yet
   * wherever it is asked (serve.ts `servePage`).
   */
  const runsCode = (row: ArtifactRow): boolean =>
    row.kind === "page" &&
    db
      .select({ id: artifactDocuments.artifactId })
      .from(artifactDocuments)
      .where(
        and(
          eq(artifactDocuments.artifactId, row.id),
          or(
            isNull(artifactDocuments.programHash),
            sql`EXISTS (SELECT 1 FROM json_each(${artifactDocuments.shows}) JOIN ${artifacts} ON ${artifacts.id} = json_each.value WHERE ${artifacts.kind} = 'component')`
          )
        )
      )
      .get() !== undefined;

  /** The key of the origin artifact `row` shares with its project's or its session's others; undefined for one neither holds. */
  const sharedOrigin = (row: ArtifactRow): string | undefined => {
    const project = pageProject(row);
    return project ? projectOrigin(project) : (row.instanceId ?? undefined);
  };

  /** The artifact session `instanceId`'s panel shows; undefined while it shows none. */
  const shownBy = (instanceId: string): string | undefined =>
    db
      .select({ id: shownPreviews.artifactId })
      .from(shownPreviews)
      .where(eq(shownPreviews.instanceId, instanceId))
      .get()?.id;

  return {
    /** Every origin's port and the fleet's mode, as the hub keeps them (db/previews.ts). */
    ports: () => previews.ports(),
    portRows,
    settings: () => previews.settings(),
    /** The live pass `tokenHash` names that opens origin `key` (db/preview-passes.ts `live`). */
    live: passes.live,
    /** When pass `id` ends; undefined once it is gone (db/preview-passes.ts `endOf`). */
    passEnds: passes.endOf,
    /** The dashboard origins paired browser `deviceId`'s pages hold a key at (db/hub-auth.ts). */
    pageKeyOrigins: (deviceId: string): string[] =>
      pageKeys.all({ deviceId }).map(({ origin }) => origin),
    /** Whether paired browser's pass `pass` was given before any page key the browser holds: what it opened then holds a write key that stands on none (artifacts/write-key.ts `keyringFor`). */
    beforeKeys: ({ createdAt, deviceId }: LivePass): boolean =>
      deviceId !== null &&
      pageKeys.all({ deviceId }).every((key) => createdAt < key.createdAt),
    /** Whether the person holds a live pass on a device (db/preview-passes.ts `person`). */
    person: passes.person,
    artifact,
    document: (id: string): ArtifactDocumentRow | undefined =>
      documentOf(db, id),
    /** Whether page `id` runs code that isn't CawCo's. */
    runsCode: (id: string): boolean => {
      const row = artifact(id);
      return !!row && runsCode(row);
    },
    /** Whether document `row` stands: each doc it was read from still at the seq it read (db/artifact-documents.ts `documentStands`). */
    stands: (row: ArtifactDocumentRow): boolean => documentStands(db, row),
    /** The key of the origin that serves artifact `row` (hub artifact-pages.ts `originKeyOf`). */
    originOf: (row: ArtifactRow): string | undefined =>
      runsCode(row) ? artifactOrigin(row.origin) : sharedOrigin(row),
    sharedOrigin,
    /**
     * The artifact origin `key` shows now: a machine artifact's own
     * origin's, the row that points at it; a session's, its panel's
     * artifact (hub server.ts `rowAt`).
     */
    rowAt: (key: string): ArtifactRow | undefined => {
      const origin = originOfKey(key);
      if (origin !== null) {
        return byOrigin(origin);
      }
      const shown = shownBy(key);
      return shown === undefined ? undefined : artifact(shown);
    },
    /**
     * Whether origin `key` serves artifact `id` by its id (hub server.ts
     * `servedOn`): the origin that serves it or its own (a page's own alone,
     * where it runs code); a page's own also what its pieces show; a
     * session's origin
     * also what its panel shows, or what one of its pages' pieces shows, a
     * project's page excepted; a project's origin also its canvases, and
     * what one of its pages' pieces shows.
     */
    servedOn: (id: string, key: string): boolean => {
      const row = artifact(id);
      if (!row) {
        return false;
      }
      // A page that runs code on its own origin alone: no other page shares it.
      // Its own origin is its artifact's, or one load's of it (db/previews.ts `loadOrigin`).
      const origin = originOfKey(key);
      const ownOrigin = origin === row.origin;
      if (runsCode(row)) {
        return ownOrigin;
      }
      const project = pageProject(row);
      if (sharedOrigin(row) === key || ownOrigin) {
        return true;
      }
      const piece = row.heldFor ?? id;
      if (origin !== null) {
        return pageOfShows(eq(artifacts.origin, origin), piece);
      }
      const ofProject = projectOfOrigin(key);
      if (ofProject !== null) {
        return (
          (row.kind === "canvas" && row.projectId === ofProject) ||
          pageOfShows(eq(artifacts.projectId, ofProject), piece)
        );
      }
      return (
        !project &&
        (shownBy(key) === id ||
          pageOfShows(eq(artifacts.instanceId, key), piece))
      );
    },
    /** Whether folder preview `id`'s files are still on its machine, to be moved in as it registers (db artifacts.ts `foldersToMove`). */
    toMove: (id: string): boolean =>
      typeof db
        .select({ pin: artifacts.sourcePin })
        .from(artifacts)
        .where(eq(artifacts.id, id))
        .get()?.pin === "string",
    /** Machine `machineId`'s name as the person reads it inside a sentence (core `machineLabel`), or core words/preview.ts `unnamed.machine.mid` for none the hub knows. */
    machineName: (machineId: string | null): string => {
      const hostname =
        machineId === null
          ? undefined
          : db
              .select({ hostname: agents.hostname })
              .from(agents)
              .where(eq(agents.machineId, machineId))
              .get()?.hostname;
      return hostname
        ? machineLabel(hostname)
        : previewWords.unnamed.machine.mid;
    },
    close: () => client.close(),
  };
};

export type PreviewStore = ReturnType<typeof openPreviewStore>;
