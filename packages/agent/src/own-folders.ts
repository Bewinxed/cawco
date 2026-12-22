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
 * It takes disk only while it is used or holds work that is nowhere else
 * (worktree-held.ts `worktreeHeld`). At rest and holding nothing it is
 * retired ({@link OwnFolders.retire}, asked by the hub's own-folder-settle.ts):
 * removed, its record keeping the commit it stood on, where the next launch
 * cuts it again at the same path before its harness starts, so the
 * conversation a harness keeps by folder still matches. One with its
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

import { lstat, realpath, rename } from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";
import { unlessGone } from "@cawco/core/absent";
import { folderBytes } from "@cawco/core/folder-bytes";
import { makeFolder } from "@cawco/core/folders";
import type { FolderBack, FolderCut } from "@cawco/core/injected";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import { cawcoDataDir, cawcoHomeDir } from "@cawco/core/paths/roots";
import type { ScratchWorktree } from "@cawco/core/protocol";
import type { SpinOffHeld } from "@cawco/core/session/controls";
import { shortId } from "@cawco/core/short-id";
import { spawnWords } from "@cawco/core/words/spawn";
import { holdingWords } from "@cawco/core/words/workspace-holding";
import type {
  FolderStood,
  OwnFolderPointed,
  OwnFolderRetire,
  OwnFolderRetired,
} from "@cawco/core/workspace/controls";
import { dropPlaceSet } from "./fleet-place-set";
import type { FrameSink } from "./frame-sink";
import { expandHome } from "./fs";
import { hubGitEnv, isHubRemote } from "./git/hub-remote";
import { LFS_FILTERS } from "./git/lfs";
import { fetchDefaultBranch, type Git, gitLive, hostGit } from "./git/run";
import { useHubCredentialHelper } from "./git-credential";
import { fillFromFolder } from "./host-store-fill";
import { isDirectory } from "./is-directory";
import {
  dropKept,
  keepAside,
  keptDirOf,
  keptOf,
  type Placed,
  placedAsIn,
  placeSecrets,
  putBack,
} from "./kept-files";
import { gaugeTables } from "./memory";
import {
  changeFoldersAt,
  foldersAt,
  forgetFoldersAt,
  keepOwnFolder,
  type OwnFolder,
  ownFolders,
  readOwnFolder,
} from "./own-folder-records";
import { within } from "./remove-folder";
import { removeTree } from "./remove-tree";
import { repoTop } from "./repo-top";
import { errorText, warn } from "./session-log";
import { inSource } from "./workspace";
import { cloneHolding } from "./workspace-records";
import {
  branchAt,
  carryWorktree,
  heldNothing,
  holdingOf,
  layUnsaved,
  NOTHING_HELD,
  stoodAt,
  type WorktreeHeld,
  worktreeHeld,
} from "./worktree-held";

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

/** Where a new folder of `root` starts, and the git that checks it out. */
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

/** `root`'s own `origin`, when it has one, and the git its files are checked out and fetched with. */
const gitOf = async (
  root: string
): Promise<{ git: Git; origin: string | undefined }> => {
  const plain = gitLive();
  const origin = await plain(root, "remote", "get-url", "origin").catch(
    () => undefined
  );
  if (!(origin && isHubRemote(origin))) {
    return { git: plain, origin };
  }
  // The session's own fetch and push reach the hub with this machine's credential.
  useHubCredentialHelper(root);
  return { git: gitLive(hubGitEnv(origin, LFS_FILTERS)), origin };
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
    (error: unknown) =>
      warn(
        `${root}: ${commit} was not fetched from origin: ${errorText(error)}`
      )
  );
  return await has();
};

/** What git lists of a worktree of `root` at `path` (`git worktree list --porcelain`); undefined when it lists none. */
const listedAt = async (
  git: Git,
  root: string,
  path: string
): Promise<string[] | undefined> =>
  (await git(root, "worktree", "list", "--porcelain"))
    .split("\n\n")
    .map((one) => one.split("\n"))
    .find((one) => one.includes(`worktree ${path}`));

/** Where a folder's files stand while they are deleted: beside it, so it leaves its own path whole, in one rename. */
const asideOf = (path: string): string => `${path}.cawco-removing`;

