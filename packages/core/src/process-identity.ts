/**
 * THE PROCESS READER: who a process is, beyond its number, and what the
 * machine runs. A process id is reused, so a record that names one is only
 * as good as the start time it was written with. A marker naming a process
 * counts as live only if that process is still running, was started when the
 * marker says, and the machine has not rebooted since.
 *
 * Everything is read from the kernel itself, with no spawn: `/proc` on
 * Linux; libproc and `sysctl` on macOS, where setuid `/bin/ps` is refused
 * inside a sandbox (its spawn fails with EPERM). Each reading gives the values
 * `ps` printed for it, formatted as `ps` printed them, so every record and
 * marker written from `ps` before still matches. Nothing here waits on
 * another process: a synchronous spawn under Bun waits on a private event
 * loop whose handle swap misplaces polls of the process's own loop
 * (oven-sh/bun#34069, fix open as oven-sh/bun#40078), and the session keeper
 * sat wedged on one for 35 minutes.
 */

import { dlopen, FFIType, read as readMemory } from "bun:ffi";
import { readFileSync } from "node:fs";
import { readdir, readFile, readlink } from "node:fs/promises";
import { z } from "zod";
import { unlessGone } from "./absent";
import { hostEnvironment } from "./session-env";

// ── macOS: libSystem ─────────────────────────────────────────────────────

/**
 * `struct kinfo_proc` (<sys/sysctl.h>, <sys/proc.h>), what
 * `sysctl(CTL_KERN, KERN_PROC, …)` answers and `ps` reads, for any user's
 * process: 648 bytes on 64-bit, `kp_proc` (`struct extern_proc`, 296 bytes)
 * then `kp_eproc`. Checked field by field against `proc_pidinfo`'s
 * `proc_bsdinfo` for every process of a user.
 */
const KINFO_SIZE = 648;
const KINFO = {
  /** `p_un.__p_starttime.tv_sec`. */
  startSeconds: 0,
  /** `p_flag`, the `P_*` flags. */
  flag: 32,
  stat: 36,
  pid: 40,
  /** `p_nice`, a signed char. */
  nice: 242,
  /** `p_comm`: `MAXCOMLEN + 1` bytes, NUL-ended; `ps` shows up to 16 characters of it. */
  comm: 243,
  commSize: 17,
  /** `kp_eproc.e_ucred.cr_uid`, the user it acts as: past `kp_proc`, two pointers, `struct _pcred` (104 bytes) and `cr_ref`. */
  uid: 420,
  /** `kp_eproc.e_ppid`, `e_pgid`, `e_tpgid` and `e_flag`. */
  ppid: 560,
  pgid: 564,
  tpgid: 576,
  eFlag: 612,
} as const;
/** `p_flag` bits `ps`'s `state()` reads (<sys/proc.h>); `P_NOSWAP` and `P_PHYSIO` are 0 there. */
const P_CONTROLT = 0x2;
const P_PPWAIT = 0x10;
const P_SYSTEM = 0x2_00;
const P_TRACED = 0x8_00;
const P_WEXIT = 0x20_00;
/** A thread of it has a working directory of its own (`pthread_chdir_np`). */
const P_THCWD = 0x1_00_00_00;
/** `e_flag`'s session leader bit (<sys/sysctl.h>). */
const EPROC_SLEADER = 0x2;
/** `KERN_PROC` and its `KERN_PROC_ALL` and `KERN_PROC_PID` (<sys/sysctl.h>). */
const KERN_PROC = 14;
const KERN_PROC_ALL = 0;
const KERN_PROC_PID = 1;
/** `proc_pidinfo`'s `PROC_PIDTASKINFO` and its `struct proc_taskinfo` (<sys/proc_info.h>), 96 bytes. */
const PROC_PIDTASKINFO = 4;
const TASKINFO_SIZE = 96;
/**
 * `proc_pid_rusage`'s `RUSAGE_INFO_V0` (<libproc.h>: "Returns 0 on success")
 * and its `struct rusage_info_v0` (xnu bsd/sys/resource.h): `ri_uuid[16]`
 * then ten `uint64_t`, 96 bytes.
 */
const RUSAGE_INFO_V0 = 0;
const RUSAGE_SIZE = 96;
/** `ri_phys_footprint`, in bytes: after the uuid and seven counters (`ri_user_time` … `ri_resident_size`), 16 + 7 × 8. */
const RUSAGE_FOOTPRINT = 72;
/** `RUSAGE_INFO_V1`: V0's fields, then what its ended children used (`ri_child_user_time`, `ri_child_system_time`), in Mach ticks as its own is (<sys/resource.h>). */
const RUSAGE_INFO_V1 = 1;
const RUSAGE_V1_SIZE = 144;
const RUSAGE_CHILD_USER = 96;
const RUSAGE_CHILD_SYSTEM = 104;
/** `pti_total_user` and `pti_total_system`, in Mach absolute time units. */
const TASKINFO_USER = 16;
const TASKINFO_SYSTEM = 24;
/** `CTL_KERN`, its `KERN_ARGMAX` and `KERN_PROCARGS2` (<sys/sysctl.h>). */
const CTL_KERN = 1;
const KERN_ARGMAX = 8;
const KERN_PROCARGS2 = 49;
/** `p_stat` (<sys/proc.h>): SSTOP is stopped, SZOMB a zombie; any other is read off its threads. */
const SSTOP = 4;
const SZOMB = 5;
/** `PROC_PIDLISTTHREADS`, `PROC_PIDTHREADINFO` and `struct proc_threadinfo` (112 bytes): `pth_run_state` and `pth_sleep_time`. */
const PROC_PIDLISTTHREADS = 6;
const PROC_PIDTHREADINFO = 5;
const THREADINFO_SIZE = 112;
const THREADINFO_RUN_STATE = 24;
const THREADINFO_SLEEP_TIME = 32;
/** `TH_STATE_*` (<mach/thread_info.h>). */
const TH_RUNNING = 1;
const TH_STOPPED = 2;
const TH_WAITING = 3;
const TH_UNINTERRUPTIBLE = 4;
const TH_HALTED = 5;
/**
 * `ps`'s state letters (adv_cmds ps/tasks.c `mach_state_table`), indexed by
 * `mach_state_order`: the process takes its most active thread's.
 */
const MACH_STATE_TABLE = " RUSITH?";
/** `mach_state_order`'s worst, and what a process whose threads cannot be read shows. */
// @limit external: macOS ps's mach_state_order tops out at 7, an index into its 8-letter mach_state_table (adv_cmds ps/tasks.c)
const STATE_MAX = 7;
/** A thread waiting longer than this many seconds is idle (I), not sleeping (S) (`sleep_time > 20`). */
const MAXSLP = 20;
/** Thread handles asked for at first; a process with more is read again with room for twice as many. */
const THREADS_ROOM = 256;

/**
 * What `proc_pidinfo`, `proc_pidfdinfo` and `proc_pidfileportinfo`
 * (<libproc.h>) are asked for the files a process holds, and the structs they
 * fill (xnu bsd/sys/proc_info.h), each field at its natural alignment. Every
 * one that names a file ends in a `struct vnode_info_path`: `vip_vi`, 152
 * bytes (`struct vinfo_stat`, 136, whose first fields are `vst_dev`,
 * `vst_mode` and `vst_nlink`; `vi_type`, `vi_pad` and `vi_fsid`), then
 * `vip_path`, `MAXPATHLEN` bytes (<sys/param.h>: `PATH_MAX`, 1024).
 */
const VNODE_LINKS = 6;
const VNODE_PATH = 152;
const VNODE_SIZE = VNODE_PATH + 1024;
/** `PROC_PIDLISTFDS`: a `struct proc_fdinfo` each, `proc_fd` and `proc_fdtype`, 8 bytes. `PROC_PIDLISTFILEPORTS` answers the same of the files it holds by a Mach port. */
const PROC_PIDLISTFDS = 1;
const PROC_PIDLISTFILEPORTS = 14;
const FDINFO_SIZE = 8;
/** `PROX_FDTYPE_VNODE`: the descriptor is of a file. */
const FD_IS_FILE = 1;
/** `PROC_PIDFDVNODEPATHINFO`, and `PROC_PIDFILEPORTVNODEPATHINFO` for a port: `struct vnode_fdinfowithpath`, a `struct proc_fileinfo` (24 bytes) before the file. */
const PROC_PIDFDVNODEPATHINFO = 2;
const FILEINFO_SIZE = 24;
/** `PROC_PIDVNODEPATHINFO`: `struct proc_vnodepathinfo`, its working directory, then its root. */
const PROC_PIDVNODEPATHINFO = 9;
/** `PROC_PIDTHREADPATHINFO`: `struct proc_threadwithpathinfo`, a `struct proc_threadinfo` before the thread's own working directory. */
const PROC_PIDTHREADPATHINFO = 10;
/**
 * `PROC_PIDREGIONPATHINFO2` (xnu bsd/sys/proc_info_private.h), as Apple's
 * lsof asks (lsof dialects/darwin/libproc/dproc.c `process_text`): the first
 * region at or past an address that maps a file, in a `struct
 * proc_regionwithpathinfo`, a `struct proc_regioninfo` (96 bytes, `pri_address`
 * and `pri_size` its last two fields) before the file.
 */
