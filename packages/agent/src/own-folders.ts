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
 * It goes when its session is discarded or deleted, and only while nothing
 * in it would be lost (carry.ts `worktreeHeld`); otherwise it stays where it
 * is. A delegate's clone is another thing (workspace.ts), and so is whether a
 * session is throwaway (spin-offs.ts).
 */

import { realpath } from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";
import { makeFolder } from "@cawco/core/folders";
import type { FolderCut } from "@cawco/core/injected";
import { cawcoDataDir, cawcoHomeDir } from "@cawco/core/paths/roots";
import type { ScratchWorktree } from "@cawco/core/protocol";
import type { SpinOffHeld } from "@cawco/core/session/controls";
import { shortId } from "@cawco/core/short-id";
import { holdingWords } from "@cawco/core/words/workspace-holding";
import { worktreeHeld } from "./carry";
import { dropPlaceSet } from "./fleet-place-set";
import type { FrameSink } from "./frame-sink";
import { expandHome } from "./fs";
import { hubGitEnv, isHubRemote } from "./git/hub-remote";
import { LFS_FILTERS } from "./git/lfs";
import { fetchDefaultBranch, type Git, gitLive, hostGit } from "./git/run";
import { useHubCredentialHelper } from "./git-credential";
import { fillFromFolder } from "./host-store-fill";
import { isDirectory } from "./is-directory";
import { gaugeTables } from "./memory";
import {
  forgetOwnFolder,
  keepOwnFolder,
  type OwnFolder,
  readOwnFolder,
} from "./own-folder-records";
import { within } from "./remove-folder";
import { repoTop } from "./repo-top";
import { errorText, warn } from "./session-log";
import { copyOwnSecrets, inSource } from "./workspace";
import { cloneHolding } from "./workspace-records";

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
  cut: Omit<FolderCut, "cwd">;
  git: Git;
}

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
      `a fork is cut from the default branch: ${from} is on no commit of ${root}: ${errorText(error)}`
    );
  }
};

/**
 * Where a folder cut from `root` now starts: for a fork, the commit its
 * origin's folder `from` is on; else the remote's default branch, fetched
 * now, never a remote-tracking ref nobody fetched or the checkout's own
 * HEAD. A remote that cannot be reached leaves the branch as last fetched
 * (`stale`). A repository with no remote, or none ever fetched, starts from
 * its own HEAD.
 */
