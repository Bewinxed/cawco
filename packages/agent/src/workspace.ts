/**
 * A delegation workspace on the machine that holds it, of one of two kinds
 * ({@link kindAt}): a git repository's is a clone of its own (`./clone`) at
 * `~/.worktrees/<repo>-<id8>` on its own branch from `origin`'s default
 * branch, which lands by git; any other folder's is its layer (`./layer`: a
 * view of it with private writes on Linux, an APFS clone on macOS), which
 * lands by its change set. The hub owns the workspace record; the machine
 * makes the copy, runs its boundary while something holds it (a session
 * attached, a live work item, a preview, a command: boundary/holding.ts `liveWhy`)
 * and starts it again on its next command once a quiet one has closed, and
 * removes it all on archive. Every read of the copy from here runs in it as
 * it is held ({@link accessOf}): never the person's folder beneath a Linux
 * view.
 */

import { constants } from "node:fs";
import {
  chmod,
  lstat,
  open,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { unlessGone } from "@cawco/core/absent";
import { cloneDenies } from "@cawco/core/clone-denies";
import { closedFolders } from "@cawco/core/closed-folders";
import type { CommandResult } from "@cawco/core/commands/controls";
import type { ControlArgs } from "@cawco/core/control-table";
import { lockWhenFree, openDirLock, unlock } from "@cawco/core/flock";
import { folderBytes } from "@cawco/core/folder-bytes";
import type { FolderWork } from "@cawco/core/folder-work";
import { makeFolder } from "@cawco/core/folders";
import { COMMON_ASKED, gitPathOf } from "@cawco/core/git-paths";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import { processesWithin } from "@cawco/core/live-processes";
import {
  type CreateRecord,
  CreateRecordSchema,
  createRecordOf,
  recordedPool,
} from "@cawco/core/object-pool";
import {
  FETCH_ORIGIN_BRANCHES,
  ownCommitsShell,
} from "@cawco/core/own-commits";
import { pathWords } from "@cawco/core/path-words";
import { workspaceScratchRoot } from "@cawco/core/paths/roots";
import {
  appleBuildsDir,
  objectPoolsDir,
  workspaceCarriesDir,
  workspaceCreateFile,
  workspaceScratchDir,
  workspacesDir,
  workspaceTmpDir,
} from "@cawco/core/paths/workspace";
import { commandLine, processLineage } from "@cawco/core/process-identity";
import {
  isConfigUnread,
  ORIGIN_AS_SET,
  repositoryConfigProblem,
  SAFE_GIT_ENV,
  SAFE_GIT_FLAGS,
  SAFE_GIT_SHELL,
} from "@cawco/core/safe-git";
import { hostEnvironment } from "@cawco/core/session-env";
import { shellQuote } from "@cawco/core/shell-quote";
import { shortId, shortSha } from "@cawco/core/short-id";
import { listedPid, signal as signalPid } from "@cawco/core/signal";
import {
  isDamagedRecord,
  readRecord,
  writeStateFile,
} from "@cawco/core/state-file";
import { WorkspaceArchivedSchema } from "@cawco/core/stored-shapes";
import { UI_MOCKS_DIR } from "@cawco/core/ui-mocks";
import { UI_MOCKS_RECORD } from "@cawco/core/ui-mocks-record";
import { carryWords } from "@cawco/core/words/carry";
import { folderConflictWords } from "@cawco/core/words/folder-conflict";
import { foundWords } from "@cawco/core/words/found-folder";
import { cutShort } from "@cawco/core/words/helpers";
import { lfsWords } from "@cawco/core/words/lfs";
import { ownConfigWords } from "@cawco/core/words/own-config";
import { secretWords } from "@cawco/core/words/secret-files";
import { workWords } from "@cawco/core/words/work";
import { heldWords, holdingWords } from "@cawco/core/words/workspace-holding";
import type {
  CarryLeft,
  ChangedPath,
  FolderRemake,
  IgnoredSaved,
  OutputsListed,
  WorkspaceArchive,
  WorkspaceArchived,
  WorkspaceChanges,
  WorkspaceCheckout,
  WorkspaceCommit,
  WorkspaceCut,
  WorkspaceFirstSession,
  WorkspaceFolders,
  WorkspaceHolding,
  WorkspaceKind,
  WorkspaceLanded,
  WorkspaceRef,
  WorkspaceUnlanded,
} from "@cawco/core/workspace/controls";
import {
  type CONTROL_WORKSPACE_AT,
  type CONTROL_WORKSPACE_BUNDLE,
  type CONTROL_WORKSPACE_CREATE,
  type CONTROL_WORKSPACE_LAND,
  CutCommitGone,
  CutNever,
  holdsNothing,
} from "@cawco/core/workspace/controls";
import { workspaceIdKindOf } from "@cawco/core/workspace-id";
import {
  cawcoWrote,
  excludedPaths,
  IGNORED_STATUS,
} from "@cawco/core/workspace-policy";
import { keepWritten } from "@cawco/core/written-folders";
import { namedAndMore } from "@cawco/providers/names";
import { quote } from "@cawco/providers/quote";
import { Effect } from "effect";
import { z } from "zod";
import { stopWorkspaceBoundary, whileBoundaryClosed } from "./boundary/control";
import { addAccount, addSpill } from "./boundary/decisions";
import { ensureBoundary } from "./boundary/ensure";
import { refuseShortOfWorkspace } from "./boundary/host-needs";
import { setProject } from "./boundary/looks";
import { closeUnderWay, isStarting } from "./boundary/state";
import { closeBoundary, removeWorkspaceDirs } from "./boundary/stop";
import { tell } from "./boundary/tell";
import { heldBy, runsIn } from "./boundary/watch";
import {
  type Bytes,
  bytesOf,
  filesUnder,
  forEach,
  holdsFiles,
  onDisk,
  openToOwner,
  pathIn,
  permissionsOf,
  realPathOf,
  runBytes,
  shown,
  statAt,
  textOf,
} from "./byte-names";
import {
  type Apart,
  againOf,
  begunKept,
  bytesPart,
  type CarrySource,
  CHANGED_TREE,
  carryFolder,
  carryReadme,
  carrySteps,
  changesOf,
  copyApart,
  copyStrays,
  copyToPart,
  type Deleted,
  deletedFile,
  flushedWhole,
  IGNORED_DIR,
  keptFolder,
  keptWith,
  madeWhole,
  marksFile,
  marksIn,
  openToOwn,
  ownFilesOnly,
  partAt,
  readmeOf,
  settleCarries,
} from "./carry";
import { putChangesBack, putWorkBack } from "./carry-back";
import { leftToOlder, notesForOlder, type PastOlder } from "./carry-older";
import { poolSourceOf, prepareClone } from "./clone";
import {
  type Carried,
  type Flagged,
  keepCloneHistory,
  putCloneHistory,
  putCommits,
  readCarried,
} from "./clone-history";
import { folderEntries } from "./conversation-store";
import {
  answerFile,
  cutShortOf,
  keepPutBack,
  tellPutBack,
  wholeForArchive,
  wholeToGoOn,
} from "./cut-short";
import { runPromise } from "./daemon-runtime";
import { cutNoRoom } from "./disk-full";
import { putEarlierWork } from "./earlier-work";
import { isAccess } from "./file-attributes";
import { firstSessionOf, firstSpill, spillAway } from "./first-session";
import { placedAsMade } from "./fleet";
import { dropPlaceSet } from "./fleet-place-set";
import {
  executable,
  folderModeAt,
  foldersAbove,
  isRemade,
} from "./folder-inventory";
import { keepNamed, landChanges, readChanges } from "./folder-landing";
import { type Marks, marksOf, putMarks } from "./folder-marks";
import { folderWorkOf } from "./folder-work";
import { whatStandsAt } from "./found-folder";
import { expandHome } from "./fs";
import {
  hubGitEnv,
  hubRepo,
  hubRepoOf,
  isHubRemote,
  originGitEnv,
  rootCommitOf,
} from "./git/hub-remote";
import { keepBothIn } from "./git/keep-both";
import { type DeclaredLfs, LFS_FILTERS, NO_LFS_FILTERS } from "./git/lfs";
import { copyLargeFiles, lackedLargeFiles, lfsStoreOf } from "./git/lfs-store";
import {
  type CopyRunner,
  type Git,
  GitExited,
  gitLive,
  hostGit,
} from "./git/run";
import { configEnv, useHubCredentialHelper } from "./git-credential";
import {
  filledSubmodules,
  INDEX_LISTING,
  type IndexEntry,
  indexOf,
  unrestedIn,
  unrestedWords,
} from "./git-rest";
import {
  declaredLfs,
  marksLfs,
  outsideLfs,
  pulledInside,
  STANDING,
} from "./host-lfs";
import { outputsListed } from "./host-scratch";
import { fillEveryPool, fillFromPool } from "./host-store-fill";
import { cloneStores, storesCloned, storesCloning } from "./host-stores";
import { runHubCommand } from "./hub-command";
import { fetchLargeFiles } from "./hub-git";
import {
  dropCarry,
  dropKept,
  giveCutShortBack,
  giveIgnoredBack,
  type IgnoredTop,
  ignoredIn,
  ignoredRecord,
  keptOf,
  markOffered,
  putEarlierBack,
  putIgnoredBack,
  takeAllAgain,
  takeIgnored,
} from "./ignored-files";
import {
  createdAt,
  cutMade,
  cutMark,
  markCut,
  ownCutProblem,
} from "./interrupted-cut";
import {
  asidesOf,
  type BaselineFrom,
  baselineOf,
  type FolderWork as ChangeWork,
  caughtUp,
  endView,
  ensureView,
  finishRemoval,
  goneSince,
  goOnFrom,
  halvesOf,
  keepBegun,
  type Layer,
  type LayerForm,
  layerDir,
  layerOf,
  makeLayer,
  markMade,
  ownFolderSync,
  type Respelled,
  readLayer,
  removalBegun,
  removeLayer,
  uppersAlone,
  viewArgv,
  viewPath,
  type WrittenFrom,
  workOf,
  writtenFrom,
} from "./layer";
import { watchEveryWorkspace } from "./lockfile-watch";
import {
  borrowFromPool,
  conversionOf,
  poolFirst,
  poolGitEnv,
  reclaimPools,
} from "./object-pool";
import {
  configPutBack,
  configRefusal,
  configWithheld,
  type LaidConfig,
  OWN_OBJECTS,
  withheldAmong,
} from "./own-config";
import { inRepository } from "./own-folder-git";
import { keepUnread, newsSaid, readBefore, tellUnread } from "./read-first";
import { fromPromise } from "./rejected";
import { removeTree } from "./remove-tree";
import { repoTop } from "./repo-top";
import { retireWorkspaceCache } from "./retired-cache";
import {
  deletedSecrets,
  isOwnSecret,
  OWN,
  type Placed,
  placeSecrets,
} from "./secret-files";
import { ranIn } from "./seen-folders";
import { errorText } from "./session-log";
import { hostGitProblem } from "./session-made";
import { keeperChildren } from "./sessiond-client";
import { noRepositoryAt, straysIn } from "./stand-ins";
import { copyAway, PlaceAway, placeAway, refuseAwayAt } from "./start-folder";
import { isUnspoken } from "./text-names";
import { mocksChanged } from "./ui-mocks";
import { otherAt, ownerAt } from "./whose-folder";
import { cutting, isBeingCut } from "./workspace-cuts";
import {
  cloneHolding,
  type MadeBy,
  madeBy,
  workspaceRefs,
} from "./workspace-records";

const SYMREF = /^ref: refs\/heads\/(\S+)\tHEAD$/mu;

/**
 * The git a new clone at `path` checks out `start` with when its tree marks
 * files for LFS, git-lfs held to one endpoint whatever the branch's
 * `.lfsconfig` says (host-lfs.ts): the project's `declared` one with its
 * connection's credential, else the origin's own. A hub origin's comes
 * from its repository's LFS on the hub with this machine's credential, and
 * git-lfs's filters named here, whatever this machine's own config names;
 * an outside origin's runs with this machine's own filters and credential
 * helpers, held as every outside origin's is (host-lfs.ts `outsideLfs`). A
 * hub origin's checkout is never so refused: its `lfs.url` and
 * `lfs.pushurl` are pinned in git's own environment config (move.ts
 * `hubGitEnv`), and "Settings from Git configuration files override the
 * `.lfsconfig` file" (git-lfs-config(5)), so no `.lfsconfig` moves it; its
 * large files come from the project's own repository on the hub (probe-kit
 * landing-cutoff E, where a landed `.lfsconfig` naming another project's
 * repository left a workspace cut after it with pointers).
 *
 * An outside origin that only a session named (`foreign`) is read as anyone
 * reads it: its own endpoint, no login of this machine's, nothing the project
 * declared, and git-lfs's filters named here, as the person's config is not
 * read. A file its server doesn't give so stays a pointer. On a machine
 * without git-lfs every large file does. `untold` answers what the session is
 * to be told of those, once they are laid.
 */
const lfsCheckout = async ({
  declared,
  foreign,
  hub,
  path,
  plain,
  projectId,
  start,
}: {
  declared: () => Promise<DeclaredLfs | undefined>;
  foreign: boolean;
  hub: string | undefined;
  path: string;
  plain: Git;
  projectId: string | undefined;
  start: string;
}): Promise<LfsCheckout> => {
  const origin = hub ?? (await plain(path, "remote", "get-url", "origin"));
  const env = originGitEnv(origin, foreign);
  const withConfig = (pairs: [string, string][]): Git =>
    gitLive({ ...env, ...configEnv(pairs, env) });
  if (!Bun.which("git-lfs")) {
    return {
      git: withConfig(NO_LFS_FILTERS),
      untold: () => Promise.resolve([lfsWords.notInstalled]),
    };
  }
  const nothing = () => Promise.resolve([]);
  if (hub) {
    return {
      git: gitLive(hubGitEnv(hub, LFS_FILTERS, await declared())),
      untold: nothing,
    };
  }
  const { pins, refused } = await outsideLfs({
    asStranger: foreign,
    clone: path,
    declared: foreign ? undefined : await declared(),
    origin,
    projectId,
    reads: [start, STANDING],
  });
  if (!foreign) {
    return { git: withConfig(pins), untold: nothing };
  }
  return {
    git: withConfig([
      ...pins,
      ...LFS_FILTERS,
      ["lfs.skipdownloaderrors", "true"],
    ]),
    untold: async () => {
      const lacked = await lackedLargeFiles(join(path, ".git"), start);
      if (lacked === 0) {
        return [];
      }
      const from = refused && (await pulledInside(path, start, origin));
      return [from ? lfsWords.elsewhere(from) : lfsWords.notGiven(lacked)];
    },
  };
};

/** What checks out a commit with large files ({@link lfsCheckout}). */
interface LfsCheckout {
  git: Git;
  untold: () => Promise<string[]>;
}

/**
 * The branch a workspace of `repo`, whose `origin` is the hub, is cut from
 * and lands on: the one the hub's repository names as its HEAD, when the hub
 * has it; otherwise the branch `repo` is on, pushed to the hub now with its
 * large files (as a move's snapshot goes: `git lfs push`, then `git push`),
 * which the hub then names as its HEAD (git-remote.ts). A project that never
 * had a remote, or one a move brought only `cawco/move/*` branches of, has
 * no default branch on the hub until this.
 */
const hubBase = async (
  git: Git,
  repo: string,
  lfsGit: () => Promise<Git>
): Promise<string> => {
  const listed = await git(repo, "ls-remote", "--symref", "origin");
  const named = SYMREF.exec(listed)?.[1];
  const refs = new Set(listed.split("\n").map((line) => line.split("\t")[1]));
  if (named && refs.has(`refs/heads/${named}`)) {
    return named;
  }
  const branch = await git(repo, "symbolic-ref", "--short", "HEAD").catch(
    (error: Error) => {
      throw new Error(
        `${repo} is on no branch, and the hub's remote of its project has no default branch yet to cut a workspace from: check out its main branch and delegate again.`,
        { cause: error }
      );
    }
  );
  if (await marksLfs(git, repo, `refs/heads/${branch}`)) {
    await (
      await lfsGit()
    )(repo, "lfs", "push", "origin", `refs/heads/${branch}`);
  }
  // `--no-verify`: the repository's own pre-push hooks are for its own pushes.
  await git(
    repo,
    "push",
    "--no-verify",
    "-q",
    "origin",
    `refs/heads/${branch}:refs/heads/${branch}`
  );
  // The branch tracks the hub's: a plain `git pull` there brings landed work in.
  const tracked = await git(repo, "config", "--get", `branch.${branch}.remote`)
    .then(Boolean)
    .catch(() => false);
  if (!tracked) {
    await git(repo, "config", `branch.${branch}.remote`, "origin");
    await git(repo, "config", `branch.${branch}.merge`, `refs/heads/${branch}`);
  }
  console.info(
    `[workspace] ${repo}: ${branch} pushed to the hub's remote, its default branch${tracked ? "" : ", and tracks it"}`
  );
  return branch;
};

/** Each source repository's {@link inSource} work in flight: the last of its queue. */
const sourcing = makeKeyedLock<string>();

/**
 * `work` on source repository `repo`, one at a time per repository, by
 * every process on this computer. A workspace's create may write the
 * source's own `.git/config` (its `origin`, the hub's credential helper, a
 * pushed branch's tracking) and push its branch as the hub's first;
 * workspaces cut at once from one repository (a group of delegates, a
 * routine's runs) each did so side by side, and git refused all but one:
 * "could not lock config file .git/config: File exists" (scratch fleet, 20
 * delegates at once, 2026-10-15), or "reference already exists" for the
 * push. Queued, each later one finds what the first wrote. Within this agent
 * they queue here; another process readying the same repository (a second
 * agent whose place is the same checkout, as two machines of a scratch fleet
 * on one computer are: link-under-load lane 2, 2026-10-20) is waited for on
 * the lock of the repository's git directory ({@link holdingSource}).
 */
export const inSource = <T>(repo: string, work: () => Promise<T>): Promise<T> =>
  sourcing.run(repo, () => holdingSource(repo, work));

/**
 * `work` holding the lock of source repository `repo`'s git directory
 * (`flock(2)` on the directory itself, so nothing is written into it), once
 * any other process holding it lets it go: the kernel lets a holder's lock
 * go as its process ends, and a holder's git runs only while it writes or
 * works (git/run.ts `gitLive`), so the wait ends.
 */
const holdingSource = async <T>(
  repo: string,
  work: () => Promise<T>
): Promise<T> => {
  const gitDir = gitPathOf(await gitLive()(repo, ...COMMON_ASKED));
  const fd = openDirLock(gitDir);
  try {
    await lockWhenFree(fd);
    return await work();
  } finally {
    unlock(fd);
  }
};

/** The URL `origin` has in the repository at `root`; undefined where it names none, or is no repository. */
const originAt = async (root: string): Promise<string | undefined> => {
  // Refused by its config, it names none that counts.
  const ran = await hostGit(root, ["remote", "get-url", "origin"]).catch(
    () => undefined
  );
  return ran?.exitCode === 0 ? ran.text().trim() : undefined;
};

/**
 * Whether the `origin` of the repository at `root`, which `made` made, is only
 * a session's word, so that what it holds is trusted by nobody (core
 * object-pool.ts `foreign`): any but the one of the workspace that session
 * worked in, whose config no session writes, and that one too where it is
 * foreign itself.
 */
const isForeign = async (
  root: string,
  { workspace }: MadeBy
): Promise<boolean> => {
  if (!workspace || (await createRecordOf(workspace.id))?.foreign) {
    return true;
  }
  const own = await originAt(workspace.path);
  return own === undefined || own !== (await originAt(root));
};

/** The hub's repository of project `projectId` for a repository that a session made at `repoRoot`: one of its own, by its root commit. The project's main one is the person's repository's ({@link hubRepoOf}). */
const sessionHubRepo = async (
  repoRoot: string,
  projectId: string
): Promise<string> => {
  const root = await rootCommitOf(repoRoot);
  if (!root) {
    throw new CutNever(
      `${repoRoot} has no commit yet, so no workspace is cut from it: commit there, then ask again.`
    );
  }
  return hubRepo({ projectId, root });
};

const WEB_URL = /^https?:\/\//iu;

/** How git says that a repository on the web is not there for whoever asks with no login: it wants one, or answers as though there were none (remote-curl.c, http.c). A server that does not answer, or fails, is another matter. */
const NOT_OPEN =
  /Authentication failed for|could not read Username for|repository '[^']*' not found|returned error: 40[134]\b/u;

/** Whether a workspace may be cut from `origin`, which only the session that made `repoRoot` named: one on the web, read as anyone reads it (git/hub-remote.ts `originGitEnv`), or the hub's own for it. */
const mayRead = async (
  origin: string,
  repoRoot: string,
  projectId: string | undefined
): Promise<boolean> =>
  isHubRemote(origin)
    ? projectId !== undefined &&
      origin === (await sessionHubRepo(repoRoot, projectId))
    : WEB_URL.test(origin);

/**
 * Readies source repository `repoRoot` for a workspace cut from it, inside
 * {@link inSource}: its `origin` (the hub's remote of it in `projectId` when
 * it has none, {@link hubRepoOf}), the hub's credential helper in its config when that is the hub and
 * `source` (another workspace's clone, whose config is that workspace's) is
 * none, and the branch the workspace starts from ({@link hubBase}). Where a
 * session made the repository and only it named the `origin` (`foreign`,
 * {@link isForeign}), that is an address anyone may read on the web, or the
 * hub's own repository for it, never the project's main one. `hub` is
 * that origin's URL when it is the hub's, and `env` what every git that
 * reaches `origin` runs under (git/hub-remote.ts `originGitEnv`); a push of its large files, the one
 * git-lfs run here, is held to the project's `declared` endpoint when it
 * has one, asked only then.
 */
