/**
 * THE ONE READING OF WHAT IS IN A SESSION'S OWN FOLDER (own-folders.ts)
 * before it is removed: a linked worktree of the person's repository, read
 * by accounting for everything in it and not by asking git what looks
 * unsaved. Every entry on disk is one of:
 * - tracked, and in the repository as it is on disk;
 * - placed by CawCo and still as it was placed;
 * - a folder a tool makes again ({@link REMADE});
 * - ignored, and kept beside the folder's record (kept-files.ts);
 * - an empty folder, kept the same way.
 * Anything else, and anything that could not be read, holds the folder
 * ({@link FolderInventory} `also`): a folder that stays costs disk, and one
 * that goes with something nobody looked at costs work. Asking git alone
 * lost an edit under `skip-worktree`, a submodule's own commits, a stopped
 * rebase, a file whose name is no UTF-8 and one written into an ignored
 * folder (2026-12-23).
 *
 * Paths are bytes throughout (byte-names.ts), and nothing here writes: git
 * runs without its optional locks, on the folder's git directory named by
 * path, so a folder renamed aside reads as it did in its place.
 */

import { readdir, realpath } from "node:fs/promises";
import { join, resolve } from "node:path";
import { errnoCode } from "@cawco/core/absent";
import { COMMON_ASKED, GIT_DIR_ASKED, gitPathOf } from "@cawco/core/git-paths";
import { SAFE_GIT_ENV, safeGitArgv } from "@cawco/core/safe-git";
import { hostEnvironment } from "@cawco/core/session-env";
import { heldWords } from "@cawco/core/words/workspace-holding";
import type { WorkspaceHolding } from "@cawco/core/workspace/controls";
import { IGNORED_STATUS } from "@cawco/core/workspace-policy";
import {
  type ByteRan,
  type Bytes,
  bytesOf,
  forEach,
  hashFile,
  namesIn,
  onDisk,
  pathIn,
  permissionsOf,
  runBytes,
  type Stat,
  shown,
  statAt,
} from "./byte-names";
import { type Apart, LOST_COMMITS } from "./carry";
import { ownPermissions } from "./closed-entries";
import {
  accessAttributes,
  attributesOf,
  type FileAttribute,
} from "./file-attributes";
import { isLocked, isSystemLocked, type Locks, locksOf } from "./file-locks";
import { mountTable } from "./folder-use";
import {
  filledSubmodules,
  INDEX_LISTING,
  type IndexEntry,
  indexOf,
  SUBMODULE,
  SYMLINK,
  unrestedIn,
  unrestedWords,
} from "./git-rest";
import { within } from "./remove-folder";

/** A linked worktree's folder and the two git directories it is read by, each by its full path. */
export interface WorktreeAt {
  /** The repository's own, which every worktree of it shares. */
  common: string;
  /** Where its files are now: its own path, or beside it as it is removed. */
  dir: string;
  /** Its own part of the repository (`<common>/worktrees/<id>`). */
  gitDir: string;
}

/** What CawCo put in the folder, each still as it was put there. */
export interface PlacedThere {
  /** The project's rows: a skill's link, a rule's file. */
  rows: ReadonlySet<Bytes>;
  /** The checkout's secret files, which are in the checkout too. */
  secrets: ReadonlySet<Bytes>;
}

/** An entry that goes with the folder, with {@link markOf} what was read of it. */
type Going = readonly [path: Bytes, mark: string];

export interface FolderInventory {
  /** Commits on its HEAD that no branch or remote has. */
  ahead: number;
  /** What else holds it, in words. */
  also: string[];
  /** What a carry of it copies as it is. */
  apart: Apart[];
  /** What each entry a cut would make again carries that git keeps none of, the folder itself (no path) too; of what is kept, what stops it from being moved (file-locks.ts). */
  attributes: [path: Bytes, attributes: FileAttribute[]][];
  /** The branch it is on; undefined on none. */
  branch: string | undefined;
  /** The commit its HEAD is on; empty on a branch with no commit yet, which holds it. */
  commit: string;
  /** Its `git status` entries that are not ignored. */
  dirty: number;
  /** The files that go: in the repository or in the checkout as they are here. */
  files: Going[];
  /** The folders the repository has, deepest first: each goes once it is empty. */
  folders: Bytes[];
  /** The top of each ignored thing that is kept, a folder ending in `/`. */
  kept: Bytes[];
  /** The permissions a checkout would not give a tracked entry again, or the folder itself (no path). */
  modes: [path: Bytes, mode: number][];
  /** The disks mounted in it, by where: nothing removes a folder over one. */
  mounted: Bytes[];
  /** The folders a tool makes again. */
  remade: Bytes[];
  /** Every entry it read, with {@link markOf} it: two readings that match had nothing written between them. */
  seen: ReadonlyMap<Bytes, string>;
  /** The bytes of the files git lists as changed or untracked: what a patch of them takes at most. */
  unsavedBytes: number;
}

/** Whether nothing holds the folder: what is kept goes beside its record. */
export const holdsNothing = ({
  ahead,
  also,
  dirty,
}: FolderInventory): boolean => ahead === 0 && dirty === 0 && also.length === 0;