const startOf = async (
  root: string,
  from: string | undefined
): Promise<Start> => {
  const plain = gitLive();
  const origin = await plain(root, "remote", "get-url", "origin").catch(
    () => undefined
  );
  const hub = origin && isHubRemote(origin) ? origin : undefined;
  if (hub) {
    // The session's own fetch and push reach the hub with this machine's credential.
    useHubCredentialHelper(root);
  }
  const git = hub ? gitLive(hubGitEnv(hub, LFS_FILTERS)) : plain;
  const forked = from ? await commitOf(plain, root, from) : undefined;
  if (forked && from) {
    const base = origin ? await lastFetched(plain, root) : undefined;
    return {
      cut: { at: forked, forkOf: from, ...(base ? { base } : {}) },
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

/** The worktree at `path` removed, by its own repository's git dir, so a repository that has since moved is found. */
const removeWorktree = async (path: string): Promise<void> => {
  const git = gitLive();
  const common = await git(
    path,
    "rev-parse",
    "--path-format=absolute",
    "--git-common-dir"
  );
  await git(
    common,
    `--git-dir=${common}`,
    "worktree",
    "remove",
    "--force",
    path
  );
};

/** What the worktree at `path` holds that would be lost with it, in words; undefined when nothing would. */
const heldWords = async (path: string): Promise<string | undefined> => {
  const held = await worktreeHeld(path);
  return held.ahead > 0 || held.dirty > 0
    ? holdingWords({ ...held, bytes: 0 })
    : undefined;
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
        inside: join(
          relative(root, await realpath(standing)),
          relative(standing, cwd)
        ),
      }
    : undefined;
};

/** What the own folders say to the hub, and place in a folder they cut. */
export interface OwnFoldersHost {
  /** The project's rows this agent holds, placed in a folder (fleet-converger.ts `placeClone`). */
  placeRows: (cwd: string, projectId: string) => Promise<void>;
  /** A frame to the hub. */
  sink: FrameSink;
}

/** A start's ask for a folder of its own. */
export interface OwnFolderAsk {
  /** The folder the session is started in. */
  cwd: string;
  /** A fork's: the folder its origin runs in. */
  from: string | undefined;
  /** The launch the start named, which the hub's record of the folder carries. */
  processGeneration: string | undefined;
  projectId: string | undefined;
  /** Whether its opening says what it was cut from: never to a session started clean. */
  told: boolean;
}

export class OwnFolders {
  readonly #host: OwnFoldersHost;
  /** Outlives its session: a discard can arrive after the process already ended. */
  readonly #folders = new Map<string, OwnFolder>();

  constructor(host: OwnFoldersHost) {
    this.#host = host;
    gaugeTables("supervisor", { ownFolders: this.#folders });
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

  /**
   * The folder a session starts in, cut for it ({@link sourceOf} says from
   * what), with what a delegate's clone has so that it can run: the
   * checkout's own secret files, its project's rows, and the host's package
   * stores filled from its lockfiles. A session this machine already cut one
   * for, whose hub never heard, goes on in that. Undefined for a `cwd` in no
   * repository, or in one with no commit yet: the session runs in it as it is.
   */
  async cut(
    instanceId: string,
    ask: OwnFolderAsk
  ): Promise<string | undefined> {
    const recorded = await this.#folderOf(instanceId);
    if (recorded) {
      await this.#stands(instanceId, recorded);
      this.#tellHub(instanceId, ask.processGeneration, recorded);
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
    const cut = await this.#cutAt(path, root, ask.from, ask.projectId);
    const folder: OwnFolder = {
      dir: join(path, inside),
      from: ask.cwd,
      path,
      root,
      ...(ask.projectId ? { projectId: ask.projectId } : {}),
      ...(ask.told ? { announce: { ...cut, cwd: ask.cwd } } : {}),
    };
    // A folder the checkout has and no commit does is made here, never there.
    await makeFolder(folder.dir);
    await this.#keep(instanceId, folder);
    this.#tellHub(instanceId, ask.processGeneration, folder);
    return folder.dir;
  }

  /** A worktree of `root` at `path`, whole or not at all; answers what it was cut from. */
  async #cutAt(
    path: string,
    root: string,
    from: string | undefined,
    projectId: string | undefined
  ): Promise<Omit<FolderCut, "cwd">> {
    const started = Date.now();
    const plain = gitLive();
    // One at a time per repository: two fetches of one ref at once, and git
    // refuses all but one ("cannot lock ref").
    const cut = await inSource(root, async () => {
      const start = await startOf(root, from);
      await clearCutShort(plain, root, path);
      await start.git(
        root,
        "worktree",
        "add",
        "--detach",
        path,
        start.cut.at?.commit ?? "HEAD"
      );
      return start.cut;
    });
    try {
      const top = cut.forkOf ? await repoTop(cut.forkOf) : root;
      await copyOwnSecrets(top ?? root, path, plain);
    } catch (error) {
      await removeWorktree(path);
      throw error;
    }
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
    console.info(
      `[own-folders] ${path} cut from ${root} at ${cut.at?.commit ?? "HEAD"} in ${Date.now() - started} ms`
    );
    return cut;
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
   * made ready ({@link #stands}).
   */
  async recorded(
    instanceId: string,
    worktree: ScratchWorktree,
    { launches, projectId }: { launches: boolean; projectId?: string }
  ): Promise<void> {
    const held = await this.#folderOf(instanceId);
    const announce = held?.path === worktree.path ? held.announce : undefined;
    const folder: OwnFolder = {
      ...worktree,
      ...(announce ? { announce } : {}),
      ...(projectId ? { projectId } : {}),
    };
    if (launches) {
      await this.#stands(instanceId, folder);
    } else {
      this.#folders.set(instanceId, folder);
    }
  }

  /**
   * `folder` ready for a launch: its worktree pointed at its repository
   * again when that has moved, or cut again at its own path when it is gone
   * (removed by hand), which its session is told as it was the first time.
   */
  async #stands(instanceId: string, folder: OwnFolder): Promise<void> {
    if (await isDirectory(folder.path)) {
      const read = await hostGit(folder.path, ["rev-parse", "--git-dir"]);
      if (read.exitCode !== 0) {
        // Its files are there whatever git says, so its session starts.
        const failed = await repairWorktree(folder.root, folder.path).catch(
          errorText
        );
        console.info(
          `[own-folders] ${failed ?? `${folder.path} points at ${folder.root} again`}`
        );
      }
      await this.#keep(instanceId, folder);
      return;
    }
    if (!(await isDirectory(folder.root))) {
      throw new Error(
        `The folder ${folder.path} this session ran in is gone, and so is the repository it was cut from, ${folder.root}.`
      );
    }
    const cut = await this.#cutAt(
      folder.path,
      folder.root,
      undefined,
      folder.projectId
    );
    await makeFolder(folder.dir);
    await this.#keep(instanceId, {
      ...folder,
      announce: { ...cut, again: true, cwd: folder.from ?? folder.root },
    });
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

  /** {@link CONTROL_SPIN_OFF_HELD}: what would be lost with the session's own folder. */
  async held(instanceId: string): Promise<SpinOffHeld | null> {
    const folder = await this.#folderOf(instanceId);
    if (!(folder && (await isDirectory(folder.path)))) {
      return null;
    }
    const held = await worktreeHeld(folder.path);
    return {
      ahead: held.ahead,
      dirty: held.dirty,
      holds: holdingWords({ ...held, bytes: 0 }),
      path: folder.path,
    };
  }

  /**
   * A discarded or deleted session lets go of its folder: removed when
   * nothing in it would be lost, left as it is when something would, when it
   * could not be read, or when another session runs in it (`inUse`).
   * `named` is what the hub's stop names, for a session this agent has not
   * met since it started. Its end never waits on this: what stays is said.
   */
  async letGo(
    instanceId: string,
    named: ScratchWorktree | undefined,
    inUse: boolean
  ): Promise<void> {
    const folder = named ?? (await this.#folderOf(instanceId));
    if (!folder) {
      return;
    }
    if (!inUse && (await isDirectory(folder.path))) {
      const kept = await this.#removed(folder.path).catch(errorText);
      console.info(
        `[own-folders] ${instanceId}: ${folder.path} ${kept ? `stays: ${kept}` : "removed"}`
      );
    }
    this.#folders.delete(instanceId);
    await forgetOwnFolder(instanceId);
  }

  /** The folder at `path` removed; or why it stays. */
  async #removed(path: string): Promise<string | undefined> {
    const held = await heldWords(path);
    if (held) {
      return `it holds ${held}`;
    }
    await removeWorktree(path);
    await dropPlaceSet(path);
  }
}
