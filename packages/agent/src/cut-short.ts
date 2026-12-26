/**
 * WHAT A REMOVAL THAT NEVER FINISHED LEFT OF A LINUX VIEW, told from the
 * workspace, and the view made whole again.
 *
 * An archive writes its answer ({@link answerFile}) before the copy goes. A
 * removal begins with one rename now (layer.ts `removeLayer`), so what stands
 * after it is no workspace. An agent of 0.1.19 or before deleted a view's
 * files under its record, which looks like the workspace's from outside:
 * read so, half of the delegate's files would be saved as all of them, over
 * the carry that has them all. A clone or a Mac's copy goes from its path in
 * one rename in every build, so one that stands is whole.
 *
 * What tells it is the answer: it goes once the workspace is made again, so
 * one written after the view was made is about this view. It does not say
 * that a file is missing, since the same answer stands where the removal
 * failed before its first deletion and work went on. So the view is read
 * against the carry the answer names, by content ({@link cutShortOf}):
 *
 * - nothing in it that the carry lacks: an archive finishes the removal and
 *   gives the answer again;
 * - something newer, or a session that starts in it: what is missing is put
 *   back from the carry under the newer work ({@link putTogether}), and the
 *   view goes on, or is archived, whole.
 *
 * Nothing on disk says whether a removal or the delegate took a file only the
 * carry has: it is put back, and its delegate told which ({@link
 * tellPutBack}).
 */
import { randomUUID } from "node:crypto";
import {
  chmod,
  copyFile,
  lstat,
  mkdir,
  readlink,
  rename,
  rm,
  symlink,
  unlink,
} from "node:fs/promises";
import { join } from "node:path";
import { unlessGone } from "@cawco/core/absent";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import {
  workspaceCarriesDir,
  workspaceCreateFile,
  workspacesDir,
} from "@cawco/core/paths/workspace";
import { readRecord, writeStateFile } from "@cawco/core/state-file";
import { WorkspaceArchivedSchema } from "@cawco/core/stored-shapes";
import { carryWords } from "@cawco/core/words/carry";
import type { WorkspaceArchived } from "@cawco/core/workspace/controls";
import { z } from "zod";
import { tell } from "./boundary/tell";
import {
  type Bytes,
  bytesOf,
  hashFile,
  isFromFolder,
  namesIn,
  onDisk,
  pathIn,
  permissionsOf,
  type Stat,
  statAt,
  textOf,
  whileOpen,
} from "./byte-names";
import {
  changesOf,
  deletedIn,
  foldersIn,
  leftSome,
  marksIn,
  PUT_BACK,
  partAt,
  readmeOf,
} from "./carry";
import { openedFor, ownPermissions, whileRead } from "./closed-entries";
import { tagsAt } from "./entry-tags";
import type { FileAttribute } from "./file-attributes";
import { putMarks } from "./folder-marks";
import {
  ensureView,
  type FolderWork,
  isCopiedUp,
  type Layer,
  viewPath,
  workOf,
} from "./layer";
import { tellFirst } from "./read-first";
import { removeTree } from "./remove-tree";
import { errorText } from "./session-log";
import { wayFrom } from "./text-names";

/**
 * What the archive of workspace `id` answered, kept beside its carries from
 * before its copy goes until it is made again: a hub that ended before it
 * heard asks once more, of a copy that is gone, and is told where the
 * workspace comes back from all the same (workspace.ts `answeredBefore`).
 */
export const answerFile = (id: string): string =>
  join(workspaceCarriesDir(), `${id}.json`);

/** The archive's answer about workspace `id` as it stands: one from before it was last made is about none. */
const answerNow = async (
  id: string
): Promise<WorkspaceArchived | undefined> => {
  const [answered, made] = await Promise.all(
    [answerFile(id), workspaceCreateFile(id)].map((path) =>
      lstat(path).catch(unlessGone(undefined))
    )
  );
  return answered && made && answered.mtimeMs > made.mtimeMs
    ? await readRecord(answerFile(id), WorkspaceArchivedSchema)
    : undefined;
};

