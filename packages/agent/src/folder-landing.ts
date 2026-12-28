/**
 * A folder workspace's change set (layer.ts `changeSetOf`) landed in the
 * folder it was made from, F, by the agent on its machine, outside every
 * wall, and what of it F changed too.
 *
 * A landing never destroys what someone else wrote in F:
 *
 * - A path is the delegate's to change while F has there what the baseline
 *   says it had as the work began, or what this workspace's own landings left
 *   (layer.ts `Scan`), by its content and its permissions, and by nothing
 *   else a file may have (version.ts). Anything else
 *   there, nothing, or a path the baseline says nothing of, is a conflict.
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
 * - The comparing and the writing are one step a path (place-where.ts):
 *   what F had is moved out of its place, read, and goes only if it is what
 *   the scan accepted. Anything else is put back, and stops the landing
 *   there, a new conflict. A file that a program has open to write stops it
 *   there too, and what can be lost to one all the same is said there.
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
import { constants } from "node:fs";
import { access, lstat, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { errnoCode } from "@cawco/core/absent";
import { makeFolder } from "@cawco/core/folders";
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
import {
  bytesOf,
  hashFile,
  namesAt,
  nulList,
  onDisk,
  whileOpen,
} from "./byte-names";
import {
  carryFolder,
  copyWithLinks,
  flushedWhole,
  linksOf,
  partAt,
} from "./carry";
import { stopAt, stopSaving } from "./landing-stop";
import {
  asideName,
  asidesOf,
  basedOn,
  type ChangeSet,
  calledIn,
  caughtUp,
  changeSetOf,
  delegateMode,
  delegateTree,
  delegateVersion,
  differsFromFolder,
  entryIn,
  type FolderMode,
  type FolderWork,
  foldersAnew,
  foldersAs,
  type Going,
  halvesOf,
  heldAt,
  isFolderNow,
  isOthers,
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
  stillHad,
  type Taken,
  takenWith,
  workOf,
  writeLayer,
} from "./layer";
import {
  type Folder,
  inItsFolder,
  laid,
  NotOwn,
  type OwnEntry,
  putOwn,
  type ReadEntry,
  takeHalf,
  withEntry,
  withEntryIn,
} from "./own-tree";
import {
  ChangedMeanwhile,
  dropLate,
  keepAside,
  type Place,
  putRight,
  putWhere,
  takeWhere,
} from "./place-where";
import { versionAt } from "./read-version";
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
import {
  fileModeOf,
  folderModeOf,
  folderVersion,
  GONE,
  isVersion,
  landedAs,
  saysAs,
  type Version,
  versionOf,
} from "./version";

/** The most of one version of a file a conflict shows as text. */
const VERSION_TEXT_LIMIT = 64 * 1024;

