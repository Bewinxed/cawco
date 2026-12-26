/**
 * The files of a checkout's `info/` that CawCo adds lines to: `exclude`
 * (checkout-exclude.ts) and `attributes` (git/keep-both.ts), read and written
 * as the checkout's own (own-tree.ts), by each folder on the way.
 *
 * Where they are is never asked of git, whose answer follows whatever stands
 * there. Whoever asks names the folder that a workspace works in, and the
 * checkout is the nearest one from there up, as git finds it:
 *
 * - In that folder a session may write anything, so all of the way goes by
 *   own-tree.ts, and what a link leads to is no part of it.
 * - Above it no session writes, and the way goes by path. A clone of
 *   CawCo's own, in `~/.worktrees`, is its own top: nothing above it counts.
 *
 * A checkout whose `.git` is a file (a linked worktree, a submodule) has its
 * files in another folder. One in the same folder is read there. Any other is
 * taken only where it lies as git lays it, names the checkout too, and is in
 * no folder that sessions work in. Their scratch folders have no checkout of
 * CawCo's.
 */
import { lstat, realpath, stat } from "node:fs/promises";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { unlessGone } from "@cawco/core/absent";
import { workspaceScratchRoot } from "@cawco/core/paths/roots";
import type { Bytes } from "./byte-names";
import { expandHome } from "./fs";
import { isGitDir } from "./git-dir";
import { inItsFolder, NotOwn, putOwn, readOwn, takeOwn } from "./own-tree";

/** A file of a checkout's `info/`: the folder it is reached from, and the way from there. */
export interface InfoFile {
  /** Whether it is in a clone of CawCo's own: a link there is no one's but a session's, so CawCo's file takes its place. What a person made of theirs stays, and nothing is written where a link is on the way. */
  isOwn: boolean;
  path: string;
  root: string;
  /** From the top of the checkout to the folder that was asked about. */
  way: string;
}

/** The most such a file is read of. */
const INFO_MOST = 4 * 1024 * 1024;
const INFO_MODE = 0o644;

/** The folder in `root` that `path` is, or is in, by its path alone, `root` as it is written or as the disk has it; undefined for any other path. */
const folderIn = async (
  root: string,
  path: string
): Promise<string | undefined> => {
  for (const at of [root, await realpath(root).catch(() => root)]) {
    const [name = ""] = relative(at, path).split(sep);
    if (name !== "" && name !== "..") {
      return join(at, name);
    }
  }
};

/** Where the clones of CawCo's own are. */
const clonesRoot = (): string => expandHome("~/.worktrees");

/** The clone of CawCo's own that `path` is, or is in. */
const ownAt = (path: string): Promise<string | undefined> =>
  folderIn(clonesRoot(), path);

/** Whether `path` is in a session's scratch folder. */
const isScratch = async (path: string): Promise<boolean> =>
  (await folderIn(workspaceScratchRoot(), path)) !== undefined;

const textOf = async (
  root: string,
  path: string
): Promise<string | undefined> =>
  (await readOwn(root, path, INFO_MOST).catch(() => undefined))?.bytes
    .toString("utf8")
    .trim();

/** What is at `path` of the tree at `root`; undefined with nothing there. Throws a {@link NotOwn} where a link is on the way. */
const standsAt = (root: string, path: string) =>
  inItsFolder(root, path, false, (folder, entry) => folder.stat(entry)).catch(
    unlessGone(undefined)
  );

/** What git tells a repository's folder by (git-dir.ts). */
const PARTS = ["HEAD", "objects", "refs"] as const;

/** Whether the folder `path` of the tree at `root` is a repository's. */
const isRepository = async (root: string, path: string): Promise<boolean> =>
  (
    await Promise.all(PARTS.map((part) => standsAt(root, join(path, part))))
  ).every(Boolean);

const GIT_FILE = /^gitdir: (.+)$/u;
const WORKTREE = /^\s*worktree\s*=\s*(.+?)\s*$/mu;
/** Where a repository has the folders of its linked worktrees. */
const WORKTREES = "worktrees";