/** What a carry has of a folder workspace: the files it wrote, each by where the carry has it, the links it lists, what was deleted, the folders that are its work by themselves. */
interface Earlier {
  /** The carry's folders of what it wrote (carry.ts `Part`). */
  changes: readonly Bytes[];
  deleted: ReadonlySet<Bytes>;
  files: ReadonlyMap<Bytes, Bytes>;
  folders: ReadonlySet<Bytes>;
  links: ReadonlyMap<Bytes, Bytes>;
  /** The permissions it says each had. */
  modes: ReadonlyMap<Bytes, number>;
  /** The folders those files and links are in: what of the folder's own stood there as a file was deleted. */
  over: ReadonlySet<Bytes>;
  /** And the tags (entry-tags.ts). */
  tags: ReadonlyMap<Bytes, readonly FileAttribute[]>;
  /** What its list of deletions reads as, when it can't be trusted (carry.ts `deletedIn`). */
  unsure: readonly string[];
  written: ReadonlySet<Bytes>;
}

const NOTHING_EARLIER: Earlier = {
  changes: [],
  deleted: new Set(),
  files: new Map(),
  folders: new Set(),
  links: new Map(),
  over: new Set(),
  modes: new Map(),
  tags: new Map(),
  unsure: [],
  written: new Set(),
};

const readEarlier = async (carry: string): Promise<Earlier> => {
  // Written last, so a carry with none is not whole.
  await lstat(readmeOf(carry));
  const { files, links, parts } = await partAt(changesOf(carry));
  const written = [...files.keys(), ...links.keys()].filter(isFromFolder);
  const { deleted, unsure } = await deletedIn(carry, files.size + links.size);
  const [folders, marks] = await Promise.all([
    foldersIn(carry),
    marksIn(carry),
  ]);
  return {
    changes: parts.flatMap((one) => (one.files ? [bytesOf(one.files)] : [])),
    deleted: new Set(deleted.filter(isFromFolder)),
    files,
    folders: new Set(folders),
    links,
    over: new Set(written.flatMap(foldersOver)),
    modes: new Map(marks?.modes),
    tags: new Map(marks?.attributes),
    unsure,
    written: new Set(written),
  };
};

/** What the view's own layers have at a path: a file or link, a folder the delegate `made`, a `folder` it only wrote or deleted in, or the mark of a deletion. */
type Mine = "deleted" | "entry" | "folder" | "made";

/** {@link Mine} of the entry `found` at `at` in one of the view's uppers. */
const mineOf = (at: Bytes, found: Stat): Mine => {
  if (found.isDirectory()) {
    return isCopiedUp(textOf(at)) ? "folder" : "made";
  }
  return found.isCharacterDevice() && found.rdev === 0n ? "deleted" : "entry";
};

const mineIn = async (id: string, layer: Layer): Promise<Map<Bytes, Mine>> => {
  const mine = new Map<Bytes, Mine>();
  for (const mount of layer.mounts ?? []) {
    const under = bytesOf(wayFrom(layer.folder, mount.at));
    const upper = bytesOf(mount.upper);
    const look = async (dir: Bytes): Promise<void> => {
      for (const name of await namesIn(pathIn(upper, dir))) {
        const path = pathIn(dir, name);
        const found = await statAt(pathIn(upper, path));
        if (found) {
          mine.set(pathIn(under, path), mineOf(pathIn(upper, path), found));
        }
        if (found) {
          await openedFor(id, textOf(pathIn(upper, path)), found);
        }
        if (found?.isDirectory()) {
          await look(path);
        }
      }
    };
    await look("");
  }
  return mine;
};

/** The folders `path` is in, outermost first. */
const foldersOver = (path: Bytes): Bytes[] =>
  path
    .split("/")
    .slice(0, -1)
    .map((_, at, parts) => parts.slice(0, at + 1).join("/"));

