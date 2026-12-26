/**
 * A tree CawCo writes where a running session reads it (a fleet skill, a
 * vendored plugin), replaced with one rename, and judged by the files the
 * fleet carried for it.
 *
 * The path a session reads, `<dir>/<name>`, is a relative link into the tree
 * store beside the dir (core claude-dirs.ts `TREE_STORE_DIR`). A new version is
 * written whole as a fresh tree in the store, a new link to it is made beside
 * the old one, and the new link is renamed over the old: the path names the
 * old tree or the new one at every instant, never a missing or half-written
 * one. Then this name's other trees go. On 2026-10-16 every Bash call in a
 * Claude Code session intermittently failed its PostToolUse hook with
 * `python3: can't open file '…/plugins/axiom/hooks/posttool-bash-hints.py'`
 * while the agent removed the plugin's folder and wrote it back file by file.
 *
 * Claude Code runs a directory marketplace's plugin from the link's own path
 * (`CLAUDE_PLUGIN_ROOT` is `<marketplace>/plugins/<name>`, the link, not its
 * target), and Claude Code, OpenCode and pi all follow a linked skill folder.
 *
 * Every tree carries the list of the files the fleet sent ({@link CARRIED}).
 * Its hash ({@link heldHash}) covers exactly those, so a file the tree's own
 * code made (`__pycache__`) or a person added (a `notes.md`) is no change to
 * it, and the next version takes such files along ({@link placeTree}).
 */
import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { NAME_BYTES } from "@cawco/core/beside-name";
import { hashFiles } from "@cawco/core/file-hash";
import type { SkillFile } from "@cawco/core/fleet";
import { makeFolder } from "@cawco/core/folders";
import { treeStoreOf } from "@cawco/core/paths/claude";
import { shortId } from "@cawco/core/short-id";
import { z } from "zod";
import {
  clearOwn,
  inItsFolder,
  isNoFile,
  listOwn,
  moveOwn,
  pathInside,
  putOwn,
  readOwn,
  withEntry,
} from "./own-tree";

/**
 * Where a tree is read: the way `<dir>/<name>` to it from the folder `root`,
 * which has the tree's store in it too. In a workspace's folder a session
 * may write beside it, so every step goes from `root` by each folder on the
 * way (own-tree.ts), and what leads out of `root` is no tree of CawCo's.
 */
export interface TreePath {
  root: string;
  way: string;
}

/** The tree at `path` in a folder of CawCo's own. */
export const ownTreePath = (path: string): TreePath => {
  const root = dirname(dirname(path));
  return { root, way: relative(root, path) };
};

/**
 * The paths of the files the fleet carried for a tree, as a JSON list in the
 * tree, written with it. Not one of those files, and a name no carried file
 * may take.
 */
export const CARRIED = ".cawco-carried.json";

/**
 * What a copy on this disk that can't be read hashes to: no copy the fleet
 * or CawCo wrote, so it reads as changed here, and is never taken for one
 * that is gone.
 */
export const UNREAD = "unread";

const ID = /^[0-9a-f]{8}$/u;
/** How long what follows a name in its trees' names is: `-` and the id. */
const ID_ROOM = 9;

/** What `name`'s trees are called in its store before their id: `name`, or its hash where that leaves no room for one. */
const stemOf = (name: string): string =>
  Buffer.byteLength(name) + ID_ROOM <= NAME_BYTES
    ? name
    : createHash("sha256").update(name).digest("hex");

/** A tree of `name` in its store: {@link stemOf} it and eight hex digits. */
const treeName = (name: string): string =>
  `${stemOf(name)}-${shortId(randomUUID())}`;

const isTreeOf = (name: string, entry: string): boolean => {
  const stem = `${stemOf(name)}-`;
  return entry.startsWith(stem) && ID.test(entry.slice(stem.length));
};

/** A path a tree's file may take: inside it, never out of it. */
const isInside = (path: string): boolean =>
  path !== "" && !path.startsWith("/") && !path.split("/").includes("..");

/** The most a file of a tree is read of: past any the fleet carries. */
const FILE_MOST = 256 * 1024 * 1024;