const PROC_PIDREGIONPATHINFO2 = 22;
const REGION_ADDRESS = 80;
const REGION_SIZE = 88;
const REGIONINFO_SIZE = 96;
/** `errno` (xnu bsd/sys/errno.h) for a process that is no more. */
const ESRCH = 3;
/**
 * What those calls answer for a file that is not (or no longer) there, or
 * that this process may not look at: ENOENT, ESRCH, EBADF, EINVAL (the last
 * region passed, a port gone) and ENOTSUP; EPERM and EACCES.
 */
const NOT_SHOWN: ReadonlySet<number> = new Set([1, 2, ESRCH, 9, 13, 22, 45]);

const openLibSystem = () =>
  dlopen("/usr/lib/libSystem.B.dylib", {
    proc_pidinfo: {
      args: [FFIType.i32, FFIType.i32, FFIType.u64, FFIType.ptr, FFIType.i32],
      returns: FFIType.i32,
    },
    proc_pidfdinfo: {
      args: [FFIType.i32, FFIType.i32, FFIType.i32, FFIType.ptr, FFIType.i32],
      returns: FFIType.i32,
    },
    proc_pidfileportinfo: {
      args: [FFIType.i32, FFIType.u32, FFIType.i32, FFIType.ptr, FFIType.i32],
      returns: FFIType.i32,
    },
    __error: { args: [], returns: FFIType.ptr },
    proc_pid_rusage: {
      args: [FFIType.i32, FFIType.i32, FFIType.ptr],
      returns: FFIType.i32,
    },
    sysctl: {
      args: [
        FFIType.ptr,
        FFIType.u32,
        FFIType.ptr,
        FFIType.ptr,
        FFIType.ptr,
        FFIType.u64,
      ],
      returns: FFIType.i32,
    },
    mach_timebase_info: {
      args: [FFIType.ptr],
      returns: FFIType.i32,
    },
    dlsym: { args: [FFIType.u64, FFIType.ptr], returns: FFIType.ptr },
  });
let libSystem: ReturnType<typeof openLibSystem> | undefined;
const lib = (): ReturnType<typeof openLibSystem> => {
  libSystem ??= openLibSystem();
  return libSystem;
};

/**
 * `sandbox_check(pid_t, const char *operation, enum sandbox_filter_type,
 * ...)`, Seatbelt's own question about any process's profile, exported by
 * libsystem_sandbox and declared outside the public SDK by those who call it
 * (WebKit's SandboxSPI.h: "int sandbox_check(pid_t, const char *operation,
 * enum sandbox_filter_type, ...);"). Variadic: Apple's arm64 ABI passes each
 * variadic argument "to the appropriate number of 8-byte stack slots"
 * (developer.apple.com, Writing ARM64 code for Apple platforms), so the
 * name goes ninth, after five unused registers (x3–x7); x86-64 passes it in
 * the fourth register. Measured on the Mac (arm64, 2026-10-20): every
 * answer as each profile wrote it.
 */
const openStackSlotCheck = () =>
  dlopen("/usr/lib/libSystem.B.dylib", {
    sandbox_check: {
      args: [
        FFIType.i32,
        FFIType.ptr,
        FFIType.i32,
        FFIType.u64,
        FFIType.u64,
        FFIType.u64,
        FFIType.u64,
        FFIType.u64,
        FFIType.ptr,
      ],
      returns: FFIType.i32,
    },
  });
const openRegisterCheck = () =>
  dlopen("/usr/lib/libSystem.B.dylib", {
    sandbox_check: {
      args: [FFIType.i32, FFIType.ptr, FFIType.i32, FFIType.ptr],
      returns: FFIType.i32,
    },
  });
let stackSlotCheck: ReturnType<typeof openStackSlotCheck> | undefined;
let registerCheck: ReturnType<typeof openRegisterCheck> | undefined;

/** `sandbox_check(pid, operation, type, name)`, the name passed as this machine's ABI passes a variadic argument. */
const sandboxCheck = (
  pid: number,
  operation: Uint8Array,
  type: number,
  name: Uint8Array
): number => {
  if (process.arch === "arm64") {
    stackSlotCheck ??= openStackSlotCheck();
    return stackSlotCheck.symbols.sandbox_check(
      pid,
      operation,
      type,
      0,
      0,
      0,
      0,
      0,
      name
    );
  }
  registerCheck ??= openRegisterCheck();
  return registerCheck.symbols.sandbox_check(pid, operation, type, name);
};

/** `dlsym`'s `RTLD_DEFAULT` (<dlfcn.h>: `((void *) -2)`): every image loaded. */
const RTLD_DEFAULT = BigInt.asUintN(64, -2n);
/** The operation asked of, NUL-ended, and the filter its rules name (WebKit SandboxSPI.h's `enum sandbox_filter_type`: `SANDBOX_FILTER_GLOBAL_NAME = 2`). */
const LOOK_UP = Buffer.from("mach-lookup\0");
const GLOBAL_NAME = 2;
/** `sandbox_check`'s answers: the operation allowed, or denied. */
const SANDBOX_ALLOWS = 0;
const SANDBOX_DENIES = 1;

/**
 * `SANDBOX_CHECK_NO_REPORT`, OR'd into the filter type so a denied check is
 * never logged as a violation: an exported constant, not a macro
 * (SandboxSPI.h: "extern const enum sandbox_filter_type
 * SANDBOX_CHECK_NO_REPORT;"), read where libsystem_sandbox keeps it
 * (0x40000000 on the Mac).
 */
let noReport: number | undefined;

/**
 * macOS: whether process `pid`'s Seatbelt profile lets it look up the Mach
 * service `name` (`mach-lookup`), as the kernel judges it now, whatever the
 * process's environment, parent, session or binary: the profile is the one
 * its sandbox was made with, which every process it forks and execs inherits
 * and none can leave or replace ("sandbox_apply: Operation not permitted"
 * inside one, measured). An unsandboxed process is let do anything.
 * Undefined when there is no such process. Asking needs no privilege: the
 * Mac answered for every process, another user's included.
 */
export const seatbeltLetsLookUp = (
  pid: number,
  name: string
): boolean | undefined => {
  if (noReport === undefined) {
    const at = lib().symbols.dlsym(
      RTLD_DEFAULT,
      Buffer.from("SANDBOX_CHECK_NO_REPORT\0")
    );
    if (!at) {
      throw new Error(
        "libsystem_sandbox exports no SANDBOX_CHECK_NO_REPORT, so no process's Seatbelt profile can be asked"
      );
    }
    noReport = readMemory.u32(at, 0);
  }
  const answer = sandboxCheck(
    pid,
    LOOK_UP,
    // Its one bit lies apart from every filter type's, so the sum is their OR.
    GLOBAL_NAME + noReport,
    Buffer.from(`${name}\0`)
  );
  if (answer === SANDBOX_ALLOWS) {
    return true;
  }
  return answer === SANDBOX_DENIES ? false : undefined;
};

const decoder = new TextDecoder();

/** One process as `kinfo_proc` gives it: what `ps` lists. */
interface Kinfo {
  comm: string;
  eFlag: number;
  flag: number;
  nice: number;
  pgid: number;
  pid: number;
  ppid: number;
  startSeconds: number;
  stat: number;
  tpgid: number;
  uid: number;
}

const kinfoAt = (bytes: Uint8Array, at: number): Kinfo => {
  const view = new DataView(bytes.buffer, bytes.byteOffset + at, KINFO_SIZE);
  const comm = bytes.subarray(
    at + KINFO.comm,
    at + KINFO.comm + KINFO.commSize
  );
  const end = comm.indexOf(0);
  return {
    startSeconds: Number(view.getBigInt64(KINFO.startSeconds, true)),
    flag: view.getUint32(KINFO.flag, true),
    stat: view.getUint8(KINFO.stat),
    pid: view.getInt32(KINFO.pid, true),
    nice: view.getInt8(KINFO.nice),
    comm: decoder.decode(end < 0 ? comm : comm.subarray(0, end)),
    uid: view.getUint32(KINFO.uid, true),
    ppid: view.getInt32(KINFO.ppid, true),
    pgid: view.getInt32(KINFO.pgid, true),
    tpgid: view.getInt32(KINFO.tpgid, true),
    eFlag: view.getUint32(KINFO.eFlag, true),
  };
};

/** The entries a `kinfo_proc` read came back with, refused when they are not whole entries of the size this reader knows. */
const kinfos = (bytes: Uint8Array): Kinfo[] => {
  if (bytes.byteLength % KINFO_SIZE !== 0) {
    throw new Error(
      `kinfo_proc read came back ${bytes.byteLength} bytes, not whole ${KINFO_SIZE}-byte entries`
    );
  }
  const found: Kinfo[] = [];
  for (let at = 0; at < bytes.byteLength; at += KINFO_SIZE) {
    found.push(kinfoAt(bytes, at));
  }
  return found;
};

/**
 * Every process on the machine, any user's, zombies included, as `ps -A`
 * reads them: `sysctl(CTL_KERN, KERN_PROC, KERN_PROC_ALL)`. Its size is
 * asked first, and the table can grow before the read: a read refused for
 * want of room is made again into one twice the size.
 */
