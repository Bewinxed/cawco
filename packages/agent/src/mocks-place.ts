/**
 * A project's story files (core ui-mocks.ts) put in place in a checkout that
 * no workspace holds (core `CONTROL_MOCKS_PLACE`): each reaches the
 * checkout's own entry by each name on the way (own-tree.ts), since work is
 * landed there that nobody read yet. Whatever the hub names, only story
 * files are written or taken out (core ui-mocks-record.ts `isStoryPath`),
 * and none where a sandbox may write nothing (core `cloneDenies`). In a
 * workspace a command in its boundary does the same (hub ui-mocks.ts
 * `placing`).
 */
import { mkdtemp, readdir, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { cloneDenies } from "@cawco/core/clone-denies";
import type { ControlArgs } from "@cawco/core/control-table";
import { makeFolder } from "@cawco/core/folders";
import { cawcoDataDir } from "@cawco/core/paths/roots";
import { runCaptured } from "@cawco/core/run-captured";
import { SAFE_GIT_SHELL } from "@cawco/core/safe-git";
import { hostEnvironment } from "@cawco/core/session-env";
import {
  gitNameOf,
  isStoryPath,
  UI_MOCKS_EXCLUDED,
  UI_MOCKS_SEARCHED,
} from "@cawco/core/ui-mocks-record";
import { uiMocksWords } from "@cawco/core/words/ui-mocks";
import type {
  CONTROL_MOCKS_PLACE,
  MocksGiven,
} from "@cawco/core/workspace/controls";
import { excludeLines } from "./checkout-exclude";
import { folded } from "./kept-out";
import { makeOwn, NotOwn, putOwn, readOwn, removeOwn } from "./own-tree";
import { removeTree } from "./remove-tree";

/** What `line` printed, run in the checkout at `top` with `input`, its git the safe one. */
const printed = async (
  top: string,
  line: string,
  input?: string
): Promise<string> => {
  const { code, stderr, stdout } = await runCaptured(
    ["sh", "-c", `${SAFE_GIT_SHELL}${line}`],
    { cwd: top, env: hostEnvironment(), input }
  );
  if (code !== 0) {
    throw new Error(stderr.trim() || `exit ${code}`);
  }
  return stdout;
};

/** The first of `paths` that is no story file's in the checkout at `top`, by the letters alone, as a Mac's disk has them. */
const oddIn = (top: string, paths: readonly string[]): string | undefined => {
  const denied = cloneDenies(top).map(({ path }) =>
    folded(relative(top, path))
  );
  return paths.find((path) => {
    const at = folded(path);
    return !(
      isStoryPath(path) &&
      denied.every((one) => at !== one && !at.startsWith(`${one}/`))
    );
  });
};

/** What the folders of {@link stored} are called, before what sets each apart. */
const COMING = "story-files-";

/** Those that an agent before this one was ended with gone, once in its life. */
let cleared: Promise<void> | undefined;
const leftCleared = async (): Promise<void> => {
  for (const name of await readdir(cawcoDataDir())) {
    if (name.startsWith(COMING)) {
      await removeTree(join(cawcoDataDir(), name));
    }
  }
};

/** `contents` in the store of the checkout's repository, as git keeps a file, by the name the record has for each: what a diff of a later change reads as its other side (folder-changes.ts). By way of a folder no session reaches. */
const stored = async (
  top: string,
  contents: readonly Buffer[]
): Promise<void> => {
  if (contents.length === 0) {
    return;
  }
  await makeFolder(cawcoDataDir());
  cleared ??= leftCleared();
  await cleared;
  const own = await mkdtemp(join(cawcoDataDir(), COMING));
  try {
    const paths = contents.map((_, at) => join(own, String(at)));
    for (const [at, path] of paths.entries()) {
      await writeFile(path, contents[at] ?? "");
    }
    await printed(
      top,
      "git hash-object -w --no-filters --stdin-paths >/dev/null",
      paths.map((path) => `${path}\n`).join("")
    );
  } finally {
    await removeTree(own);
  }
};

/** Whether the checkout at `top` has at `path` what git names `was`, null for nothing. A link there, or on the way, is told as one is written. */
const isStill = async (
  top: string,
  path: string,
  was: string | null
): Promise<boolean> => {
  const now = await readOwn(top, path, LARGEST);
  return was === null ? !now : !!now && gitNameOf(now.bytes, was) === was;
};

/** The largest file that is read to tell whether it is still what the hub read: far past any story file. */
const LARGEST = 64 * 1024 * 1024;

const placed = async (
  top: string,
  { files, given, gone }: MocksGiven
): Promise<void> => {
  const odd = oddIn(
    top,
    [...files, ...gone].map(({ path }) => path)
  );
  if (odd !== undefined) {
    throw new Error(uiMocksWords.notStory(odd));
  }
  for (const { path, was } of [...files, ...gone]) {
    if (was !== undefined && !(await isStill(top, path, was))) {
      throw new Error(uiMocksWords.moved(top));
    }
  }
  await excludeLines(top, UI_MOCKS_EXCLUDED);
  await makeOwn(top, ".rgignore", {
    bytes: Buffer.from(UI_MOCKS_SEARCHED),
    mode: 0o644,
  }).catch((error: unknown) => {
    // Theirs, whatever it is.
    if (!(error instanceof NotOwn && error.why === "stands")) {
      throw error;
    }
  });
  const contents: Buffer[] = [];
  for (const { content, path } of files) {
    const bytes = Buffer.from(content, "base64");
    await putOwn(top, path, { bytes, mode: 0o644 });
    contents.push(bytes);
  }
  for (const { path } of gone) {
    await removeOwn(top, path);
  }
  await stored(top, [
    ...contents,
    ...given.map((content) => Buffer.from(content, "base64")),
  ]);
};

/** {@link CONTROL_MOCKS_PLACE}: `given` put in place in the checkout at `top`. Nothing is done where a path of it is no story file's, or where a file of the checkout's is another since the hub read it. */
export const placeMocks = async (
  ...[top, given]: ControlArgs<typeof CONTROL_MOCKS_PLACE>
): Promise<void> => {
  try {
    await placed(top, given);
  } catch (error) {
    throw new Error(
      uiMocksWords.unplaced(
        top,
        error instanceof Error ? error.message : String(error)
      ),
      { cause: error }
    );
  }
};
