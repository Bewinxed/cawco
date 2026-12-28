/**
 * A process's own loop, as its log says it (loop-watch.ts, and
 * loop-watch-worker.ts on a thread of its own): a stall once it ended, one
 * that lasts while it lasts, and the end of a process whose loop never came
 * back.
 */

/**
 * Whose loop a line is about, by the thread it measured: the agent's main
 * thread, the hub's, or the hub's views thread (hub views/worker.ts), whose
 * loop is its own.
 */
export type LoopOwner = "agent" | "hub" | "views thread";

export const loopWords = {
  /** A stall the loop's own tick found, once it ended. */
  heldEnded: (who: LoopOwner, ms: number) =>
    `[loop] the ${who}'s loop was held ${Math.round(ms)} ms`,
  /** A stall said from the watch's own thread while it lasts. */
  heldNow: (who: LoopOwner, seconds: number) =>
    `the ${who}'s loop has been held ${seconds} s and still is`,
  /** A loop that runs its timers and takes in nothing, said while it lasts. */
  deafNow: (who: LoopOwner, seconds: number) =>
    `the ${who}'s loop has taken in nothing for ${seconds} s (no socket, file or signal) while its timers run`,
  /** The end of a stall said while it lasted. */
  answersAgain: (who: LoopOwner, seconds: number) =>
    `[loop] the ${who}'s loop answers again after ${seconds} s`,
  /**
   * The main thread on the CPU, with how its time since the last look went
   * when known: the share in its own code, and the share in the kernel on
   * its behalf (a page fault, memory reclaim).
   */
  onCpu: (share?: { kernel: number; user: number }) =>
    `its main thread is on the CPU${share === undefined ? "" : ` (since the last look: ${share.user}% in its own code, ${share.kernel}% in the kernel)`}`,
  /**
   * The main thread in uninterruptible sleep (`D`): a disk's answer, or a
   * kernel lock (build-box's of 2026-10-25 was the NVIDIA driver's, taken in
   * memory reclaim), as where it sleeps and its system call say.
   */
  uninterruptible: (where: string) =>
    `its main thread sleeps uninterruptibly in the kernel${where ? ` (${where})` : ""}`,
  /** The system call the main thread is in, and the file its first argument names. */
  inSyscall: (name: string, file: string) =>
    `in the system call ${name}${file ? ` (${file})` : ""}`,
  /** The main thread blocked in the kernel outside any system call: a page fault. */
  noSyscall: () => "outside any system call (a page fault, or memory reclaim)",
  /** A hold under the watch's own saying, said once it ended, with what the looks during it read. */
  heldSeen: (who: LoopOwner, seconds: number) =>
    `[loop] the ${who}'s loop was held about ${seconds} s; its main thread, as the watch's looks found it`,
  /** The main thread asleep in the kernel. */
  asleep: (
    state: string,
    where: string,
    share?: { kernel: number; user: number }
  ) =>
    `its main thread sleeps in the kernel (state ${state}${where ? `, ${where}` : ""}${share === undefined ? "" : `; since the last look: ${share.user}% in its own code, ${share.kernel}% in the kernel`})`,
  /**
   * Where a hold's time went (loop-watch-worker.ts `Spent`), in ms: its own
   * (its code, and the waits it asked for), and the machine's: the kernel's
   * work on its behalf, the wait for a CPU, and uninterruptible sleep.
   */
  heldSplit: (spent: {
    blocked: number;
    kernel: number;
    own: number;
    waiting: number;
  }) =>
    `${Math.round(spent.own / 1000)} s of it its own (its code, or a wait it asked for), ${Math.round((spent.kernel + spent.waiting + spent.blocked) / 1000)} s the machine's (${Math.round(spent.kernel / 1000)} s in the kernel for it: page faults, memory reclaim; ${Math.round(spent.waiting / 1000)} s waiting for a CPU; ${Math.round(spent.blocked / 1000)} s in uninterruptible sleep)`,
  /** A held loop whose own share has not reached its bound: when the process is ended. */
  endsAtOwn: (who: LoopOwner, seconds: number) =>
    `the ${who} is ended once ${seconds} s of a hold are its own; the machine's time never counts`,
  /** The machine's pressure (Linux PSI, "some avg10"): the share of the last 10 s some task stalled on each. */
  pressure: (share: { cpu: number; io: number; memory: number }) =>
    `the machine's pressure over the last 10 s: memory ${share.memory}%, I/O ${share.io}%, CPU ${share.cpu}%`,
  /** The marked section entered last, and whether it was left. */
  lastSection: (name: string, left: boolean) =>
    `the last marked section entered: ${name}${left ? "" : " (not left)"}`,
  /** The work the loop started last, as it named it. */
  doing: (name: string) => `the work it started last: ${name}`,
  /** The named work the looks during a hold read, each with how many of the looks found it. */
  doingSeen: (seen: string) =>
    `the work it started last, as the looks found it: ${seen}`,
  /** The named work (`doing`) that held the loop longest since the tick before a stall, its runs together. */
  longestWork: (name: string, ms: number) =>
    `the longest named work since the tick before: ${name}, ${Math.round(ms)} ms`,
  /**
   * The loop's minute: its delay's median and 99th percentile, the CPU the
   * main thread and the whole process took as a share of one core, its reads
   * a second (system calls and megabytes, every thread's), its memory, the
   * names that held it longest (named work's time is its own alone, and a
   * marked section's counts beside the work it ran in), and, for the hub, what its admission merged and paused (hub
   * scheduler.ts).
   */
  minute: (vitals: {
    admission?: { merged: number; pausedMs: number; waiting: number };
    heapMb: number;
    mainCpu: number | undefined;
    p50Ms: number;
    p99Ms: number;
    processCpu: number;
    reads?: { mbPerSecond: number; perSecond: number };
    rssMb: number;
    top: string;
    who: LoopOwner;
  }) =>
    `[loop] the ${vitals.who}'s minute: delay p50 ${vitals.p50Ms} ms, p99 ${vitals.p99Ms} ms; CPU ${vitals.mainCpu === undefined ? "" : `main thread ${vitals.mainCpu}%, `}process ${vitals.processCpu}% of a core; ${vitals.reads ? `reads ${vitals.reads.perSecond}/s, ${vitals.reads.mbPerSecond} MB/s; ` : ""}heap ${vitals.heapMb} MB, resident ${vitals.rssMb} MB; held longest by ${vitals.top || "no named work"}${vitals.admission ? `; jobs merged ${vitals.admission.merged}, background ${vitals.admission.pausedMs > 0 ? `paused ${Math.round(vitals.admission.pausedMs / 1000)} s, ${vitals.admission.waiting} waiting` : "never paused"}` : ""}`,
  /** A loop found late by its admission (hub scheduler.ts), which holds its background work back until the loop is under `resumesMs` late. */
  late: (who: LoopOwner, ms: number, waiting: number, resumesMs: number) =>
    `[loop] the ${who}'s loop ran ${Math.round(ms)} ms late: background work pauses (${waiting} waiting) until it is back under ${resumesMs} ms`,
  /** That loop on time again, its background work let go on. */
  onTime: (who: LoopOwner, pausedMs: number, waiting: number) =>
    `[loop] the ${who}'s loop is back on time: background work resumes after ${Math.round(pausedMs / 1000)} s paused (${waiting} waiting)`,
  /** A CPU profile of the main thread begun, and why. */
  profiling: (who: LoopOwner, seconds: number, why: string) =>
    `[loop] profiling the ${who}'s main thread for ${seconds} s (${why})`,
  /** A CPU profile written, and where. */
  profiled: (who: LoopOwner, path: string) =>
    `[loop] the ${who}'s CPU profile is at ${path}: open it in Chrome DevTools' Performance panel, or speedscope.app`,
  /** Why a process profiled itself: its main thread was busy most of the last minute. */
  busyMinute: (percent: number) =>
    `its main thread took ${percent}% of a core over the last minute`,
  /** Why a process profiled itself: every thread of it together was busy over the last minute. */
  busyProcess: (percent: number) =>
    `it took ${percent}% of a core over the last minute, every thread together`,
  /** Why a process profiled itself: the holds its tick said within the last minute passed their budget. */
  holdsPastBudget: (ms: number) =>
    `its loop was held ${ms} ms within the last minute, in holds its tick said`,
  /**
   * A loop held past its bound, its process ended from the watch's own
   * thread so its supervisor starts it again (systemd's `Restart=`,
   * launchd's `KeepAlive`): said once, as the last line it writes.
   */
  ending: (who: LoopOwner, seconds: number, ownSeconds: number) =>
    `[loop] the ${who}'s loop has been held ${seconds} s, ${ownSeconds} s of it its own, past its bound: the ${who} is ended now (SIGKILL), and its service starts it again`,
  /** A phase of a process's start ended (core loop-watch.ts `phase`): how long it took, and how long since the process began. */
  phaseEnded: (
    who: LoopOwner,
    name: string,
    ms: number,
    sinceStartMs: number
  ) =>
    `[${who}] ${name}: done in ${(ms / 1000).toFixed(1)} s, ${(sinceStartMs / 1000).toFixed(1)} s since the process began`,
  /** What the process before this one kept as its watch ended it, said once as this one starts. */
  endedBefore: (who: string, at: string, seconds: number, read: string) =>
    `[loop] the ${who} before this one was ended by its watch at ${at}: its loop had been held ${seconds} s; ${read}`,
};