const readySource = (
  repoRoot: string,
  projectId: string | undefined,
  { foreign, isMade }: Pick<Source, "foreign" | "isMade">,
  declared: () => Promise<DeclaredLfs | undefined>
): Promise<{
  env: Record<string, string>;
  hub: string | undefined;
  known: string | undefined;
  origin: string;
}> =>
  inSource(repoRoot, async () => {
    const plain = gitLive();
    // A workspace starts from origin's default branch and lands there.
    let origin = await plain(repoRoot, "remote", "get-url", "origin").catch(
      () => undefined
    );
    if (!origin) {
      if (!projectId) {
        throw new Error(
          `${repoRoot} has no origin remote and belongs to no project, so it has no hub remote to cut a workspace from. Delegate from a session in a project, or add a remote with \`git remote add origin <url>\`, and delegate again.`
        );
      }
      origin = foreign
        ? await sessionHubRepo(repoRoot, projectId)
        : hubRepo(await hubRepoOf(repoRoot, projectId));
      await plain(repoRoot, "remote", "add", "origin", origin);
      console.info(
        `[workspace] ${repoRoot} had no origin: ${origin}, the hub's remote of it in project ${projectId}, is its origin now`
      );
    }
    if (foreign && !(await mayRead(origin, repoRoot, projectId))) {
      throw new CutNever(
        `${repoRoot} is a repository that a session made or cloned, and its origin ${origin} is no address on the web that anyone may read, so no workspace is cut from it. Give it an https:// origin, or hand its files over as inputs.`
      );
    }
    // The person's own checkout keeps both copies of a binary file two
    // sides changed (git/keep-both.ts); another workspace's clone is that
    // workspace's own.
    if (!isMade) {
      await keepBothIn(repoRoot, { config: true });
    }
    // A clone of a workspace's clone reaches the hub as that workspace does.
    const hub = isHubRemote(origin) ? origin : undefined;
    if (hub && !isMade) {
      useHubCredentialHelper(repoRoot);
    }
    const known = hub
      ? await hubBase(gitLive(hubGitEnv(hub)), repoRoot, async () =>
          gitLive(hubGitEnv(hub, [], await declared()))
        )
      : undefined;
    return { env: originGitEnv(origin, foreign), hub, known, origin };
  });

/**
 * How this process reaches a workspace's copy ({@link accessOf}): its
 * layer, a path of the copy as this process reads and writes it, and an
 * argv run in the copy, in a directory there, with the directory its spawn
 * starts in.
 */
interface CopyAccess extends CopyRunner {
  at: (path: string) => string;
  /** What git says of the clone it can't read any more ({@link gitDamage}): it is read as a folder of files. */
  damage?: string;
  layer: Layer;
}

/**
 * `workspace`'s copy as this process reaches it: through its view's
 * namespace on Linux (layer.ts `viewArgv`, `viewPath`), started for this
 * when nothing holds it; its own folder on macOS and for a repository's
 * clone. Nothing when it has no copy there.
 */
const accessOf = async (
  workspace: WorkspaceRef
): Promise<CopyAccess | undefined> => {
  const layer = await layerOf(workspace.id, workspace.path);
  return layer ? await accessTo(workspace, layer) : undefined;
};

/** {@link accessOf}, refused for a workspace with no copy there. */
const accessOrThrow = async (workspace: WorkspaceRef): Promise<CopyAccess> => {
  const access = await accessOf(workspace);
  if (!access) {
    throw new Error(
      `workspace ${workspace.id} has no copy at ${workspace.path}`
    );
  }
  return access;
};

/** {@link accessOf} for `workspace`'s `layer`, read already. */
const accessTo = async (
  workspace: WorkspaceRef,
  layer: Layer
): Promise<CopyAccess> => {
  if (layer.form !== "overlay") {
    return {
      layer,
      at: (path) => path,
      run: (cwd, argv) => ({ argv: [...argv], cwd }),
    };
  }
  const pid = await ensureView(workspace.id, layer);
  return {
    layer,
    at: (path) => viewPath(pid, path),
    run: (cwd, argv) => ({ argv: viewArgv(pid, cwd, argv), cwd: "/" }),
  };
};

/** The project's rows placed in workspace `id`'s `path`; a failure is said, and its sessions start without them. */
const placeProjectRows = (
  id: string,
  path: string,
  projectId: string,
  placeRows: CreateAsked["placeRows"]
): Promise<void> =>
  placeRows(path, projectId).catch((error: unknown) =>
    console.warn(
      `[workspace] ${id}: its project's rows were not placed in ${path}, so its sessions start without them: ${error instanceof Error ? error.message : String(error)}`
    )
  );

/**
 * What workspace `id`'s boundary reads from its first start, cut at `path`:
 * the user layer of `account`, the Claude account its first session launches
 * on, the folder of project `projectId`, and the spill folder of that session
 * `first` (first-session.ts), each as the hub named it, so the session's spawn
 * finds the boundary's form unchanged. That folder is not made while the store
 * of conversations it is in is away ({@link spillAway}): the session's start
 * waits for that store, keeps what it was sent, and makes it then.
 */
const placeFirst = async (
  id: string,
  path: string,
  {
    account,
    first,
    projectId,
  }: Pick<CreateAsked, "account" | "first" | "projectId">
): Promise<void> => {
  const named = account || null;
  if (named) {
    await addAccount(id, named);
  }
  if (projectId) {
    await setProject(id, projectId);
  }
  const spill = await firstSpill(id, path, named, firstSessionOf(first));
  if (!spill) {
    return;
  }
  const away = await spillAway(spill, Boolean(first?.resume));
  if (away === undefined) {
    await addSpill(id, spill);
  } else {
    console.info(
      `[workspace] ${id}: made without the folder its session saves tool results in, which its start makes: ${away}`
    );
  }
};

/** This agent's start-up pass over what its last process left unfinished ({@link clearUnfinished}): every create waits for it. */
let unfinishedCleared: Promise<void> = Promise.resolve();

/**
 * At this agent's start, before any create: what its last process left
 * unfinished (an install's restart, a crash or a full disk cut it short) is
 * cleared, as a failed create is (an `unmade` archive: the copy, the state
 * and scratch dirs), and the hub, told the create was not run again
 * (request-record.ts), makes it whole at the next. A folder's layer left
 * unmade (layer.json `made` false) always goes. A clone's cut left marked
 * under way (interrupted-cut.ts `cut.json`) goes when its path holds nothing
 * but what that cut writes ({@link ownCutProblem}), so its husk never waits
 * for the next ask; one whose path holds anything else is left as it is and
 * said, and its next cut is refused naming what is there. Never throws.
 */
export const clearUnfinished = (): Promise<void> => {
  unfinishedCleared = sweepUnfinished();
  return unfinishedCleared;
};

/**
 * {@link clearUnfinished}'s pass, the object pools no workspace borrows from
 * last (object-pool.ts `reclaimPools`), before any cut is served; never
 * throws.
 */
const sweepUnfinished = async (): Promise<void> => {
  await clearEachUnfinished();
  await reclaimPools();
  // The host's stores filled from each repository's default branch, then
  // every workspace's lockfiles watched, each filling from what it holds
  // now: in the background, as a fill may download (host-store-fill.ts).
  fillEveryPool()
    .then(() => watchEveryWorkspace())
    .catch((error: unknown) =>
      console.warn(
        `[stores] the host's stores were not filled as the agent started: ${error instanceof Error ? error.message : String(error)}`
      )
    );
  // The package cache workspaces shared before, once nothing binds it: in
  // the background, as it may hold tens of gigabytes.
  retireWorkspaceCache().catch((error: unknown) =>
    console.warn(
      `[workspace] the package cache workspaces shared before could not be removed: ${error instanceof Error ? error.message : String(error)}`
    )
  );
};

/** Workspace `id`'s removal finished, when an agent's end cut it short (layer.ts `removalBegun`); its archive's answer stays for the hub that asks again ({@link answerFile}). Answers whether one was. */
const finishBegun = async (id: string): Promise<boolean> => {
  const path = await removalBegun(id, await createdAt(id)).catch(
    () => undefined
  );
  if (path === undefined) {
    return false;
  }
  await archiveWorkspace({
    id,
    path,
    unlanded: "keep",
  } satisfies WorkspaceArchive);
  console.info(
    `[workspace] ${id}: its copy at ${path} was being deleted when this machine's agent ended, and the rest of it is gone now`
  );
  return true;
};

