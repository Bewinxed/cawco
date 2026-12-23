/**
 * What else on this machine uses a folder: the disks mounted in it and the
 * programs that work in it. Asked before a folder is copied away or removed
 * (folder-move.ts, own-folders.ts). A read that fails throws: it is never
 * answered as nothing found.
 */
import { readdirSync, readFileSync, readlinkSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import { errnoCode } from "@cawco/core/absent";
import { runCaptured } from "@cawco/core/run-captured";
import { GIT_LOCALE } from "@cawco/core/safe-git";
import { hostEnvironment } from "@cawco/core/session-env";
import { within } from "./remove-folder";
import { errorText, warn } from "./session-log";

/** A line of macOS's `mount`: where each disk is mounted. */
const MOUNTED_ON = / on (.+) \(/u;
/** A byte as `/proc/<pid>/mountinfo` spells it in a path. */
const OCTAL = /\\([0-7]{3})/gu;
/** A process's entry in `/proc`. */
const PID = /^\d+$/u;

/** `argv` run to its end in the C locale, its stdout; `exits` are the statuses it answers by. */
const said = async (
  argv: readonly string[],
  exits: readonly number[]
): Promise<string> => {
  const ran = await runCaptured(argv, {
    env: { ...hostEnvironment(), ...GIT_LOCALE },
  });
  if (!exits.includes(ran.code)) {
    throw new Error(
      `${argv[0]} failed: ${ran.stderr.trim() || `exit ${ran.code}`}`
    );
  }
  return ran.stdout;
};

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
  return (await said(["mount"], [0]))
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

/**
 * {@link worksIn}, with an answer for a process that can't be read. One on
 * its way out answers what no list of errors covers (its `mountinfo` EINVAL,
 * once it let go of its mounts: fs/proc_namespace.c `mounts_open_common`),
 * so it is looked at again: ended, it works nowhere; still there and still
 * unreadable, it counts as working in `root`, as anything unknown does.
 */
const worksInNow = async (
  pid: string,
  root: string,
  spaces: Map<string, Mounted[]>
): Promise<boolean> => {
  for (let look = 1; look <= LOOKS; look += 1) {
    try {
      return worksIn(pid, root, spaces);
    } catch (error) {
      if (hasEnded(pid)) {
        return false;
      }
      if (look === LOOKS) {
        warn(
          `[folder-use] process ${pid} can't be read, so it counts as working in ${root}: ${errorText(error)}`
        );
      }
    }
    await Bun.sleep(LOOK_MS);
  }
  return true;
};

/** {@link programsAt} on macOS, off `lsof -F` (lsof(8), "OUTPUT FOR OTHER PROGRAMS": a `p` line a process, its `c` name, an `n` line each file). It exits 1 when any file of any process could not be read, which its others still were. */
const programsByLsof = async (root: string): Promise<Program[]> => {
  const uid = String(process.getuid?.());
  const listed = await said(
    ["lsof", "-w", "-n", "-P", "-u", uid, "-F", "pcn"],
    [0, 1]
  );
  const found = new Map<string, Program>();
  let pid = "";
  let name = "";
  for (const line of listed.split("\n")) {
    const value = line.slice(1);
    if (line.startsWith("p")) {
      pid = value;
    } else if (line.startsWith("c")) {
      name = value;
    } else if (
      line.startsWith("n/") &&
      pid !== String(process.pid) &&
      within(value, root)
    ) {
      found.set(pid, { name, pid: Number(pid) });
    }
  }
  return [...found.values()];
};

/** Programs other than this agent that work under `root`, a real path, this user's with their folder, an open file or their program there, and on Linux anyone's given a script there. */
export const programsAt = async (root: string): Promise<Program[]> => {
  if (process.platform !== "linux") {
    return await programsByLsof(root);
  }
  const own = String(process.pid);
  const spaces = new Map<string, Mounted[]>();
  const found: Program[] = [];
  for (const pid of readdirSync("/proc")) {
    if (PID.test(pid) && pid !== own && (await worksInNow(pid, root, spaces))) {
      const name = readOr(
        () => readFileSync(`/proc/${pid}/comm`, "utf8").trim(),
        "a program"
      );
      found.push({ name, pid: Number(pid) });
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
