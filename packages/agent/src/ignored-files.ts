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
import { readRecord } from "@cawco/core/state-file";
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
import { carryFolder, IGNORED_DIR, keptFolders } from "./carry";
import { placedAsMade } from "./fleet";
import { isRemade, isRemadeFile } from "./folder-inventory";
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
  /** The checkout's secret files as they were copied into the clone (secret-files.ts `Placed`). */
  placed: z.record(z.string(), z.string()),
});
export type IgnoredRecord = z.infer<typeof RecordSchema>;

const recordOf = (carry: string): string => join(carry, "ignored.json");

/** What the carry `carry` says of its clone's ignored files; undefined for one of a build that kept none. */
export const ignoredRecord = (
  carry: string
): Promise<IgnoredRecord | undefined> =>
  readRecord(recordOf(carry), RecordSchema);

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
 * What the clone at `clone` keeps (`tops`) taken into the carry `carry` of
 * workspace `id`, written whole already, with what an earlier carry of it
 * still holds, as one that a cut did not get back does. All of it or none:
 * one that can't be taken puts back those before it, and throws.
 */
export const takeIgnored = async (
  id: string,
  clone: string,
  carry: string,
  { deleted, placed, tops }: Omit<IgnoredRecord, "kept"> & { tops: Bytes[] }
): Promise<void> => {
  const [top, into] = [bytesOf(clone), ignoredOf(carry)];
  const said = async (all: readonly string[]): Promise<void> => {
    await writeFile(
      recordOf(carry),
      JSON.stringify({
        deleted,
        kept: [...new Set(all)],
        placed,
      } satisfies IgnoredRecord)
    );
  };
  const kept = tops.map(textOf);
  await said(kept);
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
  for (const other of await carriesOf(id)) {
    if (other !== carry && (await holdsIgnored(other))) {
      kept.push(...((await ignoredRecord(other))?.kept ?? []));
      await mkdir(onDisk(into), { mode: 0o700, recursive: true });
      await mergeInto(ignoredOf(other), into, never);
      await said(kept);
    }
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
  for (const carry of await carriesOf(id)) {
    const taken = await lstat(recordOf(carry)).catch(unlessGone(undefined));
    if (taken && taken.mtimeMs > since && (await isOneDisk(clone, carry))) {
      await giveIgnoredBack(clone, carry);
    }
  }
};

/** The names carry.ts `keptFolder` has a later carry take. */
const REUSED = /-kept(?:-ignored)?(?:\.making)?$/u;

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

/** What an earlier retirement of workspace `id` kept (carry.ts `keptFolder`) removed ({@link dropCarry}). */
export const dropKeptCarries = async (id: string): Promise<void> => {
  for (const kept of keptFolders(id)) {
    await dropCarry(id, kept);
  }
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
  const record = await ignoredRecord(carry);
  const [top, from] = [bytesOf(clone), ignoredOf(carry)];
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
  if (await isOneDisk(clone, carry)) {
    return { changed, refused: await mergeInto(from, top, isCopy), secrets };
  }
  // On this disk whole first, so each is put in its place by a rename too.
  const staged = join(clone, ".git", "cawco-ignored");
  await removeTree(staged);
  await copyExact(from, bytesOf(staged), "");
  const refused = await mergeInto(bytesOf(staged), top, isCopy);
  await removeTree(staged);
  if (refused.length === 0) {
    await removeTree(join(carry, IGNORED_DIR));
  }
  return { changed, refused, secrets };
};

/** Where a carry keeps the clone's version of an ignored file that it has another of: a program wrote it while the clone was made again. */
export const againOf = (carry: string): string => join(carry, "ignored-again");

/**
 * What a cut of the clone at `clone` that this agent's end cut short had been
 * given back of the carry `carry` taken into it again, before that cut is
 * cleared. Where both have a file, the carry's stays, and the clone's is kept
 * beside it ({@link againOf}) unless it says the same or is the copy CawCo made
 * of the checkout's (`placed`).
 */
export const takeAgain = async (
  clone: string,
  carry: string,
  placed: Placed
): Promise<void> => {
  const record = await ignoredRecord(carry);
  if (!(record && (await lstat(clone).catch(unlessGone(undefined))))) {
    return;
  }
  const [top, into] = [bytesOf(clone), ignoredOf(carry)];
  const isMoved = await isOneDisk(clone, carry);
  const taken = async (path: Bytes, to: Bytes): Promise<void> => {
    await madeOver(to, path);
    await (isMoved
      ? moveEntry(pathIn(top, path), pathIn(to, path))
      : copyExact(top, to, path));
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
 * never finished. The latest carry first, which has whatever an earlier one
 * still held.
 */
export const takeAllAgain = async (
  id: string,
  clone: string,
  placed: Placed
): Promise<void> => {
  const listed: { at: number; carry: string }[] = [];
  for (const carry of await carriesOf(id)) {
    const record = await lstat(recordOf(carry)).catch(unlessGone(undefined));
    if (record) {
      listed.push({ at: record.mtimeMs, carry });
    }
  }
  for (const { carry } of listed.sort((one, other) => other.at - one.at)) {
    await takeAgain(clone, carry, placed);
  }
};
