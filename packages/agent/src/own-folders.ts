/**
 * The folder of its own each session with no work item runs in when it is
 * started in a git repository: a detached worktree of that repository at
 * `~/.worktrees/<repo>-<id8>`, cut at the remote's default branch as the
 * remote has it at that moment. The person's checkout is read and never
 * worked in: one working copy has one writer, and a checkout nobody updates
 * holds old code (ours stood 3,135 commits behind, with some 2,000 files of
 * several sessions mixed in it, 2026-12-22).
 *
 * A folder is cut once, for the start that begins the session's conversation
 * (core `SpawnPayload.ownFolder`, which the hub alone sets), and is the
 * session's for its life: its record here and on its hub row
 * (`ScratchWorktree`) bring every later launch back to it. CawCo changes no
 * file in it from then on; the session takes the remote's newest itself, as
 * its opening tells it to (core injected.ts `ownFolderLine`).
 *
 * It takes disk only while it is used or holds something that would be lost
 * with it. At rest, with every entry in it accounted for (folder-inventory.ts),
 * it is retired ({@link OwnFolders.retire}, asked by the hub's
 * own-folder-settle.ts): taken apart (own-folder-removal.ts), what no
 * repository and no tool brings back kept beside its record (kept-files.ts,
 * own-folder-git.ts), and the commit it stood on written there, where the
 * next launch cuts it again at the same path before its harness starts, so
 * the conversation a harness keeps by folder still matches. An entry nobody
 * can account for, or a read that fails, keeps the folder. One with its
 * dependencies installed takes 515 MB of its own, its history and packages
 * shared with its repository and the package stores, and 153 sessions of the
 * owner's were started in 30 days (2026-12-23). Every step on one folder is taken in its turn, so a
 * launch meets it whole or gone, never half removed.
 *
 * A folder its repository's commit does not hold (one git ignores, or that
 * was never committed) is worked in as it is: a copy would lack it.
 *
 * A delegate's clone is another thing (workspace.ts), and so is whether a
 * session is throwaway (spin-offs.ts).
 */

import { chmod, realpath, rename } from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";
import { unlessGone } from "@cawco/core/absent";
import { readTrial } from "@cawco/core/binary-installation";
import { cgroupOf } from "@cawco/core/child-tree";
import { folderBytes } from "@cawco/core/folder-bytes";
import { makeFolder } from "@cawco/core/folders";
import { COMMON_ASKED, gitPathOf } from "@cawco/core/git-paths";
import type { FolderBack, FolderCut } from "@cawco/core/injected";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import { cawcoDataDir, cawcoHomeDir } from "@cawco/core/paths/roots";
import { workspaceCarriesDir } from "@cawco/core/paths/workspace";
import type { ScratchWorktree } from "@cawco/core/protocol";
import type { SpinOffHeld } from "@cawco/core/session/controls";
import { hostEnvironment } from "@cawco/core/session-env";
import { shortId } from "@cawco/core/short-id";
import { carryWords } from "@cawco/core/words/carry";
import type { SecretLeft } from "@cawco/core/words/secret-files";
import { spawnWords } from "@cawco/core/words/spawn";
import { heldWords, holdingWords } from "@cawco/core/words/workspace-holding";
import type {
  FolderStood,
  OwnFolderPointed,
  OwnFolderRetire,
  OwnFolderRetired,
  WorkspaceHolding,
} from "@cawco/core/workspace/controls";
import { Latch } from "effect";
import {
  type Bytes,
  bytesOf,
  dropFolders,
  filesUnder,
  openToOwner,
  pathIn,
  shown,
  statAt,
} from "./byte-names";
import { REFLOG_BUNDLE } from "./carry";
import { HISTORY } from "./clone-history";
import { runPromise } from "./daemon-runtime";
import { bytesOnDisk, roomSaid, saysNoRoom } from "./disk-full";
import { placedAsMade } from "./fleet";
import { dropPlaceSet } from "./fleet-place-set";
import {
  closedIn,
  type FolderInventory,
  filesAlone,
  folderModeAt,
  holdingOf,
  holdsNothing,
  inventoryOf,
  marksUnder,
  mountsIn,
  type PlacedThere,
  sameMarks,
  sameSeen,
  stillAs,
  type WorktreeAt,
  worktreeAt,
} from "./folder-inventory";
import { type Marks, putMarks } from "./folder-marks";
import { programNamed, programsAt } from "./folder-use";
import type { FrameSink } from "./frame-sink";
import { expandHome } from "./fs";
import { hubGitEnv, isHubRemote } from "./git/hub-remote";
import { checkoutPins, LFS_FILTERS } from "./git/lfs";
import { fetchDefaultBranch, type Git, gitLive, hostGit } from "./git/run";
import { configEnv, useHubCredentialHelper } from "./git-credential";
import { declaredLfs, marksLfs, outsideLfs } from "./host-lfs";
import { fillFromFolder } from "./host-store-fill";
import { isDirectory } from "./is-directory";
import {
  dropKept,
  keepsOnOneDisk,
  keptDirOf,
  keptOf,
  type LeftNoted,
  putBack,
} from "./kept-files";
import { gaugeTables } from "./memory";
import {
  bundleIsAlone,
  carriedCommitBytes,
  dropEntry,
  dropGitKept,
  gitKeptOf,
  keepGit,
  namesAlone,
  putGitBack,
  putHistoryCommits,
} from "./own-folder-git";
import {
  clearLeftCut,
  cuttingOf,
  isWholeCut,
  type Noted,
  namesRepository,
  placeCut,
  setAside,
  takePath,
} from "./own-folder-path";
import {
  changeFoldersAt,
  clearedAt,
  dropCleared,
  foldersAt,
  forgetFoldersAt,
  keepCleared,
  keepOwnFolder,
  type OwnFolder,
  ownFolders,
  readOwnFolder,
} from "./own-folder-records";
import {
  asideOf,
  emptyTrash,
  goingToTrash,
  leave,
  leavingOf,
  leftGoing,
  listLeaving,
  standsAside,
  trashOf,
} from "./own-folder-removal";
import { within } from "./remove-folder";
import { removeTree } from "./remove-tree";
import { repoTop } from "./repo-top";
import {
  deletedSecrets,
  OWN,
  type Placed,
  placedAsIn,
  placeSecrets,
  sourcesOfCut,
  stillPlaced,
  withOwnSecrets,
} from "./secret-files";
import {
  containersMounting,
  type MountingContainer,
} from "./session-containers";
import { errorText, warn } from "./session-log";
import {
  copyAway,
  folderGone,
  refuseAwayAt,
  refuseFolderAway,
} from "./start-folder";
import { inSource } from "./workspace";
import { cloneHolding } from "./workspace-records";
import {
  carriedFolder,
  carryAlone,
  carryCommits,
  carryEntry,
  carryKept,
  carryWorktree,
  layCarried,
  layUnsaved,
} from "./worktree-carry";

/** A linked worktree pointed at its repository again at `path`, both having moved or either. */
const repairWorktree = async (root: string, path: string): Promise<void> => {
  const ran = await hostGit(root, ["worktree", "repair", path]);
  if (ran.exitCode !== 0) {
    throw new Error(
      `git worktree repair ${path} failed in ${root}: ${ran.stderr.toString().trim()}`
    );
  }
};

/** Commit `rev` of `dir`, with its date. */
const commitAt = async (
  git: Git,
  dir: string,
  rev: string
): Promise<{ commit: string; date: string }> => {
  const [commit = "", date = ""] = (
    await git(dir, "show", "--no-patch", "--format=%H %cI", `${rev}^{commit}`)
  ).split(" ");
  return { commit, date };
};

/** The remote's default branch as `root` last fetched it: the one `origin/HEAD` names, else the first of the usual names it has. */
const lastFetched = async (
  git: Git,
  root: string
): Promise<string | undefined> => {
  const named = await git(
    root,
    "symbolic-ref",
    "--quiet",
    "--short",
    "refs/remotes/origin/HEAD"
  ).catch(() => "");
  for (const branch of [named.slice("origin/".length), "main", "master"]) {
    const stands =
      branch !== "" &&
      (await git(
        root,
        "rev-parse",
        "--verify",
        "--quiet",
        `refs/remotes/origin/${branch}^{commit}`
      ).then(Boolean, () => false));
    if (stands) {
      return branch;
    }
  }
};

/** Where a new folder of `root` starts, and the git its unsaved changes are laid with. */
interface Start {
  cut: Omit<FolderCut, "cwd"> & { at: NonNullable<FolderCut["at"]> };
  git: Git;
}

/** The checkout a folder is cut at the commit of: a fork's origin's folder, or one just copied here, whose unsaved work goes along. */
interface CutAt {
  at: { commit: string; date: string };
  from: string;
  unsaved: boolean;
}

/** `root`'s own `origin`, when it has one, and the git its commits are fetched and a folder's kept changes laid with: outside the hub it has the large files `root` has here, and reaches no server for one (git/lfs.ts `checkoutPins`). */
const gitOf = async (
  root: string
): Promise<{ git: Git; origin: string | undefined }> => {
  const plain = gitLive();
  const origin = await plain(root, "remote", "get-url", "origin").catch(
    () => undefined
  );
  if (!(origin && isHubRemote(origin))) {
    return {
      git: gitLive({ ...hostEnvironment(), ...configEnv(checkoutPins(root)) }),
      origin,
    };
  }
  // The session's own fetch and push reach the hub with this machine's credential.
  useHubCredentialHelper(root);
  return { git: gitLive(hubGitEnv(origin, LFS_FILTERS)), origin };
};

/** The endpoint of large files that the person's own git config names for `root` (git-lfs-config(5) `lfs.url`, `remote.<name>.lfsurl`). */
const namedLfs = async (root: string): Promise<string | undefined> => {
  const plain = gitLive();
  for (const key of ["lfs.url", "remote.origin.lfsurl"]) {
    const named = await plain(root, "config", "--get", key).catch(() => "");
    if (named) {
      return named;
    }
  }
};

