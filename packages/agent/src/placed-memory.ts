/**
 * Where a project's memory documents are placed in each of its folders, and
 * how a session working in one reads them (core fleet.ts `MemoryScope`).
 * fleet.ts writes them; the OpenCode and pi harnesses hand them to their
 * sessions, as Claude Code reads them there itself.
 */
import { dirname, join } from "node:path";
import { PLACED_MEMORY } from "@cawco/core/claude-dirs";
import { placedMemoryDir } from "@cawco/core/paths/claude";
import { listOwn, readOwn, wayInside } from "./own-tree";

/** The most a memory document is read of: past any there is. */
const DOC_MOST = 16 * 1024 * 1024;

/**
 * Where the memory documents of a project are in its folder `cwd`, by the
 * way from there; undefined where a link on the way leads out of it. A
 * commit may bring such a link, and what it leads to is no part of the
 * folder.
 */
export const placedMemoryWay = (cwd: string): string | undefined =>
  wayInside(cwd, PLACED_MEMORY);

/** What the placed document `path` in the folder `cwd` says; undefined with none, or one that is no file of the folder's own. Throws for one that can't be read. */
export const placedDoc = async (
  cwd: string,
  path: string
): Promise<string | undefined> => {
  const way = placedMemoryWay(cwd);
  const read =
    way === undefined
      ? undefined
      : await readOwn(cwd, join(way, path), DOC_MOST);
  return read?.bytes.toString("utf8");
};

/** Every markdown file in the folder `way` of `root`, `root` itself without one, by its path there, in path order; none when it is no folder. */
export const markdownUnder = async (
  root: string,
  way = "",
  prefix = ""
): Promise<string[]> => {
  const entries = await listOwn(root, join(way, prefix)).catch(() => []);
  const nested = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => markdownUnder(root, way, `${prefix}${entry.name}/`))
  );
  return [
    ...nested.flat(),
    ...entries
      .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
      .map((entry) => `${prefix}${entry.name}`),
  ].sort();
};

/**
 * The project's memory documents placed for a session working in `cwd`:
 * those of the nearest folder at or above it that holds
 * `.claude/rules/cawco/`, each by its path there and its file, in path
 * order. None when no folder above it holds any.
 */
export const placedMemoryIn = async (
  cwd: string
): Promise<{ path: string; file: string; content: string }[]> => {
  for (let dir = cwd; ; dir = dirname(dir)) {
    const way = placedMemoryWay(dir);
    const paths = way === undefined ? [] : await markdownUnder(dir, way);
    if (paths.length > 0) {
      const docs = await Promise.all(
        paths.map(async (path) => {
          const content = await placedDoc(dir, path).catch(() => undefined);
          const file = join(placedMemoryDir(dir), path);
          return content === undefined ? [] : [{ path, file, content }];
        })
      );
      return docs.flat();
    }
    if (dirname(dir) === dir) {
      return [];
    }
  }
};