/** Each workspace's unfinished create or removal cleared ({@link clearUnfinished}); never throws. */
const clearEachUnfinished = async (): Promise<void> => {
  const ids = await readdir(workspacesDir()).catch(() => []);
  for (const id of ids) {
    try {
      if (await finishBegun(id)) {
        continue;
      }
      const layer = await readLayer(id).catch(() => undefined);
      if (layer?.kind === "folder") {
        // A build from before the list landed there and noted nothing.
        await keepWritten("folder", [layer.folder]);
      }
      if (layer && !layer.made) {
        await archiveWorkspace({
          id,
          path: layer.path,
          unlanded: "unmade",
        } satisfies WorkspaceArchive);
        console.info(
          `[workspace] ${id}: its layer of ${layer.folder}, cut short when this agent's last process ended, is cleared; its next create makes it whole`
        );
      } else if (!layer) {
        await clearInterrupted(id);
        await ignoredReturned(id);
      }
    } catch (error) {
      console.warn(
        `[workspace] ${id}: what its unfinished create left could not be cleared: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }
};

/** The ignored files of workspace `id`'s clone back in it, when its put-away had taken them and this agent's last process ended before the clone went (ignored-files.ts `giveCutShortBack`). */
const ignoredReturned = async (id: string): Promise<void> => {
  const [path, cut] = await Promise.all([
    createdAt(id),
    lstat(workspaceCreateFile(id)).catch(unlessGone(undefined)),
  ]);
  if (
    path &&
    cut &&
    (await layerOf(id, path))?.kind === "repo" &&
    !(await cutMark(id))
  ) {
    await giveCutShortBack(id, path, cut.mtimeMs);
  }
};

/** Workspace `id`'s cut, when its mark says this agent's last process left it under way: cleared when its path holds only what it writes. */
const clearInterrupted = async (id: string): Promise<void> => {
  let mark: Awaited<ReturnType<typeof cutMark>>;
  try {
    mark = await cutMark(id);
  } catch (error) {
    console.warn(
      `[workspace] ${id}: its cut mark could not be read, so its cut is left as it is: ${error instanceof Error ? error.message : String(error)}`
    );
    return;
  }
  if (!mark) {
    return;
  }
  const there = await lstat(mark.path).catch(() => undefined);
  const problem = there
    ? await ownCutProblem(mark, await recordedPool(id).catch(() => undefined))
    : undefined;
  if (problem) {
    console.warn(
      `[workspace] ${id}: its cut at ${mark.path} was cut short when this agent's last process ended, and is left as it is: ${problem}`
    );
    return;
  }
  await archiveWorkspace({
    id,
    path: mark.path,
    unlanded: "unmade",
  } satisfies WorkspaceArchive);
  console.info(
    `[workspace] ${id}: its cut at ${mark.path}, cut short when this agent's last process ended, is cleared; its next cut is made whole`
  );
};

/**
 * At this agent's start, once {@link clearUnfinished}'s pass is done: each
 * repository workspace's clone that holds objects its origin's pool has, with
 * nothing running in it, made to borrow them and keep only its own
 * (object-pool.ts `borrowFromPool`). One that something runs in, whose
 * boundary is starting or closing, or that an archive is closing, is left
 * for its boundary's next cold start (boundary/ensure.ts). Begun, not
 * awaited: no create waits for it. Never throws.
 */
export const poolHeldClones = async (): Promise<void> => {
  try {
    await unfinishedCleared;
    for (const ref of await workspaceRefs()) {
      if (
        workspaceIdKindOf(ref.id) !== "clone" ||
        (await readLayer(ref.id).catch(() => undefined))
      ) {
        continue;
      }
      await borrowFromPool(ref, async () => {
        if (archiving.has(ref.id)) {
          return "an archive is closing it";
        }
        if (isBeingCut(ref.id)) {
          return "it is being cut";
        }
        if (isStarting(ref.id) || closeUnderWay(ref.id)) {
          return "its boundary is starting or closing";
        }
        return await runsIn(ref);
      });
    }
  } catch (error) {
    console.warn(
      `[workspace] the clones that hold what their object pool has could not all be looked at: ${error instanceof Error ? error.message : String(error)}`
    );
  }
};

/** Whether {@link clearUnmarkedHusks}' one pass has begun. */
let unmarkedSwept = false;

/**
 * Once per agent, at the hub's first answer to a beat that names its live
 * workspaces (`liveWorkspaces`, so they are known, boundary/watch.ts `heldBy`):
 * each clone a cut of a build before the cut mark (bada22d43) left behind, `create.json` naming its path and no
 * `cut.json`, cleared as a failed cut is (an `unmade` archive), when all of
 * these hold: its path is where a delegate's cut goes
 * (`~/.worktrees/<repo>-<id8>`, never a stage clone's); its HEAD is not on
 * `ws/<id8>`, the branch every whole cut checks out last, so it never got
 * that far; nothing holds it (no live work item, boundary, session process
 * or command: `heldBy`); and it holds nothing that is not on its remote
 * ({@link ownCutProblem} with its own `origin` as the source and a first
 * cut's start: no commit on a branch or stash past origin, and beside `.git`
 * only files of `origin/HEAD` as checkout writes them, or CawCo's). Such a
 * husk links the source's object files (git-clone(1) `--local`), and the
 * source's place denied each one: 4,342 of them stopped cockpit's Caw on
 * 2026-10-23. Anything else is kept, and said with why. Never throws.
 */
export const clearUnmarkedHusks = (): void => {
  // Every beat's answer names the live workspaces (`heldBy`): the first does.
  if (!unmarkedSwept) {
    unmarkedSwept = true;
    sweepUnmarked();
  }
};

/** {@link clearUnmarkedHusks}' pass; never throws. */
const sweepUnmarked = async (): Promise<void> => {
  try {
    await unfinishedCleared;
    const ids = await readdir(workspacesDir()).catch(() => []);
    for (const id of ids) {
      await clearUnmarked(id);
    }
  } catch (error) {
    console.warn(
      `[workspace] the clones that cuts of an earlier build left behind could not all be looked at: ${error instanceof Error ? error.message : String(error)}`
    );
  }
};

/** Workspace `id`'s clone, when a cut of a build before the mark left it ({@link clearUnmarkedHusks}). */
const clearUnmarked = async (id: string): Promise<void> => {
  if (
    workspaceIdKindOf(id) !== "clone" ||
    (await readLayer(id).catch(() => undefined)) ||
    (await cutMark(id).catch(() => undefined))
  ) {
    return;
  }
  const path = await createdAt(id);
  const id8 = shortId(id);
  const name = path ? basename(path) : "";
  if (
    !path ||
    dirname(path) !== expandHome("~/.worktrees") ||
    !name.endsWith(`-${id8}`) ||
    name.endsWith(`-stage-${id8}`) ||
    !(await lstat(path).catch(() => undefined))?.isDirectory()
  ) {
    return;
  }
  const head = await hostGit(path, ["symbolic-ref", "-q", "HEAD"]).catch(
    () => undefined
  );
  if (head?.exitCode === 0 && head.text().trim() === `refs/heads/ws/${id8}`) {
    return;
  }
  const keep = (why: string): void =>
    console.warn(
      `[workspace] ${id}: ${path} was left by a cut of an earlier build, and is kept: ${why}`
    );
  const held = await heldBy({ id, path });
  if (held) {
    keep(held);
    return;
  }
  const origin = await hostGit(path, [...ORIGIN_AS_SET]).catch(() => undefined);
  const source = origin?.exitCode === 0 ? origin.text().trim() : "";
  if (!source) {
    keep("its .git names no origin to hold its work");
    return;
  }
  const problem = await ownCutProblem(
    { path, source, at: null },
    await recordedPool(id).catch(() => undefined)
  );
  if (problem) {
    keep(problem);
    return;
  }
  await archiveWorkspace({
    id,
    path,
    unlanded: "unmade",
  } satisfies WorkspaceArchive);
  console.info(
    `[workspace] ${id}: ${path}, left by a cut of an earlier build and holding nothing that is not on its remote, is cleared`
  );
};

/** The refusal to make workspace `ref` where something that isn't its own stands: a sentence even where that can't be looked at. */
const inTheWay = async (ref: WorkspaceRef): Promise<Error> => {
  const { holds } = await whatStandsAt(ref.path).catch(() => ({
    holds: foundWords.unlisted,
  }));
  return new Error(foundWords.inTheWay(ref.path, await ownerAt(ref), holds));
};

/**
 * Something already at `path`, where workspace `id`'s cut (again, `at`)
 * makes its clone. A cut that fails takes its path with it unread (its
 * `unmade` archive), so a cut over someone's files would delete them
 * (9a220f37b's refusal). Cleared and cut again only when this agent's
 * records say a cut of this workspace's was made there (its mark, or the
 * `create.json` every cut writes first, all a build before the mark wrote)
 * and the folder holds nothing but what that cut writes
 * ({@link ownCutProblem}): one cut short, or one whole whose answer never
 * reached the hub. Anything else refuses the cut, saying whose it is where
 * a record here does, and is left as it is.
 */
const clearOwnCut = async (
  id: string,
  path: string,
  source: string,
  at: WorkspaceCut | null
): Promise<void> => {
  if (!(await lstat(path).catch(() => undefined))) {
    return;
  }
  const again = at ? " again" : "";
  const mark = await cutMark(id).catch(() => undefined);
  const isRecorded = mark?.path === path || (await createdAt(id)) === path;
  // Another's comes first: a clean clone of the same repository would read as this one's cut.
  if (!isRecorded || (await otherAt({ id, path }))) {
    throw await inTheWay({ id, path });
  }
  const problem = await ownCutProblem(
    mark?.path === path ? mark : { path, source, at },
    await recordedPool(id).catch(() => undefined)
  );
  if (problem) {
    throw new Error(foundWords.ownInTheWay(path, problem));
  }
  await archiveWorkspace({
    id,
    path,
    unlanded: "unmade",
  } satisfies WorkspaceArchive);
  console.info(
    `[workspace] ${id}: ${path} held only its own cut${again}, never finished; it is cleared and cut${again} now`
  );
};

/**
 * What folder workspace `id` already has where its create makes its layer
 * (again, `again`): a layer this agent began and never finished is cleared;
 * a whole layer that holds nothing of the delegate's is archived and made
 * again (a create whose answer never reached the hub). A whole layer that
 * holds work, or a folder at the Mac path that no record of this workspace
 * names, refuses the create, and is left as it is.
 */
const clearStaleLayer = async (
  id: string,
  path: string,
  again: boolean
): Promise<void> => {
  const layer = await readLayer(id).catch(() => undefined);
  if (layer) {
    const archived = await archiveWorkspace({
      id,
      path: layer.path,
      unlanded: layer.made ? "keep" : "unmade",
    } satisfies WorkspaceArchive);
    if (archived.held) {
      throw new Error(
        `workspace ${id} cannot be made${again ? " again" : ""}: its copy at ${layer.path} holds ${holdingWords(archived.held)}, so it is left as it is`
      );
    }
    return;
  }
  if (
    process.platform !== "linux" &&
    (await lstat(path).catch(() => undefined))
  ) {
    throw await inTheWay({ id, path });
  }
};

/** What a create is handed besides the folder: the hub's names for the workspace's first session and its project. */
interface CreateAsked {
  account: string | null;
  /** Its work begins now, as the hub says ({@link CONTROL_WORKSPACE_CREATE}). */
  begins: boolean;
  first: WorkspaceFirstSession | null;
  /** Told once the workspace waits for its clones of the host's package stores alone. */
  gettingStores: () => void;
  placeRows: (cwd: string, projectId: string) => Promise<void>;
  projectId: string | undefined;
}

/** macOS: workspace `id`'s clones of the host's package stores begun beside the rest of its cut (host-stores.ts `cloneStores`), which waits for them last ({@link storesReady}). */
const beginStores = (id: string): void => {
  if (process.platform === "darwin") {
    cloneStores(id).catch((error: unknown) =>
      console.warn(
        `[stores] ${id}: its clones of the host's stores were not made, and are tried again as its boundary starts: ${error instanceof Error ? error.message : String(error)}`
      )
    );
  }
};

/** Workspace `id`'s clones that {@link beginStores} began, made; `waiting` is told when they are not yet. One that failed is its boundary's start to make again. */
const storesReady = async (id: string, waiting: () => void): Promise<void> => {
  if (storesCloning(id)) {
    waiting();
    await storesCloned(id);
  }
};

/**
 * {@link CONTROL_WORKSPACE_CREATE}: a private copy of the folder `cwd` is
 * in, of one of two kinds, chosen by the folder's git top level
 * ({@link kindAt}): a folder in a git repository (its root, a linked
 * worktree, or any folder in its work tree, which is the repository's) gets
 * a clone of its own on `ws/<id8>` ({@link cutClone}); any other folder gets
 * its layer ({@link makeFolderLayer}: on Linux the folder itself, seen
 * through the workspace's own view; on macOS an APFS clone at
 * `~/.worktrees/<name>-<id8>`). Then its boundary. Nothing of the person's
 * folder is written but a repository's `origin` and its tracking of the
 * hub's default branch, when it had none. A boundary that cannot start
 * takes the copy with it. `account` is the Claude account the workspace's
 * first session launches on, placed by the hub before the copy is made: the
 * boundary starts reading that account's user layer, so the session's spawn
 * finds its form unchanged and hands nothing over (`boundaryFor`); `first`
 * is that session ({@link WorkspaceFirstSession}), whose spill folder the
 * boundary starts reading too (first-session.ts), so its spawn finds the
 * form unchanged and the boundary starts once. `placeRows` puts the rows of
 * `projectId` this agent holds into a copy of its own (session.ts
 * `placeClone`) before the boundary starts; a Linux view takes none, since
 * its path is the person's folder, which shows through it with the rows its
 * own place has. `at` makes a retired workspace again: a clone at the commit
 * its HEAD was on when it retired ({@link WorkspaceCut}), a folder's with the
 * files it had changed ({@link FolderRemake}), refused when its folder is a
 * repository now: a clone could take none of them. `begins`: its work begins
 * now ({@link makeFolderLayer}).
 */
export const createWorkspace = (
  making: Making,
  ...asked: ControlArgs<typeof CONTROL_WORKSPACE_CREATE>
): Promise<WorkspaceCheckout> => {
  const [, id] = asked;
  return cutting(id, () => createNow(making, ...asked));
};

/** What a create asks of the daemon it runs in. */
interface Making {
  gettingStores: (id: string) => void;
  placeRows: (cwd: string, projectId: string) => Promise<void>;
}

/** {@link createWorkspace}'s cut, which whatever reads the workspace waits for (workspace-cuts.ts). */
const createNow = async (
  { gettingStores, placeRows }: Making,
  ...[dir, id, projectId, account, at, first, begins]: ControlArgs<
    typeof CONTROL_WORKSPACE_CREATE
  >
): Promise<WorkspaceCheckout> => {
  // What this machine lacks first, before the folder is read at all.
  await refuseShortOfWorkspace("delegate");
  const asked: CreateAsked = {
    account: account ?? null,
    begins: begins ?? false,
    first: first ?? null,
    gettingStores: () => gettingStores(id),
    placeRows,
    projectId: projectId || undefined,
  };
  await unfinishedCleared;
  await finishBegun(id);
  // A hub that never heard where it comes back from names nowhere.
  const cut =
    at ??
    cutOfAnswer(await readRecord(answerFile(id), WorkspaceArchivedSchema));
  const found = await kindAt(dir);
  if (found.kind === "folder" && found.isMade) {
    // A view of it would go on showing what that session puts there, the
    // config a harness loads outside any boundary among it.
    throw new CutNever(
      `${found.folder} is a folder that a session made, and no git repository, so it cannot have a workspace. Hand its files over as inputs, or name a folder of the person's.`
    );
  }
  if (found.kind === "folder") {
    return await makeFolderLayer(id, found.folder, cut, asked);
  }
  if (cut && !("commit" in cut)) {
    throw new Error(
      workWords.notMadeAgain(shortId(id), found.folder, cut.carry)
    );
  }
  return await cutClone(id, found, cut, asked);
};

/** `path` at its real path, links followed; as given when it does not exist. Refused where a name on the way is no UTF-8: the hub, which names it from here on, would name another folder. */
const realFolder = async (path: string): Promise<string> => {
  const real = await realPathOf(path).catch(() => path);
  if (isUnspoken(real)) {
    throw new Error(
      `${path} leads to ${pathWords(real)}, whose name is not valid UTF-8, so it cannot have a workspace. Give it a name that is, then ask again.`
    );
  }
  return real;
};

/**
 * THE ONE CHOICE OF A WORKSPACE'S KIND: the folder a session at `dir` is
 * in, read by git (repo-top.ts `repoTop`). A folder git finds a work tree's
 * top level for (the repository's root, a linked worktree's, or the top
 * level above a folder in its work tree) is a repository's, and that top
 * level is what is cloned; a folder git finds in no repository is a folder,
 * itself at its real path. Refused while nothing is there, or its disk is
 * away ({@link PlaceAway}), for a path that is no folder, and for a
 * folder in a repository git does not read as a checkout (its config says
 * bare, its `.git` unreadable) or that git could not answer for (it went quiet):
 * none of those is a plain folder, whose workspace is a view of the live
 * folder itself. THE ONE CHOICE TOO OF WHAT THAT FOLDER IS TRUSTED WITH: the
 * person's own is taken at its word, and one a session made is not, wherever
 * it stands ({@link Source}). git runs in that one only once its config was
 * looked at (session-made.ts `hostGitProblem`).
 */
const kindAt = async (dir: string): Promise<Source> => {
  await refuseAwayAt(placeAway(dir));
  const real = await realFolder(dir);
  const info = await stat(real).catch(unlessGone(undefined));
  if (!info) {
    // A session's scratch goes with it for good. A clone may be cut again, or
    // its disk be back.
    const isScratch = (await madeBy(real)) && !(await cloneHolding(real));
    throw isScratch
      ? new CutNever(
          `${dir} is not there any more. A session made it, and it went with that session's files, so no workspace is cut from it.`
        )
      : new PlaceAway(workWords.folderMissing(dir));
  }
  if (!info.isDirectory()) {
    throw new Error(`${dir} is not a folder, so it cannot have a workspace`);
  }
  const problem = await hostGitProblem(real);
  if (problem && !isConfigUnread(problem)) {
    throw new CutNever(`${dir} cannot have a workspace: ${problem}`);
  }
  const top = await repoTop(real);
  const folder = top ?? real;
  const made = await madeBy(folder);
  return {
    folder,
    foreign: made !== undefined && (await isForeign(folder, made)),
    isMade: made !== undefined,
    kind: top ? "repo" : "folder",
  };
};

/** What a workspace is made of ({@link kindAt}). */
interface Source {
  folder: string;
  /** Whether a repository's `origin` is only a session's word ({@link isForeign}). */
  foreign: boolean;
  /** Whether a session made it (workspace-records.ts `madeBy`), and not the person. */
  isMade: boolean;
  kind: WorkspaceKind;
}

/**
 * A repository workspace: a clone of its own of `repoRoot` (clone.ts
 * `prepareClone`) at `~/.worktrees/<repo>-<id8>`, on `ws/<id8>` from the
 * remote's default branch as it stands now. A repository with no `origin`
 * gets the hub's remote of `projectId` as its `origin` (Projects spec §5.1:
 * "A project with no outside remote gets the hub as its remote"), and a
 * repository whose `origin` is the hub reaches it with this machine's
 * credential, env-only; the owner's own pulls and pushes there go through
 * `cawco git-credential`, named in its config ({@link readySource}). `cut`
 * cuts a retired workspace again at its own path (a function of its id), at
 * the commit its clone's HEAD was on when it retired and on the branch it
 * was on, tracking the default branch as a first cut does, with everything
 * its carry holds put back ({@link WorkspaceCut} `carry`, clone-history.ts,
 * carry-back.ts); what could not be is answered as `left`. A commit found
 * nowhere refuses it ({@link bringHead}), since a cut anywhere else would
 * leave it behind. Something already at the path
 * refuses any cut, and is left as it is, unless it is this workspace's own
 * cut cut short ({@link clearOwnCut}). One of a repository that a session
 * made, whose `origin` is only that session's word ({@link isForeign}), is
 * marked so in its record before anything is there: that origin is read as
 * anyone reads it, and the config its branches hold for a coding agent is
 * neither laid nor run (own-config.ts `configWithheld`). The cut is marked under way before it
 * writes anything at the path, and unmarked once it is whole
 * (interrupted-cut.ts).
 */
const cutClone = async (
  id: string,
  { folder: repoRoot, foreign, isMade }: Source,
  cut: WorkspaceCut | undefined,
  { account, first, gettingStores, placeRows, projectId }: CreateAsked
): Promise<WorkspaceCheckout> => {
  const id8 = shortId(id);
  const path = expandHome(`~/.worktrees/${basename(repoRoot)}-${id8}`);
  await refusePlacesAway(path, cut, [objectPoolsDir()]);
  const plain = gitLive();
  // Where the project's large files live is asked of the hub only once a
  // tree marks some ({@link marksLfs}): a repository with none needs no
  // endpoint, and asks nothing a machine may not be answered.
  let asked: Promise<DeclaredLfs | undefined> | undefined;
  const declared = (): Promise<DeclaredLfs | undefined> => {
    asked ??= declaredLfs(projectId);
    return asked;
  };
  const ready = await readySource(
    repoRoot,
    projectId,
    { foreign, isMade },
    declared
  );
  const { hub, known, env: remoteEnv } = ready;
  const authed = gitLive(remoteEnv);
  const branch = branchOf(id);
  const state = join(workspacesDir(), id);
  const started = Date.now();
  const carried = cut?.carry ? await carryOf(id, cut.carry) : undefined;
  // The HEAD it had, which its carry knows: what a cut cut short holds, and
  // is cleared with.
  const head = carried?.head ?? cut?.commit;
  const marked: WorkspaceCut | null =
    cut && head ? { branch: cut.branch, commit: head } : null;
  await clearedFor(id, path, () => clearOwnCut(id, path, repoRoot, marked));
  // This cut's own from its first moment: what someone put there since the
  // look above refuses it here, before anything that clears a failed cut.
  await makeFolder(dirname(path));
  await makeFolder(path, { exclusive: true });
  try {
    await makeFolder(state);
    // Before anything at the path: a cut this agent's end cuts short is
    // found its own and cleared, at its start or the next cut.
    await markCut(id, { path, source: repoRoot, at: marked });
    const pooled = await poolSourceOf(repoRoot, plain, isMade);
    if (pooled.origin !== ready.origin) {
      throw new Error(
        `the origin of ${repoRoot} changed from ${ready.origin} to ${pooled.origin} while a workspace was cut from it. Ask again.`
      );
    }
    const marks = foreign ? ({ foreign } as const) : {};
    beginStores(id);
    // Written before the clone: archive-by-id survives a lost reply or an
    // agent restart, and the pool it borrows is on record before anything
    // borrows it (its boundary's read grant, host git's check of its
    // alternates file, the pools' reclaim).
    await writeStateFile(
      workspaceCreateFile(id),
      JSON.stringify({
        ...marks,
        path,
        pool: pooled.pool,
      } satisfies CreateRecord)
    );
    const base = await prepareClone(
      pooled,
      path,
      plain,
      gitLive(poolGitEnv(remoteEnv)),
      known
    ).catch((error: Error) => {
      throw foreign && !hub && NOT_OPEN.test(error.message)
        ? new CutNever(
            `${repoRoot} is a repository that a session made or cloned, so its origin ${pooled.origin} is read as anyone reads it, with none of this machine's logins, and it does not open to everyone: ${error.message}. Name a checkout of the person's own to work on it.`,
            { cause: error }
          )
        : error;
    });
    if (carried) {
      // Until each file in it has the permissions its delegate gave it.
      await chmod(path, 0o700);
    }
    // The host's bun store filled from the default branch's lockfile the
    // pool just fetched, so this workspace and the next link what it holds:
    // in the background, as an install may download.
    fillFromPool(pooled.pool, `refs/remotes/origin/${base}`).catch(
      (error: unknown) =>
        console.warn(
          `[stores] the host's bun store was not filled from ${repoRoot}'s ${base}: ${error instanceof Error ? error.message : String(error)}`
        )
    );
    // The origin it was cut from, as this host read it from the source: the
    // one URL an archive refreshes origin's branches from ({@link refreshOrigin}).
    await writeStateFile(
      workspaceCreateFile(id),
      JSON.stringify({
        ...marks,
        path,
        origin: await plain(path, "remote", "get-url", "origin"),
        pool: pooled.pool,
      } satisfies CreateRecord)
    );
    let without: string | undefined;
    if (cut && head) {
      without = await bringHead({
        base,
        branch: cut.branch,
        carried,
        env: remoteEnv,
        git: authed,
        head,
        id,
        origin: pooled.origin,
        path,
      });
    }
    const start = head ?? `origin/${base}`;
    const { config, untold } = await laidOut({ id, path }, authed, {
      head,
      lfs: async () =>
        await lfsCheckout({
          declared,
          foreign,
          hub,
          path,
          plain,
          projectId,
          start,
        }),
      // On the branch it was on, or on none as it was.
      on: carried ? carried.branch : branch,
      start,
      upstream: cut && `origin/${base}`,
    });
    const unkept = carried ? await putCloneHistory(path, carried, plain) : [];
    const { placed, without: lacking } = await secretsCopied(
      id,
      repoRoot,
      path,
      carried
    );
    await placeFirst(id, path, { account, first, projectId });
    // The project's rows this agent holds, in the clone before its boundary
    // and first session start: nothing is asked of the hub, and the
    // boundary's form has them from its start.
    if (projectId) {
      await placeProjectRows(id, path, projectId, placeRows);
    }
    await storesReady(id, gettingStores);
    const boundary = await ensureBoundary({ id, path });
    const back = await allPutBack({ id, path }, repoRoot, carried, {
      kept: config.paths,
      placed,
    });
    for (const line of [...toTell(lacking, config), ...untold]) {
      await tell(id, line);
    }
    const left = [
      ...carryRefused(cut?.carry, carried, without),
      ...unkept,
      ...back.left,
    ];
    await placesSeen(path);
    console.info(
      `[workspace] ${id}: cut from ${repoRoot} (a clone) at ${path} on ${branch} in ${Date.now() - started} ms`
    );
    return {
      kind: "repo",
      repoRoot,
      path,
      branch,
      base,
      boundaryPid: boundary.pid,
      tmp: workspaceScratchDir(id),
      ...back.said,
      ...(left.length > 0 ? { left } : {}),
      ...(await settledOf(id)),
    };
  } catch (error) {
    throw await cutUndone(id, path, error, [
      dirname(path),
      objectPoolsDir(),
      state,
    ]);
  }
};

/**
 * Refuses a cut at `path` ({@link PlaceAway}) while a folder it writes to or
 * reads from is away: what holds the copies, the carries where `cut` names one,
 * and each of `also`. Asked before anything is made or read, as a folder made
 * in one's place stands in its way, and a carry that is not found reads as
 * one that is gone.
 */
const refusePlacesAway = async (
  path: string,
  cut: WorkspaceCut | FolderRemake | undefined,
  also: readonly string[] = []
): Promise<void> =>
  refuseAwayAt(
    copyAway(path),
    ...[...also, ...(cut?.carry ? [workspaceCarriesDir()] : [])].map(placeAway)
  );

/** What a clone at `path` was made with is there, each folder of it noted while it is a disk of its own (seen-folders.ts `ranIn`), whose empty folder is then known for what it is ({@link placeAway}). */
const placesSeen = async (path: string): Promise<void> => {
  for (const dir of [dirname(path), objectPoolsDir(), workspaceCarriesDir()]) {
    await ranIn(dir);
  }
};

/** What a cut that failed for `error` left at `path` taken away, and that error as it is said: a full disk of `places` by its name, read before what filled it goes. */
const cutUndone = async (
  id: string,
  path: string,
  error: unknown,
  places: readonly string[]
): Promise<unknown> => {
  const said = (await cutNoRoom(error, places)) ?? error;
  await archiveWorkspace({
    id,
    path,
    unlanded: "unmade",
  } satisfies WorkspaceArchive);
  return said;
};

/** `clear` run on what stands at `path`, where workspace `id`'s clone is cut: what an earlier cut had put back of its carries' ignored files goes into them first, and is given back when what stands there stays. */
export const clearedFor = async (
  id: string,
  path: string,
  clear: () => Promise<void>
): Promise<void> => {
  const giveBack = await takeAllAgain(id, path, await placedSecrets(id));
  try {
    await clear();
  } catch (error) {
    await giveBack();
    throw error;
  }
};

/** The secret files of the checkout at `repoRoot` copied into workspace `id`'s clone at `path`, on record as they were (secret-files.ts `placeSecrets`): none that its delegate had deleted, when it is cut again with `carried`. */
const secretsCopied = async (
  id: string,
  repoRoot: string,
  path: string,
  carried: Carried | undefined
): ReturnType<typeof placeSecrets> => {
  const before = carried && (await ignoredRecord(carried.folder));
  // Before any is there, so one a cut cut short left is known for CawCo's copy.
  const noted = (all: Placed): Promise<void> =>
    writeStateFile(secretsFile(id), JSON.stringify(all));
  const { placed, without } = await placeSecrets(repoRoot, path, {
    deleted: before?.deleted,
    noted,
  });
  await noted(placed);
  return { placed, without };
};

/**
 * What the carry `carried` has of the clone of `workspace` put in it, cut
 * again and its boundary running: its work (carry-back.ts `putWorkBack`), and,
 * once the cut is whole, so that nothing fails it any more and deletes the
 * clone with them, what git ignores and every permission ({@link putLast}).
 */
const allPutBack = async (
  workspace: WorkspaceRef,
  repoRoot: string,
  carried: Carried | undefined,
  { kept, placed }: { kept: readonly string[]; placed: Placed }
): Promise<{
  left: CarryLeft[];
  said: Pick<WorkspaceCheckout, "ignoredBack" | "restored">;
}> => {
  const back =
    carried &&
    (await putWorkBack(workspace, carried, {
      kept,
      placed: Object.keys(placed),
    }));
  await cutMade(workspace.id);
  await rm(answerFile(workspace.id), { force: true });
  const last = await putLast(workspace, repoRoot, carried?.folder, placed);
  if (carried) {
    await chmod(workspace.path, await folderModeAt(workspace.path));
  }
  return {
    left: [...(back?.left ?? []), ...last.left],
    said: {
      ...(back?.restored ? { restored: back.restored } : {}),
      ...(last.isKept ? { ignoredBack: true } : {}),
    },
  };
};

/**
 * The last of a clone of `workspace` cut again whole, from the carry `carry`
 * when it has one: what git ignored of it (ignored-files.ts
 * `putIgnoredBack`), then the permissions every entry had (folder-marks.ts
 * `putMarks`), each opened from its owner's alone to that, then what its
 * earlier carries still hold ({@link putEarlier}). Answers what could not be,
 * and each secret file of the checkout at `repoRoot` that changed there while
 * the clone, whose own version stands, was away; `isKept`, whether any carry
 * said what git ignored. Never throws: a failure stays in the carry.
 */
const putLast = async (
  { id, path }: WorkspaceRef,
  repoRoot: string,
  carry: string | undefined,
  placed: Placed
): Promise<{ isKept: boolean; left: CarryLeft[] }> => {
  const left: CarryLeft[] = [];
  const own: string[] = [];
  const attempt = async (
    failed: Omit<CarryLeft, "why">,
    act: () => Promise<void>
  ): Promise<void> => {
    try {
      await act();
    } catch (error) {
      left.push({ ...failed, why: errorText(error) });
    }
  };
  /** Which of the secret files are the delegate's, on record: none of them comes from the checkout again. */
  const noted = (secrets: readonly string[]): Promise<void> => {
    own.push(...secrets);
    return writeStateFile(
      secretsFile(id),
      JSON.stringify({
        ...placed,
        ...Object.fromEntries(own.map((file) => [file, OWN])),
      })
    );
  };
  let isKept = false;
  if (carry) {
    await attempt(
      { at: join(carry, IGNORED_DIR), what: carryWords.ignoredOnes() },
      async () => {
        isKept = (await ignoredRecord(carry)) !== undefined;
        const { changed, refused, secrets } = await putIgnoredBack(
          path,
          carry,
          placed
        );
        await noted(secrets);
        if (refused.length > 0) {
          left.push(stillThere(carry, refused));
        }
        const again = await filesUnder(bytesOf(againOf(carry)));
        if (again.length > 0) {
          left.push({
            at: againOf(carry),
            what: carryWords.ignoredOnes(namesOf(again)),
            why: carryWords.writtenMeanwhile,
          });
        }
        left.push(
          ...changed.map((file) => ({
            at: join(repoRoot, file),
            what: carryWords.checkoutSecret(file),
            why: carryWords.ownStands,
          }))
        );
      }
    );
    await attempt(
      { at: marksFile(carry), what: carryWords.permissions() },
      async () => {
        const marks = await marksIn(carry);
        const closed = marks ? await putMarks(bytesOf(path), marks) : [];
        if (closed.length > 0) {
          left.push({
            at: marksFile(carry),
            what: carryWords.permissions(
              namesOf(closed.map(({ entry }) => entry))
            ),
            why: carryWords.staysClosed,
          });
        }
      }
    );
  }
  await attempt(
    { at: workspaceCarriesDir(), what: carryWords.ignoredOnes() },
    async () => {
      const earlier = await putEarlierBack(id, path, carry);
      await noted(
        earlier.flatMap(({ back }) => back.map(textOf).filter(isOwnSecret))
      );
      left.push(
        ...earlier.flatMap(({ back, carry: from, refused }) => [
          ...(refused.length > 0 ? [stillThere(from, refused)] : []),
          // The agent that put it away last kept none, so said none of them.
          ...(back.length > 0 && !isKept
            ? [
                {
                  at: from,
                  what: carryWords.laterIgnored(namesOf(back)),
                  why: carryWords.olderKeptNone,
                },
              ]
            : []),
        ])
      );
      isKept ||= earlier.length > 0;
    }
  );
  return { isKept, left };
};

/** `paths` as words name them. */
const namesOf = (paths: readonly Bytes[]): string =>
  namedAndMore(paths.map((path) => pathWords(textOf(path))));

/** The ignored files `refused` that stay in the carry `carry`, as something else stands in the clone. */
const stillThere = (carry: string, refused: readonly Bytes[]): CarryLeft => ({
  at: join(carry, IGNORED_DIR),
  what: carryWords.ignoredOnes(namesOf(refused)),
  why: carryWords.somethingThere,
});

/**
 * A folder workspace: its layer of `folder`, a folder that is no
 * repository's (layer.ts `makeLayer`: on Linux the folder itself, seen
 * through the workspace's own view; on macOS an APFS clone at
 * `~/.worktrees/<name>-<id8>`), and its boundary. It lands by its change
 * set (folder-landing.ts). What the workspace already has is cleared
 * first, or refuses it ({@link clearStaleLayer}). Made again with a carry
 * (`cut`), the files it had changed are put in it (carry-back.ts
 * `putChangesBack`), and each the folder has otherwise since is answered with
 * both versions. Its baseline is the one its work began with (layer.ts
 * `baselineOf`). One is taken now only for work that begins now, which the
 * hub alone knows (`begins`): nothing on this machine says so of a workspace
 * that an agent of 0.1.17 or before put away with nothing in it. For any
 * other that has none, nothing says what the folder had, and each path its
 * work changes is a conflict. The
 * layer is recorded unmade before anything of it is made, and made once it is
 * whole.
 */
const makeFolderLayer = async (
  id: string,
  folder: string,
  cut: WorkspaceCut | FolderRemake | undefined,
  { account, begins, first, gettingStores, placeRows, projectId }: CreateAsked
): Promise<WorkspaceCheckout> => {
  const path =
    process.platform === "linux"
      ? folder
      : expandHome(`~/.worktrees/${basename(folder)}-${shortId(id)}`);
  await refusePlacesAway(path, cut);
  const state = join(workspacesDir(), id);
  const carry = cut?.carry ? ownCarry(id, cut.carry) : undefined;
  await clearStaleLayer(id, path, Boolean(cut));
  const began = await baselineOf(id, carry);
  const from = began === "none" && begins ? "new" : began;
  try {
    await makeFolder(state);
    // Written before the layer: archive-by-id survives a lost reply or an agent restart.
    await writeStateFile(
      workspaceCreateFile(id),
      JSON.stringify({ path } satisfies CreateRecord)
    );
    beginStores(id);
    const { layer, unread } = await makeLayer(id, folder, path, from);
    const workspace: WorkspaceRef = { id, path };
    await placeFirst(id, path, { account, first, projectId });
    // The project's rows this agent holds, in a copy of its own before its
    // boundary and first session start. A view writes nothing into the
    // person's folder.
    if (projectId && layer.form === "copy") {
      await placeProjectRows(id, path, projectId, placeRows);
    }
    await storesReady(id, gettingStores);
    const boundary = await ensureBoundary(workspace);
    const back = carry ? await filesBack(workspace, carry, from) : undefined;
    if (!carry && typeof from !== "string") {
      await goOnFrom(id, from.carry, from);
    }
    const left = await putEarlierWork(workspace, carry, back?.left ?? []);
    await markMade(id);
    await settleCarries(id);
    await rm(answerFile(id), { force: true });
    if (unread) {
      await tell(id, folderConflictWords.notRead(unread, folder));
    }
    console.info(
      `[workspace] ${id}: made of ${folder} (folder, ${layer.form}) at ${path} in ${Date.now() - layer.started} ms`
    );
    return {
      kind: "folder",
      repoRoot: folder,
      path,
      branch: "",
      base: "",
      boundaryPid: boundary.pid,
      tmp: workspaceScratchDir(id),
      // Said even when nothing is left: what an agent from before this never says.
      ...(back || left.length > 0 ? { left } : {}),
      ...(await settledOf(id)),
      ...(back?.conflicts.length ? { conflicts: back.conflicts } : {}),
    };
  } catch (error) {
    throw await cutUndone(id, path, error, [dirname(path), state]);
  }
};

/** The notes for an older build that a workspace `id` made again by this one settles (carry-older.ts), as its checkout says them. */
const settledOf = async (
  id: string
): Promise<Pick<WorkspaceCheckout, "settled">> => {
  const settled = await notesForOlder(id);
  return settled.length > 0 ? { settled } : {};
};

/** What a folder workspace's `carry` holds put in it (carry-back.ts `putChangesBack`), or that someone deleted it. */
const filesBack = async (
  workspace: WorkspaceRef,
  carry: string,
  from: BaselineFrom
): ReturnType<typeof putChangesBack> => {
  if (!(await lstat(carry).catch(unlessGone(undefined)))) {
    return { conflicts: [], left: [carryGone(carry)] };
  }
  const back = await putChangesBack(workspace, carry, from);
  await tellPutBack(workspace.id, carry);
  await tellUnread(workspace.id, carry);
  return back;
};

/**
 * The carry `folder` names for workspace `id` made again: one of this
 * machine's carries (`~/.cawco/carries/<id>-…`, carry.ts `carryFolder`,
 * `keptFolder`). Refused, nothing made, for a folder outside the carries or
 * of another workspace's.
 */
const ownCarry = (id: string, folder: string): string => {
  const named = resolve(folder);
  if (
    dirname(named) !== resolve(workspaceCarriesDir()) ||
    !basename(named).startsWith(`${id}-`)
  ) {
    throw new CutCommitGone(
      `workspace ${id} is not cut again: ${folder} is not one of its carries in ${workspaceCarriesDir()}`
    );
  }
  return named;
};

/**
 * {@link ownCarry} of a clone, read. One that is gone refuses the cut when it
 * held unlanded work, which can come from nowhere else; the one kept of a
 * clone that held none (carry.ts `keptFolder`, `keptWith`) is undefined then, as its
 * commit may still be on `origin`.
 */
const carryOf = async (
  id: string,
  folder: string
): Promise<Carried | undefined> => {
  const named = ownCarry(id, folder);
  if (!(await lstat(named).catch(unlessGone(undefined)))) {
    if (named.startsWith(keptFolder(id))) {
      return;
    }
    throw new CutCommitGone(
      `workspace ${id} is not cut again: its carry ${named}, which held what it needs to come back, is gone`
    );
  }
  return await readCarried(named);
};

/** `git ls-remote --exit-code`'s status when `origin` has no ref the patterns name (git-scm.com/docs/git-ls-remote). */
const NO_MATCHING_REF = 2;

/** Whether `origin` of the clone at `path` has no branch `branch`: asked once a fetch of it failed, by `ls-remote`'s status, never git's words. */
const branchGone = async (
  path: string,
  branch: string,
  git: Git
): Promise<boolean> =>
  await git(
    path,
    "ls-remote",
    "--exit-code",
    "origin",
    `refs/heads/${branch}`
  ).then(
    () => false,
    (error: unknown) =>
      error instanceof GitExited && error.exitCode === NO_MATCHING_REF
  );

/** Whether the clone at `path`, or the pool it borrows from, has the commit `head`. */
const hasCommit = (path: string, head: string, git: Git): Promise<boolean> =>
  git(path, "cat-file", "-e", `${head}^{commit}`).then(
    () => true,
    () => false
  );

/** What is said of a cut again's `carry`: `carried` nothing, that it is gone; `without`, why the commits of it besides its HEAD could not be had. */
const carryRefused = (
  carry: string | undefined,
  carried: Carried | undefined,
  without: string | undefined
): CarryLeft[] => {
  if (!carry) {
    return [];
  }
  if (!carried) {
    return [carryGone(carry)];
  }
  return without
    ? [{ at: carry, what: carryWords.otherCommits, why: without }]
    : [];
};

/** What the session of a workspace just cut is told of its files: the secrets it `lacks`, and the config that isn't as its commits have it (own-config.ts `LaidConfig`). */
const toTell = (
  lacks: readonly Parameters<typeof secretWords.left>[0][],
  { is, paths }: LaidConfig
): string[] => [
  ...lacks.map((one) => secretWords.left(one)),
  ...(paths.length > 0 ? [ownConfigWords[is](paths)] : []),
];

/** The new clone at `path` checked out at `start` by `git`, on the new branch `on` or on none, that branch tracking `upstream` when given; with what `config` names as it has it (own-config.ts `LaidConfig`), not as the commit does. */
const checkOut = async (
  path: string,
  git: Git,
  {
    config,
    on,
    start,
    upstream,
  }: {
    config: LaidConfig;
    on: string | undefined;
    start: string;
    upstream: string | undefined;
  }
): Promise<void> => {
  if (config.index === undefined) {
    await git(
      path,
      "checkout",
      "--quiet",
      ...(on ? ["-b", on] : ["--detach"]),
      start
    );
  } else {
    // Never on the disk as the commit has them. What is put back stays staged
    // so: git shows each, and a commit has them.
    if (on) {
      await git(path, "branch", "--quiet", "--no-track", on, start);
      await git(path, "symbolic-ref", "HEAD", `refs/heads/${on}`);
    } else {
      await git(path, "update-ref", "--no-deref", "HEAD", start);
    }
    await git(path, "read-tree", start);
    await inRepository(
      join(path, ".git"),
      ["update-index", "-z", ...config.index.args],
      config.index.input
    );
    await git(path, "checkout-index", "--all", "--force", "--quiet", "--index");
  }
  if (upstream && on) {
    await git(path, "branch", "--quiet", `--set-upstream-to=${upstream}`, on);
  }
};

/**
 * The clone of `workspace`, just cut, checked out ({@link checkOut}): with
 * `lfs`'s git where the commit marks large files. The paths its harness loads
 * outside any boundary come as origin's default branch has them, not as a
 * session committed them; of a `foreign` origin, none does (own-config.ts
 * `configWithheld`). Answers that config, and what its session is still to be
 * told of its large files.
 */
const laidOut = async (
  workspace: WorkspaceRef,
  git: Git,
  {
    head,
    lfs,
    ...to
  }: Omit<Parameters<typeof checkOut>[2], "config"> & {
    head: string | undefined;
    lfs: () => Promise<LfsCheckout>;
  }
): Promise<{ config: LaidConfig; untold: string[] }> => {
  const { path } = workspace;
  const large = (await marksLfs(git, path, to.start)) ? await lfs() : undefined;
  const config =
    (await configWithheld(workspace, to.start)) ??
    (await configPutBack(workspace, head));
  await checkOut(path, large?.git ?? git, {
    config,
    ...to,
  });
  return { config, untold: (await large?.untold()) ?? [] };
};

/** What the session that goes on is told of a carry someone deleted: `folder`, where it was. */
const carryGone = (folder: string): CarryLeft => ({
  at: folder,
  what: carryWords.itsContents,
  why: carryWords.carryGone,
});

/**
 * The commit `head` a cut again starts at in the new clone at `path`,
 * whatever became of the branch that held it: from its carry
 * (clone-history.ts `putCommits`), which leaves out only what `origin`'s
 * base held, or from the object pool the clone borrows. A workspace that
 * retired before its commits were kept has it from `origin` alone: from
 * `branch`, that held it then; asked for by its id, which most hosts answer
 * for a commit no branch has any more; or from any other branch. Found
 * nowhere, the cut is refused (core `CutCommitGone`): one anywhere else
 * would leave the workspace's commits behind. `branch` is fetched whenever
 * it is there, so the clone knows what of its work is on it. Answers why the
 * other commits of its carry could not be had, when only they could not.
 */
const bringHead = async ({
  base,
  branch,
  carried,
  env,
  git,
  head,
  id,
  origin,
  path,
}: {
  base: string;
  branch: string;
  carried: Carried | undefined;
  env: Record<string, string>;
  git: Git;
  head: string;
  id: string;
  origin: string;
  path: string;
}): Promise<string | undefined> => {
  const fetched = async (refspec: string): Promise<void> => {
    await poolFirst(id, origin, [refspec], env);
    await git(path, "fetch", "--quiet", "--no-tags", "origin", refspec);
  };
  const onBranch =
    branch === base || branch === ""
      ? undefined
      : await fetched(
          `+refs/heads/${branch}:refs/remotes/origin/${branch}`
        ).then(
          () => undefined,
          (error: Error) => error
        );
  let refused: Error | undefined;
  const fromCarry = async (): Promise<void> => {
    refused = undefined;
    if (carried) {
      await putCommits(path, carried).catch((error: Error) => {
        refused = error;
      });
    }
  };
  await fromCarry();
  if (refused === undefined && (await hasCommit(path, head, git))) {
    return;
  }
  // What its carry builds on, or the commit itself, from anywhere on origin.
  const byId = await git(path, "fetch", "--quiet", "--no-tags", "origin", head)
    .then(() => undefined)
    .catch((error: Error) => error);
  if (byId === undefined && refused === undefined) {
    return;
  }
  const everything = await fetched(FETCH_ORIGIN_BRANCHES).then(
    () => undefined,
    (error: Error) => error
  );
  await fromCarry();
  // Its HEAD without the rest of its carry's commits, which say why.
  if (await hasCommit(path, head, git)) {
    return refused?.message;
  }
  // Not reached is not gone: asked again, it may be there.
  if (everything) {
    throw everything;
  }
  const why =
    refused?.message ??
    (onBranch && (await branchGone(path, branch, git))
      ? `its branch ${branch} is gone from origin`
      : `no branch of origin holds it, ${branch || base} among them`);
  throw new CutCommitGone(
    `workspace ${id} is not cut again: ${shortSha(head)}, the commit its clone was on when it retired, is not on this machine or on origin (${why}), and a cut anywhere else would leave its commits behind${carried ? `. What was saved of it is in ${carried.folder}` : ""}`,
    { cause: refused ?? onBranch ?? byId }
  );
};

/** The largest bundle of a workspace's commits another machine takes. */
// @limit measured: the largest pack of a landed workspace's commits is 2.2 MiB of 258 (cockpit, 2026-11-26)
const BUNDLE_LIMIT = 256 * 1024 * 1024;
const COMMIT = /^[0-9a-f]{40}([0-9a-f]{24})?$/u;

/** Runs git commands in a workspace's clone, inside its boundary, as `safe-git.ts` says; throws git's words. */
const insideGit =
  (workspace: WorkspaceRef) =>
  async (cmd: string): Promise<string> => {
    const result: CommandResult = await runHubCommand(
      workspace.path,
      `${SAFE_GIT_SHELL}${cmd}`,
      undefined,
      workspace
    );
    if (result.exitCode !== 0) {
      throw new Error(
        `${firstWords(cmd)} failed in workspace ${workspace.id}: ${(result.stderr || result.stdout).trim() || `exit ${result.exitCode}`}`
      );
    }
    return result.stdout.trim();
  };

/** A bundle's name in a workspace's scratch dir, which is `$TMPDIR` inside its boundary. */
const bundleName = (): string => `.cawco-bundle-${crypto.randomUUID()}`;

/**
 * {@link CONTROL_WORKSPACE_BUNDLE}: the clone's HEAD, or the commit `ask`
 * names, and a bundle of its commits past `origin/<base>` and past what the
 * taker has, made inside the boundary in its scratch dir and read from there
 * here. A bundle carries refs, never a bare commit, so git makes it in a git
 * dir of its own there that shares the clone's store (gitrepository-layout
 * `commondir`) and whose HEAD is that commit: the clone's own HEAD, which
 * may have moved on, and its refs are left as they are. The file is opened without following a link and
 * taken only as a regular file of one link: the workspace writes that dir.
 *
 * A bundle has the pointers of large files alone. Those that its commits name
 * go from this clone's own LFS store to the clone of `ask.taker`, a workspace
 * of this machine too, on this host: they may be on no server yet.
 */
export const workspaceBundle = async (
  ...[workspace, base, ask]: ControlArgs<typeof CONTROL_WORKSPACE_BUNDLE>
): Promise<WorkspaceCommit> => {
  const git = insideGit(workspace);
  const head = await git(
    `git rev-parse --verify ${shellQuote(`${ask?.commit ?? "HEAD"}^{commit}`)}`
  );
  // Those of them this clone has: a stage clone has no `origin/<base>`, and
  // the taker's commit may be newer than this clone's last fetch.
  const past = [...(base ? [`origin/${base}`] : []), ...(ask ? [ask.has] : [])]
    .map((rev) => shellQuote(`${rev}^{commit}`))
    .join(" ");
  const known = (
    await git(
      `for rev in ${past}; do git rev-parse --verify --quiet "$rev" || true; done`
    )
  )
    .split("\n")
    .filter(Boolean);
  const ahead = Number(
    await git(`git rev-list --count ${head} --not ${known.join(" ")}`)
  );
  if (ahead === 0) {
    return { head, bundle: null };
  }
  if (ask?.taker) {
    const [from, to] = await Promise.all([
      gitDirOf(workspace),
      gitDirOf(ask.taker),
    ]);
    await copyLargeFiles(from, lfsStoreOf(to), [head], known);
  }
  const { scratch } = await ensureBoundary(workspace);
  const name = bundleName();
  const path = join(scratch, name);
  try {
    await git(
      [
        "set -e",
        "dir=$(mktemp -d)",
        "trap 'rm -rf \"$dir\"' EXIT",
        'git rev-parse --path-format=absolute --git-common-dir > "$dir/commondir"',
        `echo ${head} > "$dir/HEAD"`,
        `git --git-dir="$dir" bundle create --quiet "$TMPDIR"/${name} HEAD --not ${known.join(" ")}`,
      ].join("\n")
    );
    const file = await open(
      path,
      // biome-ignore lint/suspicious/noBitwiseOperators: open(2) takes its flags as one bit set
      constants.O_RDONLY | constants.O_NOFOLLOW
    );
    try {
      const info = await file.stat();
      if (!info.isFile() || info.nlink !== 1) {
        throw new Error(
          `the bundle of workspace ${workspace.id} is not a file of its own`
        );
      }
      if (info.size > BUNDLE_LIMIT) {
        throw new Error(
          `the commits of workspace ${workspace.id} past ${String(base)} come to ${(info.size / 1024 / 1024).toFixed(1)} MiB, past the ${BUNDLE_LIMIT / 1024 / 1024} MiB another machine takes`
        );
      }
      return { head, bundle: (await file.readFile()).toString("base64") };
    } finally {
      await file.close();
    }
  } finally {
    await rm(path, { force: true });
  }
};

/**
 * {@link CONTROL_WORKSPACE_AT}: a workspace at another workspace's commit. The bundle is written into its scratch dir as a new file (never
 * through one already there), and inside its boundary git takes the bundle.
 * When its history lacks what that builds on, `origin`'s branches are
 * fetched first, on this host with the boundary closed
 * ({@link refreshOrigin}, as an archive fetches them): a boundary cannot read
 * an `origin` that is a folder of this machine. A stage clone, whose
 * `origin` is the place's own checkout, lacks nothing of it. The commit is checked out, detached, with every untracked
 * file gone, by git on this host with the boundary closed
 * ({@link whileBoundaryClosed}, {@link closedCloneGit}'s checks first), as a
 * first cut checks out before its boundary exists: the policy denies the
 * workspace every clone-side deny path (clone-denies.ts `cloneDenies`),
 * so a commit that tracks one the clone lacks, or holds another text of, is
 * refused inside it ("unable to create file .mcp.json: Operation not
 * permitted", Seatbelt's `(deny file-write* (subpath …))` on macOS; srt's
 * read-only bind on Linux). The boundary the next command starts denies them
 * again. git-lfs smudges nothing on the host, where a `.lfsconfig` of the
 * commit could point it anywhere with the owner's credentials: the large
 * files that did not come with the bundle ({@link workspaceBundle}) are
 * fetched by the host as the git door fetches them (hub-git.ts
 * `fetchLargeFiles`), then laid inside the boundary. A commit whose own commits change harness
 * project config (own-config.ts) is never checked
 * out: the host would write it into a worktree a session's harness loads
 * outside any boundary. In a workspace whose origin only a session named, the
 * commit's config stays off the disk, as at its cut (own-config.ts
 * `configWithheld`).
 */
export const workspaceAt = async (
  ...[workspace, , { head, bundle }, source]: ControlArgs<
    typeof CONTROL_WORKSPACE_AT
  >
): Promise<void> => {
  const git = insideGit(workspace);
  const { scratch } = await ensureBoundary(workspace);
  const name = bundleName();
  const path = join(scratch, name);
  try {
    if (bundle) {
      await writeStateFile(path, Buffer.from(bundle, "base64"), {
        exclusive: true,
        mode: 0o600,
      });
    }
    const whole = bundle
      ? `git bundle verify --quiet "$TMPDIR"/${name}`
      : `git cat-file -e ${head}^{commit}`;
    const lacks = await git(
      `${whole} >/dev/null 2>&1 || echo lacks what it builds on`
    );
    if (lacks) {
      await whileBoundaryClosed(workspace, async () =>
        refreshOrigin(workspace, await accessOrThrow(workspace))
      );
      await ensureBoundary(workspace);
    }
    if (bundle) {
      await git(`git fetch --quiet "$TMPDIR"/${name} HEAD`);
    }
  } finally {
    await rm(path, { force: true });
  }
  const requireNoConfig = async (): Promise<void> => {
    const refused = await configRefusal(workspace, [head]);
    if (refused) {
      throw new Error(
        `workspace ${workspace.id} was not moved to ${shortSha(head)}, the commit of workspace ${String(source)}: ${refused}`
      );
    }
  };
  // Before anything there is stopped for it, and again once nothing runs.
  await requireNoConfig();
  await whileBoundaryClosed(workspace, async () => {
    const host = await closedCloneGit(
      workspace,
      await accessOrThrow(workspace)
    );
    await requireNoConfig();
    const env = { GIT_LFS_SKIP_SMUDGE: "1", ...OWN_OBJECTS };
    const withheld = await configWithheld(workspace, head);
    await (withheld
      ? checkOut(workspace.path, (_, ...args) => host(args, { env }), {
          config: withheld,
          on: undefined,
          start: head,
          upstream: undefined,
        })
      : host(["checkout", "--quiet", "--force", "--detach", head], { env }));
    await host(["clean", "-ffdq"], { env });
  });
  // Running again, as the hub found it, for the gate's first command.
  await ensureBoundary(workspace);
  if (await fetchLargeFiles(workspace, head)) {
    await git("git lfs checkout");
  }
  console.info(
    `[workspace] ${workspace.id}: at ${shortSha(head)}, the commit of workspace ${String(source)}`
  );
};

/** {@link CONTROL_WORKSPACE_BOUNDARY}: the boundary, running; answers its pid. */
export const workspaceBoundary = async (
  workspace: WorkspaceRef
): Promise<number> => (await ensureBoundary(workspace)).pid;

/**
 * The clone's path as `create.json` names it, for an archive the hub sends
 * with no path (a create it never filed). A damaged one names none: the
 * workspace's state and scratch dirs still go with it, and the log says the
 * clone at an unread path is left.
 */
const createdPath = async (id: string): Promise<string | undefined> => {
  try {
    return (await readRecord(workspaceCreateFile(id), CreateRecordSchema))
      ?.path;
  } catch (error) {
    if (!isDamagedRecord(error)) {
      throw error;
    }
    console.warn(
      `[workspace] ${id}: archived with no path, and ${error.message}: its state and scratch dirs go, and its clone, whose path that record held, is left where it is`
    );
  }
};

/**
 * The entries of a workspace's folder that is no git clone that are not
 * CawCo's (stand-ins.ts `straysIn`), the project's skills and memory documents it placed there as
 * they were placed among CawCo's (fleet.ts `placedAsMade`).
 */
const strayEntries = async (path: string): Promise<string[]> =>
  straysIn(path, await placedAsMade(path));

/**
 * Where workspace `workspace`'s clone takes `origin`'s branches from as they
 * are now, and the refspec that does: the pool it borrows from, which they
 * are fetched into first (object-pool.ts `poolFirst`), so the clone stores
 * none of them; else `origin` itself. Fetched on this host, from the URL the
 * cut recorded ({@link CreateRecord}), never one the clone's config names
 * now, with the credential the cut fetched with ({@link hubGitEnv} for the
 * hub's remote): a boundary cannot read an `origin` that is a folder of this
 * machine, and reads its clone's pool. THE ONE WAY a clone's
 * remote-tracking refs are brought up to date, whoever reads it: by git on
 * this host once its boundary is closed ({@link refreshOrigin}), by git
 * inside it while it runs ({@link workspaceOrigin}). Undefined for a clone
 * with no such record.
 */
const originNow = async (
  workspace: WorkspaceRef
): Promise<
  { env: Record<string, string>; from: string; refspec: string } | undefined
> => {
  const record = await readRecord(
    workspaceCreateFile(workspace.id),
    CreateRecordSchema
  ).catch(() => undefined);
  const origin = record?.origin;
  if (!origin) {
    return;
  }
  const env = originGitEnv(origin, record.foreign);
  const pool = await poolFirst(
    workspace.id,
    origin,
    [FETCH_ORIGIN_BRANCHES],
    env
  );
  // The pool is a folder of this machine: no login opens it, and `env` may
  // keep git to the web.
  return pool
    ? {
        env: hostEnvironment(),
        from: pool,
        refspec: TAKE_ORIGIN_BRANCHES,
      }
    : { env, from: origin, refspec: FETCH_ORIGIN_BRANCHES };
};
/** The refspec that takes `origin`'s branches as another repository of the same origin fetched them. */
const TAKE_ORIGIN_BRANCHES = "+refs/remotes/origin/*:refs/remotes/origin/*";

/**
 * {@link CONTROL_WORKSPACE_ORIGIN}: {@link originNow} taken into a clone
 * whose boundary runs, by git inside it: its session writes the clone, so no
 * git of this host's runs there.
 */
export const workspaceOrigin = async (
  workspace: WorkspaceRef
): Promise<void> => {
  const now = await originNow(workspace);
  if (now) {
    await insideGit(workspace)(
      `git fetch --quiet --no-tags --prune --no-write-fetch-head ${shellQuote(now.from)} ${shellQuote(now.refspec)}`
    );
  }
};

/**
 * Every branch of `origin` fetched into the clone's remote-tracking refs
 * before what it holds is read ({@link holding}), those gone from `origin`
 * pruned: a commit counts as safe once any of them holds it (core
 * own-commits.ts), and a commit whose change landed on the base under
 * another hash, by another workspace, after this clone last fetched, is
 * matched by its patch only once the clone has that base. A clone is cut
 * with its base alone fetched, so a branch another workspace pushed its
 * commits to (origin's cawco/design-line, 2026-12-07) was on no ref of it.
 * Taken from {@link originNow}, by
 * git on this host once its boundary is closed ({@link closedCloneGit}'s
 * checks first). No boundary is started for it. A clone with no such record, or a fetch that fails, is
 * read with the refs it has: stale refs only ever keep more, and the log
 * says why.
 */
const refreshOrigin = async (
  workspace: WorkspaceRef,
  access: CopyAccess
): Promise<void> => {
  const clone = await lstat(access.at(join(workspace.path, ".git"))).catch(
    () => undefined
  );
  if (
    !clone?.isDirectory() ||
    (await noRepositoryAt(access.at(workspace.path)))
  ) {
    return;
  }
  await closedCloneGit(workspace, access);
  const now = await originNow(workspace);
  if (!now) {
    return;
  }
  await gitLive(now.env, access)(
    workspace.path,
    "fetch",
    "--quiet",
    "--no-tags",
    "--prune",
    "--no-write-fetch-head",
    now.from,
    now.refspec
  ).catch((error: Error) =>
    console.warn(
      `[workspace] ${workspace.id}: origin's branches were not fetched before its clone was read, so it is read against the ones it last fetched: ${error.message}`
    )
  );
};

/** What {@link holding} reads: a {@link WorkspaceHolding} but its size. */
type Held = Omit<WorkspaceHolding, "bytes">;

/** What a carry of a clone copies as it is, by the bytes of each path, whose words {@link Held} says. */
interface HeldApart {
  /** What git's status does not show of it, or shows as one entry (git-rest.ts). */
  apart: Apart[];
  /** {@link WorkspaceHolding} `excluded`. */
  excluded: Bytes[];
  /** The files among {@link apart} git was told to pass over. */
  flagged?: Flagged;
  /** What git ignores that goes with the clone into its carry, whether or not that holds it (ignored-files.ts). */
  ignored: IgnoredTop[];
  /** What a cut again would give other permissions than it has, or write anew ({@link markedIn}). */
  marked: Marked;
}

/** Entries of a clone whose permissions its carry says: files, and folders by themselves alone. */
interface Marked {
  entries: Bytes[];
  folders: [path: Bytes, mode: number][];
  /** The permissions a checkout gives a file that does not run. */
  plain: number;
  /** Those of `entries` git does not track, a folder whole. */
  untracked: Bytes[];
}

const NOTHING_APART: HeldApart = {
  apart: [],
  excluded: [],
  ignored: [],
  marked: { entries: [], folders: [], plain: 0, untracked: [] },
};

const NOTHING_HELD: Held = { ahead: 0, dirty: 0, stashes: 0 };

/**
 * What a {@link closedCloneGit} run is given besides its argv. Its
 * destructuring names this type itself: TypeScript 7.1 no longer types a
 * defaulted binding pattern from the return type it stands in (TS7031,
 * microsoft/TypeScript#64431).
 */
interface GitGiven {
  /** Its stdout kept as {@link Bytes}, for the paths in it. */
  bytes?: boolean;
  env?: Readonly<Record<string, string>>;
  exits?: readonly number[];
  input?: Bytes;
}

/**
 * `argv` run in a workspace's copy as `access` reaches it, in `cwd` there:
 * its exit, its stdout as {@link Bytes} and its stderr; `input` on its
 * stdin, `env` over the host's.
 */
const runInCopy = async (
  access: CopyAccess,
  cwd: string,
  argv: readonly string[],
  { env = {}, input }: GitGiven = {}
): Promise<{ exitCode: number; stderr: string; stdout: string }> => {
  const run = access.run(cwd, argv);
  const { code, stderr, stdout } = await runBytes(run.argv, {
    cwd: run.cwd,
    env: { ...hostEnvironment(), ...env, ...SAFE_GIT_ENV },
    ...(input === undefined ? {} : { input }),
  });
  return { exitCode: code, stderr, stdout };
};

/**
 * Why CawCo does not run git in workspace `workspace`'s copy, as `access`
 * reaches it: its `.git` is no folder of its own (a link is never followed:
 * a delegate can point one at any folder it can name), or its git directory
 * names another or its config holds a key past the allowlist
 * (`repositoryConfigProblem`). Nothing when git may run there. Throws when
 * it has no `.git` at all.
 */
const gitRefusal = async (
  workspace: WorkspaceRef,
  access: CopyAccess
): Promise<string | undefined> => {
  const dotGit = access.at(join(workspace.path, ".git"));
  const found = await lstat(dotGit);
  if (!found.isDirectory()) {
    return `${join(workspace.path, ".git")} is ${found.isSymbolicLink() ? "a link" : "no folder"}, which CawCo does not run git through`;
  }
  return await repositoryConfigProblem(
    dotGit,
    await recordedPool(workspace.id)
  );
};

/**
 * git in workspace `workspace`'s copy, as `access` reaches it
 * ({@link accessOf}), once its boundary is closed ({@link closeClone},
 * {@link workspaceAt}): nothing can write the copy meanwhile, so its config
 * cannot change between the look below and the run (safe-git.ts).
 * Refused, nothing run, for {@link gitRefusal}'s reason; an archive holds
 * such a copy before it gets here ({@link readAndClose}). Answers git's stdout, trimmed, for
 * an argv, `input` on its stdin, `env` over the host's; an exit past
 * `exits` throws its stderr.
 */
const closedCloneGit = async (
  workspace: WorkspaceRef,
  access: CopyAccess
): Promise<(args: readonly string[], given?: GitGiven) => Promise<string>> => {
  const refused = await gitRefusal(workspace, access);
  if (refused) {
    throw new Error(
      `Workspace ${workspace.id} was not archived: ${refused}, so nothing was deleted.`
    );
  }
  return async (
    args,
    { bytes = false, env = {}, exits = [0], input }: GitGiven = {}
  ) => {
    const ran = await runInCopy(
      access,
      workspace.path,
      ["git", ...SAFE_GIT_FLAGS, "-C", workspace.path, ...args],
      { env, ...(input === undefined ? {} : { input }) }
    );
    if (!exits.includes(ran.exitCode)) {
      throw new Error(
        `git ${args[0]} failed in workspace ${workspace.id}: ${ran.stderr.trim() || `exit ${ran.exitCode}`}`
      );
    }
    return bytes ? ran.stdout : shown(ran.stdout).trim();
  };
};

/** The `.git` of `workspace`'s copy as this process reaches it, where git may run ({@link gitRefusal}). */
const gitDirOf = async (workspace: WorkspaceRef): Promise<string> => {
  const access = await accessOrThrow(workspace);
  const refused = await gitRefusal(workspace, access);
  if (refused) {
    throw new Error(`git did not run in workspace ${workspace.id}: ${refused}`);
  }
  return access.at(join(workspace.path, ".git"));
};

type ClosedGit = Awaited<ReturnType<typeof closedCloneGit>>;

/**
 * The untracked paths in the clone kept out of git by no `.gitignore` the
 * repository tracks ({@link WorkspaceHolding} `excluded`; core
 * workspace-policy.ts `excludedPaths`): each path `git status
 * --ignored=matching` names, the source of its rule read by `git
 * check-ignore -v`.
 */
const excludedIn = async (
  clone: string,
  git: ClosedGit,
  listed: readonly Bytes[]
): Promise<Bytes[]> => {
  const ignored = listed
    .filter((entry) => entry.startsWith("!! "))
    .map((entry) => entry.slice("!! ".length));
  if (ignored.length === 0) {
    return [];
  }
  const [tracked, rules] = await Promise.all([
    git(["ls-files", "-z", "--", ":(glob)**/.gitignore"], { bytes: true }),
    // Exit 1: none of them ignored, which a path listed a moment ago and
    // gone since can be.
    git(["check-ignore", "-v", "-z", "--stdin"], {
      bytes: true,
      input: `${ignored.join("\0")}\0`,
      exits: [0, 1],
    }),
  ]);
  return excludedPaths(clone, tracked, rules);
};

/**
 * What git ignores, by any rule, of the outputs `declared` in the clone at
 * `clone` and never handed over ({@link WorkspaceArchive} `declared`): one
 * inside an ignored folder by its own path, and what is ignored inside one,
 * but for what CawCo wrote and the folders a tool makes again. No link is
 * gone through, as nothing outside the clone is its delegate's to hand in.
 */
const declaredIn = async (
  clone: string,
  listed: readonly Bytes[],
  declared: readonly string[]
): Promise<Bytes[]> => {
  const top = bytesOf(clone);
  const own = cawcoWrote(clone);
  const ignored = listed
    .filter((entry) => entry.startsWith("!! "))
    .map((entry) => entry.slice("!! ".length))
    .filter((entry) => !own(entry));
  const found: Bytes[] = [];
  for (const path of declared.map(bytesOf)) {
    if (
      ignored.some((entry) => entry.endsWith("/") && path.startsWith(entry))
    ) {
      found.push(...(await standing(top, path)));
      continue;
    }
    for (const entry of ignored) {
      const bare = entry.replace(FOLDER_SLASH, "");
      if (
        bare === path ||
        (bare.startsWith(`${path}/`) && !(await isRemade(pathIn(top, bare))))
      ) {
        found.push(entry);
      }
    }
  }
  return found;
};

/** The slash git ends a folder's path with. */
const FOLDER_SLASH = /\/$/u;

/** `path` in the folder `top`, a folder with its slash, when a file or a folder of files stands there and no link is on the way; else nothing. */
const standing = async (top: Bytes, path: Bytes): Promise<Bytes[]> => {
  const parts = path.split("/");
  for (let depth = 1; depth < parts.length; depth += 1) {
    const above = await statAt(pathIn(top, parts.slice(0, depth).join("/")));
    if (!above?.isDirectory()) {
      return [];
    }
  }
  const at = pathIn(top, path);
  const found = await statAt(at);
  if (found?.isDirectory()) {
    return (await holdsFiles(at)) ? [`${path}/`] : [];
  }
  return found ? [path] : [];
};

/** `paths` each once, without those a folder among them (its path ending in `/`) already holds. */
const outermost = (paths: readonly Bytes[]): Bytes[] => {
  const folders = paths.filter((path) => path.endsWith("/"));
  return [...new Set(paths)].filter(
    (path) =>
      !folders.some((folder) => folder !== path && path.startsWith(folder))
  );
};

/**
 * What the clone at `clone` holds that its status does not show, in words
 * and by path: an operation under way or a submodule's repository in its git
 * directory, files git is told to pass over, submodules with something in
 * them (git-rest.ts). The repositories of their own that `listed`, its
 * status, names among the untracked are counted there already, as one
 * change each, and are only copied. Config that its cut left off the disk
 * (own-config.ts `configWithheld`) is nothing it holds while nothing but
 * CawCo's stands there.
 */
const unseenIn = async (
  { id, path: at }: WorkspaceRef,
  clone: string,
  git: ClosedGit,
  listed: readonly Bytes[]
): Promise<{
  also: string[];
  apart: Apart[];
  flagged: Flagged;
  index: ReadonlyMap<Bytes, IndexEntry>;
}> => {
  const top = bytesOf(clone);
  const [unrested, index] = await Promise.all([
    unrestedIn(pathIn(top, ".git"), "clone"),
    git(INDEX_LISTING, { bytes: true }).then(indexOf),
  ]);
  const flaggedBy = (how: "assumed" | "flagged" | "skipped"): Bytes[] =>
    [...index].flatMap(([path, entry]) => (entry[how] ? [path] : []));
  const skipped = flaggedBy("skipped");
  const withheld = new Set(
    await withheldAmong({ id, path: at }, skipped.map(textOf))
  );
  const own = cawcoWrote(clone);
  const left = await Promise.all(
    skipped.map(
      async (path) =>
        withheld.has(textOf(path)) &&
        (own(textOf(path)) || !(await statAt(pathIn(top, path))))
    )
  );
  const cutLeft = new Set(skipped.filter((_, n) => left[n]));
  const flagged = flaggedBy("flagged").filter((path) => !cutLeft.has(path));
  const filled = await filledSubmodules(top, index);
  const nested = listed.flatMap((entry) =>
    entry.startsWith("?? ") && entry.endsWith("/")
      ? [entry.slice("?? ".length, -1)]
      : []
  );
  return {
    also: [
      ...(await unrestedWords(pathIn(top, ".git"), unrested)),
      ...(flagged.length > 0 ? [heldWords.flagged(flagged.map(shown))] : []),
      ...(filled.length > 0 ? [heldWords.repositories(filled.map(shown))] : []),
    ],
    apart: [
      ...[...flagged, ...filled, ...nested].map((path): Apart => ({
        from: "folder",
        path,
      })),
      ...unrested.map((path): Apart => ({ from: "git", path })),
    ],
    flagged: { assumed: flaggedBy("assumed"), skipped },
    index,
  };
};

/**
 * The entries of the clone at `clone` whose permissions its carry says
 * (folder-marks.ts): each its status, `listed`, names as changed or untracked,
 * which the carry's patch makes anew for its owner alone, and each tracked
 * file and folder that has others than a checkout gives, told by those git
 * gave its own `HEAD` file there.
 */
const markedIn = async (
  clone: string,
  listed: readonly Bytes[],
  index: ReadonlyMap<Bytes, IndexEntry>
): Promise<Marked> => {
  const top = bytesOf(clone);
  const made = await statAt(pathIn(top, ".git/HEAD"));
  const plain = made ? permissionsOf(made) : 0;
  const marked: Marked = {
    entries: listed
      .filter((entry) => entry !== "" && !entry.startsWith("!! "))
      .map((entry) => (STATUS_ENTRY.test(entry) ? entry.slice(3) : entry)),
    folders: [],
    plain,
    untracked: listed.flatMap((entry) =>
      entry.startsWith("?? ") ? [entry.slice("?? ".length)] : []
    ),
  };
  await forEach([...index], async ([path, { mode }]) => {
    const found = await statAt(pathIn(top, path));
    const given = mode === "100755" ? executable(plain) : plain;
    if (found?.isFile() && permissionsOf(found) !== given) {
      marked.entries.push(path);
    }
  });
  await forEach([...foldersAbove(index.keys())], async (path) => {
    const found = await statAt(pathIn(top, path));
    if (found?.isDirectory() && permissionsOf(found) !== executable(plain)) {
      marked.folders.push([path, permissionsOf(found)]);
    }
  });
  return marked;
};

/** An entry of `git status --porcelain=v1 -z`: its two letters, then its path. A rename's old path stands alone after it. */
const STATUS_ENTRY = /^[ MTADRCU?]{2} /u;

/**
 * The rev-list arguments that leave out what `landed` names: commits the hub
 * knows are on the base branch through another workspace's landing
 * ({@link WorkspaceArchive} `landed`), each a full commit id, never an option.
 */
const notLanded = (landed: readonly string[] | undefined): string[] => {
  const shas = landed ?? [];
  const bad = shas.find((sha) => !COMMIT.test(sha));
  if (bad !== undefined) {
    throw new Error(`"${bad}" is not a commit id`);
  }
  return [...shas];
};

/**
 * How many commits the clone holds that are nowhere else (core
 * own-commits.ts: no remote-tracking branch has them, `landed` does not reach
 * them, and no commit on `origin/<base>` carries the same change), by git on
 * this host once its boundary is closed, as {@link writeCarry} runs it.
 */
const ownCommits = async (
  workspace: WorkspaceRef,
  access: CopyAccess,
  base: string | undefined,
  landed: readonly string[] | undefined
): Promise<number> => {
  const ran = await runInCopy(access, workspace.path, [
    "sh",
    "-c",
    `${SAFE_GIT_SHELL}${ownCommitsShell(base, notLanded(landed))}`,
  ]);
  const count = Number(ran.stdout.trim());
  if (ran.exitCode !== 0 || !Number.isInteger(count)) {
    throw new Error(
      `Workspace ${workspace.id} was not archived: its own commits could not be counted, so nothing was deleted. ${ran.stderr.trim() || `exit ${ran.exitCode}`}`
    );
  }
  return count;
};

/** CawCo's folder in a toolchain root, as git lists what it does not track. */
const CAWCO_AT = /^((?:.*\/)?)\.cawco\//u;

/**
 * The story files a closed clone changed since the hub gave it them
 * (ui-mocks.ts), `skip` passed over: `changed`, by path, which no other
 * place has, or `unread`, why nobody can say. With either, `whole`: each
 * folder of them as it stands and its record, so a clone made again from a
 * carry has what they were made from too, and lacks what was deleted.
 */
const mocksIn = async (
  path: string,
  access: CopyAccess,
  git: ClosedGit,
  skip: readonly string[]
): Promise<{ changed: string[]; unread?: string; whole: Bytes[] }> => {
  const passed = new Set(skip);
  const read = await mocksChanged((line) =>
    runInCopy(access, path, ["sh", "-c", `${SAFE_GIT_SHELL}${line}`])
  ).then(
    (all) => ({
      changed: all.map((one) => one.path).filter((one) => !passed.has(one)),
    }),
    (error: unknown) => ({
      changed: [],
      unread: error instanceof Error ? error.message : String(error),
    })
  );
  if (read.changed.length === 0 && !("unread" in read)) {
    return { ...read, whole: [] };
  }
  const listed = await git(["ls-files", "-z", "--others", "--directory"], {
    bytes: true,
  });
  const folders = listed.split("\0").flatMap((entry) => {
    const root = CAWCO_AT.exec(entry)?.[1];
    return root === undefined ? [] : [`${root}${UI_MOCKS_DIR}/`];
  });
  return {
    ...read,
    whole: [...new Set([...folders, bytesOf(UI_MOCKS_RECORD)])],
  };
};

/** {@link mocksIn} of a clone whose project keeps none on the hub: nothing of it is read. */
const NO_MOCKS: Awaited<ReturnType<typeof mocksIn>> = {
  changed: [],
  whole: [],
};

/** The work of a closed clone at `clone` by file (folder-work.ts), against `origin`'s `base` where it has it; none where git could not say, which keeps no clone from being held. */
const workIn = async (
  { id }: WorkspaceRef,
  git: ClosedGit,
  clone: string,
  base: string | undefined,
  mocks: readonly string[]
): Promise<FolderWork | undefined> => {
  const against = base ? `origin/${base}` : null;
  try {
    const known =
      against !== null &&
      (await git(["rev-parse", "--verify", "--quiet", against], {
        exits: [0, 1],
      })) !== "";
    return await folderWorkOf(git, {
      against: known ? against : null,
      mocks,
      root: clone,
    });
  } catch (error) {
    console.warn(
      `[workspace] ${id}: the files its work changed could not be read: ${error instanceof Error ? error.message : String(error)}`
    );
  }
};

/**
 * What the workspace holds that is nowhere else ({@link WorkspaceHolding}),
 * read in its copy once its boundary is closed ({@link closedCloneGit}). A
 * folder's is its change set (layer.ts `workOf`), each path one change, and a
 * landing of it cut off ({@link landingCutIn}): a
 * stage clone's copy of a folder in no repository holds what ran in it wrote
 * that the folder lacks. A
 * repository's: `skip` are paths `git status` passes over, its commits are
 * counted by {@link ownCommits} against `base`, and files a tracked
 * `.gitignore` covers hold nothing, but for the outputs `declared` and never
 * handed over ({@link declaredIn}) and, where its project's folder on the hub
 * keeps them (`mocks`), the story files it changed ({@link mocksIn}): those
 * no tool makes again go with it into its carry (ignored-files.ts). The person's own
 * untracked files a Linux view shows of the folder are no clone's: a
 * repository is always a clone of its own.
 */
const holding = async (
  workspace: WorkspaceRef,
  access: CopyAccess,
  skip: readonly string[],
  { base, declared = [], landed, mocks: keeps = false }: WorkspaceArchive
): Promise<HeldApart & { held: Held }> => {
  if (access.layer.kind === "folder") {
    // A folder's copy already deleted holds nothing of the delegate's: read
    // against its base, every file of the folder would count as deleted, and
    // a carry of those deletes would be written for work that is gone.
    if (
      access.layer.form === "copy" &&
      !(await lstat(access.layer.path).catch(() => undefined))
    ) {
      return { ...NOTHING_APART, held: NOTHING_HELD };
    }
    const work = await workOf(workspace.id, access.layer);
    const gone = await goneSince(workspace.id, access.layer, work);
    const dirty = countOf(work);
    return {
      ...NOTHING_APART,
      held: {
        ...NOTHING_HELD,
        dirty,
        ...(await landingCutIn(workspace.id, access.layer, dirty)),
        ...(gone.length > 0
          ? {
              also: [
                heldWords.goneSince(gone.map(pathWords), access.layer.folder),
              ],
            }
          : {}),
      },
    };
  }
  // A copy already deleted (an archive that died after its removal) holds nothing.
  const there = await lstat(access.at(workspace.path)).catch(() => undefined);
  if (!there) {
    return { ...NOTHING_APART, held: NOTHING_HELD };
  }
  // No git clone any more: what is there besides what CawCo wrote is
  // counted. A husk has nothing besides, holds nothing, and goes.
  if (access.damage || (await noRepositoryAt(access.at(workspace.path)))) {
    return { ...NOTHING_APART, held: await heldLoose(workspace, access) };
  }
  const git = await closedCloneGit(workspace, access);
  const pathspec =
    skip.length > 0
      ? ["--", ".", ...skip.map((path) => `:(exclude,literal)${path}`)]
      : [];
  const lines = (out: string): number => out.split("\n").filter(Boolean).length;
  const [ahead, status, stashes, listed] = await Promise.all([
    ownCommits(workspace, access, base, landed),
    // Whatever a submodule's `ignore` says of changes in it.
    git(["status", "--porcelain", "--ignore-submodules=none", ...pathspec]),
    git(["stash", "list"]),
    git([...IGNORED_STATUS, ...pathspec], { bytes: true }),
  ]);
  const entries = listed.split("\0");
  const clone = access.at(workspace.path);
  const mocks = keeps
    ? await mocksIn(workspace.path, access, git, skip)
    : NO_MOCKS;
  const holdsAny = ahead > 0 || lines(status) > 0 || mocks.changed.length > 0;
  const [byItsOwn, outputs, { also, apart, flagged, index }, work, placed] =
    await Promise.all([
      excludedIn(workspace.path, git, entries),
      declaredIn(clone, entries, declared),
      unseenIn(workspace, clone, git, entries),
      holdsAny ? workIn(workspace, git, clone, base, mocks.changed) : undefined,
      placedSecrets(workspace.id),
    ]);
  const excluded = outermost([...byItsOwn, ...outputs]);
  const [ignored, marked] = await Promise.all([
    ignoredIn(
      clone,
      entries.flatMap((entry) =>
        entry.startsWith("!! ") ? [entry.slice("!! ".length)] : []
      ),
      { excluded, keeps, placed }
    ),
    markedIn(clone, entries, index),
  ]);
  return {
    apart,
    excluded: [...excluded, ...mocks.whole],
    flagged,
    ignored,
    marked,
    held: {
      ahead,
      dirty: lines(status),
      stashes: lines(stashes),
      ...(work ? { work } : {}),
      ...(also.length > 0 || mocks.unread
        ? { also: [...also, ...(mocks.unread ? [mocks.unread] : [])] }
        : {}),
      ...(excluded.length + mocks.changed.length > 0
        ? { excluded: [...excluded.map(shown), ...mocks.changed] }
        : {}),
    },
  };
};

/**
 * The landing of workspace `id` that stopped part way, and what it replaced:
 * its record stands until one ends whole (layer.ts `going`), and some of its
 * `owed` changes ({@link countOf}: files, links, folders and their
 * permissions) are not in the person's folder yet, or a file it was writing
 * lies beside its place. With neither, the agent ended between the last of
 * it and the record's own end: the folder has all of it.
 */
const landingCutIn = async (
  id: string,
  layer: Layer,
  owed: number
): Promise<Pick<Held, "landingCut">> =>
  layer.going !== undefined &&
  (owed > 0 ||
    (await halvesOf(id, layer)).length > 0 ||
    (await asidesOf(layer)).length > 0)
    ? {
        landingCut: {
          folder: layer.folder,
          ...(layer.kept?.length ? { kept: layer.kept } : {}),
        },
      }
    : {};

/** What a clone that is none for git any more holds: each of its entries, and why, where git says. */
const heldLoose = async (
  { path }: WorkspaceRef,
  { damage }: CopyAccess
): Promise<Held> => ({
  ...NOTHING_HELD,
  ...(damage ? { also: [heldWords.damaged(damage)] } : {}),
  strays: (await strayEntries(path)).length,
});

/** Whether workspace `workspace`'s copy is a git clone that is still there. */
const isClone = async (
  { path }: WorkspaceRef,
  access: CopyAccess
): Promise<boolean> =>
  access.layer.kind === "repo" &&
  (await lstat(access.at(join(path, ".git"))).catch(unlessGone(undefined))) !==
    undefined;

/**
 * Where a clone is cut again once it is deleted ({@link WorkspaceCut}): the
 * commit its HEAD is on, on `origin`'s branch `base` when that holds it, else
 * the one most recently committed to among those that do, else `base` all
 * the same: what no branch there holds, its carry does
 * ({@link keepStanding}, {@link writeCarry}). Git on this host once its
 * boundary is closed ({@link closedCloneGit}).
 */
const standsAt = async (
  workspace: WorkspaceRef,
  access: CopyAccess,
  base: string | undefined
): Promise<WorkspaceCut> => {
  const git = await closedCloneGit(workspace, access);
  const commit = await git(["rev-parse", "--verify", "HEAD^{commit}"]);
  const holders = (
    await git([
      "for-each-ref",
      "--sort=-committerdate",
      "--contains",
      commit,
      "--format=%(refname:lstrip=3)",
      "refs/remotes/origin/",
    ])
  )
    .split("\n")
    .filter((name) => name && name !== "HEAD");
  return {
    branch: (base && holders.includes(base) ? base : holders[0]) ?? base ?? "",
    commit,
  };
};

/**
 * Whether the work of a clone that holds nothing of its own went on in the
 * workspace cut from it, which landed it: its HEAD, at `stands`, is on no
 * branch of `origin`, and `landed` reaches it. It is cut again nowhere: the
 * hub opens what it served in that one.
 */
const wentOn = async (
  workspace: WorkspaceRef,
  access: CopyAccess,
  { commit }: WorkspaceCut,
  landed: readonly string[] | undefined
): Promise<boolean> => {
  if (!landed?.length) {
    return false;
  }
  const git = await closedCloneGit(workspace, access);
  const past = (of: readonly string[]): Promise<string> =>
    git(["rev-list", "--count", commit, "--not", ...of]);
  return (
    Number(await past(["--remotes=origin"])) > 0 &&
    Number(await past(notLanded(landed))) === 0
  );
};

/** The branch every cut of workspace `id` checks out first. */
const branchOf = (id: string): string => `ws/${shortId(id)}`;

/**
 * What a clone that holds nothing of its own ({@link holding}) needs to come
 * back past `origin`'s `base` (clone-history.ts), written into its one kept
 * carry (carry.ts `keptFolder`) in place of an earlier one's, before the
 * clone is deleted: its commits are on `origin`, on a branch that may be
 * deleted or pushed over while it is away, and what only its reflog names is
 * nowhere. With it goes what `read` says git ignores and no tool makes again,
 * into a carry of its own then (carry.ts `keptWith`).
 * Answers that carry; undefined, with none written, for a
 * clone the base alone brings back whole.
 */
const keepStanding = async (
  workspace: WorkspaceRef,
  access: CopyAccess,
  read: HeldApart,
  base: string | undefined
): Promise<Omit<Written, "left"> | undefined> => {
  await closedCloneGit(workspace, access);
  const { ignored, marked } = read;
  const kept =
    ignored.length > 0 ? keptWith(workspace.id) : keptFolder(workspace.id);
  const making = `${keptFolder(workspace.id)}.making`;
  await makeFolder(workspaceCarriesDir(), { mode: 0o700 });
  await dropCarry(workspace.id, making);
  try {
    await makeFolder(making, { mode: 0o700 });
    const needed = await keepCloneHistory(making, {
      base: base || undefined,
      branch: branchOf(workspace.id),
      dir: access.at(workspace.path),
    });
    if (!(
      needed ||
      ignored.length > 0 ||
      marked.entries.length > 0 ||
      marked.folders.length > 0
    )) {
      return;
    }
    const only = await keepMarks(making, access.at(workspace.path), read);
    await writeFile(
      readmeOf(making),
      await carryReadme({
        title: `Workspace ${workspace.id}, as it was when it was put away`,
        checkout: "clone",
        path: workspace.path,
        words: holdingWords({ ...NOTHING_HELD, bytes: 0 }),
        folder: making,
        coming: ignored.length > 0 ? IGNORED_DIR : undefined,
      }).then((text) => text.replaceAll(making, kept))
    );
    await dropCarry(workspace.id, kept);
    await rename(making, kept);
    await flushedWhole(kept);
    await withIgnored(workspace, access, kept, read);
    return {
      carry: kept,
      forOlder: await leftToOlder(kept, {
        ...only,
        ignored: ignored.map(({ path }) => textOf(path)),
      }),
    };
  } catch (error) {
    throw new Error(
      `Workspace ${workspace.id} was not archived: what it needs to come back could not be written, so nothing was deleted. ${error instanceof Error ? error.message : String(error)}`,
      { cause: error }
    );
  } finally {
    await dropCarry(workspace.id, making);
  }
};

/**
 * What a folder workspace that holds no work of its own goes on from when it
 * is made again (layer.ts `keepBegun`), in its one kept carry (carry.ts
 * `keptFolder`), since nothing of that is ever read again of the folder.
 * Answers that carry. An agent of 0.1.24 doesn't look for it, and takes the
 * work for new (older-names.ts).
 */
const keepStart = async (id: string, layer: Layer): Promise<string> => {
  const kept = keptFolder(id);
  const making = `${kept}.making`;
  await makeFolder(workspaceCarriesDir(), { mode: 0o700 });
  await dropCarry(id, making);
  try {
    await makeFolder(making, { mode: 0o700 });
    await keepBegun(id, layer, making, { changed: [], respelled: [] });
    await writeFile(
      readmeOf(making),
      carryWords.begunReadme(id, layer.folder, new Date().toISOString())
    );
    await dropCarry(id, kept);
    await rename(making, kept);
    await flushedWhole(kept);
    return kept;
  } catch (error) {
    throw new Error(
      `Workspace ${id} was not archived: what it goes on from could not be written, so nothing was deleted. ${errorText(error)}`,
      { cause: error }
    );
  } finally {
    await dropCarry(id, making);
  }
};

/** The permissions of what `read` marked in the clone at `clone`, and of what goes with it as it is, written into its carry `carry` (folder-marks.ts). Answers the entries of which only this says all ({@link OnlyMarked}). */
const keepMarks = async (
  carry: string,
  clone: string,
  { apart, excluded, ignored, marked }: HeldApart
): Promise<OnlyMarked> => {
  const copied = [
    ...excluded,
    ...apart.flatMap(({ from, path }) => (from === "folder" ? [path] : [])),
    ...ignored.map(({ path }) => path),
  ];
  const { attributes, modes: read } = await marksOf(bytesOf(clone), [
    ...marked.entries,
    ...copied,
  ]);
  const known = new Set(read.map(([path]) => path));
  const modes = [
    ...read,
    ...marked.folders.filter(([path]) => !known.has(path)),
  ];
  await writeFile(
    marksFile(carry),
    JSON.stringify({ attributes, modes } satisfies Marks)
  );
  const isOf = (among: readonly Bytes[], path: Bytes): boolean =>
    among.some((one) => {
      const bare = one.replace(FOLDER_SLASH, "");
      return path === bare || path.startsWith(`${bare}/`);
    });
  const usual = [marked.plain, executable(marked.plain)];
  const others = modes.flatMap(([path, mode]) =>
    usual.includes(mode) ||
    isOf(copied, path) ||
    (OWNERS_ALONE.includes(mode) && isOf(marked.untracked, path))
      ? []
      : [path]
  );
  return onlyMarked(others, attributes);
};

/** The permissions a carry's patch gives what is new, for its owner alone: a file, and one that runs or a folder. */
const OWNERS_ALONE: readonly number[] = [0o600, 0o700];

/** What git ignores of the clone, and no tool makes again, taken into its carry `carry`, whole but for that (ignored-files.ts `takeIgnored`): when it fails, all of it is in the clone and the carry goes. */
const withIgnored = async (
  workspace: WorkspaceRef,
  access: CopyAccess,
  carry: string,
  { ignored }: HeldApart
): Promise<void> => {
  const clone = access.at(workspace.path);
  const placed = (await placedSecrets(workspace.id)) ?? {};
  try {
    await takeIgnored(clone, carry, {
      deleted: await deletedSecrets(clone, clone, placed),
      placed,
      tops: ignored.map(({ path }) => path),
    });
  } catch (error) {
    await dropCarry(workspace.id, carry);
    throw error;
  }
};

/** What of its checkout's secret files the cut of workspace `id` copied into its clone (secret-files.ts `Placed`), in its state dir. */
const secretsFile = (id: string): string =>
  join(workspacesDir(), id, "secrets.json");

const placedSecrets = (id: string): Promise<Placed | undefined> =>
  readRecord(secretsFile(id), z.record(z.string(), z.string()));

/**
 * The folders workspace `id` alone owns outside its clone, scratch and state
 * dirs, each built from its copy at `clone` and read by nothing else: on
 * macOS its iOS Simulator build root in the Apple builds' root
 * (paths/workspace.ts `appleBuildsDir`), `<clone's folder name>`, where
 * build-both.sh syncs, builds (DerivedData) and logs (~5 GB), and its lock
 * there. None for a Linux view, whose path is the person's folder, nor
 * elsewhere: everything else a workspace caches is its own, in its scratch
 * dir (`workspaceCacheHome`) or its view's uppers (host-stores.ts), and goes
 * with them.
 */
const cacheOfWorkspace = (clone: string, form: LayerForm): string[] => {
  if (process.platform !== "darwin" || form === "overlay") {
    return [];
  }
  const name = basename(clone);
  return [join(appleBuildsDir(), name), join(appleBuildsDir(), ".locks", name)];
};

/**
 * Writes what a workspace holds that is nowhere else into a new carry folder
 * in `~/.cawco/carries` (carry.ts), git running on this host once its
 * boundary is closed ({@link closedCloneGit}'s checks first), its excluded
 * files copied as they are into its `excluded/` (carry.ts `copyToPart`),
 * what git kept of it into its `history/` (clone-history.ts), and answers it as {@link Written}; `skip`, its
 * items' handed-over outputs, left out of the uncommitted diff. A carry
 * that cannot be written whole, or that holds anything but folders and
 * files of its own, is taken away again and nothing is deleted.
 */
const writeCarry = async (
  workspace: WorkspaceRef,
  access: CopyAccess,
  read: HeldApart & { held: Held },
  skip: readonly string[],
  base: string | undefined
): Promise<Written> => {
  const { apart, excluded, flagged, held } = read;
  await closedCloneGit(workspace, access);
  return await intoCarry(workspace.id, async (carry) => {
    const ran = await runInCopy(access, workspace.path, [
      "sh",
      "-c",
      // git takes a repository of its own as a commit's name alone, and
      // fails on one with no commit yet: `copyApart` has each whole.
      `${SAFE_GIT_SHELL}${carrySteps(
        shellQuote(carry),
        held,
        [
          ...skip,
          ...apart.flatMap(({ from, path }) =>
            from === "folder" ? [shown(path)] : []
          ),
        ],
        "clone"
      )}`,
    ]);
    if (ran.exitCode !== 0) {
      throw new Error(ran.stderr.trim() || `exit ${ran.exitCode}`);
    }
    const dir = access.at(workspace.path);
    const toPart = (
      from: string,
      paths: readonly Bytes[],
      part: string
    ): Promise<string[]> => copyToPart([{ from, paths, under: "" }], part);
    const left = [
      ...(excluded.length > 0
        ? await toPart(dir, excluded, join(carry, "excluded"))
        : []),
      ...(await copyApart(
        apart,
        { dir, gitDir: join(dir, ".git") },
        carry,
        toPart
      )),
    ];
    const changed = join(carry, CHANGED_TREE);
    const tree = await readFile(changed, "utf8").catch(unlessGone(""));
    await rm(changed, { force: true });
    await keepCloneHistory(carry, {
      base: base || undefined,
      branch: branchOf(workspace.id),
      dir,
      ...(flagged ? { flagged } : {}),
      ...(tree.trim() ? { tree: tree.trim() } : {}),
    });
    const only = await keepMarks(carry, dir, read);
    await ownFilesOnly(carry);
    return {
      forOlder: await leftToOlder(carry, {
        ...only,
        ignored: read.ignored.map(({ path }) => textOf(path)),
      }),
      left,
    };
  });
};

/** A new carry before its README: `left`, what was not copied, and `forOlder`, what an older agent leaves in it (carry-older.ts). */
interface Written {
  carry: string;
  forOlder: CarryLeft[];
  left: string[];
  /** What a folder workspace's delegate spelled anew (layer.ts `Respelled`). */
  respelled?: readonly Respelled[];
}

/**
 * The carry of workspace `id`'s folder at `path`, which is no git clone: its
 * own entries ({@link strayEntries}) copied into a new carry folder on this
 * host (carry.ts `copyStrays`), and those not copied. One that could not be
 * written whole is taken away again, and nothing is deleted.
 */
const carryStrays = (id: string, path: string): Promise<Written> =>
  intoCarry(id, async (carry) => ({
    forOlder: [],
    left: await copyStrays(
      path,
      (await strayEntries(path)).map(bytesOf),
      carry
    ),
  }));

/**
 * Workspace `id`'s carry written by `fill`, which answers the rest of
 * {@link Written}. One that could not be written whole is taken away again, and the
 * archive refuses: nothing is deleted.
 */
const intoCarry = async (
  id: string,
  fill: (carry: string) => Promise<Omit<Written, "carry">>
): Promise<Written> => {
  const carry = carryFolder(id);
  await makeFolder(workspaceCarriesDir(), { mode: 0o700 });
  try {
    return { carry, ...(await fill(carry)) };
  } catch (error) {
    await rm(carry, { recursive: true, force: true });
    throw new Error(
      `Workspace ${id} was not archived: its carry could not be written, so nothing was deleted. ${error instanceof Error ? error.message : String(error)}`,
      { cause: error }
    );
  }
};

/**
 * The carry of a folder workspace's change set (layer.ts `workOf`): each
 * written path copied as the delegate left it into the carry's `changes/`,
 * at its path in the folder, from whichever of its layers has it (layer.ts
 * `writtenFrom`), and each deleted one named in `deleted.json`; with its
 * baseline and what its landings did, for the workspace made again. One that
 * could not be written whole, a path of the change set missing from it
 * among them, is taken away again, and nothing is deleted.
 */
const carryChanged = (id: string, layer: Layer): Promise<Written> =>
  intoCarry(id, async (carry) => {
    const { changed, folders, respelled } = await workOf(id, layer);
    const paths = (change: ChangedPath["change"]): string[] =>
      changed.flatMap((each) => (each.change === change ? [each.path] : []));
    const written = paths("write");
    const changes = changesOf(carry);
    await makeFolder(changes, { mode: 0o700 });
    const marks: Marks = { attributes: [], modes: [] };
    const alone = folders.map(({ path }) => path);
    for (const tree of writtenFrom(layer, [...written, ...alone])) {
      const { attributes, modes: own } = await writtenMarks(layer.folder, tree);
      marks.attributes.push(...attributes);
      marks.modes.push(...own);
    }
    const left = await copyToPart(
      writtenFrom(layer, written).map(({ from, paths: own, under }) => ({
        from,
        paths: own.map(bytesOf),
        under,
      })),
      changes
    );
    const { files, links } = await partAt(changes);
    for (const path of written) {
      const there =
        files.has(bytesOf(path)) ||
        links.has(bytesOf(path)) ||
        left.some((one) => one.startsWith(`${pathWords(path)}: `));
      if (!there) {
        throw new Error(
          `${pathWords(path)}, which it changed, could not be copied`
        );
      }
    }
    const made = await keepAlone(layer.folder, alone, changes, marks);
    await writeFile(marksFile(carry), JSON.stringify(marks));
    const deleted = paths("delete");
    await writeFile(
      deletedFile(carry),
      JSON.stringify(
        {
          deleted: deleted.filter((path) => !isUnspoken(path)),
          deletedBytes: deleted.filter(isUnspoken),
          folders: alone,
        } satisfies Deleted,
        null,
        2
      )
    );
    await keepBegun(id, layer, carry, { changed, respelled });
    await keepPutBack(id, carry);
    await keepUnread(id, carry);
    // With no file to put back, an older agent puts back nothing.
    const isAlone = ![...written, ...deleted].some((path) => !isUnspoken(path));
    return {
      forOlder: await leftToOlder(carry, {
        ...(await markedInCopy(layer.folder, changes, marks)),
        deleted: deleted.filter(isUnspoken),
        folders: made.filter((path) => isAlone || isUnspoken(path)),
        respelled,
      }),
      left,
      respelled,
    };
  });

/** Those of `alone`, the folders that are its work by themselves, that `folder` lacks made in the carry's part `changes`: one it has too is in `marks`, as only its permissions are the delegate's. Every folder of the part then has the permissions `marks` says, but that its owner may always read and write it, as carry.ts `copyStrays` gives them. Answers those it made. */
const keepAlone = async (
  folder: string,
  alone: readonly string[],
  changes: string,
  { modes }: Marks
): Promise<string[]> => {
  const made: string[] = [];
  const partOf = (path: string): string =>
    isUnspoken(path) ? bytesPart(changes) : changes;
  for (const path of alone) {
    const theirs = await statAt(pathIn(bytesOf(folder), bytesOf(path)));
    if (!theirs?.isDirectory()) {
      await madeWhole(pathIn(bytesOf(partOf(path)), bytesOf(path)));
      made.push(path);
    }
  }
  for (const [path, mode] of modes) {
    const copy = pathIn(bytesOf(partOf(textOf(path))), path);
    if ((await statAt(copy))?.isDirectory()) {
      await chmod(onDisk(copy), openToOwn(mode));
    }
  }
  return made;
};

/** Entries of a clone or a view of which only a carry's `marks.json` says all: `closed`, those with other permissions than what puts them back gives, or an access list; `tagged`, those with other attributes. */
type OnlyMarked = Required<Pick<PastOlder, "closed" | "tagged">>;

const onlyMarked = (
  closed: readonly Bytes[],
  attributes: Marks["attributes"]
): OnlyMarked => {
  const having = (is: (name: string) => boolean): Bytes[] =>
    attributes.flatMap(([path, has]) =>
      has.some(([name]) => is(name)) ? [path] : []
    );
  return {
    closed: [...new Set([...closed, ...having(isAccess)])].map(textOf),
    tagged: having((name) => !isAccess(name)).map(textOf),
  };
};

/** {@link OnlyMarked} of `marks`, against a plain copy of the carry's part `changes` and what `folder` has itself: what stands there so is no work of the delegate's. */
const markedInCopy = async (
  folder: string,
  changes: string,
  { attributes, modes }: Marks
): Promise<OnlyMarked> => {
  const others: Bytes[] = [];
  const isTheirs = new Set<Bytes>();
  for (const [path, mode] of modes) {
    const [copy, theirs] = await Promise.all(
      [changes, folder].map((dir) => statAt(pathIn(bytesOf(dir), path)))
    );
    // An older agent puts what is in a folder in the one that is there.
    const isIn = theirs?.isDirectory() === true;
    const plain = isIn ? theirs : (copy ?? theirs);
    const isPlain =
      plain !== undefined && mode <= 0o777 && permissionsOf(plain) === mode;
    if (!copy && isPlain) {
      isTheirs.add(path);
    }
    // One in the part for names that are no UTF-8 is named with that.
    if (!(isPlain || isUnspoken(textOf(path)))) {
      others.push(path);
    }
  }
  return onlyMarked(
    others,
    attributes.filter(([path]) => !isTheirs.has(path))
  );
};

/** How much a folder workspace holds that its folder does not have: each file, link and folder one. */
const countOf = ({ anew, changed, folders }: ChangeWork): number =>
  anew.length + changed.length + folders.length;

/** The attributes and permissions of what the delegate wrote (`tree`) and of the folders it is in, by path in `folder`; but for a folder that has them there too, whose permissions are its own to change. */
const writtenMarks = async (
  folder: string,
  { from, paths, under }: WrittenFrom
): Promise<Marks> => {
  const { attributes, modes } = await marksOf(
    bytesOf(from),
    paths.map(bytesOf)
  );
  const own = bytesOf(folder);
  const kept = await Promise.all(
    modes.map(async ([path, mode]): Promise<Marks["modes"]> => {
      const at = pathIn(bytesOf(under), path);
      const theirs = await statAt(pathIn(own, at));
      return theirs?.isDirectory() && permissionsOf(theirs) === mode
        ? []
        : [[at, mode]];
    })
  );
  return {
    attributes: attributes.map(([path, has]) => [
      pathIn(bytesOf(under), path),
      has,
    ]),
    modes: kept.flat(),
  };
};

/**
 * {@link CONTROL_WORKSPACE_ARCHIVE}: the boundary killed first with
 * everything in it, never started ({@link stopWorkspaceBoundary}); then what
 * the clone holds that is nowhere else is read on this host
 * ({@link holding}, {@link WorkspaceUnlanded}). Anything there keeps the
 * clone, its state and scratch dirs, and answers `held`: nothing is
 * deleted. Holding nothing, the clone is deleted with what it owns outside
 * it ({@link cacheOfWorkspace}), but for the files git ignores that no tool
 * makes again, which go into its carry (ignored-files.ts);
 * `closeBoundary` takes its state and scratch dirs and its module folder
 * (boundary/stop.ts `removeWorkspaceDirs`).
 */
export const archiveWorkspace = (
  asked: WorkspaceArchive,
  ofCheckout = false
): Promise<WorkspaceArchived> => closeClone(asked, "keep", ofCheckout);

/**
 * {@link CONTROL_WORKSPACE_DISCARD}: as {@link archiveWorkspace}, but what
 * the clone holds that is nowhere else (its unlanded commits, changes,
 * stashes and excluded files) is written to a carry in `~/.cawco/carries` (carry.ts), git on
 * this host, which must be whole before anything is deleted. A folder that
 * is no git clone any more has its own entries copied there as they are
 * (carry.ts `copyStrays`).
 */
export const discardWorkspace = (
  asked: WorkspaceArchive,
  ofCheckout = false
): Promise<WorkspaceArchived> =>
  closeClone({ ...asked, unlanded: "keep" }, "carry", ofCheckout);

/**
 * {@link CONTROL_WORKSPACE_PUT_AWAY}: as {@link discardWorkspace}, but the
 * clone goes only if what was written brings it back ({@link lostBy}): else
 * the carry goes again, and it is held with why. One whose landing was cut
 * off is held too, nothing written.
 */
export const putAwayWorkspace = (
  asked: WorkspaceArchive,
  ofCheckout = false
): Promise<WorkspaceArchived> =>
  closeClone({ ...asked, unlanded: "keep" }, "return", ofCheckout);

/** What a close does with a copy that holds something: it is kept (`keep`), or goes with that in a carry (`carry`), or so only when it can be made again (`return`). */
type HeldGoes = "carry" | "keep" | "return";

/**
 * {@link CONTROL_WORKSPACE_OUTPUTS}: what a closing workspace's
 * `$TMPDIR/outputs/` holds (host-scratch.ts `outputsListed`), listed on this
 * host as {@link closeClone} reads its copy: its boundary killed first and
 * never started, and every process left running from it ended, so nothing
 * writes the folder while its files are read and carried after this. A
 * workspace whose boundary cannot start (a damaged record) is read all the
 * same.
 */
export const workspaceOutputs = async (
  workspace: WorkspaceRef
): Promise<OutputsListed> => {
  await stopWorkspaceBoundary(workspace);
  await endLeftInside(workspace);
  return await outputsListed(workspace.id);
};

/**
 * {@link CONTROL_WORKSPACE_CLONES}: the folders directly under
 * `~/.worktrees`, by absolute path; none when it was never there. Refused
 * while it is away ({@link PlaceAway}): none of them is gone for that.
 */
export const worktreeFolders = async (): Promise<string[]> => {
  const root = expandHome("~/.worktrees");
  await refuseAwayAt(placeAway(root));
  return (await folderEntries(root))
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(root, entry.name));
};

