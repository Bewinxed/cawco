/**
 * A process's loop, watched from a thread of its own (loop-watch.ts
 * `watchFromItsOwnThread`): what the loop's own watch cannot say, because
 * it runs on the loop it watches. The agent's, and the hub's.
 *
 * The loop's own tick says a stall once it has ended. Two never end and so
 * were never said: on 2026-10-25 build-box's agent stopped at 12:35 and at
 * 13:48, its last line an ordinary one, nothing more until it was killed 45
 * and 67 minutes later, its thread on the CPU throughout, SIGTERM unheard.
 * The host forbids ptrace (kernel.yama.ptrace_scope 1), so no stack of it
 * could be taken from outside.
 *
 * From here, each second, two things are read: the loop's beat, the time
 * its last tick wrote into memory both threads share, and its answer to a
 * byte this thread sends it over a loopback socket every
 * {@link ECHO_EVERY_MS}. A beat {@link SAY_MS} old is a loop held; a beat
 * that keeps time with no echo for as long is a loop that runs its timers
 * but takes in nothing (no socket, no file, no signal). Either is said at
 * {@link SAY_AT_S} and each minute after, while it lasts, with what the
 * process says of its main thread (Linux `/proc`: on the CPU, and how much
 * of it, or asleep in the kernel and where), the agent's phase, the work in
 * flight and the marked section entered last, as the loop last posted them,
 * and the process's memory. Its end is said once.
 *
 * Where the main thread sleeps names a kernel function, not what the agent
 * asked of it: build-box's holds of 2026-10-25 slept in `os_acquire_mutex`,
 * which is the NVIDIA driver's (`/proc/kallsyms`: `os_acquire_mutex
 * [nvidia]`), its system-memory pool's shrinker taken by a task in direct
 * reclaim, and "most of the stall is in no marked section". So each look
 * also reads the thread's system call (`/proc/<pid>/task/<tid>/syscall`,
 * which a process may read of itself: proc(5), "the number of the system
 * call being executed, followed by the values of the argument registers
 * … If the thread is blocked, but not in a system call, then the file
 * contains -1"), the file its first argument names when that is a
 * descriptor, and so "outside any system call" for a page fault. A hold
 * shorter than {@link SAY_MS} is said once it ends with what the looks
 * during it read, the work the loop started last (`doing`) among it: the
 * holds of 2026-11-18/19 on build-box's hub were all under 10 s, and said no
 * name while the name was in this thread's memory.
 *
 * A loop that never comes back ends its process, when the loop asked for
 * that (`LoopEnd`, the hub does): on 2026-11-04 build-box's hub sat 18
 * minutes at 100% CPU in a loop of microtasks, answering nothing and saying
 * nothing, until a person killed it. Held past its bound, this thread says
 * so with the work the loop started last (`doing`), keeps what it read in
 * the end's record for the next process to say, and kills the process
 * with SIGKILL: its supervisor starts it again (the hub's service restarts
 * it always: systemd's `Restart=always`, launchd's `KeepAlive`). SIGKILL,
 * since nothing the held thread would run can be waited for, and systemd
 * counts SIGTERM a clean end.
 *
 * The bound counts a hold's own time, never the machine's: what the main
 * thread ran of its own code, and the waits it asked for (a lock, a child),
 * as `/proc` accounts them between looks (`Spent`). The kernel's work on its
 * behalf, its wait for a CPU and its uninterruptible sleep are the
 * machine's, and are said but never counted. On 2026-12-10 buildpc's hub was
 * killed seven times in two hours while the machine ran out of memory (PSI
 * memory "full" near 88%): over a start under that, its main thread spent
 * 141 s in the kernel against 28 s in its own code, doing the kernel's
 * reclaim and page faults, and each kill bought a start of 5 to 11 minutes
 * under the same starvation. A loop that spins is ended as before: its time
 * is all its own. Off Linux, where nothing reads the thread, a hold's whole
 * length counts as its own.
 */

import { writeFileSync } from "node:fs";
import { readFile, readlink } from "node:fs/promises";
import { dirname } from "node:path";
import { makeFolderSync } from "./folders";
import {
  BEAT,
  CLOCK_TICKS,
  LEFT,
  type LoopEnd,
  type LoopEnded,
  readDoing,
  SECTION,
  threadStat,
  type WatchdogMessage,
} from "./loop-watch-shared";
import { ownPid, signal } from "./signal-wall";
import { unhandled } from "./unhandled";
import { type LoopOwner, loopWords } from "./words/loop";