const isAt = (among: ReadonlySet<Bytes>, path: Bytes): boolean =>
  among.has(path) || foldersOver(path).some((over) => among.has(over));

const targetOf = async (path: Bytes): Promise<Bytes> =>
  (await readlink(onDisk(path), { encoding: "buffer" })).toString("latin1");

const hashOf = (path: Bytes): Promise<string> =>
  hashFile(path, new Bun.CryptoHasher("sha256"));

/** Whether what stands at `at` (`found`) is what `earlier` has of `path`, by content. */
const isSame = async (
  earlier: Earlier,
  path: Bytes,
  at: Bytes,
  found: Stat | undefined
): Promise<boolean> => {
  const target = earlier.links.get(path);
  if (target !== undefined) {
    return found?.isSymbolicLink() === true && (await targetOf(at)) === target;
  }
  const kept = earlier.files.get(path);
  return (
    kept !== undefined &&
    found?.isFile() === true &&
    found.size === (await statAt(kept))?.size &&
    (await hashOf(at)) === (await hashOf(kept))
  );
};

/** The name of what is being put back, until it is whole and takes its own. */
const PUTTING = ".cawco-putting-back-";

const isPutting = (path: Bytes): boolean =>
  path.slice(path.lastIndexOf("/") + 1).startsWith(PUTTING);

/** A view that stands beside an archive's answer about it. */
export interface CutShort {
  answer: WorkspaceArchived;
  /** The paths whose version in the carry is another than the delegate's now. */
  clashing: Bytes[];
  earlier: Earlier;
  /** What the folder has and the view hides, with nothing that says it was deleted: a file the removal took from a folder the delegate had made anew. */
  hidden: Bytes[];
  /** Whether it holds anything the carry lacks. */
  isNewer: boolean;
  mine: ReadonlyMap<Bytes, Mine>;
  /** Why the carry the answer names can't be read. */
  unread: string | undefined;
}

/** Workspace `id`'s view `layer` read against the carry its archive's answer names; undefined when no answer is about it, as of any workspace that goes on. */
export const cutShortOf = (
  id: string,
  layer: Layer
): Promise<CutShort | undefined> =>
  whileRead(id, () => cutShortRead(id, layer));

const cutShortRead = async (
  id: string,
  layer: Layer
): Promise<CutShort | undefined> => {
  if (layer.form !== "overlay" || !layer.made) {
    return;
  }
  const answer = await answerNow(id);
  if (!answer) {
    return;
  }
  const { earlier, unread } = await earlierOf(answer.carry);
  const [mine, work, begun] = await Promise.all([
    mineIn(id, layer),
    workOf(id, layer),
    readRecord(putBackIn(stateOf(id)), PutBackSchema),
  ]);
  // What a run that ended partway took away to put another there is no deletion of the delegate's.
  for (const path of (begun?.missing ?? []).concat(begun?.standing ?? [])) {
    if (mine.get(bytesOf(path)) === "deleted") {
      mine.delete(bytesOf(path));
    }
  }
  const newer: Bytes[] = [];
  const hidden: Bytes[] = [];
  for (const one of [...work.anew, ...work.changed]) {
    const path = bytesOf(one.path);
    const is = isPutting(path)
      ? "kept"
      : await againstEarlier(layer, earlier, mine, {
          isDeletion: one.change === "delete",
          path,
        });
    if (is === "newer") {
      newer.push(path);
    } else if (is === "hidden") {
      hidden.push(path);
    }
  }
  newer.push(...(await foldersNewer(layer, earlier, work.folders)));
  newer.push(...(await tagsNewer(layer, earlier, work.tagged)));
  // A folder made where the carry deleted one: the folder itself has one there too, so no change says so.
  for (const path of earlier.deleted) {
    const isCarried = earlier.folders.has(path) || earlier.over.has(path);
    if (mine.get(path) === "made" && !isCarried) {
      newer.push(path);
    }
  }
  return {
    answer,
    clashing: newer.filter((path) => earlier.written.has(path)),
    earlier,
    hidden,
    isNewer: newer.length > 0,
    mine,
    unread,
  };
};