const darwinKinfos = (): Kinfo[] => {
  const mib = [CTL_KERN, KERN_PROC, KERN_PROC_ALL];
  let entries = Math.ceil((sysctlSize(mib) * 1.25) / KINFO_SIZE);
  for (let tries = 0; tries < KINFO_TRIES; tries += 1) {
    const bytes = sysctl(mib, new Uint8Array(entries * KINFO_SIZE));
    if (bytes) {
      return kinfos(bytes);
    }
    entries *= 2;
  }
  throw new Error(
    `sysctl kern.proc.all refused ${KINFO_TRIES} reads, the last with room for ${entries / 2} processes`
  );
};
/** Reads of the whole table before it is said to have failed: each has twice the room of the one before. */
const KINFO_TRIES = 6;

/** One process's `kinfo_proc`, or undefined when there is no such process. */
const darwinKinfo = (pid: number): Kinfo | undefined => {
  const bytes = sysctl(
    [CTL_KERN, KERN_PROC, KERN_PROC_PID, pid],
    new Uint8Array(KINFO_SIZE)
  );
  // A pid nobody has answers with no entry at all.
  return bytes && bytes.byteLength > 0 ? kinfos(bytes)[0] : undefined;
};

/** macOS: the second the process started, from the kernel. */
const darwinStartSeconds = (pid: number): number | undefined =>
  darwinKinfo(pid)?.startSeconds;

let nanosPerTick: number | undefined;
/** Mach absolute time units in nanoseconds (`mach_timebase_info`: 125/3 on Apple silicon, 1 on Intel). */
const machNanos = (): number => {
  if (nanosPerTick === undefined) {
    const base = new Uint32Array(2);
    lib().symbols.mach_timebase_info(base);
    nanosPerTick = (base[0] ?? 1) / (base[1] ?? 1);
  }
  return nanosPerTick;
};

/**
 * macOS: the CPU time a process has used, user and system, in whole
 * microseconds (`ps` sums the task's `time_value_t`s, seconds and
 * microseconds); undefined when the kernel will not say (another user's).
 */
const darwinCpuMicroseconds = (pid: number): number | undefined => {
  const info = new Uint8Array(TASKINFO_SIZE);
  const filled = lib().symbols.proc_pidinfo(
    pid,
    PROC_PIDTASKINFO,
    0,
    info,
    TASKINFO_SIZE
  );
  if (filled !== TASKINFO_SIZE) {
    return;
  }
  const view = new DataView(info.buffer);
  const ticks =
    Number(view.getBigUint64(TASKINFO_USER, true)) +
    Number(view.getBigUint64(TASKINFO_SYSTEM, true));
  return Math.floor((ticks * machNanos()) / 1000);
};

/** macOS: the CPU time `pid`'s ended children used, and theirs, in microseconds; undefined when the kernel will not say. */
const darwinEndedMicroseconds = (pid: number): number | undefined => {
  const usage = new Uint8Array(RUSAGE_V1_SIZE);
  if (lib().symbols.proc_pid_rusage(pid, RUSAGE_INFO_V1, usage) !== 0) {
    return;
  }
  const view = new DataView(usage.buffer);
  const ticks =
    Number(view.getBigUint64(RUSAGE_CHILD_USER, true)) +
    Number(view.getBigUint64(RUSAGE_CHILD_SYSTEM, true));
  return Math.floor((ticks * machNanos()) / 1000);
};

/**
 * macOS: a live process's state letter as `ps` gives it, from its threads
 * (`p_stat` says SRUN for nearly every live process): R when one runs, else
 * U when one waits uninterruptibly, else S when one has slept no longer than
 * {@link MAXSLP} seconds and I when all have, else T when stopped. `?` when
 * its threads cannot be read (another user's, without privileges).
 */
const darwinThreadHandles = (pid: number): BigUint64Array => {
  // A buffer filled to the brim may hold only some of the threads.
  for (let room = THREADS_ROOM; ; room *= 2) {
    const handles = new BigUint64Array(room);
    const filled = lib().symbols.proc_pidinfo(
      pid,
      PROC_PIDLISTTHREADS,
      0,
      handles,
      handles.byteLength
    );
    if (filled < handles.byteLength) {
      return handles.subarray(0, Math.max(0, filled) / 8);
    }
  }
};

/** adv_cmds ps/tasks.c `mach_state_order`. */
const machStateOrder = (run: number, slept: number): number => {
  switch (run) {
    case TH_RUNNING:
      return 1;
    case TH_UNINTERRUPTIBLE:
      return 2;
    case TH_WAITING:
      return slept > MAXSLP ? 4 : 3;
    case TH_STOPPED:
      return 5;
    case TH_HALTED:
      return 6;
    default:
      return STATE_MAX;
  }
};

/**
 * macOS: a live process's state letter as `ps` gives it (tasks.c
 * `get_task_info`): the lowest {@link machStateOrder} of its threads, `?`
 * when they cannot be read (another user's, without privileges).
 */
const darwinThreadLetter = (pid: number): string => {
  let order = STATE_MAX;
  for (const handle of darwinThreadHandles(pid)) {
    const info = new Uint8Array(THREADINFO_SIZE);
    const read = lib().symbols.proc_pidinfo(
      pid,
      PROC_PIDTHREADINFO,
      handle,
      info,
      THREADINFO_SIZE
    );
    if (read === THREADINFO_SIZE) {
      const view = new DataView(info.buffer);
      order = Math.min(
        order,
        machStateOrder(
          view.getInt32(THREADINFO_RUN_STATE, true),
          view.getInt32(THREADINFO_SLEEP_TIME, true)
        )
      );
    }
  }
  return MACH_STATE_TABLE[order] ?? "?";
};

/** Whether the single bit `bit` (a power of two) is set in the unsigned `bits`. */
const hasBit = (bits: number, bit: number): boolean =>
  Math.floor(bits / bit) % 2 === 1;

/**
 * macOS: a process's state as `ps -o stat` prints it (print.c `state()`):
 * T or Z from `p_stat`, else its threads' letter; then `<` or `N` by its
 * nice value, `X` traced, `E` exiting (not a zombie), `V` its parent waiting
 * on its exec, `L` a system process, `s` a session leader, `+` in its
 * terminal's foreground process group.
 */
const darwinStat = (info: Kinfo): string => {
  let stat = "";
  if (info.stat === SSTOP) {
    stat = "T";
  } else if (info.stat === SZOMB) {
    stat = "Z";
  } else {
    stat = darwinThreadLetter(info.pid);
  }
  if (info.nice < 0) {
    stat += "<";
  } else if (info.nice > 0) {
    stat += "N";
  }
  const flags: [boolean, string][] = [
    [hasBit(info.flag, P_TRACED), "X"],
    [hasBit(info.flag, P_WEXIT) && info.stat !== SZOMB, "E"],
    [hasBit(info.flag, P_PPWAIT), "V"],
    [hasBit(info.flag, P_SYSTEM), "L"],
    [hasBit(info.eFlag, EPROC_SLEADER), "s"],
    [hasBit(info.flag, P_CONTROLT) && info.pgid === info.tpgid, "+"],
  ];
  for (const [set, letter] of flags) {
    if (set) {
      stat += letter;
    }
  }
  return stat;
};

/** The bytes `sysctl(mib)` would fill, asked with no buffer. */
const sysctlSize = (mib: number[]): number => {
  const length = new BigUint64Array(1);
  const failed = lib().symbols.sysctl(
    new Int32Array(mib),
    mib.length,
    null,
    length,
    null,
    0
  );
  if (failed !== 0) {
    throw new Error(`sysctl ${mib.join(".")} would not say its size`);
  }
  return Number(length[0]);
};

/** `sysctl(mib)` into `buffer`: the bytes it filled, or undefined when it refused. */
const sysctl = (mib: number[], buffer: Uint8Array): Uint8Array | undefined => {
  const name = new Int32Array(mib);
  const length = new BigUint64Array([BigInt(buffer.byteLength)]);
  const failed = lib().symbols.sysctl(
    name,
    mib.length,
    buffer,
    length,
    null,
    0
  );
  return failed === 0 ? buffer.subarray(0, Number(length[0])) : undefined;
};

/**
 * The one buffer every `KERN_PROCARGS2` read goes into, `KERN_ARGMAX` bytes
 * (1 MiB on macOS), the most one process's arguments and environment can
 * take: allocated once, as the strings are copied out of it before the next
 * read. Null when the kernel would not say its size.
 */
let argsBuffer: Uint8Array | null | undefined;
const argsRoom = (): Uint8Array | null => {
  if (argsBuffer === undefined) {
    const max = sysctl([CTL_KERN, KERN_ARGMAX], new Uint8Array(4));
    argsBuffer =
      max && max.byteLength === 4
        ? new Uint8Array(
            new DataView(max.buffer, max.byteOffset).getInt32(0, true)
          )
        : null;
  }
  return argsBuffer;
};

/**
 * macOS: a process's arguments and environment, as `KERN_PROCARGS2` gives
 * them and `ps` reads them: `argc`, the executable's path, NUL padding, then
 * exactly `argc` NUL-ended arguments, empty ones included (a process that
 * rewrote its title, as postgres does, leaves its other arguments empty, and
 * `ps` prints a space for each), then the environment's NUL-ended strings up
 * to the first empty one. Undefined when the kernel refuses (another user's
 * process, without privileges; one that has exited).
 */
