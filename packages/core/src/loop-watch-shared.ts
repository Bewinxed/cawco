/**
 * What a process's loop and its watch on a thread of its own share
 * (loop-watch.ts `watchFromItsOwnThread`, loop-watch-worker.ts).
 */
import { z } from "zod";
import type { LoopOwner } from "./words/loop";

/**
 * A hold whose own share reaches this ends its process (loop-watch-worker.ts:
 * the time the main thread ran its own code or waited at its own asking,
 * never the machine's): the watch says why, keeps what it read in `record`,
 * and kills the process, whose supervisor starts it again.
 */
export interface LoopEnd {
  /** How much of a hold may be the process's own before the process is ended, in ms. */
  afterMs: number;
  /** Where what the watch read goes, for the next process to say ({@link LoopEnded}). */
  record: string;
}

/** What a watch that ended its process kept, for the process after it to say. */
export const LoopEndedSchema = z.object({
  /** When it ended the process (ms epoch). */
  at: z.number(),
  /** The work the loop started last, as it named it (`doing`). */
  doing: z.string(),
  /** How long the loop had been held, in ms. */
  heldMs: z.number(),
  /** The process's memory, as `/proc` said it; empty off Linux. */
  memory: z.string(),
  /** The process's id. */
  pid: z.number(),
  /** The main thread, as `/proc` said it; empty off Linux. */
  thread: z.string(),
  /** Whose loop: "agent", "hub". */
  who: z.string(),
});
export type LoopEnded = z.infer<typeof LoopEndedSchema>;

/** What the loop posts its watch. */
export type WatchdogMessage =
  | {
      kind: "start";
      beat: SharedArrayBuffer;
      doing: SharedArrayBuffer;
      end?: LoopEnd;
      port: number;
      who: LoopOwner;
    }
  | { kind: "section"; id: number; name: string }
  | { kind: "state"; flying: string; phase: string };

/** The shared memory's slots: the loop's beat (ms epoch), the last marked section's id (-1 for none), and 1 once it was left. */
export const BEAT = 0;
export const SECTION = 1;
export const LEFT = 2;

/**
 * The bytes the work the loop started last is named in (`doing`), its
 * length first (a 32-bit count), then its UTF-8; a longer name is cut.
 */
export const DOING_BYTES = 1024;

/** The name the loop wrote last into `doing`'s memory. */
export const readDoing = (buffer: SharedArrayBuffer): string => {
  const length = Math.min(
    new Int32Array(buffer, 0, 1)[0] ?? 0,
    DOING_BYTES - 4
  );
  // A copy: TextDecoder refuses a view of shared memory.
  return new TextDecoder().decode(new Uint8Array(buffer, 4, length).slice());
};

/** Linux's clock ticks per second, in which `/proc` counts CPU time (`getconf CLK_TCK`). */
export const CLOCK_TICKS = 100;

/**
 * A thread's state and the CPU time it has taken, from its
 * `/proc/<pid>/task/<tid>/stat`: after the command's closing paren, its
 * state, then ten fields to `utime` and `stime` (proc(5): "Amount of time
 * that this process has been scheduled in user mode … in kernel mode,
 * measured in clock ticks"). `user` is the thread's own code; `kernel` is
 * the kernel's work on its behalf, a page fault's and memory reclaim's
 * among it; `ticks` both, in {@link CLOCK_TICKS}.
 */
export const threadStat = (
  stat: string
): { kernel: number; state: string; ticks: number; user: number } => {
  const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
  const user = Number(fields[11]);
  const kernel = Number(fields[12]);
  return {
    kernel,
    state: fields[0] ?? "?",
    ticks: user + kernel,
    user,
  };
};
