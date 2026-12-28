/**
 * This machine's workspace clones, by the records the agent keeps for each
 * outside its clone (`~/.cawco/workspaces/<id>/`): `create.json`, written
 * before the clone is cut, the running boundary's `boundary.json`, and a
 * place's `place.json`, written once a stage runs there ({@link keepPlace}).
 */
import { lstat, readdir, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { join, relative, sep } from "node:path";
import { errnoCode } from "@cawco/core/absent";
import { makeFolder } from "@cawco/core/folders";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import { sharedWorkspaceWrites } from "@cawco/core/paths/host-policy";
import { workspaceScratchRoot } from "@cawco/core/paths/roots";
import {
  workspaceBorrowedObjectsFile,
  workspacePlaceFoldersFile,
  workspacesDir,
} from "@cawco/core/paths/workspace";
import { shortId } from "@cawco/core/short-id";
import {
  type DamagedRecord,
  isDamagedRecord,
  readRecord,
  writeStateFile,
} from "@cawco/core/state-file";
import type { WorkspaceRef } from "@cawco/core/workspace/controls";
import { workspaceIdKindOf } from "@cawco/core/workspace-id";
import { borrowedObjectsOf } from "@cawco/core/workspace-policy";
import { keepWritten } from "@cawco/core/written-folders";
import { z } from "zod";
import { reportDamaged } from "./damaged-records";
import { ownFolderSync } from "./layer";

interface Scan {
  refs: WorkspaceRef[];
  /** Workspaces neither of whose records names a clone because one is damaged, with that damage. */
  unread: { id: string; damage: DamagedRecord }[];
}

/**
 * Keeps place `ref` (core workspace-id.ts `place`) as a stage ran there: its boundary's
 * record goes when it closes once quiet, and a preview's request for its
 * stage after the daemon restarted finds the folder here (stage.ts
 * `wakeSource`). A clone has its `create.json`.
 */
export const keepPlace = async (ref: WorkspaceRef): Promise<void> => {
  const dir = join(workspacesDir(), ref.id);
  await makeFolder(dir);
  await writeStateFile(
    join(dir, "place.json"),
    `${JSON.stringify({ path: ref.path })}\n`
  );
};

/**
 * Records what place `ref`'s repository borrows objects from (core
 * `borrowedObjectsOf`), once: as the agent first holds the place, before a
 * sandbox of this build has run in it, so what is read is the person's own
 * setup. Its policy grants read on those from this record for the place's
 * life (core workspace-policy.ts `borrowedObjects`), and the alternates file
 * itself, which a command in the place could write, is never read for it
 * again. A place held before the record existed has it written at its first
 * hold since.
 */
export const keepBorrowedObjects = async (ref: WorkspaceRef): Promise<void> => {
  const file = workspaceBorrowedObjectsFile(ref.id);
  if (await lstat(file).catch(() => undefined)) {
    return;
  }
  // Exclusive: of two holds at once, the first record stands.
  await writeStateFile(
    file,
    `${JSON.stringify(await borrowedObjectsOf(ref.path))}\n`,
    { exclusive: true }
  ).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "EEXIST") {
      throw error;
    }
  });
};

/** Each place's {@link keepPlaceFolder} in turn, so two holds at once each add theirs. */
const keepingFolders = makeKeyedLock<string>();

/**
 * Records the real path place `ref`'s folder stands at, added to the folders
 * its sandbox has written (core paths/workspace.ts
 * `workspacePlaceFoldersFile`) as the agent holds it, before its sandbox
 * runs: no workspace's policy takes evidence for a grant from a file there
 * from then on (core workspace-policy.ts `workspaceWritten`). Kept for good
 * on the machine's own list too (core written-folders.ts), as what a sandbox
 * wrote stays in the folder after it closes, and this record goes then.
 */
export const keepPlaceFolder = (ref: WorkspaceRef): Promise<void> => {
  const keep = async (): Promise<void> => {
    const file = workspacePlaceFoldersFile(ref.id);
    const folder = await realpath(ref.path);
    await keepWritten("place", [folder]);
    const kept = (await readRecord(file, z.array(z.string()))) ?? [];
    if (kept.includes(folder)) {
      return;
    }
    await writeStateFile(file, `${JSON.stringify([...kept, folder])}\n`);
  };
  return keepingFolders.run(ref.id, keep);
};