const darwinArgs = (pid: number): ProcessArgs | undefined => {
  const room = argsRoom();
  const raw = room ? sysctl([CTL_KERN, KERN_PROCARGS2, pid], room) : undefined;
  if (!raw || raw.length < 4) {
    return;
  }
  const argc = new DataView(raw.buffer, raw.byteOffset).getInt32(0, true);
  let at = raw.indexOf(0, 4);
  if (at < 0) {
    return;
  }
  while (at < raw.length && raw[at] === 0) {
    at += 1;
  }
  /** The NUL-ended string at `at`, or undefined past the end. */
  const next = (): string | undefined => {
    if (at >= raw.length) {
      return;
    }
    const end = raw.indexOf(0, at);
    const stop = end < 0 ? raw.length : end;
    const text = decoder.decode(raw.subarray(at, stop));
    at = stop + 1;
    return text;
  };
  const argv: string[] = [];
  while (argv.length < argc) {
    const arg = next();
    if (arg === undefined) {
      break;
    }
    argv.push(arg);
  }
  const env: string[] = [];
  for (let variable = next(); variable; variable = next()) {
    env.push(variable);
  }
  // Every program is started with some: none at all is one withheld.
  return { argv, env: env.length > 0 ? env : undefined };
};

/** A file a process holds: the disk it is on (`st_dev`), and its path as the kernel has it now, one character for each of its bytes (latin1), so no name is another's. Empty for one the kernel gives no path for, which one longer than `MAXPATHLEN` is. */
export interface HeldFile {
  device: number;
  path: string;
}

/** The `struct vnode_info_path` at `at` in `bytes`; undefined for none, and for a file with no path that has no name left on its disk either. */
const heldFile = (bytes: Buffer, at: number): HeldFile | undefined => {
  const end = bytes.indexOf(0, at + VNODE_PATH);
  const path = bytes.toString("latin1", at + VNODE_PATH, end);
  return path || bytes.readUInt16LE(at + VNODE_LINKS) > 0
    ? { device: bytes.readInt32LE(at), path }
    : undefined;
};

/** `ask`, one of libproc's calls about process `pid`, filling `into` whole: undefined for what is {@link NOT_SHOWN}. Any other failure throws, and so does an answer of another size, which is no struct this reader knows. */
const filledWhole = (
  pid: number,
  what: string,
  into: Buffer,
  ask: (into: Buffer) => number
): Buffer | undefined => {
  const filled = ask(into);
  if (filled === into.length) {
    return into;
  }
  const errno = libErrno();
  if (filled <= 0 && NOT_SHOWN.has(errno)) {
    return;
  }
  throw new Error(
    filled > 0
      ? `${what} of process ${pid} answered ${filled} bytes, not ${into.length}`
      : `${what} of process ${pid} failed: errno ${errno}`
  );
};

/** `errno` as the last call left it. */
const libErrno = (): number => {
  const at = lib().symbols.__error();
  return at ? readMemory.i32(at, 0) : 0;
};

/** What process `pid` holds by a number, of the files among them: its descriptors (`PROC_PIDLISTFDS`), or its ports (`PROC_PIDLISTFILEPORTS`). Undefined when there is no such process. */
const darwinHandles = (pid: number, flavor: number): number[] | undefined => {
  const ask = (into: Buffer | null): number =>
    lib().symbols.proc_pidinfo(pid, flavor, 0, into, into?.length ?? 0);
  // Asked with no buffer it answers the room they take, and some over.
  let room = ask(null);
  if (room <= 0) {
    if (flavor === PROC_PIDLISTFILEPORTS) {
      // It has none.
      return [];
    }
    const errno = libErrno();
    if (errno === ESRCH) {
      return;
    }
    throw new Error(
      `the open files of process ${pid} can't be listed: errno ${errno}`
    );
  }
  for (;;) {
    const list = Buffer.alloc(room);
    const filled = Math.max(0, ask(list));
    if (filled < room) {
      const handles: number[] = [];
      for (let at = 0; at + FDINFO_SIZE <= filled; at += FDINFO_SIZE) {
        if (list.readUInt32LE(at + 4) === FD_IS_FILE) {
          handles.push(list.readUInt32LE(at));
        }
      }
      return handles;
    }
    // Filled to the brim, it may hold only some of them.
    room *= 2;
  }
};

/** The file behind descriptor `fd` of process `pid`. */
const darwinFileOf = (pid: number, fd: number): HeldFile | undefined => {
  const found = filledWhole(
    pid,
    "PROC_PIDFDVNODEPATHINFO",
    Buffer.alloc(FILEINFO_SIZE + VNODE_SIZE),
    (into) =>
      lib().symbols.proc_pidfdinfo(
        pid,
        fd,
        PROC_PIDFDVNODEPATHINFO,
        into,
        into.length
      )
  );
  return found && heldFile(found, FILEINFO_SIZE);
};

/** macOS: the file this process has open as `fd`, by the path the kernel gives it to {@link darwinFilesOf} too. */
export const darwinOwnFile = (fd: number): HeldFile | undefined =>
  darwinFileOf(process.pid, fd);

/** The files process `pid` has mapped, the program it runs first among them. */
function* darwinMapped(pid: number): Generator<HeldFile | undefined> {
  const region = Buffer.alloc(REGIONINFO_SIZE + VNODE_SIZE);
  for (let from = 0n; ;) {
    const address = from;
    const found = filledWhole(pid, "PROC_PIDREGIONPATHINFO2", region, (into) =>
      lib().symbols.proc_pidinfo(
        pid,
        PROC_PIDREGIONPATHINFO2,
        address,
        into,
        into.length
      )
    );
    if (!found) {
      return;
    }
    yield heldFile(found, REGIONINFO_SIZE);
    from =
      found.readBigUInt64LE(REGION_ADDRESS) +
      found.readBigUInt64LE(REGION_SIZE);
    if (from <= address) {
      throw new Error(
        `the memory of process ${pid} was not read past ${address}`
      );
    }
  }
}

/** The working directories of process `pid`'s threads that have one of their own. */
function* darwinThreadFolders(pid: number): Generator<HeldFile | undefined> {
  const thread = Buffer.alloc(THREADINFO_SIZE + VNODE_SIZE);
  for (const handle of darwinThreadHandles(pid)) {
    const found = filledWhole(pid, "PROC_PIDTHREADPATHINFO", thread, (into) =>
      lib().symbols.proc_pidinfo(
        pid,
        PROC_PIDTHREADPATHINFO,
        handle,
        into,
        into.length
      )
    );
    yield found && heldFile(found, THREADINFO_SIZE);
  }
}

/** Process `pid`'s working directory, then its root, as `PROC_PIDVNODEPATHINFO` fills them. */
const darwinFolders = (pid: number): Buffer | undefined =>
  filledWhole(
    pid,
    "PROC_PIDVNODEPATHINFO",
    Buffer.alloc(2 * VNODE_SIZE),
    (into) =>
      lib().symbols.proc_pidinfo(
        pid,
        PROC_PIDVNODEPATHINFO,
        0,
        into,
        into.length
      )
  );

/** macOS: the working directory of process `pid`; undefined when it has ended or this process may not look at it. */
export const darwinFolderOf = (pid: number): HeldFile | undefined => {
  const folders = darwinFolders(pid);
  return folders && heldFile(folders, 0);
};

/** {@link darwinFilesOf}, with a hole for each file that is not shown. */
function* darwinHeld(
  pid: number,
  threadFolders: boolean
): Generator<HeldFile | undefined> {
  const descriptors = darwinHandles(pid, PROC_PIDLISTFDS);
  if (!descriptors) {
    return;
  }
  const folders = darwinFolders(pid);
  if (folders) {
    yield heldFile(folders, 0);
    yield heldFile(folders, VNODE_SIZE);
  }
  if (threadFolders) {
    yield* darwinThreadFolders(pid);
  }
  yield* darwinMapped(pid);
  for (const fd of descriptors) {
    yield darwinFileOf(pid, fd);
  }
  for (const port of darwinHandles(pid, PROC_PIDLISTFILEPORTS) ?? []) {
    const found = filledWhole(
      pid,
      "PROC_PIDFILEPORTVNODEPATHINFO",
      Buffer.alloc(FILEINFO_SIZE + VNODE_SIZE),
      (into) =>
        lib().symbols.proc_pidfileportinfo(
          pid,
          port,
          PROC_PIDFDVNODEPATHINFO,
          into,
          into.length
        )
    );
    yield found && heldFile(found, FILEINFO_SIZE);
  }
}

/** A process of this user's on macOS. */
export interface DarwinProgram {
  /** Its name, up to 16 characters of it. */
  name: string;
  pid: number;
  /** Whether a thread of it has a working directory of its own. */
  threadFolders: boolean;
}

/** macOS: every process that acts as this user, but this one and those that have ended. */
export const darwinPrograms = (): DarwinProgram[] => {
  const uid = process.geteuid?.();
  return darwinKinfos().flatMap((info) =>
    info.uid === uid && info.pid !== process.pid && info.stat !== SZOMB
      ? [
          {
            name: info.comm,
            pid: info.pid,
            threadFolders: hasBit(info.flag, P_THCWD),
          },
        ]
      : []
  );
};