declare const self: Worker;

/** How often the loop is looked at from here. */
const LOOK_MS = 1000;
/** How often a byte goes to the loop's echo. */
const ECHO_EVERY_MS = 5000;
/** A beat or an echo this late is a stall worth saying. Ours: ten of the loop's own late ticks. */
const SAY_MS = 10_000;
/** The last of {@link SAY_AT_S}, after which a stall is said every minute. */
const SAY_LAST_S = 60;
/** When, in seconds of a stall, it is said; then every minute. */
const SAY_AT_S = [10, 30, SAY_LAST_S];
/** A beat this old at a look is a hold this thread reads the main thread through; one that ends before {@link SAY_MS} is said with what it read. The loop's own watch's `LATE_MS`. */
const NOTE_MS = 1000;

/**
 * The system calls a held main thread is found in, by number, as
 * `/proc/<pid>/task/<tid>/syscall` gives it: x86-64's
 * (arch/x86/entry/syscalls/syscall_64.tbl) and arm64's
 * (include/uapi/asm-generic/unistd.h). Any other is said by its number.
 */
const SYSCALLS: Partial<Record<string, Record<number, string>>> = {
  x64: {
    0: "read",
    1: "write",
    3: "close",
    4: "stat",
    5: "fstat",
    6: "lstat",
    7: "poll",
    9: "mmap",
    10: "mprotect",
    11: "munmap",
    12: "brk",
    16: "ioctl",
    17: "pread64",
    18: "pwrite64",
    19: "readv",
    20: "writev",
    23: "select",
    28: "madvise",
    56: "clone",
    59: "execve",
    61: "wait4",
    62: "kill",
    72: "fcntl",
    73: "flock",
    74: "fsync",
    75: "fdatasync",
    76: "truncate",
    77: "ftruncate",
    82: "rename",
    87: "unlink",
    89: "readlink",
    202: "futex",
    217: "getdents64",
    230: "clock_nanosleep",
    232: "epoll_wait",
    257: "openat",
    262: "newfstatat",
    270: "pselect6",
    271: "ppoll",
    281: "epoll_pwait",
    285: "fallocate",
    332: "statx",
    435: "clone3",
    441: "epoll_pwait2",
  },
  arm64: {
    17: "getcwd",
    22: "epoll_pwait",
    25: "fcntl",
    29: "ioctl",
    32: "flock",
    35: "unlinkat",
    38: "renameat",
    45: "truncate",
    46: "ftruncate",
    47: "fallocate",
    56: "openat",
    57: "close",
    61: "getdents64",
    63: "read",
    64: "write",
    65: "readv",
    66: "writev",
    67: "pread64",
    68: "pwrite64",
    72: "pselect6",
    73: "ppoll",
    78: "readlinkat",
    79: "newfstatat",
    80: "fstat",
    82: "fsync",
    83: "fdatasync",
    98: "futex",
    115: "clock_nanosleep",
    129: "kill",
    214: "brk",
    215: "munmap",
    220: "clone",
    221: "execve",
    222: "mmap",
    226: "mprotect",
    233: "madvise",
    260: "wait4",
    291: "statx",
    435: "clone3",
    441: "epoll_pwait2",
  },
};

let shared: Float64Array | undefined;
/** The memory the loop names the work it started last in. */
let doingMemory: SharedArrayBuffer | undefined;
/** Whose loop: "agent", "hub". */
let who: LoopOwner = "agent";
/** When the loop is held past this, the process is ended ({@link endProcess}). */
let end: LoopEnd | undefined;
const sections = new Map<number, string>();
let phase = "starting";
let flying = "nothing counted";
/** When the byte the loop owes an echo for went (ms epoch); none owed between. */
let owed: number | undefined;

/** The main thread as the last look read it, for what it spent since. */
let lastRead: ThreadRead | undefined;
/** When the last look was, for the time a look that could not read the main thread spans. */
let lastLook: number | undefined;
/**
 * Where a hold's time went, as the looks during it found it ({@link Spent},
 * summed): the bound that ends the process counts its own share alone.
 * Where the main thread cannot be read (off Linux), the whole of each
 * look's span is put down as its own.
 */