/** A scratch dir's name: a workspace id's first 8 characters. */
const SCRATCH_NAME = /^[0-9a-f]{8}$/u;

/** {@link CONTROL_WORKSPACE_FOLDERS}: the state dirs of workspaces CawCo cut, by id, the scratch dirs left without one, and what those of a folder that held nothing go on from. A place's and a design's are none of them. */
export const workspaceFolders = async (): Promise<WorkspaceFolders> => {
  const [states, scratch] = await Promise.all(
    [workspacesDir(), workspaceScratchRoot()].map((dir) =>
      readdir(dir).catch(unlessGone<string[]>([]))
    )
  );
  const beside = new Set(states.map(shortId));
  return {
    begun: await begunKept(),
    scratch: scratch.filter(
      (name) => SCRATCH_NAME.test(name) && !beside.has(name)
    ),
    states: states.filter((id) => workspaceIdKindOf(id) === "clone"),
  };
};

/** How many times {@link endLeftInside} reads and kills: enough for a process forked between a reading and its kill. */
const LEFT_INSIDE_PASSES = 5;

/** How long a SIGKILLed process has to leave the table before {@link endLeftInside} reads it as still running. */
const LEFT_INSIDE_SETTLE_MS = 500;

/** The user's service manager, which adopts what a process of the user's session left (Linux `systemd --user`, macOS `launchd`). */
const SERVICE_MANAGER = /(^|\/)(systemd --user|launchd)( |$)/u;