/** The git that checks out `commit` of `root`, its large files from its own endpoint alone (host-lfs.ts `outsideLfs`), a hub origin's from the hub. */
const checkoutGit = async (
  root: string,
  commit: string,
  projectId: string | undefined
): Promise<Git> => {
  const { git, origin } = await gitOf(root);
  if ((origin && isHubRemote(origin)) || !(await marksLfs(git, root, commit))) {
    return git;
  }
  const { pins } = await outsideLfs({
    clone: root,
    declared: await declaredLfs(projectId),
    named: await namedLfs(root),
    origin,
    projectId,
    // The new folder's own: git has set its HEAD before it writes a file.
    reads: [commit],
  });
  return gitLive({ ...hostEnvironment(), ...configEnv(pins) });
};

/** The commit `from`'s checkout is on, when `root`'s repository has it; undefined when it is no checkout of it now. */
const commitOf = async (
  git: Git,
  root: string,
  from: string
): Promise<{ commit: string; date: string } | undefined> => {
  try {
    const at = await commitAt(git, from, "HEAD");
    await git(root, "cat-file", "-e", at.commit);
    return at;
  } catch (error) {
    warn(
      `a folder is cut from the default branch: ${from} is on no commit of ${root}: ${errorText(error)}`
    );
  }
};

/**
 * Where a folder cut from `root` now starts: at the commit of the checkout
 * it is cut `like`; else the remote's default branch, fetched now, never a
 * remote-tracking ref nobody fetched or the checkout's own HEAD. A remote
 * that cannot be reached leaves the branch as last fetched (`stale`). A
 * repository with no remote, or none ever fetched, starts from its own HEAD.
 */
const startOf = async (
  root: string,
  like: CutAt | undefined
): Promise<Start> => {
  const plain = gitLive();
  const { git, origin } = await gitOf(root);
  if (like) {
    const base = origin ? await lastFetched(plain, root) : undefined;
    return {
      cut: {
        at: like.at,
        ...(like.unsaved ? { unsaved: true as const } : { forkOf: like.from }),
        ...(base ? { base } : {}),
      },
      git,
    };
  }
  if (!origin) {
    return { cut: { at: await commitAt(plain, root, "HEAD") }, git };
  }
  const fetched = await fetchDefaultBranch(root, git).catch(
    (error: unknown) => {
      warn(
        `${root}: origin's default branch was not fetched, so a session's folder is cut from what was last fetched: ${errorText(error)}`
      );
    }
  );
  const base = fetched ?? (await lastFetched(plain, root));
  return {
    cut: {
      at: await commitAt(
        plain,
        root,
        base ? `refs/remotes/origin/${base}` : "HEAD"
      ),
      ...(base ? { base } : {}),
      ...(fetched ? {} : { stale: true as const }),
    },
    git,
  };
};

/** Whether `commit` of `root` holds the folder `inside` (from its top): a listing with nothing in it says no, and a read git could not make fails the start. */
const holdsFolder = async (
  git: Git,
  root: string,
  commit: string,
  inside: string
): Promise<boolean> => {
  const [, type] = (
    await git(root, "ls-tree", "--full-tree", commit, "--", inside)
  ).split(" ");
  return type === "tree";
};

/** Whether `root` has `commit`, fetched from its `origin` by its id when it lacks it. */
const commitHere = async (root: string, commit: string): Promise<boolean> => {
  const plain = gitLive();
  const has = (): Promise<boolean> =>
    plain(root, "cat-file", "-e", `${commit}^{commit}`).then(
      () => true,
      () => false
    );
  if (await has()) {
    return true;
  }
  const { git, origin } = await gitOf(root);
  if (!origin) {
    return false;
  }
  await git(root, "fetch", "--quiet", "--no-tags", "origin", commit).catch(
    (error: unknown) => {
      if (saysNoRoom(error)) {
        throw error;
      }
      warn(
        `${root}: ${commit} was not fetched from origin: ${errorText(error)}`
      );
    }
  );
  return await has();
};

/** The git directory of the repository `root` is a checkout of. */
const commonOf = (git: Git, root: string): Promise<string> =>
  git(root, ...COMMON_ASKED).then(gitPathOf);

/** The bytes a checkout of `commit` of `root` takes on disk. */
const checkoutBytes = async (root: string, commit: string): Promise<number> => {
  const sizes = await gitLive()(
    root,
    "ls-tree",
    "-r",
    "--full-tree",
    "--format=%(objectsize)",
    commit
  );
  // A submodule's is "-", and its folder is empty.
  return bytesOnDisk(sizes.split("\n").map((size) => Number(size) || 0));
};

/** `add`, git's checkout of `commit` of `root`, project `projectId`'s, at `path`, with the git it is given ({@link checkoutGit}); a disk too full for it said (disk-full.ts). */
const checkedOut = async (
  {
    commit,
    path,
    projectId,
    root,
  }: {
    commit: string;
    path: string;
    projectId: string | undefined;
    root: string;
  },
  add: (git: Git) => Promise<string>
): Promise<void> => {
  const git = await checkoutGit(root, commit, projectId);
  await roomSaid(
    {
      act: "made",
      need: () => checkoutBytes(root, commit),
      path,
      places: [path],
    },
    () => add(git)
  );
};

/** {@link commonOf}; undefined when `root` is gone. */
const commonIfAny = async (root: string): Promise<string | undefined> =>
  (await repositoryStands(root)) ? await commonOf(gitLive(), root) : undefined;

/** Every worktree git lists of `root`, each by its attributes (git-worktree(1) `list --porcelain`): NUL after each, since a path may hold a line break. */
const worktreesOf = async (git: Git, root: string): Promise<string[][]> =>
  (await git(root, "worktree", "list", "--porcelain", "-z"))
    .split("\0\0")
    .map((one) => one.split("\0"));

/** What git lists of a worktree of `root` at `path`; undefined when it lists none. */
const listedAt = async (
  git: Git,
  root: string,
  path: string
): Promise<string[] | undefined> =>
  (await worktreesOf(git, root)).find((one) =>
    one.includes(`worktree ${path}`)
  );

/** Whether anything stands at `path`: a disk that cannot be read is no answer, and throws. */
const stands = async (path: string): Promise<boolean> =>
  (await statAt(bytesOf(path))) !== undefined;

/**
 * The worktree of `root` cut at `path` a moment ago, which no session ever
 * ran in, gone with its files.
 */
const dropCut = (git: Git, root: string, path: string): Promise<string> =>
  git(root, "worktree", "remove", "--force", "--force", path);

/** Whether the repository whose checkout is at `root` is there: a folder of its name without one is not it. */
const repositoryStands = (root: string): Promise<boolean> =>
  stands(join(root, ".git"));

/** Whether a linked worktree stands at `path`, its `.git` the file git wrote there: a folder without one is what was written there since it went. */
const isWorktree = async (path: string): Promise<boolean> =>
  (await statAt(bytesOf(join(path, ".git"))))?.isFile() ?? false;

/**
 * The project's rows in the folder at `real`, a real path, each still as it
 * was placed (fleet.ts `placedAsMade`), by its path there. A skill is a link
 * into a tree of its files, and one whose tree has anything else in it (a
 * note the session added) is the session's with all of that tree: placed
 * again without it, the tree would be swapped for one that lacks the note.
 */
const placedRows = async (real: string): Promise<Set<Bytes>> => {
  const made = new Set(await placedAsMade(real));
  const theirs = new Set<string>();
  for (const row of made) {
    if (!(await statAt(bytesOf(row)))?.isSymbolicLink()) {
      continue;
    }
    const tree = await realpath(row);
    const files = (await filesUnder(bytesOf(tree))).map((file) =>
      join(tree, shown(file))
    );
    if (files.some((file) => !made.has(file))) {
      for (const one of [row, ...files]) {
        theirs.add(one);
      }
    }
  }
  return new Set(
    [...made].flatMap((row) =>
      within(row, real) && !theirs.has(row)
        ? [bytesOf(relative(real, row))]
        : []
    )
  );
};

/** A session's end: which one, and the processes that end with it ({@link OwnFoldersHost.endsWith}). */
interface Ending {
  instanceId: string;
  pids: ReadonlySet<number>;
}

/** Whether process `pid` runs in one of `containers`, whose cgroup every runtime names by its id. */
const runsIn = async (
  pid: number,
  containers: readonly MountingContainer[]
): Promise<boolean> => {
  if (containers.length === 0) {
    return false;
  }
  const cgroup = await cgroupOf(pid);
  return containers.some(({ id }) => cgroup?.includes(id));
};

/** What works in the folder at `path`, each as a person is told of it: this user's programs, and any container that has it mounted; past what goes with the session `ending`, its containers too (session-containers.ts `finishEnding`). */
const usersOf = async (path: string, ending?: Ending): Promise<string[]> => {
  const real = await realpath(path);
  const programs = await programsAt(real);
  const containers = await containersMounting(real);
  const stopping = containers.filter(
    ({ session }) => ending && session === ending.instanceId
  );
  const staying: string[] = [];
  for (const program of programs) {
    if (!(
      ending?.pids.has(program.pid) || (await runsIn(program.pid, stopping))
    )) {
      staying.push(programNamed(program));
    }
  }
  return [
    ...staying,
    ...containers
      .filter((container) => !stopping.includes(container))
      .map(({ name }) => name),
  ];
};

/**
 * git's own watcher of the worktree at `at`, which it leaves running once
 * `core.fsmonitor` is on, ended: nothing ends it when the folder goes. The
 * next git command in a folder that stays starts another.
 */
const endWatcher = async ({ dir, gitDir }: WorktreeAt): Promise<void> => {
  if (await stands(join(gitDir, "fsmonitor--daemon.ipc"))) {
    // It fails when the watcher has ended already.
    await hostGit(dir, ["fsmonitor--daemon", "stop"]);
  }
};

/** What CawCo put in the folder at `path` that is still as it was put there: its project's rows, and of the secret files `placed` those the checkout at `root` still has. */
const placedThere = async (
  path: string,
  root: string,
  placed: Placed | undefined
): Promise<PlacedThere> => {
  const rows = await placedRows(await realpath(path));
  // With the checkout gone, no secret file is anywhere else.
  const secrets = (await repositoryStands(root))
    ? await stillPlaced(root, path, placed ?? (await placedAsIn(root, path)))
    : [];
  return { rows, secrets: new Set(secrets.map(bytesOf)) };
};

