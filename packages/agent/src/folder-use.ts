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
  type Stats,
  statSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative } from "node:path";
import { errnoCode } from "@cawco/core/absent";
import {
  darwinFilesOf,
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
import { runPromise } from "./daemon-runtime";
import { within } from "./remove-folder";
import { errorText, warn } from "./session-log";

/** A line of macOS's `mount`: where each disk is mounted. */
const MOUNTED_ON = / on (.+) \(/u;
/** A byte as `/proc/<pid>/mountinfo` spells it in a path. */
const OCTAL = /\\([0-7]{3})/gu;
/** A process's entry in `/proc`. */
const PID = /^\d+$/u;

/** Each mount on this machine: its id and where it is mounted. */
export const mountTable = async (): Promise<{ id: string; at: string }[]> => {
  if (process.platform === "linux") {
    return readFileSync("/proc/self/mountinfo", "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const fields = line.split(" ");
        return {
          id: fields[0] ?? "",
          at: unescaped(fields[4] ?? ""),
        };
      });
  }
  const ran = await runCaptured(["mount"], {
    env: { ...hostEnvironment(), ...GIT_LOCALE },
  });
  if (ran.code !== 0) {
    throw new Error(`mount failed: ${ran.stderr.trim() || `exit ${ran.code}`}`);
  }
  return ran.stdout
    .split("\n")
    .map((line) => MOUNTED_ON.exec(line)?.[1])
    .filter((at): at is string => !!at)
    .map((at) => ({ id: at, at }));
};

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
}

/** A path of `/proc/<pid>/mountinfo` as it is, its spaces and newlines no longer in octal. */
const unescaped = (path: string): string =>
  path.replace(OCTAL, (_, code: string) =>
    String.fromCharCode(Number.parseInt(code, 8))
  );

/** The mounts process `pid` has, in the order they were made (proc_pid_mountinfo(5): the third field is the device, the fourth the root of the mount on it, the fifth where it stands). */
const mountsOf = (pid: string): Mounted[] =>
  readOr(() => readFileSync(`/proc/${pid}/mountinfo`, "utf8"), "")
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [, , device = "", root = "", at = ""] = line.split(" ");
      return { at: unescaped(at), device, root: unescaped(root) };
    });

/** Where `path` is on its disk, as a process with `mounts` sees it: the same for every process, wherever each has the disk mounted. A later mount hides an earlier one at the same place. */
const onDevice = (
  mounts: readonly Mounted[],
  path: string
): { device: string; path: string } | undefined => {
  const on = mounts
    .filter(({ at }) => within(path, at))
    .reduce<Mounted | undefined>(
      (deepest, one) =>
        deepest && deepest.at.length > one.at.length ? deepest : one,
      undefined
    );
  return (
    on && { device: on.device, path: join(on.root, relative(on.at, path)) }
  );
};

/**
 * Whether a path process `pid` names is in the folder at `root`, by where
 * both are on their disk and not by name: a sandbox may have the folder, or
 * a folder in it, mounted anywhere (`bwrap --bind <folder> /mnt`), and its
 * `/proc/<pid>/cwd` reads as it sees it. `spaces` holds each mount
 * namespace's mounts, read once.
 */
const seenIn = (
  pid: string,
  root: string,
  spaces: Map<string, Mounted[]>
): ((path: string) => boolean) => {
  const mountsIn = (one: string): Mounted[] => {
    const space = readOr(() => readlinkSync(`/proc/${one}/ns/mnt`), "");
    const held = spaces.get(space) ?? mountsOf(one);
    // None is a process that went, or another user's: another in the same
    // namespace may still be read.
    if (space && held.length > 0) {
      spaces.set(space, held);
    }
    return held;
  };
  const folder = onDevice(mountsIn("self"), root);
  return (path) => {
    if (!isAbsolute(path)) {
      return false;
    }
    if (within(path, root)) {
      return true;
    }
    const there = onDevice(mountsIn(pid), path);
    return (
      folder !== undefined &&
      there !== undefined &&
      there.device === folder.device &&
      within(there.path, folder.path)
    );
  };
};