/** `inventory` as a workspace's holding is told ({@link WorkspaceHolding}), `bytes` its size; with `kept`, what nothing would put back. */
export const holdingOf = (
  { ahead, also, dirty }: Pick<FolderInventory, "ahead" | "also" | "dirty">,
  bytes: number,
  kept: readonly Bytes[] = []
): WorkspaceHolding => ({
  ahead,
  bytes,
  dirty,
  stashes: 0,
  ...(also.length > 0 ? { also: [...also] } : {}),
  ...(kept.length > 0 ? { ignored: kept.map(shown) } : {}),
});

// ── git, read as bytes and without a write ─────────────────────────────────

/**
 * What git's own config could make it trust instead of looking: a stat that
 * still matches (`core.checkStat`, `core.trustctime`), an executable bit it
 * was told to pass over (`core.fileMode`), a cache of what was untracked.
 */
const LOOKS: readonly string[] = [
  "core.checkStat=default",
  "core.fileMode=true",
  "core.trustctime=true",
  "core.untrackedCache=false",
].flatMap((setting) => ["-c", setting]);

/** What a {@link ReadGit} is given besides its arguments: the exits it answers by, and its stdin. */
interface ReadGiven {
  exits?: readonly number[];
  input?: Bytes;
}

type ReadGit = (args: readonly string[], given?: ReadGiven) => Promise<ByteRan>;

/** git on the worktree at `at`, an exit past `exits` thrown with its stderr. */
const readGit =
  ({ dir, gitDir }: Pick<WorktreeAt, "dir" | "gitDir">): ReadGit =>
  async (args, { exits = [0], input }: ReadGiven = {}) => {
    const ran = await runBytes(
      safeGitArgv([
        "--no-optional-locks",
        ...LOOKS,
        `--git-dir=${gitDir}`,
        `--work-tree=${dir}`,
        ...args,
      ]),
      {
        cwd: dir,
        env: { ...hostEnvironment(), ...SAFE_GIT_ENV },
        ...(input === undefined ? {} : { input }),
      }
    );
    if (!exits.includes(ran.code)) {
      throw new Error(
        `git ${args[0]} failed in ${dir}: ${ran.stderr.trim() || `exit ${ran.code}`}`
      );
    }
    return ran;
  };

/** The worktree at `path` as git finds it from there. */
export const worktreeAt = async (path: string): Promise<WorktreeAt> => {
  const [own, shared] = await Promise.all(
    [GIT_DIR_ASKED, COMMON_ASKED].map((asked) =>
      runBytes(safeGitArgv(asked), {
        cwd: path,
        env: { ...hostEnvironment(), ...SAFE_GIT_ENV },
      })
    )
  );
  const gitDir = gitPathOf(shown(own?.stdout ?? ""));
  const common = gitPathOf(shown(shared?.stdout ?? ""));
  if (!(gitDir && common) || gitDir === common) {
    throw new Error(
      `${path} was not read as a worktree of a repository: ${own?.stderr.trim() || `git names ${gitDir}`}`
    );
  }
  return { common, dir: path, gitDir };
};

/** Where HEAD is: its commit, and its branch when it is on one. */
const headOf = async (
  git: ReadGit
): Promise<{ branch: string | undefined; commit: string }> => {
  const [commit, branch] = await Promise.all([
    // Exit 1: a branch with no commit yet.
    git(["rev-parse", "--verify", "--quiet", "HEAD^{commit}"], {
      exits: [0, 1],
    }),
    // Exit 1: on no branch.
    git(["symbolic-ref", "--quiet", "--short", "HEAD"], { exits: [0, 1] }),
  ]);
  return {
    branch: shown(branch.stdout).trim() || undefined,
    commit: commit.stdout.trim(),
  };
};

/** `git status` as it is asked: every untracked and ignored entry by itself, a submodule whatever its `ignore` says. */
const STATUS = [
  ...IGNORED_STATUS,
  "--ignore-submodules=none",
  "--no-renames",
] as const;

const TRAILING_SLASH = /\/$/u;

/** {@link STATUS} read: what is changed or untracked, the repositories among the untracked (git lists each as one folder and looks no further), and what is ignored. */
const statusOf = async (
  git: ReadGit
): Promise<{ changed: Set<Bytes>; ignored: Set<Bytes>; nested: Bytes[] }> => {
  const { stdout } = await git(STATUS);
  const ignored = new Set<Bytes>();
  const changed = new Set<Bytes>();
  const nested: Bytes[] = [];
  for (const entry of stdout.split("\0").filter(Boolean)) {
    const path = entry.slice("XY ".length);
    if (entry.startsWith("!! ")) {
      ignored.add(path.replace(TRAILING_SLASH, ""));
      continue;
    }
    changed.add(path.replace(TRAILING_SLASH, ""));
    if (entry.startsWith("?? ") && path.endsWith("/")) {
      nested.push(path.replace(TRAILING_SLASH, ""));
    }
  }
  return { changed, ignored, nested };
};

// ── What a tool makes again ────────────────────────────────────────────────

/** The first line of a `CACHEDIR.TAG` (https://bford.info/cachedir/, "The Cache Directory Tag"). */
const CACHE_TAG = "Signature: 8a477f597d28d172789f06886806bc55";