let holding: Spent | undefined;

/** The system calls whose first argument is a descriptor (a file's, or a directory's for the `*at` ones), so its file is named. */
const FD_FIRST = new Set([
  "read",
  "write",
  "close",
  "fstat",
  "ioctl",
  "pread64",
  "pwrite64",
  "readv",
  "writev",
  "fcntl",
  "flock",
  "fsync",
  "fdatasync",
  "ftruncate",
  "getdents64",
  "fallocate",
  "epoll_wait",
  "epoll_pwait",
  "epoll_pwait2",
  "openat",
  "newfstatat",
  "statx",
  "unlinkat",
  "renameat",
  "readlinkat",
]);

/**
 * The system call the main thread is in, as `/proc` says it, with the file
 * its first argument names when that is one of this process's descriptors;
 * "outside any system call" when blocked in the kernel without one (a page
 * fault); empty while it runs, or when it cannot be read.
 */
const systemCall = async (task: string): Promise<string> => {
  const fields = (await readFile(`${task}/syscall`, "utf8").catch(() => ""))
    .trim()
    .split(" ");
  const [number] = fields;
  if (!number || number === "running") {
    return "";
  }
  if (number === "-1") {
    return loopWords.noSyscall();
  }
  const name = SYSCALLS[process.arch]?.[Number(number)] ?? `#${number}`;
  const first = Number(fields[1]);
  const fd =
    FD_FIRST.has(name) &&
    Number.isSafeInteger(first) &&
    first >= 0 &&
    first < 65_536
      ? await readlink(`/proc/self/fd/${first}`).catch(() => "")
      : "";
  return loopWords.inSyscall(name, fd ? `fd ${first}, ${fd}` : "");
};

/**
 * The main thread as one look read it from `/proc`: its state, its CPU time
 * in user mode and in the kernel (clock ticks), its time waiting for a CPU
 * (`schedstat`'s second field, ns: "time spent waiting on a runqueue",
 * sched-stats.rst), where it sleeps and in which system call, and when it
 * was read.
 */
interface ThreadRead {
  at: number;
  call: string;
  kernel: number;
  state: string;
  user: number;
  waitNs: number | undefined;
  where: string;
}

/**
 * Where the main thread's time between two looks went, in ms: running its
 * own code (`user`) or asleep in a wait it asked for (a lock, a child, a
 * read of a pipe), which are the process's own; the kernel's work on its
 * behalf (`kernel`: a page fault, memory reclaim), waiting for a CPU
 * (`waiting`), and asleep uninterruptibly (`blocked`: a disk's answer, a
 * page read in), which are the machine's. The time the thread was neither
 * on a CPU nor waiting for one is put down to the state the later look
 * found it in.
 */
interface Spent {
  asleep: number;
  blocked: number;
  kernel: number;
  user: number;
  waiting: number;
}

/** A process's own share of {@link Spent}: what it ran and the waits it asked for. */
const ownOf = (spent: Spent): number => spent.user + spent.asleep;

/** The machine's share of {@link Spent}: the kernel's work, the wait for a CPU, and uninterruptible sleep. */
const machineOf = (spent: Spent): number =>
  spent.kernel + spent.waiting + spent.blocked;

const TICK_MS = 1000 / CLOCK_TICKS;

/** What the main thread spent between `before` and `after`, each part at least 0. */
const spentBetween = (before: ThreadRead, after: ThreadRead): Spent => {
  const span = Math.max(0, after.at - before.at);
  const user = Math.max(0, (after.user - before.user) * TICK_MS);
  const kernel = Math.max(0, (after.kernel - before.kernel) * TICK_MS);
  const waiting =
    before.waitNs === undefined || after.waitNs === undefined
      ? 0
      : Math.max(0, (after.waitNs - before.waitNs) / 1e6);
  const off = Math.max(0, span - user - kernel - waiting);
  return after.state === "D"
    ? { asleep: 0, blocked: off, kernel, user, waiting }
    : { asleep: off, blocked: 0, kernel, user, waiting };
};

