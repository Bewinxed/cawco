/**
 * What git ignores in a delegate's clone that no tool makes again: an edited
 * `.env`, a local database, data it made over hours. As the clone is put away
 * it goes into the clone's carry (carry.ts), and back into the clone cut
 * again, by a rename where both are on one disk, so an entry is in one of the
 * two whenever the agent ends, whole, with its permissions, times and links,
 * and no disk holds it twice.
 *
 * What a tool makes again is folder-inventory.ts's one list, a session's own
 * folder's too. What CawCo put in the clone goes with it, and so does a secret
 * file that is still the copy made of the checkout's (secret-files.ts).
 * Story files outside git (`.cawco/ui-mocks`) are kept here as any other file
 * for a project whose folder on the hub has none.
 *
 * In the carry:
 * - `ignored/`: each entry at its path in the clone. Its folder is this user's
 *   alone, and no workspace reads the carries;
 * - `ignored.json`: {@link IgnoredRecord}.
 *
 * Taking them is the last step of a carry, and putting them back the last of a
 * cut, once nothing after it can fail: a carry or a cut that fails is removed,
 * and must hold none of them.
 *
 * What a cut does not get back stays in its carry, and so does all of it when
 * an agent of 0.1.20 or before made the cut, which knows none of these. So a
 * cut looks in every carry of its workspace: the one it is made from, then
 * the earlier ones, whose files go only where the clone has nothing, as
 * what it has is newer ({@link putEarlierBack}). Once a clone that was
 * offered them is put away, they are not offered again ({@link markOffered}).
 */
import { constants, type Stats } from "node:fs";
import {
  chmod,
  copyFile,
  lstat,
  lutimes,
  mkdir,
  open,
  readdir,
  readlink,
  rename,
  symlink,
  writeFile,
} from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { unlessGone } from "@cawco/core/absent";
import { readRecord, writeStateFile } from "@cawco/core/state-file";
import { UI_MOCKS_DIR } from "@cawco/core/ui-mocks";
import { cloneWritten, isCawcoBelow } from "@cawco/core/workspace-policy";
import { z } from "zod";
import {
  type Bytes,
  bytesOf,
  filesUnder,
  hashFile,
  holdsFiles,
  mergeInto,
  moveEntry,
  namesIn,
  onDisk,
  pathIn,
  type Stat,
  shown,
  statAt,
  textOf,
} from "./byte-names";
import {
  againOf,
  carryFolder,
  IGNORED_DIR,
  ignoredFile,
  keptFolder,
  marksIn,
} from "./carry";
import { placedAsMade } from "./fleet";
import { isRemade, isRemadeFile } from "./folder-inventory";
import { putMarks } from "./folder-marks";
import { removeTree } from "./remove-tree";
import { hashAt, isOwnSecret, OWN, type Placed } from "./secret-files";

/** One entry that is kept, a folder whole and ending in `/`, with the bytes of its files. */
export interface IgnoredTop {
  bytes: number;
  path: Bytes;
}

/** What a carry says of the ignored files of its clone, a path as text-names.ts `textName` has it. */
const RecordSchema = z.object({
  /** The checkout's secret files the delegate deleted: none comes again. */
  deleted: z.array(z.string()),
  /** Every entry `ignored/` was given. */
  kept: z.array(z.string()),
  /** A clone was given what of them it had no other of: what `ignored/` still has stays there. */
  offered: z.literal(true).optional(),
  /** The checkout's secret files as they were copied into the clone (secret-files.ts `Placed`). */
  placed: z.record(z.string(), z.string()),
});
export type IgnoredRecord = z.infer<typeof RecordSchema>;

/** What the carry `carry` says of its clone's ignored files; undefined for one of a build that kept none. */
export const ignoredRecord = (
  carry: string
): Promise<IgnoredRecord | undefined> =>
  readRecord(ignoredFile(carry), RecordSchema);

