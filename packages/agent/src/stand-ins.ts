/**
 * The agent's part in a Linux clone's deny stand-ins. The boundary's srt host
 * makes each clone-side deny path a clone lacks (`cloneDenies` in
 * workspace-policy.ts) a real, valid, empty one before every sandbox
 * (`standIn` in boundary-host.ts), so srt binds it onto itself and leaves no
 * mount point of its own on the host, where a host harness would read it as
 * broken config (OpenCode: ENOTDIR on `.opencode/opencode.json`). This module
 * handles what a sandbox start does not reach:
 *
 * - A running sandbox started before the stand-ins holds srt's own mount
 *   points, empty read-only files, for its whole life. At the agent's start
 *   each one that is a file's stand-in is written in place, its inode kept,
 *   so the sandbox's bind on it, and its deny, stay ({@link rewriteLeftFiles}).
 *   One where a dir stands in cannot become a dir without an unlink, which
 *   would drop that deny: its boundary is replaced once nothing runs in it
 *   ({@link hasLeftDirs}, `restartStubbed` in boundary/), and the new host
 *   makes the dir.
 * - When the workspace closes, each stand-in still exactly as it was made goes
 *   once no mount namespace holds it ({@link removeStandIns}).
 * - The clone's `info/exclude` lists each stand-in that is CawCo's, and only
 *   those ({@link listStandIns}), from CawCo's own record of them, and
 *   lists them again whenever another writer drops the block while the
 *   boundary runs ({@link keepStandInsListed}).
 *
 * A path git tracks is the project's own and is never touched.
 *
 * Stand-ins are made only inside a clone that is there, a repository (the
 * host's `goneReason`, boundary/ensure.ts `placeReady`). A folder at a clone's path
 * whose `.git` is no repository and that holds nothing but what CawCo wrote
 * there (stand-ins as made, mount points a sandbox left, git-lfs's format
 * marker, a project's skills as placed) is a husk: a clone deleted under a
 * running sandbox, or deleted by hand and written into since. Its
 * workspace's archive takes it away whole; anything else in such a folder
 * is saved to a carry first, or keeps it ({@link straysIn}).
 */