/** The main thread as `/proc` says it now; none off Linux, or when its `stat` cannot be read. */
const readThread = async (): Promise<ThreadRead | undefined> => {
  if (process.platform !== "linux") {
    return;
  }
  const task = `/proc/self/task/${process.pid}`;
  try {
    const [stat, schedstat, wchan, call] = await Promise.all([
      readFile(`${task}/stat`, "utf8"),
      readFile(`${task}/schedstat`, "utf8").catch(() => ""),
      readFile(`${task}/wchan`, "utf8").catch(() => ""),
      systemCall(task),
    ]);
    const at = Date.now();
    const { kernel, state, user } = threadStat(stat);
    const waitNs = Number(schedstat.trim().split(" ")[1]);
    const where = wchan.trim() && wchan.trim() !== "0" ? wchan.trim() : "";
    return {
      at,
      call,
      kernel,
      state,
      user,
      waitNs: Number.isFinite(waitNs) ? waitNs : undefined,
      where,
    };
  } catch {
    // Its `stat` unreadable: no reading this look.
  }
};

/** The main thread in words: its state, and its CPU since the last look as `spent` says it, when known. */
const threadWords = (read: ThreadRead, spent: Spent | undefined): string => {
  const span = spent
    ? spent.user + spent.kernel + spent.waiting + spent.blocked + spent.asleep
    : 0;
  const share =
    spent && span > 0
      ? {
          kernel: Math.round((spent.kernel / span) * 100),
          user: Math.round((spent.user / span) * 100),
        }
      : undefined;
  if (read.state === "R") {
    return loopWords.onCpu(share);
  }
  const asleep =
    read.state === "D"
      ? loopWords.uninterruptible(read.where)
      : loopWords.asleep(read.state, read.where, share);
  return read.call ? `${asleep}, ${read.call}` : asleep;
};

/** A PSI file's share of the last 10 s some task stalled (proc(5), `/proc/pressure`). */
const SOME_AVG10 = /^some avg10=([\d.]+)/mu;

/** The machine's pressure as Linux's PSI says it (`/proc/pressure/*`, "some avg10"); none where it is not kept. */
const pressure = async (): Promise<string> => {
  if (process.platform !== "linux") {
    return "";
  }
  const some = async (resource: string): Promise<number | undefined> => {
    const text = await readFile(`/proc/pressure/${resource}`, "utf8").catch(
      () => ""
    );
    const found = SOME_AVG10.exec(text)?.[1];
    return found === undefined ? undefined : Math.round(Number(found));
  };
  const [memoryShare, io, cpu] = await Promise.all([
    some("memory"),
    some("io"),
    some("cpu"),
  ]);
  return memoryShare === undefined || io === undefined || cpu === undefined
    ? ""
    : loopWords.pressure({ cpu, io, memory: memoryShare });
};

/** The process's resident memory and swap, as `/proc` says; empty off Linux. */
const memory = async (): Promise<string> => {
  if (process.platform !== "linux") {
    return "";
  }
  const status = await readFile("/proc/self/status", "utf8").catch(() => "");
  const kb = (key: string): number | undefined => {
    const found = new RegExp(`^${key}:\\s+(\\d+) kB`, "mu").exec(status)?.[1];
    return found === undefined ? undefined : Number(found);
  };
  const size = (value: number | undefined) => {
    if (value === undefined) {
      return "?";
    }
    return value >= 1024 * 1024
      ? `${(value / 1024 / 1024).toFixed(1)} GB`
      : `${Math.round(value / 1024)} MB`;
  };
  return `resident ${size(kb("VmRSS"))}, swapped ${size(kb("VmSwap"))}`;
};

/** The marked section entered last, and whether it was left. */
const lastSection = (): string => {
  if (!shared || shared[SECTION] === -1) {
    return "no marked section entered yet";
  }
  const name = sections.get(shared[SECTION]) ?? "an unnamed section";
  return loopWords.lastSection(name, shared[LEFT] === 1);
};

/** One stall, as it is said: which kind, since when, and how far its saying has got. */
let stall: { kind: "held" | "deaf"; since: number; said: number } | undefined;