/**
 * macOS: every file a process of this user's holds, as Apple's lsof finds
 * them (dproc.c `gather_proc_info`): its working directory and root, a
 * thread's own, each file it has mapped, the program it runs among them, and
 * each it has open, by a descriptor or a port. Read one at a time, so the
 * caller may stop at any. None for one that has ended; a process that can't
 * be read throws.
 */
export function* darwinFilesOf({
  pid,
  threadFolders,
}: DarwinProgram): Generator<HeldFile> {
  for (const file of darwinHeld(pid, threadFolders)) {
    if (file) {
      yield file;
    }
  }
}

/** macOS: whether process `pid` has ended: gone, or left for its parent to reap. */
export const darwinHasEnded = (pid: number): boolean => {
  const info = darwinKinfo(pid);
  return info === undefined || info.stat === SZOMB;
};

// ── Linux: /proc ─────────────────────────────────────────────────────────

/**
 * `/proc/<pid>/stat`'s fields after the parenthesised name, which may hold
 * spaces and `)`: index 0 is field 3 (the state), 1 the ppid, 2 the process
 * group, 11 and 12 the user and system ticks, 19 the start in ticks since
 * boot. The name is field 2.
 */
const linuxStat = (
  pid: number
): Promise<{ comm: string; fields: string[] } | undefined> =>
  readFile(`/proc/${pid}/stat`, "utf8").then(
    (stat) => {
      const close = stat.lastIndexOf(")");
      return {
        comm: stat.slice(stat.indexOf("(") + 1, close),
        fields: stat.slice(close + 2).split(" "),
      };
    },
    // Gone, or never there.
    () => undefined
  );

/**
 * Linux: `/proc/<pid>/stat`'s 22nd field, the start in clock ticks since
 * boot, the identity every Linux marker holds.
 */
const linuxStartTicks = async (pid: number): Promise<string | undefined> =>
  (await linuxStat(pid))?.fields[19];

/** Linux's `USER_HZ`, the unit of /proc's tick counts: 100 on every architecture CawCo runs on (`getconf CLK_TCK`). */
const LINUX_TICKS_PER_SECOND = 100;
/** `/proc/stat`'s boot time, in epoch seconds. */
const BTIME = /^btime (\d+)$/mu;
const NUMERIC = /^\d+$/u;

/** Linux: the boot time in epoch seconds, as procps reads it for `lstart`. */
const linuxBootSeconds = async (): Promise<number | undefined> => {
  const boot = await readFile("/proc/stat", "utf8")
    .then((stat) => BTIME.exec(stat)?.[1])
    .catch(() => undefined);
  return boot === undefined ? undefined : Number(boot);
};

/** Linux: a start in ticks since boot, as epoch seconds (procps: `btime + start / Hertz`). */
const linuxStartSeconds = (boot: number, ticks: string): number =>
  boot + Math.floor(Number(ticks) / LINUX_TICKS_PER_SECOND);

/**
 * NUL-ended strings, as `/proc/<pid>/cmdline` and `environ` hold them: the
 * last NUL ends the list, and an empty string before it is an argument
 * (procps prints it as the space between its neighbours).
 */
const nulStrings = (text: string): string[] =>
  text === "" ? [] : text.replace(TRAILING_NUL, "").split("\0");
const TRAILING_NUL = /\0$/u;

/** Linux: a process's arguments, from `/proc/<pid>/cmdline`. */
const linuxArgv = (pid: number): Promise<string[] | undefined> =>
  readFile(`/proc/${pid}/cmdline`, "utf8").then(nulStrings, () => undefined);

/** Linux: a process's arguments and environment, from `/proc/<pid>/cmdline` and `environ`. */
const linuxArgs = async (pid: number): Promise<ProcessArgs | undefined> => {
  const argv = await linuxArgv(pid);
  if (!argv) {
    return;
  }
  // Another user's environment is not ours to read; its arguments are.
  const env = await readFile(`/proc/${pid}/environ`, "utf8").then(
    nulStrings,
    () => undefined
  );
  return { argv, env };
};

// ── Formatting, as `ps` prints ───────────────────────────────────────────

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const two = (n: number): string => String(n).padStart(2, "0");

/**
 * A start second as `ps -o lstart=` prints it on macOS and Linux both, which
 * every marker written before this reader holds: `strftime("%c")` in local
 * time, C locale (`Fri Oct  9 09:08:56 2026`, the day padded with a space).
 */
const lstart = (seconds: number): string => {
  const at = new Date(seconds * 1000);
  return `${WEEKDAYS[at.getDay()]} ${MONTHS[at.getMonth()]} ${String(at.getDate()).padStart(2, " ")} ${two(at.getHours())}:${two(at.getMinutes())}:${two(at.getSeconds())} ${at.getFullYear()}`;
};

const TAB = 9;
const NEWLINE = 10;
const DEL = 127;
/** Matches the ASCII control characters a command line may carry. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: matching control characters is this pattern's whole job: `ps` escapes exactly these
const CONTROL = /[\x00-\x1f\x7f]/gu;

/**
 * One argument as macOS `ps` prints it: through `vis(3)` with `VIS_TAB |
 * VIS_NL | VIS_NOSLASH`, so a tab or newline shows as its three-digit octal
 * escape (`\011`, `\012`), any other control character as `^X` (`^?` for
 * DEL), and a backslash as itself. Every other character is printed as it
 * is (UTF-8 too, as `ps` prints it in a UTF-8 locale).
 */
const darwinVis = (text: string): string =>
  text.replace(CONTROL, (char) => {
    const code = char.charCodeAt(0);
    if (code === TAB || code === NEWLINE) {
      return `\\${code.toString(8).padStart(3, "0")}`;
    }
    return code === DEL ? "^?" : `^${String.fromCharCode(code + 64)}`;
  });

/** One argument as procps prints it: a character it cannot show is a `?`. */
const linuxVis = (text: string): string => text.replace(CONTROL, "?");

/**
 * A command line as `ps -o command=` (`args=`) prints it: each argument
 * escaped as `ps` escapes it, joined by single spaces. A process whose
 * arguments cannot be read shows its name: in parentheses on macOS, in
 * brackets on Linux (a kernel thread).
 */
const shownCommand = (argv: string[] | undefined, comm: string): string => {
  if (!argv || argv.length === 0) {
    return process.platform === "linux" ? `[${comm}]` : `(${comm})`;
  }
  const vis = process.platform === "linux" ? linuxVis : darwinVis;
  return argv.map(vis).join(" ");
};

/**
 * macOS: a process's command line as `ps` prints it (adv_cmds ps/print.c
 * `getproclline`): a zombie's is a single blank.
 */
const darwinCommand = (info: Kinfo): string =>
  info.stat === SZOMB
    ? " "
    : shownCommand(darwinArgs(info.pid)?.argv, info.comm);

/** procps's `VmLck` line in `/proc/<pid>/status`: locked memory, in kB. */
const VM_LOCKED = /^VmLck:\s+(\d+)/mu;

/**
 * Linux: a process's state as procps prints `stat` (ps/output.c `pr_stat`):
 * its letter, then `<` or `N` by its nice value, `L` with locked memory, `s`
 * a session leader, `l` more than one thread, `+` in its terminal's
 * foreground process group.
 */
const linuxStatText = async (
  pid: number,
  fields: string[]
): Promise<string> => {
  const nice = Number(fields[16]);
  const locked = await readFile(`/proc/${pid}/status`, "utf8").then(
    (status) => Number(VM_LOCKED.exec(status)?.[1] ?? 0) > 0,
    () => false
  );
  const flags: [boolean, string][] = [
    [nice < 0, "<"],
    [nice > 0, "N"],
    [locked, "L"],
    [Number(fields[3]) === pid, "s"],
    [Number(fields[17]) > 1, "l"],
    [fields[2] === fields[5], "+"],
  ];
  return flags.reduce(
    (stat, [set, letter]) => (set ? stat + letter : stat),
    fields[0] ?? "?"
  );
};

/**
 * Seconds since a process started, as `ps -o etime` prints them on this
 * system. macOS (adv_cmds ps/print.c `get_etime`): `mm:ss`, then `hh:mm:ss`
 * past an hour, `dd-hh:mm:ss` past a day with two-digit days, and the days
 * unpadded past a hundred. Linux (procps `pr_etime`): `mm:ss`, with `hh:`
 * once there are hours and `d-` once there are days, the days unpadded.
 */
export const etimeText = (seconds: number): string => {
  const e = Math.max(0, Math.floor(seconds));
  const days = Math.floor(e / 86_400);
  const hoursOfDay = Math.floor(e / 3600) % 24;
  const clock = `${two(Math.floor(e / 60) % 60)}:${two(e % 60)}`;
  if (process.platform === "linux") {
    return `${days ? `${days}-` : ""}${days || hoursOfDay ? `${two(hoursOfDay)}:` : ""}${clock}`;
  }
  if (e > 100 * 86_400) {
    return `${days}-${two(hoursOfDay)}:${clock}`;
  }
  if (e > 86_400) {
    return `${two(days)}-${two(hoursOfDay)}:${clock}`;
  }
  return e > 3600 ? `${two(Math.floor(e / 3600))}:${clock}` : clock;
};