/** The folder that `at` names, by its way in the root, past its link; undefined where none is, or one outside. */
const treeOf = ({ root, way }: TreePath): string | undefined =>
  pathInside(root, way);

/** What the carried list of the tree in the folder `tree` of `root` names; undefined for a tree that keeps none. */
const listIn = async (
  root: string,
  tree: string
): Promise<string[] | undefined> => {
  const read = await readOwn(root, join(tree, CARRIED), FILE_MOST).catch(
    () => undefined
  );
  try {
    const listed: unknown = JSON.parse(read?.bytes.toString("utf8") ?? "");
    const paths = z.array(z.string()).safeParse(listed);
    return paths.success ? paths.data : undefined;
  } catch {
    // None there, or one that isn't CawCo's.
    return undefined;
  }
};

/** What a tree's carried list names; undefined for a tree that keeps none. */
export const carriedList = async (
  at: TreePath
): Promise<string[] | undefined> => {
  const tree = treeOf(at);
  return tree === undefined ? undefined : await listIn(at.root, tree);
};

/** Every file and link in the folder `path` of `root`, relative to it. */
const entriesUnder = async (
  root: string,
  path: string,
  prefix = ""
): Promise<string[]> => {
  const entries = await listOwn(root, path).catch(() => []);
  const paths: string[] = [];
  for (const entry of entries) {
    const inner = `${prefix}${entry.name}`;
    if (entry.isDirectory()) {
      paths.push(
        ...(await entriesUnder(root, join(path, entry.name), `${inner}/`))
      );
    } else if (entry.isFile() || entry.isSymbolicLink()) {
      paths.push(inner);
    }
  }
  return paths;
};

/** The carried file `each` of the tree in the folder `tree` of `root`, as {@link heldHash} counts it; undefined for one that can't be read. */
const heldFile = async (
  root: string,
  tree: string,
  each: string
): Promise<SkillFile | undefined> => {
  const missing = {
    path: `${each}\0missing`,
    contentBase64: "",
    executable: false,
  };
  const file = isInside(each) ? pathInside(root, join(tree, each)) : undefined;
  if (file === undefined) {
    return missing;
  }
  try {
    const read = await readOwn(root, file, FILE_MOST);
    return read
      ? {
          path: each,
          contentBase64: read.bytes.toString("base64"),
          // biome-ignore lint/suspicious/noBitwiseOperators: the execute bits of a stat mode are a mask, and the mask is the question
          executable: (read.mode & 0o111) !== 0,
        }
      : missing;
  } catch (error) {
    return isNoFile(error) ? missing : undefined;
  }
};

/**
 * The hash of the tree at `at` as it is on disk, in the hub's `hashFiles`,
 * over exactly the files the fleet carried for it: its {@link CARRIED} list.
 * A tree written before trees kept one is read over `known`, the files the
 * fleet carries for it now, when the caller has them, and otherwise over
 * every file in it, as every tree was read before (so an edit made then still
 * reads as one). A carried file that is missing counts in it as missing,
 * never equal to the fleet's; one that can't be read makes the whole tree
 * {@link UNREAD}, and so does a link that leads out of the root. Undefined
 * when nothing is there.
 */
export const heldHash = async (
  at: TreePath,
  known?: readonly string[]
): Promise<string | undefined> => {
  const { root } = at;
  const tree = treeOf(at);
  if (tree === undefined) {
    return existsSync(join(root, at.way)) ? UNREAD : undefined;
  }
  const list =
    (await listIn(root, tree)) ?? known ?? (await entriesUnder(root, tree));
  if (list.length === 0) {
    return undefined;
  }
  const files: SkillFile[] = [];
  for (const each of list) {
    const file = await heldFile(root, tree, each);
    if (!file) {
      return UNREAD;
    }
    files.push(file);
  }
  return hashFiles(files);
};

const FILE_MODE = 0o644;
const PROGRAM_MODE = 0o755;