/** {@link ignoredRecord} of a carry whose files no clone was offered yet. */
const openRecord = async (
  carry: string
): Promise<IgnoredRecord | undefined> => {
  const record = await ignoredRecord(carry);
  return record?.offered ? undefined : record;
};

const TRAILING_SLASH = /\/$/u;

/** A folder by the name of story files outside git (core ui-mocks.ts), what is in it, and the one it stands in: nobody's but the project's while the hub keeps it none. */
const STORIES = /(?:^|\/)\.cawco(?:$|\/ui-mocks(?:$|\/))/u;

/**
 * Of `listed`, the paths git ignores in the clone at `clone`, those that are
 * kept, each folder whole unless something in it goes; `excluded` are carried
 * already, and `placed` is what of the checkout's secret files was copied in.
 */
export const ignoredIn = async (
  clone: string,
  listed: readonly Bytes[],
  {
    excluded,
    keeps,
    placed,
  }: {
    excluded: readonly Bytes[];
    /** Whether the hub keeps its project's story files (core `WorkspaceArchive` `mocks`): those the clone changed are in `excluded`, and the rest come from there. */
    keeps: boolean;
    placed: Placed | undefined;
  }
): Promise<IgnoredTop[]> => {
  const top = bytesOf(clone);
  const written = cloneWritten(clone).map(bytesOf);
  const rows = new Set(
    (await placedAsMade(clone)).map((row) => bytesOf(relative(clone, row)))
  );
  const carried = new Set(excluded);
  const goes = async (path: Bytes, found: Stat): Promise<boolean> => {
    if (!keeps && STORIES.test(shown(path))) {
      return found.isDirectory()
        ? !(await holdsFiles(pathIn(top, path)))
        : !shown(path).includes(`${UI_MOCKS_DIR}/`);
    }
    if (
      isCawcoBelow(shown(path)) ||
      rows.has(path) ||
      written.some((one) => path === one || path.startsWith(`${one}/`))
    ) {
      return true;
    }
    if (found.isDirectory()) {
      return await isRemade(pathIn(top, path));
    }
    const hash = placed?.[textOf(path)];
    return (
      isRemadeFile(path) ||
      (hash !== undefined &&
        hash !== OWN &&
        found.isFile() &&
        (await hashAt(join(clone, shown(path)))) === hash)
    );
  };
  /** What is kept at `path`, and whether that is all there is. */
  const at = async (
    path: Bytes
  ): Promise<{ isWhole: boolean; tops: IgnoredTop[] }> => {
    const found = await statAt(pathIn(top, path));
    if (!found) {
      return { isWhole: true, tops: [] };
    }
    if (await goes(path, found)) {
      return { isWhole: false, tops: [] };
    }
    if (!found.isDirectory()) {
      const bytes = found.isFile() ? Number(found.size) : 0;
      return { isWhole: true, tops: [{ bytes, path }] };
    }
    const inside: Awaited<ReturnType<typeof at>>[] = [];
    for (const name of await namesIn(pathIn(top, path))) {
      inside.push(await at(pathIn(path, name)));
    }
    const tops = inside.flatMap((one) => one.tops);
    const bytes = tops.reduce((sum, one) => sum + one.bytes, 0);
    return inside.every((one) => one.isWhole)
      ? { isWhole: true, tops: [{ bytes, path: `${path}/` }] }
      : { isWhole: false, tops };
  };
  const kept: IgnoredTop[] = [];
  for (const path of listed) {
    if (!carried.has(path)) {
      kept.push(...(await at(path.replace(TRAILING_SLASH, ""))).tops);
    }
  }
  return kept;
};

const deviceOf = async (path: string): Promise<number> =>
  (await lstat(path)).dev;

const isOneDisk = async (one: string, other: string): Promise<boolean> =>
  (await deviceOf(one)) === (await deviceOf(other));