/** Whether the file at `path` begins with {@link CACHE_TAG}: without it, the specification says, the tag is none. */
const isCacheTag = async (path: Bytes): Promise<boolean> => {
  const found = await statAt(path);
  return (
    found?.isFile() === true &&
    (await Bun.file(shown(path)).slice(0, CACHE_TAG.length).text()).startsWith(
      CACHE_TAG
    )
  );
};

/**
 * The folders a framework keeps for itself in a project, by the name each
 * gives its own, with what it puts there: made again as the project is next
 * run or built.
 */
const FRAMEWORK_FOLDERS: Readonly<Record<string, readonly string[]>> = {
  ".astro": ["content.d.ts", "data-store.json", "settings.json", "types.d.ts"],
  ".next": ["BUILD_ID", "cache", "dev", "server", "trace"],
  ".nuxt": ["nuxt.d.ts", "tsconfig.json"],
  ".output": ["nitro.json"],
  ".svelte-kit": ["generated", "output", "tsconfig.json", "types"],
  ".turbo": ["cache", "cookies", "daemon"],
  ".vite": ["deps", "deps_ssr", "manifest.json", "vitest"],
};

/** The names of {@link FRAMEWORK_FOLDERS}, for a copy that leaves each out wherever it is (layer.ts `REMADE_IN_COPY`). */
export const FRAMEWORK_NAMES: readonly string[] =
  Object.keys(FRAMEWORK_FOLDERS);

/** What a test runner writes its coverage as (Istanbul's reporters, and Bun's), in a folder of that alone. */
const COVERAGE = ["clover.xml", "coverage-final.json", "lcov.info"];

/** What TypeScript's compiler writes beside its build info: declarations, their maps, and JavaScript with either beside it. */
const DECLARATION = /\.d\.[cm]?ts(?:\.map)?$/u;
const SCRIPT = /\.[cm]?jsx?$/u;
const SCRIPT_MAP = /\.[cm]?jsx?\.map$/u;
const BUILD_INFO = /\.tsbuildinfo$/u;

/** Whether all that is in the folder at `dir`, whose names are `names`, is what TypeScript's compiler writes. */
const isCompiled = async (
  dir: Bytes,
  names: readonly Bytes[]
): Promise<boolean> => {
  const own = new Set(names);
  for (const name of names) {
    const at = pathIn(dir, name);
    if ((await statAt(at))?.isDirectory()) {
      if (!(await isCompiled(at, await namesIn(at)))) {
        return false;
      }
      continue;
    }
    const isScript =
      SCRIPT.test(name) &&
      (own.has(`${name}.map`) || own.has(name.replace(SCRIPT, ".d.ts")));
    if (!(
      isScript ||
      DECLARATION.test(name) ||
      SCRIPT_MAP.test(name) ||
      BUILD_INFO.test(name)
    )) {
      return false;
    }
  }
  return true;
};

/** A file a tool makes again wherever it stands: TypeScript's build info, Python's bytecode, the Finder's record of a folder. */
const REMADE_FILE = /(?:^|\/)(?:[^/]*\.tsbuildinfo|[^/]*\.pyc|\.DS_Store)$/u;

/** Whether the file at `path` is one a tool makes again ({@link REMADE_FILE}). */
export const isRemadeFile = (path: Bytes): boolean => REMADE_FILE.test(path);

/**
 * The folders a tool makes again, each told by what the tool itself puts in
 * it, so a folder that only shares its name with one is kept: `build`,
 * `dist` and `target` may hold what a person wrote there. The whole list.
 */
const REMADE: readonly ((
  dir: Bytes,
  names: readonly Bytes[]
) => boolean | Promise<boolean>)[] = [
  // A cache its program says may go at any time (Cargo's target, pytest's, mypy's, Ruff's).
  (dir, names) =>
    names.includes("CACHEDIR.TAG") && isCacheTag(pathIn(dir, "CACHEDIR.TAG")),
  // A Python virtual environment (PEP 405: a `pyvenv.cfg` beside its executables), made from the project's requirements.
  (_dir, names) =>
    names.includes("pyvenv.cfg") &&
    (names.includes("bin") || names.includes("Scripts")),
  // Node's packages, installed from the lockfile: package managers agree on the name alone.
  (dir) => dir.endsWith(NODE_MODULES),
  // Python's bytecode of the sources beside it, when that is all it holds.
  (dir, names) =>
    dir.endsWith("/__pycache__") &&
    names.every((name) => name.endsWith(".pyc")),
  // A framework's own.
  (dir, names) =>
    FRAMEWORK_FOLDERS[dir.slice(dir.lastIndexOf("/") + 1)]?.some((name) =>
      names.includes(name)
    ) ?? false,
  // SvelteKit's build, by whatever adapter: its client has the version it checks itself by.
  async (dir, names) =>
    (names.includes("_app") || names.includes("client")) &&
    ((await statAt(pathIn(dir, "_app/version.json"))) ??
      (await statAt(pathIn(dir, "client/_app/version.json")))) !== undefined,
  // A test runner's report of what its tests covered.
  (_dir, names) => COVERAGE.some((name) => names.includes(name)),
  // TypeScript's build (`tsc -b`), when that is all it holds.
  (dir, names) =>
    names.some((name) => BUILD_INFO.test(name)) && isCompiled(dir, names),
];

