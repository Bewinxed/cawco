/**
 * One command run to its end with both of its output streams read whole:
 * the shape every short call (git, systemctl, launchctl, ps, a harness's
 * own CLI) takes before its caller reads the answer its way.
 */

import { lstat } from "node:fs/promises";
import type { Subprocess } from "bun";
import { Effect, Fiber } from "effect";
import { isGone } from "./absent";
import {
  BEAT_MS,
  type Bounded,
  QUIET_MS,
  readWhileLive,
  readWithin,
} from "./bounded";
import { lastOutput } from "./output-tail";
import { processLineage, treeCpuTimes } from "./process-identity";
import { hostEnvironment } from "./session-env";
import { groupLives, type Pid, signalGroup, spawnedPid } from "./signal";
import { spawnTethered, untether } from "./tether";
import { secondsOf } from "./time";
import { unhandled } from "./unhandled";
import { updatesWords } from "./words/updates";
import { systemProgram } from "./workspace-needs";

/** A command that ran to its end: its exit code, what it wrote, and the signal that ended it, if one did. */
export interface Ran {
  code: number;
  signalCode: Subprocess["signalCode"];
  stderr: string;
  stdout: string;
}

/** A command {@link runLive} ran to its end, with what it cost. */
export interface RanLive extends Ran {
  /** The CPU time, in seconds, that it and every process it waited on spent (`wait4`'s rusage); what it left behind unwaited is not in it. */
  cpuSeconds: number;
}

/** `spawn`'s child; a spawn of `program` that failed because folder `cwd` is not there throws naming the folder. */
const spawnedIn = async <T>(
  program: string | undefined,
  cwd: string | undefined,
  spawn: () => T
): Promise<T> => {
  try {
    return spawn();
  } catch (error) {
    if (cwd && isGone(error) && !(await lstat(cwd).catch(() => undefined))) {
      throw new Error(
        `${program} did not start: no folder is at ${cwd}, where it was to run`,
        {
          cause: error,
        }
      );
    }
    throw error;
  }
};

/**
 * Runs `argv` with `env`, `input` its stdin, and reads both streams to their
 * end. A `signal` abort kills it with `killSignal`. `env` is the caller's to
 * name: a Bun spawn without one gets the environment its process started
 * with (scripts/lint/spawn-names-env.grit). A `cwd` that is not there fails
 * naming the folder: Bun's own error names only the program (`ENOENT: no
 * such file or directory, posix_spawn 'git'`), which read as a git the
 * machine lacks when it was a `~/.worktrees` not made yet.
 */
export const runCaptured = async (
  argv: readonly string[],
  options: {
    cwd?: string;
    env: Record<string, string | undefined>;
    /** What it reads on stdin; none, it reads nothing. */
    input?: string;
    killSignal?: NodeJS.Signals;
    signal?: AbortSignal;
  }
): Promise<Ran> => {
  const { input, env, ...spawned } = options;
  const child = await spawnedIn(argv[0], spawned.cwd, () =>
    Bun.spawn([...argv], {
      ...spawned,
      env,
      stdin: input === undefined ? "ignore" : Buffer.from(input),
      stdout: "pipe",
      stderr: "pipe",
    })
  );
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { code, signalCode: child.signalCode, stdout, stderr };
};

/**
 * How long a system tool is given to end: 120 s. The longest one waits by
 * design is a `systemctl --user start|stop` on its job, which systemd ends
 * at the unit's start or stop timeout (SIGKILL on a stop); no CawCo unit
 * sets one, so it is the user manager's default, 90 s
 * (https://www.freedesktop.org/software/systemd/man/latest/systemd-system.conf.html:
 * "DefaultTimeoutStartSec= and DefaultTimeoutStopSec= default to 90 s in the
 * system manager and 90 s in the user manager"). Every other call (launchctl
 * bootstrap, bootout, kickstart, list; systemd-run; lsof; a 3 s sample)
 * answers well inside it. The update helper's own service calls take the
 * same bound (cli binary-apply.ts `SERVICE_TIMEOUT_MS`).
 */
const SYSTEM_TOOL_MS = 120_000;

/**
 * A command as a failure names it: every argument but those that set a value
 * (`--setenv=KEY=value`, `--unit=…`), so what it was handed (an environment's
 * secrets among it) never reaches a log or a machine's row.
 */
const named = (argv: readonly string[]): string =>
  argv.filter((arg) => !arg.includes("=")).join(" ");

