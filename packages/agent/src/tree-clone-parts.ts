/**
 * How a folder is cloned on APFS (tree-clone.ts): in parts, one clonefile(2)
 * call each, none over {@link PART_ENTRIES} entries.
 *
 * One call on the folder at its top is what makes a clone quick: `cp -c -R`,
 * a call or more for each entry, took 28.0 s for 200,000 files on an M-series
 * Mac and one call 2.2 s, 11 µs an entry (2026-12-25). And one call on a
 * large folder is what Apple's manual warns of (clonefile(2): "Cloning
 * directories with these functions is strongly discouraged"). Its engineer
 * says why: the call prevents "all changes to the source hierarchy while the
 * operation is in progress", so "in the worst case, you could theoretically
 * panic the kernel by stalling all activity on critical locations long
 * enough", and what matters is "How big is the hierarchy?" and "'who' has
 * access to it?" (Kevin Elliott, developer.apple.com/forums/thread/784446).
 * The person's own installs, and every other workspace's, have these folders
 * open. So no call is a large one: a folder is counted first, one of few
 * enough entries goes in one call, and a larger one is made anew and gone
 * into. Nothing waits on a call longer than on a screen's redraw.
 *
 * The same call makes each part whole or not there ("expected to be atomic
 * i.e. the system call will result all new objects being created
 * successfully or no new objects will be created"), so a package a tool is
 * writing meanwhile is in the clone as it was or as it is.
 *
 * The call keeps a file's times and gives every folder the time of the call
 * (macOS 27, 2026-12-25), where copyfile(3) and `cp -cRp` keep both. So the
 * folders of each part, known from the count, are given theirs back after it.
 *
 * It runs on a thread of its own (tree-clone-worker.ts): each call holds the
 * thread that makes it.
 */
import {
  type Dirent,
  lstatSync,
  lutimesSync,
  mkdirSync,
  readdirSync,
} from "node:fs";
import { loadavg } from "node:os";
import { join } from "node:path";
import { unhandled } from "@cawco/core/unhandled";
import { entryId, type KeptOut, nameIn } from "./kept-out";

/** What one call clones at most: at 11 µs an entry (module doc) some 45 ms, under what a person notices of a stall. */
// @limit measured: 200,000 entries in 2.2 s in one clonefile(2), so 4,000 hold their folder for about 45 ms (M-series Mac, 2026-12-25)
const PART_ENTRIES = 4000;

/** A folder to clone. */
export interface CloneAsk {
  /** On a disk that can't clone: copied instead, or refused ({@link CloneSaid} `unclonable`). */
  copies: boolean;
  from: string;
  /** Where it goes: nothing is there yet, or, `isMade`, a folder what is in `from` goes into. */
  into: string;
  isMade: boolean;
  kept: KeptOut;
  /** The entries of its top that go last: what others name, cloned after what names it, so no name is of something newer than the clone. */
  last: readonly string[];
  /** The entries of its top left out, by name. */
  skip: readonly string[];
}

/** What became of a {@link CloneAsk}. */
export interface CloneSaid {
  /** How many calls it took. */
  calls: number;
  /** The entries that could not be read or cloned, each with why. */
  refused: string[];
  /** The longest one call held its part, in milliseconds. */
  slowestMs: number;
  /** The disk does not clone, or `into` is on another: nothing was copied. */
  unclonable: boolean;
}

/** What the system did for one entry. */
export type Done = "done" | "gone" | "refused" | "unclonable";

/** The system's calls (tree-clone-worker.ts). Each throws for a disk with no room left. */
export interface CloneCalls {
  /** `from`, an entry of any kind with everything under it, cloned as `to`. */
  clone: (from: string, to: string) => Done;
  /** `from` copied as `to`, on a disk that can't clone. */
  copy: (from: string, to: string) => Done;
  /** The mode, times, flags, attributes and access list of the folder `from` given to the folder `to`, once everything is in it. */
  finish: (from: string, to: string) => void;
}