/** A process left running from a clone, and whose it is ({@link whoseLeft}). */
interface LeftInside {
  command: string;
  /** Set for one of someone else's: the live process outside the clone it hangs from. */
  owner?: { command: string; pid: number };
  pid: number;
}

/**
 * Whose each process in `found` is (all of them running from a clone or its
 * scratch dir): CawCo's when it, or a process up its tree, is this agent,
 * its keeper or one of the keeper's children (a session, a boundary); or
 * when the first process up its tree that runs from outside the clone is
 * init or the user's service manager: an orphan whose starter is gone,
 * which nothing of the person's holds (the Mac's 9-day `vite preview`,
 * launchd its parent). Anyone else's (`owner` set) hangs from a live
 * process outside the clone that is none of CawCo's: the person's terminal
 * shell, an editor.
 */
const whoseLeft = async (
  found: readonly { command: string; pid: number }[]
): Promise<LeftInside[]> => {
  const lineage = await processLineage();
  const parent = new Map(lineage.map((one) => [one.pid, one.ppid]));
  const held = (await keeperChildren()).map((child) => child.pid);
  const cawco = new Set([
    process.pid,
    ...held,
    ...held.flatMap((pid) => {
      const keeper = parent.get(pid);
      return keeper === undefined ? [] : [keeper];
    }),
  ]);
  const inside = new Set(found.map((one) => one.pid));
  const upFrom = (pid: number): number[] => {
    const chain: number[] = [];
    for (let at = parent.get(pid); at !== undefined && at > 1;) {
      if (chain.includes(at)) {
        break;
      }
      chain.push(at);
      at = parent.get(at);
    }
    return chain;
  };
  return await Promise.all(
    found.map(async (one): Promise<LeftInside> => {
      const chain = upFrom(one.pid);
      if (cawco.has(one.pid) || chain.some((pid) => cawco.has(pid))) {
        return one;
      }
      const outside = chain.find((pid) => !inside.has(pid));
      if (outside === undefined) {
        return one;
      }
      const command = (await commandLine(outside)) ?? "";
      return SERVICE_MANAGER.test(command)
        ? one
        : { ...one, owner: { pid: outside, command } };
    })
  );
};