/**
 * Whether a repository is anywhere under `dir`: an editable install's
 * checkout in a virtual environment, a package cloned by hand. Read by the
 * types readdir(3) gives, a stat of each entry being most of the time a
 * `node_modules` takes. A folder whose name is no UTF-8 is not found by it,
 * and throws. One that can't be opened holds none: it is as its tool left it.
 */
const holdsRepository = async (dir: string): Promise<boolean> => {
  const entries = await readdir(dir, { withFileTypes: true }).catch(
    (error: unknown) => {
      if (errnoCode(error) !== "EACCES") {
        throw error;
      }
      return [];
    }
  );
  if (entries.some(({ name }) => name === ".git")) {
    return true;
  }
  const inner = await Promise.all(
    entries.flatMap((entry) =>
      entry.isDirectory() ? [holdsRepository(join(dir, entry.name))] : []
    )
  );
  return inner.includes(true);
};

/** What tells Node's packages: the name alone. */
const NODE_MODULES = "/node_modules";

/** Whether the folder at `dir` goes for its tool to make again; one that cannot be read through is kept whole, but for one its name tells. */
export const isRemade = async (dir: Bytes): Promise<boolean> => {
  try {
    const names = await namesIn(dir);
    for (const made of REMADE) {
      if (await made(dir, names)) {
        return !(await holdsRepository(shown(dir)));
      }
    }
  } catch (error) {
    if (errnoCode(error) === undefined) {
      throw error;
    }
    return errnoCode(error) === "EACCES" && dir.endsWith(NODE_MODULES);
  }
  return false;
};

/** What is in a worktree whose repository is gone, by path: every file and link but git's own, a folder its owner may not read ending in `/`, and the folders a tool makes again, which are not gone into. */
export const filesAlone = async (
  dir: string
): Promise<{ files: Bytes[]; remade: Bytes[] }> => {
  const top = bytesOf(dir);
  const files: Bytes[] = [];
  const remade: Bytes[] = [];
  const walk = async (path: Bytes): Promise<void> => {
    const entries: { at: Bytes; isFolder: boolean }[] = [];
    try {
      for (const name of await namesIn(pathIn(top, path))) {
        const at = pathIn(path, name);
        const found = await statAt(pathIn(top, at));
        entries.push({ at, isFolder: found?.isDirectory() ?? false });
      }
    } catch (error) {
      if (errnoCode(error) !== "EACCES") {
        throw error;
      }
      files.push(`${path}/`);
      return;
    }
    for (const { at, isFolder } of entries.filter((one) => one.at !== ".git")) {
      if (!isFolder) {
        files.push(at);
      } else if (await isRemade(pathIn(top, at))) {
        remade.push(at);
      } else {
        await walk(at);
      }
    }
  };
  await walk("");
  return { files, remade };
};

// ── The entries on disk ────────────────────────────────────────────────────

/** An entry as it was read: any write to it, or another put in its place, changes this. */
export const markOf = (found: Stat): string =>
  [found.mode, found.ino, found.size, found.mtimeNs, found.ctimeNs].join(":");

/** The type and permissions in an entry's {@link markOf}. */
const modeIn = (mark: string): bigint =>
  BigInt(mark.slice(0, mark.indexOf(":")));

/** The permissions of `entry` as `inventory` read it; undefined for one it did not. */
export const permissionsIn = (
  { seen }: Pick<FolderInventory, "seen">,
  entry: Bytes
): number | undefined => {
  const mark = seen.get(entry);
  return mark === undefined ? undefined : Number(modeIn(mark) % 0o1_0000n);
};

/** Whether an entry's mark is a file's: the type stands over the permissions (inode(7), `S_IFREG`). */
const isFileMark = (mark: string): boolean =>
  modeIn(mark) / 0o1_0000n === 0o10n;

/** What `inventory` read of the folder itself, by path, without git's directory. */
const inFolder = ({
  seen,
}: Pick<FolderInventory, "seen">): [path: Bytes, mark: string][] =>
  [...seen].filter(([entry]) => !entry.startsWith(IN_GIT));

/** The files `inventory` read. */
export const filesIn = (inventory: Pick<FolderInventory, "seen">): Bytes[] =>
  inFolder(inventory).flatMap(([entry, mark]) =>
    isFileMark(mark) ? [entry] : []
  );

/** The entries `inventory` read that their owner could not read whole, a folder by its search bit too, with their permissions. */
export const closedIn = (
  inventory: Pick<FolderInventory, "seen">
): [path: Bytes, mode: number][] =>
  inFolder(inventory).flatMap(([entry, mark]) => {
    const mode = Number(modeIn(mark) % 0o1_0000n);
    const owner = Math.floor(mode / 0o100) % 0o10;
    return owner >= 4 && (owner % 2 === 1 || isFileMark(mark))
      ? []
      : [[entry, mode]];
  });

/** The permissions a checkout gives a folder or an executable, by those it gave a plain file, `plain`: whoever may read it may run it. */
export const executable = (plain: number): number =>
  [0o100, 0o10, 0o1].reduce((mode, place) => {
    const may = Math.floor(plain / place) % 0o10;
    // Read is 4, and an odd one may run it already.
    return may >= 4 && may % 2 === 0 ? mode + place : mode;
  }, plain);