/** Where a hold's time went, in words, when the main thread was read during it. */
const holdingWords = (): string =>
  holding && lastRead
    ? loopWords.heldSplit({
        blocked: holding.blocked,
        kernel: holding.kernel,
        own: ownOf(holding),
        waiting: holding.waiting,
      })
    : "";

const say = async (kind: "held" | "deaf", ms: number): Promise<void> => {
  const what =
    kind === "held"
      ? loopWords.heldNow(who, Math.round(ms / 1000))
      : loopWords.deafNow(who, Math.round(ms / 1000));
  const held = kind === "held";
  const parts = [
    held ? holdingWords() : "",
    held && end && holding && ownOf(holding) < end.afterMs
      ? loopWords.endsAtOwn(who, Math.round(end.afterMs / 1000))
      : "",
    thread,
    ...(doingMemory && readDoing(doingMemory)
      ? [loopWords.doing(readDoing(doingMemory))]
      : []),
    `phase: ${phase}`,
    `in flight: ${flying}`,
    lastSection(),
    await memory(),
    held && holding && machineOf(holding) > 0 ? await pressure() : "",
  ].filter(Boolean);
  console.warn(`[loop] ${what}; ${parts.join("; ")}`);
};

/** The main thread as the last look read it, in words: its CPU share spans the time since the look before. */
let thread = "";
/**
 * A hold under way that has not been said: when it began, and what each
 * look during it read of the main thread and of the work the loop started
 * last (`doing`).
 */
let noted:
  | { doing: Map<string, number>; seen: Map<string, number>; since: number }
  | undefined;

/** Each reading, with how many of the looks found it, most found first. */
const counts = (read: Map<string, number>): string => {
  const looks = [...read.values()].reduce((sum, n) => sum + n, 0);
  return [...read]
    .sort((a, b) => b[1] - a[1])
    .map(([what, n]) => `${what} (${n} of ${looks})`)
    .join("; ");
};

/** A look during a hold begun at `since`: what it read of the main thread and the loop's work, counted. */
const note = (since: number): void => {
  noted ??= { doing: new Map(), seen: new Map(), since };
  if (thread) {
    noted.seen.set(thread, (noted.seen.get(thread) ?? 0) + 1);
  }
  const named = doingMemory ? readDoing(doingMemory) : "";
  if (named) {
    noted.doing.set(named, (noted.doing.get(named) ?? 0) + 1);
  }
};

/** A hold that ended before it was said, said once with what the looks during it read. */
const sayNoted = (now: number): void => {
  if (!noted) {
    return;
  }
  if (noted.seen.size === 0 && noted.doing.size === 0) {
    noted = undefined;
    return;
  }
  const parts = [
    counts(noted.seen),
    noted.doing.size > 0 ? loopWords.doingSeen(counts(noted.doing)) : "",
  ].filter(Boolean);
  console.warn(
    `${loopWords.heldSeen(who, Math.round((now - noted.since) / 1000))}: ${parts.join("; ")}`
  );
  noted = undefined;
};

/**
 * One look: the main thread read, what it spent since the look before
 * counted toward a hold under way, and the hold or the deaf loop said, or
 * the process ended once a hold's own share reaches its bound.
 */
const look = async (): Promise<void> => {
  if (!shared) {
    return;
  }
  const read = await readThread();
  const spent = read && lastRead ? spentBetween(lastRead, read) : undefined;
  thread = read ? threadWords(read, spent) : "";
  lastRead = read;
  const now = Date.now();
  const span = lastLook === undefined ? 0 : now - lastLook;
  lastLook = now;
  const held = now - shared[BEAT];
  const deaf = owed === undefined ? 0 : now - owed;
  count(held, spent, span);
  let kind: "held" | "deaf" | undefined;
  if (held >= SAY_MS) {
    kind = "held";
  } else if (deaf >= SAY_MS) {
    kind = "deaf";
  }
  if (held >= NOTE_MS && !kind) {
    note(now - held);
  } else if (held < NOTE_MS) {
    sayNoted(now);
  }
  if (!kind) {
    if (stall && stall.said > 0) {
      console.warn(
        loopWords.answersAgain(who, Math.round((now - stall.since) / 1000))
      );
    }
    stall = undefined;
    return;
  }
  // Said while it lasts from here on: not again once it ends.
  noted = undefined;
  if (kind === "held" && end && holding && ownOf(holding) >= end.afterMs) {
    const bound = end;
    end = undefined;
    await endProcess(bound, held);
    return;
  }
  await sayStall(kind, kind === "held" ? held : deaf, now);
};