/**
 * CPU time as `ps -o time` prints it on this system. macOS (print.c
 * `cputime`): `%3ld:%02ld.%02ld`, minutes, seconds and hundredths, the
 * microseconds rounded to hundredths. Linux (procps `pr_time`):
 * `[d-]hh:mm:ss` of whole seconds.
 */
export const cpuTimeText = (microseconds: number): string => {
  if (process.platform === "linux") {
    const whole = Math.floor(microseconds / 1_000_000);
    const days = Math.floor(whole / 86_400);
    return `${days ? `${days}-` : ""}${two(Math.floor(whole / 3600) % 24)}:${two(Math.floor(whole / 60) % 60)}:${two(whole % 60)}`;
  }
  let seconds = Math.floor(microseconds / 1_000_000);
  let hundredths = Math.floor(((microseconds % 1_000_000) + 5000) / 10_000);
  seconds += Math.floor(hundredths / 100);
  hundredths %= 100;
  return `${String(Math.floor(seconds / 60)).padStart(3, " ")}:${two(seconds % 60)}.${two(hundredths)}`;
};

// ── The readings ─────────────────────────────────────────────────────────

/** One process, as `ps -A` lists it. */
export interface ProcessRow {
  /** CPU time used, user and system, in whole microseconds; undefined where the system will not say. */
  cpuMicroseconds?: number;
  /** Seconds since it started. */
  elapsed: number;
  pgid: number;
  pid: number;
  ppid: number;
  /** Its start, as `ps -o lstart=` prints it on both systems. */
  started: string;
  /** Its state, as `ps -o stat=` prints it on its system: the letter and its flags (`Ss`, `R+`, `I<`). */
  state: string;
}

/** Linux: every process's id, from `/proc`'s numbered entries. */
const linuxPids = async (): Promise<number[]> =>
  (await readdir("/proc")).filter((name) => NUMERIC.test(name)).map(Number);

/** One process's place in the process tree, and who it is: as `ps -A -o pid=,ppid=,pgid=,lstart=` lists it. */
export interface ProcessLineage {
  pgid: number;
  pid: number;
  ppid: number;
  /**
   * What names its start to every process here, whichever time zone each was
   * started in and however the clock is set meanwhile: with the pid, this
   * process and no other. On Linux the boot it runs in and its start in ticks
   * since then; on macOS the second it started, as the kernel keeps it.
   */
  since: string;
  /** Its start, as `ps -o lstart=` prints it on both systems. */
  started: string;
  /** Its start, in epoch seconds. */
  startSeconds: number;
}

/**
 * Every process's place in the tree and its start, and nothing else: the
 * read for a caller that walks the tree. On macOS it is the one
 * `kern.proc.all` sysctl, under a millisecond for 1,400 processes, where
 * {@link processTable} also asks every process for its task and every thread
 * for its state, each call synchronous on the caller's loop (70 to 460ms
 * a read on a Mac at load 550); on Linux each process's `stat` alone.
 */
export async function processLineage(): Promise<ProcessLineage[]> {
  if (process.platform === "linux") {
    const boot = (await linuxBootSeconds()) ?? 0;
    const thisBoot = (await bootId()) ?? "";
    const rows = await Promise.all(
      (await linuxPids()).map(
        async (pid): Promise<ProcessLineage | undefined> => {
          const fields = (await linuxStat(pid))?.fields;
          if (!fields?.[19]) {
            return;
          }
          const startSeconds = linuxStartSeconds(boot, fields[19]);
          return {
            pid,
            ppid: Number(fields[1]),
            pgid: Number(fields[2]),
            since: `${thisBoot}:${fields[19]}`,
            started: lstart(startSeconds),
            startSeconds,
          };
        }
      )
    );
    return rows.filter((row): row is ProcessLineage => row !== undefined);
  }
  return darwinKinfos().map((info) => ({
    pid: info.pid,
    ppid: info.ppid,
    pgid: info.pgid,
    since: String(info.startSeconds),
    started: lstart(info.startSeconds),
    startSeconds: info.startSeconds,
  }));
}

/**
 * Every process on the machine that this process may read, as `ps -A`
 * lists it: pid, parent, process group, start, state, age and CPU time.
 * A caller that only walks the tree reads {@link processLineage} instead.
 */
export async function processTable(): Promise<ProcessRow[]> {
  const now = Date.now() / 1000;
  if (process.platform === "linux") {
    const boot = (await linuxBootSeconds()) ?? 0;
    const rows = await Promise.all(
      (await linuxPids()).map(async (pid): Promise<ProcessRow | undefined> => {
        const fields = (await linuxStat(pid))?.fields;
        if (!fields?.[19]) {
          return;
        }
        const started = linuxStartSeconds(boot, fields[19]);
        return {
          pid,
          ppid: Number(fields[1]),
          pgid: Number(fields[2]),
          started: lstart(started),
          state: await linuxStatText(pid, fields),
          elapsed: Math.max(0, Math.floor(now - started)),
          cpuMicroseconds:
            ((Number(fields[11]) + Number(fields[12])) * 1_000_000) /
            LINUX_TICKS_PER_SECOND,
        };
      })
    );
    return rows.filter((row): row is ProcessRow => row !== undefined);
  }
  return darwinKinfos().map((info) => {
    const cpuMicroseconds = darwinCpuMicroseconds(info.pid);
    return {
      pid: info.pid,
      ppid: info.ppid,
      pgid: info.pgid,
      started: lstart(info.startSeconds),
      state: darwinStat(info),
      elapsed: Math.max(0, Math.floor(now - info.startSeconds)),
      ...(cpuMicroseconds === undefined ? {} : { cpuMicroseconds }),
    };
  });
}

/**
 * The process group `pid` is in, read from the kernel at the moment of
 * asking (`/proc/<pid>/stat`'s fifth field on Linux, `kinfo_proc`'s
 * `e_pgid` on macOS), synchronously and with no spawn: a zombie not yet
 * reaped still has one. Undefined when there is no such process.
 */
export function processGroup(pid: number): number | undefined {
  if (process.platform !== "linux") {
    return darwinKinfo(pid)?.pgid;
  }
  let stat: string;
  try {
    stat = readFileSync(`/proc/${pid}/stat`, "utf8");
  } catch {
    return;
  }
  const group = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[2]);
  return Number.isInteger(group) ? group : undefined;
}

/**
 * The parent of `pid`, read from the kernel at the moment of asking
 * (`/proc/<pid>/stat`'s fourth field on Linux, `kinfo_proc`'s `e_ppid` on
 * macOS), synchronously and with no spawn. Undefined when there is no such
 * process.
 */
export function parentPid(pid: number): number | undefined {
  if (process.platform !== "linux") {
    return darwinKinfo(pid)?.ppid;
  }
  let stat: string;
  try {
    stat = readFileSync(`/proc/${pid}/stat`, "utf8");
  } catch {
    return;
  }
  const parent = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]);
  return Number.isInteger(parent) ? parent : undefined;
}

/** `/proc/<pid>/status`'s users, the one the process acts as second. */
const ACTS_AS = /^Uid:\s+\d+\s+(\d+)/mu;

/** The user a process acts as, by id; undefined when it is gone or can't be read. */
export async function processUser(pid: number): Promise<number | undefined> {
  if (process.platform !== "linux") {
    return darwinKinfo(pid)?.uid;
  }
  const status = await readFile(`/proc/${pid}/status`, "utf8").catch(() => "");
  const user = ACTS_AS.exec(status)?.[1];
  return user === undefined ? undefined : Number(user);
}

/** What a process was started with. */
export interface ProcessArgs {
  argv: string[];
  /** Undefined when it can't be read: another user's, or on macOS an Apple platform binary's, whose the kernel withholds. */
  env: string[] | undefined;
}

/** A process's arguments and environment, or undefined when it is gone or not ours to read. */
export function processArgs(pid: number): Promise<ProcessArgs | undefined> {
  return process.platform === "linux"
    ? linuxArgs(pid)
    : Promise.resolve(darwinArgs(pid));
}

/**
 * The file a process runs, as the kernel keeps it: Linux's
 * `/proc/<pid>/exe`, macOS's `KERN_PROCARGS2` executable path (what it was
 * started from, before any title it wrote over its arguments). Undefined
 * when it is gone or not ours to read.
 */
export async function executablePath(pid: number): Promise<string | undefined> {
  if (process.platform === "linux") {
    return await readlink(`/proc/${pid}/exe`).catch(() => undefined);
  }
  const room = argsRoom();
  const raw = room ? sysctl([CTL_KERN, KERN_PROCARGS2, pid], room) : undefined;
  if (!raw || raw.length < 5) {
    return;
  }
  const end = raw.indexOf(0, 4);
  return end > 4 ? decoder.decode(raw.subarray(4, end)) : undefined;
}

/**
 * A process's command line as `ps -ww -o command= -p <pid>` prints it;
 * undefined when there is no such process.
 */
