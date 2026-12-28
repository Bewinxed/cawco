/**
 * A folder workspace's change set (layer.ts `changeSetOf`) landed in the
 * folder it was made from, F, by the agent on its machine, outside every
 * wall, and what of it F changed too.
 *
 * A landing never destroys what someone else wrote in F:
 *
 * - What they put or changed in a folder the delegate deleted stays, with
 *   the folders it is in (layer.ts `takenWith`), and the answer names it.
 * - A path both changed is a conflict, and nothing lands while one stands.
 *   The delegate is shown both versions, and having been shown them settles
 *   nothing ({@link settled}): it writes the version that should stand, or
 *   names the path in its finish_item's `replace`.
 * - What it named stays named, on record, while the folder's version is the
 *   one it was shown (layer.ts `named`): a refusal names what is open still.
 * - What a settled conflict replaces is saved whole in a carry on this
 *   machine first (carry.ts), flushed to the disk before anything in F
 *   changes; one that can't be saved lands nothing. Every answer from then
 *   on names the carry and each path, until a landing has finished.
 * - A path is what the delegate began with only when each folder it is in
 *   is too: one moved, linked or mounted there since makes it a conflict.
 *   Where nothing tells (layer.ts `Stands`), it lands and F's own is saved
 *   first, as a settled conflict's is.
 * - Each path is looked at once more right before it is touched, and one
 *   that changed since the scan stops the landing there, a new conflict.
 * - A name the delegate spelled anew, where F's disk takes both spellings for
 *   one entry (layer.ts `Respelled`), is given to F's entry in place: nothing
 *   is deleted for it. And whatever a change says, no file of F's goes that
 *   the delegate still has by another such name (layer.ts `stillHad`).
 *
 * An error that stops a landing is told by where it stopped and what gets it
 * further (landing-stop.ts), and whether the one before stopped there too.
 *
 * What a landing came to stays with the layer until the hub has it: the hub
 * may stop before it hears the answer, and this agent before it gives it. So
 * each landing is told which answer the hub had last, and gives again, with
 * its own, all that no report the hub has says ({@link heardBy}): what went,
 * what was replaced and where it is kept, and what was left. A conflict in an
 * answer the hub never had was shown to no one, and is asked again.
 */