/**
 * Runs a system tool in the host's environment and the C locale, so the words
 * it prints parse the same on every machine, given {@link SYSTEM_TOOL_MS} to
 * end. One that has not is stopped, and the call throws naming it: a service
 * manager that does not answer never holds its caller (an update helper's
 * launch, a keeper's handover) for good.
 */
export const runInC = async (argv: readonly string[]): Promise<Ran> => {
  const ran = await readWithin(SYSTEM_TOOL_MS, (signal) =>
    runCaptured(argv, { env: { ...hostEnvironment(), LC_ALL: "C" }, signal })
  );
  switch (ran.kind) {
    case "answered":
      return ran.value;
    case "unanswered":
      throw new Error(
        updatesWords.didNotEnd(named(argv), secondsOf(ran.after))
      );
    default:
      unhandled("read", ran);
  }
};

/*
 * A CHILD RUN WHILE IT LIVES. A command that may start others (an
 * installer's download and its script, a launcher's native binary, git and
 * its helpers) runs as the leader of a process group of its own under the
 * tether (tether.ts `spawnTethered`), so it ends with this process however
 * this process ends, and its whole group is ended when it goes quiet or
 * its caller lets go (signal.ts `signalGroup`). Ending the leader alone
 * left what it started running, holding its output open: `sh -c "curl … &&
 * bash install.sh"` signalled at its pid leaves `bash` and `curl` to
 * finish. An answer to a group ended early is given only once the whole
 * group has gone, so what runs next (an update's put-back) never runs
 * beside it. A leader that ends on its own is answered at once: its end
 * lets the tether's reader go, which asks the rest of its group to end,
 * and what has not ended {@link KILL_AFTER_MS} later is killed
 * ({@link killLeftAfterGrace}), so nothing it left behind outlives it by
 * more than that.
 */

/**
 * How long a group asked to end (SIGTERM) has before it is killed: one
 * quiet spell. Its own clean-up (an installer's, a launcher passing the
 * signal on, a `cawco binary-pins` ending its own installs) shows no sign
 * this could wait on that a process spinning past the signal would not
 * show too, so it is given the spell anything is given to show life.
 */
const KILL_AFTER_MS = QUIET_MS;

/** Each group this process leads that still runs, by its leader: what it ends when it is asked to end ({@link endEveryGroup}). */
const liveGroups = new Map<
  Pid,
  { readonly end: () => void; readonly gone: Fiber.Fiber<unknown> }
>();

/** Sends `sig` to what still runs of `leader`'s group, saying so when it cannot be sent. Never throws. */
const sendGroup = (leader: Pid, sig: NodeJS.Signals): void => {
  try {
    signalGroup(leader, sig);
  } catch (error) {
    console.warn(
      `[run] the process group ${leader} could not be sent ${sig}: ${error instanceof Error ? error.message : String(error)}`
    );
  }
};

/** Whether anything of `leader`'s group still runs; one the kernel will not answer for is taken as gone. */
const groupRuns = (leader: Pid): boolean => {
  try {
    return groupLives(leader);
  } catch {
    return false;
  }
};

/** Each group whose leftovers wait out their grace ({@link killLeftAfterGrace}), by its leader, with the timer that kills them. */
const inGrace = new Map<Pid, ReturnType<typeof setTimeout>>();

/** Whether this process kills, at its exit, what is left of each group still in its grace. */
let killsAtExit = false;

/**
 * What still runs of `leader`'s group, asked to end now, killed
 * {@link KILL_AFTER_MS} later: one timer, off its caller's path, and none
 * when nothing of the group runs now. At the timer the group is killed only
 * while a member that started by the ask is still in it. Such a member
 * holds the group's id, which the kernel hands to no other process while a
 * member lives (signal.ts `signalOwnGroup`), so the id is still this
 * group's and not another's that took it after this one ended. Start times
 * are read to the second, so a group that took the id within the same
 * second as the ask would pass as this one: that takes every pid the
 * system has to be handed out in that second. Never throws.
 */
const killLeftAfterGrace = (leader: Pid): void => {
  if (!groupRuns(leader)) {
    return;
  }
  const askedSeconds = Math.floor(Date.now() / 1000);
  const timer = setTimeout(() => {
    inGrace.delete(leader);
    if (!groupRuns(leader)) {
      return;
    }
    processLineage()
      .then((rows) => {
        if (
          rows.some(
            (row) => row.pgid === leader && row.startSeconds <= askedSeconds
          )
        ) {
          sendGroup(leader, "SIGKILL");
        }
      })
      .catch((error: unknown) => {
        console.warn(
          `[run] what was left of the process group ${leader} could not be read: ${error instanceof Error ? error.message : String(error)}`
        );
      });
  }, KILL_AFTER_MS);
  // The timer holds no process open: one that exits first kills what is
  // left at its exit ({@link killInGraceAtExit}).
  timer.unref();
  clearTimeout(inGrace.get(leader));
  inGrace.set(leader, timer);
  if (!killsAtExit) {
    killsAtExit = true;
    process.once("exit", killInGraceAtExit);
  }
};