/** What stands at `path` deleted: renamed aside first, so nothing ever stands there in part, whenever this agent ends. */
const cleared = async (path: string): Promise<void> => {
  const aside = asideOf(path);
  await removeTree(aside);
  await rename(path, aside).catch(unlessGone(undefined));
  await removeTree(aside);
};

/**
 * The worktree at `path` removed, by its own repository's git dir, so a
 * repository that has since moved is found: its files first
 * ({@link cleared}), then its repository's entry of it.
 */
const removeWorktree = async (path: string): Promise<void> => {
  const git = gitLive();
  const common = await git(
    path,
    "rev-parse",
    "--path-format=absolute",
    "--git-common-dir"
  );
  await cleared(path);
  await git(
    common,
    `--git-dir=${common}`,
    "worktree",
    "remove",
    "--force",
    "--force",
    path
  );
};

/** Whether a linked worktree stands at `path`, its `.git` the file git wrote there: a folder without one is what was written there since it went. */
const isWorktree = async (path: string): Promise<boolean> =>
  (await lstat(join(path, ".git")).catch(unlessGone(undefined)))?.isFile() ??
  false;

/** What the worktree at `path`, which no session ever ran in, holds that would be lost with it, in words; undefined when nothing would. */
const heldWords = async (path: string): Promise<string | undefined> => {
  const held = await worktreeHeld(path);
  return heldNothing(held) ? undefined : holdingWords(holdingOf(held, 0));
};

/** How git lists a worktree it is still making: it holds the lock until the checkout is whole (builtin/worktree.c `add_worktree`). */
const UNMADE = "locked initializing";

/**
 * What an earlier cut at `path` left when it was cut short (this agent
 * ended before its record was written, so no session ever ran there)
 * removed. A whole one that holds work is nobody's to remove, and refuses
 * the cut.
 */
