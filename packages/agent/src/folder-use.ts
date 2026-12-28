/**
 * What else on this machine uses a folder: the disks mounted in it and the
 * programs that work in it. Asked before a folder is copied away or removed
 * (folder-move.ts, own-folders.ts). A read that fails throws: it is never
 * answered as nothing found.
 */
import {
  closeSync,
  openSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  statSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { errnoCode } from "@cawco/core/absent";
import {
  darwinFilesOf,
  darwinFolderOf,
  darwinHasEnded,
  darwinOwnFile,
  darwinPrograms,
  type HeldFile,
  processArgs,
} from "@cawco/core/process-identity";
import { runCaptured } from "@cawco/core/run-captured";
import { GIT_LOCALE } from "@cawco/core/safe-git";
import { hostEnvironment } from "@cawco/core/session-env";
import { Effect } from "effect";
import { type Bytes, bytesOf, shown } from "./byte-names";
import { runPromise } from "./daemon-runtime";
import { type Eyes, namesInto, type Place } from "./named-paths";
import { within } from "./remove-folder";
import { errorText, warn } from "./session-log";

/** A line of macOS's `mount`: where each disk is mounted, and the kind it is. */
const MOUNTED_ON = / on (.+) \(([^,)]+)/u;
/** A byte as `/proc/<pid>/mountinfo` spells it in a path. */
const OCTAL = /\\([0-7]{3})/gu;
/** A process's entry in `/proc`. */
const PID = /^\d+$/u;

/** Each mount on this machine: its id, where it is mounted, and the kind of its disk. */
export const mountTable = async (): Promise<
  { at: string; id: string; type: string }[]
> => {
  if (process.platform === "linux") {
    return readFileSync("/proc/self/mountinfo", "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const fields = line.split(" ");
        return {
          at: unescaped(fields[4] ?? ""),
          id: fields[0] ?? "",
          type: typeOf(fields),
        };
      });
  }
  const ran = await runCaptured(["mount"], {
    env: { ...hostEnvironment(), ...GIT_LOCALE },
  });
  if (ran.code !== 0) {
    throw new Error(`mount failed: ${ran.stderr.trim() || `exit ${ran.code}`}`);
  }
  return ran.stdout.split("\n").flatMap((line) => {
    const [, at, type = ""] = MOUNTED_ON.exec(line) ?? [];
    return at ? [{ at, id: at, type }] : [];
  });
};

/** The kind of disk a line of `/proc/<pid>/mountinfo` is of: the field past its lone `-` (proc_pid_mountinfo(5)). */
const typeOf = (fields: readonly string[]): string =>
  fields[fields.indexOf("-", 6) + 1] ?? "";

/** What a read of a process's entry in `/proc` meets when it is gone, or another user's. Any other failure is looked into ({@link worksInNow}). */
const GONE_OR_THEIRS = new Set(["ENOENT", "ESRCH", "EACCES", "EPERM"]);

/** `read()`, or `otherwise` when what it reads is gone or another user's; any other failure stands. */
const readOr = <T>(look: () => T, otherwise: T): T => {
  try {
    return look();
  } catch (error) {
    if (GONE_OR_THEIRS.has(errnoCode(error) ?? "")) {
      return otherwise;
    }
    throw error;
  }
};

/** A program that works in a folder. */
export interface Program {
  name: string;
  pid: number;
}

/** A mount as a process has it: the disk by its device numbers, where on that disk it begins, and where it stands. */
interface Mounted {
  at: string;
  device: string;
  root: string;
  type: string;
}

/** A path of `/proc/<pid>/mountinfo` as it is, its spaces and newlines no longer in octal. */
const unescaped = (path: string): string =>
  path.replace(OCTAL, (_, code: string) =>
    String.fromCharCode(Number.parseInt(code, 8))
  );

/** Mounts by where each stands, so the one a path is on is found by the folders above it, however many there are. */
export type Mounts<M> = ReadonlyMap<string, M>;

/** `mounts`, in the order they were made, by where each stands: a later one hides an earlier one at the same place. */
export const byPlace = <M extends { at: string }>(
  mounts: readonly M[]
): Mounts<M> => new Map(mounts.map((mount) => [mount.at, mount]));

