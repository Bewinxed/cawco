/**
 * WORK OF A FOLDER WORKSPACE THAT AN EARLIER CARRY STILL HAS, put in the
 * workspace as it is made again. An agent of 0.1.22 or before, back for a
 * while after an update was rolled back, makes a workspace again without
 * what it does not know of a carry (carry-older.ts), and what it writes then
 * lacks that; or it goes on without the whole carry. So each carry that no
 * build which knows all of it has gone on from (carry.ts
 * `unsettledCarries`) is read once more, after the one the workspace is made
 * from, the latest first.
 *
 * What is newer stands: nothing goes over what the workspace changed since,
 * nor where the folder itself has changed since that work began (layer.ts
 * `asItBegan`). What so stays away is named, once, with where it is.
 *
 * Whether the older agent went on from a carry is told by when its work
 * began, which every build hands on: then only what that agent leaves in one
 * is looked for, as its delegate has gone on with the rest. If not, all of it
 * is, unless some of it is in the folder already, as it is once it landed:
 * then what is not there was let go of, or has moved on.
 */
import { basename } from "node:path";
import { carryWords } from "@cawco/core/words/carry";
import type { CarryLeft, WorkspaceRef } from "@cawco/core/workspace/controls";
import {
  type Bytes,
  bytesOf,
  hashFile,
  pathIn,
  permissionsOf,
  type Stat,
  statAt,
  targetAt,
  textOf,
} from "./byte-names";
import {
  carriesOf,
  changesOf,
  isLoose,
  type Part,
  settleCarries,
  sinceFile,
  unsettledCarries,
} from "./carry";
import { everyName, laid, looseLeft, type Saved, savedIn } from "./carry-back";
import { ownPermissions } from "./closed-entries";
import { tagsAt } from "./entry-tags";
import type { FileAttribute } from "./file-attributes";
import { changesNow } from "./folder-landing";
import type { Marks } from "./folder-marks";
import { folded } from "./kept-out";
import {
  asItBegan,
  copyPathSync,
  modesBegun,
  nameAt,
  readLayer,
  startedAt,
  tagsBegun,
} from "./layer";
import { tellFirst } from "./read-first";
import { isUnspoken, leafOf } from "./text-names";

/**
 * What `carry` a workspace is made again from leaves out of its earlier ones,
 * put in `workspace`, which is told; answers what stays in them, after what
 * stayed in that one (`stayed`). Files that lie loose in a later carry are
 * said with the work they came after, where some of that is back.
 */
export const putEarlierWork = async (
  workspace: WorkspaceRef,
  carry: string | undefined,
  stayed: readonly CarryLeft[]
): Promise<CarryLeft[]> => {
  const left = [...stayed];
  const back: { earlier: string; names: string[] }[] = [];
  const open = (await unsettledCarries(workspace.id)).filter(
    (one) => one !== carry
  );
  for (const earlier of open.toReversed()) {
    const put = await putEarlier(workspace, earlier, carry);
    left.push(...put.left);
    if (put.names.length > 0) {
      back.push({ earlier, names: put.names });
    }
  }
  const [first] = open;
  if (first) {
    // Saved after a carry that knew better: named with it, and once like it.
    for (const other of await carriesOf(workspace.id)) {
      const isLater = basename(other) > basename(first);
      if (isLater && other !== carry && (await isLoose(other))) {
        left.push(looseLeft(other));
      }
    }
  }
  if (back.length === 0) {
    return left;
  }
  const isLooseLeft = ({ what }: CarryLeft): boolean =>
    what === carryWords.looseWork;
  const loose = new Set(left.filter(isLooseLeft).map(({ at }) => at));
  for (const [at, { earlier, names }] of back.entries()) {
    await tellFirst(
      workspace.id,
      carryWords.earlierBack(
        earlier,
        everyName(names),
        at === back.length - 1 ? [...loose] : []
      )
    );
  }
  return left.filter((one) => !isLooseLeft(one));
};

