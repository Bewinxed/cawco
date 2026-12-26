/**
 * THE ONE WAY CawCo MAKES A FOLDER, AND THE MODE EACH OF ITS OWN GETS.
 *
 * Every folder CawCo makes goes through {@link makeFolder} or
 * {@link makeFolderSync}, which give each of CawCo's own folders they make
 * its mode by where it is ({@link folderMode}) whatever the process's umask,
 * set again where the umask took bits off. A bare `mkdir` is refused by lint
 * (scripts/lint/one-folder-maker.grit) everywhere in `packages/<pkg>/src/`
 * but here. A script CawCo writes that runs `mkdir` itself (a carry's steps,
 * a workspace's executor, a launchd job's start record) makes its folder
 * inside one of these, whose 0700 no other user passes; a launchd job that
 * starts before the agent ever ran may make `~/.cawco` itself, and the
 * agent's start brings it to its mode.
 *
 * CawCo's own folders ({@link ownRoots}) hold accounts and their sign-ins,
 * every workspace's state and scratch, the hub's database and project
 * folders, the machine key, browser profiles and session records: each root
 * and everything made in it is its user's alone, 0700, but for each
 * scratch dir (below) and the folder of a workspace's credential files, 0300
 * ({@link SEARCHED}). On 2026-11-13
 * build-box's `~/.cawco` and `~/.cawco/tmp` were 0775, the mode
 * Ubuntu's umask 002 gave a folder made without one, and microsandbox refused
 * to keep its home beneath a group-writable folder. {@link keepFoldersPrivate}
 * brings an install made before this to these modes as the agent and the hub
 * start.
 *
 * Who reads them besides the process that made them, and why 0700 keeps
 * each working:
 *  - a workspace's boundary (bubblewrap on Linux, Seatbelt on macOS) runs as
 *    the same user: bubblewrap's user namespace maps the user's own uid, and
 *    the kernel checks a file's access by that uid, the owner's;
 *  - the session keeper (sessiond), a preview's bridge (`nsenter` as the
 *    agent's user), the harnesses, the browsers and the CLI are the user's
 *    own processes, under the user's own service manager;
 *  - a container a session starts reaches only what it binds, and its
 *    runtime resolves a bind's source on the host as the user (rootless) or
 *    root: a folder's parents are never walked by the container's own user.
 *    The bound folder's own mode is what that user meets, so each
 *    workspace's scratch dir, its `TMPDIR` and the folder a session is told
 *    is its own, keeps 0755 ({@link WORKING}), readable by a container whose
 *    user is not the host's, as it was before: no group or other write, and
 *    behind its 0700 parents. The fleet's own containers bind none of these
 *    (browser/container-host.ts, browser/relay.ts use volumes and a 0700
 *    `mkdtemp`).
 *
 * Any other folder (a clone, `~/.worktrees`, a person's project folder,
 * `~/.claude`) is the person's: it gets the mode its caller names, less the
 * umask's bits, as it always did.
 *
 * Each scratch dir also gets a project marker of its own as it is made or next
 * made sure of ({@link rootScratch}), so a package manager run anywhere in it
 * stops there.
 */