/** Of `folders`, the delegate's work by themselves, those the carry does not have as they are now. One it made whose files the removal took only looks left empty. */
const foldersNewer = async (
  layer: Layer,
  earlier: Earlier,
  folders: FolderWork["folders"]
): Promise<Bytes[]> => {
  const newer: Bytes[] = [];
  for (const one of folders) {
    const path = bytesOf(one.path);
    const [at, found] = await ownOf(layer, path);
    const isKept =
      earlier.folders.has(path) &&
      found !== undefined &&
      earlier.modes.get(path) === ownPermissions(at, found);
    const isEmptied =
      earlier.over.has(path) &&
      !(await statAt(pathIn(bytesOf(layer.folder), path)));
    if (!(isKept || isEmptied)) {
      newer.push(path);
    }
  }
  return newer;
};

/** Of `tagged`, those with a tag of the delegate's that the carry does not have so. */
const tagsNewer = async (
  layer: Layer,
  earlier: Earlier,
  tagged: FolderWork["tagged"]
): Promise<Bytes[]> => {
  const newer: Bytes[] = [];
  for (const path of tagged.map(bytesOf)) {
    const [at] = await ownOf(layer, path);
    const had = new Map(earlier.tags.get(path));
    if (tagsAt(at).some(([name, value]) => had.get(name) !== value)) {
      newer.push(path);
    }
  }
  return newer;
};

/** What the carry an answer names has, or why it can't be read; nothing for an answer that names none, whose workspace held nothing. */
const earlierOf = async (
  carry: string | null
): Promise<{ earlier: Earlier; unread: string | undefined }> => {
  if (!carry) {
    return { earlier: NOTHING_EARLIER, unread: undefined };
  }
  try {
    return { earlier: await readEarlier(carry), unread: undefined };
  } catch (error) {
    const isGone = !(await lstat(carry).catch(unlessGone(undefined)));
    return {
      earlier: NOTHING_EARLIER,
      unread: isGone ? carryWords.carryGone : errorText(error),
    };
  }
};

/** What the change the view shows at `path` is: one the carry has too (`kept`), or one that only the removal can have made of it (`hidden`, {@link CutShort}), or the delegate's since. */
const againstEarlier = async (
  layer: Layer,
  earlier: Earlier,
  mine: ReadonlyMap<Bytes, Mine>,
  { isDeletion, path }: { isDeletion: boolean; path: Bytes }
): Promise<"hidden" | "kept" | "newer"> => {
  const isWritten = earlier.written.has(path);
  if (isDeletion) {
    if (isAt(earlier.deleted, path)) {
      return "kept";
    }
    if (mine.has(path)) {
      return "newer";
    }
    // No mark says so: it was in a folder made anew and is gone from there, or a run of this took it.
    return isWritten || earlier.over.has(path) ? "kept" : "hidden";
  }
  const [at, found] = await ownOf(layer, path);
  return isWritten && (await isSame(earlier, path, at, found))
    ? "kept"
    : "newer";
};

/** Where the view's own layers have `path`, and what is there. */
const ownOf = async (
  layer: Layer,
  path: Bytes
): Promise<[Bytes, Stat | undefined]> => {
  for (const mount of [...(layer.mounts ?? [])].reverse()) {
    const under = bytesOf(wayFrom(layer.folder, mount.at));
    if (under === "" || path === under || path.startsWith(`${under}/`)) {
      const way = under === "" ? path : path.slice(under.length + 1);
      const at = pathIn(bytesOf(mount.upper), way);
      return [at, await statAt(at)];
    }
  }
  return ["", undefined];
};