/** The permissions a checkout gives the folder at `dir`, by those of the `.git` file it wrote there (`made`), a file no session has a reason to change the mode of. */
const folderModeBy = (made: Stat | undefined): number =>
  executable(made ? permissionsOf(made) : 0);

/** {@link folderModeBy} of the worktree at `dir`. */
export const folderModeAt = async (dir: string): Promise<number> =>
  folderModeBy(await statAt(pathIn(bytesOf(dir), ".git")));

/** Every folder above one of `paths`. */
export const foldersAbove = (paths: Iterable<Bytes>): Set<Bytes> => {
  const above = new Set<Bytes>();
  for (const path of paths) {
    for (
      let at = path.lastIndexOf("/");
      at > 0;
      at = path.lastIndexOf("/", at - 1)
    ) {
      const dir = path.slice(0, at);
      if (above.has(dir)) {
        break;
      }
      above.add(dir);
    }
  }
  return above;
};

/** What git and CawCo's records say of the folder, which each entry is held to. */
interface Known extends PlacedThere {
  /** What git's status lists as changed or untracked, which holds the folder already. */
  changed: ReadonlySet<Bytes>;
  ignored: ReadonlySet<Bytes>;
  index: ReadonlyMap<Bytes, IndexEntry>;
  /** Whether its `.git` is the file git wrote to make the folder this worktree ({@link isLink}). */
  linked: boolean;
}

/** What the walk of the folder found, each by why. */
interface Walked extends Pick<
  FolderInventory,
  | "attributes"
  | "files"
  | "folders"
  | "kept"
  | "modes"
  | "mounted"
  | "remade"
  | "unsavedBytes"
> {
  /** What is locked past what CawCo may take off. */
  fixed: Bytes[];
  /** Whether the folder itself is locked, so it can't be renamed. */
  isLocked: boolean;
  repositories: Bytes[];
  seen: Map<Bytes, string>;
  special: Bytes[];
  unlisted: Bytes[];
  unread: Bytes[];
}

/**
 * Every entry of the folder at `top` accounted for by `known`, or named with
 * why it is not. A folder kept or remade whole is not walked: it goes in one
 * rename, with all that is in it.
 */