/**
 * At this process's exit, what is left of each group still in its grace is
 * killed then, since its timer will not run. Synchronous, as an `exit`
 * handler must be: the group is signalled while a member of it runs, and
 * within the grace its id is still this group's, as no pid that is a live
 * group's id is handed out and the group ended no more than one grace ago.
 */
const killInGraceAtExit = (): void => {
  for (const leader of inGrace.keys()) {
    if (groupRuns(leader)) {
      sendGroup(leader, "SIGKILL");
    }
  }
  inGrace.clear();
};

/** Every process in `leader`'s group ended: asked, then killed {@link KILL_AFTER_MS} later if any of it still runs ({@link killLeftAfterGrace}). Never throws. */
const endWholeGroup = (leader: Pid): void => {
  sendGroup(leader, "SIGTERM");
  killLeftAfterGrace(leader);
};

/**
 * Waits for `gone`, a group's own end: its kill comes {@link KILL_AFTER_MS}
 * after it was asked, and its pipes close then, unless something it
 * started left the group holding them; that one is not waited on past a
 * second spell.
 */
const awaitGone = async (gone: Fiber.Fiber<unknown>): Promise<void> => {
  await readWithin(2 * KILL_AFTER_MS, () =>
    Effect.runPromise(Fiber.await(gone))
  );
};

/** When a watch looks first: most commands (a git read, a lookup) are over by then, and are never looked at. */
const FIRST_LOOK_MS = 1000;

/**
 * Calls `alive` each beat that a process `times` names (pid to CPU time
 * used) has spent CPU time since the beat before, or a process is there
 * that was not then: work silent by nature is alive while it works. Looks
 * once after {@link FIRST_LOOK_MS}, then each `BEAT_MS`; stops when `signal`
 * aborts.
 */
export const watchCpu = (
  times: () => Promise<ReadonlyMap<number, number>>,
  alive: () => void,
  signal: AbortSignal
): void => {
  let last: ReadonlyMap<number, number> = new Map();
  const look = async (): Promise<void> => {
    const now = await times().catch(() => new Map<number, number>());
    for (const [pid, used] of now) {
      const before = last.get(pid);
      if (before === undefined || used > before) {
        alive();
        break;
      }
    }
    last = now;
  };
  const beat = setInterval(() => {
    look().catch(() => undefined);
  }, BEAT_MS);
  beat.unref();
  const first = setTimeout(() => {
    look().catch(() => undefined);
  }, FIRST_LOOK_MS);
  first.unref();
  signal.addEventListener(
    "abort",
    () => {
      clearInterval(beat);
      clearTimeout(first);
    },
    { once: true }
  );
};

/**
 * Calls `alive` each beat that `leader`'s group or a process it started
 * has spent CPU time since the beat before, or a process is there that was
 * not then ({@link watchCpu}): a worker silent by nature (`git status` on a
 * large tree, a repack, an upload, an install a child runs in a group of
 * its own) is alive while it works. Stops when `signal` aborts.
 */
export const watchTreeCpu = (
  leader: number,
  alive: () => void,
  signal: AbortSignal
): void => watchCpu(() => treeCpuTimes(leader), alive, signal);

/** The environment variable a run's stdin text rides to the shell that pipes it in ({@link runLive}). */
const INPUT_VARIABLE = "CAWCO_RUN_INPUT";

/** Where a line ends: a progress line is ended by the `\r` that draws the next one over it. */
const LINE_END = /\r\n|\r|\n/u;

/** A stream read to its end, `heard` told of each chunk and `line` of each line as they come, kept whole or as its tail. */
const readHeard = async (
  stream: ReadableStream<Uint8Array>,
  heard: () => void,
  keep: "whole" | "tail",
  line: ((text: string) => void) | undefined
): Promise<string> => {
  const decoder = new TextDecoder();
  let kept = "";
  let partial = "";
  const take = (text: string): void => {
    kept = keep === "tail" ? lastOutput(kept + text) : kept + text;
    if (!line) {
      return;
    }
    const lines = (partial + text).split(LINE_END);
    partial = lastOutput(lines.pop() ?? "");
    for (const one of lines) {
      line(one);
    }
  };
  for await (const chunk of stream) {
    heard();
    take(decoder.decode(chunk, { stream: true }));
  }
  take(decoder.decode());
  if (line && partial) {
    line(partial);
  }
  return kept;
};