/** The repository whose linked worktree has its folder at `dir`, by git's layout; undefined for any other folder. */
const repositoryOf = (dir: string): string | undefined =>
  basename(dirname(dir)) === WORKTREES ? dirname(dirname(dir)) : undefined;

/** The folder with the `info/` of the checkout whose `.git` names `dir`, a folder of the tree at `root`; undefined where none is there. */
const linkedIn = async (
  root: string,
  dir: string
): Promise<string | undefined> => {
  const at = (await standsAt(root, join(dir, "commondir")))
    ? repositoryOf(dir)
    : dir;
  return at !== undefined && (await isRepository(root, at)) ? at : undefined;
};

/** Whether the folder `dir`, a real path, is one of `roots` or in one, by what each folder over it is: a disk may take one name in other letters, or be mounted at two places. */
const isUnder = async (
  dir: string,
  roots: readonly string[]
): Promise<boolean> => {
  const idAt = async (path: string): Promise<string | undefined> => {
    const found = await stat(path, { bigint: true }).catch(() => undefined);
    return found && `${found.dev}:${found.ino}`;
  };
  const ids = new Set(await Promise.all(roots.map(idAt)));
  ids.delete(undefined);
  for (let at = dir; ; at = dirname(at)) {
    if (ids.has(await idAt(at))) {
      return true;
    }
    if (dirname(at) === at) {
      return false;
    }
  }
};

/** The same of the checkout at the real path `top`, whose `.git` names a folder outside the folder `work` that a session works in: undefined where that one doesn't name the checkout, or sessions work in it. */
const linkedTo = async (
  top: string,
  named: string,
  work?: string
): Promise<string | undefined> => {
  const dir = await realpath(named).catch(() => undefined);
  const roots = [clonesRoot(), workspaceScratchRoot(), ...(work ? [work] : [])];
  if (!dir || (await isUnder(dir, roots))) {
    return;
  }
  // `top` stays as it was found: what it leads to by now is not asked.
  const isTop = async (path: string): Promise<boolean> =>
    (await realpath(path).catch(() => undefined)) === top;
  // A linked worktree's names its `.git` file, a submodule's its folder.
  const back = await textOf(dir, "gitdir");
  if (back !== undefined) {
    return (await isTop(dirname(resolve(dir, back))))
      ? repositoryOf(dir)
      : undefined;
  }
  const [, tree] = WORKTREE.exec((await textOf(dir, "config")) ?? "") ?? [];
  return tree !== undefined && (await isTop(resolve(dir, tree)))
    ? dir
    : undefined;
};

/** The folder that a `.git` file saying `text` in the folder `top` names. */
const namedBy = (top: string, text: string | undefined): string | undefined => {
  const [, named] = GIT_FILE.exec(text ?? "") ?? [];
  return named && resolve(top, named);
};

/** Where a repository has its `info/`: the folder it is reached from, and the way to the repository from there. */
interface Place {
  dir: string;
  root: string;
}

const saidOf = new Set<string>();

/** Says, once, that the `.git` of the folder `top` is a link: a session may have put it there. */
const linkSaid = (top: string): void => {
  if (!saidOf.has(top)) {
    saidOf.add(top);
    console.warn(
      `[git] ${top}/.git is a link, so CawCo adds no lines to its exclude or its attributes: git may list files of CawCo's there`
    );
  }
};

/** The checkout, or the repository, that the folder `way` of the workspace's folder `root`, a real path, is itself; undefined where it is none, "elsewhere" where it is one with its `info/` where CawCo doesn't write. */
const placeIn = async (
  root: string,
  way: string
): Promise<Place | "elsewhere" | undefined> => {
  const at = join(way, ".git");
  const dotGit = await standsAt(root, at);
  if (dotGit?.isDirectory()) {
    return (await isRepository(root, at)) ? { dir: at, root } : undefined;
  }
  if (!dotGit) {
    return (await isRepository(root, way)) ? { dir: way, root } : undefined;
  }
  const top = join(root, way);
  if (dotGit.isSymbolicLink()) {
    linkSaid(top);
    return "elsewhere";
  }
  const named = namedBy(top, await textOf(root, at));
  if (!named) {
    return "elsewhere";
  }
  const inside = relative(root, named);
  if (!(inside === ".." || inside.startsWith("../"))) {
    const dir = await linkedIn(root, inside);
    return dir === undefined ? "elsewhere" : { dir, root };
  }
  const found = await linkedTo(top, named, root);
  return found === undefined ? "elsewhere" : { dir: "", root: found };
};