/** What the worktree at `path`, which no record here says of, holds that would be lost with it, in words; undefined when nothing would. */
const unrecordedWork = async (
  path: string,
  root: string
): Promise<string | undefined> => {
  const inventory = await inventoryOf(
    await worktreeAt(path),
    await placedThere(path, root, undefined)
  );
  return holdsNothing(inventory) && inventory.kept.length === 0
    ? undefined
    : holdingWords(holdingOf(inventory, 0, inventory.kept));
};

/** How git lists a worktree it is still making: it holds the lock until the checkout is whole (builtin/worktree.c `add_worktree`). */
const UNMADE = "locked initializing";

/**
 * What git still lists of a worktree of `root` at `path` cleared for a new
 * one: a cut that was cut short (this agent ended before its record was
 * written, so no session ever ran there), or a folder that is gone. A whole
 * one that holds anything is nobody's to remove, and refuses the cut. Of one
 * removed by hand, what git kept for it alone is saved to a carry, which is
 * answered, unless its own removal `kept` that already.
 */
const clearListed = async (
  git: Git,
  root: string,
  path: string,
  { kept }: { kept: boolean }
): Promise<string | undefined> => {
  if (!(await stands(path))) {
    const common = await commonOf(git, root);
    const saved = kept ? undefined : await carryEntry(path, common);
    await dropEntry(common, path);
    return saved;
  }
  const listed = await listedAt(git, root, path);
  if (!listed) {
    return;
  }
  const held = listed.includes(UNMADE)
    ? undefined
    : await unrecordedWork(path, root);
  if (held) {
    throw new Error(
      `${path} is a worktree CawCo has no record of, and it holds ${held}, so no session was started over it.`
    );
  }
  await dropCut(git, root, path);
};

/** Where a folder read as `inventory` stands: what a cut again starts from, with the folders that go (`ignored`) and what is kept (`kept`). */
const stoodOf = ({
  branch,
  commit,
  kept,
  remade,
}: FolderInventory): FolderStood => ({
  commit,
  ...(branch ? { branch } : {}),
  ...(remade.length > 0 ? { ignored: remade.map(shown) } : {}),
  ...(kept.length > 0 ? { kept: kept.map(shown) } : {}),
});

/** Whether git can read nothing of the worktree at `path`, as the part of its repository it was is gone, its repository with it or by itself. */
const isUnread = async (path: string): Promise<boolean> => {
  const read = await hostGit(path, ["rev-parse", "--git-dir"]);
  return read.exitCode !== 0 && !(await namesRepository(path));
};

/** What a carry of a folder read as `inventory` copies of its files as they are. */
const copiedOf = ({ apart, kept }: FolderInventory): Bytes[] => [
  ...kept,
  ...apart.flatMap((one) => (one.from === "folder" ? [one.path] : [])),
];

/** A standing folder as it was accounted for (`inventory`), with what it was read by. */
interface FolderRead {
  at: WorktreeAt;
  inventory: FolderInventory;
  placed: PlacedThere;
}

/** A folder that is gone holds nothing itself. */
const NOTHING_HELD: Pick<FolderInventory, "ahead" | "also" | "dirty"> = {
  ahead: 0,
  also: [],
  dirty: 0,
};

/** The checkout a session asked to start in `cwd` is cut from, and where `cwd` is in it; undefined when `cwd` is run in as it is. */
const sourceOf = async (
  cwd: string
): Promise<{ inside: string; root: string } | undefined> => {
  // CawCo's own folders (a conversation's with no folder yet, a project's on
  // the hub) are no checkout of the person's, whatever repository holds them.
  if ([cawcoHomeDir(), cawcoDataDir()].some((own) => within(cwd, own))) {
    return;
  }
  // A folder not made yet is cut from the repository it would be made in,
  // so nothing is made in the checkout.
  let standing = cwd;
  while (!(await isDirectory(standing)) && dirname(standing) !== standing) {
    standing = dirname(standing);
  }
  if (await cloneHolding(standing)) {
    return;
  }
  const root = await repoTop(standing);
  if (root === undefined) {
    return;
  }
  // In a checkout git reads, this fails for one reason: HEAD names no commit yet.
  const head = await hostGit(root, [
    "rev-parse",
    "--verify",
    "--quiet",
    "HEAD^{commit}",
  ]);
  return head.exitCode === 0
    ? {
        root,
        // Empty at the repository's top, where `join` of two empty parts is ".".
        inside: relative(
          root,
          join(await realpath(standing), relative(standing, cwd))
        ),
      }
    : undefined;
};

/** What the own folders say to the hub, and place in a folder they cut. */
export interface OwnFoldersHost {
  /** The processes that end as session `instanceId` does (leak-watch.ts `endsWithSession`). */
  endsWith: (instanceId: string) => Promise<ReadonlySet<number>>;
  /** The project's rows this agent holds, placed in a folder (fleet-converger.ts `placeClone`). */
  placeRows: (cwd: string, projectId: string) => Promise<void>;
  /** Whether session `instanceId` runs here now, or is starting. */
  runs: (instanceId: string) => boolean;
  /** A frame to the hub. */
  sink: FrameSink;
}

/** A start's ask for a folder of its own. */
export interface OwnFolderAsk {
  /** The folder the session is started in. */
  cwd: string;
  /** The checkout it is cut at the commit of: a fork's origin's folder; with `unsaved`, one just copied here, its uncommitted changes laid on top. */
  from: string | undefined;
  /** The launch the start named, which the hub's record of the folder carries. */
  processGeneration: string | undefined;
  projectId: string | undefined;
  /** Whether its opening says what it was cut from: never to a session started clean. */
  told: boolean;
  unsaved: boolean;
}

/** Of `paths` in the folder at `path`, those nothing stands at. */
const absentOf = async (
  path: string,
  paths: readonly string[] = []
): Promise<string[]> => {
  const absent: string[] = [];
  for (const one of paths) {
    if (!(await stands(join(path, one)))) {
      absent.push(one);
    }
  }
  return absent;
};

/** Both lists' names, once each; undefined for none. */
const both = (
  a: readonly string[] = [],
  b: readonly string[] = []
): string[] | undefined => {
  const names = [...new Set([...a, ...b])];
  return names.length > 0 ? names : undefined;
};

/** `back` without its empty lists; undefined when nothing differs. */
const differing = (back: FolderBack): FolderBack | undefined => {
  const differs: FolderBack = Object.fromEntries(
    Object.entries(back).filter(
      ([, one]) => !(Array.isArray(one) && one.length === 0)
    )
  );
  return Object.keys(differs).length > 0 ? differs : undefined;
};

/** What the record of `folder` still has to say (`now`) as its folder is had by a launch: with what it was cut `anew` from, or, of one a deleted session `leftBy` left, whose it was. */
const openingOf = (
  { from, root }: OwnFolder,
  {
    anew,
    leftBy,
    now,
  }: {
    anew?: FolderCut;
    leftBy: string | undefined;
    now: FolderCut | undefined;
  }
): FolderCut | undefined => {
  const cut = anew ?? (leftBy ? { cwd: from ?? root, leftBy } : undefined);
  if (!cut) {
    return now;
  }
  const { beside, carry, left } = now ?? {};
  return {
    ...cut,
    ...(beside ? { beside } : {}),
    ...(carry ? { carry } : {}),
    ...(left ? { left } : {}),
  };
};

/** A record's opening line with what differs in its folder cut again (`back`) beside what it still has to say: of an earlier cut its session has not heard of, too. */
const withBack = (
  { announce, from, root }: OwnFolder,
  back: FolderBack | undefined
): FolderCut | undefined => {
  if (!back) {
    return announce;
  }
  const said = announce?.back;
  const changed = both(said?.changed, back.changed);
  const gone = both(said?.gone, back.gone);
  const missing = both(said?.missing, back.missing);
  const unmarked = both(said?.unmarked, back.unmarked);
  return {
    ...(announce ?? { cwd: from ?? root }),
    back: {
      ...said,
      ...back,
      ...(changed ? { changed } : {}),
      ...(gone ? { gone } : {}),
      ...(missing ? { missing } : {}),
      ...(unmarked ? { unmarked } : {}),
    },
  };
};

export class OwnFolders {
  readonly #host: OwnFoldersHost;
  /** The folder each session met since this agent started runs in; one whose process ended stays, for its next launch. */
  readonly #folders = new Map<string, OwnFolder>();
  /** The other sessions launched in one of these folders since this agent started, each with the folder's path ({@link visited}). */
  readonly #guests = new Map<string, string>();
  /** Each folder's turn, by its path: it is cut, retired and read whole. */
  readonly #turns = makeKeyedLock<string>();
  /** How many turns are held or waited for: while any is, {@link #calm} is shut. */
  #turning = 0;
  /** What deleting trash waits for between one tree and the next, so a folder being cut has the disk to itself. */
  readonly #calm = Latch.makeUnsafe(true);

  constructor(host: OwnFoldersHost) {
    this.#host = host;
    gaugeTables("supervisor", {
      ownFolders: this.#folders,
      ownFolderGuests: this.#guests,
    });
  }