/** One path of a carry, as the workspace and the folder stand to it: `there`, the folder has it so; `newer`, either has changed there since; `lacked`, neither. */
type Stands = "lacked" | "newer" | "there";

const putEarlier = async (
  workspace: WorkspaceRef,
  earlier: string,
  carry: string | undefined
): Promise<{ left: CarryLeft[]; names: string[] }> => {
  const layer = await readLayer(workspace.id);
  if (!layer) {
    return { left: [], names: [] };
  }
  const since = sinceFile(earlier);
  const wentOn =
    carry !== undefined &&
    (await startedAt(sinceFile(carry))) === (await startedAt(since));
  const { left, saved } = await savedIn(earlier);
  const before = await changesNow(workspace.id);
  const isTouched = touchedBy(before.changed.map(({ path }) => path));
  const began = await asItBegan(workspace.id, since);
  const folder = bytesOf(layer.folder);
  const standsOf = async (path: Bytes): Promise<Stands> => {
    if (await isThere(folder, saved, path)) {
      return "there";
    }
    return !isTouched(textOf(path)) && (await began(textOf(path)))
      ? "lacked"
      : "newer";
  };
  const stands = new Map<Bytes, Stands>();
  for (const path of pathsOf(saved)) {
    // What the older agent reads it went on with.
    if (!(wentOn && !isUnspoken(textOf(path)))) {
      stands.set(path, await standsOf(path));
    }
  }
  const those = (is: Stands, odd = false): Bytes[] =>
    [...stands].flatMap(([path, one]) =>
      one === is && (!odd || isUnspoken(textOf(path))) ? [path] : []
    );
  const hasLanded = !wentOn && those("there").length > 0;
  const put = new Set(those("lacked", hasLanded));
  const { newer, work } = await onlyThese(
    workspace,
    earlier,
    saved,
    put,
    folder
  );
  const names = namesIn(work);
  if (names.length > 0) {
    const back = await laid(workspace, earlier, work);
    left.push(...back.left);
    await requireOnly(workspace.id, earlier, before, names);
  }
  const stay = (
    paths: readonly Bytes[],
    why: string,
    what: (named: string) => string = carryWords.earlierOnes
  ): void => {
    if (paths.length > 0) {
      left.push({ at: earlier, what: what(everyName(paths.map(textOf))), why });
    }
  };
  stay([...those("newer"), ...newer.entries], carryWords.somethingThere);
  stay(newer.modes, carryWords.somethingThere, carryWords.permissions);
  stay(newer.tags, carryWords.somethingThere, carryWords.tags);
  stay(
    those("lacked").filter((path) => !put.has(path)),
    carryWords.wentOnWithout
  );
  return { left, names };
};

/** Every file and link `saved` wrote or deleted. */
const pathsOf = ({ deleted, part }: Saved): Bytes[] => [
  ...part.files.keys(),
  ...part.links.keys(),
  ...deleted,
];

/** Whether a path is one of `changed`, or in one, or over one: by the letters alone, as a Mac's disk has them. */
const touchedBy = (changed: readonly string[]): ((path: string) => boolean) => {
  const all = changed.map(folded);
  return (path) => {
    const at = folded(path);
    return all.some(
      (one) =>
        one === at || one.startsWith(`${at}/`) || at.startsWith(`${one}/`)
    );
  };
};

/** Whether the folder at `folder` has `path` as `saved` does: the same file or link, or nothing where that deleted it. */
const isThere = async (
  folder: Bytes,
  { part }: Pick<Saved, "part">,
  path: Bytes
): Promise<boolean> => {
  const at = pathIn(folder, path);
  const found = await statAt(at);
  const target = part.links.get(path);
  if (target !== undefined) {
    return (
      found?.isSymbolicLink() === true &&
      bytesOf(await targetAt(textOf(at))) === target
    );
  }
  const file = part.files.get(path);
  if (file === undefined) {
    return found === undefined;
  }
  return found?.isFile() === true && (await isSameFile(at, found, file));
};