export async function commandLine(pid: number): Promise<string | undefined> {
  if (process.platform === "linux") {
    // The arguments alone, as `ps -o command=` prints them: every command
    // line of the machine is read by a look at the boundaries in use (agent
    // boundary/holding.ts `commandsNow`), and a process's `environ`,
    // kilobytes each, was read with them and never shown. Its `stat` is read
    // only for a process with no arguments, whose name is shown instead: a
    // kernel thread, or a zombie, whose memory (and so its arguments) went
    // as it exited. One file a process where it was two.
    const argv = await linuxArgv(pid);
    if (argv && argv.length > 0) {
      return shownCommand(argv, "");
    }
    const stat = await linuxStat(pid);
    if (!stat) {
      return;
    }
    const shown = shownCommand(argv, stat.comm);
    // procps marks a zombie's name: `[name] <defunct>`.
    return stat.fields[0] === "Z" ? `${shown} <defunct>` : shown;
  }
  const info = darwinKinfo(pid);
  return info ? darwinCommand(info) : undefined;
}

/** Every process's command line, as `ps -axww -o pid=,command=` lists them. */
export async function commandLines(): Promise<
  { command: string; pid: number }[]
> {
  if (process.platform !== "linux") {
    return darwinKinfos().map((info) => ({
      pid: info.pid,
      command: darwinCommand(info),
    }));
  }
  const lines = await Promise.all(
    (await linuxPids()).map(async (pid) => {
      const command = await commandLine(pid);
      return command === undefined ? undefined : { pid, command };
    })
  );
  return lines.filter(
    (line): line is { command: string; pid: number } => line !== undefined
  );
}

/** When the process started, as the system reports it, or undefined when there is no such process. */
export function processStart(pid: number): Promise<string | undefined> {
  if (process.platform === "linux") {
    return linuxStartTicks(pid);
  }
  const seconds = darwinStartSeconds(pid);
  return Promise.resolve(seconds === undefined ? undefined : lstart(seconds));
}

/**
 * When the process started, in epoch milliseconds to the second, or
 * undefined when there is no such process: on Linux its ticks since boot
 * added to the boot time (`/proc/stat`'s `btime`).
 */
export async function processStartMs(pid: number): Promise<number | undefined> {
  if (process.platform !== "linux") {
    const seconds = darwinStartSeconds(pid);
    return seconds === undefined ? undefined : seconds * 1000;
  }
  const [ticks, boot] = await Promise.all([
    linuxStartTicks(pid),
    linuxBootSeconds(),
  ]);
  return ticks === undefined || boot === undefined
    ? undefined
    : linuxStartSeconds(boot, ticks) * 1000;
}

/**
 * What identifies this boot of the machine: Linux's boot id; on macOS
 * `kern.boottime` as `sysctl -n kern.boottime` prints it, which every marker
 * written before holds (`{ sec = …, usec = … } Thu Oct  1 20:26:06 2026`).
 */
export async function bootId(): Promise<string | undefined> {
  if (process.platform === "linux") {
    try {
      return (await readFile("/proc/sys/kernel/random/boot_id", "utf8")).trim();
    } catch {
      return;
    }
  }
  const ran = Bun.spawn(["sysctl", "-n", "kern.boottime"], {
    env: hostEnvironment(),
    stdout: "pipe",
    stderr: "ignore",
  });
  const [text, code] = await Promise.all([
    new Response(ran.stdout).text(),
    ran.exited,
  ]);
  const trimmed = text.trim();
  return code === 0 && trimmed ? trimmed : undefined;
}

/** The identity of process `pid`, to be written into a marker. */
export async function identityOf(pid: number): Promise<{
  bootId?: string;
  pid: number;
  procStart?: string;
}> {
  const [start, boot] = await Promise.all([processStart(pid), bootId()]);
  return {
    pid,
    ...(start ? { procStart: start } : {}),
    ...(boot ? { bootId: boot } : {}),
  };
}

/** {@link identityOf} this very process. */
export const ownIdentity = () => identityOf(process.pid);

/** A socket a process holds, as `/proc/<pid>/fd` links name it. */
const SOCKET_LINK = /^socket:\[(\d+)\]$/u;

/** Where `lsof -F` begins a file of the process it named: `f`, its descriptor. */
const LSOF_FILE = /^f/mu;
/** A `lsof -Fn` line naming a TCP address, its own port caught: `n127.0.0.1:43663`, `n127.0.0.1:43663->127.0.0.1:50112`. */
const LSOF_ADDRESS = /^n[^>]*:(\d+)(?:->|$)/u;
/** A `lsof -FT` line of a listening socket. */
const LSOF_LISTENS = "TST=LISTEN";
/** A `lsof -FT` line of a connected one. */
const LSOF_CONNECTED = "TST=ESTABLISHED";

/** `/proc/<pid>/status`'s resident set, in kB. */
const VM_RSS = /^VmRSS:\s+(\d+) kB$/mu;

/**
 * The memory `pid` holds now, in bytes: Linux's `VmRSS` in
 * `/proc/<pid>/status`, the Mac's `ri_phys_footprint` (`proc_pid_rusage`
 * `RUSAGE_INFO_V0`), the figure Activity Monitor's Memory column shows. The
 * Mac's resident size is not it: the memory compressor takes a process's
 * idle pages out of it, so a leak of compressible data reads flat or falling
 * there while the footprint keeps them. Undefined when it is gone, has none
 * (a kernel thread, a zombie), or is not ours to read.
 */
export async function residentBytes(pid: number): Promise<number | undefined> {
  if (process.platform !== "linux") {
    const usage = new Uint8Array(RUSAGE_SIZE);
    return lib().symbols.proc_pid_rusage(pid, RUSAGE_INFO_V0, usage) === 0
      ? Number(new DataView(usage.buffer).getBigUint64(RUSAGE_FOOTPRINT, true))
      : undefined;
  }
  const status = await readFile(`/proc/${pid}/status`, "utf8").catch(() => "");
  const kb = VM_RSS.exec(status)?.[1];
  return kb === undefined ? undefined : Number(kb) * 1024;
}

/** `/proc/<pid>/smaps_rollup`'s proportional set, in kB. */
const PSS = /^Pss:\s+(\d+) kB$/mu;

/**
 * The memory `pid` holds as its share of the machine's, in bytes: Linux's
 * proportional set size (`Pss` in `/proc/<pid>/smaps_rollup`, "the
 * process's proportional share of this mapping": a page shared by n
 * processes counts 1/n in each, so a tree's figures add up to what it takes,
 * https://docs.kernel.org/filesystems/proc.html), the Mac's
 * `ri_phys_footprint` ({@link residentBytes}). Undefined as there.
 */
export async function proportionalBytes(
  pid: number
): Promise<number | undefined> {
  if (process.platform !== "linux") {
    return residentBytes(pid);
  }
  const rollup = await readFile(`/proc/${pid}/smaps_rollup`, "utf8").catch(
    () => ""
  );
  const kb = PSS.exec(rollup)?.[1];
  return kb === undefined ? undefined : Number(kb) * 1024;
}

/**
 * The CPU time `pid` has used, user and system, in microseconds: Linux's
 * `utime` + `stime` in `/proc/<pid>/stat`, the Mac's task info, as
 * {@link processTable} reads them. Undefined when it is gone or not ours to
 * read.
 */
export async function cpuTimeUsed(pid: number): Promise<number | undefined> {
  if (process.platform !== "linux") {
    return darwinCpuMicroseconds(pid);
  }
  const fields = (await linuxStat(pid))?.fields;
  return fields?.[12] === undefined
    ? undefined
    : ((Number(fields[11]) + Number(fields[12])) * 1_000_000) /
        LINUX_TICKS_PER_SECOND;
}

/** A process as {@link treeCpuTimes} reads it. */
interface CpuRow {
  comm: string;
  cpu: () => number | undefined;
  /** What its children that have ended used, and theirs. */
  ended: () => number | undefined;
  pgid: number;
  pid: number;
  ppid: number;
}

/** git's http helper, `git-remote-http` or `git-remote-https`, as the kernel names it (Linux keeps 15 characters of a name). */
const GIT_HTTP_HELPER = "git-remote-http";

/**
 * Linux: the time `pid` has spent on a CPU, in microseconds, from the
 * nanoseconds `/proc/<pid>/schedstat` opens with (kernel.org,
 * scheduler/sched-stats, "/proc/<pid>/schedstat"). Undefined on a kernel
 * that keeps none.
 */
const linuxOnCpu = async (pid: number): Promise<number | undefined> => {
  const [nanoseconds] = (
    await readFile(`/proc/${pid}/schedstat`, "utf8").catch(() => "")
  ).split(" ");
  return nanoseconds ? Number(nanoseconds) / 1000 : undefined;
};