/** A folder that is gone into: each folder in it by name, and everything else. */
interface Opened {
  folders: Map<string, Plan>;
  others: string[];
}

/** A folder one call clones. */
interface Whole {
  /** Every folder in it and itself, by path, each after those in it. */
  inside: string[];
}

/** A folder as it was counted: small enough for one call, or gone into. */
type Plan = Opened | Whole;

/** A folder's entries; none for one gone, and undefined for one that can't be read. */
const entriesOf = (dir: string): Dirent[] | undefined => {
  try {
    return readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    return error instanceof Error && "code" in error && error.code === "ENOENT"
      ? []
      : undefined;
  }
};

const idAt = (path: string): string | undefined => {
  try {
    return entryId(lstatSync(path, { bigint: true }));
  } catch {
    // Gone meanwhile.
  }
};

/** What of a folder is known as it is counted ({@link planOf}). */
interface Counted {
  /** Its entry ({@link entryId}) when it is above something that is left out: it is gone into then, whatever its size, and each entry of it is told by what it is on the disk. Any other has nothing to leave out under it. */
  holding: string | undefined;
  kept: KeptOut;
  /** It is gone into, whatever its size. */
  opened?: boolean;
  skip?: ReadonlySet<string>;
}

/** The folder at `dir` counted, and how it is cloned. */
const planOf = (
  dir: string,
  { holding, kept, opened = false, skip }: Counted
): { count: number; plan: Plan } => {
  const folders = new Map<string, Plan>();
  const others: string[] = [];
  let count = 1;
  for (const entry of entriesOf(dir) ?? []) {
    const path = join(dir, entry.name);
    const id = holding === undefined ? undefined : idAt(path);
    const isOut =
      (id !== undefined && kept.out.has(id)) ||
      (holding !== undefined && kept.coming.has(nameIn(holding, entry.name)));
    if (isOut || skip?.has(entry.name)) {
      continue;
    }
    if (entry.isDirectory()) {
      const inner = planOf(path, {
        holding: id !== undefined && kept.above.has(id) ? id : undefined,
        kept,
      });
      count += inner.count;
      folders.set(entry.name, inner.plan);
    } else if (!entry.isSocket()) {
      // A socket is its program's, and no copy of one answers.
      count += 1;
      others.push(entry.name);
    }
  }
  if (opened || holding !== undefined || count > PART_ENTRIES) {
    return { count, plan: { folders, others } };
  }
  // A folder in one that goes whole goes whole too.
  const inside = [...folders.values()].flatMap((plan) =>
    "inside" in plan ? plan.inside : []
  );
  return { count, plan: { inside: [...inside, dir] } };
};

/**
 * The times of the folders `inside` `from` given to their clones in `to`,
 * cloned by a call made at `since`. One written to since keeps the time of
 * its clone: what the clone holds may be older than the time it would get.
 * One that can't be given its time keeps it too.
 */
const timesBack = (
  from: string,
  to: string,
  { inside, since }: { inside: readonly string[]; since: number }
): void => {
  for (const folder of inside) {
    try {
      const { atimeMs, mtimeMs } = lstatSync(folder);
      if (mtimeMs < since) {
        lutimesSync(
          `${to}${folder.slice(from.length)}`,
          atimeMs / 1000,
          mtimeMs / 1000
        );
      }
    } catch {
      // Gone meanwhile, or not this user's to set.
    }
  }
};

/** How often the machine is asked whether it is busy. */
const LOOK_MS = 250;

