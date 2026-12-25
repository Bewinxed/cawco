/**
 * Files cawco writes into a checkout that are not the project's: kept out of
 * git's status through the checkout's own `info/exclude`.
 */

import { lstat, realpath } from "node:fs/promises";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative as relativePath,
} from "node:path";
import { gitPathOf, TOP_ASKED } from "@cawco/core/git-paths";
import { runCaptured } from "@cawco/core/run-captured";
import { SAFE_GIT_ENV, SAFE_GIT_FLAGS } from "@cawco/core/safe-git";
import { writeStateFile } from "@cawco/core/state-file";
import { UI_MOCKS_DIR } from "@cawco/core/ui-mocks";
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

/**
 * The `info/exclude` of the checkout `dir` lies in, by its absolute path (the
 * common one for a linked worktree); undefined outside a checkout.
 */
export const infoExcludeOf = (dir: string): Promise<string | undefined> =>
  gitIn(dir, [
    "rev-parse",
    "--path-format=absolute",
    "--git-path",
    "info/exclude",
  ]);

/** A clone's own `info/exclude`, by its absolute path. */
const excludeFileOf = async (clone: string): Promise<string> => {
  const exclude = await infoExcludeOf(clone);
  if (!exclude) {
    throw new Error(`${clone} has no git dir to keep its stand-ins out of`);
  }
  return exclude;
};

/** The lines of an `info/exclude` outside CawCo's block. */
const outsideBlock = (text: string): string[] => {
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
  const exclude = await excludeFileOf(clone);
  const before = await Bun.file(exclude)
    .text()
    .catch(() => "");
  const kept = outsideBlock(before);
  while (kept.length > 0 && kept.at(-1) === "") {
    kept.pop();
  }
  const block =
    paths.length > 0
      ? [
          BLOCK_START,
          ...[...new Set(paths)].map((path) => `/${path}`),
          BLOCK_END,
        ]
      : [];
  const lines = [...kept, ...block];
  const after = lines.length > 0 ? `${lines.join("\n")}\n` : "";
  if (after === before) {
    return;
  }
  await writeStateFile(exclude, after);
};

/**
 * The lines of `text`, the `info/exclude` a clone had before it was put
 * away, added to the one cut again at `clone`, but for CawCo's block, which
 * its boundary writes as it starts ({@link excludeStandIns}).
 */
export const mergeExclude = async (
  clone: string,
  text: string
): Promise<void> => {
  const exclude = await excludeFileOf(clone);
  const now = await Bun.file(exclude)
    .text()
    .catch(() => "");
  const has = new Set(now.split("\n"));
  const lacked = outsideBlock(text).filter((line) => line && !has.has(line));
  if (lacked.length > 0) {
    const lead = now === "" || now.endsWith("\n") ? "" : "\n";
    await writeStateFile(exclude, `${now}${lead}${lacked.join("\n")}\n`);
  }
};

/** What git passes over in a checkout with mock files: every toolchain root's folder of them, and the file {@link SEARCHED} is written in. */
const MOCK_LINES = [`**/${UI_MOCKS_DIR}/`, "/.rgignore"];

/** The first line of a `.rgignore` CawCo wrote. */
const SEARCHED_BY =
  "# CawCo: a search finds the mock files, which git passes over.";

/**
 * What a search in the checkout reads: ripgrep, which the harnesses' search
 * tools run, skips what git ignores and every hidden folder, and takes its
 * own `.rgignore` over both. Of `.cawco`, the mock files alone come back.
 */
const SEARCHED = `${SEARCHED_BY}\n!.cawco/\n**/.cawco/*\n!**/${UI_MOCKS_DIR}/\n`;

/**
 * The checkout at `top` made ready for mock files (core ui-mocks.ts): git
 * passes them over, whatever the project's own `.gitignore` says of
 * `.cawco`, and a search finds them ({@link SEARCHED}). A `.rgignore` of the
 * project's or its author's own is left as it is.
 */
export const excludeUiMocks = async (top: string): Promise<void> => {
  const exclude = await excludeFileOf(top);
  const current = await Bun.file(exclude)
    .text()
    .catch(() => "");
  const has = new Set(current.split("\n"));
  const lacked = MOCK_LINES.filter((line) => !has.has(line));
  if (lacked.length > 0) {
    const lead = current === "" || current.endsWith("\n") ? "" : "\n";
    await writeStateFile(exclude, `${current}${lead}${lacked.join("\n")}\n`);
  }
  const file = join(top, ".rgignore");
  const there = await lstat(file).catch(() => undefined);
  if (
    there &&
    !(there.isFile() && (await Bun.file(file).text()).startsWith(SEARCHED_BY))
  ) {
    return;
  }
  if (!(there && (await Bun.file(file).text()) === SEARCHED)) {
    await writeStateFile(file, SEARCHED);
  }
};

/**
 * Keeps a file cawco wrote into a checkout out of its status (a project
 * hook's `.claude/settings.json`): one line
 * in that checkout's `.git/info/exclude` (the common one for a linked
 * worktree), added once. Without it the file is untracked work, and the
 * hub's landing refuses a delegate workspace that carries any. A directory
 * that is not a git checkout is left as it is; a tracked file is the
 * project's own and stays tracked.
 */
export const excludeFromCheckout = async (path: string): Promise<void> => {
  const cwd = dirname(path);
  const [said, exclude] = await Promise.all([
    gitIn(cwd, TOP_ASKED),
    infoExcludeOf(cwd),
  ]);
  const top = said && gitPathOf(said);
  if (!(top && exclude)) {
    return;
  }
  // The path itself is never resolved: a placed skill is a link into its
  // tree store (tree-swap.ts), and the link is what git lists.
  const inside = relativePath(
    await realpath(top),
    join(await realpath(cwd).catch(() => cwd), basename(path))
  );
  if (!inside || inside.startsWith("..") || isAbsolute(inside)) {
    return;
  }
  const line = `/${inside}`;
  const current = await Bun.file(exclude)
    .text()
    .catch(() => "");
  if (current.split("\n").some((each) => each.trim() === line)) {
    return;
  }
  try {
    const lead = current === "" || current.endsWith("\n") ? "" : "\n";
    await writeStateFile(exclude, `${current}${lead}${line}\n`);
  } catch {
    // The hook is registered either way; only the status noise remains.
  }
};
