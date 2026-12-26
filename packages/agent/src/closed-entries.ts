/**
 * Folders and files whose permissions keep their owner out are a delegate's
 * work like any other: read, carried and landed with the permissions they
 * have. {@link whileRead} goes around whatever reads a workspace, and
 * {@link asItself} says what an entry has for permissions, and when anyone
 * but the reading changed it last.
 */
import type { BigIntStats } from "node:fs";
import { chmod, copyFile, lstat, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { unlessGone } from "@cawco/core/absent";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import { workspaceStateDir, workspacesDir } from "@cawco/core/paths/workspace";
import { readRecord, writeStateFile } from "@cawco/core/state-file";
import { z } from "zod";
import {
  type Bytes,
  permissionsOf,
  refusal,
  type Stat,
  textOf,
} from "./byte-names";
import { OWN_TIMES } from "./carry";
import { diskName, nameIn } from "./text-names";

/** When an entry was changed last (`own`), where the time it has, `seen`, says otherwise: each ctime, in ns. */
const TimeSchema = z.object({ own: z.string(), seen: z.string() });
type Time = z.infer<typeof TimeSchema>;

const OpenedSchema = z.array(
  TimeSchema.extend({
    had: z.number(),
    now: z.number(),
    path: z.string(),
    /** Its ctime as it was first opened. */
    since: z.string(),
    /** Each mode it has been opened to, `now` the last. */
    stood: z.array(z.number()),
  })
);
type Opened = z.infer<typeof OpenedSchema>[number];
const TimesSchema = z.record(z.string(), TimeSchema);

const recordOf = (id: string): string =>
  join(workspaceStateDir(id), "opened.json");
const timesIn = (dir: string): string => join(dir, OWN_TIMES);
const timesOf = async (dir: string): Promise<Map<string, Time>> =>
  new Map(Object.entries((await readRecord(timesIn(dir), TimesSchema)) ?? {}));

/** What is known of a workspace while anything reads it: how many do, its entries by path, the folders already looked at, and the times of what was read before. */
interface Reading {
  count: number;
  opened: Map<string, Opened>;
  seen: Set<string>;
  /** Of each entry read before and closed again. */
  times: Map<string, Time>;
}
const reading = new Map<string, Reading>();
const turns = makeKeyedLock<string>();

/** What is told of each entry as it is opened ({@link closedInCopies}). */
const listening = new Set<(one: Opened) => void>();

const READ = 0o400;
const SEARCH = 0o500;
const WHOLE = 0o700;

const modeOf = (info: BigIntStats): number => Number(info.mode % 0o1_0000n);

/** `mode` with the owner's bits `wanted`. */
const opening = (mode: number, wanted: number): number =>
  // biome-ignore lint/suspicious/noBitwiseOperators: chmod(2) takes the permission bits
  mode | wanted;

/** Whether a file with the permissions `mode` can't be read by its owner. */
export const isClosedFile = (mode: number): boolean =>
  opening(mode, READ) !== mode;

const statOf = (path: string): Promise<BigIntStats | undefined> =>
  lstat(diskName(path), { bigint: true }).catch(() => undefined);

/** Of a workspace's record (layer.ts `Layer`), where a view's own of each folder is. */
const ViewSchema = z.object({
  mounts: z.array(z.object({ at: z.string(), upper: z.string() })).optional(),
});

/**
 * The folders of `opened`, closed again, in every view that has one of its
 * own since: a view copies a folder with the permissions it has as something
 * is first written in it, and those a folder was opened to are nobody's
 * change.
 */
const closedInViews = async (opened: readonly Opened[]): Promise<void> => {
  if (opened.length === 0) {
    return;
  }
  for (const id of await readdir(workspacesDir()).catch(unlessGone([]))) {
    const record = join(workspaceStateDir(id), "layer.json");
    const view = await readRecord(record, ViewSchema);
    for (const { had, path, since, stood } of opened) {
      const mount = view?.mounts
        ?.filter(({ at }) => path.startsWith(`${at}/`))
        .sort((a, b) => b.at.length - a.at.length)[0];
      const own = mount && nameIn(mount.upper, path.slice(mount.at.length + 1));
      const info = own ? await statOf(own) : undefined;
      if (
        own &&
        info?.isDirectory() &&
        stood.includes(modeOf(info)) &&
        info.birthtimeNs >= BigInt(since)
      ) {
        await chmod(diskName(own), had).catch(unlessGone(undefined));
      }
    }
  }
};

/** Workspace `id`'s entries with their own permissions again, the inmost first; one given others since keeps those. */
export const closedAgain = async (id: string): Promise<void> => {
  const opened = await readRecord(recordOf(id), OpenedSchema);
  if (!opened) {
    return;
  }
  const times = await timesOf(workspaceStateDir(id));
  const folders: Opened[] = [];
  for (const one of opened.toSorted((a, b) => b.path.length - a.path.length)) {
    const { had, now, own, path, seen } = one;
    const info = await statOf(path);
    if (info && !info.isSymbolicLink() && modeOf(info) === now) {
      await chmod(diskName(path), had).catch(unlessGone(undefined));
      const after = await statOf(path);
      if (after && String(info.ctimeNs) === seen) {
        times.set(path, { own, seen: String(after.ctimeNs) });
      }
    }
    if (info?.isDirectory() && one.since !== "") {
      folders.push(one);
    }
  }
  await closedInViews(folders);
  if (times.size > 0) {
    await writeStateFile(
      timesIn(workspaceStateDir(id)),
      JSON.stringify(Object.fromEntries(times)),
      { inPlace: true }
    );
  }
  await rm(recordOf(id), { force: true });
};

/** `act`, which reads workspace `id`. */
export const whileRead = async <T>(
  id: string,
  act: () => Promise<T>
): Promise<T> => {
  await turns.run(id, async () => {
    const now = reading.get(id);
    if (now) {
      now.count += 1;
      return;
    }
    await closedAgain(id);
    reading.set(id, {
      count: 1,
      opened: new Map(),
      seen: new Set(),
      times: await timesOf(workspaceStateDir(id)),
    });
  });
  try {
    return await act();
  } finally {
    await turns.run(id, async () => {
      const now = reading.get(id);
      if (now && now.count > 1) {
        now.count -= 1;
        return;
      }
      await closedAgain(id);
      reading.delete(id);
    });
  }
};

const note = (id: string, all: ReadonlyMap<string, Opened>): Promise<void> =>
  writeStateFile(recordOf(id), JSON.stringify([...all.values()]));

/** The folder or file at `path`, `info`, readable while workspace `id` is read; with `written` a folder is written in. */
export const openedFor = async (
  id: string,
  path: string,
  info: BigIntStats,
  written = false
): Promise<void> => {
  if (!(info.isDirectory() || info.isFile())) {
    return;
  }
  const folderBits = written ? WHOLE : SEARCH;
  const wanted = info.isDirectory() ? folderBits : READ;
  const mode = modeOf(info);
  if (opening(mode, wanted) === mode) {
    return;
  }
  await turns.run(id, async () => {
    const all = reading.get(id)?.opened;
    const found = await statOf(path);
    if (!(all && found)) {
      return;
    }
    const has = modeOf(found);
    asItself(path, found);
    const before = all.get(path);
    const now = opening(has, wanted);
    const one: Opened = {
      had: modeOf(found),
      now,
      own: String(found.ctimeNs),
      path,
      seen: "",
      since: before?.since ?? "",
      stood: [...(before?.stood ?? []), now],
    };
    all.set(path, one);
    for (const told of listening) {
      told(one);
    }
    await note(id, all);
    // One that is locked stays as it is, and whoever touches it says so.
    await chmod(diskName(path), one.now).catch(refusal);
    one.seen = String((await statOf(path))?.ctimeNs);
    one.since ||= one.seen;
    await note(id, all);
  });
};

/** {@link openedFor} what stands at `path`, by its kind and permissions as they were read. */
export const readable = async (
  id: string,
  path: string,
  { kind, mode }: { kind: string; mode: number }
): Promise<void> => {
  const isClosed = opening(mode, kind === "dir" ? SEARCH : READ) !== mode;
  const info = isClosed ? await statOf(path) : undefined;
  if (info) {
    await openedFor(id, path, info);
  }
};

/** Every folder of the person's folder `folder` that is on the way to `rel`, itself with `written`, {@link openedFor}. */
export const openedWay = async (
  id: string,
  folder: string,
  rel: string,
  written = false
): Promise<void> => {
  const parts = rel === "" ? [] : rel.split("/");
  const seen = reading.get(id)?.seen;
  for (const [at] of parts.entries()) {
    const path = nameIn(folder, parts.slice(0, at + 1).join("/"));
    const isLast = written && at === parts.length - 1;
    if (seen?.has(path) && !isLast) {
      continue;
    }
    seen?.add(path);
    const info = await statOf(path);
    if (!info?.isDirectory()) {
      return;
    }
    await openedFor(id, path, info, isLast);
  }
};

/** The entry at `path` keeps the permissions it was just given: they are its own. */
export const givenMode = (id: string, path: string): Promise<void> =>
  turns.run(id, async () => {
    const all = reading.get(id)?.opened;
    if (all?.delete(path)) {
      await note(id, all);
    }
  });

/** What `find` answers of any workspace that is read, the first that says something. */
const known = <T>(find: (one: Reading) => T | undefined): T | undefined => {
  for (const one of reading.values()) {
    const found = find(one);
    if (found !== undefined) {
      return found;
    }
  }
};

/** The permissions the entry at `path` has of its own, where they are not those that stand there. */
export const hadMode = (path: string): number | undefined =>
  known(({ opened }) => opened.get(path))?.had;

/** `act`, which copies the folder `folder` as each of `copies`: what any workspace had open in it meanwhile has its own permissions in them. */
export const closedInCopies = async <T>(
  folder: string,
  copies: readonly string[],
  act: () => Promise<T>
): Promise<T> => {
  const open = new Map<string, Opened>();
  const told = (one: Opened): void => {
    if (one.path.startsWith(`${folder}/`)) {
      open.set(one.path, one);
    }
  };
  listening.add(told);
  try {
    for (const { opened } of reading.values()) {
      for (const one of opened.values()) {
        told(one);
      }
    }
    const done = await act();
    const inmost = [...open.values()].sort(
      (a, b) => b.path.length - a.path.length
    );
    for (const { had, path, stood } of inmost) {
      for (const copy of copies) {
        const at = nameIn(copy, path.slice(folder.length + 1));
        const info = await statOf(at);
        if (info && !info.isSymbolicLink() && stood.includes(modeOf(info))) {
          await chmod(diskName(at), had);
        }
      }
    }
    return done;
  } finally {
    listening.delete(told);
  }
};

/** The permissions the entry at `path`, `found`, has of its own. */
export const ownPermissions = (path: Bytes, found: Stat): number =>
  hadMode(textOf(path)) ?? permissionsOf(found);

/** `info`, of the entry at `path`, with the permissions that has of its own, and the time anyone changed it last. */
export const asItself = (path: string, info: BigIntStats): BigIntStats => {
  const one = known(({ opened }) => opened.get(path));
  if (one && one.now === modeOf(info)) {
    info.mode += BigInt(one.had - one.now);
  }
  const time = one ?? known(({ times }) => times.get(path));
  if (time && time.seen === String(info.ctimeNs)) {
    info.ctimeNs = BigInt(time.own);
  }
  return info;
};

/** Before workspace `id` goes: {@link closedAgain}, whoever reads it, and what is known of its entries' times in its new carry `carry` too. */
export const closedToGo = (
  id: string,
  carry: string | undefined
): Promise<void> =>
  turns.run(id, async () => {
    await closedAgain(id);
    reading.get(id)?.opened.clear();
    if (carry !== undefined) {
      await copyFile(timesIn(workspaceStateDir(id)), timesIn(carry)).catch(
        unlessGone(undefined)
      );
    }
  });

/** What the carry `carry` knows of them, for workspace `id` made again from it. */
export const timesBack = (id: string, carry: string): Promise<void> =>
  copyFile(timesIn(carry), timesIn(workspaceStateDir(id))).catch(
    unlessGone(undefined)
  );