import {
  closeSync,
  constants,
  type Dirent,
  fchmodSync,
  fstatSync,
  linkSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { access } from "node:fs/promises";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { errnoCode } from "./absent";
import {
  CREDENTIALS_DIR_NAME,
  cawcoConfigDir,
  cawcoDataDir,
  cawcoHomeDir,
  darwinSocketRoot,
  hubDataDir,
  READ_ONLY_DIR_NAME,
  workspaceScratchRoot,
} from "./paths/roots";

/** A folder of CawCo's own: its user's alone. */
const PRIVATE = 0o700;

/**
 * A workspace's or a session's scratch dir (core paths/workspace.ts
 * `workspaceScratchDir`, `sessionScratchDir`): readable by a container a
 * session binds it into, written by its user alone (module doc).
 */
const WORKING = 0o755;

/**
 * The folder of a workspace's credential files (agent session-credential.ts):
 * its user goes to a file in it by its path, and lists nothing.
 */
const SEARCHED = 0o300;

/** How deep below a root {@link keepFoldersPrivate} looks: as deep as {@link folderMode} names a mode of its own (a scratch dir, `~/.cawco/tmp/<id8>`). */
// @limit measured: as deep as folderMode names a mode of its own (a scratch dir is two below its root)
const KEPT_DEPTH = 2;

/**
 * What makes a scratch dir the project of a tool run in it: each takes the
 * nearest folder above that has its marker, and with none in a scratch dir
 * that is the person's home. On 2026-12-26 an install run there removed 879
 * of a person's packages. git is stopped by its environment instead
 * (paths/roots.ts `scratchGitEnv`).
 *  - `package.json`: npm (`loadLocalPrefix`, @npmcli/config), pnpm, Yarn 1
 *    and `bun install` stop at the nearest one. `dependencies` is there for
 *    `bunx`, which passes over a package.json with no `name`, `workspaces` or
 *    dependency key (`find_project`, bun src/install/PackageManager.rs). No
 *    `type`, so Node, Bun and TypeScript read the files beside it as they
 *    would with none.
 *  - `pnpm-workspace.yaml`, empty: pnpm 10 takes the folder of the nearest
 *    one above as the project whatever package.json is nearer, and keeps its
 *    own settings in one, so a person's home can well have it.
 *  - `yarn.lock`: Yarn 2 and later take the project above, and refuse the
 *    install, until the folder has one of its own. Its header lets `bun` read
 *    it without an error.
 *  - `pyproject.toml`: `uv add`, `sync` and `run` take the nearest one above
 *    as the project, and uv has no setting that stops that search for them
 *    and not for every other folder.
 */
const SCRATCH_MARKERS = [
  ["package.json", `{\n  "private": true,\n  "dependencies": {}\n}\n`],
  ["pnpm-workspace.yaml", ""],
  ["yarn.lock", "# yarn lockfile v1\n"],
  ["pyproject.toml", `[project]\nname = "scratch"\nversion = "0"\n`],
] as const;

/**
 * `uv pip` reads no pyproject.toml to find where it installs: it takes the
 * nearest `.venv` above. An empty one stops it there, saying it has no
 * `pyvenv.cfg`, until `uv venv` or `uv sync` fills it.
 */
const SCRATCH_VENV = ".venv";

/**
 * The roots of CawCo's own folders on this machine:
 *  - `~/.cawco`: accounts, workspaces' state, scratch dirs and cache,
 *    carries, attachments, previews' and containers' sockets without a
 *    runtime dir, diagnostics, launchd start records;
 *  - the data dir (`~/.local/share/cawco`): the binary install and its
 *    runtime trees, the fleet sync's files, browser profiles, the transcript
 *    index, session records; on Linux the hub's database and projects;
 *  - the config dir (`~/.config/cawco`): the CLI's config, the machine key,
 *    the release env file;
 *  - the hub's data dir on macOS (`~/Library/Application Support/cawco`);
 *  - the socket dirs: `$XDG_RUNTIME_DIR/cawco`, `cawco-ws`, `cawco-ssh` and
 *    `cawco-srt` on Linux, this agent's own under `/private/tmp` on macOS
 *    (paths/roots.ts `darwinSocketRoot`).
 */
const ownRoots = (): string[] => {
  const runtime = process.env.XDG_RUNTIME_DIR;
  return [
    ...new Set([
      cawcoHomeDir(),
      cawcoDataDir(),
      cawcoConfigDir(),
      hubDataDir(),
      ...(process.platform === "linux" && runtime
        ? ["cawco", "cawco-ws", "cawco-ssh", "cawco-srt"].map((name) =>
            join(runtime, name)
          )
        : []),
      ...(process.platform === "darwin" ? [darwinSocketRoot()] : []),
    ]),
  ].map((root) => resolve(root));
};

/** Whether `at` is the folder of a workspace's credential files (paths/workspace.ts `workspaceCredentialsDir`). */
const isCredentialsDir = (at: string): boolean => {
  const readOnly = dirname(at);
  return (
    basename(at) === CREDENTIALS_DIR_NAME &&
    basename(readOnly) === READ_ONLY_DIR_NAME &&
    dirname(dirname(readOnly)) === resolve(cawcoHomeDir(), "workspaces")
  );
};

/** Whether `path` is one of {@link ownRoots} or lies in one. */
export const isOwnPath = (path: string): boolean => {
  const at = resolve(path);
  return ownRoots().some((root) => at === root || at.startsWith(`${root}/`));
};

/**
 * The mode CawCo gives a folder at `path`: {@link WORKING} for a scratch dir,
 * {@link SEARCHED} for the folder of a workspace's credential files,
 * {@link PRIVATE} for anything else that is CawCo's own ({@link isOwnPath}),
 * none for a folder that is not.
 */
const folderMode = (path: string): number | undefined => {
  const at = resolve(path);
  if (dirname(at) === resolve(workspaceScratchRoot())) {
    return WORKING;
  }
  if (isCredentialsDir(at)) {
    return SEARCHED;
  }
  return isOwnPath(at) ? PRIVATE : undefined;
};

export interface FolderOptions {
  /**
   * Makes this folder alone, its parent there already, and fails with
   * `EEXIST` when it is there: a claim that is this caller's only.
   */
  exclusive?: boolean;
  /**
   * The mode of each folder made that is not CawCo's own (a clone's parent,
   * a folder of the person's), as `mkdir` takes it: the umask takes its bits
   * off, as it always did. CawCo's own get {@link folderMode}'s whatever the
   * umask, whatever this says.
   */
  mode?: number;
}

/**
 * `mode` on folder `at`, through a handle that follows no link: a folder
 * swapped for a link since is left alone. One its owner may not read opens no
 * handle: it is right when it has its mode ({@link SEARCHED}), and any other
 * is the system's refusal, for the caller to say.
 */
const settle = (at: string, mode: number): boolean => {
  let fd: number;
  try {
    // open(2)'s flags as one bit set: each its own bit, so their sum is it.
    fd = openSync(
      at,
      constants.O_RDONLY + constants.O_DIRECTORY + constants.O_NOFOLLOW
    );
  } catch (error) {
    const found = lstatSync(at, { throwIfNoEntry: false });
    if (found?.isDirectory() && found.mode % 0o1000 !== mode) {
      throw error;
    }
    // Gone, a link now, or right already: nothing of CawCo's to set.
    return false;
  }
  try {
    const found = fstatSync(fd);
    // Its permission bits: the type and set-id bits lie above them.
    const bits = found.mode % 0o1000;
    if (found.uid !== process.getuid?.() || bits === mode) {
      return false;
    }
    fchmodSync(fd, mode);
    return true;
  } finally {
    closeSync(fd);
  }
};

/** One folder made at `at`, with its mode ({@link folderMode}, else `asked`). */
const makeOne = (at: string, asked: number | undefined): void => {
  const mode = folderMode(at);
  if (mode === undefined) {
    // The person's folder: the umask takes off what it takes, as ever.
    mkdirSync(at, asked === undefined ? undefined : { mode: asked });
    return;
  }
  // Made its user's to open, so its own mode is set through a handle.
  mkdirSync(at, { mode: PRIVATE });
  settle(at, mode);
};

/** Folder `path` of CawCo's own brought to its mode ({@link folderMode}), when it is there with another; one that can't be fails with its path. */
export const keepFolderMode = (path: string): void => {
  const mode = folderMode(path);
  if (mode === undefined) {
    return;
  }
  try {
    settle(resolve(path), mode);
  } catch (error) {
    throw error instanceof Error ? Object.assign(error, { path }) : error;
  }
};

/**
 * `text` at `path` where nothing is, placed by a hard link, so it is there
 * whole or not at all, and nothing at that name, a link included, is replaced
 * or written through: a session writes the folder.
 */
const placeNew = (path: string, text: string): void => {
  // A name of its own, so one left by a cut-off write blocks no later one.
  const temporary = `${path}.cawco-${crypto.randomUUID()}`;
  writeFileSync(temporary, text, { flag: "wx", flush: true });
  try {
    linkSync(temporary, path);
  } catch (error) {
    if (errnoCode(error) !== "EEXIST") {
      throw error;
    }
  } finally {
    unlinkSync(temporary);
  }
};

/**
 * The folder `dir` given each of the {@link SCRATCH_MARKERS} and a
 * {@link SCRATCH_VENV} where nothing is at that name, so a package manager
 * run in it stops there: one of its own is kept.
 */
export const makeProject = (dir: string): void => {
  for (const [file, text] of SCRATCH_MARKERS) {
    if (!lstatSync(join(dir, file), { throwIfNoEntry: false })) {
      placeNew(join(dir, file), text);
    }
  }
  const venv = join(dir, SCRATCH_VENV);
  if (!lstatSync(venv, { throwIfNoEntry: false })) {
    try {
      makeOne(venv, undefined);
    } catch (error) {
      if (errnoCode(error) !== "EEXIST") {
        throw error;
      }
    }
  }
};

/** The scratch dir that is or holds `path` made a project ({@link makeProject}), when it is there; a deleted marker comes back. */
export const rootScratch = (path: string): void => {
  const root = workspaceScratchRoot();
  const [name] = relative(root, resolve(path)).split(sep);
  if (!name || name === "..") {
    return;
  }
  const dir = join(root, name);
  if (lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) {
    makeProject(dir);
  }
};

/**
 * Folder `path` made with every missing folder above it, each with its own
 * mode ({@link folderMode}; `options.mode` for one that is not CawCo's), as
 * `mkdir -p` makes them; nothing when it is there. Fails as `mkdir` does
 * when something that is not a folder stands in the way. In a scratch dir,
 * that dir has its project markers after ({@link rootScratch}).
 */
export const makeFolderSync = (
  path: string,
  options: FolderOptions = {}
): void => {
  const target = resolve(path);
  if (options.exclusive) {
    makeOne(target, options.mode);
  } else {
    makeMissing(target, options.mode);
  }
  rootScratch(target);
};

/** `target` made with every missing folder above it. */
const makeMissing = (target: string, mode: number | undefined): void => {
  const missing: string[] = [];
  for (let at = target; ; at = dirname(at)) {
    const found = statSync(at, { throwIfNoEntry: false });
    if (found) {
      if (!found.isDirectory()) {
        // A file where a folder goes: mkdir says which (EEXIST, ENOTDIR).
        mkdirSync(target);
      }
      break;
    }
    missing.push(at);
    if (dirname(at) === at) {
      break;
    }
  }
  for (const at of missing.reverse()) {
    try {
      makeOne(at, mode);
    } catch (error) {
      // Made by another process between the look and the make: it is there.
      if (errnoCode(error) !== "EEXIST") {
        throw error;
      }
    }
  }
};

/** {@link makeFolderSync}, for a caller that awaits. */
export const makeFolder = async (
  path: string,
  options: FolderOptions = {}
): Promise<void> => makeFolderSync(path, options);

/**
 * Folder `path`, made when it is not there ({@link makeFolder}), for a socket
 * about to be made in it: one that takes no new entry fails here, with its
 * path and the system's code, which a socket's own refusal leaves out.
 */
export const makeSocketFolder = async (path: string): Promise<void> => {
  await makeFolder(path, { mode: PRIVATE });
  await access(path, constants.W_OK + constants.X_OK);
};

/**
 * Brings each of CawCo's own folders this user owns to its mode
 * ({@link folderMode}), each root and every folder in it down to
 * {@link KEPT_DEPTH}: run as the agent and the hub start, so an install made
 * under a looser umask (module doc) is its user's alone from then on. A
 * folder deeper than that was made in a 0700 one, which no other user
 * passes. A link is never followed, nor set, a root that is one included.
 * Each folder it changed, said through `say`.
 */
export const keepFoldersPrivate = (say: (line: string) => void): void => {
  const walk = (at: string, depth: number): void => {
    bring(at, say);
    if (depth === KEPT_DEPTH) {
      return;
    }
    let entries: Dirent[];
    try {
      entries = readdirSync(at, { withFileTypes: true });
    } catch {
      // Not there, or not this user's to read: nothing of it to bring.
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        walk(join(at, entry.name), depth + 1);
      }
    }
  };
  for (const root of ownRoots()) {
    // A root that is a link (`~/.cawco` moved to another disk, a dotfiles
    // checkout) is never read through, as no link below a root is: the walk
    // would set the modes of folders wherever it points.
    if (lstatSync(root, { throwIfNoEntry: false })?.isSymbolicLink()) {
      say(
        `[folders] ${root} is a link: it and what it points at are left as they are`
      );
      continue;
    }
    walk(root, 0);
  }
};

/** Folder `at` given its mode ({@link folderMode}) when it is CawCo's own, and what changed said through `say`. */
const bring = (at: string, say: (line: string) => void): void => {
  const mode = folderMode(at);
  if (mode === undefined) {
    return;
  }
  try {
    if (settle(at, mode)) {
      say(
        `[folders] ${at} is now ${mode.toString(8)}, CawCo's own mode for it`
      );
    }
  } catch (error) {
    // A read-only mount, say: the rest are still brought.
    say(
      `[folders] ${at} could not be given its mode ${mode.toString(8)}: ${error instanceof Error ? error.message : String(error)}`
    );
  }
};