/** A command's first three words, with "…" where more followed. */
const firstWords = (cmd: string): string => quote(cmd);

/** Processes in words: `pid 12 (vite preview)`, each command cut short. */
const processWords = (left: readonly LeftInside[]): string =>
  left
    .map((one) => `pid ${one.pid} (${cutShort(one.command, 200)})`)
    .join("; ");

/**
 * A Linux workspace's view's processes, every process in its namespace,
 * ended whole (layer.ts `endView`; every Linux workspace has a view, which
 * lays its overlays over the host's stores), each named in the log as
 * {@link endLeftInside} names what it ends: a folder's view's path is the
 * person's folder, whose own processes run outside the view and are never
 * the workspace's. Nothing for a workspace whose view is not running.
 */
const endViewProcesses = async (workspace: WorkspaceRef): Promise<void> => {
  const { ended, left } = await endView(workspace.id);
  if (ended.length > 0) {
    console.info(
      `[workspace] ${workspace.id}: ended ${ended.length} process(es) left running in its view once its boundary was stopped: ${ended.map((one) => `pid ${one.pid} (${cutShort(one.command, 200)})`).join("; ")}`
    );
  }
  if (left.length > 0) {
    throw new Error(
      `Workspace ${workspace.id} was not archived: pid ${left.join(", ")} of its view still ${left.length === 1 ? "runs" : "run"} after SIGKILL, so nothing was deleted.`
    );
  }
};