/** The mounts process `pid` has (proc_pid_mountinfo(5): the third field is the device, the fourth the root of the mount on it, the fifth where it stands); none for a process gone or another user's. */
const mountsOf = (pid: string): Mounts<Mounted> =>
  byPlace(
    readOr(() => readFileSync(`/proc/${pid}/mountinfo`, "utf8"), "")
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const fields = line.split(" ");
        const [, , device = "", root = "", at = ""] = fields;
        return {
          at: unescaped(at),
          device,
          root: unescaped(root),
          type: typeOf(fields),
        };
      })
  );

/** The one of `mounts` that `path` is on: the one at the nearest folder at or above it. */
export const mountOf = <M>(mounts: Mounts<M>, path: string): M | undefined => {
  let at = resolve(path);
  for (;;) {
    const on = mounts.get(at);
    const up = dirname(at);
    if (on || up === at) {
      return on;
    }
    at = up;
  }
};

/** The kinds of disk that another computer or a program answers for, which may never answer: the network's (Linux's names and macOS's), those mounted when first asked for, and FUSE's. */
const REMOTE =
  /^(?:9p|afpfs|afs|autofs|ceph|cifs|fuse(?:\..*)?|macfuse|nfs4?|osxfuse|smb3|smbfs|virtiofs|webdav)$/u;

/** Whether a path is on a {@link REMOTE} one of `mounts`, for a look for the folder at `root`: never on the folder's own disk, which `isItsDisk` tells and which answers already, nor on the way to it. */
const remoteIn =
  <M extends { type: string }>(
    mounts: Mounts<M>,
    root: string,
    isItsDisk: (mount: M) => boolean
  ): ((path: Bytes) => boolean) =>
  (path) => {
    const asked = shown(path);
    const on = mountOf(mounts, asked);
    return (
      on !== undefined &&
      REMOTE.test(on.type) &&
      !(isItsDisk(on) || within(root, asked))
    );
  };

/** Where `path` is on its disk, as a process with `mounts` sees it: the same for every process, wherever each has the disk mounted. */
const onDevice = (
  mounts: Mounts<Mounted>,
  path: string
): { device: string; path: string } | undefined => {
  const on = mountOf(mounts, path);
  return (
    on && { device: on.device, path: join(on.root, relative(on.at, path)) }
  );
};

/** The folder at `root` as it is looked for on Linux, and this process's own way of seeing the disk, shared by every program that sees it the same. */
interface LinuxLook {
  /** Where it is on its disk ({@link onDevice}). */
  disk: { device: string; path: string } | undefined;
  /** This process's mounts. */
  mounts: Mounts<Mounted>;
  ours: Eyes;
  place: Place;
  root: string;
  /** This process's mount namespace. */
  space: string;
  /** The mounts of every other view of the disk met so far, by its mount namespace and its root in it: the programs of one sandbox have one, read once for them all. */
  views: Map<string, Mounts<Mounted>>;
}

/** What `/proc/<pid>/ns/mnt` and the like name; empty for a process gone or another user's. */
const linkAt = (path: string): Bytes =>
  readOr(
    () => readlinkSync(path, { encoding: "buffer" }),
    Buffer.of()
  ).toString("latin1");

const linuxLook = (root: string): LinuxLook => {
  const mounts = mountsOf("self");
  const disk = onDevice(mounts, root);
  return {
    disk,
    mounts,
    ours: {
      base: "",
      isRemote: remoteIn(mounts, root, ({ device }) => device === disk?.device),
      known: new Map(),
    },
    place: statSync(root, { bigint: true }),
    root,
    space: linkAt("/proc/self/ns/mnt"),
    views: new Map(),
  };
};

/** The mounts of the `view` process `pid` has, one of `views` once any process gave them. */
const mountsInView = (
  pid: string,
  view: string,
  views: LinuxLook["views"]
): Mounts<Mounted> => {
  const known = views.get(view);
  if (known) {
    return known;
  }
  const mounts = mountsOf(pid);
  // None is what a process that just went answers, and says nothing of the others there.
  if (mounts.size > 0) {
    views.set(view, mounts);
  }
  return mounts;
};