/** One version of a path as a conflict shows it, the entry `path` of the tree at `root`: gone, a link, a folder, binary or too large, or its text. */
const shownVersion = async (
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

/** What {@link shownVersion} shows of an entry as it is read. */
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

/** What F has at a path, by one look at it: what that is, a folder by everything in it, and each of those, the inmost folder first. */
interface Tree extends Pick<Taken, "files" | "folders"> {
  version: Version;
}

const treeAt = async (
  { has, layer }: Pick<Scan, "has" | "layer">,
  rel: string
): Promise<Tree> => {
  const version = await has(rel);
  if (folderModeOf(version) === undefined) {
    return {
      files: version === GONE ? [] : [{ path: rel, stands: version }],
      folders: [],
      version,
    };
  }
  const files: Tree["files"][] = [];
  const folders: string[][] = [];
  const hash = createHash("sha256").update(version);
  for (const name of (await namesAt(nameIn(layer.folder, rel))).sort()) {
    const inner = await treeAt({ has, layer }, nameIn(rel, name));
    files.push(inner.files);
    folders.push(inner.folders);
    hash.update(NUL).update(nameBytes(name)).update(`\0${inner.version}`);
  }
  return {
    files: files.flat(),
    folders: [...folders.flat(), rel],
    version: `tree ${hash.digest("hex")}`,
  };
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
  /** What F has at the path itself, when that is no folder: what goes for the delegate's, and nothing else does. */
  readonly stands: Version;
  /** F has a folder there: what goes of it. */
  readonly taken: Taken | undefined;
}

const stepOf = async (scan: Scan, change: ChangedPath): Promise<Step> => {
  const { layer } = scan;
  const now = await scan.has(change.path);
  const isFolder = folderModeOf(now) !== undefined;
  const isFile = now !== GONE && !isFolder;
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
    stands: isFolder ? GONE : now,
    taken: isFolder ? await takenWith(scan, change.path) : undefined,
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
  /** Whether nothing tells if F changed there at all: the baseline doesn't say what it had. */
  readonly isUnsure: boolean;
  /** Whether the delegate can settle it by what it writes there: not where its file takes the place of a folder that holds the path. */
  readonly isWritten: boolean;
  /** The delegate's version now, and F's ({@link Tree.version}). */
  readonly now: { readonly delegate: Version; readonly folder: Version };
  /** What F's version was found to be made of, all of which goes once it is settled, and nothing else. */
  readonly there: Tree;
}

/** The versions of `path` the delegate was shown as a conflict; none where an agent of 0.1.24 or before showed them, which told them by other marks. */
const shownAt = (
  { shown }: Layer,
  path: string
): { delegate: Version; folder: Version } | undefined => {
  const at = shown?.[path];
  return at && isVersion(at.delegate) && isVersion(at.folder) ? at : undefined;
};

const conflictAt = async (
  scan: Scan,
  path: string,
  isWritten = true
): Promise<Conflict> => {
  const { layer } = scan;
  const there = await treeAt(scan, path);
  const now = {
    delegate: isWritten ? await delegateVersion(layer, path) : GONE,
    folder: there.version,
  };
  const shown = shownAt(layer, path);
  const yours = await shownVersion(
    (await heldAt(layer.folder, path))
      ? { path, root: layer.folder }
      : undefined
  );
  return {
    ...(shown && shown.folder !== now.folder ? { again: true } : {}),
    delegate: isWritten
      ? await shownVersion(delegateTree(layer, path))
      : { kind: "gone" },
    isUnsure: (await scan.expects(path)) === undefined,
    isWritten,
    ...modesOf(now),
    now,
    path,
    there,
    yours,
  };
};

/** The permissions of two versions of a file, the delegate's as it would land, where they are not the same. */
const modesOf = ({
  delegate,
  folder,
}: Conflict["now"]): Pick<Conflict, "modes"> => {
  const mine = fileModeOf(landedAs(delegate));
  const yours = fileModeOf(folder);
  return mine === undefined || yours === undefined || mine === yours
    ? {}
    : { modes: { delegate: mine, yours } };
};

/** What F changed too of what `step` changes: the path itself, or, where the delegate's file takes the place of a folder of F's, each path that would stay in that folder. */
const conflictsOf = async (scan: Scan, step: Step): Promise<Conflict[]> => {
  const { change, taken } = step;
  if (change.change === "write" && taken && taken.stays.length > 0) {
    return await Promise.all(
      taken.stays.map((path) => conflictAt(scan, path, path === change.path))
    );
  }
  return isNamedSince(scan, change.path, step.called) ||
    (await isOthers(scan, change.path))
    ? [await conflictAt(scan, change.path)]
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
      both.push(await conflictAt(scan, path));
    }
  }
  return both;
};

