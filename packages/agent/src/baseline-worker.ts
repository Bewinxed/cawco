/**
 * The thread a folder is read on (baseline.ts asks it, baseline-pass.ts says
 * how), since a pass over a large one holds the thread that makes it for
 * seconds. Shipped in the binary as scripts/binary/baseline-worker.ts.
 */
import { dlopen, FFIType } from "bun:ffi";
import { type PassAsk, type PassSaid, pass } from "./baseline-pass";

/** What the thread is asked: `isLeast`, to take only what of the processor and the disk nobody else asks for. */
export interface PassAsked {
  ask: PassAsk;
  isLeast: boolean;
}

/** What the thread answers. */
export type PassAnswer = PassSaid | { error: string };

/** setpriority(2)'s whose: this thread on Linux, where each has its own; on macOS, by `PRIO_DARWIN_THREAD`. */
const PRIO_PROCESS = 0;
const PRIO_DARWIN_THREAD = 3;
/** The least there is: a nice of 19, and macOS's `PRIO_DARWIN_BG`, which holds back the disk too (<sys/resource.h>). */
const NICEST = 19;
const PRIO_DARWIN_BG = 0x10_00;

/** ioprio_set(2) of this thread to the idle class (<linux/ioprio.h>: `IOPRIO_CLASS_IDLE` over `IOPRIO_CLASS_SHIFT`), by its number, as libc has no call of that name. */
const IOPRIO_SET = process.arch === "arm64" ? 30 : 251;
const IOPRIO_WHO_PROCESS = 1;
const IOPRIO_IDLE = 3 * 2 ** 13;

/** setiopolicy_np(3) (<sys/resource.h>): a file that is in iCloud alone is not brought here to be read, but answers that it can't be. */
const IOPOL_TYPE_VFS_MATERIALIZE_DATALESS_FILES = 3;
const IOPOL_SCOPE_THREAD = 1;
const IOPOL_MATERIALIZE_DATALESS_FILES_OFF = 1;

const setsPriority = {
  args: [FFIType.i32, FFIType.u32, FFIType.i32] as const,
  returns: FFIType.i32,
};

const readiedOnDarwin = (isLeast: boolean): void => {
  const { setiopolicy_np, setpriority } = dlopen("libSystem.B.dylib", {
    setiopolicy_np: {
      args: [FFIType.i32, FFIType.i32, FFIType.i32] as const,
      returns: FFIType.i32,
    },
    setpriority: setsPriority,
  }).symbols;
  setiopolicy_np(
    IOPOL_TYPE_VFS_MATERIALIZE_DATALESS_FILES,
    IOPOL_SCOPE_THREAD,
    IOPOL_MATERIALIZE_DATALESS_FILES_OFF
  );
  if (isLeast) {
    setpriority(PRIO_DARWIN_THREAD, 0, PRIO_DARWIN_BG);
  }
};

const readiedOnLinux = (isLeast: boolean): void => {
  if (!isLeast) {
    return;
  }
  const { setpriority, syscall } = dlopen("libc.so.6", {
    setpriority: setsPriority,
    syscall: {
      args: [FFIType.i64, FFIType.i64, FFIType.i64, FFIType.i64] as const,
      returns: FFIType.i64,
    },
  }).symbols;
  setpriority(PRIO_PROCESS, 0, NICEST);
  syscall(IOPRIO_SET, IOPRIO_WHO_PROCESS, 0, IOPRIO_IDLE);
};

declare const self: Worker;

self.onmessage = async ({ data }: MessageEvent<PassAsked>) => {
  let answer: PassAnswer;
  try {
    (process.platform === "darwin" ? readiedOnDarwin : readiedOnLinux)(
      data.isLeast
    );
    answer = await pass(data.ask);
  } catch (error) {
    answer = { error: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage(answer);
};