/**
 * Whether process `pid` works in the folder `look` is for: its own folder,
 * an open file or the program it runs is there, or a word of its command
 * names something there (named-paths.ts). What the kernel names is compared
 * by where both are on their disk and not by name: a sandbox may have the
 * folder, or a folder in it, mounted anywhere (`bwrap --bind <folder> /mnt`),
 * and its `/proc/<pid>/cwd` reads as it sees it. Its words are followed as
 * it would, through its root (proc_pid_root(5): "the process's view of the
 * filesystem"); another user's, whose view can't be had, through this
 * process's, and its full paths alone.
 */
const worksIn = (pid: string, look: LinuxLook): boolean => {
  const { disk, ours, place, root, space, views } = look;
  const itsSpace = linkAt(`/proc/${pid}/ns/mnt`);
  const itsRoot = linkAt(`/proc/${pid}/root`);
  const isOurs = !itsSpace || (itsSpace === space && itsRoot === "/");
  const mounts = (): Mounts<Mounted> =>
    isOurs ? look.mounts : mountsInView(pid, `${itsSpace} ${itsRoot}`, views);
  const inside = (link: string): boolean =>
    readOr(() => {
      const path = readlinkSync(link);
      if (!isAbsolute(path)) {
        return false;
      }
      if (within(path, root)) {
        return true;
      }
      const there = onDevice(mounts(), path);
      return (
        disk !== undefined &&
        there?.device === disk.device &&
        within(there.path, disk.path)
      );
    }, false);
  if (
    inside(`/proc/${pid}/cwd`) ||
    inside(`/proc/${pid}/exe`) ||
    readOr(() => readdirSync(`/proc/${pid}/fd`), []).some((fd) =>
      inside(`/proc/${pid}/fd/${fd}`)
    )
  ) {
    return true;
  }
  const words = readOr(
    () => readFileSync(`/proc/${pid}/cmdline`, "latin1"),
    ""
  ).split("\0");
  const cwd = linkAt(`/proc/${pid}/cwd`);
  return namesInto(
    words,
    // As this process reads it, below the root of one that has another.
    (itsRoot !== "/" && cwd.startsWith(`${itsRoot}/`)
      ? cwd.slice(itsRoot.length)
      : cwd) || undefined,
    place,
    isOurs
      ? ours
      : {
          base: `/proc/${pid}/root`,
          isRemote: remoteIn(
            mounts(),
            root,
            ({ device }) => device === disk?.device
          ),
          known: new Map(),
        }
  );
};

/** How often a process that is there and can't be read is looked at, and how far apart: its exit lets go of its mounts before its entry says it ended. */
const LOOKS = 5;
const LOOK_MS = 50;

/** Whether process `pid` has ended: its entry gone, or left for its parent to reap (proc_pid_stat(5): `Z`, and `X`). */
const hasEnded = (pid: string): boolean => {
  const stat = readOr(() => readFileSync(`/proc/${pid}/stat`, "utf8"), "");
  // Past its name, which may hold a `)` of its own.
  const state = stat.charAt(stat.lastIndexOf(")") + 2);
  return state === "" || state === "Z" || state === "X";
};

/** A process as it is looked at. */
interface Looked {
  /** Whether it is no more, or only waits for its parent to reap it. */
  hasEnded: () => boolean;
  name: () => string;
  pid: number;
  /** Whether it works in the folder it is looked for in; one that can't be read throws. */
  worksIn: () => boolean | Promise<boolean>;
}

/**
 * Whether `program` works in `root`, with an answer for one that can't be
 * read. One on its way out answers what no list of errors covers (its
 * `mountinfo` EINVAL, once it let go of its mounts: fs/proc_namespace.c
 * `mounts_open_common`), so it is looked at again: ended, it works nowhere;
 * still there and still unreadable, it counts as working in `root`, as
 * anything unknown does.
 */