/** When the file `path` of `root` was last changed, in whole seconds; undefined with none. */
const secondOf = async (
  root: string,
  path: string
): Promise<number | undefined> => {
  const found = await inItsFolder(root, path, false, (folder, entry) =>
    folder.stat(entry)
  ).catch(() => undefined);
  return found && Math.floor(Number(found.mtimeMs) / 1000);
};

/**
 * One file into the new tree `tree` of `root`, executable when its source
 * was. Every write is a fresh file in a fresh tree, so a bit that flipped
 * off in the source lands off here too.
 *
 * It gets a whole second of modification time other than the one the file
 * has in `replaced`, the folder of the tree it replaces. What was built from
 * the old file and is taken along (a `.pyc`, which Python takes as current
 * while its source's whole-second mtime and size match) is then built again:
 * on 2026-10-16 a module changed from v3 to v4 within one second, at one
 * size, and the hook went on printing v3.
 */
const writeTreeFile = async (
  root: string,
  { replaced, tree }: { replaced: string | undefined; tree: string },
  file: SkillFile
): Promise<void> => {
  const second =
    replaced === undefined
      ? undefined
      : await secondOf(root, join(replaced, file.path));
  await putOwn(root, join(tree, file.path), {
    bytes: Buffer.from(file.contentBase64, "base64"),
    dress: async (made) => {
      const { mtimeMs } = await made.stat();
      if (Math.floor(mtimeMs / 1000) === second) {
        await made.utimes(new Date(), second + 1);
      }
    },
    isFlushed: true,
    mode: file.executable ? PROGRAM_MODE : FILE_MODE,
  });
};

/** The file or link `from` of `root` as `to` in the new tree, as it is. */
const carryOver = (root: string, from: string, to: string): Promise<void> =>
  withEntry(root, from, (made) =>
    putOwn(
      root,
      to,
      "link" in made
        ? { link: made.link }
        : { bytes: made.bytes, mode: made.mode % 0o1000 }
    )
  );

/** Takes away every tree of `name` in the folder `store` of `root` but `keep`. */
const dropTrees = async (
  root: string,
  store: string,
  name: string,
  keep?: string
): Promise<void> => {
  const entries = await listOwn(root, store).catch(() => []);
  await Promise.all(
    entries
      .filter((entry) => entry.name !== keep && isTreeOf(name, entry.name))
      .map((entry) => clearOwn(root, join(store, entry.name)))
  );
};

/**
 * `files` as the tree at `at` (`<dir>/<name>`), with their {@link CARRIED}
 * list, swapped in with one rename (module doc).
 *
 * What the current tree holds that the fleet did not carry (neither in its
 * list nor in `files`: a `__pycache__`, a note someone added) is taken into
 * the new tree as it is, so an update loses nothing of anyone's. A file the
 * last version carried and this one does not goes. A tree written before
 * trees kept a list is read with `known` as its list (the files the fleet
 * carries for it now); with neither, nothing of it is taken along. A plain
 * folder at `at`, from before trees were swapped, is moved into the store
 * first and goes with the old trees.
 */