/**
 * One workspace's clone path: the first of its records that names one. A
 * damaged record is reported ({@link reportDamaged}) and the next one read;
 * with no path from any, the damage is the answer.
 */
const pathOf = async (
  id: string
): Promise<string | DamagedRecord | undefined> => {
  let damage: DamagedRecord | undefined;
  for (const name of ["create.json", "boundary.json", "place.json"]) {
    try {
      const record = await readRecord(
        join(workspacesDir(), id, name),
        z.object({ path: z.unknown().optional() })
      );
      if (typeof record?.path === "string") {
        return record.path;
      }
    } catch (error) {
      if (!isDamagedRecord(error)) {
        console.warn(
          `[workspace] ${id}: its ${name} could not be read: ${error instanceof Error ? error.message : String(error)}`
        );
        continue;
      }
      await reportDamaged(error);
      damage ??= error;
    }
  }
  return damage;
};

/** Workspace `id`'s folder, by its records; none when no record names one. */
export const workspacePath = async (
  id: string
): Promise<string | undefined> => {
  const path = await pathOf(id);
  return typeof path === "string" ? path : undefined;
};

const scan = async (): Promise<Scan> => {
  const ids = await readdir(workspacesDir()).catch(() => []);
  const found = await Promise.all(
    ids.map(async (id) => ({ id, path: await pathOf(id) }))
  );
  const scanned: Scan = { refs: [], unread: [] };
  for (const { id, path } of found) {
    if (typeof path === "string") {
      scanned.refs.push({ id, path });
    } else if (path) {
      scanned.unread.push({ id, damage: path });
    }
  }
  return scanned;
};

/**
 * Every workspace this machine holds whose records name its clone. One whose
 * records are damaged is reported and left out: every other one is here.
 */
export const workspaceRefs = async (): Promise<WorkspaceRef[]> =>
  (await scan()).refs;

/**
 * Every workspace this machine holds, by its records: those that name its
 * clone (`refs`), and those whose records are damaged (`unread`), reported. A
 * reading that must know every workspace is whole only with none unread.
 */
export const workspaceRecords = (): Promise<Scan> => scan();

/** A clone's folder name, `<repo>-<id8>` (workspace.ts `createWorkspace`). */
const CLONE_NAME = /-[0-9a-f]{8}$/u;

/**
 * Whether `path` was inside a clone this agent cut in `~/.worktrees` and has
 * removed since, which it does only on the hub's word that the workspace is
 * closed: that folder is not there, the folder it was in is, and no record
 * here names it. A record that can't be read, a disk that isn't mounted, any
 * other failure to look, and any other folder are never one removed.
 */
export const cloneRemoved = async (path: string): Promise<boolean> => {
  const root = join(homedir(), ".worktrees");
  const [name] = relative(root, path).split(sep);
  if (!(name && CLONE_NAME.test(name) && path.startsWith(`${root}${sep}`))) {
    return false;
  }
  const clone = join(root, name);
  const there = await lstat(clone).then(
    () => true,
    (error: unknown) => errnoCode(error) !== "ENOENT"
  );
  if (there || !(await readdir(root).catch(() => undefined))) {
    return false;
  }
  const { refs, unread } = await scan();
  return unread.length === 0 && !refs.some((ref) => ref.path === clone);
};

/** `path` at its real path, links followed; as given when it does not exist. */
const realOf = (path: string): Promise<string> =>
  realpath(path).catch(() => path);

/**
 * Whether `at` is inside a clone cut for workspace `id`: every clone is cut
 * at `~/.worktrees/<repo>-<id8>` (workspace.ts `createWorkspace`).
 */
const insideCloneOf = async (at: string, id: string): Promise<boolean> => {
  const rel = relative(await realOf(join(homedir(), ".worktrees")), at);
  const [top] = rel.split(sep);
  return (
    !rel.startsWith("..") &&
    Boolean(top) &&
    (top ?? "").endsWith(`-${shortId(id)}`)
  );
};