  /** {@link #turn}, with a full disk said when that is what `work`, which makes the folder cut from `root` or puts it away (`act`), fails for. */
  async #written<T>(
    act: "made" | "put away",
    { path, root }: Pick<OwnFolder, "path" | "root">,
    work: () => Promise<T>
  ): Promise<T> {
    return await this.#turn(path, () =>
      roomSaid({ act, path, places: [path, keptDirOf(path), root] }, work)
    );
  }

  /** `work` in the turn of the folder at `path`. */
  async #turn<T>(path: string, work: () => Promise<T>): Promise<T> {
    this.#turning += 1;
    this.#calm.closeUnsafe();
    try {
      return await this.#turns.run(path, work);
    } finally {
      this.#turning -= 1;
      if (this.#turning === 0) {
        this.#calm.openUnsafe();
      }
    }
  }

  /** The folder `instanceId` runs in, when this agent has met it since it started. */
  folder(instanceId: string): OwnFolder | undefined {
    return this.#folders.get(instanceId);
  }

  /** `instanceId`'s own folder, as this agent holds it or its record names it. */
  async #folderOf(instanceId: string): Promise<OwnFolder | undefined> {
    return this.#folders.get(instanceId) ?? (await readOwnFolder(instanceId));
  }

  async #keep(instanceId: string, folder: OwnFolder): Promise<void> {
    await keepOwnFolder(instanceId, folder);
    this.#folders.set(instanceId, folder);
  }

  /** Every record of the folder at `path` as `change` makes it, on disk and here. */
  async #change(
    path: string,
    change: (folder: OwnFolder) => OwnFolder
  ): Promise<void> {
    await changeFoldersAt(path, change);
    for (const [instanceId, folder] of this.#folders) {
      if (folder.path === path) {
        this.#folders.set(instanceId, change(folder));
      }
    }
  }

  /**
   * The folder a session starts in, cut for it ({@link sourceOf} says from
   * what), with what a delegate's clone has so that it can run
   * ({@link #secretsOf}, {@link #furnished}). A session this machine already cut one for, whose
   * hub never heard, goes on in that. Undefined for a `cwd` the session runs
   * in as it is: in no repository, in one with no commit yet, or standing
   * where the commit a folder would be cut at holds none.
   */
  async cut(
    instanceId: string,
    ask: OwnFolderAsk
  ): Promise<string | undefined> {
    const recorded = await this.#folderOf(instanceId);
    if (recorded) {
      await this.recorded(instanceId, recorded, {
        launches: true,
        processGeneration: ask.processGeneration,
        projectId: recorded.projectId,
      });
      return recorded.dir;
    }
    const source = await sourceOf(ask.cwd);
    if (!source) {
      return;
    }
    const { inside, root } = source;
    const path = expandHome(
      `~/.worktrees/${basename(root)}-${shortId(instanceId)}`
    );
    await refuseFolderAway(path);
    return await this.#written("made", { path, root }, async () => {
      // No record of it yet to say it on ({@link #noted}).
      const beside: string[] = [];
      const cut = await this.#cutNew(path, root, {
        noted: (found) => {
          beside.push(found);
          return Promise.resolve();
        },
        // One not made yet is made in the copy.
        holding: inside && (await isDirectory(ask.cwd)) ? inside : undefined,
        like: await this.#likeOf(root, ask),
        projectId: ask.projectId,
      });
      if (!cut) {
        console.info(
          `[own-folders] ${instanceId} runs in ${ask.cwd} itself: the commit its folder would be cut at has no ${inside}`
        );
        return;
      }
      const folder: OwnFolder = {
        dir: join(path, inside),
        from: ask.cwd,
        path,
        placed: cut.placed,
        root,
        ...(ask.projectId ? { projectId: ask.projectId } : {}),
        ...(ask.told
          ? {
              announce: {
                ...cut.cut,
                ...(beside.length > 0 ? { beside } : {}),
                cwd: ask.cwd,
              },
            }
          : {}),
      };
      await makeFolder(folder.dir);
      await this.#keep(instanceId, folder);
      this.#tellHub(instanceId, ask.processGeneration, folder);
      return folder.dir;
    });
  }

  /**
   * The checkout a start names to be cut at the commit of (`from`): the
   * commit it is on, or, for another session's folder that is retired, the
   * one it stood on, read in that folder's turn.
   */
  async #likeOf(
    root: string,
    { from, unsaved }: Pick<OwnFolderAsk, "from" | "unsaved">
  ): Promise<CutAt | undefined> {
    if (!from) {
      return;
    }
    const git = gitLive();
    const other = await this.#holding(from);
    const read = async () => {
      if (other) {
        await this.#settledAside(other.path, other.root);
      }
      const stood = other && (await this.#retiredAt(other.path));
      return stood
        ? await commitAt(git, root, stood.commit)
        : await commitOf(git, root, from);
    };
    const at = await (other ? this.#turn(other.path, read) : read());
    if (at) {
      return { at, from, unsaved };
    }
    if (unsaved) {
      throw new Error(
        `${from} is on no commit of ${root}, so its unsaved work could not be taken along.`
      );
    }
  }

  /**
   * A worktree of `root` at `path`, whole or not at all; answers what it was
   * cut from, and the checkout's secret files placed in it. Undefined, nothing cut, when the commit it starts from does
   * not have the folder `holding`.
   */
  async #cutNew(
    path: string,
    root: string,
    {
      holding,
      like,
      noted,
      projectId,
    }: {
      holding: string | undefined;
      like: CutAt | undefined;
      noted: Noted;
      projectId: string | undefined;
    }
  ): Promise<{ cut: Start["cut"]; placed: Placed } | undefined> {
    const started = Date.now();
    const plain = gitLive();
    const cutting = cuttingOf(path);
    // One at a time per repository: two fetches of one ref at once, and git
    // refuses all but one ("cannot lock ref").
    const start = await inSource(root, async () => {
      const from = await startOf(root, like);
      const { commit } = from.cut.at;
      if (holding && !(await holdsFolder(plain, root, commit, holding))) {
        return;
      }
      const saved = await clearListed(plain, root, path, { kept: false });
      await this.#cuttingCleared(path, root, noted);
      await checkedOut({ commit, path, projectId, root }, (git) =>
        git(root, "worktree", "add", "--detach", cutting, commit)
      );
      return saved ? { ...from, cut: { ...from.cut, saved } } : from;
    });
    if (!start) {
      return;
    }
    let placed: Placed;
    let without: SecretLeft[];
    try {
      if (like?.unsaved) {
        await layUnsaved(like.from, cutting, start.git);
      }
      ({ placed, without } = await this.#secretsOf(cutting, root, like));
      await this.#placed(path, root, noted);
    } catch (error) {
      await this.#cuttingDropped(path, root);
      throw error;
    }
    await this.#furnished(path, projectId);
    console.info(
      `[own-folders] ${path} cut from ${root} at ${start.cut.at.commit} in ${Date.now() - started} ms`
    );
    return {
      cut: { ...start.cut, ...(without.length > 0 ? { without } : {}) },
      placed,
    };
  }

  /** The secret files of the checkout a new folder at `path` is cut from placed in it: `root`'s own, or for one cut `like` another folder, that one's, its session's own among them when it is retired. */
  async #secretsOf(
    path: string,
    root: string,
    like: CutAt | undefined
  ): Promise<{ placed: Placed; without: SecretLeft[] }> {
    if (like && (await isDirectory(like.from))) {
      const sources = sourcesOfCut();
      const { placed, without } = await placeSecrets(
        (await repoTop(like.from)) ?? root,
        path,
        { sourceOf: sources }
      );
      // What the session it is like deleted, this one never had either.
      const never = await deletedSecrets(root, path, undefined, sources);
      return {
        placed: {
          ...placed,
          ...Object.fromEntries(never.map((file) => [file, OWN])),
        },
        without,
      };
    }
    const other = like && (await this.#holding(like.from));
    const { deleted = [] } = other?.retired ?? {};
    return await placeSecrets(
      root,
      path,
      other ? { deleted, instead: keptDirOf(other.path) } : {}
    );
  }

  /** The worktree at `path` with what a delegate's clone has beside its secret files so that its session can run: its project's rows, and the host's package stores filled from its lockfiles. */
  async #furnished(path: string, projectId: string | undefined): Promise<void> {
    if (projectId) {
      await this.#host
        .placeRows(path, projectId)
        .catch((error: unknown) =>
          warn(
            `its project's rows were not placed in ${path}, so its session starts without them: ${errorText(error)}`
          )
        );
    }
    // In the background, as an install may download.
    fillFromFolder(path).catch((error: unknown) =>
      warn(
        `the host's stores were not filled from ${path}: ${errorText(error)}`
      )
    );
  }

  /** The hub's record of a session's folder, never what this agent keeps of it for the opening. */
  #tellHub(
    instanceId: string,
    processGeneration: string | undefined,
    { dir, from, path, root }: OwnFolder
  ): void {
    if (processGeneration) {
      this.#host.sink({
        kind: "scratch_worktree",
        instanceId,
        processGeneration,
        worktree: { dir, path, root, ...(from ? { from } : {}) },
      });
    }
  }

  /**
   * The hub's record names `worktree` as `instanceId`'s folder: a launch of
   * a session that has one, on this machine or come to it, or of one that
   * goes on in another's. `launches`: something is started in it, so it is
   * made ready ({@link #stands}), and the hub hears that it stands.
   */
  async recorded(
    instanceId: string,
    worktree: ScratchWorktree,
    {
      launches,
      processGeneration,
      projectId,
    }: {
      launches: boolean;
      processGeneration: string | undefined;
      projectId: string | undefined;
    }
  ): Promise<void> {
    const { leftBy, retired: _stood, ...named } = worktree;
    const folder: OwnFolder = { ...named, ...(projectId ? { projectId } : {}) };
    /** What this machine's record alone says of the folder: the session's own words of it, and what was placed there, whichever session's record has it. */
    const known = async (): Promise<Pick<OwnFolder, "announce" | "placed">> => {
      const held = await this.#folderOf(instanceId);
      const announce = held?.path === folder.path ? held.announce : undefined;
      const placed = (await foldersAt(folder.path)).find(
        (one) => one.placed
      )?.placed;
      return {
        ...(announce ? { announce } : {}),
        ...(placed ? { placed } : {}),
      };
    };
    if (!launches) {
      this.#folders.set(instanceId, { ...folder, ...(await known()) });
      return;
    }
    await this.#written("made", folder, async () => {
      if ((await foldersAt(folder.path)).length === 0) {
        // Come from another machine: what a try finds is said on its record.
        await this.#keep(instanceId, {
          ...folder,
          ...(worktree.retired && !(await stands(folder.path))
            ? { retired: worktree.retired }
            : {}),
        });
      }
      const cut = await this.#stands(folder, worktree.retired);
      const now = await known();
      const placed = cut.placed ?? now.placed;
      const announce = withBack(
        {
          ...folder,
          announce: openingOf(folder, { leftBy, now: now.announce, ...cut }),
        },
        cut.back
      );
      await this.#keep(instanceId, {
        ...folder,
        ...(announce ? { announce } : {}),
        ...(placed ? { placed } : {}),
      });
      this.#tellHub(instanceId, processGeneration, folder);
    });
  }

  /** Where the folder at `path` stood as this machine retired it; undefined for one that stands, or that this machine has no record of. */
  async #retiredAt(path: string): Promise<FolderStood | undefined> {
    return (await foldersAt(path)).find(({ retired }) => retired)?.retired;
  }

  /**
   * A removal of the folder at `path` this agent did not live to finish,
   * taken to one end or the other: put back whole where nothing of it had
   * gone, else finished (own-folder-removal.ts).
   */
  async #settledAside(path: string, root: string): Promise<void> {
    const found = await standsAside(path);
    if (found === "whole") {
      await takePath(asideOf(path), path, this.#noted(path));
    } else if (found === "leaving" && (await isWorktree(path))) {
      // The folder took its path back, and this is what stood there.
      await setAside(asideOf(path), path, this.#noted(path));
    } else if (found === "leaving") {
      await leave(path, this.#leftNoted(path));
      await this.#unlisted(path, root);
      this.#emptied();
    }
  }

  /** Something written at the path of the folder at `path` while it was away is beside it, at the name this is given: said on its records, for its session's next message, before it is there. */
  #noted(path: string): Noted {
    return (found) =>
      this.#change(path, (folder) => {
        const { announce, from, root } = folder;
        return {
          ...folder,
          announce: {
            ...(announce ?? { cwd: from ?? root }),
            beside: [...(announce?.beside ?? []), found],
          },
        };
      });
  }

  /** What of the folder at `path` the system would not let go of is where this is given: said on its records, as {@link #noted}. */
  #leftNoted(path: string): LeftNoted {
    return (found) =>
      this.#change(path, (folder) => {
        const { announce, from, root } = folder;
        return {
          ...folder,
          announce: {
            ...(announce ?? { cwd: from ?? root }),
            left: [...(announce?.left ?? []), found],
          },
        };
      });
  }

  /** The folder cut for `path` put there (own-folder-path.ts `placeCut`). */
  async #placed(path: string, root: string, noted: Noted): Promise<void> {
    const { relative: named } = await placeCut(path, noted);
    if (named) {
      // As the repository's own setting has it again.
      await repairWorktree(root, path).catch((error: unknown) =>
        warn(`[own-folders] ${errorText(error)}`)
      );
    }
  }

  /** The folder cut for `path`, which holds nothing of its session's, gone, with git's entry of it by whichever path it has by now. */
  async #cuttingDropped(path: string, root: string): Promise<void> {
    const cutting = cuttingOf(path);
    await rename(cutting, trashOf(path)).catch(unlessGone(undefined));
    const common = await commonOf(gitLive(), root);
    await dropEntry(common, cutting);
    if (!(await stands(path))) {
      await dropEntry(common, path);
    }
    this.#emptied();
  }

  /**
   * Where the folder at `path` is cut, free for a new checkout: what git had
   * not finished there goes, and so does a whole one that holds nothing but
   * its checkout. Anything else is moved beside the path, a worktree with
   * its repository told where.
   */
  async #cuttingCleared(
    path: string,
    root: string,
    noted: Noted
  ): Promise<void> {
    const cutting = cuttingOf(path);
    if (
      (await isWorktree(cutting)) &&
      !((await isWholeCut(cutting)) && (await unrecordedWork(cutting, root)))
    ) {
      await this.#cuttingDropped(path, root);
    }
    let moved: string | undefined;
    const whole = await isWorktree(cutting);
    await setAside(cutting, path, async (found) => {
      moved = found;
      await noted(found);
    });
    if (whole && moved) {
      await repairWorktree(root, moved);
    }
    await dropEntry(await commonOf(gitLive(), root), cutting);
  }

  /** git's entry of the worktree that was at `path` gone from its repository, which keeps none of what {@link keepGit} took from it. */
  async #unlisted(path: string, root: string): Promise<void> {
    if (await repositoryStands(root)) {
      const common = await commonOf(gitLive(), root);
      await inSource(root, () => dropEntry(common, path));
    }
  }

  /** The folder at `path` as its last step left it, made one thing or the other: a removal cut short settled ({@link #settledAside}), and one that stands whole under a record that says it is retired finished ({@link #finished}). */
  async #completed(path: string, root: string): Promise<void> {
    await this.#settledAside(path, root);
    const folder = (await foldersAt(path)).find(({ retired }) => retired);
    if (!(folder?.retired && (await repositoryStands(root)))) {
      return;
    }
    if ((await stands(path)) && !(await this.#cutShort(path, root))) {
      await this.#pointed(path, root);
      await this.#finished({ ...folder, root }, folder.retired, path);
    } else if (folder.retired.carry) {
      // All of it is in the carry still, and the next cut starts over.
      await this.#cuttingDropped(path, root);
    } else if (await isWholeCut(cuttingOf(path))) {
      // What was kept of it may be there by now, and nowhere else.
      await this.#finished(
        { ...folder, root },
        folder.retired,
        cuttingOf(path)
      );
    }
  }

  /**
   * Whether what stands at a retired folder's `path` is no worktree whole:
   * written there since it went, or one git was still checking out as the
   * agent ended (it holds its lock until the checkout is whole). Nothing of
   * its session's is in it: what it wrote is put back only once it is.
   */
  async #cutShort(path: string, root: string): Promise<boolean> {
    return (
      !(await isWorktree(path)) ||
      ((await listedAt(gitLive(), root, path))?.includes(UNMADE) ?? false)
    );
  }

  /**
   * `folder` standing whole, in its turn: its worktree pointed at its
   * repository again when that has moved; cut again where it stood when it
   * is retired (`back`: what differs, when anything does); or, removed by
   * hand, cut anew (`anew`: what its session is told, as it was the first
   * time). Refused while what holds it is away
   * ({@link refuseFolderAway}): it is not gone. `said`: where the hub says it stood, for one that came from
   * another machine too; this machine's own word when the hub never heard,
   * one cleared as its launch came among them.
   * One that stands whole though its record says retired (its removal never
   * begun, or a cut again not finished) is finished as it is
   * ({@link #finished}).
   */
  async #stands(
    folder: OwnFolder,
    said: FolderStood | undefined
  ): Promise<{ anew?: FolderCut; back?: FolderBack; placed?: Placed }> {
    const { path, root } = folder;
    await refuseFolderAway(path);
    await this.#settledAside(path, root);
    const marked = await this.#retiredAt(path);
    const there = await stands(path);
    if (there) {
      await this.#pointed(path, root);
      if (!marked) {
        await this.#clearedNoted(path);
        return {};
      }
    }
    // A step this agent did not live to finish is its own record's to say.
    const retired = there
      ? marked
      : (said ?? marked ?? (await clearedAt(path))?.stood);
    if (!(await repositoryStands(root))) {
      throw folderGone(
        spawnWords.folderRepositoryGone(path, root, [
          ...(await this.#keptWords(path)),
          ...(retired?.carry
            ? [heldWords.keptIn(carryWords.itsWork, retired.carry)]
            : []),
        ])
      );
    }
    if (retired) {
      const whole = there && !(await this.#cutShort(path, root));
      const at = whole ? path : await this.#cutAgain(folder, retired);
      return await this.#finished(folder, retired, at);
    }
    const made = await this.#cutNew(path, root, {
      holding: undefined,
      like: undefined,
      noted: this.#noted(path),
      projectId: folder.projectId,
    });
    await dropCleared(path);
    // Kept by a removal whose record is gone: its session's all the same.
    await putBack(path, path, this.#leftNoted(path));
    await makeFolder(folder.dir);
    return {
      anew: { ...made?.cut, again: true, cwd: folder.from ?? root },
      ...(made ? { placed: made.placed } : {}),
    };
  }

  /** The folder at `path` stands, and was cleared with what it held in a carry: an older agent cut it again and knew of none. Its session is told once where that is. */
  async #clearedNoted(path: string): Promise<void> {
    const carry = (await clearedAt(path))?.stood?.carry;
    if (carry && (await stands(carry))) {
      await this.#change(path, (folder) => {
        const { announce, from, root } = folder;
        return {
          ...folder,
          announce: { ...(announce ?? { cwd: from ?? root }), carry },
        };
      });
    }
    await dropCleared(path);
  }

  /** The worktree at `path` pointed at its repository `root` again, when that has moved. */
  async #pointed(path: string, root: string): Promise<void> {
    if (!(await isWorktree(path))) {
      // git's repair would make one of whatever folder stands there.
      return;
    }
    const read = await hostGit(path, ["rev-parse", "--git-dir"]);
    if (read.exitCode !== 0) {
      // Its files are there whatever git says, so its session starts.
      const failed = await repairWorktree(root, path).catch(errorText);
      console.info(
        `[own-folders] ${failed ?? `${path} points at ${root} again`}`
      );
    }
  }

  /**
   * A retired folder's worktree checked out again beside its own path, at the
   * commit it stood on and on its branch while that is still there and free.
   * Refused, naming the folder and the commit, when neither its repository,
   * nor what was kept of it, nor the remote has that commit any more. One
   * cut from its `carry` starts over after a try cut short: the carry has
   * all of it still.
   * Answers where it stands, to be filled and put in place ({@link #finished}).
   */
  async #cutAgain(
    { path, projectId, root }: OwnFolder,
    { branch, carry, commit }: FolderStood
  ): Promise<string> {
    const started = Date.now();
    const plain = gitLive();
    const cutting = cuttingOf(path);
    if (!carry && (await isWholeCut(cutting))) {
      // An earlier try's, with what it had put back.
      return cutting;
    }
    await inSource(root, async () => {
      if (carry) {
        await this.#cuttingDropped(path, root);
      }
      // Its own bundle first: the remote may have let the commit go as well.
      await putHistoryCommits(
        carry ? join(carry, HISTORY) : gitKeptOf(path),
        path,
        await commonOf(plain, root)
      ).catch((error: unknown) => {
        if (saysNoRoom(error)) {
          throw error;
        }
        warn(
          `[own-folders] ${path}: its commits were not put back in ${root}: ${errorText(error)}`
        );
      });
      if (!(await commitHere(root, commit))) {
        throw new Error(spawnWords.folderCommitGone(path, commit, root, carry));
      }
      if (await isWorktree(path)) {
        // A checkout at the path itself git had not finished is git's own.
        await clearListed(plain, root, path, { kept: true });
      }
      await dropEntry(await commonOf(plain, root), path);
      await this.#cuttingCleared(path, root, this.#noted(path));
      // Nobody but its owner reaches what is laid in it ({@link #finished}).
      await makeFolder(dirname(cutting), { mode: 0o700 });
      const free =
        branch !== undefined &&
        (await plain(root, "rev-parse", `refs/heads/${branch}`).catch(
          () => ""
        )) === commit &&
        !(await worktreesOf(plain, root)).some((one) =>
          one.includes(`branch refs/heads/${branch}`)
        );
      await checkedOut({ commit, path, projectId, root }, (git) =>
        git(
          root,
          "worktree",
          "add",
          ...(free ? [cutting, branch] : ["--detach", cutting, commit])
        )
      );
    });
    console.info(
      `[own-folders] ${path} cut again from ${root} at ${commit}, where it stood, in ${Date.now() - started} ms`
    );
    return cutting;
  }

  /**
   * A retired folder whose worktree stands whole made ready, and its records
   * say it stands: what was kept of it moved back (kept-files.ts), what git
   * kept for it alone (own-folder-git.ts), the checkout's secret files where
   * none of its session's own is, its project's rows, and last, once nothing
   * more is written in it, the attributes, permissions and locks its session
   * set ({@link #marked}): any of them may let nobody write there. Each step
   * leaves alone what an earlier run of it did, so one cut short is run
   * again. What can't be put back is said, and stops nothing. All the while
   * the folder is closed to anyone but its owner, and one left half way
   * stays so: a file nobody else could read is not readable on its way back,
   * before it has its permissions. One cleared
   * while it held work has all of it laid from its carry before it takes the
   * path, and never at the path. Answers what
   * differs from before, and what was placed. `now`: where it stands, its
   * own path or beside it, where it is made whole before it takes the path.
   */
  async #finished(
    folder: OwnFolder,
    said: FolderStood,
    now: string
  ): Promise<{ back?: FolderBack; placed: Placed }> {
    const { dir, path, projectId, root } = folder;
    const at = await worktreeAt(now);
    await chmod(now, 0o700);
    const carried = said.carry ? await carriedFolder(said.carry) : undefined;
    const stood: FolderStood = { ...carried?.stood, ...said };
    const lost =
      said.carry && now !== path
        ? await layCarried(said.carry, now, at, (await gitOf(root)).git)
        : [];
    await putBack(path, now, this.#leftNoted(path));
    const refused = await putGitBack(path, at);
    const commits = refused
      ? await carryCommits(path, stood, at.common)
      : undefined;
    if (refused) {
      warn(
        `[own-folders] ${path}: the commits its reflog alone named were not put back in ${root}, and are in ${commits}: ${refused}`
      );
    }
    const before = await this.#placedAt(path);
    const { deleted = [] } = stood;
    const { placed: copied, without } = await placeSecrets(root, now, {
      ...(before ? { before } : {}),
      deleted,
    });
    const placed = await withOwnSecrets(now, copied);
    if (now === path) {
      await clearLeftCut(path, this.#noted(path));
    } else {
      await this.#placed(path, root, this.#noted(path));
    }
    await this.#furnished(path, projectId);
    await makeFolder(dir);
    const unmarked = await this.#marked(
      path,
      carried ? carried.marks : await leavingOf(path)
    );
    const missing = await absentOf(path, stood.ignored);
    const gone = await absentOf(
      path,
      Object.keys(before ?? {}).filter((file) => !deleted.includes(file))
    );
    const { branch } = stood;
    const moved =
      branch !== undefined &&
      (await gitLive()(path, "branch", "--show-current")) !== branch;
    const branchDeleted =
      moved &&
      (await gitLive()(root, "for-each-ref", `refs/heads/${branch}`)) === "";
    const changed = before
      ? Object.keys(placed).filter(
          (file) => placed[file] !== OWN && before[file] !== placed[file]
        )
      : [];
    const back = differing({
      changed,
      gone,
      left: lost,
      missing,
      unmarked,
      without,
      ...(moved ? { branch } : {}),
      ...(branchDeleted ? { branchDeleted: true as const } : {}),
      ...(commits ? { commits } : {}),
    });
    await this.#change(path, ({ retired: _over, ...kept }) => {
      const announce = withBack(kept, back);
      return { ...kept, placed, ...(announce ? { announce } : {}) };
    });
    await dropGitKept(path);
    await dropCleared(path);
    return { placed, ...(back ? { back } : {}) };
  }

  /**
   * The attributes, permissions and locks its record, or its carry, says the
   * entries of the folder at `path` had (`kept`), set on them again, the
   * folder's own last, as a checkout has them where nothing else is said. Each entry that did not get all
   * of them is answered by its path: it is there without them.
   */
  async #marked(path: string, kept: Marks | undefined): Promise<string[]> {
    const unmarked = new Set<string>();
    const plain: Marks["modes"] = [["", await folderModeAt(path)]];
    for (const { entry, error } of await putMarks(bytesOf(path), {
      attributes: kept?.attributes ?? [],
      modes: [...plain, ...(kept?.modes ?? [])],
    })) {
      warn(`[own-folders] ${path}: ${errorText(error)}`);
      unmarked.add(shown(entry) || path);
    }
    return [...unmarked];
  }

  /** What this machine's records say was placed in the folder at `path`; undefined when none does. */
  async #placedAt(path: string): Promise<Placed | undefined> {
    return (await foldersAt(path)).find(({ placed }) => placed)?.placed;
  }

  /**
   * `work` on what is at `path`, in the turn of the session's own folder it
   * is in, that folder cut again first when it is retired: a design or a
   * preview its session made is opened, staged from it (stage-clone.ts). It
   * retires again by the same rule once nothing holds it.
   */
  async within<T>(path: string, work: () => Promise<T>): Promise<T> {
    const folder = await this.#holding(path);
    if (!folder) {
      return await work();
    }
    return await this.#turn(folder.path, async () => {
      await roomSaid(
        {
          act: "made",
          path: folder.path,
          places: [folder.path, keptDirOf(folder.path), folder.root],
        },
        async () => {
          await this.#settledAside(folder.path, folder.root);
          if (await this.#retiredAt(folder.path)) {
            await this.#stands(folder, undefined);
          }
        }
      );
      return await work();
    });
  }

  /** Session `instanceId` is launched at `cwd` with no folder of its own: one it is in that is another session's (a summary's, read where its conversation ran) stands for it. */
  async visited(instanceId: string, cwd: string): Promise<void> {
    await this.within(cwd, async () => {
      const folder = await this.#holding(cwd);
      if (folder) {
        this.#guests.set(instanceId, folder.path);
      }
    });
  }

  /** The session's own folder on this machine `path` is in. */
  async #holding(path: string): Promise<OwnFolder | undefined> {
    return within(path, expandHome("~/.worktrees"))
      ? (await ownFolders()).find((folder) => within(path, folder.path))
      : undefined;
  }

  /** Whether a session here runs in the folder at `path`, or is starting there. */
  #inUse(path: string): boolean {
    const there = [
      ...[...this.#folders].map(([id, folder]) => [id, folder.path] as const),
      ...this.#guests,
    ];
    return there.some(([id, at]) => at === path && this.#host.runs(id));
  }

  /** What `instanceId`'s next message says of its folder: once, until {@link told}. */
  async untold(instanceId: string): Promise<FolderCut | undefined> {
    const announce = (await this.#folderOf(instanceId))?.announce;
    if (!(announce?.beside || announce?.left)) {
      return announce;
    }
    const { beside = [], left = [], ...rest } = announce;
    // Said before each was moved, which a step cut short never did.
    const gone = await absentOf("/", [...beside, ...left.map(({ at }) => at)]);
    const there = beside.filter((one) => !gone.includes(one));
    const out = left.filter(({ at }) => !gone.includes(at));
    if (there.length > 0 || out.length > 0) {
      return {
        ...rest,
        ...(there.length > 0 ? { beside: there } : {}),
        ...(out.length > 0 ? { left: out } : {}),
      };
    }
    return rest.at || rest.back || rest.carry || rest.leftBy ? rest : undefined;
  }

  /** The session's opening said it. */
  async told(instanceId: string): Promise<void> {
    const folder = await this.#folderOf(instanceId);
    if (folder?.announce) {
      const { announce: _said, ...rest } = folder;
      await this.#keep(instanceId, rest);
    }
  }

  /**
   * {@link CONTROL_SPIN_OFF_HELD}: what its removal would find in the
   * session's own folder that nothing brings back, or what is kept of it
   * when it is retired; and apart from that, as it is no work, what goes on
   * running in it once the session has ended.
   */
  async held(instanceId: string): Promise<SpinOffHeld | null> {
    const folder = await this.#folderOf(instanceId);
    if (!folder) {
      return null;
    }
    const { path, root } = folder;
    return await this.#turn(path, async () => {
      await this.#completed(path, root);
      if (!(await stands(path))) {
        const kept = await this.#keptOf(path);
        const dropped = await bundleIsAlone(path, await commonIfAny(root));
        return kept.length > 0 || dropped
          ? {
              ahead: 0,
              away: true as const,
              dirty: kept.length,
              ...(dropped ? { dropped: true as const } : {}),
              holds: holdingWords(holdingOf(await this.#leftOf(root), 0, kept)),
              path: keptDirOf(path),
            }
          : null;
      }
      if (await isWorktree(path)) {
        await this.#pointed(path, root);
        if (await isUnread(path)) {
          const { files } = await filesAlone(path);
          return {
            ahead: 0,
            dirty: files.length,
            holds: heldWords.repositoryGone(root, files.length),
            path,
          };
        }
      }
      const { at, inventory } = await this.#read(path, root);
      const { ahead, also, dirty, kept } = inventory;
      const programs = await usersOf(path, {
        instanceId,
        pids: await this.#host.endsWith(instanceId),
      });
      return {
        ahead,
        dirty: dirty + also.length + kept.length,
        ...((await namesAlone(at)) ? { dropped: true as const } : {}),
        holds: holdingWords(holdingOf(inventory, 0, kept)),
        path,
        ...(programs.length > 0 ? { programs } : {}),
      };
    });
  }

  /** What a retired folder cut from `root` holds past what is kept of it: nothing, and that is said when its repository can't bring the rest back. */
  async #leftOf(root: string): Promise<typeof NOTHING_HELD> {
    return (await repositoryStands(root))
      ? NOTHING_HELD
      : { ...NOTHING_HELD, also: [heldWords.restGone(root)] };
  }

  /** Where what is kept of the retired folder at `path` is, with its repository gone, and what that is; none when nothing is. */
  async #keptWords(path: string): Promise<string[]> {
    const kept = await this.#keptOf(path);
    return [
      ...(kept.length > 0
        ? [
            heldWords.keptIn(
              holdingWords(holdingOf(NOTHING_HELD, 0, kept)),
              keptDirOf(path)
            ),
          ]
        : []),
      ...((await bundleIsAlone(path, undefined))
        ? [
            heldWords.keptIn(
              heldWords.commitBundle,
              join(gitKeptOf(path), REFLOG_BUNDLE)
            ),
          ]
        : []),
    ];
  }

  /** What is kept of the retired folder at `path`, by the names its inventory gave each (kept-files.ts `keptOf`). */
  async #keptOf(path: string): Promise<Bytes[]> {
    return await keptOf(path, (await leavingOf(path))?.kept ?? []);
  }

  /** The standing folder at `path` accounted for, with what it was read by. */
  async #read(path: string, root: string): Promise<FolderRead> {
    const at = await worktreeAt(path);
    const placed = await placedThere(path, root, await this.#placedAt(path));
    return { at, inventory: await inventoryOf(at, placed), placed };
  }

  /** {@link CONTROL_OWN_FOLDERS_POINT}: each of `folders` cut from the repository where it is now, in this machine's records of it, a retired one's too. */
  async point(folders: readonly OwnFolderPointed[]): Promise<void> {
    for (const { from, path, root } of folders) {
      await this.#turn(path, () =>
        this.#change(path, (folder) => ({
          ...folder,
          root,
          ...(from ? { from } : {}),
        }))
      );
    }
  }

  /**
   * {@link CONTROL_OWN_FOLDER_REST} and {@link CONTROL_OWN_FOLDER_RETIRE}: the folder at `path` removed in its
   * turn, unless a session here runs in it or anything in it is not
   * accounted for (folder-inventory.ts). A launch after an agent that ended
   * at any step makes it whole again ({@link #stands}), and asked again, a
   * removal cut short is finished. For a deleted session's (`over`) what is
   * kept holds it too, beside its record or in it, as no launch will put it
   * back; with `carry`, all of it is saved to a carry first, which the
   * folder is laid again from. While an update is on trial here nothing that
   * holds work goes so, as the build before it knows no such carry: it stays,
   * and that is said. Any step that fails
   * throws, and leaves what it had not accounted for.
   */
  async retire(wanted: OwnFolderRetire): Promise<OwnFolderRetired> {
    const { carry, ifBack: _asked, ...kept } = wanted;
    const isTrying = carry !== undefined && (await readTrial()) !== undefined;
    const done = await this.#retire(isTrying ? kept : wanted);
    return isTrying && done.held
      ? {
          ...done,
          held: {
            ...done.held,
            also: [...(done.held.also ?? []), heldWords.trying],
          },
        }
      : done;
  }

  /** {@link retire}, once it is known what may go. */
  async #retire(asked: OwnFolderRetire): Promise<OwnFolderRetired> {
    const { path, root } = asked;
    // It may stand on a disk that is away: nothing of it went.
    await refuseAwayAt(copyAway(path));
    return await this.#written(
      "put away",
      asked,
      async (): Promise<OwnFolderRetired> => {
        if (this.#inUse(path)) {
          return { carry: null, inUse: true };
        }
        await this.#completed(path, root);
        const stood = await this.#retiredAt(path);
        const done =
          stood || !(await stands(path))
            ? await this.#retiredBefore(asked, stood)
            : await this.#retireNow(asked);
        if (asked.over && !done.held) {
          // Nobody comes back to its reflog: what only that names goes to a carry.
          const commits = await carryCommits(
            path,
            done.stood,
            await commonIfAny(root)
          );
          if (commits) {
            console.info(
              `[own-folders] ${path}: the commits its reflog alone named are in ${commits}`
            );
          }
          await this.#forgotten(path);
          return { ...done, carry: done.carry ?? commits ?? null };
        }
        return done;
      }
    ).finally(() => this.#emptied());
  }

  /** Every removal's trash deleted, in the background and one run after another: whole trees of packages, which no turn waits for. */
  #emptied(): void {
    const worktrees = expandHome("~/.worktrees");
    this.#turns
      .run(worktrees, () =>
        emptyTrash(worktrees, () => runPromise(this.#calm.await))
      )
      .catch((error: unknown) =>
        warn(
          `[own-folders] what is to be deleted in ${worktrees} was not, and is tried again after the next removal: ${errorText(error)}`
        )
      );
  }

  /** What this agent's last process was still deleting, or had gathered to, as it ended, deleted. Never rejects. */
  async sweep(): Promise<void> {
    try {
      for (const path of await leftGoing(expandHome("~/.worktrees"))) {
        await this.#turn(path, async () => {
          // One being taken apart still gathers there, until it is finished.
          if (!(await standsAside(path))) {
            await goingToTrash(path);
          }
        });
      }
    } catch (error) {
      warn(
        `[own-folders] what a removal cut short had gathered was not cleared: ${errorText(error)}`
      );
    }
    this.#emptied();
  }

  /** {@link retire} of a folder an earlier removal took, or that is gone: git's entry of it goes. What was written at its path since holds it, and for a deleted session's what is kept of it. */
  async #retiredBefore(
    asked: OwnFolderRetire,
    stood: FolderStood | undefined
  ): Promise<OwnFolderRetired> {
    const { carry: id, over, path, root } = asked;
    const at = bytesOf(path);
    const unlist = async (): Promise<string | undefined> =>
      (await repositoryStands(root))
        ? await inSource(root, () =>
            clearListed(gitLive(), root, path, {
              kept: (stood ?? cleared) !== undefined,
            })
          )
        : undefined;
    const cleared = stood || !over ? undefined : await clearedAt(path);
    if (cleared) {
      // Cleared as the hub went away: what it was told then, and what was
      // written at the path since goes beside it.
      await setAside(path, path, this.#noted(path));
      await unlist();
      return cleared;
    }
    if (await isWorktree(path)) {
      // A cut again git had not finished ({@link #cutShort}): its own files.
      await unlist();
    }
    const strays = await filesUnder(at);
    const kept = over ? await this.#keptOf(path) : [];
    const held = await this.#staysAway(asked, stood, { kept, strays });
    if (held) {
      return { carry: null, held };
    }
    const mounted = strays.length > 0 ? await mountsIn(path) : [];
    if (mounted.length > 0) {
      throw new Error(
        `${path} was not removed: it has ${heldWords.mounted(mounted.map(shown))}.`
      );
    }
    if (id) {
      // As a standing one's ({@link #cleared}).
      await openToOwner(bytesOf(keptDirOf(path)), new Set());
      await openToOwner(at, new Set());
    }
    const carry =
      id && kept.length + strays.length > 0
        ? await this.#carried(
            path,
            () => folderBytes([keptDirOf(path), gitKeptOf(path), path]),
            async () =>
              await carryKept(id, path, {
                common: await commonIfAny(root),
                kept,
                stood,
                strays,
              })
          )
        : null;
    const answer: OwnFolderRetired = {
      carry,
      ...(stood ? { stood: { ...stood, ...(carry ? { carry } : {}) } } : {}),
    };
    if (carry) {
      await keepCleared(path, answer);
    }
    if (strays.length > 0) {
      await removeTree(path);
    } else {
      await dropFolders(at);
    }
    const saved = await unlist();
    if (saved) {
      console.info(
        `[own-folders] ${path} was removed by hand: what its worktree alone kept is in ${saved}`
      );
    }
    return answer;
  }

  /** What is left of the folder {@link #retiredBefore} is asked for, when it stays: `strays`, written at its path since, or `kept` of it. Undefined when there is none of either, or it is saved to a carry: not to one it could not be made again from, when it is asked only if it can. */
  async #staysAway(
    { carry, ifBack, path, root }: OwnFolderRetire,
    stood: FolderStood | undefined,
    { kept, strays }: { kept: readonly Bytes[]; strays: readonly Bytes[] }
  ): Promise<WorkspaceHolding | undefined> {
    if (kept.length + strays.length === 0) {
      return;
    }
    let notBack: string | undefined;
    if (!(await repositoryStands(root))) {
      notBack = carryWords.notBack.repositoryGone(root);
    } else if (!stood) {
      notBack = carryWords.notBack.noFolder(path);
    }
    if (carry && !(ifBack && notBack)) {
      return;
    }
    const why = carry && notBack ? { notBack } : {};
    if (strays.length > 0) {
      return {
        ...holdingOf(NOTHING_HELD, await folderBytes([path])),
        ...why,
        strays: strays.length,
      };
    }
    const beside = keptDirOf(path);
    return {
      ...holdingOf(await this.#leftOf(root), await folderBytes([beside]), kept),
      ...why,
      at: beside,
    };
  }

  /** {@link retire} of a folder that stands. */
  async #retireNow(asked: OwnFolderRetire): Promise<OwnFolderRetired> {
    const { carry: id, over, path, root } = asked;
    if (!(await isWorktree(path))) {
      throw new Error(`${path} is no git worktree any more, so it stays.`);
    }
    await this.#pointed(path, root);
    if (await isUnread(path)) {
      return await this.#lastCopy(asked);
    }
    await endWatcher(await worktreeAt(path));
    const read = await this.#read(path, root);
    const { inventory } = read;
    const { kept } = inventory;
    const nowhereElse = over ? kept : [];
    const held = async (also: string[]): Promise<OwnFolderRetired> => ({
      carry: null,
      held: holdingOf(
        { ...inventory, also },
        over ? await folderBytes([path]) : 0,
        nowhereElse
      ),
    });
    if (!holdsNothing(inventory) || nowhereElse.length > 0) {
      return id
        ? await this.#cleared(id, asked, read)
        : await held(inventory.also);
    }
    const programs = await usersOf(path);
    if (programs.length > 0) {
      return { carry: null, programs };
    }
    if (!(over || (await keepsOnOneDisk(path)))) {
      return await held([heldWords.otherDisk(keptDirOf(path))]);
    }
    if (!(over || (await foldersAt(path)).length > 0)) {
      // Its record alone would say what was kept of it, and where it stood.
      throw new Error(`This computer has no record of ${path}, so it stays.`);
    }
    const placedAt = await this.#placedAt(path);
    const deleted = (await repositoryStands(root))
      ? await deletedSecrets(root, path, placedAt)
      : [];
    const had = await withOwnSecrets(path, {
      ...(placedAt ??
        ((await repositoryStands(root)) ? await placedAsIn(root, path) : {})),
      ...Object.fromEntries(deleted.map((file) => [file, OWN])),
    });
    const stood: FolderStood = {
      ...stoodOf(inventory),
      ...(deleted.length > 0 ? { deleted } : {}),
    };
    const taken = await this.#takenAside(path, read.at, async (aside) => {
      const again = await inventoryOf(aside, read.placed);
      const users = await usersOf(aside.dir);
      if (!sameSeen(inventory, again) || users.length > 0) {
        return false;
      }
      await keepGit(path, aside, stood.commit);
      await listLeaving(path, again);
      // Written down as it was read, which is a moment ago by now.
      if (!(await stillAs(aside, again))) {
        await dropGitKept(path);
        return false;
      }
      // Each one the cut's still, or the session's from now on.
      const secrets = Object.fromEntries(
        Object.entries(had).map(([file, hash]) => [
          file,
          read.placed.secrets.has(bytesOf(file)) ? hash : OWN,
        ])
      );
      await this.#change(path, (folder) => ({
        ...folder,
        retired: stood,
        placed: secrets,
      }));
      return true;
    });
    if (!taken) {
      return await held([heldWords.meanwhile]);
    }
    await leave(path, this.#leftNoted(path));
    await this.#unlisted(path, root);
    await dropPlaceSet(path);
    // On no list, so written as it went: kept, and a deleted session's to say.
    const left = over ? await this.#keptOf(path) : [];
    if (left.length > 0) {
      return await this.#retiredBefore(asked, stood);
    }
    console.info(
      `[own-folders] ${path} retired at ${stood.commit}${stood.kept ? `, ${stood.kept.length} thing(s) git ignores kept in ${keptDirOf(path)}` : ""}`
    );
    return { carry: null, stood };
  }

  /**
   * The folder at `path` renamed beside itself, where nothing that knows its
   * path writes, and `taken` run on it there, which answers whether it goes
   * on from there. When it does not, or anything failed, the folder is back
   * in its place.
   */
  async #takenAside(
    path: string,
    at: WorktreeAt,
    taken: (aside: WorktreeAt) => Promise<boolean>
  ): Promise<boolean> {
    const aside = asideOf(path);
    await rename(path, aside);
    let goes = false;
    try {
      goes = await taken({ ...at, dir: aside });
    } finally {
      if (!goes) {
        await takePath(aside, path, this.#noted(path));
      }
    }
    return goes;
  }

  /** `write`, which saves what the folder at `path` holds to a carry, a disk too full for it said; `bytes`, what it copies. */
  async #carried(
    path: string,
    bytes: () => Promise<number>,
    write: () => Promise<string>
  ): Promise<string> {
    return await roomSaid(
      { act: "saved", need: bytes, path, places: [workspaceCarriesDir()] },
      write
    );
  }

  /**
   * {@link retire} of a folder whose repository is gone: git can say nothing
   * of it, so every file in it may be the last copy and holds it. With
   * `carry` the files themselves are saved, with what only the repository
   * had said; no folder is made again from that, so not for one asked to go
   * only if it can be.
   */
  async #lastCopy({
    carry: id,
    ifBack,
    over,
    path,
    root,
  }: OwnFolderRetire): Promise<OwnFolderRetired> {
    const stays = !id || ifBack;
    if (!stays) {
      await openToOwner(bytesOf(path), new Set());
    }
    const { files, remade } = await filesAlone(path);
    if (stays && files.length > 0) {
      return {
        carry: null,
        held: {
          ...holdingOf(
            {
              ahead: 0,
              also: [heldWords.repositoryGone(root, files.length)],
              dirty: 0,
            },
            over ? await folderBytes([path]) : 0
          ),
          ...(ifBack
            ? { notBack: carryWords.notBack.repositoryGone(root) }
            : {}),
        },
      };
    }
    await this.#lettable(path, await mountsIn(path));
    const before = await marksUnder(path, files);
    const carry =
      id && files.length > 0
        ? await this.#carried(
            path,
            () => folderBytes(files.map((file) => join(path, shown(file)))),
            () => carryAlone(id, path, { files, remade, root })
          )
        : null;
    const aside = asideOf(path);
    await rename(path, aside);
    const same =
      sameMarks(before, await marksUnder(aside, files)) &&
      (await filesAlone(aside)).files.length === files.length &&
      (await usersOf(aside)).length === 0;
    if (!same) {
      await takePath(aside, path, this.#noted(path));
      throw new Error(
        `${path} was not removed: it was written in while it was ${carry ? `saved to ${carry}` : "read"}.`
      );
    }
    await rename(aside, trashOf(path));
    await dropPlaceSet(path);
    console.info(
      `[own-folders] ${path} removed, ${carry ? `its files saved to the carry ${carry}` : "no file in it"}: its repository ${root} is gone`
    );
    return { carry };
  }

  /** Refuses to let the folder at `path` go while a program works in it or a disk is `mounted` in it. */
  async #lettable(path: string, mounted: readonly Bytes[]): Promise<void> {
    const programs = await usersOf(path);
    const stuck = [
      ...(programs.length > 0 ? [heldWords.programs(programs)] : []),
      ...(mounted.length > 0 ? [heldWords.mounted(mounted.map(shown))] : []),
    ];
    if (stuck.length > 0) {
      throw new Error(
        `${path} was not removed: it has ${stuck.join(" and ")}.`
      );
    }
  }

  /** The folder at `path` removed with the work it holds: all of it saved to a carry named by `id` first, which it is laid again from. Refused, with nothing removed, while a program works in it or a disk is mounted in it. */
  async #cleared(
    id: string,
    asked: OwnFolderRetire,
    { inventory: first }: FolderRead
  ): Promise<OwnFolderRetired> {
    if (asked.ifBack && !first.commit) {
      return {
        carry: null,
        held: {
          ...holdingOf(first, await folderBytes([asked.path]), first.kept),
          notBack: carryWords.notBack.noCommit,
        },
      };
    }
    // What its owner may not read is made theirs to read: the carry has it
    // too, with the permissions it had, as the folder does if it stays.
    const top = bytesOf(asked.path);
    await openToOwner(
      top,
      new Set(first.remade.map((folder) => pathIn(top, folder)))
    );
    try {
      return await this.#savedAway(id, asked, first);
    } catch (error) {
      if (await stands(asked.path)) {
        await putMarks(top, { attributes: [], modes: closedIn(first) });
      }
      throw error;
    }
  }

  /** {@link #cleared}, once its owner may read all of it; `first`, as it was before. */
  async #savedAway(
    id: string,
    { path, root }: OwnFolderRetire,
    first: FolderInventory
  ): Promise<OwnFolderRetired> {
    const { at, inventory } = await this.#read(path, root);
    await this.#lettable(path, inventory.mounted);
    const copied = copiedOf(inventory);
    const before = await marksUnder(path, copied);
    const deleted = inventory.commit
      ? await deletedSecrets(root, path, await this.#placedAt(path))
      : [];
    const stood: FolderStood | undefined = inventory.commit
      ? {
          ...stoodOf(inventory),
          ...(deleted.length > 0 ? { deleted } : {}),
        }
      : undefined;
    const carry = await this.#carried(
      path,
      async () =>
        (await folderBytes(copied.map((entry) => join(path, shown(entry))))) +
        bytesOnDisk([inventory.unsavedBytes]) +
        // Its commits twice: a bundle, and a patch of each.
        2 * (await carriedCommitBytes(at, inventory.commit)),
      () =>
        carryWorktree(id, path, at, {
          first,
          inventory,
          stood,
        })
    );
    const answer: OwnFolderRetired = {
      carry,
      ...(stood ? { stood: { ...stood, carry } } : {}),
    };
    // Not read by git there: a submodule's repository finds its folder by
    // where it was.
    const taken = await this.#takenAside(path, at, async (aside) => {
      const same =
        (await stillAs(aside, inventory)) &&
        sameMarks(before, await marksUnder(aside.dir, copied)) &&
        (await usersOf(aside.dir)).length === 0;
      if (same) {
        await keepCleared(path, answer);
        await rename(aside.dir, trashOf(path));
      }
      return same;
    });
    if (!taken) {
      throw new Error(
        `${path} was not removed: it was written in while it was saved to ${carry}.`
      );
    }
    await dropEntry(at.common, path);
    await dropPlaceSet(path);
    console.info(
      `[own-folders] ${path} removed, what it held saved to the carry ${carry}`
    );
    return answer;
  }

  /** Every record of the folder at `path` gone, and what was kept with them: no session comes back to it, and nothing in it is lost. */
  async #forgotten(path: string): Promise<void> {
    await dropKept(path);
    await dropGitKept(path);
    await forgetFoldersAt(path);
    for (const [instanceId, folder] of this.#folders) {
      if (folder.path === path) {
        this.#folders.delete(instanceId);
      }
    }
  }
}
