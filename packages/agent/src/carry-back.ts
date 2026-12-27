/**
 * What a carry (carry.ts) holds of a workspace's work put back in the
 * workspace made again, and what cannot be, named for the session that goes
 * on there (core `CarryLeft`). Its commits come before anything is checked
 * out (clone-history.ts); its files here, once its boundary runs, by
 * commands inside it: it refuses each path the workspace may not write, as
 * it refuses the workspace's own.
 */
import { constants } from "node:fs";
import { chmod, copyFile, rm, rmdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { unlessGone } from "@cawco/core/absent";
import { makeFolder } from "@cawco/core/folders";
import { everyName } from "@cawco/core/path-words";
import { SAFE_GIT_SHELL } from "@cawco/core/safe-git";
import { shellQuote } from "@cawco/core/shell-quote";
import { carryWords } from "@cawco/core/words/carry";
import type {
  CarryLeft,
  CarryRestored,
  WorkspaceConflict,
  WorkspaceRef,
} from "@cawco/core/workspace/controls";
import { namedAndMore } from "@cawco/providers/names";
import { quote } from "@cawco/providers/quote";
import { ensureBoundary } from "./boundary/ensure";
import {
  type Bytes,
  bytesOf,
  forEach,
  isFromFolder,
  namesIn,
  nulList,
  onDisk,
  pathIn,
  permissionsOf,
  statAt,
  textOf,
} from "./byte-names";
import {
  APART_DIRS,
  changesOf,
  copyPart,
  deletedIn,
  deletedLines,
  foldersIn,
  isLoose,
  leftSome,
  marksFile,
  marksIn,
  openToOwn,
  type Part,
  partAt,
  readmeOf,
  sinceFile,
  timed,
  unknownParts,
} from "./carry";
import { type Carried, flagLists, leftInGitFolder } from "./clone-history";
import { foldersAbove } from "./folder-inventory";
import { changesNow } from "./folder-landing";
import { isPastLink, type Marks, putMarks } from "./folder-marks";
import { unrestedWords } from "./git-rest";
import { runHubCommand } from "./hub-command";
import {
  copyPathSync,
  heldAt,
  nameAt,
  type Respelled,
  readSince,
  respelledSince,
} from "./layer";
import { folderOf, leafOf, nameIn } from "./text-names";

/** What a command said as it failed, in one line that names each file it could not write. */
const failure = (ran: {
  exitCode: number | null;
  stderr: string;
  stdout: string;
}): string =>
  namedAndMore(
    (ran.stderr || ran.stdout)
      .trim()
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map(quote)
  ) || `exit ${ran.exitCode}`;

/** The file or empty folder `path` of the folder `folder` gone, with each folder it leaves empty. */
const takeOut = async (folder: Bytes, path: Bytes): Promise<void> => {
  const whole = pathIn(folder, path);
  await ((await statAt(whole))?.isDirectory()
    ? rmdir(onDisk(whole))
    : rm(onDisk(whole), { force: true }));
  for (let at = path; at.includes("/");) {
    at = at.slice(0, at.lastIndexOf("/"));
    const left = await namesIn(pathIn(folder, at)).catch(() => undefined);
    if (left?.length !== 0) {
      return;
    }
    await rmdir(onDisk(pathIn(folder, at)));
  }
};

/**
 * `script` run inside workspace `workspace`'s boundary, in its folder, with
 * `files` (the carry's own, by the name each is given, several folders as one)
 * in the folder `$from`, but for those `without` names from there, which goes
 * again after it. No umask holds what it copies, which has its own mode;
 * `$usual` is the one the session's own commands have. Answers why it failed,
 * undefined when it did not.
 */
const inside = async (
  workspace: WorkspaceRef,
  files: Readonly<Record<string, string | readonly string[] | Buffer>>,
  script: string,
  without: readonly Bytes[] = []
): Promise<string | undefined> => {
  const { scratch } = await ensureBoundary(workspace);
  const name = `.cawco-carry-${crypto.randomUUID()}`;
  const folder = join(scratch, name);
  await makeFolder(folder, { mode: 0o700 });
  try {
    for (const [as, from] of Object.entries(files)) {
      const to = join(folder, as);
      if (typeof from === "string") {
        await copyFile(from, to, constants.COPYFILE_FICLONE);
      } else if (Buffer.isBuffer(from)) {
        await writeFile(to, from);
      } else {
        for (const part of from) {
          await copyPart(part, to);
        }
      }
    }
    for (const path of without) {
      await takeOut(bytesOf(folder), path);
    }
    const ran = await runHubCommand(
      workspace.path,
      `${SAFE_GIT_SHELL}usual=$(umask); umask 0; failed=0; from="$TMPDIR"/${name}; ${script}`,
      undefined,
      workspace
    );
    return ran.exitCode === 0 ? undefined : failure(ran);
  } finally {
    await rm(folder, { force: true, recursive: true });
  }
};

/** The files of `$from/files` put at their paths in the workspace, and the links `$from/links` lists made again: one that cannot be leaves the rest to go, and `$failed` says so. */
const PUT_FILES =
  '[ ! -d "$from"/files ] || cp -R -P "$from"/files/. . || failed=1; [ ! -f "$from"/links ] || xargs -0 -n 2 ln -sfn -- < "$from"/links || failed=1; [ "$failed" = 0 ]';

/** The files and links of the carry's part `part` as {@link PUT_FILES} takes them, a link by the path `at` gives it; undefined when it has neither. */
const forPut = (
  { links, parts }: Part,
  at: (path: Bytes) => Bytes = (path) => path
): Record<string, readonly string[] | Buffer> | undefined => {
  const files = parts.flatMap((one) => (one.files ? [one.files] : []));
  return files.length + links.size > 0
    ? {
        ...(files.length > 0 ? { files } : {}),
        ...(links.size > 0
          ? {
              links: nulList(
                [...links].flatMap(([path, to]) => [to, at(path)])
              ),
            }
          : {}),
      }
    : undefined;
};

/**
 * The diff `$from/patch` applied, all of it or none. A patch says of a file's
 * mode only whether it runs, so each file is written, and each folder made for
 * one, for its owner alone.
 */
const applying = (but: string): string =>
  `umask 077; git apply --whitespace=nowarn ${but} "$from"/patch`;

/** What git reads in a pattern of paths. */
const PATTERN = /[*?[\\]/gu;

/** `git apply`'s options that leave out the changes of the files `paths`, which stand as they are to: the config a cut put back (own-config.ts). */
const leavingOut = (paths: readonly string[]): string =>
  paths
    .map((path) => shellQuote(`--exclude=${path.replace(PATTERN, "\\$&")}`))
    .join(" ");

/**
 * {@link applying} for a carry of a build that kept no permissions
 * (carry.ts `marksIn`), which are the cut's last step otherwise. Each file git
 * tracks is given the mode a fresh clone gives it, by the session's umask:
 * what else the patch wrote is new, and nothing says it was open to others. A
 * link is no file of its own mode.
 */
const applyingOpen = (but: string): string =>
  `${applying(but)} && { umask "$usual"; git diff-files -z --name-only --diff-filter=M --ignore-submodules | xargs -0 sh -c 'for at; do [ -L "$at" ] || [ ! -f "$at" ] || chmod +rwX -- "$at"; done' sh; :; }`;

/**
 * `apply` with the checkout's secret files that the cut copied in
 * (`$from/placed`, by path) out of its way: the clone's commit may not ignore
 * one the checkout does, so the diff has it as a new file, and git lays
 * nothing where one stands. The diff's version is the workspace's own and
 * stays; a copy it has none of goes back.
 */
const pastPlaced = (apply: string): string =>
  [
    `xargs -0 sh -c 'for at; do git --literal-pathspecs ls-files --error-unmatch -- "$at" > /dev/null 2>&1 || [ ! -f "$at" ] || { mkdir -p -- "$0/$(dirname -- "$at")" && mv -- "$at" "$0/$at"; } || exit 1; done' "$from"/aside < "$from"/placed`,
    `( ${apply} )`,
    "ran=$?",
    `xargs -0 sh -c 'for at; do [ -e "$at" ] || [ -L "$at" ] || [ ! -f "$0/$at" ] || mv -- "$0/$at" "$at"; done' "$from"/aside < "$from"/placed`,
    "exit $ran",
  ].join("; ");

/**
 * A carry's uncommitted diff (`patch`, carry.ts: every changed, deleted and
 * untracked file against its HEAD) laid on the clone cut again at that HEAD
 * by `git apply` ({@link applying}), but for `kept`. Its changes come back unstaged and its
 * new files untracked, as `git apply` writes them, until {@link applyStaged};
 * all of it or none. One that
 * does not apply says why in git's words, which name each file, and stays in
 * the carry.
 */
const applyPatch = async (
  workspace: WorkspaceRef,
  carry: string,
  patch: string,
  { kept, placed }: Laid
): Promise<CarryRestored> => {
  const but = leavingOut(kept);
  const why = await inside(
    workspace,
    { patch, placed: nulList(placed.map(bytesOf)) },
    pastPlaced((await marksIn(carry)) ? applying(but) : applyingOpen(but))
  );
  return why === undefined ? { applied: patch } : { refused: patch, why };
};

/** What of its changes was staged, the diff `$from/patch` of its HEAD to its index, laid on that HEAD's index: git puts the new index there in one rename, so all of it or none. */
const applyingStaged = (but: string): string =>
  `umask "$usual"; git apply --cached --whitespace=nowarn ${but} "$from"/patch`;

/**
 * What of a clone's changes was staged (`patch`, carry.ts) staged again, once
 * its files are as they were: they alone say what is not staged. Nothing of
 * it is laid when those did not apply (`changed`). Answers what stays in the
 * carry, with why; undefined when it is staged again.
 */
const applyStaged = async (
  workspace: WorkspaceRef,
  patch: string,
  kept: readonly string[],
  changed: CarryRestored | undefined
): Promise<CarryLeft | undefined> => {
  const why =
    changed && "refused" in changed
      ? carryWords.changesRefused
      : await inside(workspace, { patch }, applyingStaged(leavingOut(kept)));
  return why === undefined
    ? undefined
    : { at: patch, what: carryWords.staged, why };
};

/** What the README of the carry `carry` says was not copied into it, which the session reads there. */
const notCopied = async (carry: string): Promise<CarryLeft[]> =>
  (await leftSome(carry))
    ? [
        {
          at: readmeOf(carry),
          what: carryWords.notCopied,
          why: carryWords.notSaved,
        },
      ]
    : [];

/** Each part of the carry `carry` that a later build wrote: nothing here puts it back. */
const laterParts = async (carry: string): Promise<CarryLeft[]> =>
  (await unknownParts(carry)).map((name) => ({
    at: nameIn(carry, name),
    what: carryWords.unknownPart(name),
    why: carryWords.laterBuild,
  }));

/** What is said of a carry whose files lie loose in it (carry.ts `isLoose`). */
export const looseLeft = (carry: string): CarryLeft => ({
  at: carry,
  what: carryWords.looseWork,
  why: carryWords.looseWhy,
});

/** What a cut laid in the clone before its carry comes back: the secret files of the checkout it copied in, `placed`, and the config it has as origin's default branch does, `kept` (own-config.ts `configPutBack`), each by path. */
export interface Laid {
  kept: readonly string[];
  placed: readonly string[];
}

/** Everything of the clone's carry `carried` that is no commit put in the clone cut again of it: its uncommitted diff, what of it was staged, and what git's status did not show, as it was; what the cut laid there itself ({@link Laid}) stays. Answers what became of the diff, and what could not be put back. */
export const putWorkBack = async (
  workspace: WorkspaceRef,
  carried: Carried,
  laidThere: Laid
): Promise<{ left: CarryLeft[]; restored: CarryRestored | undefined }> => {
  const carry = carried.folder;
  const patch = join(carry, "uncommitted.patch");
  const changed = (await statAt(bytesOf(patch)))?.size
    ? await applyPatch(workspace, carry, patch, laidThere)
    : undefined;
  const stagedPatch = join(carry, "staged.patch");
  const wasStaged = Boolean((await statAt(bytesOf(stagedPatch)))?.size);
  const unstaged = wasStaged
    ? await applyStaged(workspace, stagedPatch, laidThere.kept, changed)
    : undefined;
  const restored: CarryRestored | undefined =
    changed && "applied" in changed && wasStaged && !unstaged
      ? { ...changed, staged: true }
      : changed;
  const left: CarryLeft[] = unstaged ? [unstaged] : [];
  for (const [name, what] of [
    ["excluded", carryWords.excludedFiles],
    [APART_DIRS.folder, carryWords.unseenFiles],
  ] as const) {
    const at = join(carry, name);
    const part = forPut(await partAt(at));
    const why = part && (await inside(workspace, part, PUT_FILES));
    if (why !== undefined) {
      left.push({ at, what, why });
    }
  }
  for (const { file, option } of await flagLists(carried)) {
    const why = await inside(
      workspace,
      { paths: file },
      `git update-index -z ${option} --stdin < "$from"/paths`
    );
    if (why !== undefined) {
      left.push({ at: file, what: carryWords.passedOver, why });
    }
  }
  const gitFolder = bytesOf(join(carry, APART_DIRS.git));
  const unrested = await namesIn(gitFolder).catch(unlessGone<Bytes[]>([]));
  left.push(
    ...leftInGitFolder(carry, await unrestedWords(gitFolder, unrested)),
    ...(await notCopied(carry)),
    ...(await laterParts(carry))
  );
  const lost = [
    ...left,
    ...(restored && "refused" in restored
      ? [{ at: restored.refused, what: basename(patch), why: restored.why }]
      : []),
  ];
  console.info(
    `[workspace] ${workspace.id}: cut again with its carry ${carry}${lost.length > 0 ? `, but for what stays there: ${lost.map(({ at, what, why }) => `${what} at ${at} (${why})`).join("; ")}` : ""}`
  );
  return { left, restored };
};

/**
 * Those of `paths` that lead to an entry of the workspace's own folder
 * `folder` and nowhere else, and the rest: each folder on the way is a
 * folder, or not there yet, or itself one of `paths`, which goes first. A
 * link on the way is not followed.
 */
const inFolder = async (
  folder: Bytes,
  paths: readonly Bytes[]
): Promise<{ own: Bytes[]; strays: Bytes[] }> => {
  const going = new Set(paths.filter(isFromFolder));
  const known = new Map<Bytes, Promise<boolean>>();
  /** Whether `path`, on the way to one of them, is a folder or may become one. */
  const isWay = (path: Bytes): Promise<boolean> => {
    const looked =
      known.get(path) ??
      (async () => {
        const over = path.lastIndexOf("/");
        if (over > 0 && !(await isWay(path.slice(0, over)))) {
          return false;
        }
        const found = await statAt(pathIn(folder, path)).catch(() => null);
        return (
          found === undefined ||
          found?.isDirectory() === true ||
          going.has(path)
        );
      })();
    known.set(path, looked);
    return looked;
  };
  const split = { own: [] as Bytes[], strays: [] as Bytes[] };
  for (const path of paths) {
    const over = path.lastIndexOf("/");
    const isOwn =
      going.has(path) && (over < 0 || (await isWay(path.slice(0, over))));
    split[isOwn ? "own" : "strays"].push(path);
  }
  return split;
};

/** Each folder the workspace had spelled anew (layer.ts `Respelled`), its path in the workspace at `folder` as that calls it now and as the workspace did, NUL after each: one reached by a link is left out. */
const calledAnew = async (
  folder: string,
  respelled: readonly Respelled[]
): Promise<string[]> => {
  const pairs: string[] = [];
  for (const { isFolder, path } of respelled) {
    const name =
      isFolder && (await heldAt(folder, path))
        ? await nameAt(folder, path)
        : undefined;
    if (name !== undefined && name !== leafOf(path)) {
      pairs.push(`./${nameIn(folderOf(path), name)}`, `./${path}`);
    }
  }
  return pairs;
};

/** Each of `files`, by its path and where the carry has it, in the folder at `top` with the time it has there, by which a build knows what it made it of. */
const timesBack = async (
  files: readonly (readonly [path: Bytes, at: Bytes])[],
  top: Bytes
): Promise<void> => {
  await forEach(files, async ([path, at]) => {
    const [kept, back] = await Promise.all([at, pathIn(top, path)].map(statAt));
    if (kept && back?.isFile() && !(await isPastLink(top, path))) {
      await timed(pathIn(top, path), kept);
    }
  });
};

/** Those of `folders` that stand in the folder at `top`, and each folder that is, or is in, one of `deleted` there, all open to their owner while files are put in and taken out; answers the permissions each had. */
const openedToOwn = async (
  top: Bytes,
  folders: Iterable<Bytes>,
  deleted: readonly Bytes[]
): Promise<Marks["modes"]> => {
  const modes: Marks["modes"] = [];
  /** The folder at `path` open; whether one is there. */
  const open = async (path: Bytes): Promise<boolean> => {
    const found = (await isPastLink(top, path))
      ? undefined
      : await statAt(pathIn(top, path));
    if (!found?.isDirectory()) {
      return false;
    }
    const mode = permissionsOf(found);
    modes.push([path, mode]);
    if (openToOwn(mode) !== mode) {
      await chmod(onDisk(pathIn(top, path)), openToOwn(mode));
    }
    return true;
  };
  const openWhole = async (path: Bytes): Promise<void> => {
    if (await open(path)) {
      for (const name of await namesIn(pathIn(top, path))) {
        await openWhole(pathIn(path, name));
      }
    }
  };
  // The outermost first: one is reached through those over it.
  for (const path of [...folders].sort((a, b) => a.length - b.length)) {
    await open(path);
  }
  for (const path of deleted) {
    await openWhole(path);
  }
  return modes;
};

/** What a folder workspace's carry has of its work, or a part of that. */
export interface Saved {
  /** The folders that are its work by themselves (carry.ts `foldersIn`). */
  alone: readonly Bytes[];
  deleted: readonly Bytes[];
  marks: Marks | undefined;
  /** The files and links it wrote. */
  part: Part;
  respelled: readonly Respelled[];
  /** What `part` has besides, by path, which is not put back. */
  without: readonly Bytes[];
}

/** All the carry `carry` has, and what of it nothing puts back. */
export const savedIn = async (
  carry: string
): Promise<{ left: CarryLeft[]; saved: Saved }> => {
  const part = await partAt(changesOf(carry));
  const [{ deleted, unsure }, left, alone, marks, respelled] =
    await Promise.all([
      deletedIn(carry, part.files.size + part.links.size),
      notCopied(carry),
      foldersIn(carry),
      marksIn(carry),
      respelledSince(sinceFile(carry)),
    ]);
  // Only a folder's carry may have its files loose: each would read as a later build's part.
  left.push(
    ...((await isLoose(carry)) ? [looseLeft(carry)] : await laterParts(carry))
  );
  if (unsure.length > 0) {
    left.push({
      at: deletedLines(carry),
      what: carryWords.deletedFiles,
      why: carryWords.deletedUnsure(everyName(unsure)),
    });
  }
  return {
    left,
    saved: { alone, deleted, marks, part, respelled, without: [] },
  };
};

/**
 * `saved`, of the carry `carry`, put in the view or copy of the folder
 * workspace `workspace`: each file it wrote as it left it, each it deleted
 * gone. Answers the paths it put or took, and what could not be put back.
 */
export const laid = async (
  workspace: WorkspaceRef,
  carry: string,
  { alone, deleted, marks, part, respelled, without }: Saved
): Promise<{ left: CarryLeft[]; own: Bytes[] }> => {
  const left: CarryLeft[] = [];
  await ensureBoundary(workspace);
  const folder = copyPathSync(workspace.id, workspace.path);
  const top = bytesOf(folder);
  const { own, strays } = await inFolder(top, [
    ...part.files.keys(),
    ...part.links.keys(),
    ...deleted,
  ]);
  const gone = new Set(deleted);
  if (strays.length > 0) {
    left.push({
      at: carry,
      what: carryWords.changedFiles,
      why: carryWords.notInFolder(everyName(strays.map(textOf))),
    });
  }
  const stray = new Set(strays);
  const files = [...part.files].filter(([path]) => !stray.has(path));
  const links = new Map([...part.links].filter(([path]) => !stray.has(path)));
  const over = await openedToOwn(
    top,
    foldersAbove([...own, ...alone]),
    own.filter((path) => gone.has(path))
  );
  // Each goes first: a file written over one keeps that one's mode, and a
  // folder may stand where a file was. In the sandbox, which refuses what
  // the workspace may not write, by a way that starts in its folder.
  const why = await inside(
    workspace,
    {
      ...forPut({ ...part, links }, (path) => `./${path}`),
      called: nulList((await calledAnew(folder, respelled)).map(bytesOf)),
      paths: nulList(own.map((path) => `./${path}`)),
    },
    // A folder is called what it was before anything is put in it.
    `[ ! -s "$from"/called ] || xargs -0 -n 2 mv -- < "$from"/called || failed=1; xargs -0 rm -rf -- < "$from"/paths || failed=1; ${PUT_FILES}`,
    [...strays.filter((path) => part.files.has(path)), ...without].map((path) =>
      pathIn("files", path)
    )
  );
  if (why !== undefined) {
    left.push({ at: changesOf(carry), what: carryWords.changedFiles, why });
  }
  // A folder that stood there keeps its own, whatever the copy gave it.
  await putMarks(top, { attributes: [], modes: over });
  await timesBack(files, top);
  const closed = marks ? await putMarks(top, marks) : [];
  // What stayed away for its way there is named already.
  const unmarked = closed.filter(
    ({ entry }) => !strays.some((path) => path.startsWith(`${entry}/`))
  );
  if (unmarked.length > 0) {
    left.push({
      at: marksFile(carry),
      what: carryWords.permissions(
        everyName(unmarked.map(({ entry }) => textOf(entry)))
      ),
      why: carryWords.staysClosed,
    });
  }
  return { left, own };
};

/**
 * The files the folder workspace `workspace` had changed put in its new view
 * or copy of the folder, from its carry `carry` (workspace.ts
 * `carryChanged`): each it wrote as it left it, each it deleted gone. The
 * folder itself is not written. Answers what could not be put back, and each
 * file put back that the folder has otherwise since (folder-landing.ts): the
 * folder keeps its version, and the next landing holds off for it as for any.
 * `began`, when the hub has it that the work began, for a carry that says
 * nothing of that.
 *
 * Nothing but what the carry recorded is touched, by the very path it has
 * there: a deletion put back is one the next landing believes, as the file it
 * names stands as it did when the work began. So a list that may read as
 * other files deletes none ({@link deletedIn}), a path that leads anywhere
 * but to its own entry is left ({@link inFolder}), and a workspace that then
 * changes anything its carry doesn't hold is not made: that throws.
 */
export const putChangesBack = async (
  workspace: WorkspaceRef,
  carry: string,
  began: number | undefined
): Promise<{ conflicts: WorkspaceConflict[]; left: CarryLeft[] }> => {
  const { left, saved } = await savedIn(carry);
  const { alone, deleted, marks, part, respelled } = saved;
  const count = part.files.size + part.links.size + deleted.length;
  let conflicts: WorkspaceConflict[] = [];
  if (count + alone.length + respelled.length > 0) {
    const put = await laid(workspace, carry, saved);
    left.push(...put.left);
    const own = put.own.map(textOf);
    await readSince(workspace.id, sinceFile(carry), own, began);
    const now = await changesNow(workspace.id);
    const held = new Set([...own, ...respelled.map(({ path }) => path)]);
    // Its marks set those of a folder; a build before 2026-12-26 lists none.
    const folders = new Set(
      [...alone, ...(marks?.modes ?? []).map(([path]) => path)].map(textOf)
    );
    const strayed = [
      ...now.changed.filter(({ path }) => !held.has(path)),
      ...now.folders.filter(({ path }) => !folders.has(path)),
    ];
    if (strayed.length > 0) {
      throw new Error(
        carryWords.strayed(carry, everyName(strayed.map(({ path }) => path)))
      );
    }
    ({ conflicts } = now);
  }
  console.info(
    `[workspace] ${workspace.id}: made again with the ${count} path(s) its carry ${carry} holds${conflicts.length > 0 ? `, ${conflicts.length} of them changed in its folder too` : ""}${left.length > 0 ? `, but for what stays there: ${left.map(({ what, why }) => `${what} (${why})`).join("; ")}` : ""}`
  );
  return { conflicts, left };
};
