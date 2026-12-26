/**
 * Folders and files whose permissions keep their owner out are a delegate's
 * work like any other: read, carried and landed with the permissions they
 * have. {@link whileRead} goes around whatever reads a workspace, and
 * {@link asItself} says what an entry has for permissions, and when anyone
 * but the reading changed it last.
 */
import type { BigIntStats } from "node:fs";
import { chmod, lstat, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { unlessGone } from "@cawco/core/absent";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import { ownTimesPath } from "@cawco/core/paths/cawco";
import { workspaceStateDir, workspacesDir } from "@cawco/core/paths/workspace";
import {
  isDamagedRecord,
  readRecord,
  writeStateFile,
} from "@cawco/core/state-file";
import { z } from "zod";
import {
  type Bytes,
  isNotThere,
  permissionsOf,
  type Stat,
  textOf,
} from "./byte-names";
import { errorText } from "./session-log";
import { diskName, nameIn } from "./text-names";

/** When an entry was changed last (`own`), where the time it has, `seen`, says otherwise: each ctime, in ns. */
const TimeSchema = z.object({ own: z.string(), seen: z.string() });
type Time = z.infer<typeof TimeSchema>;

const OpenedSchema = z.array(
  TimeSchema.extend({
    had: z.number(),
    path: z.string(),
    /** Its ctime as it was first opened. */
    since: z.string(),
    /** Each mode it has been opened to. */
    stood: z.array(z.number()),
  })
);
/** An entry that stands open: one of its own mode `had`, and the same for every workspace that has it open, the last of which closes it. */
type Opened = z.infer<typeof OpenedSchema>[number];
const TimesSchema = z.record(z.string(), TimeSchema);

const recordOf = (id: string): string =>
  join(workspaceStateDir(id), "opened.json");

/** Of each entry read before and closed again, its {@link Time}: of an entry, whichever workspace had it open. */
const times = new Map<string, Time>();
let loading: Promise<void> | undefined;
const timesLoaded = async (): Promise<void> => {
  const kept = await readRecord(ownTimesPath(), TimesSchema).catch(
    (error: unknown) => {
      if (!isDamagedRecord(error)) {
        throw error;
      }
      // Without it an entry read before counts as changed by someone, which is said.
      console.warn(`[closed-entries] ${error.message}`);
    }
  );
  for (const [path, time] of Object.entries(kept ?? {})) {
    times.set(path, time);
  }
};
/** {@link times} as this machine's agent last wrote it, read once. */
const timesKnown = (): Promise<void> => {
  loading ??= timesLoaded().catch((error: unknown) => {
    loading = undefined;
    throw error;
  });
  return loading;
};
const writing = makeKeyedLock<"times">();
/** {@link times} written, without the entries that are gone or that someone changed since. */
const timesKept = (): Promise<void> =>
  writing.run("times", async () => {
    await Promise.all(
      [...times].map(async ([path, { seen }]) => {
        const now = await lstat(diskName(path), { bigint: true }).then(
          ({ ctimeNs }) => String(ctimeNs),
          (error: unknown) => (isNotThere(error) ? undefined : seen)
        );
        if (now !== seen && times.get(path)?.seen === seen) {
          times.delete(path);
        }
      })
    );
    await writeStateFile(
      ownTimesPath(),
      JSON.stringify(Object.fromEntries(times))
    );
  });

/** What is known of a workspace while anything reads it: how many do, its entries by path, and the folders already looked at. */
interface Reading {
  count: number;
  opened: Map<string, Opened>;
  seen: Set<string>;
}
const reading = new Map<string, Reading>();
/** One opening or closing at a time, of any workspace: two may have the same folder of a person's open. */
const turns = makeKeyedLock<"entries">();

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
    // One whose record can't be read stops no other: its own readers say so.
    await closedInView(id, opened).catch((error: unknown) =>
      console.warn(`[closed-entries] ${id}: ${errorText(error)}`)
    );
  }
};

/** {@link closedInViews}, in workspace `id`'s view, if it has one. */
const closedInView = async (
  id: string,
  opened: readonly Opened[]
): Promise<void> => {
  const record = join(workspaceStateDir(id), "layer.json");
  const view = await readRecord(record, ViewSchema);
  // The inmost first: one is reached through those over it.
  const inmost = opened.toSorted((a, b) => b.path.length - a.path.length);
  for (const { had, path, since, stood } of inmost) {
    const mount = view?.mounts
      ?.filter(({ at }) => path.startsWith(`${at}/`))
      .sort((a, b) => b.at.length - a.at.length)[0];
    const own = mount && nameIn(mount.upper, path.slice(mount.at.length + 1));
    const info = own ? await statOf(own) : undefined;
    if (
      own &&
      info?.isDirectory() &&
      since !== "" &&
      stood.includes(modeOf(info)) &&
      info.birthtimeNs >= BigInt(since)
    ) {
      await chmod(diskName(own), had).catch(unlessGone(undefined));
    }
  }
};

const note = (id: string, all: ReadonlyMap<string, Opened>): Promise<void> =>
  writeStateFile(recordOf(id), JSON.stringify([...all.values()]));