/**
 * What the main thread spent since the look before, counted toward a hold
 * under way (a beat {@link NOTE_MS} old), or the count let go once the loop
 * beats again. A look that could not read the thread counts its whole
 * `span` as the process's own.
 */
const count = (held: number, spent: Spent | undefined, span: number): void => {
  if (held < NOTE_MS) {
    holding = undefined;
    return;
  }
  const counted = spent ?? {
    asleep: span,
    blocked: 0,
    kernel: 0,
    user: 0,
    waiting: 0,
  };
  holding = {
    asleep: (holding?.asleep ?? 0) + counted.asleep,
    blocked: (holding?.blocked ?? 0) + counted.blocked,
    kernel: (holding?.kernel ?? 0) + counted.kernel,
    user: (holding?.user ?? 0) + counted.user,
    waiting: (holding?.waiting ?? 0) + counted.waiting,
  };
};

/** A stall of `kind`, `ms` long at `now`: said at {@link SAY_AT_S}, then every minute. */
const sayStall = async (
  kind: "held" | "deaf",
  ms: number,
  now: number
): Promise<void> => {
  if (stall?.kind !== kind) {
    stall = { kind, since: now - ms, said: 0 };
  }
  const due =
    SAY_AT_S[stall.said] ??
    SAY_LAST_S + 60 * (stall.said - SAY_AT_S.length + 1);
  if (ms >= due * 1000) {
    stall.said += 1;
    await say(kind, ms);
  }
};

/** Looks every {@link LOOK_MS}, one at a time: the next is timed from the end of the last, however long a starved look took. */
const lookOn = (): void => {
  look()
    .catch(() => undefined)
    .finally(() => {
      setTimeout(lookOn, LOOK_MS);
    });
};

/**
 * The loop held past its bound: said, its reading kept in `end.record` for
 * the next process ({@link LoopEnded}), and the process killed. Each step
 * synchronous on this thread, so nothing waits on the held one.
 */
const endProcess = async (bound: LoopEnd, held: number): Promise<void> => {
  const kept: LoopEnded = {
    at: Date.now(),
    doing: doingMemory ? readDoing(doingMemory) : "",
    heldMs: held,
    memory: await memory(),
    pid: process.pid,
    thread: [holdingWords(), thread].filter(Boolean).join("; "),
    who,
  };
  await say("held", held);
  try {
    makeFolderSync(dirname(bound.record));
    writeFileSync(bound.record, `${JSON.stringify(kept)}\n`);
  } catch (error) {
    console.warn(
      `[loop] what the watch read could not be kept at ${bound.record}: ${error instanceof Error ? error.message : String(error)}`
    );
  }
  console.warn(
    loopWords.ending(
      who,
      Math.round(held / 1000),
      Math.round((holding ? ownOf(holding) : held) / 1000)
    )
  );
  signal(ownPid(), "SIGKILL");
};

/** Sends the loop's echo a byte every {@link ECHO_EVERY_MS}, one owed at a time. */
const echo = async (port: number): Promise<void> => {
  const socket = await Bun.connect({
    hostname: "127.0.0.1",
    port,
    socket: {
      data() {
        owed = undefined;
      },
      close() {
        owed = undefined;
      },
    },
  });
  setInterval(() => {
    if (owed === undefined) {
      owed = Date.now();
      socket.write("·");
    }
  }, ECHO_EVERY_MS);
};

self.onmessage = (event: MessageEvent<WatchdogMessage>) => {
  const message = event.data;
  switch (message.kind) {
    case "start":
      shared = new Float64Array(message.beat);
      doingMemory = message.doing;
      ({ who, end } = message);
      echo(message.port).catch((error: unknown) =>
        console.warn(
          `[loop] the loop's watch from its own thread reads only the loop's beat: its echo did not connect (${error instanceof Error ? error.message : String(error)})`
        )
      );
      lookOn();
      return;
    case "section":
      sections.set(message.id, message.name);
      return;
    case "state":
      ({ phase, flying } = message);
      return;
    default:
      unhandled("message", message);
  }
};