/** The times of `found` given to the entry at `path`, a link as the link itself. */
const timed = (path: Bytes, { atimeMs, mtimeMs }: Stats): Promise<void> =>
  lutimes(onDisk(path), atimeMs / 1000, mtimeMs / 1000);

/** What was written at `path` flushed to the disk. */
const synced = async (path: Bytes): Promise<void> => {
  const handle = await open(onDisk(path), "r");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
};

/**
 * The entry `path` of the folder `from` copied to its path in `to` and flushed
 * to the disk, with everything in it, its permissions and its times, a link as
 * the link itself; a socket or a pipe, which only its program makes, is not.
 * Each folder is its owner's alone until the carry's permissions are set again
 * (folder-marks.ts `putMarks`).
 */
const copyExact = async (
  from: Bytes,
  to: Bytes,
  path: Bytes
): Promise<void> => {
  const [source, target] = [pathIn(from, path), pathIn(to, path)];
  const found = await lstat(onDisk(source)).catch(unlessGone(undefined));
  if (found?.isDirectory()) {
    await mkdir(onDisk(target), { mode: 0o700, recursive: true });
    for (const name of await namesIn(source)) {
      await copyExact(from, to, pathIn(path, name));
    }
    await synced(target);
    await timed(target, found);
  } else if (found?.isSymbolicLink()) {
    await symlink(
      await readlink(onDisk(source), { encoding: "buffer" }),
      onDisk(target)
    );
    await timed(target, found);
  } else if (found?.isFile()) {
    await copyFile(onDisk(source), onDisk(target), constants.COPYFILE_FICLONE);
    // Its own may keep even its owner from opening it.
    await chmod(onDisk(target), 0o600);
    await synced(target);
    await chmod(onDisk(target), found.mode % 0o1_0000);
    await timed(target, found);
  }
};

/** The folder `path` is in, of the folder `dir`, made for its owner alone with those above it. */
const madeOver = async (dir: Bytes, path: Bytes): Promise<void> => {
  const over = path.lastIndexOf("/");
  await mkdir(onDisk(over < 0 ? dir : pathIn(dir, path.slice(0, over))), {
    mode: 0o700,
    recursive: true,
  });
};

const ignoredOf = (carry: string): Bytes => bytesOf(join(carry, IGNORED_DIR));

/** Whether the carry `carry` holds ignored files, which are nowhere else. */
const holdsIgnored = async (carry: string): Promise<boolean> =>
  (await namesIn(ignoredOf(carry)).catch(unlessGone([]))).length > 0;

/** Whether the carry `carry` holds what is nowhere else: ignored files, or the clone's version of some ({@link againOf}). */
const isAlone = async (carry: string): Promise<boolean> =>
  (await holdsIgnored(carry)) || (await holdsFiles(bytesOf(againOf(carry))));

/** Nothing in the folder is replaced. */
const never = (): Promise<boolean> => Promise.resolve(false);

/**
 * What the clone at `clone` keeps (`tops`) taken into the carry `carry`,
 * written whole already. All of it or none: one that can't be taken puts back
 * those before it, and throws.
 */
export const takeIgnored = async (
  clone: string,
  carry: string,
  { deleted, placed, tops }: Omit<IgnoredRecord, "kept"> & { tops: Bytes[] }
): Promise<void> => {
  const [top, into] = [bytesOf(clone), ignoredOf(carry)];
  await writeFile(
    ignoredFile(carry),
    JSON.stringify({
      deleted,
      kept: tops.map(textOf),
      placed,
    } satisfies IgnoredRecord)
  );
  const isMoved = tops.length > 0 && (await isOneDisk(clone, carry));
  try {
    for (const named of tops) {
      const path = named.replace(TRAILING_SLASH, "");
      await madeOver(into, path);
      if (isMoved) {
        await moveEntry(pathIn(top, path), pathIn(into, path));
      } else {
        await copyExact(top, into, path);
      }
    }
  } catch (error) {
    if (isMoved) {
      await mergeInto(into, top, never);
    } else {
      await removeTree(join(carry, IGNORED_DIR));
    }
    throw error;
  }
  await synced(bytesOf(carry));
  if (await holdsIgnored(carry)) {
    await synced(into);
  }
};