/** What was put back into a view, until its delegate is told: kept in its state dir, and in the carry when it is put away first. */
const PutBackSchema = z.object({
  /** The carry it came from. */
  carry: z.string().nullable(),
  /** Of the delegate's files, those whose earlier version is in the carry. */
  earlier: z.array(z.string()),
  /** The files that were missing. */
  missing: z.array(z.string()),
  /** What stood in the view that the carry says was deleted, a file in the place of a folder of its among it: taken away before the missing ones are put there. */
  standing: z.array(z.string()),
  /** Whether the carry says of some entries that they were never saved. */
  unsaved: z.boolean(),
  unsure: z.array(z.string()),
});
type PutBack = z.infer<typeof PutBackSchema>;

const putBackIn = (dir: string): string => join(dir, PUT_BACK);
const stateOf = (id: string): string => join(workspacesDir(), id);

const both = (one: readonly string[], other: readonly string[]): string[] => [
  ...new Set([...one, ...other]),
];

/** The entry at `source` put at `target` in the view in one step, over a file or folder there: it is never there in part. */
const placed = async (
  source: Bytes,
  target: Bytes,
  link: Bytes | undefined
): Promise<void> => {
  const beside = pathIn(
    target.slice(0, target.lastIndexOf("/")),
    `${PUTTING}${randomUUID()}`
  );
  const found = link === undefined ? await statAt(source) : undefined;
  if (found?.isDirectory()) {
    await mkdir(onDisk(target), { mode: 0o700, recursive: true });
    for (const name of await namesIn(source)) {
      await placed(pathIn(source, name), pathIn(target, name), undefined);
    }
    await chmod(onDisk(target), permissionsOf(found));
    return;
  }
  const to =
    link ?? (found?.isSymbolicLink() ? await targetOf(source) : undefined);
  if (to === undefined) {
    await copyFile(onDisk(source), onDisk(beside));
    await chmod(onDisk(beside), found ? permissionsOf(found) : 0o600);
  } else {
    await symlink(onDisk(to), onDisk(beside));
  }
  if ((await statAt(target))?.isDirectory()) {
    await removeTree(onDisk(target).toString());
  }
  await rename(onDisk(beside), onDisk(target));
};

/** The folders `path` is in, in the view at `top`, there as folders, each made with the permissions the carry's has: `made` gets those. Throws where a link or a file stands on the way, past which it is another's. */
const wayMade = async (
  top: Bytes,
  { changes }: Earlier,
  path: Bytes,
  made: Set<Bytes>
): Promise<void> => {
  for (const over of foldersOver(path)) {
    const found = await statAt(pathIn(top, over));
    if (!found) {
      const [kept] = (
        await Promise.all(changes.map((from) => statAt(pathIn(from, over))))
      ).filter((one) => one !== undefined);
      await mkdir(onDisk(pathIn(top, over)), { mode: 0o700 });
      await chmod(
        onDisk(pathIn(top, over)),
        kept ? permissionsOf(kept) : 0o700
      );
      made.add(over);
    } else if (!found.isDirectory()) {
      throw new Error(carryWords.notFolder(textOf(over)));
    }
  }
};

/** Every path written, by the carry or in the view, and every folder made there, with the folders it is in: what was deleted there was made anew. */
const madeAnew = (
  { written }: Earlier,
  mine: ReadonlyMap<Bytes, Mine>
): Set<Bytes> => {
  const own = [...mine].flatMap(([path, is]) =>
    is === "entry" || is === "made" ? [path] : []
  );
  return new Set(
    [...written, ...own].flatMap((path) => [path, ...foldersOver(path)])
  );
};