/**
 * Every process left running from workspace `workspace`'s clone or scratch
 * dir once its boundary is stopped (live-processes.ts `processesWithin`: its
 * working directory or executable there, or its command line naming a path
 * there) that is CawCo's ({@link whoseLeft}), SIGKILLed, reading again
 * after each round. The boundary's own stop ends what runs inside it, each
 * process it started by name on macOS (boundary/processes.ts `killAnswering`); a
 * process that left it before its profile carried that name, or that a
 * session's host shell left, is ended here. On the Mac on 2026-10-24 a
 * `vite preview` from workspace bcaa39e4's clone, its parent launchd,
 * still held port 55978 nine days after that workspace was archived and its
 * folder gone. One of the person's own (their shell or editor there) is
 * never ended: the archive throws naming it and what it hangs from, nothing
 * is deleted, and the next sweep tries again. So does one of CawCo's still
 * there after the rounds. Its path is read only when it is a folder of the
 * workspace's own (layer.ts `ownFolderSync`): a Linux view's, or a path
 * whose layer is gone, is the person's folder, where the person's own
 * sessions and CawCo's other sessions run, none of them the workspace's.
 */
const endLeftInside = async (workspace: WorkspaceRef): Promise<void> => {
  await endViewProcesses(workspace);
  const roots = [
    ...(ownFolderSync(workspace.id, workspace.path) ? [workspace.path] : []),
    workspaceScratchDir(workspace.id),
    workspaceTmpDir(workspace.id),
  ];
  const read = async () =>
    await whoseLeft(
      (await processesWithin(roots)).filter((one) => one.pid !== process.pid)
    );
  const killed = new Map<number, string>();
  // One pass: what is CawCo's and not killed yet, killed and given time to
  // leave; whether it found any. Up to LEFT_INSIDE_PASSES, while each finds some.
  const pass = Effect.gen(function* () {
    const fresh = (yield* fromPromise(read)).filter(
      (one) => !(one.owner || killed.has(one.pid))
    );
    if (fresh.length === 0) {
      return false;
    }
    for (const one of fresh) {
      signalPid(listedPid(one.pid), "SIGKILL");
      killed.set(one.pid, one.command);
    }
    yield* Effect.sleep(LEFT_INSIDE_SETTLE_MS);
    return true;
  });
  await runPromise(
    pass.pipe(
      Effect.repeat({
        times: LEFT_INSIDE_PASSES - 1,
        while: (found) => found,
      })
    )
  );
  if (killed.size > 0) {
    console.info(
      `[workspace] ${workspace.id}: ended ${killed.size} process(es) left running from its clone or scratch dir once its boundary was stopped: ${[...killed].map(([pid, command]) => `pid ${pid} (${cutShort(command, 200)})`).join("; ")}`
    );
  }
  const left = await read();
  const owned = left.filter((one) => one.owner);
  if (owned.length > 0) {
    throw new Error(
      `Workspace ${workspace.id} was not archived: ${owned.map((one) => `pid ${one.pid} (${cutShort(one.command, 200)}), under pid ${one.owner?.pid} (${cutShort(one.owner?.command ?? "", 200)})`).join("; ")} ${owned.length === 1 ? "runs" : "run"} from its clone or scratch dir, started from outside CawCo, so ${owned.length === 1 ? "it is" : "they are"} left running and nothing was deleted; the archive is tried again at the next sweep.`
    );
  }
  if (left.length > 0) {
    throw new Error(
      `Workspace ${workspace.id} was not archived: ${processWords(left)} still ${left.length === 1 ? "runs" : "run"} from its clone or scratch dir after SIGKILL, so nothing was deleted.`
    );
  }
};

/**
 * What a clone being archived holds that is nowhere else ({@link holding}),
 * written to a new carry before anything is deleted ({@link writeCarry}; a
 * folder that is no git clone has its own entries copied, {@link
 * carryStrays}), with its README; and where a git clone stood
 * ({@link standsAt}), for a cut again that restores the carry.
 */
const carryAway = async (
  workspace: WorkspaceRef,
  access: CopyAccess,
  request: WorkspaceArchive,
  read: HeldApart & { held: Held },
  skip: readonly string[]
): Promise<Omit<Saved, "wrote"> & { carry: string }> => {
  const { held } = read;
  const words = holdingWords({ ...held, bytes: 0 });
  // A folder's carry is its change set; `strays` is read only in a copy that
  // is no git clone any more: no git writes either, their entries are copied.
  const { layer } = access;
  let written: Written;
  let checkout: CarrySource;
  if (layer.kind === "folder") {
    written = await carryChanged(request.id, layer);
    checkout = {
      id: request.id,
      // A stage clone's or pin's copy of a folder (layer.ts `layerOf`) is a copy as a Mac's is.
      form: layer.form === "overlay" ? "overlay" : "copy",
      folder: layer.folder,
      path: layer.path,
    };
  } else if (held.strays === undefined) {
    written = await writeCarry(workspace, access, read, skip, request.base);
    checkout = "clone";
  } else {
    written = await carryStrays(request.id, workspace.path);
    checkout = "folder";
  }
  const { carry, forOlder, left, respelled } = written;
  const head =
    checkout === "clone"
      ? await standsAt(workspace, access, request.base)
      : undefined;
  await writeFile(
    readmeOf(carry),
    await carryReadme({
      title: `Workspace ${request.id}, saved before it was archived`,
      checkout,
      path: workspace.path,
      words,
      folder: carry,
      coming: read.ignored.length > 0 ? IGNORED_DIR : undefined,
      left,
      respelled,
    })
  );
  await flushedWhole(carry);
  if (checkout === "clone") {
    await withIgnored(workspace, access, carry, read);
  }
  console.info(
    `[workspace] ${request.id}: ${words} in ${workspace.path} saved to the carry ${carry}`
  );
  return { carry, forOlder, head };
};

/**
 * A copy that holds work and is kept, answered with its size on disk (a
 * Linux view's: its upper and work dirs). A clone kept goes on borrowing
 * from its object pool: its unlanded work was never in the pool, which holds
 * only what its origin has, and nothing ever leaves the pool.
 */
const keepHeld = async (
  workspace: WorkspaceRef,
  access: CopyAccess,
  held: Held
): Promise<WorkspaceHolding> => {
  const kept: WorkspaceHolding = {
    ...held,
    bytes: await folderBytes([
      access.layer.form === "overlay" ? layerDir(workspace.id) : workspace.path,
    ]),
  };
  console.info(
    `[workspace] ${workspace.id}: not archived: its copy ${workspace.path} holds ${holdingWords(kept)}; its boundary is closed and nothing was deleted`
  );
  return kept;
};

/** The workspaces an archive or discard is closing ({@link closeClone}): no clone of theirs is converted meanwhile ({@link poolHeldClones}). */
const archiving = new Map<string, number>();

/**
 * {@link closeClone}'s close, once a conversion of the clone to its object
 * pool under way has finished (object-pool.ts `borrowFromPool`), and with
 * none begun until it ends: its git reads the clone's store as it stands.
 */
const closeClone = async (
  request: WorkspaceArchive,
  goes: HeldGoes,
  ofCheckout: boolean
): Promise<WorkspaceArchived> => {
  archiving.set(request.id, (archiving.get(request.id) ?? 0) + 1);
  try {
    await conversionOf(request.id);
    return await closeCloneNow(request, goes, ofCheckout);
  } finally {
    const left = (archiving.get(request.id) ?? 1) - 1;
    if (left > 0) {
      archiving.set(request.id, left);
    } else {
      archiving.delete(request.id);
    }
  }
};

/** Where the workspace whose archive answered `answered` is made again: a clone at its HEAD, a folder's of the folder, each with its carry. */
const cutOfAnswer = (
  answered: WorkspaceArchived | undefined
): WorkspaceCut | FolderRemake | undefined => {
  const carry = answered?.carry ?? undefined;
  if (answered?.head) {
    return { ...answered.head, ...(carry ? { carry } : {}) };
  }
  return carry ? { carry } : undefined;
};

/** What an archive that finds no copy, or one it can't be of any work, answers: what the one that removed it did ({@link answerFile}), when it said. A create never finished, or a project deleted for good, has nothing to come back to. */
const answeredBefore = async ({
  id,
  unlanded,
}: WorkspaceArchive): Promise<WorkspaceArchived> => {
  if (unlanded === "unmade") {
    return { carry: null };
  }
  if (unlanded === "drop") {
    await rm(answerFile(id), { force: true });
    await removeKept(id);
    return { carry: null };
  }
  const answered = await readRecord(answerFile(id), WorkspaceArchivedSchema);
  return answered ?? { carry: null };
};

/** Every carry of workspace `id`'s clones that held nothing of their own removed with what they hold: its project was deleted for good. */
const removeKept = async (id: string): Promise<void> => {
  for (const carry of await keptOf(id)) {
    await removeTree(carry);
  }
};

/** What the archive of workspace `id` `answered` on record before its copy goes, and what its cut had offered it of its carries' ignored files offered to none after it. */
const noteAnswer = async (
  id: string,
  answered: WorkspaceArchived
): Promise<void> => {
  await writeStateFile(answerFile(id), JSON.stringify(answered));
  // The cut of an agent of 0.1.23 or before notes no secrets, and offers nothing.
  if (await placedSecrets(id)) {
    await markOffered(id, cutOfAnswer(answered)?.carry);
  }
};

const closeCloneNow = async (
  request: WorkspaceArchive,
  goes: HeldGoes,
  ofCheckout: boolean
): Promise<WorkspaceArchived> => {
  const path = request.path ?? (await createdPath(request.id));
  if (!path) {
    await removeWorkspaceDirs(request.id);
    return await answeredBefore(request);
  }
  // Its copy may stand on a disk that is away: it is not gone.
  await refuseAwayAt(copyAway(path));
  const workspace: WorkspaceRef = { id: request.id, path };
  const skip = request.skip ?? [];
  // Nothing writes the copy from here on: its boundary and every process of
  // its view end, and what reads it below runs in it alone.
  await stopWorkspaceBoundary(workspace);
  await endLeftInside(workspace);
  // Read unless it names a copy with nothing of anyone's own (a request
  // naming no mode is a `keep`), or its create never finished: no session
  // ran in it (layer.ts `markMade`). Unread, a Linux view is not started to
  // close it, so a view that cannot mount is still discarded.
  const unread = request.unlanded === "unmade" || request.unlanded === "drop";
  const layer = await layerOf(workspace.id, workspace.path).catch(
    (error: Error) => {
      if (unread) {
        return;
      }
      throw new Error(
        `Workspace ${workspace.id} was not archived: what it holds could not be read, so nothing was deleted. ${error.message}`,
        { cause: error }
      );
    }
  );
  if (!layer) {
    // No layer there (a create cut short before it made one, a clone already
    // gone from its path, or a copy this agent's last process was deleting):
    // nothing of the folder is the workspace's, and what is left of its copy
    // and what it has here by its id go as for any close
    // (boundary/stop.ts `removeWorkspaceDirs`). But for what a delegate wrote
    // in a view whose record is gone: nothing says what that is of.
    for (const upper of unread ? [] : await uppersAlone(workspace.id)) {
      if ((await strayEntries(upper)).length > 0) {
        throw new Error(
          `Workspace ${workspace.id} was not archived: the record of its view of ${path} is gone, and what was written there is in ${upper}, so nothing was deleted.`
        );
      }
    }
    await finishRemoval(workspace.id, path);
    await closeBoundary(workspace);
    console.info(
      `[workspace] ${request.id}: archived; it had no copy at ${path}, and its state, scratch dir and module folder are gone`
    );
    return await answeredBefore(request);
  }
  const access =
    layer.made && !unread
      ? await accessTo(
          workspace,
          await landing.run(workspace.id, async () =>
            // As a landing that ran until now left it.
            caughtUp(workspace.id, (await readLayer(workspace.id)) ?? layer)
          )
        )
      : undefined;
  try {
    if (request.unlanded === "unmade" && layer.kind === "repo") {
      // What a cut gave back of the ignored files is in the clone alone.
      const placed = await placedSecrets(workspace.id);
      await takeAllAgain(workspace.id, workspace.path, placed);
    }
    const answered = access && (await closedBefore(workspace, access, request));
    if (answered) {
      return answered;
    }
    return await readAndClose(workspace, layer, access, request, {
      goes,
      ofCheckout,
      skip,
    });
  } finally {
    // A Linux view the reads above ran in (`accessTo` starts a folder's
    // again) ends with them, and so does a clone's view over the host's
    // stores: a workspace kept holds nothing running, and one removed ended
    // it already.
    await endView(request.id).catch(() => undefined);
  }
};

/**
 * What an archive answers of a view that one before it was taking away
 * (cut-short.ts): that one's answer, the removal finished, when nothing in
 * the view is newer than the carry it named; held, with why, when that carry
 * can't be read or what is missing can't be put back; nothing for a view that
 * is whole, or is again, or whose asker knows that it isn't (`knowing`), which
 * is read as any.
 */