const walked = async (top: Bytes, known: Known): Promise<Walked> => {
  const { changed, ignored, index, linked, rows, secrets } = known;
  const found: Walked = {
    attributes: [],
    files: [],
    fixed: [],
    folders: [],
    isLocked: false,
    kept: [],
    modes: [],
    mounted: [],
    remade: [],
    repositories: [],
    seen: new Map(),
    special: [],
    unlisted: [],
    unread: [],
    unsavedBytes: 0,
  };
  const tracked = foldersAbove(index.keys());
  const holding = new Set([
    ...tracked,
    ...foldersAbove(rows),
    ...foldersAbove(secrets),
  ]);
  const [root, made] = await Promise.all([
    statAt(top),
    statAt(pathIn(top, ".git")),
  ]);
  // Another mode there only has more kept.
  const plain = made ? permissionsOf(made) : 0;
  const folderMode = folderModeBy(made);
  if (root) {
    found.seen.set("", topMark(root));
  }
  /** The permissions the entry `path`, `entry`, has of its own: a workspace of a folder over this one may have it open. */
  const ownOf = (path: Bytes, entry: Stat): number =>
    ownPermissions(path === "" ? top : pathIn(top, path), entry);
  if (root && ownOf("", root) !== folderMode) {
    found.modes.push(["", ownOf("", root)]);
  }

  /** What the entry `path`, whose locks are `locks`, has that is to be set on it again; `cut`: a cut makes it anew, with none of its attributes. */
  const noteAttributes = (
    path: Bytes,
    locks: Locks | undefined,
    { cut }: { cut: boolean }
  ): void => {
    const attributes = [
      ...(cut ? attributesOf(pathIn(top, path)) : []),
      ...(locks ? accessAttributes(locks) : []),
    ];
    if (attributes.length > 0) {
      found.attributes.push([path, attributes]);
    }
  };
  const uid = BigInt(process.geteuid?.() ?? 0);
  /** The locks of the entry `path`, noted when they are not CawCo's to take off for a moment: the system's, another user's, or a file's that has another name, maybe outside the folder. */
  const locksNoted = (path: Bytes, entry: Stat): Locks | undefined => {
    const locks = locksOf(onDisk(pathIn(top, path)));
    if (
      locks &&
      (isSystemLocked(locks) ||
        (isLocked(locks) &&
          (entry.uid !== uid || (entry.isFile() && entry.nlink > 1n))))
    ) {
      found.fixed.push(path);
    }
    return locks;
  };
  if (root) {
    const locks = locksOf(onDisk(top));
    found.isLocked =
      locks !== undefined && (isLocked(locks) || isSystemLocked(locks));
    noteAttributes("", locks, { cut: true });
  }

  /** The tracked entry `path`: git's status says whether it is what the index has. */
  const trackedEntry = (path: Bytes, entry: Stat, mode: string): void => {
    noteAttributes(path, locksNoted(path, entry), { cut: true });
    if (mode === SUBMODULE) {
      // An empty folder, or git-rest.ts `filledSubmodules` names it.
      found.folders.push(path);
      return;
    }
    found.files.push([path, markOf(entry)]);
    const given = mode === "100755" ? folderMode : plain;
    if (entry.isFile() && ownOf(path, entry) !== given) {
      found.modes.push([path, ownOf(path, entry)]);
    }
  };

  const folder = async (
    path: Bytes,
    entry: Stat,
    isIgnored: boolean
  ): Promise<void> => {
    if (entry.dev !== root?.dev) {
      found.mounted.push(path);
      return;
    }
    const hidden = isIgnored || ignored.has(path);
    noteAttributes(path, locksNoted(path, entry), { cut: tracked.has(path) });
    if (hidden && !holding.has(path) && !rows.has(path)) {
      const isTools = await isRemade(pathIn(top, path));
      (isTools ? found.remade : found.kept).push(isTools ? path : `${path}/`);
      return;
    }
    if (tracked.has(path)) {
      found.folders.push(path);
      if (ownOf(path, entry) !== folderMode) {
        found.modes.push([path, ownOf(path, entry)]);
      }
    }
    await walk(path, hidden);
  };

  /** An entry that is no folder and that git does not track. */
  const untracked = (path: Bytes, entry: Stat, isIgnored: boolean): void => {
    noteAttributes(path, locksNoted(path, entry), { cut: secrets.has(path) });
    if (!(entry.isFile() || entry.isSymbolicLink())) {
      found.special.push(path);
    } else if (rows.has(path) || secrets.has(path)) {
      found.files.push([path, markOf(entry)]);
    } else if (isIgnored || ignored.has(path)) {
      found.kept.push(path);
    } else if (!changed.has(path)) {
      found.unlisted.push(path);
    }
  };

  const visit = async (path: Bytes, isIgnored: boolean): Promise<void> => {
    let entry: Stat | undefined;
    try {
      entry = await statAt(pathIn(top, path));
    } catch {
      found.unread.push(path);
      return;
    }
    if (!entry) {
      // Gone as it was read: the next reading has it nowhere, and differs.
      return;
    }
    found.seen.set(path, markOf(entry));
    if (changed.has(path) && entry.isFile()) {
      found.unsavedBytes += Number(entry.size);
    }
    const kind = index.get(path);
    if (kind && (kind.mode === SUBMODULE || !entry.isDirectory())) {
      trackedEntry(path, entry, kind.mode);
    } else if (path === ".git") {
      if (linked) {
        found.files.push([path, markOf(entry)]);
      } else {
        found.repositories.push(path);
      }
    } else if (entry.isDirectory()) {
      await folder(path, entry, isIgnored);
    } else {
      untracked(path, entry, isIgnored);
    }
  };

  const walk = async (dir: Bytes, isIgnored: boolean): Promise<void> => {
    let names: Bytes[];
    try {
      names = await namesIn(pathIn(top, dir));
    } catch {
      found.unread.push(dir);
      return;
    }
    if (dir && !isIgnored && names.includes(".git")) {
      // Its own repository says what is in it: git lists none of it here.
      found.repositories.push(dir);
      return;
    }
    await Promise.all(names.map((name) => visit(pathIn(dir, name), isIgnored)));
  };

  await walk("", false);
  // Deepest first, so each is empty by the time it is reached.
  found.folders.sort((a, b) => b.split("/").length - a.split("/").length);
  found.kept.sort();
  found.remade.sort();
  return found;
};

// ── Files git reads as unchanged that are not what it would check out ──────

/** The attributes by which git changes a file between the repository and the disk (gitattributes(5), "EFFECTS"). */
const CONVERTS = [
  "crlf",
  "eol",
  "filter",
  "ident",
  "text",
  "working-tree-encoding",
] as const;

/** An attribute no line of a `.gitattributes` gives the file, or one that turns it off. */
const PLAIN: ReadonlySet<string> = new Set(["unset", "unspecified"]);

/** The tracked files git may change between the repository and the disk, each with the filter it goes through. */
const convertedIn = async (
  git: ReadGit,
  paths: readonly Bytes[]
): Promise<Map<Bytes, string>> => {
  const [attributes, always] = await Promise.all([
    git(["check-attr", "-z", "--stdin", ...CONVERTS], {
      input: paths.map((path) => `${path}\0`).join(""),
    }),
    // Exit 1: not set.
    git(["config", "--get", "core.autocrlf"], { exits: [0, 1] }),
  ]);
  const found = new Map<Bytes, string>();
  const setting = always.stdout.trim();
  if (setting !== "" && setting !== "false") {
    for (const path of paths) {
      found.set(path, "");
    }
  }
  const fields = attributes.stdout.split("\0");
  for (let at = 0; at + 2 < fields.length; at += 3) {
    const [path, name, value] = fields.slice(at, at + 3);
    if (!PLAIN.has(value)) {
      found.set(path, name === "filter" ? value : (found.get(path) ?? ""));
    }
  }
  return found;
};

