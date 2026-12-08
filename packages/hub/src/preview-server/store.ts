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
import { resolveSessionTitle } from "@cawco/core/title";
import { previewWords } from "@cawco/core/words/preview";
import { and, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { DB_PATH } from "../config";
import {
  type ArtifactDocumentRow,
  documentOf,
  documentStands,
} from "../db/artifact-documents";
import { type ArtifactRow, artifactOf } from "../db/artifacts";
import { previewPassesDb } from "../db/preview-passes";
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
  instances,
  shownPreviews,
} from "../db/schema";

/** How long a read waits out the hub's write lock, ms: a checkpoint's. Our call. */
const BUSY_MS = 2000;

export const openPreviewStore = (path = DB_PATH) => {
  const client = new Database(path, { readonly: true });
  client.run(`PRAGMA busy_timeout = ${BUSY_MS}`);
  const db = drizzle({ client });
  const previews = previewsDb(db);
  const passes = previewPassesDb(db);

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

  /** Whether one of the pages `owner` names (a session's, a project's) shows piece `piece` (its document's `shows`). */
  const pageOfShows = (
    owner: { instanceId: string } | { projectId: string },
    piece: string
  ): boolean =>
    db
      .select({ id: artifacts.id })
      .from(artifacts)
      .innerJoin(
        artifactDocuments,
        eq(artifactDocuments.artifactId, artifacts.id)
      )
      .where(
        and(
          "instanceId" in owner
            ? eq(artifacts.instanceId, owner.instanceId)
            : eq(artifacts.projectId, owner.projectId),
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
   * Whether `row` is an HTML page, its document built with no program (hub
   * artifact-pages.ts `htmlPage`): it stands on its own origin alone. Until
   * its document is built it reads as none, and is answered as not built
   * yet wherever it is asked (serve.ts `servePage`).
   */
  const htmlPage = (row: ArtifactRow): boolean =>
    row.kind === "page" && documentOf(db, row.id)?.programHash === null;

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
    settings: () => previews.settings(),
    /** The live pass `tokenHash` names that opens origin `key` (db/preview-passes.ts `live`). */
    live: passes.live,
    artifact,
    document: (id: string): ArtifactDocumentRow | undefined =>
      documentOf(db, id),
    /** Whether document `row` stands: each doc it was read from still at the seq it read (db/artifact-documents.ts `documentStands`). */
    stands: (row: ArtifactDocumentRow): boolean => documentStands(db, row),
    /** The key of the origin that serves artifact `row` (hub artifact-pages.ts `originKeyOf`). */
    originOf: (row: ArtifactRow): string | undefined => {
      if (htmlPage(row)) {
        return artifactOrigin(row.origin);
      }
      const project = pageProject(row);
      return project ? projectOrigin(project) : (row.instanceId ?? undefined);
    },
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
     * `servedOn`): the origin that serves it or its own (an HTML page's own
     * alone); a session's origin
     * also what its panel shows, or what one of its pages' pieces shows, a
     * project's page excepted; a project's origin also its canvases, and
     * what one of its pages' pieces shows.
     */
    servedOn: (id: string, key: string): boolean => {
      const row = artifact(id);
      if (!row) {
        return false;
      }
      // An HTML page on its own origin alone: no other page shares it.
      // Its own origin is its artifact's, or one load's of it (db/previews.ts `loadOrigin`).
      const ownOrigin = originOfKey(key) === row.origin;
      if (htmlPage(row)) {
        return ownOrigin;
      }
      const project = pageProject(row);
      const own = project
        ? projectOrigin(project)
        : (row.instanceId ?? undefined);
      if (own === key || ownOrigin) {
        return true;
      }
      const piece = row.heldFor ?? id;
      const ofProject = projectOfOrigin(key);
      if (ofProject !== null) {
        return (
          (row.kind === "canvas" && row.projectId === ofProject) ||
          pageOfShows({ projectId: ofProject }, piece)
        );
      }
      return (
        !project &&
        originOfKey(key) === null &&
        (shownBy(key) === id || pageOfShows({ instanceId: key }, piece))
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
    /**
     * What the person calls the session that made artifact `id`, as the
     * dashboard names it (core `resolveSessionTitle`: its title, the one the
     * hub derived from its first message, its folder, its id); null for an
     * artifact no session made, or a session the hub no longer keeps.
     */
    sessionName: (id: string): string | null => {
      const row = db
        .select({
          id: instances.id,
          title: instances.title,
          derivedTitle: instances.derivedTitle,
          cwd: instances.cwd,
        })
        .from(artifacts)
        .innerJoin(instances, eq(instances.id, artifacts.instanceId))
        .where(eq(artifacts.id, id))
        .get();
      return row
        ? resolveSessionTitle({
            title: row.title ?? row.derivedTitle,
            cwd: row.cwd,
            id: row.id,
          })
        : null;
    },
    close: () => client.close(),
  };
};

export type PreviewStore = ReturnType<typeof openPreviewStore>;