/** A conflict as it is shown. */
const shownAs = ({
  again,
  delegate,
  isUnsure,
  modes,
  path,
  stuck,
  yours,
}: Conflict): WorkspaceConflict => ({
  ...(again ? { again } : {}),
  delegate,
  ...(modes ? { modes } : {}),
  path,
  ...(stuck ? { stuck } : {}),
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
  const shown = shownAt(layer, path);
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
  const { changed, refused, respelled, scan } = set;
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

/**
 * What goes of a folder of F's once the `conflicts` in it are settled: what
 * was `taken` of it as the work's to take, and what each of those was found to
 * be made of as it was compared, all of which is saved first
 * ({@link saveFirst}). Whatever else is there came since, and nobody was asked
 * about it: its folder can't go then, which stops the landing
 * ({@link takeReplaced}).
 */
const withSettled = (taken: Taken, conflicts: readonly Conflict[]): Taken => {
  const trees = [taken, ...conflicts.map(({ there }) => there)];
  const files = new Map(
    trees.flatMap((one) => one.files).map(({ path, stands }) => [path, stands])
  );
  const folders = new Set(trees.flatMap((one) => one.folders));
  const depth = (path: string): number => path.split("/").length;
  return {
    files: [...files].map(([path, stands]) => ({ path, stands })),
    folders: [...folders].sort((a, b) => depth(b) - depth(a)),
    stays: [],
  };
};

/**
 * What `fill` puts in the part of a new carry of workspace `id` that holds
 * F's own versions, flushed to the disk; answers the carry's folder. Throws,
 * the carry gone again, when any of it can't be saved.
 */
const savedApart = async (
  id: string,
  folder: string,
  fill: (replaced: string) => Promise<void>
): Promise<string> => {
  const carry = carryFolder(id);
  try {
    await fill(join(carry, "replaced"));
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

/**
 * F's own version of each of `conflicts`, every one settled, saved whole in a
 * new carry of workspace `id` ({@link savedApart}). What is saved is what goes:
 * a file that went or changed since it was compared, though it may be back as
 * it was by the time the landing gets to it, throws a {@link ChangedMeanwhile}
 * for its conflict.
 */
const saveFirst = (
  id: string,
  folder: string,
  conflicts: readonly Conflict[]
): Promise<string> =>
  savedApart(id, folder, async (replaced) => {
    const left = await copyWithLinks(
      folder,
      outermost(conflicts).map(bytesOf),
      replaced
    );
    if (left.length > 0) {
      throw new Error(namedAndMore(left));
    }
    const { files, links } = await partAt(replaced);
    const savedAs = async (path: string): Promise<Version> => {
      const [file, target] = [files, links].map((all) =>
        all.get(bytesOf(path))
      );
      if (file !== undefined) {
        const content = await hashFile(file, new Bun.CryptoHasher("sha256"));
        return versionOf("file", 0, content);
      }
      return target === undefined
        ? GONE
        : versionOf(
            "link",
            0,
            createHash("sha256").update(onDisk(target)).digest("hex")
          );
    };
    for (const { path, there } of conflicts) {
      for (const file of there.files) {
        if (!saysAs(await savedAs(file.path), file.stands)) {
          throw new ChangedMeanwhile(path);
        }
      }
    }
  });

/** The entry `aside` of the open folder `over` of F, which was at `rel` there and can't go back, saved in a new carry of workspace `id` by that path. */
const saveAside = (
  id: string,
  folder: string,
  rel: string,
  { aside, over }: { aside: string; over: Folder }
): Promise<string> =>
  savedApart(id, folder, async (replaced) => {
    await makeFolder(replaced, { mode: 0o700 });
    await steady(() =>
      withEntryIn(over, aside, rel, (made, { atime, mtime }) =>
        "link" in made
          ? writeFile(
              linksOf(replaced),
              nulList([bytesOf(made.link), bytesOf(rel)])
            )
          : putOwn(replaced, rel, {
              ...made,
              dress: (file) => file.utimes(atime, mtime),
            })
      )
    );
  });

/** Codes of a folder that is no longer empty, or that something is mounted at: it stays. */
const STAYS = new Set(["ENOTEMPTY", "EEXIST", "EBUSY"]);

/** One landing under way: F as it is written, and what the writes leave noted as they go. */
interface Landing {
  /** The path of F it is at: where an error stops it. */
  at: string;
  readonly changed: ChangedPath[];
  /** What the step under way has taken from F: said as deleted when the step stops there, and what the step itself says once it is done. */
  readonly gone: string[];
  readonly id: string;
  /** Each version of someone else's that could not go back to its place, saved ({@link saveAside}). */
  readonly kept: NonNullable<Layer["kept"]>;
  readonly landed: Record<string, Version>;
  /** What went from its place where nothing tells whether a program still writes in it: beside its place yet ({@link lookedAgain}). */
  readonly late: Late[];
  /** The record as it was written before anything was touched. */
  readonly layer: Layer & {
    going: Going[];
    makes: Record<string, number>;
    staging: string;
  };
  readonly left: string[];
  /** Each folder it made in F, its owner's alone until the files in it have landed, with the permissions the delegate's has ({@link opened}). */
  readonly made: FolderMode[];
  /** What it left at each path (layer.ts `placed`). */
  readonly placed: Record<string, Version>;
  readonly refused: string[];
  readonly refuses: Refuses;
  /** Whether the delegate still has F's entry at a path by another name ({@link stillHad}). */
  readonly stillHas: (rel: string) => Promise<boolean>;
  /** The folders it took away (layer.ts `taken`). */
  readonly taken: string[];
  /** The folders whose permissions someone changed on the way: they stay. */
  readonly unsure: string[];
}

/** A file of F's that was at `rel`, and lies beside that place until it is looked at once more (place-where.ts `dropLate`): what it said then. */
interface Late {
  rel: string;
  was: Version | undefined;
}

/** Saves what can't go back to F's `rel`, and has it on record, with those `kept` before it, by the time it is taken away. */
const keeperOf =
  (
    { id, kept, layer }: Pick<Landing, "id" | "kept"> & { layer: Layer },
    rel: string
  ): Place["keep"] =>
  async (over, aside) => {
    const carry = await saveAside(id, layer.folder, rel, { aside, over });
    kept.push({ carry, paths: [rel] });
    await noteOnWay({ id, kept, layer });
  };

/** The place of F's `rel` in the folder it is in, which `stands` may go from. */
const placeOf = (landing: Landing, rel: string, stands: Version): Place => ({
  aside: asideName(leafOf(rel), landing.layer.staging),
  keep: keeperOf(landing, rel),
  later: (was) => {
    landing.late.push({ rel, was });
  },
  path: rel,
  stands,
  to: leafOf(rel),
});

/** Each of {@link Landing.late}, or of those in F's folder `dir`, looked at once more, and gone. */
const lookedAgain = async (landing: Landing, dir?: string): Promise<void> => {
  const { late } = landing;
  for (const one of late.filter(
    ({ rel }) => dir === undefined || folderOf(rel) === dir
  )) {
    const { rel, was } = one;
    await inFolder(landing, folderOf(rel), () =>
      inF(landing, rel, (over) =>
        dropLate(over, placeOf(landing, rel, GONE), was)
      )
    );
    late.splice(late.indexOf(one), 1);
  }
};

/** Refuses to go on once F's `rel` is no longer `stands`: for one of which the name alone is changed. */
const look = async (
  { layer: { folder } }: Landing,
  rel: string,
  stands: Version
): Promise<void> => {
  if ((await versionAt(folder, rel)) !== stands) {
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

/** Whether nothing changed there, but F's disk has no way to do it safely (own-tree.ts `named`). */
const isStuck = ({ cause }: ChangedMeanwhile): boolean =>
  cause instanceof NotOwn && cause.why === "over";

/** Notes the folder that the landing made at F's `rel`, or gave its permissions or its name, as its own (layer.ts `placed`). */
const noteFolder = async (
  { layer: { folder }, placed }: Landing,
  rel: string
): Promise<void> => {
  const version = await versionAt(folder, rel);
  if (folderModeOf(version) !== undefined) {
    placed[rel] = version;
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
      const mode = await noteMaking(landing, path);
      await inFolder(landing, folderOf(path), () =>
        inF(landing, path, (over, entry) => over.makeFolder(entry, MADE_MODE))
      );
      landing.made.push({ mode, path });
      await noteFolder(landing, path);
    }
  }
};

/** What a folder a landing makes has until its files are in it: nobody but its owner reaches it. */
const MADE_MODE = 0o700;

/** What F's folder `rel`, which the landing is to make, gets in the end: the delegate's own permissions, and none but its owner's where that has none any more. */
const makingMode = async (layer: Layer, rel: string): Promise<number> =>
  (await delegateMode(layer, rel)) ?? MADE_MODE;

/** The permissions F's folder `rel` gets in the end, on record before it is made (layer.ts `makes`): one that went from F since the landing began isn't yet. */
const noteMaking = async (landing: Landing, rel: string): Promise<number> => {
  const { layer } = landing;
  const known = layer.makes[rel];
  if (known !== undefined) {
    return known;
  }
  const mode = await makingMode(layer, rel);
  layer.makes[rel] = mode;
  await noteOnWay(landing);
  return mode;
};

/** The record a landing began with, as what it met on its way changed it, with what it has `kept` by now. */
const noteOnWay = async ({
  id,
  kept,
  layer,
}: Pick<Landing, "id" | "kept"> & { layer: Layer }): Promise<void> => {
  await writeLayer(id, { ...layer, ...withKept(layer, kept) });
};

/** Each of `folders` in F given its permissions, besides which it keeps what else its mode says, the inmost first, since one may be closed to its owner too. One that has others by now than were to go keeps them, and is unsure; so is one that has others than it was given once given them. Each that has the ones it was given is on record with them as read back. */
const opened = async (
  landing: Landing,
  folders: readonly FolderMode[]
): Promise<void> => {
  const { folder } = landing.layer;
  const depth = ({ path }: FolderMode): number => path.split("/").length;
  for (const { mode, path, was } of folders.toSorted(
    (a, b) => depth(b) - depth(a)
  )) {
    landing.at = path;
    if ((await entryIn(folder, path))?.isDirectory()) {
      // The permissions compared and those set are the one folder's, with
      // nothing of this process's between them; a change by someone else
      // between those two calls is still overwritten, since no system call
      // compares and sets them (own-tree.ts `remode`).
      const given = await inItsFolder(folder, path, false, (over, entry) =>
        over.remode(entry, (had) =>
          was !== undefined && had % 0o1000 !== was
            ? undefined
            : had - (had % 0o1000) + mode
        )
      );
      if (given === undefined || given.now !== given.set) {
        landing.unsure.push(path);
      } else {
        landing.placed[path] = folderVersion(given.now);
      }
    }
  }
};

/** The folders of F that `steps` write into and it lacks, those a folder of the delegate's takes a file's place at, and those of `made`: each with the permissions it gets in the end ({@link makingMode}), as it goes on record (layer.ts `makes`). */
const toMake = async (
  layer: Layer,
  steps: readonly Step[],
  made: readonly string[]
): Promise<Record<string, number>> => {
  const making = new Set(
    steps.flatMap(({ change, isReplaced }) => (isReplaced ? [change.path] : []))
  );
  const into = steps.flatMap(({ change }) =>
    change.change === "write" ? [folderOf(change.path)] : []
  );
  for (const inner of [...into, ...made]) {
    for (
      let over = inner;
      over && !making.has(over) && !(await entryIn(layer.folder, over));
      over = folderOf(over)
    ) {
      making.add(over);
    }
  }
  const makes: Record<string, number> = {};
  for (const path of making) {
    makes[path] = await makingMode(layer, path);
  }
  return makes;
};

/** `act` on a name of F's folder `rel`; where that is closed to its owner, as one the delegate or the person made read-only is, with it open for that long. */
const inFolder = (
  { layer: { folder } }: Landing,
  rel: string,
  act: () => Promise<void>
): Promise<void> => whileOpen({ act, folders: [bytesOf(nameIn(folder, rel))] });

/** F's file or link `rel` gone, if it is still what `stands` says. */
const takeFile = async (
  landing: Landing,
  rel: string,
  stands: Version
): Promise<void> => {
  await steady(() =>
    inFolder(landing, folderOf(rel), () =>
      inF(landing, rel, (over) =>
        takeWhere(over, placeOf(landing, rel, stands))
      )
    )
  );
  landing.gone.push(rel);
  landing.placed[rel] = GONE;
};

/** F's folder `rel` gone, if nothing is left in it: whether it went. */
const takeFolder = async (landing: Landing, rel: string): Promise<boolean> => {
  await lookedAgain(landing, rel);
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
  return true;
};

/** F's folder `rel` and all that was in it noted as taken, whatever else is there now: what this workspace's landings had left in it is of the past too. */
const noteTaken = (
  { landed, placed, taken }: Pick<Landing, "landed" | "placed" | "taken">,
  rel: string
): void => {
  for (const known of [landed, placed]) {
    for (const path of Object.keys(known)) {
      if (path === rel || path.startsWith(`${rel}/`)) {
        delete known[path];
      }
    }
  }
  taken.push(rel);
};

/** What goes of a folder the delegate deleted, file by file: one that changed since it was read stays, and is said. */
const takeDeleted = async (
  landing: Landing,
  { files, folders }: Taken
): Promise<void> => {
  for (const { path, stands } of files) {
    if (await landing.stillHas(path)) {
      landing.left.push(path);
      continue;
    }
    try {
      await takeFile(landing, path, stands);
    } catch (error) {
      if (!(error instanceof ChangedMeanwhile) || isStuck(error)) {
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
  for (const { path, stands } of files) {
    await takeFile(landing, path, stands);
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

/** `made` as a landing puts it, and what that is once it is read to its end, by the permissions it has. */
const readAsPut = (
  made: ReadEntry
): { entry: OwnEntry; version: (mode?: number) => Version } => {
  const hash = createHash("sha256");
  if ("link" in made) {
    const id = hash.update(nameBytes(made.link)).digest("hex");
    return { entry: made, version: () => versionOf("link", 0, id) };
  }
  let id: string | undefined;
  return {
    entry: {
      bytes: (into) =>
        made.bytes({
          writeFile: async (part) => {
            hash.update(part);
            await into.writeFile(part);
          },
        }),
      mode: made.mode,
    },
    version: (mode = made.mode % 0o1000) => {
      id ??= hash.digest("hex");
      return versionOf("file", mode, id);
    },
  };
};

/** On record what comes to F's `rel`, where the delegate has written another there since the landing read it: before anything is moved for it. */
const noteComing = async (
  landing: Landing,
  rel: string,
  coming: Version
): Promise<void> => {
  const noted = landing.layer.going.find(({ path }) => path === rel);
  if (noted && noted.id !== coming) {
    noted.id = coming;
    await noteOnWay(landing);
  }
};

/**
 * The delegate's file or link at `rel` written beside its place in F and put
 * there whole, its permissions and times kept, for what `stands` there and
 * nothing else (place-where.ts), in the very folder it was written in. It is
 * read as the delegate's own entry and whole, since the delegate may be
 * writing it, and is on the disk before F's own goes for it.
 */
const put = async (
  landing: Landing,
  rel: string,
  stands: Version
): Promise<void> => {
  const { layer } = landing;
  landing.at = rel;
  const from = delegateTree(layer, rel);
  if (!from) {
    throw new Error(`${rel} is in no tree of the workspace's`);
  }
  await makeUnder(landing, folderOf(rel));
  const lay = (): Promise<void> =>
    inFolder(landing, folderOf(rel), () =>
      withEntry(from.root, from.path, async (made, { atime, mtime }) => {
        const { entry, version } = readAsPut(made);
        const mode = await inF(landing, rel, (over, name) =>
          laid(over, name, rel, {
            ...entry,
            ...("link" in entry
              ? {}
              : { dress: (file) => file.utimes(atime, mtime) }),
            half: stagingName(leafOf(rel), layer.staging),
            isFlushed: stands !== GONE,
            place: async (folder, half) => {
              await noteComing(landing, rel, version());
              await putWhere(
                folder,
                half,
                version(),
                placeOf(landing, rel, stands)
              );
            },
          })
        );
        landing.placed[rel] = version(mode);
        landing.landed[rel] = version();
      })
    );
  await steady(lay);
};

/** F's entry at `rel` called that, as the delegate calls it: one rename, so what it holds is there throughout. */
const callAnew = (landing: Landing, rel: string): Promise<void> =>
  inFolder(landing, folderOf(rel), async () => {
    // Whether the folder it is in is F's own still.
    await inF(landing, rel, (over, entry) => over.stat(entry));
    await calledIn(landing.layer.folder, rel);
  });

const landStep = async (landing: Landing, step: Step): Promise<void> => {
  const { called, change, isReplaced, isRespelled, stands, taken } = step;
  const { path } = change;
  if (await landing.refuses(path)) {
    landing.refused.push(path);
    return;
  }
  const isWrite = change.change === "write";
  if (!(isWrite || taken || isReplaced) && (await landing.stillHas(path))) {
    landing.left.push(path);
    return;
  }
  const mine = landedAs(await delegateVersion(landing.layer, path));
  if (taken) {
    await (isWrite ? takeReplaced : takeDeleted)(landing, taken);
    noteTaken(landing, path);
  } else if (!isWrite) {
    await takeFile(landing, path, stands);
  }
  if (isRespelled) {
    await look(landing, path, stands);
    landing.placed[path] = stands;
  } else if (isWrite) {
    await put(landing, path, stands);
  } else if (isReplaced) {
    await makeUnder(landing, path);
  }
  if (called !== undefined) {
    await callAnew(landing, path);
  }
  // What was put there says itself what it was.
  if (!isWrite || isRespelled) {
    landing.landed[path] = mine;
  }
  landing.changed.push(change);
  landing.gone.length = 0;
};

/** `steps` landed in order; what of F changed on the way, which stopped it there, or nothing when all of them did. */
const landSteps = async (
  landing: Landing,
  steps: readonly Step[],
  anew: readonly ChangedPath[]
): Promise<ChangedMeanwhile | undefined> => {
  try {
    // A folder before what is in it, so that every step finds F by the delegate's names.
    for (const { path } of anew) {
      await callAnew(landing, path);
      await noteFolder(landing, path);
    }
    for (const step of inOrder(steps)) {
      await landStep(landing, step);
    }
  } catch (error) {
    landing.changed.push(
      ...landing.gone.map((path) => ({ change: "delete" as const, path }))
    );
    if (error instanceof ChangedMeanwhile) {
      return error;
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

/** The paths of `conflicts` that are in no other of them: one in a folder that is saved whole is saved with it. */
const outermost = (conflicts: readonly Conflict[]): string[] => {
  const paths = new Set(conflicts.map(({ path }) => path));
  const isIn = (path: string): boolean => {
    const over = folderOf(path);
    return over !== "" && (paths.has(over) || isIn(over));
  };
  return [...paths].filter((path) => !isIn(path));
};

/** The files F has no more that a landing puts back there, each settled by the delegate so. One F may never have had is none. */
const backBy = (
  read: readonly { conflicts: readonly Conflict[]; step: Step }[]
): string[] =>
  read.flatMap(({ conflicts, step: { change } }) =>
    change.change === "write" &&
    conflicts.some(
      ({ isUnsure, now, path }) =>
        path === change.path && now.folder === GONE && !isUnsure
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

/**
 * What a landing cut short left between a place in F and the name beside it
 * put right (place-where.ts `putRight`): at each path it was putting there,
 * and each file it was taking from a folder. Answers each version of someone
 * else's that could not go back, saved.
 */
const asidesRighted = async (
  id: string,
  layer: Layer
): Promise<NonNullable<Layer["kept"]>> => {
  const { expects } = scanOf(id, layer, []);
  const kept: NonNullable<Layer["kept"]> = [];
  /** Those in which a program may write yet: what is done with each once the rest is. */
  const late: {
    act: (over: Folder) => Promise<void>;
    at: string;
    path: string;
  }[] = [];
  const right = async (
    at: string,
    path: string,
    act: (over: Folder) => Promise<void>
  ): Promise<void> => {
    try {
      await whileOpen({
        act: () => inItsFolder(layer.folder, at, false, act),
        folders: [bytesOf(nameIn(layer.folder, folderOf(at)))],
      });
    } catch (error) {
      throw await stoppedBy(
        id,
        { ...layer, ...withKept(layer, kept) },
        error,
        path
      );
    }
  };
  for (const { at, going, of } of await asidesOf(layer)) {
    // One whose place nothing says is kept by the name it has.
    const path = of ?? at;
    const stands = going ? going.stands : await expects(path);
    const place: Place = {
      aside: leafOf(at),
      keep: keeperOf({ id, kept, layer }, path),
      later: (was) => {
        late.push({ act: (over) => dropLate(over, place, was), at, path });
      },
      path,
      stands: stands ?? GONE,
      to: leafOf(path),
    };
    await right(at, path, (over) =>
      of === undefined
        ? keepAside(over, place)
        : putRight(
            over,
            place,
            going?.change === "write" ? going.id : undefined
          )
    );
  }
  for (const { act, at, path } of late) {
    await right(at, path, act);
  }
  return kept;
};

/** The carries of `layer` with those `kept` since, as its record has them. */
const withKept = (
  layer: Layer,
  kept: NonNullable<Layer["kept"]>
): Pick<Layer, "kept"> =>
  layer.kept || kept.length > 0
    ? { kept: [...(layer.kept ?? []), ...kept] }
    : {};

/** Whether F has `going`, which a landing cut short was putting there, as it was to be: `now`, what F has. An agent of 0.1.24 or before noted only its path, so that is told by what the delegate has. */
const isPut = async (
  layer: Layer,
  { id, path }: Going,
  now: Version
): Promise<boolean> =>
  now === (id ?? landedAs(await delegateVersion(layer, path))) &&
  (now === GONE || (await calledOtherwise(layer.folder, path)) === undefined);

/**
 * What F is to have at each folder that a landing cut short had made there:
 * what it has, closed to all but its owner yet or as it was to be in the end,
 * and otherwise that, since the permissions it has are someone else's then,
 * and the folder is the landing's all the same. That is on record from before
 * it was made, so what the delegate has there by now says nothing of it, nor
 * whether someone made one there first: what is in such a one is not as F is
 * to have it, and stays with it (layer.ts `takenWith`). Of a
 * build before that was (layer.ts `making`), what the delegate has is all
 * there is to go by.
 */
const madeOf = async (layer: Layer): Promise<Record<string, Version>> => {
  const { folder, makes = {}, making = [] } = layer;
  const made: Record<string, Version> = {};
  const note = async (
    path: string,
    mode: number | undefined,
    otherwise?: Version
  ): Promise<void> => {
    const now = await versionAt(folder, path);
    const has = folderModeOf(now);
    if (has !== undefined) {
      const isAsLeft = [MADE_MODE, mode].includes(has % 0o1000);
      const version = isAsLeft ? now : otherwise;
      if (version !== undefined) {
        made[path] = version;
      }
    }
  };
  for (const [path, mode] of Object.entries(makes)) {
    await note(path, mode, folderVersion(mode));
  }
  for (const path of making) {
    await note(path, await delegateMode(layer, path));
  }
  return made;
};

/**
 * `layer` with what a landing cut short left in F put right, and what of it
 * had gone by then counted: each path it was putting there that F has as it
 * was to be ({@link isPut}), and each folder it had made. They are that
 * landing's, as one that finished notes its own, and in a copy's base. The
 * others stay `going`, until a landing ends whole.
 */
const cutShort = async (id: string, layer: Layer): Promise<Layer> => {
  const {
    going = [],
    landings = NOTHING_DONE,
    makes: _,
    making: __,
    ...rest
  } = layer;
  const kept = await asidesRighted(id, layer);
  await halvesCleared(id, layer);
  const went: ChangedPath[] = [];
  const noted = {
    landed: { ...layer.landed },
    placed: { ...layer.placed },
    taken: [...(layer.taken ?? [])],
  };
  for (const one of going) {
    const { change, path } = one;
    const now = await versionAt(layer.folder, path);
    if (await isPut(layer, one, now)) {
      // Nothing stood there, or a folder, which went whole.
      if (one.stands === GONE || (!one.stands && change === "delete")) {
        noteTaken(noted, path);
      }
      noted.landed[path] = now;
      noted.placed[path] = now;
      went.push({ change, path });
    }
  }
  Object.assign(noted.placed, await madeOf(layer));
  const there = new Set(went.map(({ path }) => path));
  const behind = [
    ...(layer.behind ?? []),
    ...(went.length > 0 ? await landedInBase(layer, went, [], []) : []),
  ];
  const now: Layer = {
    ...rest,
    ...noted,
    behind: behind.length > 0 ? behind : undefined,
    going: layer.going?.filter(({ path }) => !there.has(path)),
    ...withKept(layer, kept),
    landings: { ...landings, changed: [...landings.changed, ...went] },
  };
  return layer.staging !== undefined || going.length > 0
    ? await writeLayer(id, now)
    : now;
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

/** `steps` as they go on record before the first of them touches F: what each is to leave there, and what it takes the place of. */
const comingOf = (layer: Layer, steps: readonly Step[]): Promise<Going[]> =>
  Promise.all(
    steps.map(async ({ change, stands }) => ({
      ...change,
      id: landedAs(await delegateVersion(layer, change.path)),
      stands,
    }))
  );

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
  const { folder } = before;
  const layer = await cutShort(id, namedBy(heardBy(before, heard), replace));
  const set = await changeSetOf(id, layer);
  const { scan } = set;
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
  const steps = read.map(({ conflicts: its, step }) =>
    step.taken && its.length > 0
      ? { ...step, taken: withSettled(step.taken, its) }
      : step
  );
  const done = layer.landings ?? NOTHING_DONE;
  const staging = newStaging();
  await keepWritten("folder", [folder]);
  const saved = await withSaved(
    id,
    layer,
    {
      ...layer,
      landings: { ...done, back: [...(done.back ?? []), ...backBy(read)] },
      going: [...anew, ...(await comingOf(layer, steps))],
      makes: await toMake(layer, steps, set.made),
      staging,
    },
    // What of F's own is replaced that is not what the work began with.
    conflicts.filter(({ there }) => there.version !== GONE)
  );
  if (saved instanceof ChangedMeanwhile) {
    const { path } = saved;
    const isWritten = conflicts.find((one) => one.path === path)?.isWritten;
    const since = scanOf(id, layer, set.respelled);
    return await answered(
      id,
      layer,
      set,
      [await conflictAt(since, path, isWritten)],
      [...set.changed, ...set.respelled]
    );
  }
  const landing: Landing = {
    at: "",
    changed: [],
    gone: [],
    id,
    kept: [],
    landed: { ...saved.landed },
    late: [],
    layer: saved,
    left: [],
    made: [],
    placed: { ...saved.placed },
    refused: [],
    refuses,
    stillHas: stillHad(saved),
    taken: [...(saved.taken ?? [])],
    unsure: [],
  };
  const { changed, kept, landed, left, placed, refused, taken, unsure } =
    landing;
  const { landings = NOTHING_DONE } = saved;
  /** The folders it made, and F's whose names or permissions it changed: no file of a copy's base ({@link landedInBase}). */
  const folders: ChangedPath[] = [];
  let behind = layer.behind ?? [];
  let isWhole = false;
  /** What of `going` is not in F yet, or has a file of F's beside its place there yet. */
  const still = (): Going[] => {
    const there = new Set([...changed, ...folders].map(({ path }) => path));
    return saved.going.filter(
      ({ path }) =>
        !there.has(path) ||
        landing.late.some(
          ({ rel }) => rel === path || rel.startsWith(`${path}/`)
        )
    );
  };
  /** The layer as the steps so far left it. */
  const now = (): Layer => ({
    ...saved,
    behind: behind.length > 0 ? behind : undefined,
    ...(isWhole
      ? { named: undefined, stopped: undefined }
      : withoutTaken(saved, landing.gone)),
    going: isWhole ? undefined : still(),
    ...withKept(saved, kept),
    makes: undefined,
    staging: isWhole ? undefined : staging,
    landed,
    landings: {
      ...landings,
      changed: [...landings.changed, ...changed, ...folders],
      left: [...landings.left, ...set.left, ...left],
    },
    placed,
    taken: taken.length > 0 ? [...new Set(taken)] : undefined,
  });
  let met: ChangedMeanwhile | undefined;
  let stopped: { at: string; error: unknown } | undefined;
  try {
    met = await landSteps(landing, steps, anew);
    if (met === undefined) {
      for (const path of set.made) {
        await makeUnder(landing, path);
      }
      await opened(landing, set.folders);
      folders.push(
        ...foldersAs(set).filter(({ path }) => !unsure.includes(path))
      );
      isWhole = true;
    }
  } catch (error) {
    stopped = { at: landing.at, error };
  }
  try {
    await opened(landing, landing.made);
  } catch (error) {
    // Those it left closed are on record as its own to open ({@link toMake}).
    stopped ??= { at: landing.at, error };
  }
  try {
    await lookedAgain(landing);
  } catch (error) {
    // Those still there are the next landing's to put right ({@link asidesRighted}).
    stopped ??= { at: landing.at, error };
    isWhole = false;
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
    {
      refused: [...set.refused, ...refused],
      unsure: [...set.unsure, ...unsure],
    },
    // What was replaced is said again by the landing that finishes, which the parent reads.
    met === undefined
      ? []
      : [
          {
            ...(await conflictAt(scanOf(id, now(), set.respelled), met.path)),
            isUnsure: false,
            ...(isStuck(met) ? { stuck: true as const } : {}),
          },
        ],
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

/** `layer`, which was `before`, with F's own version of each of `conflicts` saved in a carry, on record before F changes, so a landing cut short still says what it did and names it. Answers what changed there since it was compared, with nothing written. */
const withSaved = async <L extends Layer>(
  id: string,
  before: Layer,
  layer: L,
  conflicts: readonly Conflict[]
): Promise<ChangedMeanwhile | L> => {
  if (conflicts.length === 0) {
    await writeLayer(id, layer);
    return layer;
  }
  let carry: string;
  try {
    carry = await saveFirst(id, layer.folder, conflicts);
  } catch (error) {
    if (error instanceof ChangedMeanwhile) {
      return error;
    }
    throw await stoppedBy(id, before, error, undefined);
  }
  const saved = {
    ...layer,
    kept: [...(layer.kept ?? []), { carry, paths: outermost(conflicts) }],
  };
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