/** `ask` cloned by `calls`, `rest` waited on between them where the machine is busy (more work waiting than it has `cores`): for as long as the last call and its folders' times took, so it has at least half of the disk's time. */
export const cloneParts = async (
  ask: CloneAsk,
  calls: CloneCalls,
  { cores, rest }: { cores: number; rest: (ms: number) => Promise<void> }
): Promise<CloneSaid> => {
  const said: CloneSaid = {
    calls: 0,
    refused: [],
    slowestMs: 0,
    unclonable: false,
  };
  let isBusy = false;
  let asked = Number.NEGATIVE_INFINITY;
  let copying = false;

  /** One entry by one call, with the folders `inside` it; whether it is there, or gone from `from`. */
  const one = async (
    from: string,
    to: string,
    inside: readonly string[] = []
  ): Promise<boolean> => {
    const since = Date.now();
    const started = performance.now();
    let done = copying ? calls.copy(from, to) : calls.clone(from, to);
    if (done === "unclonable" && ask.copies) {
      copying = true;
      done = calls.copy(from, to);
    }
    const now = performance.now();
    said.calls += 1;
    said.slowestMs = Math.max(said.slowestMs, now - started);
    if (done === "done" && !copying) {
      timesBack(from, to, { inside, since });
    }
    if (now - asked > LOOK_MS) {
      asked = now;
      isBusy = (loadavg()[0] ?? 0) > cores;
    }
    if (isBusy) {
      await rest(performance.now() - started);
    }
    switch (done) {
      case "done":
      case "gone":
        return true;
      case "refused":
        return false;
      case "unclonable":
        said.unclonable = true;
        return false;
      default:
        return unhandled("clone's answer", done);
    }
  };

  /** The folder `from`, made as `to` already, filled by its `plan`. */
  const fill = async (
    from: string,
    to: string,
    { folders, others }: Opened,
    ending: readonly string[] = []
  ): Promise<void> => {
    const names = [...others, ...folders.keys()].sort(
      (a, b) => Number(ending.includes(a)) - Number(ending.includes(b))
    );
    for (const name of names) {
      if (said.unclonable) {
        return;
      }
      const [source, target] = [join(from, name), join(to, name)];
      const how = folders.get(name);
      if (how === undefined) {
        if (!((await one(source, target)) || said.unclonable)) {
          said.refused.push(source);
        }
      } else if ("folders" in how) {
        await open(source, target, how);
      } else if (!(
        (await one(source, target, how.inside)) || said.unclonable
      )) {
        // Something in it refused the whole: the rest goes entry by entry.
        await apart(source, target);
      }
    }
  };

  /** The folder `from` made again as `to`, filled, then given all it has besides. */
  const open = async (
    from: string,
    to: string,
    opened: Opened,
    ending?: readonly string[]
  ): Promise<void> => {
    mkdirSync(to, { mode: 0o700 });
    await fill(from, to, opened, ending);
    calls.finish(from, to);
  };

  /** A folder no call takes whole, cloned an entry at a time. */
  const apart = async (from: string, to: string): Promise<void> => {
    const entries = entriesOf(from);
    if (!entries) {
      said.refused.push(from);
      return;
    }
    const inner = (isFolder: boolean): string[] =>
      entries.flatMap((entry) =>
        entry.isDirectory() === isFolder && !entry.isSocket()
          ? [entry.name]
          : []
      );
    await open(from, to, {
      folders: new Map(
        inner(true).map((name) => {
          const { plan } = planOf(join(from, name), {
            holding: undefined,
            kept: ask.kept,
          });
          return [name, plan];
        })
      ),
      others: inner(false),
    });
  };

  const top = idAt(ask.from);
  const { plan } = planOf(ask.from, {
    holding: top !== undefined && ask.kept.above.has(top) ? top : undefined,
    kept: ask.kept,
    opened: ask.isMade || ask.skip.length > 0,
    skip: new Set(ask.skip),
  });
  if ("inside" in plan) {
    if (!((await one(ask.from, ask.into, plan.inside)) || said.unclonable)) {
      await apart(ask.from, ask.into);
    }
  } else if (ask.isMade) {
    await fill(ask.from, ask.into, plan, ask.last);
  } else {
    await open(ask.from, ask.into, plan, ask.last);
  }
  return said;
};
