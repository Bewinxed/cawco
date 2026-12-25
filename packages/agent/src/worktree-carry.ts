/**
 * The two ways the work of a session's own folder (own-folders.ts), a linked
 * worktree of the person's repository, is taken along: a carry (carry.ts) of
 * one cleared while it held work, laid in the folder cut again of it, and
 * the uncommitted changes of a checkout just copied here laid on a folder
 * cut from it. git runs on this host, where the
 * folder's session ran, once no session runs in it.
 */

import { cp, lstat, rename, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { unlessGone } from "@cawco/core/absent";
import { makeFolder } from "@cawco/core/folders";
import { workspaceCarriesDir } from "@cawco/core/paths/workspace";
import { runCaptured } from "@cawco/core/run-captured";
import {
  SAFE_GIT_ENV,
  SAFE_GIT_SHELL,
  safeGitArgv,
} from "@cawco/core/safe-git";
import { hostEnvironment } from "@cawco/core/session-env";
import { shellQuote } from "@cawco/core/shell-quote";
import { readRecord, writeStateFile } from "@cawco/core/state-file";
import { FolderStoodSchema } from "@cawco/core/stored-shapes";
import { carryWords } from "@cawco/core/words/carry";
import { holdingWords } from "@cawco/core/words/workspace-holding";
import type { CarryLeft, FolderStood } from "@cawco/core/workspace/controls";
import { z } from "zod";
import { type Bytes, bytesOf, namesIn, shown, statAt } from "./byte-names";
import {
  APART_DIRS,
  type CarryHeld,
  type CarrySource,
  carryFolder,
  carryReadme,
  carrySteps,
  copyApart,
  copyStrays,
  copyWithLinks,
  flushedWhole,
  linksOf,
  ownFilesOnly,
  REFLOG_BUNDLE,
} from "./carry";
import { requireReadable, treesOf } from "./carry-check";
import {
  flagLists,
  HISTORY,
  keepFlags,
  leftInGitFolder,
  readCarried,
} from "./clone-history";
import {
  type FolderInventory,
  filesIn,
  holdingOf,
  permissionsIn,
  type WorktreeAt,
} from "./folder-inventory";
import { type Marks, MarksSchema, marksOf } from "./folder-marks";
import { type Git, hostGit } from "./git/run";
import { INDEX_LISTING, indexOf, unrestedIn, unrestedWords } from "./git-rest";
import { keptDirOf } from "./kept-files";
import {
  bundleIsAlone,
  bundleNamed,
  entryOf,
  gitKeptOf,
  inRepository,
  keepGitIn,
  namesAlone,
  putHistoryFiles,
} from "./own-folder-git";
import { LEAVING, leavingOf } from "./own-folder-removal";
import { errorText } from "./session-log";

/** {@link carrySteps} run in the checkout at `path`, into the new folder `carry`; `skip` is left out of its patch. */
const carryFrom = async (
  path: string,
  carry: string,
  held: CarryHeld,
  skip: readonly string[] = []
): Promise<void> => {
  const ran = await runCaptured(
    [
      "sh",
      "-c",
      `${SAFE_GIT_SHELL}${carrySteps(shellQuote(carry), held, skip, "worktree")}`,
    ],
    { cwd: path, env: { ...hostEnvironment(), ...SAFE_GIT_ENV } }
  );
  if (ran.code !== 0) {
    throw new Error(ran.stderr.trim() || `exit ${ran.code}`);
  }
};

/** Every file of the folder at `path` whose repository `root` is gone, saved to a carry named by `id`; answers the carry's folder. */
export const carryAlone = (
  id: string,
  path: string,
  {
    files,
    remade,
    root,
  }: { files: readonly Bytes[]; remade: readonly Bytes[]; root: string }
): Promise<string> =>
  intoCarry(
    id,
    path,
    async (carry) => ({
      left: await copyStrays(path, files, join(carry, "files")),
      words: "",
    }),
    { remade: remade.map(shown), repositoryGone: root }
  );

/** The carry of the folder at `path`, named by `id`, written by `fill`, which answers what it did not copy and what the carry holds in words. One that cannot be written whole is taken away again and thrown: nothing is removed then. */
const intoCarry = async (
  id: string,
  path: string,
  fill: (carry: string) => Promise<{ left: string[]; words: string }>,
  checkout: CarrySource = "worktree"
): Promise<string> => {
  const carry = carryFolder(id);
  await makeFolder(workspaceCarriesDir(), { mode: 0o700 });
  try {
    const { left, words } = await fill(carry);
    await ownFilesOnly(carry);
    await writeFile(
      join(carry, "README.md"),
      await carryReadme({
        title: `The folder of session ${id}, saved before it was removed`,
        checkout,
        path,
        words,
        folder: carry,
        left,
      })
    );
    await flushedWhole(carry);
  } catch (error) {
    await rm(carry, { recursive: true, force: true });
    throw new Error(
      `${path} was not removed: its carry could not be written. ${error instanceof Error ? error.message : String(error)}`,
      { cause: error }
    );
  }
  return carry;
};

/** Beside the files of a session folder's carry: what CawCo lays the folder again by ({@link layCarried}). */
const FOLDER_FILE = "folder.json";

/** {@link FOLDER_FILE}: where the folder stood, what its entries had past their content, and what was not copied. */
const CarriedFolderSchema = z.object({
  left: z.array(z.string()),
  marks: MarksSchema,
  stood: FolderStoodSchema,
});
type CarriedFolder = z.infer<typeof CarriedFolderSchema>;

/** What the carry `carry` says of the session's own folder it was saved from; undefined for one that is gone. */
export const carriedFolder = (
  carry: string
): Promise<CarriedFolder | undefined> =>
  readRecord(join(carry, FOLDER_FILE), CarriedFolderSchema);

const keepCarriedFolder = (
  carry: string,
  folder: CarriedFolder
): Promise<void> =>
  writeStateFile(join(carry, FOLDER_FILE), JSON.stringify(folder));

/**
 * The marks (folder-marks.ts) of the entries of the folder at `path`: what
 * `inventory` notes of those a checkout makes, and of every other one, which
 * its carry alone holds, all of it. `first`, the folder as it was before it
 * was opened to its owner to be read, says the permissions it had.
 */
const marksIn = async (
  path: string,
  inventory: FolderInventory,
  first: FolderInventory
): Promise<Marks> => {
  const checkedOut = new Set([
    ".git",
    ...inventory.files.map(([file]) => file),
  ]);
  const others = await marksOf(
    bytesOf(path),
    [
      ...filesIn(inventory).filter((file) => !checkedOut.has(file)),
      // Not gone into as the folder was read.
      ...inventory.kept,
      ...inventory.apart.flatMap((one) =>
        one.from === "folder" ? [one.path] : []
      ),
    ],
    (entry) => permissionsIn(first, entry)
  );
  return both(others, {
    attributes: inventory.attributes,
    modes: [...new Map([...inventory.modes, ...first.modes])],
  });
};

/** The marks `one` and `other` of one folder's entries together. */
const both = (one: Marks, other: Marks): Marks => {
  const attributes = new Map(one.attributes);
  for (const [entry, had] of other.attributes) {
    attributes.set(entry, [...(attributes.get(entry) ?? []), ...had]);
  }
  return {
    attributes: [...attributes],
    modes: [...one.modes, ...other.modes],
  };
};

/**
 * Everything a session's own folder at `path` holds that nothing brings
 * back, as `inventory` read it at `at`, saved to a carry named by `id`,
 * which the folder is laid again from ({@link layCarried}); answers the
 * carry's folder. `stood`, where it is cut again, none on a branch with no
 * commit; `first`, as {@link marksIn} takes it.
 */
export const carryWorktree = (
  id: string,
  path: string,
  at: WorktreeAt,
  {
    first,
    inventory,
    stood,
  }: {
    first: FolderInventory;
    inventory: FolderInventory;
    stood: FolderStood | undefined;
  }
): Promise<string> =>
  intoCarry(id, path, async (carry) => {
    const { ahead, apart, dirty, kept } = inventory;
    // git takes a repository of its own as a commit's name alone, and fails
    // on one with no commit yet: `copyApart` has each whole.
    const skip = apart.flatMap((one) =>
      one.from === "folder" ? [shown(one.path)] : []
    );
    await carryFrom(path, carry, { ahead, dirty, stashes: 0 }, skip);
    const trees = await treesOf(carry);
    const history = join(carry, HISTORY);
    if (stood) {
      await keepGitIn(history, path, at, stood.commit);
      const index = indexOf(await inRepository(at.gitDir, INDEX_LISTING));
      const flagged = (how: "assumed" | "skipped"): Bytes[] =>
        [...index].flatMap(([file, entry]) => (entry[how] ? [file] : []));
      await keepFlags(history, {
        assumed: flagged("assumed"),
        skipped: flagged("skipped"),
      });
    } else {
      await bundleNamed(at, join(carry, REFLOG_BUNDLE));
    }
    const left = [
      ...(await copyApart(apart, at, carry, copyWithLinks)),
      ...(kept.length > 0
        ? await copyWithLinks(path, kept, join(carry, IGNORED))
        : []),
    ];
    if (stood) {
      await keepCarriedFolder(carry, {
        left,
        marks: await marksIn(path, inventory, first),
        stood,
      });
      await requireReadable(carry, at.common, stood.commit, trees);
    }
    return { left, words: holdingWords(holdingOf(inventory, 0, kept)) };
  });

/** Where a carry of a session's own folder has the files git ignores in it. */
const IGNORED = "ignored";

/** Where `stood` says a folder that is gone was, written in its carry as a checkout's own is. */
const headOf = async (
  carry: string,
  stood: FolderStood | undefined
): Promise<void> => {
  await writeFile(join(carry, "head"), `${stood?.commit ?? ""}\n`);
  if (stood?.branch) {
    await writeFile(join(carry, "branch"), `${stood.branch}\n`);
  }
};

/** What is kept (`kept`) of the folder at `path`, which is gone, and what was written at its path since (`strays`), saved to a carry named by `id`, with what git kept for it alone; answers the carry's folder. */
export const carryKept = (
  id: string,
  path: string,
  {
    common,
    kept,
    stood,
    strays,
  }: {
    /** Its repository's git directory; undefined when that is gone. */
    common: string | undefined;
    kept: readonly Bytes[];
    stood: FolderStood | undefined;
    strays: readonly Bytes[];
  }
): Promise<string> =>
  intoCarry(id, path, async (carry) => {
    await makeFolder(carry, { mode: 0o700 });
    await headOf(carry, stood);
    const written = strays.map((stray) => ({
      from: "folder" as const,
      path: stray,
    }));
    const marks = await leavingOf(path);
    await cp(gitKeptOf(path), join(carry, HISTORY), {
      filter: (from) => basename(from) !== LEAVING,
      recursive: true,
    }).catch(unlessGone(undefined));
    const left = [
      ...(kept.length > 0
        ? await copyWithLinks(keptDirOf(path), kept, join(carry, IGNORED))
        : []),
      ...(await copyApart(
        written,
        { dir: path, gitDir: path },
        carry,
        copyWithLinks
      )),
      ...(common === undefined
        ? [
            "the rest of the folder, which its repository would have brought back: that is gone",
          ]
        : []),
    ];
    if (stood && common) {
      await keepCarriedFolder(carry, {
        left,
        marks: both(
          await marksOf(bytesOf(keptDirOf(path)), kept),
          marks ?? { attributes: [], modes: [] }
        ),
        stood,
      });
      await requireReadable(carry, common, stood.commit, {});
    }
    return {
      left,
      words: holdingWords({
        ...holdingOf({ ahead: 0, also: [], dirty: 0 }, 0, kept),
        ...(strays.length > 0 ? { strays: strays.length } : {}),
      }),
    };
  });

/** The files of the carry's part `$1`, when it has any, put at their paths in the current folder, and the links `$2` lists made again: one that can't be leaves the rest to go. */
const PUT_PART =
  'failed=0; [ ! -d "$1" ] || cp -R -P "$1"/. . || failed=1; [ ! -f "$2" ] || xargs -0 -n 2 ln -sfn -- < "$2" || failed=1; exit "$failed"';

/**
 * What the carry `carry` holds of a session's own folder laid in the
 * worktree cut again of it, which stands at `now`, on nothing but its
 * checkout: what git kept for it alone, its uncommitted and untracked
 * changes, by `git`, and the files that are in no commit and no patch, as
 * they were. The carry is only read. Its commits went in the repository
 * before the cut (own-folder-git.ts `putHistoryCommits`). Answers what did
 * not come back; what is laid by its entries' marks comes last
 * (own-folders.ts `#marked`).
 */
export const layCarried = async (
  carry: string,
  now: string,
  at: WorktreeAt,
  git: Git
): Promise<CarryLeft[]> => {
  const carried = await carriedFolder(carry);
  if (!carried) {
    return [
      { at: carry, what: carryWords.itsContents, why: carryWords.carryGone },
    ];
  }
  const left: CarryLeft[] = [];
  const history = join(carry, HISTORY);
  await putHistoryFiles(history, at.gitDir);
  for (const [name, what, ...how] of [
    ["uncommitted.patch", carryWords.changes],
    // After them: it says which of them were staged.
    ["staged.patch", carryWords.staged, "--cached"],
  ] as const) {
    const patch = join(carry, name);
    if ((await statAt(bytesOf(patch)))?.size) {
      await git(now, "apply", "--whitespace=nowarn", ...how, patch).catch(
        (error: unknown) => left.push({ at: patch, what, why: said(error) })
      );
    }
  }
  for (const [name, what] of [
    [IGNORED, carryWords.ignoredFiles],
    [APART_DIRS.folder, carryWords.unseenFiles],
  ] as const) {
    const part = join(carry, name);
    const ran = await runCaptured(
      ["sh", "-c", PUT_PART, "sh", part, linksOf(part)],
      { cwd: now, env: hostEnvironment() }
    );
    if (ran.code !== 0) {
      left.push({ at: part, what, why: said(ran.stderr) });
    }
  }
  for (const { file, option } of await flagLists(await readCarried(carry))) {
    const ran = await hostGit(
      now,
      ["update-index", "-z", option, "--stdin"],
      Bun.file(file)
    );
    if (ran.exitCode !== 0) {
      left.push({
        at: file,
        what: carryWords.passedOver,
        why: said(ran.stderr.toString()),
      });
    }
  }
  const gitFolder = bytesOf(join(carry, APART_DIRS.git));
  const unrested = await namesIn(gitFolder).catch(unlessGone<Bytes[]>([]));
  return [
    ...left,
    ...leftInGitFolder(carry, await unrestedWords(gitFolder, unrested)),
    ...(carried.left.length > 0
      ? [
          {
            at: join(carry, "README.md"),
            what: carryWords.notCopied,
            why: carryWords.notSaved,
          },
        ]
      : []),
  ];
};

/** `error` in one line. */
const said = (error: unknown): string =>
  errorText(error)
    .trim()
    .replaceAll(/\s*\n\s*/gu, " ");

/**
 * What the repository at `common` keeps for a worktree at `path` whose
 * folder was removed by hand, saved to a carry before its entry goes: the
 * commits only that names, its HEAD's among them, and an operation or a
 * submodule's repository left in it. Undefined when there is none of either.
 */
export const carryEntry = async (
  path: string,
  common: string
): Promise<string | undefined> => {
  const gitDir = await entryOf(common, path);
  if (!gitDir) {
    return;
  }
  const at = { common, gitDir };
  const apart = (await unrestedIn(bytesOf(gitDir), "worktree")).map(
    (entry) => ({ from: "git" as const, path: entry })
  );
  const names = ["HEAD", "ORIG_HEAD", "REBASE_HEAD"];
  if (apart.length === 0 && !(await namesAlone(at, names))) {
    return;
  }
  return await intoCarry(basename(path), path, async (carry) => {
    await makeFolder(carry, { mode: 0o700 });
    await bundleNamed(at, join(carry, REFLOG_BUNDLE), names);
    return {
      left: await copyApart(apart, { dir: path, gitDir }, carry),
      words: "what only its entry in the repository named",
    };
  });
};

/** The commits only the folder at `path`'s reflog named, as its removal kept them, moved to a carry; undefined when every one of them is on a branch, a remote or a tag of the repository at `common` (gone when undefined). */
export const carryCommits = async (
  path: string,
  stood: FolderStood | undefined,
  common: string | undefined
): Promise<string | undefined> =>
  (await bundleIsAlone(path, common))
    ? await intoCarry(basename(path), path, async (carry) => {
        await makeFolder(carry, { mode: 0o700 });
        await headOf(carry, stood);
        await rename(
          join(gitKeptOf(path), REFLOG_BUNDLE),
          join(carry, REFLOG_BUNDLE)
        );
        return { left: [], words: "commits only its reflog named" };
      })
    : undefined;

/**
 * The uncommitted and untracked changes of the checkout `from` laid on the
 * worktree at `path`, cut at the commit `from` is on: the patch a carry
 * holds of them (carry.ts), applied whole or not at all (`git apply` is
 * atomic). `from` is only read. `git` runs with what the worktree was
 * checked out with.
 */
export const layUnsaved = async (
  from: string,
  path: string,
  git: Git
): Promise<void> => {
  const status = await runCaptured(
    safeGitArgv(["status", "--porcelain", "--untracked-files=normal"]),
    { cwd: from, env: { ...hostEnvironment(), ...SAFE_GIT_ENV } }
  );
  if (status.code !== 0) {
    throw new Error(
      `git status failed in ${from}: ${status.stderr.trim() || `exit ${status.code}`}`
    );
  }
  if (status.stdout.trim() === "") {
    return;
  }
  const carry = `${path}.cawco-unsaved`;
  await rm(carry, { recursive: true, force: true });
  try {
    await carryFrom(from, carry, { ahead: 0, dirty: 1, stashes: 0 });
    const patch = join(carry, "uncommitted.patch");
    // Empty when all git lists is a mode or a line ending its filters undo.
    if ((await lstat(patch)).size > 0) {
      await git(path, "apply", "--whitespace=nowarn", patch);
    }
  } finally {
    await rm(carry, { recursive: true, force: true });
  }
};