/** Whether process `pid` works in `root`: its folder, an open file, the program it runs or the script that was given it is there. */
const worksIn = (
  pid: string,
  root: string,
  spaces: Map<string, Mounted[]>
): boolean => {
  const seen = seenIn(pid, root, spaces);
  const inside = (link: string): boolean =>
    readOr(() => seen(readlinkSync(link)), false);
  return (
    inside(`/proc/${pid}/cwd`) ||
    inside(`/proc/${pid}/exe`) ||
    readOr(() => readFileSync(`/proc/${pid}/cmdline`, "utf8"), "")
      .split("\0", 2)
      .some(seen) ||
    readOr(() => readdirSync(`/proc/${pid}/fd`), []).some((fd) =>
      inside(`/proc/${pid}/fd/${fd}`)
    )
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
  const spaces = new Map<string, Mounted[]>();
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
      worksIn: () => worksIn(pid, root, spaces),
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

/** Whether `path`, one a program was started with, is in the folder that is `root` on disk: it, or a folder above it, is that one. Each folder is looked at once, and kept in `known`. */
const standsIn = (
  path: string,
  root: Pick<Stats, "dev" | "ino">,
  known: Map<string, boolean>
): boolean => {
  const held = known.get(path);
  if (held !== undefined) {
    return held;
  }
  let found: Stats | undefined;
  try {
    found = statSync(path);
  } catch {
    // Not there any more, or no path at all: the folders above it say.
  }
  const isIt = found?.dev === root.dev && found.ino === root.ino;
  const stands =
    isIt || (dirname(path) !== path && standsIn(dirname(path), root, known));
  known.set(path, stands);
  return stands;
};

/** The longest path a macOS call takes, its NUL included (<sys/syslimits.h>): a longer argument names no file. */
// @limit external: macOS PATH_MAX is 1024 (<sys/syslimits.h>)
const PATH_MAX = 1024;

/** How many links a path is followed through (`MAXSYMLINKS`, <sys/param.h>). */
// @limit external: macOS MAXSYMLINKS is 32 (<sys/param.h>)
const LINKS_AT_MOST = 32;

/** {@link standsIn} of `path` or of what it is a link to. Asked by stat(2) and readlink(2) alone: a realpath(3) here opens the file, and macOS asks the person before anything of theirs in Documents or Downloads is opened. */
const leadsInto = (
  path: string,
  root: Pick<Stats, "dev" | "ino">,
  known: Map<string, boolean>
): boolean => {
  let at = path;
  for (let links = 0; links <= LINKS_AT_MOST; links += 1) {
    if (standsIn(at, root, known)) {
      return true;
    }
    try {
      const target = readlinkSync(at);
      at = isAbsolute(target) ? target : `${dirname(at)}/${target}`;
    } catch {
      // No link, or not there any more.
      return false;
    }
  }
  return false;
};

/**
 * {@link linuxPrograms} on macOS, by what the kernel says of each (core
 * process-identity.ts `darwinFilesOf`, `processArgs`), a path of its own
 * compared byte for byte with the folder's. A file it gives no path for, on
 * the folder's disk, may be there, so its program can't be read.
 */
const darwinProgramsNow = (root: string): Looked[] => {
  const place = kernelPlace(root);
  const under = `${place.path}/`;
  const onDisk = statSync(root);
  const known = new Map<string, boolean>();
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
      return args.argv
        .slice(0, 2)
        .some(
          (arg) =>
            isAbsolute(arg) &&
            arg.length < PATH_MAX &&
            leadsInto(arg, onDisk, known)
        );
    },
  }));
};

/** How long programs are looked at before the loop has a turn. Ours: each is some hundred calls to the kernel, a millisecond or so. */
const LOOKING_MS = 8;

/** Programs other than this agent that work under `root`, a real path: this user's with their folder, a file they have open or mapped, their program or the script it was given there; on Linux anyone's that can be read. */
export const programsAt = async (root: string): Promise<Program[]> => {
  const programs =
    process.platform === "linux"
      ? linuxPrograms(root)
      : darwinProgramsNow(root);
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