/** Every process on the machine with the CPU time it has used. */
const readCpuRows = async (): Promise<CpuRow[]> => {
  if (process.platform !== "linux") {
    return darwinKinfos().map((info) => ({
      comm: info.comm,
      pid: info.pid,
      ppid: info.ppid,
      pgid: info.pgid,
      cpu: () => darwinCpuMicroseconds(info.pid),
      ended: () => darwinEndedMicroseconds(info.pid),
    }));
  }
  const read = await Promise.all(
    (await linuxPids()).map(async (pid): Promise<CpuRow | undefined> => {
      const stat = await linuxStat(pid);
      const fields = stat?.fields;
      if (fields?.[14] === undefined) {
        return;
      }
      // `utime` and `stime`, then the same of the children it waited for
      // (`cutime`, `cstime`).
      const [used, ended] = [11, 13].map(
        (at) =>
          ((Number(fields[at]) + Number(fields[at + 1])) * 1_000_000) /
          LINUX_TICKS_PER_SECOND
      );
      const comm = stat?.comm ?? "";
      // A slow transfer uses less than a tick in a quiet spell.
      const onCpu = comm.startsWith(GIT_HTTP_HELPER)
        ? await linuxOnCpu(pid)
        : undefined;
      return {
        comm,
        pid,
        ppid: Number(fields[1]),
        pgid: Number(fields[2]),
        cpu: () => onCpu ?? used,
        ended: () => ended,
      };
    })
  );
  return read.filter((row): row is CpuRow => row !== undefined);
};

/**
 * Whether `row` is git's http helper with nothing brought yet: no git runs
 * beside it to take in a fetch (`index-pack`, `unpack-objects`, a child of
 * the git that started it) or under it to send a push (`send-pack`). It
 * polls its connection every 50 ms (git http.c `run_active_slot`), so one
 * whose server never answers uses about 1 ms of CPU a second for the 300 s
 * curl gives a connection, which git has no setting for (measured
 * 2026-12-28, git 2.56.1). That polling is no work. Once a transfer runs, its
 * CPU time counts at every look, so git's own stall rule is what ends one
 * that stops (safe-git.ts `GIT_STALL_RULE`).
 */
const onlyPolls = (
  row: CpuRow,
  children: ReadonlyMap<number, readonly CpuRow[]>
): boolean => {
  if (!row.comm.startsWith(GIT_HTTP_HELPER)) {
    return false;
  }
  // git starts `git remote-https`, which starts the helper.
  const beside = [...children.values()].find((started) =>
    started.some(({ pid }) => pid === row.ppid)
  );
  return ![...(children.get(row.pid) ?? []), ...(beside ?? [])].some(
    ({ comm, pid }) => comm === "git" && pid !== row.ppid
  );
};

/** How long one read of the machine's processes answers every tree asked of it: far inside the beat a tree is watched at (bounded.ts `BEAT_MS`, 15 s). */
const CPU_ROWS_SHARED_MS = 1000;
let cpuRows: { at: number; rows: Promise<CpuRow[]> } | undefined;

/**
 * {@link readCpuRows}, one read shared by whoever asks within {@link
 * CPU_ROWS_SHARED_MS}. The agent watches a tree for each command it runs,
 * and each watch read every process on the machine for itself: 20 commands
 * watched for 32 s made 8,638 reads of /proc among 35 processes, and make
 * 418 (2026-12-25).
 */
const sharedCpuRows = (): Promise<CpuRow[]> => {
  const now = performance.now();
  if (!cpuRows || now - cpuRows.at > CPU_ROWS_SHARED_MS) {
    cpuRows = { at: now, rows: readCpuRows() };
  }
  return cpuRows.rows;
};

/**
 * The CPU time each process under `leader` has used, by pid, in
 * microseconds ({@link cpuTimeUsed}'s reading of each): every process in
 * its group and every descendant of it, whatever group that one leads
 * (an install a `cawco binary-pins` runs in a group of its own). On Linux
 * from each process's `stat`; on macOS from the one `kern.proc.all`
 * sysctl, asking only those processes for their task. As the machine stood
 * within the last second ({@link sharedCpuRows}). Empty when none is left.
 * `withEnded` adds to each what its children that have ended used: a command
 * that begins and ends between two looks shows in no other way.
 *
 * git's http helper still waiting on its server is left out ({@link onlyPolls}).
 */
export async function treeCpuTimes(
  leader: number,
  withEnded = false
): Promise<Map<number, number>> {
  const rows = await sharedCpuRows();
  const children = Map.groupBy(rows, (row) => row.ppid);
  const under = new Set(
    rows.filter((row) => row.pgid === leader).map((row) => row.pid)
  );
  under.add(leader);
  for (const pid of under) {
    for (const child of children.get(pid) ?? []) {
      under.add(child.pid);
    }
  }
  const times = new Map<number, number>();
  for (const row of rows) {
    const used =
      under.has(row.pid) && !onlyPolls(row, children) ? row.cpu() : undefined;
    if (used !== undefined) {
      times.set(row.pid, used + (withEnded ? (row.ended() ?? 0) : 0));
    }
  }
  return times;
}

/** The whitespace between a `/proc/net/tcp` row's fields. */
const PROC_NET_FIELDS = /\s+/u;

/** A process's TCP sockets, by their own ports: those it listens on, and those of its open connections, a server's among them each on the port it was reached at. */
export interface PortsHeld {
  connected: number[];
  listening: number[];
}

/** Linux: {@link portsHeld}; throws when a part of it can't be read. */
const linuxPorts = async (pid: number): Promise<PortsHeld> => {
  const fds = await readdir(`/proc/${pid}/fd`).catch(unlessGone([]));
  const links = await Promise.all(
    // A descriptor closed since it was listed is none.
    fds.map((fd) => readlink(`/proc/${pid}/fd/${fd}`).catch(unlessGone("")))
  );
  const inodes = new Set(
    links.flatMap((link) => {
      const inode = SOCKET_LINK.exec(link)?.[1];
      return inode ? [inode] : [];
    })
  );
  const listening = new Set<number>();
  const connected = new Set<number>();
  for (const table of ["tcp", "tcp6"]) {
    // No table for a kernel without IPv6.
    const text = await readFile(`/proc/${pid}/net/${table}`, "utf8").catch(
      unlessGone("")
    );
    for (const line of text.split("\n").slice(1)) {
      // sl, local_address, rem_address, st, …, inode (the tenth).
      const [, local, , state, , , , , , inode] = line
        .trim()
        .split(PROC_NET_FIELDS);
      if (!(local && inodes.has(inode ?? ""))) {
        continue;
      }
      const port = Number.parseInt(local.slice(local.lastIndexOf(":") + 1), 16);
      if (state === "0A") {
        listening.add(port);
      } else if (state === "01") {
        connected.add(port);
      }
    }
  }
  return { connected: [...connected], listening: [...listening] };
};

/**
 * macOS: {@link portsHeld}, off all `lsof` holds of the process: asked
 * for TCP sockets alone, it says nothing and exits 1 both for a
 * process with none and for one it could not read. Asked for everything, it
 * names the process it read (`p<pid>`), then each file (`f`), a socket's
 * address (`n`) and its state (`TST=`) with it.
 */
const darwinPorts = (pid: number): PortsHeld | undefined => {
  const ran = Bun.spawnSync(
    ["lsof", "-nP", "-w", "-p", String(pid), "-FpfnT"],
    { env: hostEnvironment() }
  );
  const [named, ...files] = ran.stdout.toString().split(LSOF_FILE);
  if (named?.trim() !== `p${pid}`) {
    return darwinKinfo(pid) ? undefined : { connected: [], listening: [] };
  }
  const portsIn = (state: string): number[] => [
    ...new Set(
      files.flatMap((file) => {
        const fields = file.split("\n");
        const address = fields.find((field) => LSOF_ADDRESS.test(field));
        const port = address && LSOF_ADDRESS.exec(address)?.[1];
        return port && fields.includes(state) ? [Number(port)] : [];
      })
    ),
  ];
  return {
    connected: portsIn(LSOF_CONNECTED),
    listening: portsIn(LSOF_LISTENS),
  };
};

/**
 * The TCP ports `pid` listens on and is connected at: on Linux the LISTEN
 * (`st` 0A) and ESTABLISHED (01) rows of its
 * network namespace's `/proc/<pid>/net/tcp{,6}` whose socket inode is one of
 * its own open descriptors; on macOS `lsof`'s TCP sockets of the
 * process. None when it is gone; undefined when that could not be read, which
 * says neither.
 */
export async function portsHeld(pid: number): Promise<PortsHeld | undefined> {
  try {
    return process.platform === "linux"
      ? await linuxPorts(pid)
      : darwinPorts(pid);
  } catch {
    // A table or a descriptor that can't be read, an `lsof` that isn't there.
  }
}

/** The TCP ports `pid` listens on ({@link portsHeld}): none when it is gone or listens on nothing; undefined when that could not be read. */
export const listeningPorts = async (
  pid: number
): Promise<number[] | undefined> => (await portsHeld(pid))?.listening;

/** A process a record names as its writer: its pid, its start, and the boot it ran in. */
export const ProcessMarkerSchema = z.object({
  bootId: z.string().optional(),
  pid: z.number().optional(),
  procStart: z.string().optional(),
});
export type ProcessMarker = z.infer<typeof ProcessMarkerSchema>;

/** Whether a marker's process is the one that wrote it and is still running. */
export async function markerIsLive(marker: ProcessMarker): Promise<boolean> {
  if (marker.pid === undefined || marker.procStart === undefined) {
    return false;
  }
  const [start, boot] = await Promise.all([processStart(marker.pid), bootId()]);
  return start === marker.procStart && boot === marker.bootId;
}