const closedBefore = async (
  workspace: WorkspaceRef,
  access: CopyAccess,
  { knowing }: WorkspaceArchive
): Promise<WorkspaceArchived | undefined> => {
  const { layer } = access;
  const cut = await cutShortOf(workspace.id, layer);
  if (!cut) {
    return;
  }
  const { answer, isNewer, unread } = cut;
  if (unread === undefined && !isNewer) {
    await removeCopy(workspace, layer);
    console.info(
      `[workspace] ${workspace.id}: archived; what an archive before this one had left of its ${goneFolder(layer, undefined)} is gone, and nothing in it was newer than ${answer.carry ?? "what that one read"}`
    );
    return answer;
  }
  const failed =
    unread === undefined ? await wholeForArchive(workspace.id, layer, cut) : [];
  const carry = answer.carry ?? "";
  if (knowing || (unread === undefined && failed.length === 0)) {
    return;
  }
  return {
    carry: null,
    held: await keepHeld(workspace, access, {
      ...NOTHING_HELD,
      also: [carryWords.cutShortMissing],
      dirty: countOf(await workOf(workspace.id, layer)),
      notBack:
        unread === undefined
          ? carryWords.cutShortFailed(carry, failed)
          : carryWords.cutShortUnread(carry, unread),
    }),
  };
};

/**
 * {@link gitRefusal} for a copy {@link holding} would run git in: one that
 * is there and a git clone. A copy already deleted, or no git clone any more
 * (its entries counted as `strays`), runs no git and is refused nothing.
 */
const refusedClone = async (
  workspace: WorkspaceRef,
  access: CopyAccess
): Promise<string | undefined> => {
  const copy = access.at(workspace.path);
  if (
    !(await lstat(copy).catch(() => undefined)) ||
    (await noRepositoryAt(copy))
  ) {
    return;
  }
  return await gitRefusal(workspace, access);
};

/** Whether the entry `path` of the clone at `top` is in a folder that a tool makes again (folder-inventory.ts). */
const isInRemade = async (top: Bytes, path: Bytes): Promise<boolean> => {
  for (const over of foldersAbove([path])) {
    if (await isRemade(pathIn(top, over))) {
      return true;
    }
  }
  return false;
};

/** The folders of workspace `workspace`'s clone that can't be opened (core closed-folders.ts), in words; undefined with none but CawCo's own stand-ins and what is in a folder a tool makes again. */
const notOpenedIn = async (
  { path }: WorkspaceRef,
  access: CopyAccess
): Promise<string | undefined> => {
  const clone = access.at(path);
  if (!(await lstat(clone).catch(unlessGone(undefined)))) {
    return;
  }
  const { stderr, stdout } = await runInCopy(access, path, [
    "sh",
    "-c",
    closedFolders('printf "%s\\0" "$at"'),
  ]);
  const closed = stdout.split("\0").filter(Boolean);
  const failed = stderr.split("\n").filter(Boolean);
  const denied = new Set(cloneDenies(clone).map((deny) => deny.path));
  const own: string[] = [];
  const others: string[] = [];
  for (const entry of closed) {
    const at = pathIn(bytesOf(clone), entry);
    if (denied.has(textOf(at)) || (await isInRemade(bytesOf(clone), entry))) {
      continue;
    }
    const isOwn = (await statAt(at))?.uid === BigInt(process.geteuid?.() ?? 0);
    (isOwn ? own : others).push(pathWords(join(path, textOf(entry))));
  }
  if (own.length + others.length > 0) {
    return heldWords.closed(own, others);
  }
  // The look says a line of its own for each folder it can't go into: any more are of something it could not read.
  const [why] = failed.slice(closed.length);
  return why === undefined ? undefined : heldWords.unlooked(why);
};

/**
 * {@link closeClone} once nothing runs in the copy but what reads it: what
 * it holds read ({@link holding}), then kept, or carried away and removed.
 * A clone CawCo does not run git in ({@link refusedClone}) is kept unread.
 * With no `access`, nothing of it is read: it holds nothing and is removed.
 */
const readAndClose = async (
  workspace: WorkspaceRef,
  layer: Layer,
  access: CopyAccess | undefined,
  request: WorkspaceArchive,
  {
    goes,
    ofCheckout,
    skip,
  }: {
    goes: HeldGoes;
    ofCheckout: boolean;
    skip: readonly string[];
  }
): Promise<WorkspaceArchived> => {
  const read = access && (await readableClone(workspace, access));
  if (access && typeof read === "string") {
    return {
      carry: null,
      held: await keepHeld(workspace, access, {
        ...NOTHING_HELD,
        refused: read,
      }),
    };
  }
  const on = typeof read === "string" ? undefined : read;
  if (access && layer.kind === "repo" && !on?.damage) {
    await refreshOrigin(workspace, access);
    await ignoredReturned(workspace.id);
  }
  // Read and written before the copy goes: where it is made again, and what
  // it carries.
  const kept = on
    ? await asItStands(workspace, on, request, {
        goes,
        ofCheckout,
        skip,
      })
    : { held: NOTHING_HELD, ignored: [], saved: NOTHING_SAVED };
  if ("stays" in kept) {
    return {
      carry: null,
      held: await keepHeld(workspace, kept.on, kept.stays),
    };
  }
  const { held, ignored, saved } = kept;
  const { carry, forOlder, head } = saved;
  const answer: WorkspaceArchived = {
    ...(layer.kind === "folder" && held.also ? { also: held.also } : {}),
    carry,
    ...(forOlder.length > 0 ? { forOlder } : {}),
    ...(head ? { head } : {}),
    ...(ignored.length > 0 ? { ignored: ignoredSaved(ignored) } : {}),
  };
  if (access) {
    await noteAnswer(request.id, answer);
  }
  const cached = await removeCopy(workspace, layer);
  console.info(
    `[workspace] ${request.id}: archived; its ${goneFolder(layer, held.strays)}, state, scratch dir, module folder and ${cached} other cache folders of its own are gone${head ? `; it is made again at ${shortSha(head.commit)} on origin's ${head.branch}${(carry ?? head.carry) ? `, from its carry ${carry ?? head.carry}` : ""}` : ""}`
  );
  if (!access) {
    // One never made, or going since an archive before this one
    // (layer.ts `removeLayer`): that one's answer stands.
    return await answeredBefore(request);
  }
  // Its next cut starts from what this close wrote, and one let go of starts
  // nowhere: what only that one has of its ignored files is kept.
  await dropKept(request.id, goesOnFrom(layer, saved));
  return answer;
};

/**
 * Workspace `workspace`'s copy as it is read, or why CawCo does not run git
 * in its clone: that is held, for a discard as for a keep, as nothing of it
 * can be read or carried, and only a change to the clone itself lets it go.
 * So is one with a folder nobody here can open, of which git says nothing.
 * But one whose config is damaged is a folder of files.
 */
const readableClone = async (
  workspace: WorkspaceRef,
  access: CopyAccess
): Promise<CopyAccess | string> => {
  if (access.layer.kind !== "repo") {
    return access;
  }
  let refused = await refusedClone(workspace, access);
  if (refused && isConfigUnread(refused)) {
    await gitOpened(workspace, access);
    refused = await refusedClone(workspace, access);
  }
  const damage = refused && isConfigUnread(refused) ? refused : undefined;
  if (refused && !damage) {
    return refused;
  }
  return (
    (await notOpenedIn(workspace, access)) ??
    (damage ? { ...access, damage } : access)
  );
};

/** What it takes of {@link heldOrSaved}. */
type HeldOrSaved = Parameters<typeof heldOrSaved>;

/** {@link heldOrSaved}, for a clone that git fails to read too: where its `.git` is only closed to its owner it is read once that is open; where it is damaged ({@link gitDamage}), as the folder of files it is. */
const asItStands = async (
  workspace: WorkspaceRef,
  access: CopyAccess,
  request: WorkspaceArchive,
  how: HeldOrSaved[3]
): ReturnType<typeof heldOrSaved> => {
  try {
    return await heldOrSaved(workspace, access, request, how);
  } catch (error) {
    if (access.damage || !(await isClone(workspace, access))) {
      throw error;
    }
    await gitOpened(workspace, access);
    const damage = await gitDamage(workspace, access);
    return await heldOrSaved(
      workspace,
      damage ? { ...access, damage } : access,
      request,
      how
    );
  }
};

/** The `.git` of workspace `workspace`'s clone, and all in it, readable to its owner, and open to the objects git adds as it reads the clone. */
const gitOpened = async (
  { path }: WorkspaceRef,
  access: CopyAccess
): Promise<void> => {
  await openToOwner(bytesOf(access.at(join(path, ".git"))), new Set());
  for (const own of [".git", ".git/objects"]) {
    const at = access.at(join(path, own));
    const found = await statAt(bytesOf(at));
    if (found?.isDirectory()) {
      await chmod(at, openToOwn(permissionsOf(found)));
    }
  }
};

/** The bytes of the checksum an index ends in (gitformat-index(5)): of SHA-1, or of SHA-256. */
const INDEX_SUMS = [
  ["sha1", 20],
  ["sha256", 32],
] as const;

/** Whether the index at `path` is as git wrote it; one with no checksum (`index.skipHash`), or none at all, is not known not to be. */
const isIndexWhole = async (path: string): Promise<boolean> => {
  const index = await readFile(path).catch(unlessGone(undefined));
  return (
    index === undefined ||
    INDEX_SUMS.some(([kind, size]) => {
      const [says, sum] = [index.subarray(0, -size), index.subarray(-size)];
      return (
        sum.length === size &&
        (sum.every((byte) => byte === 0) ||
          new Bun.CryptoHasher(kind).update(says).digest().equals(sum))
      );
    })
  );
};

/**
 * What of workspace `workspace`'s clone git can't read, in its words, once a
 * reading of it failed: its HEAD, its index, or a commit that is on no
 * remote. Undefined when it reads all of them, so that failed for something
 * else.
 */
const gitDamage = async (
  workspace: WorkspaceRef,
  access: CopyAccess
): Promise<string | undefined> => {
  for (const args of [
    ["status", "--porcelain"],
    // As its commits are written into a carry: every file of each.
    ["log", "-p", "--binary", "--format=", "--all", "--not", "--remotes"],
  ]) {
    const ran = await runInCopy(access, workspace.path, [
      // Read whole, and kept nowhere: it may be every byte of its commits.
      ...["sh", "-c", 'exec "$@" > /dev/null', "sh"],
      ...["git", ...SAFE_GIT_FLAGS, "-C", workspace.path, ...args],
    ]);
    if (ran.exitCode !== 0) {
      return ran.stderr.trim().split("\n")[0] || `exit ${ran.exitCode}`;
    }
  }
  const index = join(workspace.path, ".git", "index");
  return (await isIndexWhole(access.at(index)))
    ? undefined
    : `${index} is not as git wrote it`;
};

/** A refusal's words without whose it is, which stand beside it already. */
const NOT_ARCHIVED = /^Workspace \S+ was not archived: /u;

/**
 * What the copy `on` holds, read, and what of it was `saved` before it goes;
 * or, for one that `stays`, what it holds: work a `keep` leaves, and anything
 * that would go by itself with no way back ({@link lostBy}) or with a landing
 * of it cut off: it would come back with that (layer.ts `keepSince`), but
 * until someone goes on with it the person's folder is half written.
 */
const heldOrSaved = async (
  workspace: WorkspaceRef,
  access: CopyAccess,
  request: WorkspaceArchive,
  {
    goes,
    ofCheckout,
    skip,
  }: {
    goes: HeldGoes;
    /** A stage's clone, whose files are its checkout's: made again from that, never from its carry, so nothing git ignores of it is kept. */
    ofCheckout: boolean;
    skip: readonly string[];
  }
): Promise<
  | { on: CopyAccess; stays: Held }
  | { held: Held; ignored: IgnoredTop[]; saved: Saved }
> => {
  let held: Held = NOTHING_HELD;
  const lost = (why: string) => ({
    on: access,
    stays: { ...held, also: [...(held.also ?? []), heldWords.noWayBack(why)] },
  });
  try {
    const found = await holding(workspace, access, skip, request);
    const { ignored, marked } = NOTHING_APART;
    const read = ofCheckout ? { ...found, ignored, marked } : found;
    ({ held } = read);
    const holds = !holdsNothing({ ...held, bytes: 0 });
    if (
      (holds && goes === "keep") ||
      (goes === "return" && held.landingCut !== undefined)
    ) {
      return { on: access, stays: held };
    }
    const saved = await savedFirst(workspace, access, request, read, {
      holds,
      skip,
    });
    const why =
      goes === "return"
        ? await lostBy(workspace, access, held, saved)
        : undefined;
    if (why === undefined) {
      return { held, ignored: read.ignored, saved };
    }
    if (saved.wrote) {
      await giveIgnoredBack(access.at(workspace.path), saved.wrote);
      await dropCarry(workspace.id, saved.wrote);
    }
    return lost(why);
  } catch (error) {
    if (goes === "return") {
      return lost(errorText(error).replace(NOT_ARCHIVED, ""));
    }
    throw error;
  }
};

/** How many of the ignored files a carry was given are named: the largest. */
const IGNORED_NAMED = 3;

/** `tops` as the hub tells of them: how many, their size, and the largest by name. */
const ignoredSaved = (tops: readonly IgnoredTop[]): IgnoredSaved => ({
  bytes: tops.reduce((sum, { bytes }) => sum + bytes, 0),
  count: tops.length,
  largest: tops
    .toSorted((a, b) => b.bytes - a.bytes)
    .slice(0, IGNORED_NAMED)
    .map(({ bytes, path }) => ({ bytes, path: textOf(path) })),
});

const NOTHING_SAVED: Saved = {
  carry: null,
  forOlder: [],
  head: undefined,
  wrote: undefined,
};

/** What a close wrote of a copy before it goes: its carry, and where a clone is cut again. */
interface Saved {
  carry: string | null;
  /** What an older agent leaves in its carry (carry-older.ts). */
  forOlder: CarryLeft[];
  head: WorkspaceCut | undefined;
  /** The carry it wrote, whether or not anything is made again of it. */
  wrote: string | undefined;
}

/** Whether `layer` is a folder workspace's view or copy, and no stage clone's copy of a folder. */
const isFolderLayer = ({ form, kind }: Layer): boolean =>
  kind === "folder" && form !== "clone";

/** The carry that a workspace put away with `layer` goes on from when it is made again, of what was `saved` of it: a folder's whether it held work or not. */
const goesOnFrom = (
  layer: Layer,
  { head, wrote }: Saved
): string | undefined => (isFolderLayer(layer) ? wrote : head?.carry);

/**
 * Why nothing would bring the copy of `workspace` back from what was `saved`
 * of it, in words; undefined when something does. A clone comes back at its
 * `head`. A folder's view or copy is made again of the folder, which must
 * stand and still be in no repository (`createWorkspace` refuses one that is
 * in one by now); a stage's copy of a folder is made again without what a
 * carry has of it. A copy that is gone already loses nothing more.
 */
const lostBy = async (
  workspace: WorkspaceRef,
  access: CopyAccess,
  { strays }: Held,
  { carry, head }: Saved
): Promise<string | undefined> => {
  const { layer } = access;
  if (isFolderLayer(layer)) {
    return await kindAt(layer.folder).then(
      ({ kind }) =>
        kind === "folder" ? undefined : heldWords.nowRepository(layer.folder),
      errorText
    );
  }
  if (layer.kind === "folder") {
    return carry === null ? undefined : heldWords.stageCopy;
  }
  if (
    head ||
    !(await lstat(access.at(workspace.path)).catch(unlessGone(undefined)))
  ) {
    return;
  }
  return strays === undefined && (await isClone(workspace, access))
    ? heldWords.wentOn
    : heldWords.repositoryDeleted;
};

/** What {@link readAndClose} writes before the copy goes: a carry of what it `holds` ({@link carryAway}), else what one that holds nothing goes on from ({@link keepStart}) or a clone needs to come back ({@link putAway}); and where it is cut again. */
const savedFirst = async (
  workspace: WorkspaceRef,
  access: CopyAccess,
  request: WorkspaceArchive,
  read: HeldApart & { held: Held },
  { holds, skip }: { holds: boolean; skip: readonly string[] }
): Promise<Saved> => {
  if (holds) {
    const away = await carryAway(workspace, access, request, read, skip);
    return { ...away, wrote: away.carry };
  }
  if (isFolderLayer(access.layer)) {
    return {
      ...NOTHING_SAVED,
      wrote: await keepStart(workspace.id, access.layer),
    };
  }
  return read.held.strays === undefined
    ? { carry: null, ...(await putAway(workspace, access, request, read)) }
    : NOTHING_SAVED;
};

/** Workspace `workspace`'s copy gone with everything it owns here by its id and by its path; answers how many cache folders of its own went. */
const removeCopy = async (
  workspace: WorkspaceRef,
  layer: Layer
): Promise<number> => {
  const cached = cacheOfWorkspace(workspace.path, layer.form);
  await removeLayer(workspace.id, layer);
  await closeBoundary(workspace);
  // Its place's file goes with it (fleet-place-set.ts), and nothing else of
  // the fleet's moves for an archive. A view's path is the person's folder,
  // whose place's file is its own.
  await Promise.all([
    ...cached.map(removeTree),
    ...(layer.form === "overlay" ? [] : [dropPlaceSet(workspace.path)]),
  ]);
  return cached.length;
};

/** Where the clone of a workspace that holds nothing of its own is cut again ({@link standsAt}), with what that needs kept ({@link keepStanding}); no `head` for one cut again nowhere, whose ignored files are kept all the same. */
const putAway = async (
  workspace: WorkspaceRef,
  access: CopyAccess,
  { base, landed }: WorkspaceArchive,
  read: HeldApart
): Promise<Omit<Saved, "carry">> => {
  if (!(await isClone(workspace, access))) {
    return NOTHING_SAVED;
  }
  const stands = await standsAt(workspace, access, base);
  const hasGoneOn = await wentOn(workspace, access, stands, landed);
  if (hasGoneOn && read.ignored.length === 0) {
    return NOTHING_SAVED;
  }
  const wrote = await keepStanding(workspace, access, read, base);
  return {
    forOlder: hasGoneOn ? [] : (wrote?.forOlder ?? []),
    head: hasGoneOn
      ? undefined
      : { ...stands, ...(wrote ? { carry: wrote.carry } : {}) },
    wrote: wrote?.carry,
  };
};

/**
 * What an archive deleted, in its log line: a Linux view's own dirs, a copy,
 * or a copy that was no git clone any more (`strays` read): a husk when none
 * of its entries was anyone's (stand-ins.ts `straysIn`).
 */
const goneFolder = (layer: Layer, strays: number | undefined): string => {
  if (layer.form === "overlay") {
    return `view of ${layer.folder} (its upper and work dirs; the folder untouched)`;
  }
  if (strays === undefined) {
    return `${layer.form === "clone" ? "clone" : "copy"} ${layer.path}`;
  }
  return strays === 0
    ? `husk ${layer.path} (a deleted clone holding only what CawCo wrote there)`
    : `folder ${layer.path} (a deleted clone, its own entries saved to the carry)`;
};

/** A folder workspace's layer, or the refusal for one that lands by git or has none. */
const folderLayer = async (workspace: WorkspaceRef): Promise<Layer> => {
  const layer = await layerOf(workspace.id, workspace.path);
  if (!layer) {
    throw new Error(
      `workspace ${workspace.id} has no copy at ${workspace.path} to land`
    );
  }
  if (layer.kind !== "folder") {
    throw new Error(
      `workspace ${workspace.id} holds a repository, which lands by git, not by its change set`
    );
  }
  await wholeToGoOn(workspace.id, layer);
  return layer;
};

/**
 * {@link CONTROL_WORKSPACE_CHANGES}: a folder workspace's change set and its
 * conflicts with the folder as it is now (folder-landing.ts `readChanges`).
 */
export const workspaceChanges = async (
  workspace: WorkspaceRef
): Promise<WorkspaceChanges> =>
  await readChanges(workspace.id, await folderLayer(workspace));

/** One landing at a time per workspace: a hub that started again asks for one the hub before it had under way, and is answered once that has ended, with what it did. */
const landing = makeKeyedLock<string>();

/**
 * {@link CONTROL_WORKSPACE_LAND}: a folder workspace's change set landed in
 * its folder by this agent, outside every wall (folder-landing.ts
 * `landChanges`). Its boundary and its session run on, as a repository's do
 * while the hub pushes its commits: the item has finished, and its delegate
 * waits on this landing's answer. `heard` is the last such answer the hub
 * has; a hub from before it was asked says none, and is taken to have it.
 */
export const workspaceLand = (
  ...[workspace, replace, heard, sends]: ControlArgs<
    typeof CONTROL_WORKSPACE_LAND
  >
): Promise<WorkspaceLanded> =>
  landing.run(workspace.id, () =>
    landNow(workspace, replace, { heard, sends: sends ?? false })
  );

/** What the hub says with a landing it asks for ({@link workspaceLand}). */
interface LandAsked {
  heard: string | null | undefined;
  sends: boolean;
}

const landNow = async (
  workspace: WorkspaceRef,
  replace: readonly string[],
  { heard, sends }: LandAsked
): Promise<WorkspaceLanded> => {
  const layer = await folderLayer(workspace);
  const read = await readBefore(
    workspace.id,
    heard === undefined ? (layer.said?.id ?? null) : heard,
    sends
  );
  if (read.first) {
    const { answer, lines: unread } = read.first;
    await keepNamed(workspace.id, layer, replace, read.heard);
    console.info(
      `[workspace] ${workspace.id}: nothing of it landed in ${layer.folder} yet: its delegate reads first what was put back in it`
    );
    return {
      answer,
      changed: [],
      conflicts: [],
      folder: layer.folder,
      unread,
    };
  }
  const landed = await landChanges(workspace.id, layer, replace, read.heard);
  const news =
    landed.conflicts.length === 0
      ? await newsSaid(workspace.id, landed.answer)
      : [];
  const result = { ...landed, ...(news.length > 0 ? { news } : {}) };
  const { changed, conflicts, kept, left, refused } = result;
  console.info(
    `[workspace] ${workspace.id}: ${changed.length} path(s) of its change set landed in ${layer.folder}${[
      conflicts.length > 0 &&
        `held off by ${conflicts.length} changed there too: ${conflicts.map((each) => pathWords(each.path)).join(", ")}`,
      left?.length && `left there: ${left.map(pathWords).join(", ")}`,
      kept && `replaced and kept in ${kept.map((one) => one.carry).join(", ")}`,
      refused?.length &&
        `not its to write, as its sandbox refuses it what they reach: ${refused.map(pathWords).join(", ")}`,
    ]
      .filter(Boolean)
      .map((said) => `; ${said}`)
      .join("")}`
  );
  return result;
};