/** Every carry of workspace `id` on this machine. */
const carriesOf = async (id: string): Promise<string[]> => {
  const dir = dirname(carryFolder(id));
  const names = await readdir(dir).catch(unlessGone<string[]>([]));
  return names
    .filter((name) => name.startsWith(`${id}-`))
    .map((name) => join(dir, name));
};

/** The carries of workspace `id` whose ignored files no clone was offered yet, with what each says of them, the latest first. */
const openCarries = async (
  id: string
): Promise<{ at: number; carry: string; record: IgnoredRecord }[]> => {
  const listed: { at: number; carry: string; record: IgnoredRecord }[] = [];
  for (const carry of await carriesOf(id)) {
    const [record, file] = await Promise.all([
      openRecord(carry),
      lstat(ignoredFile(carry)).catch(unlessGone(undefined)),
    ]);
    if (record && file) {
      listed.push({ at: file.mtimeMs, carry, record });
    }
  }
  return listed.sort((one, other) => other.at - one.at);
};

/** Workspace `id`'s clone, which its cut offered what every carry held, is put away, with what it keeps in `carry`: what the others still hold is offered to none after it. */
export const markOffered = async (
  id: string,
  carry: string | undefined
): Promise<void> => {
  for (const { carry: other, record } of await openCarries(id)) {
    if (other !== carry) {
      await writeStateFile(
        ignoredFile(other),
        JSON.stringify({ ...record, offered: true } satisfies IgnoredRecord)
      );
    }
  }
};

/** What {@link takeIgnored} took given back to the clone at `clone`, whose carry `carry` is not kept. */
export const giveIgnoredBack = async (
  clone: string,
  carry: string
): Promise<void> => {
  if (await holdsIgnored(carry)) {
    await mergeInto(ignoredOf(carry), bytesOf(clone), never);
  }
};

/** What a put-away of workspace `id`'s clone at `clone`, cut at `since` (epoch ms), had taken when this agent's end cut it short, given back: the clone still stands, and its session may go on in it. */
export const giveCutShortBack = async (
  id: string,
  clone: string,
  since: number
): Promise<void> => {
  for (const { at, carry } of await openCarries(id)) {
    if (at > since && (await isOneDisk(clone, carry))) {
      await giveIgnoredBack(clone, carry);
    }
  }
};

/** The carries of clones of workspace `id` that held nothing of their own (carry.ts `keptFolder`, `keptWith`) gone, but for `carry`, what the last of them left, and each that holds ignored files ({@link dropCarry}). */
export const dropKept = async (
  id: string,
  carry: string | undefined
): Promise<void> => {
  for (const other of await keptOf(id)) {
    if (other !== carry) {
      await dropCarry(id, other);
    }
  }
};

/** Every carry of a clone of workspace `id` that held nothing of its own. */
export const keptOf = async (id: string): Promise<string[]> =>
  (await carriesOf(id)).filter((carry) => carry.startsWith(keptFolder(id)));

/** The names carry.ts `keptFolder` has a later carry take. */
const REUSED = /-kept(?:\.making)?$/u;

/** The carry `carry` of workspace `id` removed; one that still holds ignored files stays, under a name no later carry takes, and is answered. */
export const dropCarry = async (
  id: string,
  carry: string
): Promise<string | undefined> => {
  if (!(await isAlone(carry))) {
    await removeTree(carry);
    return;
  }
  const at = carryFolder(id);
  if (REUSED.test(carry)) {
    await rename(carry, at);
    return at;
  }
  return carry;
};

/** What of a carry's ignored files a clone cut again did not get back, and those of the checkout's secret files that changed there since the delegate's own were copied from them. */
interface IgnoredBack {
  changed: string[];
  /** What stays in the carry: something else stands there. */
  refused: Bytes[];
  /** The secret files among what came back, which are the delegate's own from here on. */
  secrets: string[];
}