/**
 * Whether workspace `ref` holds the paths under its own: a clone, a folder
 * of its own ({@link ownFolderSync}). A place holds none: it is a person's
 * own folder (core workspace-id.ts `place`), bounded only for a spawn that
 * names it. Nor does a design folder: its stage alone runs there, named by
 * its tree.
 */
const holdsItsPath = (ref: WorkspaceRef): boolean => {
  switch (workspaceIdKindOf(ref.id)) {
    case "clone":
      return ownFolderSync(ref.id, ref.path);
    case "design":
    case "place":
    case undefined:
      return false;
  }
};

/**
 * The workspace whose copy holds `path`, if one does: the copy itself or
 * any directory inside it, both at their real paths, whole path segments
 * only (`/ws/abc` never holds `/ws/abcd`). Of copies inside one another,
 * the deepest. A Linux view of a folder (layer.ts) is no copy of its own:
 * its path is the person's folder, which any number of workspaces and the
 * person's own sessions share, so it holds no path here; nor does a
 * workspace whose layer is gone and whose path is no clone of its own
 * (layer.ts `ownFolderSync`), nor a place.
 *
 * It answers for what stands at `path` now: whose files they are. Where a
 * session works is the hub's word (session.ts `#placeOf`), read here once,
 * as it first starts.
 *
 * A path inside the clone of a workspace whose records are damaged, so that
 * none names its clone, is that workspace's too: the damage is thrown, and
 * what asked does not run there outside its boundary.
 */
export const cloneHolding = async (
  path: string
): Promise<WorkspaceRef | undefined> => {
  const at = await realOf(path);
  const { refs, unread } = await scan();
  const clones = await Promise.all(
    refs
      .filter(holdsItsPath)
      .map(async (ref) => ({ ref, root: await realOf(ref.path) }))
  );
  const held = clones
    .filter(({ root }) => at === root || at.startsWith(`${root}/`))
    .sort((a, b) => b.root.length - a.root.length)[0]?.ref;
  if (held) {
    return held;
  }
  for (const { id, damage } of unread) {
    if (await insideCloneOf(at, id)) {
      throw damage;
    }
  }
};

/** Who made what stands in a folder that sessions write. */
export interface MadeBy {
  /** The workspace whose session did; undefined for one in no workspace, for one that is gone, and where any may write. */
  workspace: WorkspaceRef | undefined;
}

/**
 * WHOSE A FOLDER IS, a session's or the person's: what a session made is never
 * the person's own, wherever it stands. A session's is all that is in a
 * workspace's copy ({@link cloneHolding}), in the scratch folder of a
 * workspace or of a session with none (core paths/roots.ts
 * `workspaceScratchRoot`), whether or not that one still stands, and where
 * every workspace writes (core paths/host-policy.ts `sharedWorkspaceWrites`).
 * Undefined for the person's: everything else, a place among it, whose guard
 * takes away the config of a repository made there (boundary/place-guard.ts).
 *
 * As with a clone, a scratch folder whose workspace's records are damaged
 * throws that damage.
 */
export const madeBy = async (path: string): Promise<MadeBy | undefined> => {
  const workspace = await cloneHolding(path);
  if (workspace) {
    return { workspace };
  }
  const at = await realOf(path);
  const under = async (root: string): Promise<string | undefined> => {
    const real = await realOf(root);
    return at.startsWith(`${real}/`) ? relative(real, at) : undefined;
  };
  const inScratch = await under(workspaceScratchRoot());
  if (inScratch !== undefined) {
    const [name] = inScratch.split(sep);
    const { refs, unread } = await scan();
    const damaged = unread.find(({ id }) => shortId(id) === name);
    if (damaged) {
      throw damaged.damage;
    }
    return { workspace: refs.find(({ id }) => shortId(id) === name) };
  }
  const shared = await Promise.all(sharedWorkspaceWrites().map(under));
  return shared.some((way) => way !== undefined)
    ? { workspace: undefined }
    : undefined;
};

/** The workspace whose session made what stands at `path` ({@link madeBy}): what runs there runs in its boundary. */
export const workspaceHolding = async (
  path: string
): Promise<WorkspaceRef | undefined> => (await madeBy(path))?.workspace;