const isSameFile = async (
  one: Bytes,
  { size }: Stat,
  other: Bytes
): Promise<boolean> => {
  if ((await statAt(other))?.size !== size) {
    return false;
  }
  const [mine, theirs] = await Promise.all(
    [one, other].map((path) => hashFile(path, new Bun.CryptoHasher("sha256")))
  );
  return mine === theirs;
};

/** What of a carry stays there, since something newer stands: folders and spellings by themselves (`entries`), permissions of folders, and tags. */
interface Newer {
  entries: Bytes[];
  modes: Bytes[];
  tags: Bytes[];
}

/** Of `saved`, in the carry `earlier`, what goes in `workspace`: the files, links and deletions `put`, and what of its folders, names and marks the workspace lacks, where nobody has set them otherwise since; and those somebody has. */
const onlyThese = async (
  { id, path }: WorkspaceRef,
  earlier: string,
  saved: Saved,
  put: ReadonlySet<Bytes>,
  folder: Bytes
): Promise<{ newer: Newer; work: Saved }> => {
  const newer: Newer = { entries: [], modes: [], tags: [] };
  const { marks, part } = saved;
  const top = bytesOf(copyPathSync(id, path));
  const only = <T>(all: ReadonlyMap<Bytes, T>): Map<Bytes, T> =>
    new Map([...all].filter(([one]) => put.has(one)));
  const files = only(part.files);
  const alone: Bytes[] = [];
  const others = [...part.files.keys()].filter((one) => !put.has(one));
  for (const one of saved.alone) {
    const kept = await inPart(earlier, part, one);
    if (!kept?.isDirectory()) {
      continue;
    }
    const found = await statAt(pathIn(top, one));
    if (found) {
      others.push(one);
      if (!found.isDirectory()) {
        newer.entries.push(one);
      }
    } else {
      alone.push(one);
    }
  }
  const respelled: Saved["respelled"][number][] = [];
  for (const one of saved.respelled) {
    const now = one.isFolder ? await nameAt(textOf(top), one.path) : undefined;
    if (now === one.was && now !== leafOf(one.path)) {
      respelled.push(one);
    } else if (now !== undefined && now !== leafOf(one.path)) {
      newer.entries.push(bytesOf(one.path));
    }
  }
  const isPut = (one: Bytes): boolean =>
    put.has(one) ||
    alone.some((made) => made === one || made.startsWith(`${one}/`));
  const work: Saved = {
    alone,
    deleted: saved.deleted.filter((one) => put.has(one)),
    marks:
      marks &&
      (await marksLacked(earlier, saved, { folder, isPut, newer, top })),
    // With none of its files to put, the part is left out whole.
    part: {
      ...part,
      files,
      links: only(part.links),
      parts: files.size + alone.length > 0 ? part.parts : [],
    },
    respelled,
    without: others,
  };
  return { newer, work };
};

/** What the carry `earlier` has at `path` among what it wrote. */
const inPart = async (
  earlier: string,
  { files, parts }: Part,
  path: Bytes
): Promise<Stat | undefined> => {
  const file = files.get(path);
  if (file !== undefined) {
    return await statAt(file);
  }
  for (const one of parts) {
    const found = await statAt(
      pathIn(bytesOf(one.files ?? changesOf(earlier)), path)
    );
    if (found) {
      return found;
    }
  }
};

/** What a folder an older agent makes again is open to: its owner alone. */
const MADE_ANEW = 0o700;

/** What marks are read against: the person's folder, the workspace at `top`, what is put in it, and what of the carry stays. */
interface Onto {
  folder: Bytes;
  isPut: (path: Bytes) => boolean;
  newer: Newer;
  top: Bytes;
}