import { type Stats, watch } from "node:fs";
import {
  chmod,
  lstat,
  readdir,
  readFile,
  realpath,
  rm,
  rmdir,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";
import { type CloneDeny, cloneDenies } from "@cawco/core/clone-denies";
import { makeFolder } from "@cawco/core/folders";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import { projectClaudeDir } from "@cawco/core/paths/claude";
import { workspaceStateDir } from "@cawco/core/paths/workspace";
import { parseRecord, writeStateFile } from "@cawco/core/state-file";
import type { WorkspaceRef } from "@cawco/core/workspace/controls";
import { workspaceIdKindOf } from "@cawco/core/workspace-id";
import { HELD_INSTRUCTIONS } from "@cawco/core/workspace-judge";
import { instructionHolds } from "@cawco/core/workspace-policy";
import { Effect, Fiber } from "effect";
import { z } from "zod";
import { excludeStandIns, gitIn, infoExcludeOf } from "./checkout-exclude";
import { runFork } from "./daemon-runtime";
import { isGitDir } from "./git-dir";
import { mountedAnywhere } from "./mount-table";

/**
 * A mount point a sandbox left on the host, as the host tests it
 * (boundary-host.ts `leftMountPoint`): an empty regular file with no write
 * bits and one link, as bwrap makes one for an absent path
 * (`ensure_file(dest, 0444)`), and srt too where it makes it itself
 * (`makeableMountPoint`, `openSync(entry, 'wx', 0o444)` at 0.0.84).
 */
const isMountPoint = (found: Stats): boolean =>
  found.isFile() &&
  found.size === 0 &&
  // biome-ignore lint/suspicious/noBitwiseOperators: a file mode's write bits, none on a mount point bwrap left
  (found.mode & 0o222) === 0 &&
  found.nlink === 1;

/** Whether a mount point a sandbox left is where a stand-in goes. An instruction file it holds is the person's or the project's, an empty one too. */
const leftMountPoint = ({ found, held }: Pick<Found, "found" | "held">) =>
  !held && isMountPoint(found);

/** A path CawCo stands in for at a clone; `held`, one of a harness's instruction files, held where one of its sessions ran (core workspace-policy.ts `heldDenies`). */
interface StandIn extends CloneDeny {
  readonly held?: true;
}

/** Every path CawCo may stand in for at `clone`'s root: its deny paths that have a stand-in, and the instruction files it holds, each an empty dir there. */
const standInsAt = (clone: string): StandIn[] => [
  ...cloneDenies(clone).filter(({ empty }) => empty.kind !== "none"),
  ...HELD_INSTRUCTIONS.map((name) => ({
    path: join(clone, name),
    empty: { kind: "dir", readOnly: true } as const,
    held: true as const,
  })),
];

const statOf = (path: string): Promise<Stats | undefined> =>
  lstat(path).catch(() => undefined);

interface Found extends StandIn {
  readonly found: Stats;
}

interface Untracked extends StandIn {
  readonly found?: Stats;
}

/** The clone's deny paths with a stand-in that are there now and git does not track. */
const presentIn = async (path: string): Promise<Found[]> =>
  (await untrackedIn(path)).entries.filter(
    (one): one is Found => one.found !== undefined
  );

/** The clone's real path, and its deny paths with a stand-in that git does not track, each with what is there now. */
const untrackedIn = async (
  path: string
): Promise<{ readonly clone: string; readonly entries: Untracked[] }> => {
  const clone = await realpath(path);
  const denies = standInsAt(clone);
  const listed = await gitIn(clone, [
    "ls-files",
    "-z",
    "--",
    ...denies.map((deny) => relative(clone, deny.path)),
  ]);
  // A plain folder (a place before it is a repository) tracks
  // nothing; a repository git cannot read is refused.
  const repository = await statOf(join(clone, ".git"));
  if (listed === undefined && repository) {
    throw new Error(`${clone}: git could not say which deny paths it tracks`);
  }
  const tracked = (listed ?? "")
    .split("\0")
    .filter(Boolean)
    .map((file) => `${clone}/${file}`);
  const entries = await Promise.all(
    denies
      .filter(
        (deny) =>
          !tracked.some(
            (file) => file === deny.path || file.startsWith(`${deny.path}/`)
          )
      )
      .map(async (deny) => ({ ...deny, found: await statOf(deny.path) }))
  );
  return { clone, entries };
};

/**
 * Writes each file's stand-in into the mount point a sandbox left at its
 * path, in place, so a sandbox still holding it keeps its bind. Answers
 * whether a mount point is left where a dir stands in.
 */
export const rewriteLeftFiles = async (ref: WorkspaceRef): Promise<boolean> => {
  let dirs = false;
  for (const one of await presentIn(ref.path)) {
    const { empty, path } = one;
    if (!leftMountPoint(one)) {
      continue;
    }
    if (empty.kind === "file") {
      await chmod(path, 0o644);
      // In place, never renamed over: this inode is the mount point a
      // sandbox left, and a rename would put another file where it is.
      await writeFile(path, empty.text, { flag: "r+" });
      if (empty.readOnly) {
        await chmod(path, 0o444);
      }
    } else {
      dirs = true;
    }
  }
  return dirs;
};

/** Whether a sandbox left a mount point, a file, where a dir stands in. */
export const hasLeftDirs = async (clone: string): Promise<boolean> =>
  (await presentIn(clone)).some(
    (one) => one.empty.kind === "dir" && leftMountPoint(one)
  );

/** Whether `found` at `path` is exactly its stand-in: the file's text, or an empty dir. */
const asMade = async ({ path, empty, found }: Found): Promise<boolean> => {
  if (empty.kind === "dir") {
    return (
      found.isDirectory() &&
      (await readdir(path).catch(() => ["?"])).length === 0
    );
  }
  return (
    empty.kind === "file" &&
    found.isFile() &&
    (await readFile(path, "utf8").catch(() => undefined)) === empty.text
  );
};

/**
 * The stand-ins CawCo last listed for workspace `id`, relative to its clone:
 * the record in its state dir, which nothing inside the boundary writes and
 * no other tool knows of. It, never the clone's `info/exclude`, says what is
 * listed: any tool rewrites that file.
 */
const listedFileOf = (id: string): string =>
  join(workspaceStateDir(id), "stand-ins.json");

/** What {@link listedFileOf} holds: none listed when there is no record. */
const listedOf = async (id: string): Promise<string[]> => {
  const text = await readFile(listedFileOf(id), "utf8").catch(() => undefined);
  return text === undefined
    ? []
    : parseRecord(listedFileOf(id), text, z.array(z.string()));
};

/** Each workspace's listing under way ({@link listStandIns}), by its id: one at a time. */
const listings = makeKeyedLock<string>();

/**
 * Lists the stand-ins in the clone that are CawCo's, each by its own anchored
 * line in CawCo's block of the clone's `info/exclude` (`excludeStandIns`), so
 * git never sees them, and a user's own untracked `.vscode` or `.mcp.json`
 * is never hidden. A deny path at the clone's root that git does not track is
 * CawCo's when it is missing and `willStandIn` (the boundary's host makes it
 * before the sandbox starts: Linux), a mount point a sandbox left, already
 * listed (a harness may have written it since: {@link listedOf}), or its
 * stand-in as made ({@link asMade}); else it is someone else's. An
 * instruction file CawCo holds is its own only while its stand-in is there,
 * or is about to be where the workspace holds it: written since, it is work
 * git must show. The clone's
 * `.git` dir is no part of its status. One listing of a workspace runs at a
 * time, each after the one before.
 */
export const listStandIns = (
  ref: WorkspaceRef,
  willStandIn: boolean
): Promise<void> => listings.run(ref.id, () => listNow(ref, willStandIn));

const listNow = async (
  ref: WorkspaceRef,
  willStandIn: boolean
): Promise<void> => {
  const { clone, entries } = await untrackedIn(ref.path);
  // A plain folder (a place before it is a repository) has
  // no status to keep them out of.
  if (!(await statOf(join(clone, ".git")))) {
    return;
  }
  const before = await listedOf(ref.id);
  const holds = (await instructionHolds(ref.id)).length > 0;
  const listed = new Set(before);
  const own: string[] = [];
  for (const one of entries) {
    const name = relative(clone, one.path);
    if (name.startsWith(".git/")) {
      continue;
    }
    const { found } = one;
    const ours = found
      ? (listed.has(name) && !one.held) ||
        leftMountPoint({ ...one, found }) ||
        (await asMade({ ...one, found }))
      : willStandIn && (holds || !one.held);
    if (ours) {
      own.push(name);
    }
  }
  if (!Bun.deepEquals(own, before)) {
    await writeStateFile(listedFileOf(ref.id), JSON.stringify(own));
  }
  await excludeStandIns(clone, own);
};

/** How long after the last change to a clone's `info/exclude` its stand-ins are listed again ({@link keepStandInsListed}): past a writer's own truncate and write. */
const EXCLUDE_SETTLE_MS = 200;

/**
 * Keeps CawCo's block in the `info/exclude` of workspace `ref`'s clone for as
 * long as its boundary runs: every change to that file (a tool in the
 * session rewriting it, an agent's own edit) lists its stand-ins again once
 * the change settles, from CawCo's own record ({@link listedOf}). The block
 * written back changes the file once more, and that listing finds nothing to
 * write. Answers what stops it.
 */
export const keepStandInsListed = async (
  ref: WorkspaceRef
): Promise<() => void> => {
  const exclude = await infoExcludeOf(ref.path);
  if (!exclude) {
    return () => undefined;
  }
  const dir = dirname(exclude);
  await makeFolder(dir);
  // The listing again once the changes have settled: each change starts the
  // wait over, the listing it ends starts let go, what fails said.
  let settle: Fiber.Fiber<void> | undefined;
  const settleUndone = (): void => {
    if (settle) {
      runFork(Fiber.interrupt(settle));
    }
  };
  const relist = (): void => {
    settleUndone();
    settle = runFork(
      Effect.promise(() =>
        listStandIns(ref, false).catch((error: unknown) => {
          console.warn(
            `[workspace] ${ref.id}: its clone's stand-ins could not be listed again in its info/exclude: ${error instanceof Error ? error.message : String(error)}`
          );
        })
      ).pipe(Effect.delay(EXCLUDE_SETTLE_MS))
    );
  };
  const watcher = watch(dir, (_event, name) => {
    if (name === null || name === basename(exclude)) {
      relist();
    }
  }).on("error", (error) => {
    console.warn(
      `[workspace] ${ref.id}: ${dir} could not be watched for its stand-ins: ${error.message}`
    );
  });
  relist();
  return () => {
    settleUndone();
    watcher.close();
  };
};

/**
 * Whether the folder at `path` is there with a `.git` that is neither a
 * repository by git's test (`isGitDir`) nor an older workspace's worktree
 * file (made a clone as its boundary starts): no git clone any more.
 */
export const noRepositoryAt = async (path: string): Promise<boolean> => {
  if (!(await statOf(path))?.isDirectory()) {
    return false;
  }
  const dotGit = join(path, ".git");
  return !((await statOf(dotGit))?.isFile() || (await isGitDir(dotGit)));
};

/**
 * The `.git/config` the boundary's host leaves when the clone is deleted as
 * it writes git-lfs's format marker (boundary-host.ts `markLfs`): `git config
 * --file` makes the file it names, holding that one stanza.
 */
const LFS_MARKER = "[lfs]\n\trepositoryformatversion = 0\n";

/** Whether `found` at `path` is the {@link LFS_MARKER} config and nothing else. */
const lfsMarker = async (path: string, found: Stats): Promise<boolean> =>
  path.endsWith("/.git/config") &&
  found.isFile() &&
  (await readFile(path, "utf8").catch(() => undefined)) === LFS_MARKER;

/**
 * The entries in a folder with no repository ({@link noRepositoryAt}) that
 * are not CawCo's, down its tree, each by its path in the folder: every one
 * but a deny path's stand-in as made ({@link asMade}), a mount point a
 * sandbox left there, the `.git/config` of git-lfs's marker alone
 * ({@link LFS_MARKER}), a project's skill or memory document exactly as CawCo placed it
 * (`placed`, the paths fleet.ts `placedAsMade` answers for the folder),
 * and a dir above any of those (`.git`, `.claude`, the project skills)
 * holding only them. A husk
 * has none: nothing of anyone's is lost when it goes.
 */
export const straysIn = async (
  path: string,
  placed: readonly string[]
): Promise<string[]> => {
  const { folder, walk } = await strayReader(path, placed);
  return await walk(folder);
};

/**
 * Of `entries`, paths relative to the folder at `path`, those not CawCo's by
 * {@link straysIn}'s rule, each a dir walked when it holds something of
 * CawCo's: what of an interrupted cut's folder git does not track and CawCo
 * did not write (workspace.ts `ownCutProblem`).
 */
export const straysAmong = async (
  path: string,
  placed: readonly string[],
  entries: readonly string[]
): Promise<string[]> => {
  const { folder, strayOf } = await strayReader(path, placed);
  const strays: string[] = [];
  for (const entry of entries) {
    strays.push(...(await strayOf(join(folder, entry))));
  }
  return strays;
};

/** {@link straysIn}'s reading of the folder at `path`: an entry's strays, and a dir's. */
const strayReader = async (path: string, placed: readonly string[]) => {
  const folder = await realpath(path);
  const denies: StandIn[] = [
    ...cloneDenies(folder).filter(({ empty }) => empty.kind === "none"),
    ...standInsAt(folder),
  ];
  const known = [...denies.map((one) => one.path), ...placed];
  const strayOf = async (entry: string): Promise<string[]> => {
    const found = await statOf(entry);
    const deny = denies.find((one) => one.path === entry);
    if (!found || placed.includes(entry)) {
      return [];
    }
    // A dir above something CawCo's, a deny dir among them (the project
    // skills, holding the skills the fleet placed): walked.
    const holds =
      found.isDirectory() && known.some((one) => one.startsWith(`${entry}/`));
    if (deny && !holds) {
      const ours =
        leftMountPoint({ ...deny, found }) ||
        (await asMade({ ...deny, found })) ||
        (await lfsMarker(entry, found));
      return ours ? [] : [relative(folder, entry)];
    }
    return holds ? await walk(entry) : [relative(folder, entry)];
  };
  const walk = async (dir: string): Promise<string[]> => {
    const strays: string[] = [];
    for (const name of await readdir(dir)) {
      strays.push(...(await strayOf(join(dir, name))));
    }
    return strays;
  };
  return { folder, strayOf, walk };
};

/**
 * Takes away each stand-in in the clone that is still exactly as it was made,
 * and each mount point a sandbox left, then the project's Claude Code dir if
 * that leaves it empty; the exclude lines of those gone go with them. Run
 * once the workspace's sandboxes are gone; one that any mount namespace still
 * holds stays all the same ({@link mountedAnywhere}), and so does one a host
 * tool has written since, listed.
 */
export const removeStandIns = async (ref: WorkspaceRef): Promise<void> => {
  // A place, a person's own folder, has no stand-ins: an empty dir or file at
  // a deny path there is theirs; nor has a design folder, which keeps no
  // clone denies (core workspace-policy.ts `workspaceDenies`). Gone, or a delegate's clone that is no git
  // clone any more: a husk goes whole with its workspace's archive
  // (workspace.ts `closeClone`), and any other such folder is kept.
  if (
    workspaceIdKindOf(ref.id) !== "clone" ||
    !(await statOf(ref.path)) ||
    (await noRepositoryAt(ref.path))
  ) {
    return;
  }
  for (const one of await presentIn(ref.path)) {
    const goes =
      !mountedAnywhere(one.path) &&
      (leftMountPoint(one) || (await asMade(one)));
    if (goes) {
      await (one.found.isDirectory() ? rmdir(one.path) : rm(one.path));
    }
  }
  const claude = projectClaudeDir(await realpath(ref.path));
  if (
    (await statOf(claude))?.isDirectory() &&
    (await readdir(claude)).length === 0 &&
    !mountedAnywhere(claude)
  ) {
    await rmdir(claude);
  }
  await listStandIns(ref, false);
};
