/**
 * Files cawco writes into a checkout that are not the project's: kept out of
 * git's status through the checkout's own `info/exclude` (git-info.ts).
 */

import { basename, dirname, join } from "node:path";
import { runCaptured } from "@cawco/core/run-captured";
import { SAFE_GIT_ENV, SAFE_GIT_FLAGS } from "@cawco/core/safe-git";
import { type Bytes, bytesOf } from "./byte-names";
import { type InfoFile, infoFileOf, infoText, writeInfo } from "./git-info";
import { NotOwn } from "./own-tree";
import { resolveBin, toolEnv } from "./tools";

/** One git query in `cwd`, its trimmed stdout; undefined when git fails (not a checkout, no git). */
export const gitIn = async (
  cwd: string,
  args: readonly string[]
): Promise<string | undefined> => {
  const git = resolveBin("git");
  if (!git) {
    return;
  }
  try {
    const ran = await runCaptured(
      [git, ...SAFE_GIT_FLAGS, "-C", cwd, ...args],
      {
        env: { ...toolEnv(), ...SAFE_GIT_ENV },
      }
    );
    return ran.code === 0 ? ran.stdout.trim() : undefined;
  } catch {
    // No git to run, or it could not start: not a checkout cawco can tell.
    return undefined;
  }
};

/** Where CawCo's own lines in a clone's `info/exclude` begin and end: it rewrites what lies between. */
const BLOCK_START =
  "# cawco: the stand-ins it made for the workspace's denied paths";
const BLOCK_END = "# cawco: end of stand-ins";

/** A clone's own `info/exclude`. */
const excludeOf = async (clone: string): Promise<InfoFile> => {
  const exclude = await infoFileOf(clone, "exclude");
  if (!exclude) {
    throw new Error(`${clone} has no git dir to keep its stand-ins out of`);
  }
  return exclude;
};

/** The lines of an `info/exclude` outside CawCo's block. */
const outsideBlock = (text: Bytes): string[] => {
  const rest: string[] = [];
  let inside = false;
  for (const line of text.split("\n")) {
    if (line === BLOCK_START) {
      inside = true;
    } else if (line === BLOCK_END) {
      inside = false;
    } else if (!inside) {
      rest.push(line);
    }
  }
  return rest;
};

/** What `exclude`, the checkout `dir`'s, says; undefined, and said in the log, where it is a person's that nothing can be added to: theirs to keep where they like, and only the status noise remains. */
const textIn = async (
  exclude: InfoFile,
  dir: string
): Promise<Bytes | undefined> => {
  try {
    return await infoText(exclude);
  } catch (error) {
    if (!(error instanceof NotOwn) || exclude.isOwn) {
      throw error;
    }
    console.warn(
      `[exclude] ${dir}: git may list files of CawCo's there: its info/exclude can't be added to: ${error.reason}`
    );
  }
};

/**
 * CawCo's block in a clone's `info/exclude`, written whole: one anchored line
 * for each of `paths` (relative to the clone), the stand-ins it made there,
 * so git never sees them and nothing else is hidden. Every line outside the
 * block is someone else's and stays as it is. Written only when that changes
 * it.
 */
export const excludeStandIns = async (
  clone: string,
  paths: readonly string[]
): Promise<void> => {
  const exclude = await excludeOf(clone);
  const before = await textIn(exclude, clone);
  if (before === undefined) {
    return;
  }
  const kept = outsideBlock(before);
  while (kept.length > 0 && kept.at(-1) === "") {
    kept.pop();
  }
  const block =
    paths.length > 0
      ? [
          BLOCK_START,
          ...[...new Set(paths)].map((path) => bytesOf(`/${path}`)),
          BLOCK_END,
        ]
      : [];
  const lines = [...kept, ...block];
  const after = lines.length > 0 ? `${lines.join("\n")}\n` : "";
  if (after === before) {
    return;
  }
  await writeInfo(exclude, after);
};

/**
 * The lines of `text`, the `info/exclude` a clone had before it was put
 * away, added to the one cut again at `clone`, but for CawCo's block, which
 * its boundary writes as it starts ({@link excludeStandIns}).
 */
export const mergeExclude = async (
  clone: string,
  text: Bytes
): Promise<void> => {
  const exclude = await excludeOf(clone);
  const now = await textIn(exclude, clone);
  if (now === undefined) {
    return;
  }
  const has = new Set(now.split("\n"));
  const lacked = outsideBlock(text).filter((line) => line && !has.has(line));
  if (lacked.length > 0) {
    const lead = now === "" || now.endsWith("\n") ? "" : "\n";
    await writeInfo(exclude, `${now}${lead}${lacked.join("\n")}\n`);
  }
};

/** `lines` in the `info/exclude` of the checkout `dir` lies in, each once, after what it says. */
export const excludeLines = async (
  dir: string,
  lines: readonly string[]
): Promise<void> => {
  const exclude = await infoFileOf(dir, "exclude");
  if (!exclude) {
    // No repository, or one whose info/ is not CawCo's to write in.
    return;
  }
  const now = await textIn(exclude, dir);
  if (now === undefined) {
    return;
  }
  const has = new Set(now.split("\n").map((line) => line.trim()));
  const lacked = lines.map(bytesOf).filter((line) => !has.has(line));
  if (lacked.length > 0) {
    const lead = now === "" || now.endsWith("\n") ? "" : "\n";
    await writeInfo(exclude, `${now}${lead}${lacked.join("\n")}\n`);
  }
};

/** Those of the lines `isOne` tells in the `info/exclude` of the checkout at `path`; none outside one. */
export const excludedIn = async (
  path: string,
  isOne: RegExp
): Promise<string[]> => {
  const exclude = await infoFileOf(path, "exclude");
  return exclude
    ? (await infoText(exclude)).split("\n").filter((line) => isOne.test(line))
    : [];
};

/** `lines` gone from the `info/exclude` of the checkout at `path`. */
export const dropExcluded = async (
  path: string,
  lines: readonly string[]
): Promise<void> => {
  const exclude = await excludeOf(path);
  const now = (await infoText(exclude)).split("\n");
  await writeInfo(
    exclude,
    now.filter((line) => !lines.includes(line)).join("\n")
  );
};

/**
 * Keeps a file cawco wrote into a workspace's folder, or below it, out of its
 * checkout's status (a project hook's `.claude/settings.json`): one line
 * in that checkout's `.git/info/exclude` (the common one for a linked
 * worktree), added once. Without it the file is untracked work, and the
 * hub's landing refuses a delegate workspace that carries any. A directory
 * that is not a git checkout is left as it is; a tracked file is the
 * project's own and stays tracked.
 */
export const excludeFromCheckout = async (
  folder: string,
  path: string
): Promise<void> => {
  try {
    const exclude = await infoFileOf(folder, "exclude", dirname(path));
    if (!exclude) {
      return;
    }
    // The path itself is never resolved: a placed skill is a link into its
    // tree store (tree-swap.ts), and the link is what git lists.
    const line = bytesOf(`/${join(exclude.way, basename(path))}`);
    const current = await infoText(exclude);
    if (current.split("\n").some((each) => each.trim() === line)) {
      return;
    }
    const lead = current === "" || current.endsWith("\n") ? "" : "\n";
    await writeInfo(exclude, `${current}${lead}${line}\n`);
  } catch {
    // The hook is registered either way; only the status noise remains.
  }
};