/** Of the marks of `saved` those that what stands in the workspace at `top` lacks: the permissions of what `isPut`, and of a folder that has what an older agent gave it, or what `folder` had as the work began and has yet; and each attribute that is not there. Those set otherwise since are `newer`. */
const marksLacked = async (
  earlier: string,
  { marks, part }: Saved,
  { folder, isPut, newer, top }: Onto
): Promise<Marks> => {
  const begun = await modesBegun(sinceFile(earlier));
  const lacked: Marks = { attributes: [], modes: [] };
  /** Whether the folder at `path`, `now`, has permissions nobody has given it since. */
  const isAsLeft = async (path: Bytes, now: Stat): Promise<boolean> => {
    const theirs = await statAt(pathIn(folder, path));
    const has = ownPermissions(pathIn(top, path), now);
    if (theirs) {
      const had = begun[textOf(path)];
      return (
        ownPermissions(pathIn(folder, path), theirs) === had && has === had
      );
    }
    const kept = await inPart(earlier, part, path);
    return [MADE_ANEW, kept && permissionsOf(kept)].includes(has);
  };
  for (const [path, mode] of marks?.modes ?? []) {
    const now = isPut(path) ? undefined : await statAt(pathIn(top, path));
    if (isPut(path)) {
      lacked.modes.push([path, mode]);
    } else if (
      now?.isDirectory() &&
      ownPermissions(pathIn(top, path), now) !== mode
    ) {
      if (await isAsLeft(path, now)) {
        lacked.modes.push([path, mode]);
      } else {
        newer.modes.push(path);
      }
    }
  }
  lacked.attributes = await tagsLacked(
    marks?.attributes ?? [],
    await tagsBegun(sinceFile(earlier)),
    { isPut, newer, top }
  );
  return lacked;
};

/** Of the tags `all` those that the entries in the workspace at `top` lack. One of a folder that it has otherwise is `newer`, but for what the folder had as the work began (`begun`): that is no work, and what is put back lacks it. */
const tagsLacked = async (
  all: Marks["attributes"],
  begun: Record<string, FileAttribute[]>,
  { isPut, newer, top }: Pick<Onto, "isPut" | "newer" | "top">
): Promise<Marks["attributes"]> => {
  const lacked: Marks["attributes"] = [];
  for (const [path, tags] of all) {
    const at = pathIn(top, path);
    if (!(isPut(path) || (await statAt(at)))) {
      continue;
    }
    const now = new Map(tagsAt(at));
    const before = new Map(isPut(path) ? [] : begun[textOf(path)]);
    const own = tags.filter(([name, value]) => before.get(name) !== value);
    const lacks = own.filter(([name]) => !now.has(name));
    const isNewer = own.some(
      ([name, value]) => now.has(name) && now.get(name) !== value
    );
    if (isNewer && !isPut(path)) {
      newer.tags.push(path);
    }
    if (lacks.length > 0) {
      lacked.push([path, lacks]);
    }
  }
  return lacked;
};

/** Everything of `saved` by path, once: what is put back, as its delegate reads it. */
const namesIn = (saved: Saved): string[] => [
  ...new Set([
    ...saved.respelled.map(({ path }) => path),
    ...[
      ...pathsOf(saved),
      ...saved.alone,
      ...(saved.marks?.attributes ?? []).map(([path]) => path),
      ...(saved.marks?.modes ?? []).map(([path]) => path),
    ].map(textOf),
  ]),
];

/** Throws when workspace `id` changes more than it did `before` and `names`, just put in it from the carry `earlier`: a landing would take that for its delegate's. The carry is settled then, so the workspace is made without it when it is asked for again. */
const requireOnly = async (
  id: string,
  earlier: string,
  before: Awaited<ReturnType<typeof changesNow>>,
  names: readonly string[]
): Promise<void> => {
  const known = new Set(
    [
      ...[...before.changed, ...before.marked].map(({ path }) => path),
      ...names,
    ].map(folded)
  );
  const now = await changesNow(id);
  const strayed = [...now.changed, ...now.marked].filter(
    ({ path }) => !known.has(folded(path))
  );
  if (strayed.length > 0) {
    await settleCarries(id);
    throw new Error(
      carryWords.strayed(earlier, everyName(strayed.map(({ path }) => path)))
    );
  }
};