export const placeTree = async (
  at: TreePath,
  files: readonly SkillFile[],
  known?: readonly string[]
): Promise<void> => {
  const reserved = files.find((file) => file.path === CARRIED);
  if (reserved) {
    throw new Error(`unsafe path ${reserved.path}`);
  }
  const { root, way } = at;
  const dir = dirname(way);
  const name = basename(way);
  const store = treeStoreOf(dir);
  const tree = join(store, treeName(name));
  await makeFolder(root);
  const replaced = treeOf(at);
  try {
    for (const file of files) {
      await writeTreeFile(root, { replaced, tree }, file);
    }
    const before =
      replaced === undefined
        ? undefined
        : ((await listIn(root, replaced)) ?? known);
    if (replaced !== undefined && before) {
      const fleet = new Set([...before, ...files.map((file) => file.path)]);
      // The folders the new files lie in, which no file taken along may be.
      const folders = new Set(
        files.flatMap((file) =>
          file.path
            .split("/")
            .slice(0, -1)
            .map((_, depth, parts) => parts.slice(0, depth + 1).join("/"))
        )
      );
      // A carried file's path holds a file, so nothing may go beneath it.
      const under = (each: string) =>
        each
          .split("/")
          .some((_, depth, parts) =>
            fleet.has(parts.slice(0, depth + 1).join("/"))
          );
      for (const each of await entriesUnder(root, replaced)) {
        if (each !== CARRIED && !under(each) && !folders.has(each)) {
          await carryOver(root, join(replaced, each), join(tree, each));
        }
      }
    }
    await putOwn(root, join(tree, CARRIED), {
      bytes: Buffer.from(`${JSON.stringify(files.map((file) => file.path))}\n`),
      isFlushed: true,
      mode: FILE_MODE,
    });
    const current = await inItsFolder(root, way, true, (folder, entry) =>
      folder.stat(entry)
    );
    if (current?.isDirectory()) {
      await moveOwn(root, way, join(store, treeName(name)));
    }
    await putOwn(root, way, { link: relative(dir, tree) });
  } catch (error) {
    // What went wrong first is what is said.
    await clearOwn(root, tree).catch(() => undefined);
    throw error;
  }
  await dropTrees(root, store, name, basename(tree));
};

/** The tree at `at` taken away: its link (or a plain folder) and its trees. */
export const removeTree = async ({ root, way }: TreePath): Promise<void> => {
  await clearOwn(root, way);
  await dropTrees(root, treeStoreOf(dirname(way)), basename(way));
};

/** The folder of the tree that the link at `at` leads to; undefined for anything but a link. */
const linkedTree = async (at: TreePath): Promise<string | undefined> => {
  const found = await inItsFolder(at.root, at.way, false, (folder, entry) =>
    folder.stat(entry)
  ).catch(() => undefined);
  return found?.isSymbolicLink() ? treeOf(at) : undefined;
};

/** Python's own name for the bytecode of `<stem>.py`: `<stem>.<tag>.pyc`, or `.opt-N.pyc` (PEP 3147, PEP 488). */
const BYTECODE = /^([^.]+)\.[^.]+(?:\.opt-\d+)?\.pyc$/u;

/**
 * The bytecode Python made in the folder `tree` of `root` of the files the fleet carried in it:
 * each `<dir>/__pycache__/<stem>.<tag>.pyc` (or `.opt-N.pyc`) whose
 * `<dir>/<stem>.py` is in `carried`, by its path in the tree. Made by
 * running the fleet's own code, so as much CawCo's as the source it was
 * built from. A `.pyc` of no carried source, and any other file, is not.
 */
const carriedBytecode = async (
  root: string,
  tree: string,
  carried: readonly string[]
): Promise<string[]> => {
  const stems = new Map<string, Set<string>>();
  for (const path of carried) {
    if (path.endsWith(".py")) {
      const at = path.lastIndexOf("/");
      const cache = at < 0 ? "__pycache__" : `${path.slice(0, at)}/__pycache__`;
      stems.set(
        cache,
        (stems.get(cache) ?? new Set()).add(path.slice(at + 1, -".py".length))
      );
    }
  }
  const made: string[] = [];
  for (const [cache, sources] of stems) {
    const entries = await listOwn(root, join(tree, cache)).catch(() => []);
    for (const entry of entries) {
      const stem = BYTECODE.exec(entry.name)?.[1];
      if (entry.isFile() && stem !== undefined && sources.has(stem)) {
        made.push(`${cache}/${entry.name}`);
      }
    }
  }
  return made;
};

/**
 * Everything of the fleet's in the tree the link at `at` leads to, by full
 * path: the files it carried, their list, and the bytecode Python made of
 * the carried sources ({@link carriedBytecode}). Nothing for what is no
 * link.
 */
export const fleetFilesIn = async (at: TreePath): Promise<string[]> => {
  const tree = await linkedTree(at);
  if (tree === undefined) {
    return [];
  }
  const { root } = at;
  const carried = (await listIn(root, tree)) ?? [];
  return [
    CARRIED,
    ...carried,
    ...(await carriedBytecode(root, tree, carried)),
  ].map((each) => join(root, tree, each));
};