/** What of `earlier` the view at `top` lacks: what it wrote, but where the delegate has something else by now (`clashing`), and what it deleted that is there. */
const lackedIn = async (
  { earlier, mine }: CutShort,
  top: Bytes
): Promise<{ clashing: Bytes[]; missing: Bytes[]; standing: Bytes[] }> => {
  const clashing: Bytes[] = [];
  const missing: Bytes[] = [];
  const standing: Bytes[] = [];
  const isBlocked = (path: Bytes): boolean =>
    foldersOver(path).some((over) => {
      const there = mine.get(over);
      return there === "deleted" || there === "entry";
    });
  for (const path of earlier.written) {
    const there = mine.get(path);
    if (isBlocked(path) || there === "folder" || there === "made") {
      clashing.push(path);
    } else if (!mine.has(path)) {
      const at = pathIn(top, path);
      if (!(await isSame(earlier, path, at, await statAt(at)))) {
        missing.push(path);
      }
    }
  }
  const anew = madeAnew(earlier, mine);
  for (const path of earlier.deleted) {
    const there = mine.get(path);
    // Not marked any more, or a folder with nothing but marks in it: one whose deletion was cut short.
    const isOwed =
      there === undefined || (there === "folder" && !anew.has(path));
    if (isOwed && !isBlocked(path) && (await statAt(pathIn(top, path)))) {
      standing.push(path);
    }
  }
  for (const path of await filesOnTheWay(missing, mine, top)) {
    if (!earlier.deleted.has(path)) {
      standing.push(path);
    }
  }
  return { clashing, missing, standing };
};

/** The files and links of the folder's own that stand in the view at `top` where one of `missing` has a folder over it: each was deleted for that folder, whatever the carry's list says. */
const filesOnTheWay = async (
  missing: readonly Bytes[],
  mine: ReadonlyMap<Bytes, Mine>,
  top: Bytes
): Promise<Bytes[]> => {
  const found: Bytes[] = [];
  for (const over of new Set(missing.flatMap(foldersOver))) {
    if (!mine.has(over)) {
      const there = await statAt(pathIn(top, over));
      if (there && !there.isDirectory()) {
        found.push(over);
      }
    }
  }
  return found;
};

/** One of an earlier run's that was not whole yet, gone from the view at `top`. */
const clearPutting = async (
  mine: ReadonlyMap<Bytes, Mine>,
  top: Bytes
): Promise<void> => {
  for (const path of mine.keys()) {
    if (isPutting(path)) {
      await unlink(onDisk(pathIn(top, path))).catch(unlessGone(undefined));
    }
  }
};

/**
 * The view that `cut` read made whole: what the removal took is there again,
 * from the carry, and what is newer stands. What is to be put back is on
 * record first, and each entry takes its name once it is whole, so a run that
 * ends partway is begun again by the next, which finds the rest missing. The
 * answer goes last, once all of it reads as the carry has it. Answers what
 * could not be put back, each with why: the answer stands then.
 */