/** The object id of the file at `path` as it is on disk, `size` bytes, in a repository of ids like `oid`. */
const blobId = (path: Bytes, size: bigint, oid: string): Promise<string> =>
  hashFile(
    path,
    new Bun.CryptoHasher(oid.length === 40 ? "sha1" : "sha256").update(
      `blob ${size}\0`
    )
  );

/** The line of a git-lfs pointer that names its content (git-lfs docs/spec.md, "The Pointer"). */
const LFS_CONTENT = /^oid sha256:([0-9a-f]{64})$/mu;

/** How many files' contents are asked of git at once. */
const ASKED_AT_ONCE = 8;

/**
 * The tracked files whose content on disk a checkout would not give back,
 * though git's status reads them as unchanged: it compares what a filter
 * makes of the file (a notebook without its outputs, a line ending), and
 * the rest is on disk alone.
 */
const filteredIn = async (
  { dir }: WorktreeAt,
  git: ReadGit,
  index: ReadonlyMap<Bytes, IndexEntry>,
  changed: ReadonlySet<Bytes>
): Promise<Bytes[]> => {
  const files = [...index].filter(
    ([path, { flagged, mode }]) =>
      !(flagged || changed.has(path) || mode === SUBMODULE || mode === SYMLINK)
  );
  const top = bytesOf(dir);
  const converted = await convertedIn(
    git,
    files.map(([path]) => path)
  );
  /** Whether a checkout would write the file at `path` as it is. */
  const comesBack = async (path: Bytes, oid: string): Promise<boolean> => {
    const at = pathIn(top, path);
    const found = await statAt(at);
    // Gone, or no file any more: a change git's status shows.
    if (!found?.isFile() || (await blobId(at, found.size, oid)) === oid) {
      return true;
    }
    if (converted.get(path) === "lfs") {
      const pointer = shown((await git(["cat-file", "blob", oid])).stdout);
      return (
        LFS_CONTENT.exec(pointer)?.[1] ===
        (await hashFile(at, new Bun.CryptoHasher("sha256")))
      );
    }
    const name = shown(path);
    if (bytesOf(name) !== path) {
      // No argument can name it to git, so what git would write is not known.
      return false;
    }
    const { stdout } = await git([
      "cat-file",
      "--filters",
      `--path=${name}`,
      oid,
    ]);
    const written = onDisk(stdout);
    return (
      BigInt(written.length) === found.size &&
      new Bun.CryptoHasher("sha256").update(written).digest("hex") ===
        (await hashFile(at, new Bun.CryptoHasher("sha256")))
    );
  };
  const asked = files.filter(([path]) => converted.has(path));
  const filtered: Bytes[] = [];
  for (let at = 0; at < asked.length; at += ASKED_AT_ONCE) {
    const read = await Promise.all(
      asked
        .slice(at, at + ASKED_AT_ONCE)
        .map(async ([path, { oid }]) =>
          (await comesBack(path, oid).catch(unlessUnreadable)) ? [] : [path]
        )
    );
    filtered.push(...read.flat());
  }
  return filtered;
};

/** A file that may not be read is one a checkout is not known to give back; any other failure stands. */
const unlessUnreadable = (error: unknown): false => {
  if (errnoCode(error) !== "EACCES") {
    throw error;
  }
  return false;
};

// ── The inventory ──────────────────────────────────────────────────────────

/** `words` of `paths`, when there are any. */
const wordsOf = (
  paths: readonly Bytes[],
  words: (names: readonly string[]) => string
): string[] => (paths.length > 0 ? [words(paths.toSorted().map(shown))] : []);

/** Where a disk is mounted in the folder at `dir`, by its path there: a mount of the same disk shows by nothing else. */
export const mountsIn = async (dir: string): Promise<Bytes[]> => {
  const real = await realpath(dir);
  return (await mountTable())
    .filter(({ at }) => at !== real && within(at, real))
    .map(({ at }) => bytesOf(at.slice(real.length + 1)));
};

/** What stands before a name of the git directory in {@link FolderInventory} `seen`, as no path in a folder does. */
const IN_GIT = "\0";

/** What the entries of the git directory at `gitDir` were as it was read. */
const gitMarks = async (gitDir: Bytes): Promise<[Bytes, string][]> => {
  const marks: [Bytes, string][] = [];
  for (const name of [...(await namesIn(gitDir)), "logs/HEAD"]) {
    const found = await statAt(pathIn(gitDir, name));
    if (found) {
      marks.push([`${IN_GIT}${name}`, markOf(found)]);
    }
  }
  return marks;
};

/** The folder itself as {@link markOf} an entry, but for what its own rename changes: a name made or removed in it changes this. */
const topMark = (top: Stat): string => [top.ino, top.mtimeNs].join(":");

/** Whether the worktree at `at` is still what `inventory` read, by what stands at every path of it: every file as it was, and no name more in any folder it went into. */
export const stillAs = async (
  { dir, gitDir }: WorktreeAt,
  { seen }: FolderInventory
): Promise<boolean> => {
  const [top, git] = [bytesOf(dir), bytesOf(gitDir)];
  const root = await statAt(top);
  if (!root || seen.get("") !== topMark(root)) {
    return false;
  }
  let same = true;
  await forEach([...seen], async ([path, mark]) => {
    if (path === "") {
      return;
    }
    const found = await statAt(
      path.startsWith(IN_GIT)
        ? pathIn(git, path.slice(IN_GIT.length))
        : pathIn(top, path)
    );
    same &&= found !== undefined && markOf(found) === mark;
  });
  return same;
};