/** `one` as it is now, on record for each workspace that has it open. */
const noted = async (one: Opened): Promise<void> => {
  for (const [id, { opened }] of reading) {
    if (opened.has(one.path)) {
      await note(id, opened);
    }
  }
};

/** Whether a workspace other than `id` has the entry at `path` open. */
const isOpenToOthers = (id: string, path: string): boolean =>
  [...reading].some(([other, { opened }]) => other !== id && opened.has(path));

/** Workspace `id`'s entries with their own permissions again, the inmost first; one given others since keeps those, and one another workspace has open is closed by that. */
const closing = async (id: string): Promise<void> => {
  const opened = await readRecord(recordOf(id), OpenedSchema);
  if (!opened) {
    return;
  }
  await timesKnown();
  const folders: Opened[] = [];
  for (const one of opened.toSorted((a, b) => b.path.length - a.path.length)) {
    const { had, own, path, seen, stood } = one;
    if (isOpenToOthers(id, path)) {
      continue;
    }
    const info = await statOf(path);
    if (info && !info.isSymbolicLink() && stood.includes(modeOf(info))) {
      await chmod(diskName(path), had).catch(unlessGone(undefined));
      const after = await statOf(path);
      if (after && String(info.ctimeNs) === seen) {
        times.set(path, { own, seen: String(after.ctimeNs) });
      }
    }
    if (info?.isDirectory()) {
      folders.push(one);
    }
  }
  await closedInViews(folders);
  await timesKept();
  await rm(recordOf(id), { force: true });
};

/** What an agent that ended had open of workspace `id` closed again; nothing where a reading has begun, which did so. */
export const closedAgain = (id: string): Promise<void> =>
  turns.run("entries", async () => {
    if (!reading.has(id)) {
      await closing(id);
    }
  });

/** `act`, which reads workspace `id`. */
export const whileRead = async <T>(
  id: string,
  act: () => Promise<T>
): Promise<T> => {
  await turns.run("entries", async () => {
    const now = reading.get(id);
    if (now) {
      now.count += 1;
      return;
    }
    await closing(id);
    await timesKnown();
    // What others have open now it may have copied so.
    const open = [...reading.values()].flatMap(({ opened }) => [
      ...opened.values(),
    ]);
    if (open.length > 0) {
      await closedInView(id, open);
    }
    reading.set(id, { count: 1, opened: new Map(), seen: new Set() });
  });
  try {
    return await act();
  } finally {
    await turns.run("entries", async () => {
      const now = reading.get(id);
      if (now && now.count > 1) {
        now.count -= 1;
        return;
      }
      // One that fails leaves its record, which the next reading begins with.
      await closing(id).finally(() => reading.delete(id));
    });
  }
};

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
  const isOpen = opening(mode, wanted) === mode;
  if (isOpen && !known(({ opened }) => opened.get(path))) {
    return;
  }
  await turns.run("entries", async () => {
    const all = reading.get(id)?.opened;
    const found = await statOf(path);
    if (!(all && found)) {
      return;
    }
    const has = modeOf(found);
    const now = opening(has, wanted);
    const open = known(({ opened }) => opened.get(path));
    const isAsOpened = open?.stood.includes(has) === true;
    if (now === has) {
      if (open && isAsOpened && !all.has(path)) {
        all.set(path, open);
        await noted(open);
      }
      return;
    }
    const one: Opened =
      open && isAsOpened
        ? open
        : {
            had: has,
            own: String(asItself(path, found).ctimeNs),
            path,
            seen: "",
            since: "",
            stood: [],
          };
    one.stood.push(now);
    all.set(path, one);
    // One entry for all that have it open: the last of them closes it.
    for (const { opened } of reading.values()) {
      if (opened.has(path)) {
        opened.set(path, one);
      }
    }
    for (const told of listening) {
      told(one);
    }
    await noted(one);
    await chmod(diskName(path), now);
    one.seen = String((await statOf(path))?.ctimeNs);
    one.since ||= one.seen;
    await noted(one);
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
export const givenMode = (path: string): Promise<void> =>
  turns.run("entries", async () => {
    for (const [id, { opened }] of reading) {
      if (opened.delete(path)) {
        await note(id, opened);
      }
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
  const open = new Set<Opened>();
  const told = (one: Opened): void => {
    if (one.path.startsWith(`${folder}/`)) {
      open.add(one);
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
    const inmost = [...open].sort((a, b) => b.path.length - a.path.length);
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
  const mode = modeOf(info);
  if (one?.stood.includes(mode)) {
    info.mode += BigInt(one.had - mode);
  }
  const time = one ?? times.get(path);
  if (time && time.seen === String(info.ctimeNs)) {
    info.ctimeNs = BigInt(time.own);
  }
  return info;
};

/** Before workspace `id` goes: what it has open closed again, whoever reads it. */
export const closedToGo = (id: string): Promise<void> =>
  turns.run("entries", async () => {
    await closing(id);
    reading.get(id)?.opened.clear();
  });