/**
 * The ignored files of the carry `carry` put in the clone at `clone`, cut
 * again, the last step of its cut. Nothing that stands there is replaced but a
 * secret file CawCo just copied from the checkout (`placed`), which the
 * checkout has: the delegate's own stands for it, as it was the delegate's
 * when the clone went. What can't be put back stays in the carry.
 */
export const putIgnoredBack = async (
  clone: string,
  carry: string,
  placed: Placed
): Promise<IgnoredBack> => {
  const record = await openRecord(carry);
  const from = ignoredOf(carry);
  if (!(record && (await holdsIgnored(carry)))) {
    return { changed: [], refused: [], secrets: [] };
  }
  const isCopy = async (path: Bytes, there: Stat): Promise<boolean> => {
    const hash = placed[textOf(path)];
    return (
      hash !== undefined &&
      hash !== OWN &&
      there.isFile() &&
      (await hashAt(join(clone, shown(path)))) === hash
    );
  };
  const changed = record.kept.filter(
    (path) =>
      record.placed[path] &&
      placed[path] &&
      record.placed[path] !== placed[path]
  );
  const secrets = (await filesUnder(from)).map(textOf).filter(isOwnSecret);
  return { changed, refused: await laid(clone, carry, isCopy), secrets };
};

/** The ignored files of the carry `carry` put in the clone at `clone`, over what stands there only where `replaces` says so; answers those that stay in the carry. */
const laid = async (
  clone: string,
  carry: string,
  replaces: (path: Bytes, there: Stat) => Promise<boolean>
): Promise<Bytes[]> => {
  const [top, from] = [bytesOf(clone), ignoredOf(carry)];
  if (await isOneDisk(clone, carry)) {
    return await mergeInto(from, top, replaces);
  }
  // On this disk whole first, so each is put in its place by a rename too.
  const staged = join(clone, ".git", "cawco-ignored");
  await removeTree(staged);
  await copyExact(from, bytesOf(staged), "");
  const refused = await mergeInto(bytesOf(staged), top, replaces);
  await removeTree(staged);
  if (refused.length === 0) {
    await removeTree(join(carry, IGNORED_DIR));
  }
  return refused;
};

/** What a cut got of an earlier carry's ignored files. */
interface EarlierBack {
  /** The files that came back, by path. */
  back: Bytes[];
  carry: string;
  /** What stays in the carry: the clone has another. */
  refused: Bytes[];
}

/**
 * The ignored files that the carries of workspace `id` before `carry`, the
 * one its clone at `clone` is cut from, still hold, put in it after that
 * one's: only where it has nothing, as what it has is newer than they are,
 * the checkout's own among it. The latest carry goes first.
 */
export const putEarlierBack = async (
  id: string,
  clone: string,
  carry: string | undefined
): Promise<EarlierBack[]> => {
  const top = bytesOf(clone);
  const all: EarlierBack[] = [];
  for (const { carry: earlier } of await openCarries(id)) {
    if (earlier === carry || !(await holdsIgnored(earlier))) {
      continue;
    }
    const from = ignoredOf(earlier);
    const [files, marks] = await Promise.all([
      filesUnder(from),
      marksIn(earlier),
    ]);
    const lacked = new Set<Bytes>();
    for (const path of [
      ...files,
      ...(marks?.modes ?? []).map(([entry]) => entry),
    ]) {
      const [here, there] = await Promise.all(
        [top, from].map((dir) => statAt(pathIn(dir, path)))
      );
      if (there && !here) {
        lacked.add(path);
      }
    }
    // One that says the same is no other version.
    const refused = await laid(clone, earlier, async (path) => {
      const [own, kept] = await Promise.all(
        [top, from].map((dir) => saysAt(pathIn(dir, path)))
      );
      return own === kept;
    });
    await putMarks(top, {
      attributes: (marks?.attributes ?? []).filter(([path]) =>
        lacked.has(path)
      ),
      modes: (marks?.modes ?? []).filter(([path]) => lacked.has(path)),
    });
    all.push({
      back: files.filter((path) => lacked.has(path)),
      carry: earlier,
      refused,
    });
  }
  return all;
};