/** The same of the folder `top`, a real path that no session writes in. */
const placeAbove = async (
  top: string
): Promise<Place | "elsewhere" | undefined> => {
  const at = join(top, ".git");
  const dotGit = await lstat(at).catch(unlessGone(undefined));
  if (dotGit?.isFile()) {
    const named = namedBy(top, await textOf(top, ".git"));
    const root = named && (await linkedTo(top, named));
    return root ? { dir: "", root } : "elsewhere";
  }
  // A person may have made their `.git` a link.
  return (await isGitDir(at)) ? { dir: "", root: at } : undefined;
};

/** The file `name` of the `info/` of the checkout that `path` is in, the folder `folder` of a workspace or one in it; undefined outside one. Throws a {@link NotOwn} where a link is on the way from the one to the other. */
export const infoFileOf = async (
  folder: string,
  name: "attributes" | "exclude",
  path = folder
): Promise<InfoFile | undefined> => {
  const own = await ownAt(folder);
  const from = own ?? folder;
  const names = relative(from, path).split("/").filter(Boolean);
  if (names[0] === ".." || (await isScratch(from))) {
    return;
  }
  const isOwn = own !== undefined;
  const root = await realpath(from);
  const found = (place: Place | "elsewhere", way: string) =>
    place === "elsewhere"
      ? undefined
      : {
          // A person's linked worktree among the clones has it in the person's repository.
          isOwn: isOwn && place.root === root,
          path: join(place.dir, "info", name),
          root: place.root,
          way,
        };
  for (let depth = names.length; depth >= 0; depth -= 1) {
    const place = await placeIn(root, names.slice(0, depth).join("/"));
    if (place) {
      return found(place, names.slice(depth).join("/"));
    }
  }
  for (let top = root; !isOwn && dirname(top) !== top;) {
    top = dirname(top);
    const place = await placeAbove(top);
    if (place) {
      return found(place, relative(top, join(root, ...names)));
    }
  }
};

/** Whether `error` says that a link, or a file, is on the way to `file`, one of a clone of CawCo's own. */
const isInTheWay = (file: InfoFile, error: unknown): boolean =>
  file.isOwn && error instanceof NotOwn && error.why === "link";

/** What `file` says, one character for each byte of it; empty with none. Throws a {@link NotOwn} where it is no file of a person's checkout. */
export const infoText = async (file: InfoFile): Promise<Bytes> => {
  try {
    const read = await readOwn(file.root, file.path, INFO_MOST);
    return read?.bytes.toString("latin1") ?? "";
  } catch (error) {
    if (isInTheWay(file, error)) {
      return "";
    }
    throw error;
  }
};

/** `act`, which goes into the `info/` of `file`, once more without the link that is in its way in a clone of CawCo's own. */
const inInfo = async (
  file: InfoFile,
  act: () => Promise<void>
): Promise<void> => {
  try {
    await act();
  } catch (error) {
    if (!isInTheWay(file, error)) {
      throw error;
    }
    await takeOwn(file.root, dirname(file.path));
    await act();
  }
};

/** `file` saying `text` ({@link infoText}). Throws a {@link NotOwn} where a link is on the way to it in a person's checkout. */
export const writeInfo = (file: InfoFile, text: Bytes): Promise<void> =>
  inInfo(file, () =>
    putOwn(file.root, file.path, {
      bytes: Buffer.from(text, "latin1"),
      mode: INFO_MODE,
    })
  );

/** The folder that `file` is in, made where it isn't there: a clone of a template that has none has none. */
export const infoFolder = async (file: InfoFile): Promise<string> => {
  await inInfo(file, () =>
    inItsFolder(file.root, file.path, true, () => Promise.resolve())
  );
  return dirname(join(file.root, file.path));
};