/**
 * Runs `argv` as its process group's leader with `env` (and `cwd`), both
 * output streams read, for as long as it lives (bounded.ts
 * `readWhileLive`): alive at each chunk it writes and, each `BEAT_MS`,
 * when its group or a process it started has spent CPU time. Quiet for `QUIET_MS`, it answers
 * `unanswered`; let go by `signal`, the abort is thrown on. Either way its
 * whole group is ended (SIGTERM, then SIGKILL {@link KILL_AFTER_MS} later)
 * and gone before the answer: nothing it started runs on past it.
 *
 * `input` is what it reads on stdin (none, it reads nothing); `keep`
 * "tail" keeps the last `OUTPUT_TAIL_KEPT` characters of each stream,
 * "whole" (the default) all of it; `line` hears each line of either stream
 * as it comes, a progress line ({@link LINE_END}) as it is drawn over.
 */
export const runLive = async (
  argv: readonly string[],
  options: {
    cwd?: string;
    env: Record<string, string | undefined>;
    input?: string;
    keep?: "whole" | "tail";
    line?: (text: string) => void;
    signal?: AbortSignal;
  }
): Promise<Bounded<RanLive>> => {
  const { input, keep = "whole", line } = options;
  // Ends once the group's run has settled, however it ended; none ran yet.
  let gone: Fiber.Fiber<unknown> = Effect.runFork(Effect.void);
  const read = (signal: AbortSignal, alive: () => void): Promise<RanLive> => {
    // The tether holds stdin, so text for it is piped in by a shell of the
    // group's own, from a variable the command it runs does not see.
    const fed =
      input === undefined
        ? argv
        : [
            systemProgram("sh"),
            "-c",
            `printf '%s' "$${INPUT_VARIABLE}" | { unset ${INPUT_VARIABLE}; exec "$@"; }`,
            "sh",
            ...argv,
          ];
    const child = spawnTethered(fed, {
      env:
        input === undefined
          ? options.env
          : { ...options.env, [INPUT_VARIABLE]: input },
      ...(options.cwd ? { cwd: options.cwd } : {}),
      stdout: "pipe",
      stderr: "pipe",
    });
    const leader = spawnedPid(child);
    const watching = new AbortController();
    if (leader) {
      watchTreeCpu(leader, alive, watching.signal);
    }
    const end = (): void => {
      if (leader) {
        endWholeGroup(leader);
      }
      untether(child.stdin);
    };
    const work = Promise.all([
      readHeard(child.stdout, alive, keep, line),
      readHeard(child.stderr, alive, keep, line),
      child.exited,
    ]).finally(() => {
      watching.abort();
      signal.removeEventListener("abort", end);
      untether(child.stdin);
      if (leader) {
        liveGroups.delete(leader);
        // Ended early, `end` has set its own; ended on its own, what it
        // left that took no notice of the tether's SIGTERM.
        if (!signal.aborted) {
          killLeftAfterGrace(leader);
        }
      }
    });
    // The run's settling, waited on and never failing: its outcome is the caller's.
    const settled = Effect.runFork(Effect.exit(Effect.promise(() => work)));
    gone = settled;
    if (leader) {
      liveGroups.set(leader, { end, gone: settled });
    }
    if (signal.aborted) {
      end();
    } else {
      signal.addEventListener("abort", end, { once: true });
    }
    return work.then(([stdout, stderr, code]) => {
      // Ended by the caller's let-go: its abort, not what the group said as
      // it was killed (readWhileLive throws it on; a quiet spell's is its own).
      signal.throwIfAborted();
      return {
        code,
        cpuSeconds: Number(child.resourceUsage()?.cpuTime.total ?? 0) / 1e6,
        signalCode: child.signalCode,
        stdout,
        stderr,
      };
    });
  };
  try {
    const ran = await readWhileLive(
      read,
      options.signal ? { signal: options.signal } : {}
    );
    if (ran.kind === "unanswered") {
      await awaitGone(gone);
    }
    return ran;
  } catch (error) {
    await awaitGone(gone);
    throw error;
  }
};

/**
 * Ends every group this process leads that still runs, and waits until
 * each has gone: what a `cawco binary-pins` asked to end does before it
 * exits (cli.ts), so the installs it started end with it, not after it.
 */
export const endEveryGroup = async (): Promise<void> => {
  const running = [...liveGroups.values()];
  for (const group of running) {
    group.end();
  }
  await Promise.all(running.map((group) => awaitGone(group.gone)));
};