/** One entry {@link takeAgain} moved out of a clone: its path there, and the folder it is in now. */
interface TakenAgain {
  into: Bytes;
  path: Bytes;
}

/**
 * What a cut of the clone at `clone` that this agent's end cut short had been
 * given back of the carry `carry`, which says `record`, taken into it again,
 * before that cut is cleared. Where both have a file, the carry's stays, and
 * the clone's is kept beside it ({@link againOf}) unless it says the same or
 * is the copy CawCo made of the checkout's (`placed`). Answers what was moved.
 */
const takeAgain = async (
  clone: string,
  { carry, record }: { carry: string; record: IgnoredRecord },
  placed: Placed
): Promise<TakenAgain[]> => {
  const [top, into] = [bytesOf(clone), ignoredOf(carry)];
  const isMoved = await isOneDisk(clone, carry);
  const moved: TakenAgain[] = [];
  const taken = async (path: Bytes, to: Bytes): Promise<void> => {
    await madeOver(to, path);
    if (isMoved) {
      await moveEntry(pathIn(top, path), pathIn(to, path));
      moved.push({ into: to, path });
    } else {
      await copyExact(top, to, path);
    }
  };
  const take = async (path: Bytes): Promise<void> => {
    const [there, here] = await Promise.all(
      [top, into].map((dir) => statAt(pathIn(dir, path)))
    );
    if (there && !here) {
      await taken(path, into);
    } else if (there?.isDirectory() && here?.isDirectory()) {
      for (const name of await namesIn(pathIn(top, path))) {
        await take(pathIn(path, name));
      }
    } else if (there && here) {
      const [own, kept] = await Promise.all(
        [top, into].map((dir) => saysAt(pathIn(dir, path)))
      );
      if (own !== kept && own !== placed[textOf(path)]) {
        await taken(path, bytesOf(againOf(carry)));
      }
    }
  };
  for (const kept of record.kept) {
    await take(bytesOf(kept).replace(TRAILING_SLASH, ""));
  }
  return moved;
};

/** What the entry at `path` says: a link's target, a file's hash as secret-files.ts `Placed` has it, a folder that it is one. */
const saysAt = async (path: Bytes): Promise<string> => {
  const found = await statAt(path);
  if (found?.isSymbolicLink()) {
    const to = await readlink(onDisk(path), { encoding: "buffer" });
    return `-> ${to.toString("latin1")}`;
  }
  return found?.isFile()
    ? await hashFile(path, new Bun.CryptoHasher("sha256"))
    : "/";
};

/**
 * What a cut of workspace `id`'s clone at `clone` had been given back of its
 * carries taken into them again ({@link takeAgain}), before the clone goes
 * unread: it is in the clone alone by then, whoever takes that for a cut
 * never finished. The latest carry first, as a cut gives back. `placed` is
 * what that cut noted before it gave anything (secret-files.ts); one that
 * noted nothing gave nothing. Answers what gives it all to the clone again.
 */
export const takeAllAgain = async (
  id: string,
  clone: string,
  placed: Placed | undefined
): Promise<() => Promise<void>> => {
  const moved: TakenAgain[] = [];
  const top = bytesOf(clone);
  if (placed && (await statAt(top))) {
    for (const one of await openCarries(id)) {
      moved.push(...(await takeAgain(clone, one, placed)));
    }
  }
  return async () => {
    for (const { into, path } of moved.toReversed()) {
      if (!(await statAt(pathIn(top, path)))) {
        await moveEntry(pathIn(into, path), pathIn(top, path));
      }
    }
  };
};