const clearCutShort = async (
  git: Git,
  root: string,
  path: string
): Promise<void> => {
  const listed = await listedAt(git, root, path);
  if (!listed) {
    return;
  }
  const held =
    listed.includes(UNMADE) || !(await isDirectory(path))
      ? undefined
      : await heldWords(path);
  if (held) {
    throw new Error(
      `${path} is a worktree CawCo has no record of, and it holds ${held}, so no session was started over it.`
    );
  }
  await git(root, "worktree", "remove", "--force", "--force", path);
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

/** A record's opening line with what differs in its folder cut again (`back`) beside what it still has to say. */
const withBack = (
  { announce, from, root }: OwnFolder,
  back: FolderBack | undefined
): FolderCut | undefined =>
  back ? { ...(announce ?? { cwd: from ?? root }), back } : announce;

export class OwnFolders {
  readonly #host: OwnFoldersHost;
  /** The folder each session met since this agent started runs in; one whose process ended stays, for its next launch. */
  readonly #folders = new Map<string, OwnFolder>();
  /** The other sessions launched in one of these folders since this agent started, each with the folder's path ({@link visited}). */
  readonly #guests = new Map<string, string>();
  /** Each folder's turn, by its path: it is cut, retired and read whole. */
  readonly #turns = makeKeyedLock<string>();

  constructor(host: OwnFoldersHost) {
    this.#host = host;
    gaugeTables("supervisor", {
      ownFolders: this.#folders,
      ownFolderGuests: this.#guests,
    });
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
    return await this.#turns.run(path, async () => {
      const cut = await this.#cutNew(path, root, {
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
        ...(ask.told ? { announce: { ...cut.cut, cwd: ask.cwd } } : {}),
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
      const stood = other && (await this.#retiredAt(other.path));
      return stood
        ? await commitAt(git, root, stood.commit)
        : await commitOf(git, root, from);
    };
    const at = await (other ? this.#turns.run(other.path, read) : read());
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
      projectId,
    }: {
      holding: string | undefined;
      like: CutAt | undefined;
      projectId: string | undefined;
    }
  ): Promise<{ cut: Start["cut"]; placed: Placed } | undefined> {
    const started = Date.now();
    const plain = gitLive();
    // One at a time per repository: two fetches of one ref at once, and git
    // refuses all but one ("cannot lock ref").
    const start = await inSource(root, async () => {
      const from = await startOf(root, like);
      const { commit } = from.cut.at;
      if (holding && !(await holdsFolder(plain, root, commit, holding))) {
        return;
      }
      await clearCutShort(plain, root, path);
      await from.git(root, "worktree", "add", "--detach", path, commit);
      return from;
    });
    if (!start) {
      return;
    }
    let placed: Placed;
    try {
      if (like?.unsaved) {
        await layUnsaved(like.from, path, start.git);
      }
      placed = await this.#secretsOf(path, root, like);
    } catch (error) {
      await removeWorktree(path);
      throw error;
    }
    await this.#furnished(path, projectId);
    console.info(
      `[own-folders] ${path} cut from ${root} at ${start.cut.at.commit} in ${Date.now() - started} ms`
    );
    return { cut: start.cut, placed };
  }

  /** The secret files of the checkout a new folder at `path` is cut from placed in it: `root`'s own, or for one cut `like` another folder, that one's, its session's own among them when it is retired. */
  async #secretsOf(
    path: string,
    root: string,
    like: CutAt | undefined
  ): Promise<Placed> {
    const keeps: ReadonlySet<string> = new Set();
    if (like && (await isDirectory(like.from))) {
      const from = (await repoTop(like.from)) ?? root;
      return await placeSecrets(from, path, { keeps });
    }
    const other = like && (await this.#holding(like.from));
    return await placeSecrets(root, path, {
      keeps,
      ...(other ? { instead: keptDirOf(other.path) } : {}),
    });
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
    const { retired: _stood, ...named } = worktree;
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
    await this.#turns.run(folder.path, async () => {
      const cut = await this.#stands(folder, worktree.retired);
      const now = await known();
      const placed = cut.placed ?? now.placed;
      const announce = withBack(
        { ...folder, announce: cut.anew ?? now.announce },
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
   * time). `said`: where the hub says it stood, for one that came from
   * another machine too; this machine's own word when the hub never heard.
   * One that stands whole though its record says retired (its removal never
   * begun, or a cut again not finished) is finished as it is
   * ({@link #finished}).
   */
  async #stands(
    folder: OwnFolder,
    said: FolderStood | undefined
  ): Promise<{ anew?: FolderCut; back?: FolderBack; placed?: Placed }> {
    const { path, root } = folder;
    const marked = await this.#retiredAt(path);
    const there = await isDirectory(path);
    if (there) {
      await this.#pointed(path, root);
      if (!marked) {
        return {};
      }
    }
    if (!(await isDirectory(root))) {
      throw new Error(
        `The folder ${path} this session ran in is gone, and so is the repository it was cut from, ${root}.`
      );
    }
    // A step this agent did not live to finish is its own record's to say.
    const retired = there ? marked : (said ?? marked);
    if (retired) {
      if (!there || (await this.#cutShort(path, root))) {
        await this.#cutAgain(folder, retired);
      }
      return await this.#finished(folder, retired);
    }
    const made = await this.#cutNew(path, root, {
      holding: undefined,
      like: undefined,
      projectId: folder.projectId,
    });
    await makeFolder(folder.dir);
    return {
      anew: { ...made?.cut, again: true, cwd: folder.from ?? root },
      ...(made ? { placed: made.placed } : {}),
    };
  }

  /** The worktree at `path` pointed at its repository `root` again, when that has moved. */
  async #pointed(path: string, root: string): Promise<void> {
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
   * A retired folder's worktree checked out again at its own path, at the
   * commit it stood on and on its branch while that is still there and free.
   * Refused, naming the folder and the commit, when neither its repository
   * nor the remote has that commit any more.
   */
  async #cutAgain(
    { path, root }: OwnFolder,
    { branch, commit }: FolderStood
  ): Promise<void> {
    const started = Date.now();
    // What stands at a retired folder's path was written after it went and
    // is none of its work, as at an archived clone's (hub workspaces.ts
    // `closeLeftClones`).
    await cleared(path);
    const plain = gitLive();
    await inSource(root, async () => {
      if (!(await commitHere(root, commit))) {
        throw new Error(spawnWords.folderCommitGone(path, commit, root));
      }
      await clearCutShort(plain, root, path);
      const { git } = await gitOf(root);
      const free =
        branch !== undefined &&
        (await plain(root, "rev-parse", `refs/heads/${branch}`).catch(
          () => ""
        )) === commit &&
        !(await plain(root, "worktree", "list", "--porcelain"))
          .split("\n")
          .includes(`branch refs/heads/${branch}`);
      await git(
        root,
        "worktree",
        "add",
        ...(free ? [path, branch] : ["--detach", path, commit])
      );
    });
    console.info(
      `[own-folders] ${path} cut again from ${root} at ${commit}, where it stood, in ${Date.now() - started} ms`
    );
  }

  /**
   * A retired folder whose worktree stands whole made ready, and its records
   * say it stands: the checkout's secret files placed but where its session
   * wrote its own, its project's rows, then its session's kept files moved
   * back over them (kept-files.ts). Each step leaves alone what an earlier
   * run of it did, so one cut short is run again. Answers what differs from
   * before, and what was placed.
   */
  async #finished(
    folder: OwnFolder,
    stood: FolderStood
  ): Promise<{ back?: FolderBack; placed: Placed }> {
    const { dir, path, projectId, root } = folder;
    const before = await this.#placedAt(path);
    // Beside the record, or moved back already by a run cut short.
    const keeps = new Set(await keptOf(path));
    for (const file of stood.kept ?? []) {
      if (await lstat(join(path, file)).catch(unlessGone(undefined))) {
        keeps.add(file);
      }
    }
    const placed = await placeSecrets(root, path, {
      keeps,
      ...(before ? { before } : {}),
    });
    await this.#furnished(path, projectId);
    await putBack(path);
    await makeFolder(dir);
    const missing: string[] = [];
    for (const entry of stood.ignored ?? []) {
      if (!(await isDirectory(join(path, entry)))) {
        missing.push(entry);
      }
    }
    const { branch } = stood;
    const moved = branch !== undefined && (await branchAt(path)) !== branch;
    const changed = Object.entries(placed).flatMap(([file, hash]) =>
      before?.[file] !== undefined && before[file] !== hash ? [file] : []
    );
    const differs: FolderBack = {
      ...(moved ? { branch } : {}),
      ...(changed.length > 0 ? { changed } : {}),
      ...(missing.length > 0 ? { missing } : {}),
    };
    const back = Object.keys(differs).length > 0 ? differs : undefined;
    await this.#change(path, ({ retired: _over, ...kept }) => {
      const announce = withBack(kept, back);
      return { ...kept, placed, ...(announce ? { announce } : {}) };
    });
    return { placed, ...(back ? { back } : {}) };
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
    return await this.#turns.run(folder.path, async () => {
      if (await this.#retiredAt(folder.path)) {
        await this.#stands(folder, undefined);
      }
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
    return (await this.#folderOf(instanceId))?.announce;
  }

  /** The session's opening said it. */
  async told(instanceId: string): Promise<void> {
    const folder = await this.#folderOf(instanceId);
    if (folder?.announce) {
      const { announce: _said, ...rest } = folder;
      await this.#keep(instanceId, rest);
    }
  }

  /** {@link CONTROL_SPIN_OFF_HELD}: what would be lost with the session's own folder, its kept files with it when it is retired. */
  async held(instanceId: string): Promise<SpinOffHeld | null> {
    const folder = await this.#folderOf(instanceId);
    if (!folder) {
      return null;
    }
    const { path } = folder;
    return await this.#turns.run(path, async () => {
      const kept = await keptOf(path);
      if (!(await isDirectory(path))) {
        return kept.length > 0
          ? {
              ahead: 0,
              dirty: kept.length,
              holds: holdingWords(holdingOf(NOTHING_HELD, 0, kept)),
              path: keptDirOf(path),
            }
          : null;
      }
      const held = await this.#heldAt(folder);
      const files = [...new Set([...held.own, ...kept])];
      return {
        ahead: held.ahead,
        dirty: held.dirty + held.excluded.length + files.length,
        holds: holdingWords(holdingOf(held, 0, files)),
        path,
      };
    });
  }

  /** What the standing folder `folder` holds, the checkout's own secret files told by what was placed; for one this machine did not place them in, by the checkout as it is. */
  async #heldAt({
    path,
    root,
  }: Pick<OwnFolder, "path" | "root">): Promise<WorktreeHeld> {
    const placed =
      (await this.#placedAt(path)) ??
      ((await isDirectory(root)) ? await placedAsIn(root, path) : {});
    return await worktreeHeld(path, placed);
  }

  /** {@link CONTROL_OWN_FOLDERS_POINT}: each of `folders` cut from the repository where it is now, in this machine's records of it, a retired one's too. */
  async point(folders: readonly OwnFolderPointed[]): Promise<void> {
    for (const { from, path, root } of folders) {
      await this.#turns.run(path, () =>
        this.#change(path, (folder) => ({
          ...folder,
          root,
          ...(from ? { from } : {}),
        }))
      );
    }
  }

  /**
   * {@link CONTROL_OWN_FOLDER_RETIRE}: the folder at `path` removed in its
   * turn, unless a session here runs in it or it holds what is nowhere else.
   * Its records say where it stood and which files are its session's before
   * anything goes, then those files are moved beside them, then it goes: a
   * launch after an agent that ended at any of these makes it whole again
   * ({@link #stands}), and asked again, a removal cut short is finished.
   * For a deleted session's (`over`) those files hold it, kept or in it, as
   * no launch will put them back; a `discard` saves all of it to a carry
   * first.
   */
  async retire(asked: OwnFolderRetire): Promise<OwnFolderRetired> {
    const { path } = asked;
    return await this.#turns.run(path, async () => {
      if (this.#inUse(path)) {
        return { carry: null, inUse: true };
      }
      const done = (await isDirectory(path))
        ? await this.#retireNow(asked)
        : await this.#retiredBefore(asked);
      if (asked.over && !done.held) {
        await this.#forgotten(path);
      }
      return done;
    });
  }

  /** {@link retire} of a folder an earlier removal took: what is left of it, or stands there since ({@link #cutShort}), gone. Its kept files stay beside its record, and hold a deleted session's. */
  async #retiredBefore({
    discard,
    over,
    path,
    root,
  }: OwnFolderRetire): Promise<OwnFolderRetired> {
    const stood = await this.#retiredAt(path);
    await cleared(path);
    if (await isDirectory(root)) {
      await clearCutShort(gitLive(), root, path);
    }
    const kept = over ? await keptOf(path) : [];
    if (kept.length > 0 && !discard) {
      const at = keptDirOf(path);
      return {
        carry: null,
        held: {
          ...holdingOf(NOTHING_HELD, await folderBytes([at]), kept),
          at,
        },
      };
    }
    const carry =
      kept.length > 0 && discard
        ? await carryWorktree(discard, path, {
            held: undefined,
            kept,
            ...(stood ? { stood } : {}),
          })
        : null;
    return { carry, ...(stood ? { stood } : {}) };
  }

  /** {@link retire} of a folder that stands. */
  async #retireNow(asked: OwnFolderRetire): Promise<OwnFolderRetired> {
    const { discard, over, path, root } = asked;
    await this.#pointed(path, root);
    const before = await this.#retiredAt(path);
    if (before && (await this.#cutShort(path, root))) {
      return await this.#retiredBefore(asked);
    }
    if (!(await isWorktree(path))) {
      throw new Error(`${path} is no git worktree any more, so it stays.`);
    }
    const held = await this.#heldAt({ path, root });
    // Beside its record already when an earlier run of this was cut short.
    const kept = [...new Set([...held.own, ...(await keptOf(path))])];
    const files = over ? kept : [];
    const holds = !heldNothing(held) || files.length > 0;
    if (holds && !discard) {
      const bytes = over ? await folderBytes([path]) : 0;
      return { carry: null, held: holdingOf(held, bytes, files) };
    }
    const carry =
      holds && discard
        ? await carryWorktree(discard, path, { held, kept })
        : null;
    const stood = await stoodAt(path, {
      // Those a cut again cut short never told of are still to be told.
      ignored: [...new Set([...held.ignored, ...(before?.ignored ?? [])])],
      kept: over ? [] : kept,
    });
    await this.#change(path, (folder) => ({ ...folder, retired: stood }));
    if (!over) {
      await keepAside(path, held.own);
    }
    await removeWorktree(path);
    await dropPlaceSet(path);
    console.info(
      `[own-folders] ${path} retired at ${stood.commit}${stood.kept ? `, ${stood.kept.length} file(s) its session wrote kept in ${keptDirOf(path)}` : ""}${carry ? `, what it held saved to the carry ${carry}` : ""}`
    );
    return { carry, ...(held.ahead > 0 ? {} : { stood }) };
  }

  /** Every record of the folder at `path` gone, and what was kept with them: no session comes back to it, and nothing in it is lost. */
  async #forgotten(path: string): Promise<void> {
    await dropKept(path);
    await forgetFoldersAt(path);
    for (const [instanceId, folder] of this.#folders) {
      if (folder.path === path) {
        this.#folders.delete(instanceId);
      }
    }
  }
}