import { createHash, randomBytes } from "node:crypto";
import { type BigIntStats, constants } from "node:fs";
import { access, lstat, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { errnoCode } from "@cawco/core/absent";
import { pathWords, saidPath } from "@cawco/core/path-words";
import { carryWords } from "@cawco/core/words/carry";
import { folderConflictWords } from "@cawco/core/words/folder-conflict";
import type {
  ChangedPath,
  ChangeVersion,
  LandedPart,
  WorkspaceChanges,
  WorkspaceConflict,
  WorkspaceLanded,
} from "@cawco/core/workspace/controls";
import { keepWritten } from "@cawco/core/written-folders";
import { namedAndMore } from "@cawco/providers/names";
import { bytesOf, namesAt, whileOpen } from "./byte-names";
import { carryFolder, copyWithLinks, flushedWhole } from "./carry";
import { stopAt, stopSaving } from "./landing-stop";
import {
  basedOn,
  begunAsTold,
  type ChangeSet,
  calledIn,
  caughtUp,
  changedInFolder,
  changeSetOf,
  delegateMode,
  delegateTree,
  differsFromFolder,
  entryIn,
  type FolderMode,
  type FolderWork,
  fileStands,
  foldersAnew,
  foldersAs,
  halvesOf,
  heldAt,
  isDelegates,
  isFolderNow,
  isMaybeGone,
  isStartKept,
  isWhiteout,
  type Layer,
  leftOutOf,
  nameAt,
  type Refuses,
  type Respelled,
  readLayer,
  refuser,
  type Scan,
  scanOf,
  stagingName,
  stampOf,
  stillHad,
  type Taken,
  takenWith,
  versionStamp,
  workOf,
  writeLayer,
} from "./layer";
import {
  type Folder,
  inItsFolder,
  laid,
  NotOwn,
  type ReadEntry,
  takeHalf,
  withEntry,
} from "./own-tree";
import { errorText, warn } from "./session-log";
import { isChanging, steady } from "./steady";
import {
  diskName,
  folderOf,
  leafOf,
  NUL,
  nameBytes,
  nameIn,
  wayFrom,
} from "./text-names";

/** The most of one version of a file a conflict shows as text. */
const VERSION_TEXT_LIMIT = 64 * 1024;

/** One version of a path as a conflict shows it, the entry `path` of the tree at `root`: gone, a link, a folder, binary or too large, or its text. */
const versionOf = async (
  tree: { path: string; root: string } | undefined
): Promise<ChangeVersion> => {
  const info =
    tree &&
    (await lstat(diskName(nameIn(tree.root, tree.path)), {
      bigint: true,
    }).catch(() => undefined));
  if (!(tree && info) || isWhiteout(info)) {
    return { kind: "gone" };
  }
  if (info.isDirectory()) {
    return { kind: "folder" };
  }
  const bytes = Number(info.size);
  if (info.isFile() && bytes > VERSION_TEXT_LIMIT) {
    return { kind: "large", bytes };
  }
  try {
    return await steady(() => withEntry(tree.root, tree.path, shownOf));
  } catch (error) {
    if (errnoCode(error) === "ENOENT") {
      return { kind: "gone" };
    }
    if (error instanceof NotOwn) {
      return { kind: "binary", bytes };
    }
    throw error;
  }
};

/** What {@link versionOf} shows of an entry as it is read. */
const shownOf = async (
  made: ReadEntry,
  { size }: { size: bigint }
): Promise<ChangeVersion> => {
  if ("link" in made) {
    return { kind: "link", target: made.link };
  }
  const bytes = Number(size);
  if (bytes > VERSION_TEXT_LIMIT) {
    return { kind: "large", bytes };
  }
  const parts: Buffer[] = [];
  await made.bytes({
    writeFile: (part) => {
      parts.push(Buffer.from(part));
      return Promise.resolve();
    },
  });
  const read = Buffer.concat(parts);
  return read.includes(0)
    ? { kind: "binary", bytes }
    : { kind: "text", text: read.toString("utf8") };
};

/** What F has at `rel` now, a folder by everything in it, told apart from what anyone made of it since; `gone` when it has nothing. */
const treeStamp = async (folder: string, rel: string): Promise<string> => {
  const info = await entryIn(folder, rel);
  if (!info) {
    return "gone";
  }
  if (!info.isDirectory()) {
    return stampOf(info);
  }
  const hash = createHash("sha256").update(stampOf(info));
  for (const name of (await namesAt(nameIn(folder, rel))).sort()) {
    hash
      .update(NUL)
      .update(nameBytes(name))
      .update(`\0${await treeStamp(folder, nameIn(rel, name))}`);
  }
  return hash.digest("hex");
};

/** The delegate's version of `rel` by what it is, so the same one written again is the same: its kind, mode and content. */
const contentStamp = async (layer: Layer, rel: string): Promise<string> => {
  const stamp = await versionStamp(layer, rel);
  const from = delegateTree(layer, rel);
  if (!from || stamp === "gone" || stamp === "folder") {
    return stamp;
  }
  return await steady(() =>
    withEntry(from.root, from.path, async (made, { mode }) => {
      const hash = createHash("sha256").update(`${mode}\0`);
      if ("link" in made) {
        hash.update(nameBytes(made.link));
      } else {
        await made.bytes({
          writeFile: (part) => {
            hash.update(part);
            return Promise.resolve();
          },
        });
      }
      return hash.digest("hex");
    })
  );
};

/** One path of a change set, with what of F it takes away. */
interface Step {
  /** F's own name for what is there, where the delegate spelled it anew and F has not. */
  readonly called: string | undefined;
  readonly change: ChangedPath;
  /** The delegate has a folder where F has a file or link, which goes first. */
  readonly isReplaced: boolean;
  /** Its name is all that is changed ({@link Step.called}). */
  readonly isRespelled: boolean;
  /** Whether nothing tells that what F has at the path itself is what the delegate began with (layer.ts `Stands`): it is saved before it goes. */
  readonly isSaved: boolean;
  /** What F has at the path itself, when that is no folder ({@link stampOf}), or `gone`. */
  readonly stands: string;
  /** F has a folder there: what goes of it. */
  readonly taken: Taken | undefined;
}

const stepOf = async (scan: Scan, change: ChangedPath): Promise<Step> => {
  const { layer } = scan;
  const info = await entryIn(layer.folder, change.path);
  const isFile = info !== undefined && !info.isDirectory();
  const called =
    isFile && scan.begun(change.path) !== change.path
      ? await calledOtherwise(layer.folder, change.path)
      : undefined;
  return {
    called,
    change,
    isReplaced:
      change.change === "delete" && (await isFolderNow(layer, change.path)),
    isRespelled:
      called !== undefined && !(await differsFromFolder(layer, change.path)),
    isSaved: isFile && (await fileStands(scan, change.path, info)) === "untold",
    stands: isFile ? stampOf(info) : "gone",
    taken: info?.isDirectory() ? await takenWith(scan, change.path) : undefined,
  };
};

/** What F itself calls its entry at `rel`, where that is no name of `rel`'s; undefined where it is, or nothing is there. */
const calledOtherwise = async (
  folder: string,
  rel: string
): Promise<string | undefined> => {
  const name = await nameAt(folder, rel);
  return name === leafOf(rel) ? undefined : name;
};

/** A conflict, and what tells whether it is settled ({@link settled}). */
interface Conflict extends Omit<WorkspaceConflict, "unsure"> {
  /** Whether nothing tells if F changed there at all: how it was as the work began is not on record (layer.ts `isStartKept`, `isMaybeGone`). */
  readonly isUnsure: boolean;
  /** Whether the delegate can settle it by what it writes there: not where its file takes the place of a folder that holds the path. */
  readonly isWritten: boolean;
  /** The delegate's version now, and F's ({@link contentStamp}, {@link treeStamp}). */
  readonly now: { readonly delegate: string; readonly folder: string };
}

const conflictAt = async (
  layer: Layer,
  path: string,
  isWritten = true
): Promise<Conflict> => {
  const now = {
    delegate: isWritten ? await contentStamp(layer, path) : "gone",
    folder: await treeStamp(layer.folder, path),
  };
  const shown = layer.shown?.[path];
  const yours = await versionOf(
    (await heldAt(layer.folder, path))
      ? { path, root: layer.folder }
      : undefined
  );
  return {
    ...(shown && shown.folder !== now.folder ? { again: true } : {}),
    delegate: isWritten
      ? await versionOf(delegateTree(layer, path))
      : { kind: "gone" },
    isUnsure:
      yours.kind === "gone" ? isMaybeGone(layer, path) : !isStartKept(layer),
    isWritten,
    now,
    path,
    yours,
  };
};

/** What F changed too of what `step` changes: the path itself, or, where the delegate's file takes the place of a folder of F's, each path that would stay in that folder. */
const conflictsOf = async (scan: Scan, step: Step): Promise<Conflict[]> => {
  const { layer } = scan;
  const { change, taken } = step;
  if (change.change === "write" && taken && taken.stays.length > 0) {
    return await Promise.all(
      taken.stays.map((path) => conflictAt(layer, path, path === change.path))
    );
  }
  return isNamedSince(scan, change.path, step.called) ||
    (await changedInFolder(scan, change.path))
    ? [await conflictAt(layer, change.path)]
    : [];
};

/** Whether `called`, F's own name for its `rel` that the delegate spelled anew, is one someone else gave it since. */
const isNamedSince = (
  scan: Scan,
  rel: string,
  called: string | undefined
): boolean => called !== undefined && called !== leafOf(scan.begun(rel));

/** Each folder the delegate spelled anew that someone else did too ({@link isNamedSince}). */
const anewInBoth = async (
  scan: Scan,
  folders: readonly ChangedPath[]
): Promise<Conflict[]> => {
  const { layer } = scan;
  const both: Conflict[] = [];
  for (const { path } of folders) {
    if (isNamedSince(scan, path, await calledOtherwise(layer.folder, path))) {
      both.push(await conflictAt(layer, path));
    }
  }
  return both;
};

/** A conflict as it is shown. */
const shownAs = ({
  again,
  delegate,
  isUnsure,
  path,
  yours,
}: Conflict): WorkspaceConflict => ({
  ...(again ? { again } : {}),
  delegate,
  path,
  ...(isUnsure ? { unsure: true } : {}),
  yours,
});

/**
 * Whether the delegate settled `conflict`: F's version is still the one it
 * was shown, and it said since that its own takes the folder's place
 * ({@link namedBy}), in this hand-in or one before, or wrote another version
 * there. The same version handed in again says nothing, so it is asked again.
 */
const settled = (layer: Layer, conflict: Conflict): boolean => {
  const { isWritten, now, path } = conflict;
  const shown = layer.shown?.[path];
  return (
    layer.named?.[path] === now.folder ||
    (isWritten &&
      shown?.folder === now.folder &&
      shown.delegate !== now.delegate)
  );
};

/** `layer` with each conflict it was shown that `replace` names on record as named, with F's version it was shown (layer.ts `named`). */
const namedBy = (layer: Layer, replace: readonly string[]): Layer => {
  const isNamed = namedIn(layer.folder, replace);
  const named = Object.entries(layer.shown ?? {}).filter(([path]) =>
    isNamed(path)
  );
  return named.length === 0
    ? layer
    : {
        ...layer,
        named: {
          ...layer.named,
          ...Object.fromEntries(
            named.map(([path, { folder }]) => [path, folder])
          ),
        },
      };
};

/** Keeps what `replace` names of what workspace `id`'s delegate was shown, for a hand-in that is answered before anything is landed. `heard` is the last landing's answer the hub has. */
export const keepNamed = async (
  id: string,
  layer: Layer,
  replace: readonly string[],
  heard: string | null
): Promise<void> => {
  const { named } = namedBy(heardBy(layer, heard), replace);
  if (named !== layer.named) {
    await writeLayer(id, { ...layer, named });
  }
};

/** The path `said` names from F: itself, or its way from F where it is whole, with no part that stays or goes up; undefined for one outside F. */
const fromFolder = (folder: string, said: string): string | undefined => {
  const parts: string[] = [];
  for (const part of said.split("/")) {
    if (part === "..") {
      parts.pop();
    } else if (part !== "" && part !== ".") {
      parts.push(part);
    }
  }
  const path = parts.join("/");
  if (!said.startsWith("/")) {
    return path;
  }
  const whole = `/${path}`;
  return whole === folder ||
    whole.startsWith(folder === "/" ? "/" : `${folder}/`)
    ? wayFrom(folder, whole)
    : undefined;
};

/** Whether a path is one of `replace`, or in one, each as the delegate names it: from F, or whole, and as a conflict's words have it (core path-words.ts `pathWords`) or as it is. */
const namedIn = (
  folder: string,
  replace: readonly string[]
): ((path: string) => boolean) => {
  const named = replace.flatMap((words) =>
    [words, saidPath(words)].flatMap((said) => fromFolder(folder, said) ?? [])
  );
  return (path) =>
    named.some((one) => path === one || path.startsWith(`${one}/`));
};

/**
 * What workspace `id` changes in F, and its conflicts with F as it is now,
 * none of them shown by a landing yet: told as it is made again
 * (carry-back.ts).
 */
export const changesNow = async (
  id: string
): Promise<
  Pick<WorkspaceChanges, "conflicts"> & Pick<FolderWork, "changed" | "folders">
> => {
  const layer = await readLayer(id);
  if (!layer) {
    return { changed: [], conflicts: [], folders: [] };
  }
  const { anew, changed, folders } = await workOf(id, layer);
  const { conflicts } = await readChanges(id, layer);
  return { changed: [...anew, ...changed], conflicts, folders };
};

/** Workspace `id`'s change set and its conflicts with F as it is now. Read only: what a landing asks of them it asks all the same. */
export const readChanges = async (
  id: string,
  layer: Layer
): Promise<WorkspaceChanges> => {
  const set = await changeSetOf(id, layer);
  const { changed, refused, respelled } = set;
  const scan = scanOf(layer, respelled);
  const anew = await foldersAnew(layer, respelled);
  const conflicts = await Promise.all([
    anewInBoth(scan, anew),
    ...changed.map(async (change) =>
      conflictsOf(scan, await stepOf(scan, change))
    ),
  ]);
  return {
    folder: layer.folder,
    changed: [...anew, ...changed, ...foldersAs(set)],
    conflicts: conflicts.flat().map(shownAs),
    refused,
  };
};

/** Every file and folder in F's `rel`, whatever put it there: what goes when the delegate's file takes that folder's place and that is settled. */
const allOf = async (folder: string, rel: string): Promise<Taken> => {
  const taken: Taken = { files: [], folders: [], stays: [] };
  const down = async (path: string): Promise<void> => {
    const info = await entryIn(folder, path);
    if (!info?.isDirectory()) {
      if (info) {
        taken.files.push({ isSaved: true, path, stamp: stampOf(info) });
      }
      return;
    }
    for (const name of await namesAt(nameIn(folder, path))) {
      await down(nameIn(path, name));
    }
    taken.folders.push(path);
  };
  await down(rel);
  return taken;
};

/**
 * F's own `paths`, saved whole in a new carry of workspace `id` and flushed
 * to the disk; answers its folder. Throws, the carry gone again, when any of
 * them can't be.
 */
const saveFirst = async (
  id: string,
  folder: string,
  paths: readonly string[]
): Promise<string> => {
  const carry = carryFolder(id);
  try {
    const left = await copyWithLinks(
      folder,
      paths.map(bytesOf),
      join(carry, "replaced")
    );
    if (left.length > 0) {
      throw new Error(namedAndMore(left));
    }
    await writeFile(
      join(carry, "README.md"),
      carryWords.replacedReadme(id, folder, new Date().toISOString())
    );
    await flushedWhole(carry);
    return carry;
  } catch (error) {
    await rm(carry, { force: true, recursive: true });
    throw error;
  }
};

/** A path of F that changed between the landing's scan and its touching it: the landing stops there. */
class ChangedMeanwhile extends Error {
  readonly path: string;
  constructor(path: string, options?: ErrorOptions) {
    super(`${path} changed as it was being landed`, options);
    this.path = path;
  }
}

/** Codes of a folder that is no longer empty, or that something is mounted at: it stays. */
const STAYS = new Set(["ENOTEMPTY", "EEXIST", "EBUSY"]);

/** One landing under way: F as it is written, and what the writes leave noted as they go. */
interface Landing {
  /** The path of F it is at: where an error stops it. */
  at: string;
  readonly changed: ChangedPath[];
  /** What the step under way has taken from F: said as deleted when the step stops there, and what the step itself says once it is done. */
  readonly gone: string[];
  readonly landed: Record<string, string>;
  readonly layer: Layer;
  readonly left: string[];
  /** Each folder it made in F, its owner's alone until the files in it have landed, with the permissions the delegate's has ({@link opened}). */
  readonly made: FolderMode[];
  readonly refused: string[];
  readonly refuses: Refuses;
  /** Whether the delegate still has F's entry at a path by another name ({@link stillHad}). */
  readonly stillHas: (rel: string) => Promise<boolean>;
  readonly wrote: Record<string, string>;
}

/** Refuses to go on once F's `rel` is no longer `stamp`: asked right before it is touched. */
const look = async (
  { layer: { folder } }: Landing,
  rel: string,
  stamp: string
): Promise<void> => {
  isStill(await entryIn(folder, rel), rel, stamp);
};

/** Refuses to go on where `there`, what F has at `rel`, is no longer `stamp`. */
const isStill = (
  there: BigIntStats | undefined,
  rel: string,
  stamp: string
): void => {
  if ((there ? stampOf(there) : "gone") !== stamp) {
    throw new ChangedMeanwhile(rel);
  }
};

/** `act` in the folder of F that its `rel` is in, opened by each name on the way (own-tree.ts), so all of it is done in one and the same. Where that is no folder of F's any more, or a folder came where a file goes, F changed meanwhile. */
const inF = async <T>(
  landing: Landing,
  rel: string,
  act: (over: Folder, entry: string) => Promise<T>
): Promise<T> => {
  landing.at = rel;
  try {
    return await inItsFolder(landing.layer.folder, rel, false, act);
  } catch (error) {
    if (
      errnoCode(error) === "ENOENT" ||
      (error instanceof NotOwn && !isChanging(error))
    ) {
      throw new ChangedMeanwhile(rel, { cause: error });
    }
    throw error;
  }
};

/** Notes what the landing left at F's `rel` as its own (layer.ts `wrote`). */
const note = async (
  { layer: { folder }, wrote }: Landing,
  rel: string
): Promise<void> => {
  const info = await entryIn(folder, rel);
  if (info) {
    wrote[rel] = stampOf(info);
  }
};

/** The folder `rel` of F made with those above it, each it made noted: for its owner alone, as the delegate's own may be closed or read-only, and given that one's permissions last ({@link opened}). */
const makeUnder = async (landing: Landing, rel: string): Promise<void> => {
  // Most are there. What is written in one is so by each name on the way anyway ({@link inF}).
  if (rel && (await entryIn(landing.layer.folder, rel))?.isDirectory()) {
    return;
  }
  const parts = rel ? rel.split("/") : [];
  for (const [at] of parts.entries()) {
    const path = parts.slice(0, at + 1).join("/");
    if (!(await inF(landing, path, (over, entry) => over.stat(entry)))) {
      const mode = await delegateMode(landing.layer, path);
      await inFolder(landing, folderOf(path), () =>
        inF(landing, path, (over, entry) =>
          over.makeFolder(entry, mode === undefined ? undefined : MADE_MODE)
        )
      );
      if (mode !== undefined) {
        landing.made.push({ mode, path });
      }
      await note(landing, path);
    }
  }
};

/** What a folder a landing makes has until its files are in it: nobody but its owner reaches it. */
const MADE_MODE = 0o700;

/** Each of `folders` in F given its permissions, besides which it keeps what else its mode says, the inmost first, since one may be closed to its owner too; answers each with what it has now, for {@link Layer} `modes`. */
const opened = async (
  landing: Landing,
  folders: readonly FolderMode[]
): Promise<Record<string, number>> => {
  const { folder } = landing.layer;
  const modes: Record<string, number> = {};
  const depth = ({ path }: FolderMode): number => path.split("/").length;
  for (const { mode, path } of folders.toSorted(
    (a, b) => depth(b) - depth(a)
  )) {
    landing.at = path;
    if ((await entryIn(folder, path))?.isDirectory()) {
      await inItsFolder(folder, path, false, async (over, entry) => {
        const had = Number((await over.stat(entry))?.mode ?? 0) % 0o1_0000;
        await over.setMode(entry, had - (had % 0o1000) + mode);
      });
      modes[path] = mode;
    }
  }
  return modes;
};

/** The folders `steps` write into that F lacks, and those of `made`, each noted as it is made ({@link MADE_MODE}): one a landing cut short left so is the landing's own to open. */
const toMake = async (
  folder: string,
  steps: readonly Step[],
  made: readonly string[]
): Promise<Record<string, number>> => {
  const modes: Record<string, number> = {};
  const into = steps.flatMap(({ change }) =>
    change.change === "write" ? [folderOf(change.path)] : []
  );
  for (const inner of [...into, ...made]) {
    for (
      let over = inner;
      over && !(over in modes) && !(await entryIn(folder, over));
      over = folderOf(over)
    ) {
      modes[over] = MADE_MODE;
    }
  }
  return modes;
};

/** `act` on a name of F's folder `rel`; where that is closed to its owner, as one the delegate or the person made read-only is, with it open for that long. */
const inFolder = (
  { layer: { folder } }: Landing,
  rel: string,
  act: () => Promise<void>
): Promise<void> => whileOpen({ act, folders: [bytesOf(nameIn(folder, rel))] });

/** F's file or link `rel` gone, if it is still `stamp`. */
const takeFile = async (
  landing: Landing,
  rel: string,
  stamp: string
): Promise<void> => {
  await inFolder(landing, folderOf(rel), () =>
    inF(landing, rel, async (over, entry) => {
      isStill(await over.stat(entry), rel, stamp);
      await over.unlink(entry);
    })
  );
  landing.gone.push(rel);
  delete landing.wrote[rel];
};

/** F's folder `rel` gone, if nothing is left in it: whether it went. */
const takeFolder = async (landing: Landing, rel: string): Promise<boolean> => {
  try {
    await inFolder(landing, folderOf(rel), () =>
      inF(landing, rel, async (over, entry) => {
        if (await over.stat(entry)) {
          await over.removeFolder(entry);
        }
      })
    );
  } catch (error) {
    const code = errnoCode(error);
    if (code !== undefined && STAYS.has(code)) {
      return false;
    }
    throw error;
  }
  delete landing.wrote[rel];
  return true;
};

/** What goes of a folder the delegate deleted, file by file: one that changed since it was read stays, and is said. */
const takeDeleted = async (
  landing: Landing,
  { files, folders }: Taken
): Promise<void> => {
  for (const { path, stamp } of files) {
    if (await landing.stillHas(path)) {
      landing.left.push(path);
      continue;
    }
    try {
      await takeFile(landing, path, stamp);
    } catch (error) {
      if (!(error instanceof ChangedMeanwhile)) {
        throw error;
      }
      if (await entryIn(landing.layer.folder, path)) {
        landing.left.push(path);
      }
    }
  }
  for (const path of folders) {
    await takeFolder(landing, path);
  }
};

/** What goes of a folder the delegate's file takes the place of, all of it: anything that changed since, or came there, stops the landing. */
const takeReplaced = async (
  landing: Landing,
  { files, folders }: Taken
): Promise<void> => {
  for (const { path, stamp } of files) {
    await takeFile(landing, path, stamp);
  }
  for (const path of folders) {
    if (!(await takeFolder(landing, path))) {
      throw new ChangedMeanwhile(path);
    }
  }
};

/** What sets one landing's {@link stagingName}s apart from any other's. */
const newStaging = (): string => randomBytes(4).toString("hex");

/** What a landing of workspace `id` cut short left in its folder of files it had not renamed into their places gone from there ({@link halvesOf}). */
const halvesCleared = async (id: string, layer: Layer): Promise<void> => {
  const { folder, going = [], staging = "" } = layer;
  for (const half of await halvesOf(id, layer)) {
    try {
      await whileOpen({
        act: () => takeHalf(folder, half),
        folders: [bytesOf(nameIn(folder, folderOf(half)))],
      });
    } catch (error) {
      const whose = going.find(
        ({ path }) =>
          half === nameIn(folderOf(path), stagingName(leafOf(path), staging))
      );
      throw await stoppedBy(id, layer, error, whose?.path ?? half);
    }
  }
};

/** What of the delegate's own entry at `rel` tells why the system refused it: that it is a link, or closed to CawCo by its own permissions. */
const ownAt = async (
  layer: Layer,
  rel: string
): Promise<"closed" | "link" | undefined> => {
  const mine = delegateTree(layer, rel);
  if (!mine) {
    return;
  }
  const at = diskName(nameIn(mine.root, mine.path));
  try {
    if ((await lstat(at)).isSymbolicLink()) {
      return "link";
    }
    await access(at, constants.R_OK);
  } catch (error) {
    return errnoCode(error) === "EACCES" ? "closed" : undefined;
  }
};

/** `thrown`, which stopped a landing of workspace `id` at F's `path`, or, with none, as it saved F's own versions, as its delegate is told of it, and on record as `layer` is (layer.ts `stopped`). */
const stoppedBy = async (
  id: string,
  layer: Layer,
  thrown: unknown,
  path: string | undefined,
  before = layer.stopped
): Promise<Error> => {
  const { folder, going = [] } = layer;
  warn(
    `[workspace] ${id}: its landing in ${folder} stopped at ${path === undefined ? "what it saves first" : pathWords(path)}: ${errorText(thrown)}`
  );
  const stop =
    path === undefined
      ? stopSaving(thrown)
      : stopAt(thrown, path, await ownAt(layer, path));
  const stopped = { path: path ?? "", why: `${stop.sort}: ${stop.said}` };
  await writeLayer(id, { ...layer, stopped });
  const isAgain = before?.path === stopped.path && before.why === stopped.why;
  return new Error(
    folderConflictWords.stopped(
      { ...stop, isAgain, path },
      partOf(layer, going),
      folder
    ),
    { cause: thrown }
  );
};

/**
 * The delegate's file or link at `rel` written beside its place in F and
 * renamed over it, so F never holds half of it, its permissions and times
 * kept. It is read as the delegate's own entry and whole, since the delegate
 * may be writing it, and takes its place only where F has there what it had
 * (`stands`), in the very folder it was written in.
 */
const put = async (
  landing: Landing,
  rel: string,
  stands: string
): Promise<void> => {
  const { layer } = landing;
  landing.at = rel;
  const from = delegateTree(layer, rel);
  if (!from) {
    throw new Error(`${rel} is in no tree of the workspace's`);
  }
  await makeUnder(landing, folderOf(rel));
  const half = stagingName(leafOf(rel), layer.staging ?? newStaging());
  const when = (there: BigIntStats | undefined): void =>
    isStill(there, rel, stands);
  const lay = (): Promise<void> =>
    inFolder(landing, folderOf(rel), () =>
      withEntry(from.root, from.path, (made, { atime, mtime }) =>
        inF(landing, rel, (over, entry) =>
          laid(
            over,
            entry,
            rel,
            "link" in made
              ? { ...made, half, when }
              : {
                  ...made,
                  dress: (file) => file.utimes(atime, mtime),
                  half,
                  when,
                }
          )
        )
      )
    );
  await steady(lay);
  await note(landing, rel);
};

/** F's entry at `rel` called that, as the delegate calls it: one rename, so what it holds is there throughout. */
const callAnew = async (landing: Landing, rel: string): Promise<void> => {
  await inFolder(landing, folderOf(rel), async () => {
    // Whether the folder it is in is F's own still.
    await inF(landing, rel, (over, entry) => over.stat(entry));
    await calledIn(landing.layer.folder, rel);
  });
  await note(landing, rel);
};

const landStep = async (landing: Landing, step: Step): Promise<void> => {
  const { called, change, isReplaced, isRespelled, stands, taken } = step;
  const { path } = change;
  if (await landing.refuses(path)) {
    landing.refused.push(path);
    return;
  }
  const stamp = await versionStamp(landing.layer, path);
  if (change.change === "write") {
    if (taken) {
      await takeReplaced(landing, taken);
    }
    await (isRespelled
      ? look(landing, path, stands)
      : put(landing, path, stands));
    if (called !== undefined) {
      await callAnew(landing, path);
    }
  } else if (taken) {
    await takeDeleted(landing, taken);
  } else if (!isReplaced && (await landing.stillHas(path))) {
    landing.left.push(path);
    return;
  } else {
    await takeFile(landing, path, stands);
    if (isReplaced) {
      await makeUnder(landing, path);
    }
  }
  landing.landed[path] = stamp;
  landing.changed.push(change);
  landing.gone.length = 0;
};

/** `steps` landed in order; the path of F that changed on the way, which stopped it there, or nothing when all of them did. */
const landSteps = async (
  landing: Landing,
  steps: readonly Step[],
  anew: readonly ChangedPath[]
): Promise<string | undefined> => {
  try {
    // A folder before what is in it, so that every step finds F by the delegate's names.
    for (const { path } of anew) {
      await callAnew(landing, path);
    }
    for (const step of inOrder(steps)) {
      await landStep(landing, step);
    }
  } catch (error) {
    landing.changed.push(
      ...landing.gone.map((path) => ({ change: "delete" as const, path }))
    );
    if (error instanceof ChangedMeanwhile) {
      return error.path;
    }
    throw error;
  }
};

/** The steps in the order they land: what a folder takes the place of goes first, which a link would lead elsewhere; then every write; then the deletions, deepest first. */
const inOrder = (steps: readonly Step[]): Step[] => {
  const depth = ({ change }: Step): number => change.path.split("/").length;
  return [
    ...steps.filter((one) => one.isReplaced),
    ...steps.filter((one) => one.change.change === "write"),
    ...steps
      .filter((one) => one.change.change === "delete" && !one.isReplaced)
      .sort((a, b) => depth(b) - depth(a)),
  ];
};

/**
 * What the landing of `steps` replaces of F's own, each path once: every
 * settled conflict F has a version of first, then each file or link nothing
 * tells to be what the delegate began with (layer.ts `Stands`).
 */
const toSave = async (
  layer: Layer,
  steps: readonly Step[],
  conflicts: readonly Conflict[]
): Promise<string[]> => {
  const paths = new Set(
    conflicts.flatMap(({ now, path }) => (now.folder === "gone" ? [] : [path]))
  );
  for (const { change, isSaved: isOwnSaved, taken } of steps) {
    if (isOwnSaved) {
      paths.add(change.path);
    }
    for (const { isSaved, path } of taken?.files ?? []) {
      if (isSaved) {
        paths.add(path);
      }
    }
  }
  const there = await Promise.all(
    [...paths].map((path) => heldAt(layer.folder, path))
  );
  const held = new Set([...paths].filter((_, at) => there[at]));
  // One in a folder that is saved whole is saved with it.
  const isIn = (path: string): boolean => {
    const over = folderOf(path);
    return over !== "" && (held.has(over) || isIn(over));
  };
  return [...held].filter((path) => !isIn(path));
};

/** The files F has no more that a landing puts back there, each settled by the delegate so. One F may never have had is none. */
const backBy = (
  read: readonly { conflicts: readonly Conflict[]; step: Step }[]
): string[] =>
  read.flatMap(({ conflicts, step: { change } }) =>
    change.change === "write" &&
    conflicts.some(
      ({ isUnsure, now, path }) =>
        path === change.path && now.folder === "gone" && !isUnsure
    )
      ? [change.path]
      : []
  );

/** What landings did that no report the hub has says yet, when they did nothing. */
const NOTHING_DONE: NonNullable<Layer["landings"]> = {
  changed: [],
  left: [],
  told: 0,
};

/**
 * `layer` as the hub knows its landings, which had the answer `heard` last
 * (null: none): a finished landing it has is over, what it replaced named and
 * what it showed settled; a conflict it has is shown. An answer it does not
 * have leaves all it said to be said again.
 */
const heardBy = (layer: Layer, heard: string | null): Layer => {
  const { said, ...rest } = layer;
  if (!said || said.id !== heard) {
    return rest;
  }
  const { landings = NOTHING_DONE } = rest;
  return said.finished
    ? {
        ...rest,
        kept: undefined,
        landings: undefined,
        named: undefined,
        shown: undefined,
        stopped: undefined,
      }
    : {
        ...rest,
        landings: { ...landings, told: landings.changed.length },
        shown: { ...rest.shown, ...said.shown },
      };
};

/** Whether F has `change` as the delegate has it now. Else it never got there, and the delegate took it back since: what F has there is someone else's. */
const isPut = async (
  layer: Layer,
  { change, path }: ChangedPath
): Promise<boolean> => {
  const [theirs, mine] = [
    await entryIn(layer.folder, path),
    await versionStamp(layer, path),
  ];
  if (change === "delete") {
    return theirs === undefined && mine === "gone";
  }
  if (theirs?.isDirectory()) {
    // A folder's new spelling.
    return (
      mine === "folder" &&
      (await calledOtherwise(layer.folder, path)) === undefined
    );
  }
  return (
    theirs !== undefined &&
    mine !== "gone" &&
    !(await differsFromFolder(layer, path))
  );
};

/**
 * `layer` with what of a landing cut short had gone by then counted: each path
 * it was putting in F that is no change of the delegate's any more (`open`),
 * as F has what the delegate has ({@link isPut}).
 * It is that landing's, as one that finished notes its own: no one else's
 * change (`wrote`), the folders the delegate made with it, and in a copy's
 * base. The others stay `going`, until a landing ends whole.
 */
const cutShort = async (
  layer: Layer,
  open: ReadonlySet<string>
): Promise<Layer> => {
  const { going = [], landings = NOTHING_DONE, ...rest } = layer;
  const went: ChangedPath[] = [];
  for (const change of going) {
    if (!open.has(change.path) && (await isPut(layer, change))) {
      went.push(change);
    }
  }
  const still = layer.going?.filter((one) => !went.includes(one));
  if (went.length === 0) {
    return { ...rest, going: still, landings };
  }
  const landed = { ...layer.landed };
  const wrote = { ...layer.wrote };
  for (const { path } of went) {
    const info = await entryIn(layer.folder, path);
    landed[path] = await versionStamp(layer, path);
    if (info) {
      wrote[path] = stampOf(info);
    } else {
      delete wrote[path];
    }
    for (let over = folderOf(path); over; over = folderOf(over)) {
      const folder =
        over in wrote ? undefined : await entryIn(layer.folder, over);
      if (folder?.isDirectory() && (await isDelegates(layer, over))) {
        wrote[over] = stampOf(folder);
      }
    }
  }
  const behind = [
    ...(layer.behind ?? []),
    ...(await landedInBase(layer, went, [], [])),
  ];
  return {
    ...rest,
    behind: behind.length > 0 ? behind : undefined,
    going: still,
    landed,
    landings: { ...landings, changed: [...landings.changed, ...went] },
    wrote,
  };
};

/** The paths of `changed`, each once, as it went last. */
const asLast = (changed: readonly ChangedPath[]): ChangedPath[] => [
  ...new Map(changed.map((one) => [one.path, one])).values(),
];

/** How far the landings of `layer` have come that are not whole yet, `owed` what is not in F; undefined where nothing is. */
const partOf = (
  { landings = NOTHING_DONE }: Layer,
  owed: readonly Pick<ChangedPath, "path">[]
): LandedPart | undefined => {
  const open = new Set(owed.map(({ path }) => path));
  const there = new Set(
    landings.changed.map(({ path }) => path).filter((path) => !open.has(path))
  ).size;
  return there > 0 ? { there, total: there + open.size } : undefined;
};

/**
 * A landing's answer, kept as said (`layer.said`) before it is given:
 * finished, all that no report the hub has says; held off, what went since the
 * last answer it has, and how far that is, `owed` what is still to go.
 */
const answered = async (
  id: string,
  layer: Layer,
  { refused, unsure }: Pick<ChangeSet, "refused" | "unsure">,
  conflicts: readonly Conflict[],
  owed: readonly Pick<ChangedPath, "path">[]
): Promise<WorkspaceLanded> => {
  const { folder, kept, landings = NOTHING_DONE } = layer;
  const finished = conflicts.length === 0;
  const changed = asLast(
    finished ? landings.changed : landings.changed.slice(landings.told)
  );
  const written = new Set(
    changed.flatMap(({ change, path }) => (change === "write" ? [path] : []))
  );
  const back = [...new Set(landings.back)].filter((one) => written.has(one));
  const part = finished ? undefined : partOf(layer, owed);
  const answer = randomBytes(8).toString("hex");
  await writeLayer(id, {
    ...layer,
    said: {
      finished,
      id: answer,
      shown: Object.fromEntries(conflicts.map(({ now, path }) => [path, now])),
    },
  });
  return {
    answer,
    changed,
    conflicts: conflicts.map(shownAs),
    folder,
    ...(kept ? { kept } : {}),
    ...(finished ? { left: [...new Set(landings.left)].sort() } : {}),
    ...(part ? { part } : {}),
    ...(finished && back.length > 0 ? { back } : {}),
    refused: [...refused],
    ...(unsure.length > 0 ? { unsure: [...unsure] } : {}),
  };
};

/** Workspace `id`'s `layer` with what its record lacks of F as the work began, which the hub says began at `began`: on record from then on (layer.ts `begunAsTold`). */
export const startedAsTold = async (
  id: string,
  layer: Layer,
  began: number | undefined
): Promise<Layer> => {
  const told = await begunAsTold(layer, began, async () => {
    const { changed } = await changeSetOf(id, layer);
    return changed.flatMap(({ change, path }) =>
      change === "write" ? [path] : []
    );
  });
  if (told !== layer) {
    await writeLayer(id, told);
  }
  return told;
};

/**
 * Lands workspace `id`'s change set in F (above), `replace` the paths its
 * delegate says its own version takes the folder's place at. Any conflict not
 * settled refuses the whole set, nothing written; one met on the way stops it
 * there, what landed before it landed. A run cut short is safe to run again:
 * each step is whole, and what F already has is no change. `heard` is the
 * last answer the hub has ({@link heardBy}).
 */
export const landChanges = async (
  id: string,
  found: Layer,
  replace: readonly string[],
  heard: string | null
): Promise<WorkspaceLanded> => {
  const before = await caughtUp(id, found);
  await halvesCleared(id, before);
  const { folder } = before;
  const set = await changeSetOf(id, before);
  const layer = await cutShort(
    namedBy(heardBy(before, heard), replace),
    new Set([
      ...[...set.changed, ...set.respelled].map(({ path }) => path),
      ...set.refused,
    ])
  );
  const scan = scanOf(layer, set.respelled);
  const refuses = await refuser(folder, await leftOutOf(id, layer), undefined);
  const { anew, named } = await toCall(scan, set.respelled, refuses);
  const read = await readSteps(id, scan, set.changed);
  const conflicts = read.flatMap((one) => one.conflicts);
  const open = [...named, ...conflicts].filter((one) => !settled(layer, one));
  if (open.length > 0) {
    return await answered(id, layer, set, open, [
      ...set.changed,
      ...set.respelled,
    ]);
  }
  // A settled folder of F's goes whole for the delegate's file.
  const steps = await Promise.all(
    read.map(async ({ conflicts: its, step }) =>
      step.taken && its.length > 0
        ? { ...step, taken: await allOf(folder, step.change.path) }
        : step
    )
  );
  const done = layer.landings ?? NOTHING_DONE;
  await keepWritten("folder", [folder]);
  const saved = await withSaved(
    id,
    layer,
    {
      ...layer,
      landings: { ...done, back: [...(done.back ?? []), ...backBy(read)] },
      going: [...anew, ...steps.map(({ change }) => change)],
      staging: newStaging(),
      modes: {
        ...layer.modes,
        ...set.modes,
        ...(await toMake(folder, steps, set.made)),
      },
      places: { ...layer.places, ...set.places, ...scan.places },
    },
    await toSave(layer, steps, conflicts)
  );
  const landing: Landing = {
    at: "",
    changed: [],
    gone: [],
    landed: { ...saved.landed },
    layer: saved,
    left: [],
    made: [],
    refused: [],
    refuses,
    stillHas: stillHad(saved),
    wrote: { ...saved.wrote },
  };
  const { changed, landed, left, refused, wrote } = landing;
  const { landings = NOTHING_DONE } = saved;
  /** The folders it made, and F's whose names or permissions it changed: no file of a copy's base ({@link landedInBase}). */
  const folders: ChangedPath[] = [];
  let modes = saved.modes ?? {};
  let behind = layer.behind ?? [];
  let isWhole = false;
  /** What of `going` is not in F yet. */
  const still = (): ChangedPath[] => {
    const there = new Set([...changed, ...folders].map(({ path }) => path));
    return (saved.going ?? []).filter(({ path }) => !there.has(path));
  };
  /** The layer as the steps so far left it. */
  const now = (): Layer => ({
    ...saved,
    behind: behind.length > 0 ? behind : undefined,
    modes,
    ...(isWhole
      ? { named: undefined, stopped: undefined }
      : withoutTaken(saved, landing.gone)),
    going: isWhole ? undefined : still(),
    staging: isWhole ? undefined : saved.staging,
    landed,
    landings: {
      ...landings,
      changed: [...landings.changed, ...changed, ...folders],
      left: [...landings.left, ...set.left, ...left],
    },
    wrote,
  });
  let met: string | undefined;
  let stopped: { at: string; error: unknown } | undefined;
  try {
    met = await landSteps(landing, steps, anew);
    if (met === undefined) {
      for (const path of set.made) {
        await makeUnder(landing, path);
      }
      modes = { ...modes, ...(await opened(landing, set.folders)) };
      folders.push(...foldersAs(set));
      isWhole = true;
    }
  } catch (error) {
    stopped = { at: landing.at, error };
  }
  try {
    modes = { ...modes, ...(await opened(landing, landing.made)) };
  } catch (error) {
    // Those it left closed are on record as its own to open ({@link toMake}).
    stopped ??= { at: landing.at, error };
  }
  folders.push(...(await landedNames(layer, anew)));
  // Whatever stopped it: what it wrote is no one else's change.
  await writeLayer(id, now());
  const landedNow = new Set([...folders, ...changed].map(({ path }) => path));
  const missed = await landedInBase(
    layer,
    changed,
    folders,
    set.respelled.filter(({ path }) => landedNow.has(path))
  );
  if (missed.length > 0) {
    behind = [...new Set([...behind, ...missed])];
    await writeLayer(id, now());
  }
  if (stopped) {
    const { at, error } = stopped;
    throw await stoppedBy(id, now(), error, at, layer.stopped);
  }
  return await answered(
    id,
    now(),
    { refused: [...set.refused, ...refused], unsure: set.unsure },
    // What was replaced is said again by the landing that finishes, which the parent reads.
    met === undefined
      ? []
      : [{ ...(await conflictAt(now(), met)), isUnsure: false }],
    still()
  );
};

/** Of what a delegate was shown and named (layer.ts `shown`, `named`), all but where the landing itself took some of F's version (`gone`): that is no one's change, and is shown as it is now. */
const withoutTaken = (
  { named, shown }: Layer,
  gone: readonly string[]
): Pick<Layer, "named" | "shown"> => {
  const isWhole = ([path]: [string, unknown]): boolean =>
    !gone.some((one) => one === path || one.startsWith(`${path}/`));
  return {
    named: named && Object.fromEntries(Object.entries(named).filter(isWhole)),
    shown: shown && Object.fromEntries(Object.entries(shown).filter(isWhole)),
  };
};

/** What reading one path came to, when it could not be. */
class Unread extends Error {
  readonly path: string;
  constructor(path: string, options: ErrorOptions) {
    super(`${path} could not be read`, options);
    this.path = path;
  }
}

/** The step of each of `changed`, and its conflicts. One that can't be read stops the landing there. */
const readSteps = async (
  id: string,
  scan: Scan,
  changed: readonly ChangedPath[]
): Promise<{ conflicts: Conflict[]; step: Step }[]> => {
  try {
    return await Promise.all(
      changed.map(async (change) => {
        try {
          const step = await stepOf(scan, change);
          return { conflicts: await conflictsOf(scan, step), step };
        } catch (error) {
          throw new Unread(change.path, { cause: error });
        }
      })
    );
  } catch (error) {
    throw error instanceof Unread
      ? await stoppedBy(id, scan.layer, error.cause, error.path)
      : error;
  }
};

/** The folders the delegate spelled anew that F's are to be called by, `anew`, but those no delegate may touch; and those someone else spelled anew too, each a conflict. */
const toCall = async (
  scan: Scan,
  respelled: readonly Respelled[],
  refuses: Refuses
): Promise<{ anew: ChangedPath[]; named: Conflict[] }> => {
  const anew: ChangedPath[] = [];
  for (const change of await foldersAnew(scan.layer, respelled)) {
    if (!(await refuses(change.path))) {
      anew.push(change);
    }
  }
  return { anew, named: await anewInBoth(scan, anew) };
};

/** Those of the folders `anew` that F calls so now. */
const landedNames = async (
  { folder }: Layer,
  anew: readonly ChangedPath[]
): Promise<ChangedPath[]> => {
  const landed: ChangedPath[] = [];
  for (const change of anew) {
    if ((await calledOtherwise(folder, change.path)) === undefined) {
      landed.push(change);
    }
  }
  return landed;
};

/** `layer`, which was `before`, with F's own `paths` saved in a carry, on record before F changes, so a landing cut short still says what it did and names it. */
const withSaved = async (
  id: string,
  before: Layer,
  layer: Layer,
  paths: string[]
): Promise<Layer> => {
  if (paths.length === 0) {
    await writeLayer(id, layer);
    return layer;
  }
  let carry: string;
  try {
    carry = await saveFirst(id, layer.folder, paths);
  } catch (error) {
    throw await stoppedBy(id, before, error, undefined);
  }
  const saved = { ...layer, kept: [...(layer.kept ?? []), { carry, paths }] };
  await writeLayer(id, saved);
  return saved;
};

/**
 * A copy's base, brought to what just landed: each of `respelled` called what
 * the copy calls it, each written path cloned from the copy, each deleted one
 * removed, so what landed is no change of the delegate's from then on. The
 * deletions go first: a disk may open for a name that is gone the file written
 * under another. Nothing for a Linux view, which keeps no base.
 */
const landedInBase = async (
  layer: Layer,
  changed: readonly ChangedPath[],
  folders: readonly ChangedPath[],
  respelled: readonly Respelled[]
): Promise<string[]> => {
  const { base } = layer;
  if (layer.form === "copy" && base) {
    for (const { path, was } of respelled) {
      const then = nameIn(folderOf(path), was);
      if (await heldAt(base, then)) {
        await rename(
          diskName(nameIn(base, then)),
          diskName(nameIn(base, path))
        );
      }
    }
    return await basedOn(
      base,
      layer.path,
      ["delete", "write"].flatMap((change) =>
        changed.flatMap((each) => (each.change === change ? [each.path] : []))
      ),
      folders.map(({ path }) => path)
    );
  }
  return [];
};