const putTogether = async (
  id: string,
  layer: Layer,
  cut: CutShort
): Promise<string[]> => {
  const { answer, earlier, hidden, mine } = cut;
  const top = bytesOf(viewPath(await ensureView(id, layer), layer.folder));
  await clearPutting(mine, top);
  const { clashing, missing, standing } = await lackedIn(cut, top);
  const before = await readRecord(putBackIn(stateOf(id)), PutBackSchema);
  await writeStateFile(
    putBackIn(stateOf(id)),
    JSON.stringify({
      carry: answer.carry,
      earlier: both(
        before?.earlier ?? [],
        [...cut.clashing, ...clashing].map(textOf)
      ),
      missing: both(before?.missing ?? [], missing.map(textOf)),
      standing: both(before?.standing ?? [], standing.map(textOf)),
      unsaved: answer.carry !== null && (await leftSome(answer.carry)),
      unsure: [...earlier.unsure],
    } satisfies PutBack)
  );
  const failed: string[] = [];
  const each = async (
    paths: readonly Bytes[],
    act: (path: Bytes, at: Bytes) => Promise<void>
  ): Promise<void> => {
    for (const path of paths) {
      try {
        await whileOpen({
          act: () => act(path, pathIn(top, path)),
          folders: ["", ...foldersOver(path)].map((over) => pathIn(top, over)),
        });
      } catch (error) {
        failed.push(carryWords.withWhy(textOf(path), errorText(error)));
      }
    }
  };
  const made = new Set<Bytes>();
  await each(standing, async (path, at) => {
    await wayMade(top, earlier, path, made);
    await removeTree(onDisk(at).toString());
  });
  await each(missing, async (path, at) => {
    await wayMade(top, earlier, path, made);
    await placed(earlier.files.get(path) ?? "", at, earlier.links.get(path));
    if (!(await isSame(earlier, path, at, await statAt(at)))) {
      throw new Error(carryWords.notSame);
    }
  });
  await each(hidden, async (path, at) => {
    await wayMade(top, earlier, path, made);
    await placed(pathIn(bytesOf(layer.folder), path), at, undefined);
  });
  const alone = [...earlier.folders].filter((path) => !mine.has(path));
  await each(alone, async (path) => {
    await wayMade(top, earlier, `${path}/`, made);
  });
  const back = new Set([...missing, ...made, ...alone]);
  await putMarks(top, {
    attributes: [],
    modes: [...earlier.modes].filter(([path]) => back.has(path)),
  });
  if (failed.length === 0 && cut.unread === undefined) {
    await rm(answerFile(id), { force: true });
  }
  console.info(
    `[workspace] ${id}: its view of ${layer.folder} stood beside the answer of an archive that never finished: ${missing.length} missing file(s) put back from ${answer.carry ?? "no carry"}, ${standing.length} deleted again, ${hidden.length} shown again from the folder${failed.length > 0 ? `, and not ${failed.join("; ")}` : ""}`
  );
  return failed;
};

/** One reading of a workspace's view at a time: a session's start and a landing may both ask. */
const turns = makeKeyedLock<string>();

/** {@link putTogether} for an archive, which goes on with the view once it is whole. */
export const wholeForArchive = (
  id: string,
  layer: Layer,
  cut: CutShort
): Promise<string[]> =>
  whileRead(id, () => turns.run(id, () => putTogether(id, layer, cut)));

/**
 * Workspace `id`'s view `layer` whole before anything goes on in it, a
 * session or a landing, when an archive of it never finished
 * ({@link putTogether}); and its delegate told, with its next command, what
 * was put back and what could not be.
 */
export const wholeToGoOn = (id: string, layer: Layer): Promise<void> =>
  whileRead(id, () => turns.run(id, () => madeWhole(id, layer)));

const madeWhole = async (id: string, layer: Layer): Promise<void> => {
  const cut = await cutShortOf(id, layer);
  const failed = cut ? await putTogether(id, layer, cut) : [];
  if (cut?.answer.carry && cut.unread !== undefined) {
    await tell(id, carryWords.cutShortUnread(cut.answer.carry, cut.unread));
  }
  if (failed.length > 0) {
    await tell(id, carryWords.cutShortFailed(cut?.answer.carry ?? "", failed));
  }
  await tellPutBack(id, stateOf(id));
};

/** What the record in `dir`, workspace `id`'s state dir or the carry it was made again from, says was put back into its view told to its delegate; the record then goes from its state dir. */
export const tellPutBack = async (id: string, dir: string): Promise<void> => {
  const back = await readRecord(putBackIn(dir), PutBackSchema);
  if (!back) {
    return;
  }
  const line = carryWords.cutShortBack(back);
  if (line) {
    await tellFirst(id, line);
  }
  if (dir === stateOf(id)) {
    await rm(putBackIn(dir), { force: true });
  }
};

/** What was put back into workspace `id`'s view, and its delegate was not told of, in its new carry `carry` too. */
export const keepPutBack = async (id: string, carry: string): Promise<void> => {
  await copyFile(putBackIn(stateOf(id)), putBackIn(carry)).catch(
    unlessGone(undefined)
  );
};
