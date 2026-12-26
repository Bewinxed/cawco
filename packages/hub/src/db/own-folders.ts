/**
 * The folders of their own the sessions of a machine run in (core
 * `ScratchWorktree`), one entry per folder whichever sessions name it: a
 * session's and the one it was continued from name the same one. What
 * retires them reads them here (hub own-folder-settle.ts), and writes where
 * each stood on every session's row that names it.
 */
import type { ScratchWorktree } from "@cawco/core/protocol";
import type {
  FolderStood,
  OwnFolderPointed,
} from "@cawco/core/workspace/controls";
import { and, eq, isNotNull, isNull, or, sql } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { inArray } from "./in-array";
import { keptInstances } from "./instances";
import { ownFolder } from "./own-folder";
import type { WorkspaceRow } from "./project-work";
import { instances, workspaces } from "./schema";

/** A session's own folder on its machine, as its sessions' rows name it. */
export interface OwnFolderRow {
  folder: ScratchWorktree;
  machineId: string;
}

export interface OwnFoldersDb {
  /** Every own folder on `machineId` cut from the repository at `root`, or one inside it, those deleted sessions left behind among them, as its machine is told of it (core `OwnFolderPointed`). */
  readonly cutFrom: (machineId: string, root: string) => OwnFolderPointed[];
  /** The folders deleted sessions left behind on `machineId` that are still to settle, or are held (schema.ts `workspaces.sessionName`). */
  readonly left: (machineId: string) => WorkspaceRow[];
  /** The folder a deleted session left behind on `machineId` that holds `path` ({@link left}), whatever became of it. */
  readonly leftHolding: (
    machineId: string,
    path: string
  ) => WorkspaceRow | undefined;
  /** Session `instanceId`'s own folder; undefined for one that has none, or whose folder went on with the session it was continued into. */
  readonly of: (instanceId: string) => OwnFolderRow | undefined;
  /** Every own folder on `machineId` a kept session comes back to. */
  readonly on: (machineId: string) => OwnFolderRow[];
  /** The folder at `path` on `machineId` retired where it `stood`. */
  readonly retired: (
    machineId: string,
    path: string,
    stood: FolderStood
  ) => void;
  /** The kept sessions that work in the folder at `path` on `machineId`: each whose own folder it is, and any other whose folder is in it. */
  readonly sessionsIn: (machineId: string, path: string) => string[];
  /** The own folder on `machineId` that holds `path` stands again. */
  readonly stands: (machineId: string, path: string) => void;
}

/** Whether the SQL path `outer` is `path` or holds it. */
const holds = (outer: ReturnType<typeof sql>, path: string) =>
  or(
    sql`${outer} = ${path}`,
    sql`substr(${path}, 1, length(${outer}) + 1) = ${outer} || '/'`
  );

export const ownFoldersDb = (db: BunSQLiteDatabase): OwnFoldersDb => {
  /** Whether a row is a kept session's that comes back to its own folder: one continued never runs again. */
  const comesBack = () =>
    and(
      keptInstances(),
      isNull(instances.continuedInto),
      isNotNull(instances.scratchWorktree)
    );
  /** Every row on `machineId` whose own folder `where` picks, its folder written as `change` makes it. */
  const change = (
    machineId: string,
    where: ReturnType<typeof holds>,
    to: (folder: ScratchWorktree) => ScratchWorktree
  ): void => {
    db.transaction((tx) => {
      for (const { folder, id } of tx
        .select({ id: instances.id, folder: instances.scratchWorktree })
        .from(instances)
        .where(
          and(
            eq(instances.machineId, machineId),
            isNotNull(instances.scratchWorktree),
            where
          )
        )
        .all()) {
        if (folder) {
          tx.update(instances)
            .set({ scratchWorktree: to(folder) })
            .where(eq(instances.id, id))
            .run();
        }
      }
    });
  };
  const left: OwnFoldersDb["left"] = (machineId) =>
    db
      .select()
      .from(workspaces)
      .where(
        and(
          eq(workspaces.machineId, machineId),
          isNotNull(workspaces.sessionName),
          inArray(workspaces.state, ["active", "held"])
        )
      )
      .all();
  const on: OwnFoldersDb["on"] = (machineId) => [
    ...new Map(
      db
        .select({ folder: instances.scratchWorktree })
        .from(instances)
        .where(and(eq(instances.machineId, machineId), comesBack()))
        .all()
        .flatMap(({ folder }) =>
          folder ? [[folder.path, { folder, machineId }] as const] : []
        )
    ).values(),
  ];
  return {
    cutFrom: (machineId, root) =>
      [
        ...on(machineId).map(({ folder: { from, path, root: at } }) => ({
          path,
          root: at,
          ...(from ? { from } : {}),
        })),
        ...left(machineId).map(({ path, repoRoot }) => ({
          path,
          root: repoRoot,
        })),
      ].filter((one) => one.root === root || one.root.startsWith(`${root}/`)),
    left,
    on,
    leftHolding: (machineId, path) =>
      db
        .select()
        .from(workspaces)
        .where(
          and(
            eq(workspaces.machineId, machineId),
            isNotNull(workspaces.sessionName),
            holds(sql`${workspaces.path}`, path)
          )
        )
        .get(),
    of: (instanceId) => {
      const row = db
        .select({
          folder: instances.scratchWorktree,
          machineId: instances.machineId,
        })
        .from(instances)
        .where(and(eq(instances.id, instanceId), comesBack()))
        .get();
      return row?.folder
        ? { folder: row.folder, machineId: row.machineId }
        : undefined;
    },
    retired: (machineId, path, stood) =>
      change(machineId, or(sql`${ownFolder("path")} = ${path}`), (folder) => ({
        ...folder,
        retired: stood,
      })),
    sessionsIn: (machineId, path) =>
      db
        .select({ id: instances.id })
        .from(instances)
        .where(
          and(
            eq(instances.machineId, machineId),
            keptInstances(),
            or(
              sql`${ownFolder("path")} = ${path}`,
              eq(instances.cwd, sql`${path}`),
              sql`substr(${instances.cwd}, 1, length(${path}) + 1) = ${path} || '/'`
            )
          )
        )
        .all()
        .map(({ id }) => id),
    stands: (machineId, path) =>
      change(
        machineId,
        holds(ownFolder("path"), path),
        ({ retired: _over, ...folder }) => folder
      ),
  };
};