/** Every entry at and under each of `paths` in the folder at `dir`, by {@link markOf} it: what a copy of them was taken from. */
export const marksUnder = async (
  dir: string,
  paths: readonly Bytes[]
): Promise<ReadonlyMap<Bytes, string>> => {
  const marks = new Map<Bytes, string>();
  const top = bytesOf(dir);
  const read = async (path: Bytes): Promise<void> => {
    const at = pathIn(top, path);
    const found = await statAt(at);
    if (found) {
      marks.set(path, markOf(found));
      if (found.isDirectory()) {
        await Promise.all(
          (await namesIn(at)).map((name) => read(pathIn(path, name)))
        );
      }
    }
  };
  for (const path of paths) {
    await read(path.replace(TRAILING_SLASH, ""));
  }
  return marks;
};

/** Whether two readings of the same entries saw the same. */
export const sameMarks = (
  a: ReadonlyMap<Bytes, string>,
  b: ReadonlyMap<Bytes, string>
): boolean =>
  a.size === b.size && [...a].every(([path, mark]) => b.get(path) === mark);

/** The one line of the file a linked worktree has for its `.git` (gitrepository-layout(5)). */
const GIT_FILE = /^gitdir: (.+)\n?$/u;

/** Whether the `.git` in the folder of `at` is the file that names its git directory, by its full path or from the folder (`worktree.useRelativePaths`). */
const isLink = async ({ dir, gitDir }: WorktreeAt): Promise<boolean> => {
  const path = join(dir, ".git");
  const named = (await statAt(bytesOf(path)))?.isFile()
    ? GIT_FILE.exec(await Bun.file(path).text())?.[1]
    : undefined;
  if (!named) {
    return false;
  }
  const [there, own] = await Promise.all([
    realpath(resolve(dir, named)),
    realpath(gitDir),
  ]);
  return there === own;
};

/** Everything in the worktree at `at` accounted for (module doc). A read git or the disk fails throws: the folder is not accounted for then. */
export const inventoryOf = async (
  at: WorktreeAt,
  placed: PlacedThere
): Promise<FolderInventory> => {
  const git = readGit(at);
  const top = bytesOf(at.dir);
  const gitDir = bytesOf(at.gitDir);
  // Before the rest: what is written from here on is another reading's.
  const marks = await gitMarks(gitDir);
  const head = await headOf(git);
  const [ahead, status, listed, unrested, mounts, linked] = await Promise.all([
    head.commit
      ? git(["rev-list", "--count", ...LOST_COMMITS.worktree.split(" ")])
      : undefined,
    statusOf(git),
    git(INDEX_LISTING),
    unrestedIn(gitDir, "worktree"),
    mountsIn(at.dir),
    isLink(at),
  ]);
  const index = indexOf(listed.stdout);
  const [walk, filled, filtered] = await Promise.all([
    walked(top, {
      ...placed,
      changed: status.changed,
      ignored: status.ignored,
      index,
      linked,
    }),
    filledSubmodules(top, index),
    filteredIn(at, git, index, status.changed),
  ]);
  const flagged = [...index].flatMap(([path, entry]) =>
    entry.flagged ? [path] : []
  );
  const mounted = [...new Set([...walk.mounted, ...mounts])];
  const repositories = [
    ...new Set([...walk.repositories, ...status.nested, ...filled]),
  ];
  return {
    ...head,
    ahead: Number(ahead?.stdout.trim() ?? 0),
    also: [
      ...(head.commit ? [] : [heldWords.unborn]),
      ...(await unrestedWords(gitDir, unrested)),
      ...wordsOf(flagged, heldWords.flagged),
      ...wordsOf(filtered, heldWords.filtered),
      ...wordsOf(repositories, heldWords.repositories),
      ...wordsOf(walk.unread, heldWords.unread),
      ...wordsOf(walk.special, heldWords.special),
      ...(walk.isLocked ? [heldWords.folderLocked] : []),
      ...wordsOf(walk.fixed, heldWords.locked),
      ...wordsOf(mounted, heldWords.mounted),
      ...wordsOf(walk.unlisted, heldWords.unlisted),
    ],
    apart: [
      ...[
        ...flagged,
        ...filtered,
        ...repositories,
        ...walk.unread,
        ...walk.special,
        ...walk.unlisted,
      ].map((path): Apart => ({ from: "folder", path })),
      ...unrested.map((path): Apart => ({ from: "git", path })),
    ],
    attributes: walk.attributes,
    dirty: status.changed.size,
    files: walk.files,
    folders: walk.folders,
    kept: walk.kept,
    modes: walk.modes,
    mounted,
    remade: walk.remade,
    unsavedBytes: walk.unsavedBytes,
    seen: new Map([...walk.seen, ...marks]),
  };
};

/** Whether two readings of a folder saw the same: every entry, and what each was. */
export const sameSeen = (a: FolderInventory, b: FolderInventory): boolean =>
  sameMarks(a.seen, b.seen);
