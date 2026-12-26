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
 * What a landing came to stays with the layer until the hub has it: the hub
 * may stop before it hears the answer, and this agent before it gives it. So
 * each landing is told which answer the hub had last, and gives again, with
 * its own, all that no report the hub has says ({@link heardBy}): what went,
 * what was replaced and where it is kept, and what was left. A conflict in an
 * answer the hub never had was shown to no one, and is asked again.
 */
import { createHash, randomBytes } from "node:crypto";
import {
  lstat,
  readFile,
  rename,
  rm,
  rmdir,
  symlink,
  unlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { errnoCode } from "@cawco/core/absent";
import { saidPath } from "@cawco/core/path-words";
import { carryWords } from "@cawco/core/words/carry";
import type {
  ChangedPath,
  ChangeVersion,
  WorkspaceChanges,
  WorkspaceConflict,
  WorkspaceLanded,
} from "@cawco/core/workspace/controls";
import { namedAndMore } from "@cawco/providers/names";
import {
  bytesOf,
  folderMadeAt,
  namesAt,
  onDisk,
  targetAt,
  whileOpen,
} from "./byte-names";
import { carryFolder, copyWithLinks, flushedWhole } from "./carry";
import {
  asItself,
  givenMode,
  isClosedFile,
  openedWay,
  whileRead,
} from "./closed-entries";
import { setTags, tagsAt, tagsOn } from "./entry-tags";
import type { FileAttribute } from "./file-attributes";
import { isLockedAt, liftLocks, setLocks } from "./file-locks";
import {
  basedOn,
  type ChangeSet,
  calledIn,
  caughtUp,
  changedInFolder,
  changeSetOf,
  delegateFile,
  delegateMode,
  differsFromFolder,
  entryIn,
  type FolderWork,
  fileStands,
  foldersAnew,
  foldersAs,
  halvesOf,
  heldAt,
  isDelegates,
  isFolderNow,
  isWhiteout,
  isWrote,
  type Layer,
  leftOutOf,
  nameAt,
  type Refuses,
  type Respelled,
  readableTags,
  readLayer,
  refuser,
  type Scan,
  scanOf,
  stagingName,
  stampOf,
  stillHad,
  type Tagged,
  type Taken,
  tagsToBe,
  takenWith,
  versionStamp,
  workOf,
  writeLayer,
} from "./layer";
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

/** One version of `path` as a conflict shows it: gone, a link, a folder, binary or too large, or its text. */
const versionOf = async (path: string | undefined): Promise<ChangeVersion> => {
  const info = path
    ? await lstat(diskName(path), { bigint: true }).catch(() => undefined)
    : undefined;
  if (!(path && info) || isWhiteout(info)) {
    return { kind: "gone" };
  }
  if (info.isSymbolicLink()) {
    return { kind: "link", target: await targetAt(path) };
  }
  if (info.isDirectory()) {
    return { kind: "folder" };
  }
  const bytes = Number(info.size);
  if (bytes > VERSION_TEXT_LIMIT) {
    return { kind: "large", bytes };
  }
  const read = await readFile(diskName(path)).catch((error: unknown) => {
    if (errnoCode(error) !== "EACCES") {
      throw error;
    }
  });
  // One of the folder's that its owner has closed: what it is, not what it says.
  return read === undefined || read.includes(0)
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
  const from = delegateFile(layer, rel);
  if (!from || stamp === "gone" || stamp === "folder") {
    return stamp;
  }
  const info = asItself(from, await lstat(diskName(from), { bigint: true }));
  return createHash("sha256")
    .update(`${info.mode}\0`)
    .update(
      info.isSymbolicLink()
        ? nameBytes(await targetAt(from))
        : await readFile(diskName(from))
    )
    .digest("hex");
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
interface Conflict extends WorkspaceConflict {
  /** Whether only the system told that it is locked, as a landing touched it. */
  readonly isRefused?: boolean;
  /** Whether the delegate can settle it by what it writes there: not where its file takes the place of a folder that holds the path. */
  readonly isWritten: boolean;
  /** The delegate's version now, and F's ({@link contentStamp}, {@link treeStamp}). */
  readonly now: { readonly delegate: string; readonly folder: string };
}

const conflictAt = async (
  layer: Layer,
  path: string,
  isWritten = true
): Promise<Conflict> => ({
  delegate: isWritten
    ? await versionOf(delegateFile(layer, path))
    : { kind: "gone" },
  isWritten,
  now: {
    delegate: isWritten ? await contentStamp(layer, path) : "gone",
    folder: await treeStamp(layer.folder, path),
  },
  path,
  yours: await versionOf(
    (await heldAt(layer.folder, path)) ? nameIn(layer.folder, path) : undefined
  ),
});

/** What F changed too of what `step` changes ({@link changedToo}), and what of it is locked there: found before a landing writes anything. */
const conflictsOf = async (scan: Scan, step: Step): Promise<Conflict[]> => {
  const { layer } = scan;
  const { path } = step.change;
  const both = await changedToo(scan, step);
  const locked = new Set(await lockedIn(scan, step));
  const known = new Set(both.map((one) => one.path));
  const alone = [...locked].filter((one) => !known.has(one));
  return [
    ...both.map((one) =>
      locked.has(one.path) ? { ...one, locked: true as const } : one
    ),
    ...(await Promise.all(
      alone.map(async (one) => ({
        ...(await conflictAt(layer, one, one === path)),
        locked: true as const,
      }))
    )),
  ];
};

/** What of F's `step` replaces, deletes or renames that is locked there (file-locks.ts), but for what a landing of this workspace left so: that lock is the delegate's ({@link unlocked}). A lock on the folder it is in keeps nobody out: that is lifted for the step ({@link inFolder}). */
const lockedIn = async (scan: Scan, step: Step): Promise<string[]> => {
  const { layer } = scan;
  const { change, stands, taken } = step;
  const goes =
    taken && change.change === "write" && taken.stays.length > 0
      ? await allOf(layer.folder, change.path)
      : taken;
  const locked: string[] = [];
  for (const path of [
    ...(stands === "gone" ? [] : [change.path]),
    ...(goes?.files.map((one) => one.path) ?? []),
    ...(goes?.folders ?? []),
  ]) {
    const info = await entryIn(layer.folder, path);
    const isOurs = info !== undefined && isWrote(scan, path, info);
    const isHeld =
      isLockedAt(onDisk(bytesOf(nameIn(layer.folder, path)))) ||
      (info?.isFile() === true && isClosedFile(Number(info.mode % 0o1_0000n)));
    if (isHeld && !isOurs) {
      locked.push(path);
    }
  }
  const shown = layer.shown?.[change.path];
  const isRefused =
    shown?.refused === true &&
    shown.folder === (await treeStamp(layer.folder, change.path));
  return isRefused ? [change.path] : locked;
};

/** What F changed too of what `step` changes: the path itself, or, where the delegate's file takes the place of a folder of F's, each path that would stay in that folder. */
const changedToo = async (scan: Scan, step: Step): Promise<Conflict[]> => {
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

/** Each folder the delegate spelled anew that someone else did too ({@link isNamedSince}), or that is locked there. */
const anewInBoth = async (
  scan: Scan,
  folders: readonly ChangedPath[]
): Promise<Conflict[]> => {
  const { layer } = scan;
  const both: Conflict[] = [];
  for (const { path } of folders) {
    if (isLockedAt(onDisk(bytesOf(nameIn(layer.folder, path))))) {
      both.push({ ...(await conflictAt(layer, path)), locked: true });
    } else if (
      isNamedSince(scan, path, await calledOtherwise(layer.folder, path))
    ) {
      both.push(await conflictAt(layer, path));
    }
  }
  return both;
};

/** A conflict as it is shown. */
const shownAs = ({
  delegate,
  locked,
  path,
  yours,
}: Conflict): WorkspaceConflict => ({
  delegate,
  ...(locked ? { locked } : {}),
  path,
  yours,
});

/**
 * Whether the delegate settled `conflict`: it was shown it, F's version is
 * still the one it was shown, and since then it wrote another version there,
 * or it says its own takes the folder's place (`replaces`). The same version
 * handed in again says nothing, so it is asked again. But one that is locked
 * there is settled once it was shown: it stays as it is, and is named.
 */
const settled = (
  layer: Layer,
  conflict: Conflict,
  replaces: (path: string) => boolean
): boolean => {
  const { isWritten, locked = false, now, path } = conflict;
  const shown = layer.shown?.[path];
  return (
    shown !== undefined &&
    shown.folder === now.folder &&
    (locked || replaces(path) || (isWritten && shown.delegate !== now.delegate))
  );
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
 * (carry-back.ts). `marked`: the folders that are changed by themselves, and
 * what is changed in its tags.
 */
export const changesNow = async (
  id: string
): Promise<
  Pick<WorkspaceChanges, "conflicts"> &
    Pick<FolderWork, "changed"> & { marked: ChangedPath[] }
> => {
  const layer = await readLayer(id);
  if (!layer) {
    return { changed: [], conflicts: [], marked: [] };
  }
  const { anew, changed, folders, tagged } = await workOf(id, layer);
  const { conflicts } = await readChanges(id, layer);
  return {
    changed: [...anew, ...changed],
    // A lock is no change of the folder's: a landing says it.
    conflicts: conflicts.filter(({ locked }) => !locked),
    marked: [
      ...folders,
      ...tagged.map((path) => ({ change: "write" as const, path })),
    ],
  };
};

/** Workspace `id`'s change set and its conflicts with F as it is now. Read only: what a landing asks of them it asks all the same. */
export const readChanges = (
  id: string,
  layer: Layer
): Promise<WorkspaceChanges> => whileRead(id, () => changesRead(id, layer));

const changesRead = async (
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
    changed: [
      ...anew,
      ...changed,
      ...foldersAs({
        folders: toDress(set),
        made: set.made,
      }),
    ],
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
    throw new Error(
      carryWords.replacedUnsaved(
        folder,
        error instanceof Error ? error.message : String(error)
      ),
      { cause: error }
    );
  }
};

/** A path of F that changed between the landing's scan and its touching it: the landing stops there. */
class ChangedMeanwhile extends Error {
  readonly path: string;
  constructor(path: string) {
    super(`${path} changed as it was being landed`);
    this.path = path;
  }
}

/** What the system answers of an entry nobody may replace or delete: locked, by something no reading of it had told. */
const HELD_FAST = new Set(["EPERM", "EACCES"]);

/** The system let nobody change what the landing touched in F ({@link HELD_FAST}): the landing stops there. */
class HeldFast extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
  }
}

/** Codes of a folder that is no longer empty, or that something is mounted at: it stays. */
const STAYS = new Set(["ENOTEMPTY", "EEXIST", "EBUSY"]);

/** One landing under way: F as it is written, and what the writes leave noted as they go. */
interface Landing {
  readonly changed: ChangedPath[];
  /** What the step under way has taken from F: said as deleted when the step stops there, and what the step itself says once it is done. */
  readonly gone: string[];
  /** The workspace's. */
  readonly id: string;
  readonly landed: Record<string, string>;
  readonly layer: Layer;
  readonly left: string[];
  /** Each folder it made in F, its owner's alone until the files in it have landed, with the permissions and tags the delegate's has ({@link dressed}). */
  readonly made: Dressed[];
  /** What F's folders have for permissions, and for tags, by path, as it left them ({@link Layer}). */
  readonly modes: Record<string, number>;
  readonly refused: string[];
  readonly refuses: Refuses;
  /** Whether the delegate still has F's entry at a path by another name ({@link stillHad}). */
  readonly stillHas: (rel: string) => Promise<boolean>;
  readonly tags: Record<string, FileAttribute[]>;
  /** The tags F's entry at a path has once the delegate's is there. */
  readonly tagsOf: (rel: string) => Promise<FileAttribute[]>;
  /** The folders whose permissions stay ({@link ChangeSet} `unsure`). */
  readonly unsure: string[];
  /** What it could not tag. */
  readonly untagged: string[];
  readonly wrote: Record<string, string>;
}

/** Refuses to go on once F's `rel` is no longer `stamp`: asked right before it is touched. */
const look = async (
  { layer: { folder } }: Landing,
  rel: string,
  stamp: string
): Promise<void> => {
  const info = await entryIn(folder, rel);
  if ((info ? stampOf(info) : "gone") !== stamp) {
    throw new ChangedMeanwhile(rel);
  }
};

/** Refuses to go on where the folder F's `rel` is in is not F's own: a link put there since leads to another. */
const inOwnFolder = async (
  { layer: { folder } }: Landing,
  rel: string
): Promise<void> => {
  const over = folderOf(rel);
  if (over && !(await entryIn(folder, over))?.isDirectory()) {
    throw new ChangedMeanwhile(rel);
  }
};

/** Notes what the landing left at F's `rel` as its own, and the tags it has there (layer.ts `wrote`, `tags`). */
const note = async (
  { layer: { folder }, tags, wrote }: Landing,
  rel: string
): Promise<void> => {
  const info = await entryIn(folder, rel);
  if (info) {
    wrote[rel] = stampOf(info);
    tags[rel] = readableTags(nameIn(folder, rel)) ?? [];
  }
};

/** The folder `rel` of F made with those above it, each it made noted: for its owner alone, as the delegate's own may be closed or read-only, and given that one's permissions and tags last ({@link dressed}). */
const makeUnder = async (landing: Landing, rel: string): Promise<void> => {
  const parts = rel ? rel.split("/") : [];
  for (const [at] of parts.entries()) {
    const path = parts.slice(0, at + 1).join("/");
    const whole = nameIn(landing.layer.folder, path);
    if (!(await lstat(diskName(whole)).catch(() => undefined))) {
      const mode = await delegateMode(landing.layer, path);
      await inFolder(landing, folderOf(path), () =>
        folderMadeAt(whole, mode === undefined ? undefined : MADE_MODE)
      );
      if (mode !== undefined) {
        const tags = await landing.tagsOf(path);
        landing.made.push({ mode, path, tags });
      }
      await note(landing, path);
    }
  }
};

/** What a folder a landing makes has until its files are in it: nobody but its owner reaches it. */
const MADE_MODE = 0o700;

/** An entry of F to be given permissions, tags or both. */
interface Dressed extends Partial<Tagged> {
  mode?: number;
  path: string;
}

/** Each of `entries` in F given its tags and permissions, the inmost first, since a folder may be closed to its owner too; notes of each folder what it has now, for {@link Layer} `modes` and `tags`. A folder that nobody may change keeps its permissions, and is `unsure`. */
const dressed = async (
  landing: Landing,
  entries: readonly Dressed[]
): Promise<void> => {
  const { folder } = landing.layer;
  const depth = ({ path }: Dressed): number => path.split("/").length;
  for (const { mode, path, tags = [] } of entries.toSorted(
    (a, b) => depth(b) - depth(a)
  )) {
    const info = await entryIn(folder, path);
    if (!info) {
      continue;
    }
    const at = nameIn(folder, path);
    if (mode !== undefined) {
      await givenMode(landing.id, at);
    }
    let isHeld = false;
    await inFolder(landing, folderOf(path), () =>
      tag(landing, path, at, tags, mode)
    ).catch((error: unknown) => {
      if (!(error instanceof HeldFast)) {
        throw error;
      }
      isHeld = true;
      (mode === undefined ? landing.untagged : landing.unsure).push(path);
    });
    if (isHeld) {
      continue;
    }
    if (info.isDirectory()) {
      if (mode !== undefined) {
        landing.modes[path] = mode;
      }
      if (tags.length > 0) {
        landing.tags[path] = tagsAt(bytesOf(at));
      }
    } else {
      await note(landing, path);
      landing.changed.push({ change: "write", path });
    }
  }
};

/** What a change set gives F's own entries: a folder's permissions, and tags. */
const toDress = ({ folders, tagged }: ChangeSet): Dressed[] => {
  const all = new Map<string, Dressed>(
    folders.map((one) => [one.path, { ...one }])
  );
  for (const { path, tags } of tagged) {
    all.set(path, { ...all.get(path), path, tags });
  }
  return [...all.values()];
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
): Promise<void> =>
  whileOpen({ act, folders: [bytesOf(nameIn(folder, rel))] }).catch(
    (error: unknown) => {
      throw HELD_FAST.has(errnoCode(error) ?? "") ? new HeldFast(error) : error;
    }
  );

/** `act`, which takes away what stands at `path` in F, with the lock off that a landing of this workspace set there ({@link lockedIn}); on again when it stays. */
const unlocked = async (
  path: string,
  act: () => Promise<void>
): Promise<void> => {
  const at = onDisk(bytesOf(path));
  const locks = liftLocks(at);
  try {
    await act();
  } catch (error) {
    if (locks) {
      setLocks(at, locks);
    }
    throw error;
  }
};

/** F's file or link `rel` gone, if it is still `stamp`. */
const takeFile = async (
  landing: Landing,
  rel: string,
  stamp: string
): Promise<void> => {
  await look(landing, rel, stamp);
  const at = nameIn(landing.layer.folder, rel);
  await inFolder(landing, folderOf(rel), () =>
    unlocked(at, () => unlink(diskName(at)))
  );
  landing.gone.push(rel);
  delete landing.wrote[rel];
  delete landing.tags[rel];
};

/** F's folder `rel` gone, if nothing is left in it: whether it went. */
const takeFolder = async (landing: Landing, rel: string): Promise<boolean> => {
  try {
    const at = nameIn(landing.layer.folder, rel);
    await inFolder(landing, folderOf(rel), () =>
      unlocked(at, () => rmdir(diskName(at)))
    );
  } catch (error) {
    const code = errnoCode(error);
    if (code !== undefined && STAYS.has(code)) {
      return false;
    }
    if (code !== "ENOENT") {
      throw error;
    }
  }
  delete landing.wrote[rel];
  delete landing.tags[rel];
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
  for (const half of await halvesOf(id, layer)) {
    const at = nameIn(layer.folder, half);
    await whileOpen({
      act: () => rm(diskName(at), { force: true }),
      folders: [bytesOf(folderOf(at))],
    });
  }
};

/**
 * The delegate's file or link at `rel` written beside its place in F and
 * renamed over it, so F never holds half of it, its mode and time kept.
 */
const put = async (
  landing: Landing,
  rel: string,
  stands: string
): Promise<void> => {
  const { layer } = landing;
  const from = delegateFile(layer, rel) ?? "";
  const target = nameIn(layer.folder, rel);
  const info = asItself(from, await lstat(diskName(from), { bigint: true }));
  const mode = Number(info.mode % 0o1_0000n);
  // Read apart from what touches F: what keeps it from being read is no lock of F's.
  const says = info.isSymbolicLink()
    ? undefined
    : await readFile(diskName(from));
  const tags = says === undefined ? [] : await landing.tagsOf(rel);
  await makeUnder(landing, folderOf(rel));
  await inOwnFolder(landing, rel);
  const half = nameIn(
    folderOf(target),
    stagingName(leafOf(target), layer.staging ?? newStaging())
  );
  const staging = diskName(half);
  await inFolder(landing, folderOf(rel), async () => {
    try {
      if (says === undefined) {
        await symlink(diskName(await targetAt(from)), staging);
      } else {
        // Its owner's alone until it is as the delegate's is: tags can only be set on a file that may be written.
        await writeFile(staging, says, { mode: 0o600 });
        await tag(landing, rel, half, tagsOn(tags, false), mode);
        await utimes(staging, info.atime, info.mtime);
      }
      await look(landing, rel, stands);
      await inOwnFolder(landing, rel);
      await unlocked(target, () => rename(staging, diskName(target)));
      // A lock keeps a file from being renamed, so it is set where it stays.
      await tag(landing, rel, target, tagsOn(tags, true));
    } catch (error) {
      await rm(staging, { force: true });
      throw error;
    }
  });
  await note(landing, rel);
};

/** `tags` set on what stands at `at`, F's `rel` or what is to be it, with the permissions `mode`; one that could not be is said, and stops nothing. */
const tag = async (
  { untagged }: Landing,
  rel: string,
  at: string,
  tags: readonly FileAttribute[],
  mode?: number
): Promise<void> => {
  if (await setTags(bytesOf(at), tags, mode)) {
    untagged.push(rel);
  }
};

/** F's entry at `rel` called that, as the delegate calls it: one rename, so what it holds is there throughout. */
const callAnew = async (landing: Landing, rel: string): Promise<void> => {
  await inOwnFolder(landing, rel);
  await inFolder(landing, folderOf(rel), async () => {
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

/** Where a landing stopped: F's `path` changed on the way, or the system refuses anyone it (`locked`). */
interface Met {
  locked: boolean;
  path: string;
}

/** `steps` landed in order; what of F stopped it on the way, or nothing when all of them did. */
const landSteps = async (
  landing: Landing,
  steps: readonly Step[],
  anew: readonly ChangedPath[]
): Promise<Met | undefined> => {
  let under = "";
  try {
    // A folder before what is in it, so that every step finds F by the delegate's names.
    for (const { path } of anew) {
      under = path;
      await callAnew(landing, path);
    }
    for (const step of inOrder(steps)) {
      under = step.change.path;
      await landStep(landing, step);
    }
  } catch (error) {
    landing.changed.push(
      ...landing.gone.map((path) => ({ change: "delete" as const, path }))
    );
    if (error instanceof ChangedMeanwhile) {
      return { locked: false, path: error.path };
    }
    if (error instanceof HeldFast) {
      return { locked: true, path: under };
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

/** What is left of `step` with what is `locked` in F staying there: a folder the delegate deleted goes but for that; nothing is where the delegate's file would take its place. */
const withoutLocked = (
  step: Step,
  locked: readonly string[]
): Step | undefined => {
  const { change, taken } = step;
  const stays = new Set(locked);
  if (stays.has(change.path)) {
    return;
  }
  const isFree = ({ path }: { path: string }): boolean => !stays.has(path);
  if (!taken || locked.every((one) => !one.startsWith(`${change.path}/`))) {
    return step;
  }
  return change.change === "write"
    ? undefined
    : {
        ...step,
        taken: {
          ...taken,
          files: taken.files.filter(isFree),
          folders: taken.folders.filter((path) => isFree({ path })),
        },
      };
};

/** The steps of `read`, all settled, that land with what is `locked` staying: a settled folder of F's goes whole for the delegate's file. And what stays, `kept`: a file of the delegate's too, whose place a folder with something locked in it keeps. */
const freeOf = async (
  folder: string,
  read: readonly { conflicts: readonly Conflict[]; step: Step }[],
  locked: readonly string[]
): Promise<{ kept: Set<string>; steps: Step[] }> => {
  const kept = new Set(locked);
  const steps: Step[] = [];
  for (const { conflicts, step } of read) {
    const free = withoutLocked(step, locked);
    if (!free) {
      kept.add(step.change.path);
      continue;
    }
    const isWhole = free.taken && conflicts.some((one) => !one.locked);
    const taken = isWhole ? await allOf(folder, free.change.path) : free.taken;
    steps.push({ ...free, taken });
  }
  return { kept, steps };
};

/** The files F has no more that a landing puts back there, each settled by the delegate so. */
const backBy = (
  read: readonly { conflicts: readonly Conflict[]; step: Step }[]
): string[] =>
  read.flatMap(({ conflicts, step: { change } }) =>
    change.change === "write" &&
    conflicts.some(
      ({ now, path }) => path === change.path && now.folder === "gone"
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
    ? { ...rest, kept: undefined, landings: undefined, shown: undefined }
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
 * base. The tags of it are owed still (layer.ts `tagsBoth`).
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
  if (went.length === 0) {
    return { ...rest, landings };
  }
  const landed = { ...layer.landed };
  const tags = { ...layer.tags };
  const wrote = { ...layer.wrote };
  for (const { path } of went) {
    const info = await entryIn(layer.folder, path);
    landed[path] = await versionStamp(layer, path);
    delete tags[path];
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
    landed,
    landings: { ...landings, changed: [...landings.changed, ...went] },
    tags,
    wrote,
  };
};

/** The paths of `changed`, each once, as it went last. */
const asLast = (changed: readonly ChangedPath[]): ChangedPath[] => [
  ...new Map(changed.map((one) => [one.path, one])).values(),
];

/**
 * A landing's answer, kept as said (`layer.said`) before it is given:
 * finished, all that no report the hub has says; held off, what went since the
 * last answer it has.
 */
const answered = async (
  id: string,
  layer: Layer,
  { refused, unsure }: Pick<ChangeSet, "refused" | "unsure">,
  conflicts: readonly Conflict[]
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
  const untagged = [...new Set(landings.untagged)].sort();
  const answer = randomBytes(8).toString("hex");
  await writeLayer(id, {
    ...layer,
    said: {
      finished,
      id: answer,
      shown: Object.fromEntries(
        conflicts.map(({ isRefused, now, path }) => [
          path,
          { ...now, ...(isRefused ? { refused: true as const } : {}) },
        ])
      ),
    },
  });
  return {
    answer,
    changed,
    conflicts: conflicts.map(shownAs),
    folder,
    ...(kept ? { kept } : {}),
    ...(finished ? { left: [...new Set(landings.left)].sort() } : {}),
    ...(finished && back.length > 0 ? { back } : {}),
    ...(finished && landings.locked?.length
      ? { locked: [...new Set(landings.locked)].sort() }
      : {}),
    ...(finished && untagged.length > 0 ? { untagged } : {}),
    refused: [...refused],
    ...(unsure.length > 0 ? { unsure: [...unsure] } : {}),
  };
};

/**
 * Lands workspace `id`'s change set in F (above), `replace` the paths its
 * delegate says its own version takes the folder's place at. Any conflict not
 * settled refuses the whole set, nothing written; one met on the way stops it
 * there, what landed before it landed. A run cut short is safe to run again:
 * each step is whole, and what F already has is no change. `heard` is the
 * last answer the hub has ({@link heardBy}).
 */
export const landChanges = (
  id: string,
  found: Layer,
  replace: readonly string[],
  heard: string | null
): Promise<WorkspaceLanded> =>
  whileRead(id, () => landRead(id, found, replace, heard));

const landRead = async (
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
    heardBy(before, heard),
    new Set([
      ...[...set.changed, ...set.respelled].map(({ path }) => path),
      ...set.refused,
    ])
  );
  const scan = scanOf(layer, set.respelled);
  const refuses = await refuser(folder, await leftOutOf(id, layer), undefined);
  const { anew, named } = await toCall(scan, set.respelled, refuses);
  const read = await Promise.all(
    set.changed.map(async (change) => {
      const step = await stepOf(scan, change);
      return { conflicts: await conflictsOf(scan, step), step };
    })
  );
  const conflicts = read.flatMap((one) => one.conflicts);
  const replaces = namedIn(folder, replace);
  const open = [...named, ...conflicts].filter(
    (one) => !settled(layer, one, replaces)
  );
  if (open.length > 0) {
    return await answered(id, layer, set, open);
  }
  const locked = [...named, ...conflicts]
    .flatMap((one) => (one.locked ? [one.path] : []))
    .sort();
  const { kept, steps } = await freeOf(folder, read, locked);
  const called = anew.filter(({ path }) => !locked.includes(path));
  const done = layer.landings ?? NOTHING_DONE;
  const makes = await toMake(folder, steps, set.made);
  const saved = await withSaved(
    id,
    {
      ...layer,
      landings: {
        ...done,
        back: [...(done.back ?? []), ...backBy(read)],
        locked: [...(done.locked ?? []), ...kept],
      },
      going: [...called, ...steps.map(({ change }) => change)],
      staging: newStaging(),
      modes: {
        ...layer.modes,
        ...set.modes,
        ...makes,
      },
      places: { ...layer.places, ...set.places, ...scan.places },
      tags: {
        ...layer.tags,
        ...set.tags,
        ...Object.fromEntries(Object.keys(makes).map((path) => [path, []])),
      },
    },
    await toSave(
      layer,
      steps,
      conflicts.filter((one) => !one.locked)
    )
  );
  const landing: Landing = {
    id,
    changed: [],
    gone: [],
    landed: { ...saved.landed },
    layer: saved,
    left: [],
    made: [],
    modes: { ...saved.modes },
    tags: { ...saved.tags },
    tagsOf: (rel) => tagsToBe(id, scan, rel),
    unsure: set.unsure,
    untagged: [],
    refused: [],
    refuses,
    stillHas: stillHad(saved),
    wrote: { ...saved.wrote },
  };
  const { changed, landed, left, refused, wrote } = landing;
  const { landings = NOTHING_DONE } = saved;
  /** The folders it made, and F's whose names or permissions it changed: no file of a copy's base ({@link landedInBase}). */
  const folders: ChangedPath[] = [];
  let behind = layer.behind ?? [];
  /** The layer as the steps so far left it. */
  const now = (): Layer => ({
    ...saved,
    behind: behind.length > 0 ? behind : undefined,
    modes: landing.modes,
    tags: landing.tags,
    going: undefined,
    staging: undefined,
    landed,
    landings: {
      ...landings,
      changed: [...landings.changed, ...changed, ...folders],
      left: [...landings.left, ...set.left, ...left],
      untagged: [
        ...(landings.untagged ?? []),
        ...set.untagged,
        ...landing.untagged,
      ],
    },
    wrote,
  });
  for (const { change } of steps) {
    await openedWay(id, folder, folderOf(change.path), true);
  }
  let met: Met | undefined;
  try {
    met = await landSteps(landing, steps, called);
    if (met === undefined) {
      for (const path of set.made) {
        await makeUnder(landing, path);
      }
      await dressed(landing, toDress(set));
      folders.push(
        ...foldersAs({
          folders: [
            ...set.folders,
            ...set.tagged.filter(({ path }) => path in landing.tags),
          ],
          made: set.made,
        })
      );
    }
  } finally {
    await dressed(landing, landing.made);
    folders.push(...(await landedNames(layer, called)));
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
  }
  return await answered(
    id,
    now(),
    { refused: [...set.refused, ...refused], unsure: set.unsure },
    // What was replaced is said again by the landing that finishes, which the parent reads.
    met === undefined
      ? []
      : [
          {
            ...(await conflictAt(now(), met.path)),
            ...(met.locked ? { isRefused: true, locked: true as const } : {}),
          },
        ]
  );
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

/** `layer` with F's own `paths` saved in a carry, on record before F changes, so a landing cut short still says what it did and names it. */
const withSaved = async (
  id: string,
  layer: Layer,
  paths: string[]
): Promise<Layer> => {
  if (paths.length === 0) {
    await writeLayer(id, layer);
    return layer;
  }
  const carry = await saveFirst(id, layer.folder, paths);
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