const worksInNow = async (program: Looked, root: string): Promise<boolean> => {
  for (let look = 1; look <= LOOKS; look += 1) {
    try {
      return await program.worksIn();
    } catch (error) {
      if (program.hasEnded()) {
        return false;
      }
      if (look === LOOKS) {
        warn(
          `[folder-use] ${program.name()} (${program.pid}) can't be read, so it counts as working in ${root}: ${errorText(error)}`
        );
      }
    }
    await Bun.sleep(LOOK_MS);
  }
  return true;
};

/** Every program but this agent, by its entry in `/proc`, looked at for the folder at `root`. */
const linuxPrograms = (root: string): Looked[] => {
  const own = String(process.pid);
  const looked = linuxLook(root);
  return readdirSync("/proc")
    .filter((pid) => PID.test(pid) && pid !== own)
    .map((pid) => ({
      hasEnded: () => hasEnded(pid),
      name: () =>
        readOr(
          () => readFileSync(`/proc/${pid}/comm`, "utf8").trim(),
          "a program"
        ),
      pid: Number(pid),
      worksIn: () => worksIn(pid, looked),
    }));
};

/** Where the folder at `root` is, as macOS's kernel names it: the spelling every path it gives of a file in there starts with, however the two were typed (APFS keeps names of any case and any composition of an accent, and compares neither). */
const kernelPlace = (root: string): HeldFile => {
  const fd = openSync(root, "r");
  try {
    const place = darwinOwnFile(fd);
    if (!place?.path) {
      throw new Error(`the kernel gives no path for ${root}`);
    }
    return place;
  } finally {
    closeSync(fd);
  }
};

/**
 * {@link linuxPrograms} on macOS, by what the kernel says of each (core
 * process-identity.ts `darwinFilesOf`, `processArgs`): a path the kernel
 * gives compared byte for byte with the folder's, and the words of its
 * command by what they name (named-paths.ts). A file it gives no path for, on
 * the folder's disk, may be there, so its program can't be read.
 */
const darwinProgramsNow = async (root: string): Promise<Looked[]> => {
  const place = kernelPlace(root);
  const under = `${place.path}/`;
  const onDisk = statSync(root, { bigint: true });
  const mounts = byPlace(await mountTable());
  const disk = mountOf(mounts, root)?.at;
  const eyes: Eyes = {
    base: "",
    isRemote: remoteIn(mounts, root, ({ at }) => at === disk),
    known: new Map(),
  };
  return darwinPrograms().map((program) => ({
    hasEnded: () => darwinHasEnded(program.pid),
    name: () => program.name,
    pid: program.pid,
    worksIn: async () => {
      for (const { device, path } of darwinFilesOf(program)) {
        if (path === place.path || path.startsWith(under)) {
          return true;
        }
        if (path === "" && device === place.device) {
          throw new Error("it holds a file the kernel gives no path for");
        }
      }
      const args = await processArgs(program.pid);
      if (!args) {
        throw new Error("its arguments can't be read");
      }
      return namesInto(
        args.argv.map(bytesOf),
        darwinFolderOf(program.pid)?.path || undefined,
        onDisk,
        eyes
      );
    },
  }));
};

/** How long programs are looked at before the loop has a turn. Ours: each is some hundred calls to the kernel, a millisecond or so. */
const LOOKING_MS = 8;

/** Programs other than this agent that work under `root`, a real path: this user's with their folder, a file they have open or mapped or their program there, or anything there named in their command; on Linux anyone's that can be read. */
export const programsAt = async (root: string): Promise<Program[]> => {
  const programs =
    process.platform === "linux"
      ? linuxPrograms(root)
      : await darwinProgramsNow(root);
  const found: Program[] = [];
  let since = performance.now();
  for (const program of programs) {
    if (await worksInNow(program, root)) {
      found.push({ name: program.name(), pid: program.pid });
    }
    if (performance.now() - since > LOOKING_MS) {
      await runPromise(Effect.yieldNow);
      since = performance.now();
    }
  }
  return found;
};

/** A program as a person is told of it. */
export const programNamed = ({ name, pid }: Program): string =>
  `${name} (${pid})`;

/** {@link programsAt}, each by name and pid. */
export const programsIn = async (root: string): Promise<string[]> =>
  (await programsAt(root)).map(programNamed);
