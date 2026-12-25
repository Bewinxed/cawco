/**
 * The thread a folder is cloned on (tree-clone.ts asks it, tree-clone-parts.ts
 * says in what parts), by macOS's own calls: clonefile(2)
 * (<sys/clonefile.h>) and, on a disk that can't clone, copyfile(3)
 * (<copyfile.h>). Each call holds this thread and no other. Shipped in the
 * binary as scripts/binary/tree-clone-worker.ts.
 */
import { dlopen, FFIType, ptr, read } from "bun:ffi";
import { availableParallelism } from "node:os";
import {
  type CloneAsk,
  type CloneCalls,
  type CloneSaid,
  cloneParts,
  type Done,
} from "./tree-clone-parts";

/** What the thread answers one {@link CloneAsk}. */
export type CloneAnswer = CloneSaid | { code?: string; error: string };

/** `CLONE_NOFOLLOW` and `CLONE_ACL`: a link as the link, and the access list too. */
const CLONE_FLAGS = 0x1 + 0x4;
/** `COPYFILE_ACL`, `COPYFILE_STAT` and `COPYFILE_XATTR`, together `COPYFILE_METADATA`. */
const METADATA = 0x1 + 0x2 + 0x4;
/** `COPYFILE_CLONE`, which copies what can't be cloned, `COPYFILE_RECURSIVE`, and `COPYFILE_ACL`, which it leaves out by itself. */
const COPY_FLAGS = 0x1 + 0x80_00 + 0x1_00_00_00;

/** `errno` (<sys/errno.h>): what is gone, what no other try would clone, and a disk or a share of it used up. */
const ENOENT = 2;
const CANNOT_CLONE: ReadonlySet<number> = new Set([18, 45]);
const NO_ROOM: ReadonlyMap<number, string> = new Map([
  [28, "ENOSPC"],
  [69, "EDQUOT"],
]);

const open = () =>
  dlopen("libSystem.B.dylib", {
    clonefile: {
      args: [FFIType.ptr, FFIType.ptr, FFIType.u32] as const,
      returns: FFIType.i32,
    },
    copyfile: {
      args: [FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.u32] as const,
      returns: FFIType.i32,
    },
    __error: { args: [] as const, returns: FFIType.ptr },
  }).symbols;

const cString = (path: string): Buffer => Buffer.from(`${path}\0`);

const systemCalls = (): CloneCalls => {
  const system = open();
  /** What a call that answered `code` did. */
  const done = (code: number): Done => {
    if (code === 0) {
      return "done";
    }
    const at = system.__error();
    const errno = at ? read.i32(at, 0) : 0;
    const full = NO_ROOM.get(errno);
    if (full) {
      throw Object.assign(new Error(`${full}: no space left on device`), {
        code: full,
      });
    }
    if (errno === ENOENT) {
      return "gone";
    }
    return CANNOT_CLONE.has(errno) ? "unclonable" : "refused";
  };
  const copied = (from: string, to: string, flags: number): number =>
    system.copyfile(ptr(cString(from)), ptr(cString(to)), null, flags);
  return {
    clone: (from, to) =>
      done(system.clonefile(ptr(cString(from)), ptr(cString(to)), CLONE_FLAGS)),
    copy: (from, to) => done(copied(from, to, COPY_FLAGS)),
    finish: (from, to) => {
      // One gone meanwhile leaves the folder as it was made, its owner's.
      copied(from, to, METADATA);
    },
  };
};

declare const self: Worker;

let calls: CloneCalls | undefined;

self.onmessage = async ({ data }: MessageEvent<CloneAsk>) => {
  let answer: CloneAnswer;
  try {
    calls ??= systemCalls();
    answer = await cloneParts(data, calls, {
      cores: availableParallelism(),
      rest: (ms) => Bun.sleep(ms),
    });
  } catch (error) {
    answer = {
      error: error instanceof Error ? error.message : String(error),
      ...(error instanceof Error &&
      "code" in error &&
      typeof error.code === "string"
        ? { code: error.code }
        : {}),
    };
  }
  self.postMessage(answer);
};
