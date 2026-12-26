import { spawn } from "node:child_process";
import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { QUIET_MS } from "@cawco/core/bounded";
import {
  type CONTROL_RUN_COMMAND,
  type CommandQueue,
  type CommandResult,
  type CommandRun,
  QUEUE_MARKER,
  QUEUE_SLOTS,
  QUEUE_WAIT_MAX_MS,
  type QueueSlot,
} from "@cawco/core/commands/controls";
import type { ControlArgs } from "@cawco/core/control-table";
import { lookUntil } from "@cawco/core/effect/poll";
import {
  BACKGROUND_SHELL,
  HEAVY_SLOT_ENV,
  machinePlace,
  SlotWaitStopped,
  takeSlot,
} from "@cawco/core/heavy-slots";
import { recordedPool } from "@cawco/core/object-pool";
import { lastOutput } from "@cawco/core/output-tail";
import { scratchGitEnv } from "@cawco/core/paths/roots";
import { workspaceScratchDir } from "@cawco/core/paths/workspace";
import { treeCpuTimes } from "@cawco/core/process-identity";
import { watchCpu, watchTreeCpu } from "@cawco/core/run-captured";
import {
  repositoryConfigProblem,
  SAFE_GIT_ENV,
  SAFE_GIT_SHELL,
} from "@cawco/core/safe-git";
import { hostEnvironment } from "@cawco/core/session-env";
import { shellQuote } from "@cawco/core/shell-quote";
import { signalGroup, spawnedPid } from "@cawco/core/signal";
import { DAY_MS, secondsOf } from "@cawco/core/time";
import { queueWords } from "@cawco/core/words/queue";
import type { WorkspaceRef } from "@cawco/core/workspace/controls";
import { systemProgram } from "@cawco/core/workspace-needs";
import { quote } from "@cawco/providers/quote";
import { Effect } from "effect";
import type { AgentPorts } from "./agent-ports";
import { whileSandboxDown } from "./boundary/control";
import { ensureBoundary } from "./boundary/ensure";
import { hostPidOf } from "./boundary/processes";
import { agentCommandStarted } from "./boundary/work";
import { runPromise } from "./daemon-runtime";
import { fillLanded } from "./host-store-fill";
import { copyPathSync, inCopySync, viewRunning } from "./layer";
import { fromPromise } from "./rejected";
import { type DenyPaths, denyPathspecs, shimPaths } from "./worktree-guard";

/** The most a command may write, stdout and stderr together, in bytes, unless its caller names its own ({@link OwnRun.outputLimit}). */
const OUTPUT_LIMIT = 8 * 1024 * 1024;

/** A command that wrote more than it may: it was ended, and its output dropped. */
export class OutputOverflow extends Error {
  readonly limit: number;
  constructor(limit: number, cmd: string) {
    super(`Command output passed ${limit} bytes: ${quote(cmd)}`);
    this.name = "OutputOverflow";
    this.limit = limit;
  }
}

/** What a command the agent runs on its own account ({@link runHubCommand}) asks past the rest. */
interface OwnRun {
  /** Names a command that takes a heavy-work slot. */
  readonly heavy?: string;
  /** The most it may write, in bytes: {@link OUTPUT_LIMIT} when none is named. */
  readonly outputLimit?: number;
}

/**
 * A command's limit as its caller names it (ms of its own work); none, it
 * runs while it lives: each line it writes and each beat its group spends
 * CPU time is a sign of life, and one quiet for `QUIET_MS` is stopped, as
 * is one whose caller lets it go.
 */
type Limit = number | null | undefined;

/**
 * How long a stopped command's process group has between SIGTERM and
 * SIGKILL: one quiet spell, as every group CawCo ends (core
 * run-captured.ts `runLive`).
 */
const KILL_AFTER_MS = QUIET_MS;

/**
 * Calls `alive` each beat that what executor `executor` runs inside workspace
 * `id`'s boundary has spent CPU time (core `watchCpu`): a git read of a large
 * tree, an install that links, a build, silent by nature. Its processes are
 * the runner's, so the executor's own tree shows none of it.
 */
const watchInside = (
  id: string,
  executor: number,
  alive: () => void,
  signal: AbortSignal
): void => {
  let leader: number | undefined;
  watchCpu(
    async () => {
      leader ??= await hostPidOf(id, executor);
      return leader === undefined ? new Map() : await treeCpuTimes(leader);
    },
    alive,
    signal
  );
};

/** How long a cancel for a run not running yet is kept for that run to come up. */
const EARLY_CANCEL_KEPT_MS = DAY_MS;

/** Why the runner ended a command itself. */
type Stop = "expired" | "overflowed" | "cancelled";

/** A command still running: the run the hub named it, what it is in words, and how it is ended. */
interface Running {
  readonly runId: string | undefined;
  readonly stop: (why: Stop) => void;
  /** The command as {@link shownCommand} shows it. */
  readonly words: string;
}

/** Every command still running. */
const live = new Set<Running>();

/** Every command the hub asked of this machine still running, in words: what the agent's hold on idle sleep counts (awake.ts). */
export const commandsRunning = (): string[] =>
  [...live].map((running) => running.words);

/**
 * Runs cancelled before they ran (queued behind another command in their
 * directory, or starting their boundary), by id, with when the cancel came.
 */
const cancelledEarly = new Map<string, number>();

/** A run the hub follows ({@link CommandRun}), with where each change of its wait is told. */
type Followed = CommandRun & {
  readonly ports: Pick<AgentPorts, "commandQueue">;
};

/**
 * `CONTROL_CANCEL_COMMAND`: stops the run the hub named `runId`, which then
 * answers `cancelled`. A run not running yet is kept cancelled: it answers
 * `cancelled` as it comes up, without starting. Answers whether it was running.
 */
export function cancelCommand(runId: string): boolean {
  for (const running of live) {
    if (running.runId === runId) {
      running.stop("cancelled");
      return true;
    }
  }
  const now = Date.now();
  for (const [id, at] of cancelledEarly) {
    if (now - at > EARLY_CANCEL_KEPT_MS) {
      cancelledEarly.delete(id);
    }
  }
  cancelledEarly.set(runId, now);
  return false;
}

/** Whether `name` is one of the queue slots a marker can name. */
const isQueueSlot = (name: string): name is QueueSlot =>
  Object.hasOwn(QUEUE_SLOTS, name);

/** The slots only the runner itself waits for: no command's marker opens them. */
const RUNNER_SLOTS: ReadonlySet<QueueSlot> = new Set(["folder", "boundary"]);

/** `CAWCO-QUEUE wait <slot>: <holders>` or `CAWCO-QUEUE held <slot>`. */
const QUEUE_LINE = new RegExp(
  `^${QUEUE_MARKER} (wait|held) (${Object.keys(QUEUE_SLOTS)
    .filter(isQueueSlot)
    .filter((slot) => !RUNNER_SLOTS.has(slot))
    .join("|")})(?:: (.*))?$`,
  "u"
);

/** One run's wait, to the hub under its id; nothing for a run the hub did not name. */
const tellWait = (
  run: Followed | undefined,
  queue: CommandQueue | null
): void => {
  run?.ports.commandQueue({ kind: "command_queue", runId: run.id, queue });
};

/** The run the hub named in a command's arguments, with where its waits are told; none when it named none. */
const followedOf = (
  run: CommandRun | null | undefined,
  ports: Pick<AgentPorts, "commandQueue">
): Followed | undefined => (run ? { ...run, ports } : undefined);

/**
 * The command each folder runs now: the machine runs a folder's commands one
 * after another (session.ts `dispatch`), and one queued behind names it.
 */
const folderRunning = new Map<string, { cmd: string; since: number }>();

/** A command as a waiter's words show it: its first line, without the safe-git preamble. */
const shownCommand = (cmd: string): string => {
  const own = cmd.startsWith(SAFE_GIT_SHELL)
    ? cmd.slice(SAFE_GIT_SHELL.length)
    : cmd;
  return quote(own);
};

/** How long a command has run, as a waiter's words say it. */
const runningFor = (since: number): string => {
  const seconds = Math.round((Date.now() - since) / 1000);
  return seconds < 120 ? `${seconds} s` : `${Math.round(seconds / 60)} min`;
};

/**
 * A `CONTROL_RUN_COMMAND` in its folder's line (session.ts `dispatch`), its
 * args as the hub sent them. One `behind` another there tells the hub at
 * once, naming the command running there and for how long: before
 * 2026-10-16 a check queued behind another command in its workspace waited
 * with nothing said. `start` as its turn comes ends that wait; `end` as it
 * finishes frees the folder.
 */
export function folderTurn(
  [folder, cmd, , , asked]: ControlArgs<typeof CONTROL_RUN_COMMAND>,
  behind: boolean,
  ports: Pick<AgentPorts, "commandQueue">
): { end: () => void; start: () => void } {
  const run = followedOf(asked, ports);
  if (behind) {
    const ahead = folderRunning.get(folder);
    tellWait(run, {
      slot: "folder",
      holders: ahead
        ? `\`${shownCommand(ahead.cmd)}\`, running ${runningFor(ahead.since)}`
        : "an earlier command there",
    });
  }
  const mine = { cmd, since: 0 };
  return {
    start: () => {
      if (behind) {
        tellWait(run, null);
      }
      mine.since = Date.now();
      folderRunning.set(folder, mine);
    },
    end: () => {
      if (folderRunning.get(folder) === mine) {
        folderRunning.delete(folder);
      }
    },
  };
}

/**
 * The executor of `workspace`'s boundary, started or found ({@link
 * ensureBoundary}); the time it takes is the run's wait, told to the hub as
 * it begins and cleared as it ends, for nothing else says what it waits on
 * then. A boundary already up answers in the same turn, and its wait goes
 * and clears together.
 */
const boundaryExec = async (
  workspace: WorkspaceRef,
  run: Followed | undefined
): Promise<string> => {
  tellWait(run, { slot: "boundary", holders: "" });
  try {
    return (await ensureBoundary(workspace)).exec;
  } finally {
    tellWait(run, null);
  }
};

/**
 * What runs `cmd`: inside `workspace`'s boundary, through its executor;
 * anywhere else, `/bin/sh -c`.
 */
const commandLine = async (
  cmd: string,
  workspace: WorkspaceRef | null | undefined,
  run: Followed | undefined
): Promise<[string, string[]]> =>
  workspace
    ? [await boundaryExec(workspace, run), [cmd]]
    : [systemProgram("sh"), ["-c", cmd]];

/**
 * The command's clock: its limit counts only the time no slot wait is open.
 * While one is, the work timer stands and the queue timer runs, over every
 * wait of the command together, up to `queueMaxMs`. With no limit named,
 * the work timer is a quiet spell (`QUIET_MS`), set again by each sign of
 * life ({@link heard}): a line it writes, a beat its group spent CPU time.
 */
const commandClock = (
  limitMs: number | undefined,
  queueMaxMs: number,
  expire: (why: string) => void,
  report: (queue: CommandQueue | null) => void
) => {
  /** Open waits by slot, with what their last marker said. */
  const waits = new Map<QueueSlot, CommandQueue>();
  let workLeft = limitMs ?? QUIET_MS;
  let queueLeft = queueMaxMs;
  let since = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** The wait the status shows: the latest opened. */
  const showing = (): CommandQueue | null => [...waits.values()].at(-1) ?? null;
  const arm = () => {
    clearTimeout(timer);
    since = Date.now();
    timer =
      waits.size === 0
        ? setTimeout(() => expire(""), workLeft)
        : setTimeout(() => {
            const queue = showing();
            expire(
              `\nCawCo: this command waited ${Math.round(queueMaxMs / 1000)} s in slot queues, the most it may, and was stopped${queue ? `: still ${queueWords(queue)}` : ""}.\n`
            );
          }, queueLeft);
  };
  const spend = () => {
    const spent = Date.now() - since;
    if (waits.size === 0) {
      workLeft = Math.max(0, workLeft - spent);
    } else {
      queueLeft = Math.max(0, queueLeft - spent);
    }
  };
  arm();
  return {
    /** A sign of life: with no limit named, the quiet spell starts again. */
    heard() {
      if (limitMs !== undefined || waits.size > 0) {
        return;
      }
      workLeft = QUIET_MS;
      arm();
    },
    /** One line of output: a queue marker opens or closes a wait. */
    line(text: string) {
      const marker = QUEUE_LINE.exec(text);
      if (!marker) {
        return;
      }
      const [, change, slot] = marker;
      if (!(slot && isQueueSlot(slot))) {
        return;
      }
      if (change === "held" && !waits.has(slot)) {
        return;
      }
      // What ran so far is spent from the phase it ran in; the timer then
      // runs for what is left of the phase the line leaves it in.
      spend();
      waits.delete(slot);
      if (change === "wait") {
        // A repeat moves it last: the status shows its newest words.
        waits.set(slot, { slot, holders: marker[3] ?? "" });
      }
      arm();
      report(showing());
    },
    stop() {
      clearTimeout(timer);
      if (waits.size > 0) {
        waits.clear();
        report(null);
      }
    },
  };
};

const CARRIAGE_RETURN = /\r$/u;

/** Splits a stream into whole lines for `each`, holding a partial last one. */
const lines = (each: (line: string) => void) => {
  let partial = "";
  return (chunk: Buffer) => {
    const text = partial + chunk.toString("utf8");
    const parts = text.split("\n");
    partial = lastOutput(parts.pop() ?? "");
    for (const part of parts) {
      each(part.replace(CARRIAGE_RETURN, ""));
    }
  };
};

/**
 * Runs `go` under one of the machine's heavy-work slots (core
 * heavy-slots.ts), taken for `who` and let go as it ends: what a stage
 * clone's install runs under, so a machine runs no more of them, and of
 * every other heavy run (`bun run check`, a probe run), than it has room
 * for. `go` gets the lease's words, for the command's environment
 * ({@link HEAVY_SLOT_ENV}): what it runs takes no slot of its own. A run past the slots waits in line in
 * the order it came, each change of its wait told to the hub under the
 * run's id as the `heavy` slot; its limit's clock has not started then
 * ({@link spawned} starts it). A cancel while it waits ({@link cancelCommand})
 * ends the wait, and it answers `cancelled`; a wait past the run's
 * `queueMaxMs` fails it, naming who held every slot.
 */
const underSlot = async (
  who: string,
  run: Followed | undefined,
  go: (words: string) => Promise<CommandResult>
): Promise<CommandResult> => {
  const stop = new AbortController();
  const waiting: Running = {
    runId: run?.id,
    words: who,
    stop: () => stop.abort(),
  };
  live.add(waiting);
  let told = false;
  let lease: Awaited<ReturnType<typeof takeSlot>>;
  try {
    lease = await takeSlot(machinePlace(), who, {
      who,
      signal: stop.signal,
      waitMs: run?.queueMaxMs ?? QUEUE_WAIT_MAX_MS,
      say: (line) => console.info(`[heavy-slot] ${line}`),
      waiting: (holders) => {
        told = true;
        tellWait(run, { slot: "heavy", holders });
      },
    });
  } catch (error) {
    if (error instanceof SlotWaitStopped) {
      return CANCELLED;
    }
    return {
      exitCode: 124,
      stdout: "",
      stderr: `CawCo: the command did not run: ${error instanceof Error ? error.message : String(error)}.\n`,
    };
  } finally {
    live.delete(waiting);
    if (told) {
      tellWait(run, null);
    }
  }
  try {
    return await go(lease.words);
  } finally {
    lease.release();
  }
};

/**
 * `CONTROL_RUN_COMMAND`: runs `cmd` in `cwd` on this machine, killed with its
 * whole process group after `timeoutMs` of its own work, or, with none
 * named, once it has gone a quiet spell with no line and no CPU time
 * (exit 124): the
 * clock stands while the command waits for a shared machine slot
 * ({@link commandClock}), and a command whose waits pass the run's
 * `queueMaxMs` (the hub sends {@link QUEUE_WAIT_MAX_MS}; a run the hub did
 * not name waits that long too) is killed the same way, its stderr saying
 * who held the slot. Each change of its wait goes to the hub under the
 * run's `id`.
 * Answers complete stdout and complete stderr; a command that writes more
 * than {@link OUTPUT_LIMIT} bytes across both is killed the same way and
 * rejects. A run the hub cancels ({@link cancelCommand}) is ended the same
 * way and answers `cancelled`.
 *
 * Every command the runner ends itself ends one way: SIGTERM to its process
 * group, then SIGKILL to what is left of it {@link KILL_AFTER_MS} later. The
 * TERM comes first because a workspace's executor passes it on to the
 * command's own group inside the boundary (its trap), which a KILL to the
 * executor never reaches.
 *
 * Given a `workspace`, the command runs inside that workspace's boundary,
 * through the executor its sessions' shell commands run through: the same
 * sandbox, the same scratch dir as `$TMPDIR`, the same pid namespace. A boundary this
 * machine cannot start rejects with its reason; the command never runs
 * outside it.
 *
 * A heavy run starts only under one of the machine's heavy-work slots
 * ({@link underSlot}): a command its caller here names `heavy`
 * (stage-clone.ts's install), in these words. Its shell first puts itself, and so all it runs, at nice 10
 * and, on Linux, the idle I/O class (core `BACKGROUND_SHELL`): inside a boundary that
 * is the runner's shell in the sandbox, which the executor outside it never
 * reaches.
 */
export async function runFollowedCommand(
  ...[cwd, cmd, timeoutMs, workspace, run, ports]: [
    ...ControlArgs<typeof CONTROL_RUN_COMMAND>,
    ports: Pick<AgentPorts, "commandQueue">,
  ]
): Promise<CommandResult> {
  return await runCommand(
    cwd,
    cmd,
    timeoutMs,
    workspace,
    followedOf(run, ports)
  );
}

/**
 * {@link runFollowedCommand} for a command the agent runs on its own account
 * (no run the hub follows, so no wait to tell it), `own` naming what it asks
 * of its own ({@link OwnRun}). One that writes more than it may rejects with
 * an {@link OutputOverflow}.
 */
export async function runHubCommand(
  cwd: string,
  cmd: string,
  timeoutMs: Limit,
  workspace?: WorkspaceRef | null,
  own?: OwnRun
): Promise<CommandResult> {
  return await runCommand(cwd, cmd, timeoutMs, workspace, undefined, own);
}

async function runCommand(
  cwd: string,
  cmd: string,
  timeoutMs: Limit,
  workspace: WorkspaceRef | null | undefined,
  named: Followed | undefined,
  { heavy, outputLimit = OUTPUT_LIMIT }: OwnRun = {}
): Promise<CommandResult> {
  if (named?.moves !== undefined) {
    if (!workspace) {
      throw new Error("runCommand moves a worktree only in a workspace.");
    }
    return await movedCommand(cwd, cmd, timeoutMs, workspace, named);
  }
  const [file, args] = await commandLine(
    heavy === undefined ? cmd : `${BACKGROUND_SHELL}${cmd}`,
    workspace,
    named
  );
  // Cancelled while it waited its turn or its boundary: it never starts.
  if (named && cancelledEarly.delete(named.id)) {
    return CANCELLED;
  }
  const start = (env: Record<string, string>) =>
    spawned({
      file,
      args,
      cwd,
      cmd,
      env,
      outputLimit,
      timeoutMs,
      workspace,
      named,
    });
  try {
    return heavy === undefined
      ? await start({})
      : await underSlot(heavy, named, (words) =>
          start({ [HEAVY_SLOT_ENV]: words })
        );
  } finally {
    // A landing's push: whatever it answered, the host's bun store is filled
    // from what the branch holds on origin now, in the background
    // (host-store-fill.ts).
    const landsOn = named?.landsOn;
    if (workspace && landsOn) {
      fillLanded(workspace, landsOn).catch((error: unknown) =>
        console.warn(
          `[stores] the host's bun store was not filled from ${landsOn} after ${workspace.id}'s landing: ${error instanceof Error ? error.message : String(error)}`
        )
      );
    }
  }
}

const CANCELLED: CommandResult = {
  cancelled: true,
  exitCode: 143,
  stdout: "",
  stderr: "",
};

/** One command as {@link runHubCommand} runs it: `file` and `args` in `cwd`, `env` over the host's. */
interface Spawned {
  readonly args: readonly string[];
  readonly cmd: string;
  readonly cwd: string;
  readonly env: Readonly<Record<string, string>>;
  readonly file: string;
  readonly named: Followed | undefined;
  readonly outputLimit: number;
  readonly timeoutMs: Limit;
  readonly workspace: WorkspaceRef | null | undefined;
}

/** {@link runHubCommand}'s run of one process, its clock, limits and cancel as it says. */
const spawned = ({
  args,
  cmd,
  cwd,
  env,
  file,
  named,
  outputLimit,
  timeoutMs,
  workspace,
}: Spawned): Promise<CommandResult> =>
  // The promise edge of the command's run: its close, or why it could not run.
  runPromise(
    Effect.callback<CommandResult, unknown>((resume) => {
      const child = spawn(file, args, {
        cwd,
        detached: true,
        // The executor enters the boundary in `$PWD`: it names `cwd`.
        env: { ...hostEnvironment(), ...env, PWD: cwd },
        stdio: ["ignore", "pipe", "pipe"],
      });
      const stdout: Buffer[] = [];
      const stderr: Buffer[] = [];
      let written = 0;
      /** Why the runner ended the command, once it has. */
      let stopped: Stop | undefined;
      /** What the runner adds to stderr when it ends the command itself. */
      let said = "";
      const running: Running = {
        runId: named?.id,
        words: `the command \`${shownCommand(cmd)}\``,
        stop: (why) => {
          // A spawn that made no process leaves nothing to signal.
          const leader = spawnedPid(child);
          if (stopped || leader === undefined) {
            return;
          }
          stopped = why;
          clock.stop();
          try {
            if (signalGroup(leader, "SIGTERM") === "denied") {
              resume(
                Effect.fail(
                  new Error(
                    `command group ${leader} is not this user's to signal, so it was not stopped`
                  )
                )
              );
              return;
            }
          } catch (error) {
            resume(Effect.fail(error));
            return;
          }
          setTimeout(() => {
            try {
              signalGroup(leader, "SIGKILL");
            } catch (error) {
              console.warn(`could not kill command group ${leader}: ${error}`);
            }
          }, KILL_AFTER_MS).unref();
        },
      };
      if (spawnedPid(child) !== undefined) {
        live.add(running);
      }
      // Never a session's: a session's sweep of its workspace leaves what it
      // runs there running (boundary/work.ts `agentCommandStarted`).
      const executor = spawnedPid(child);
      const letGo =
        workspace && executor !== undefined
          ? agentCommandStarted(workspace.id, executor)
          : undefined;
      const clock = commandClock(
        timeoutMs ?? undefined,
        named?.queueMaxMs ?? QUEUE_WAIT_MAX_MS,
        (why) => {
          said =
            why ||
            (timeoutMs
              ? ""
              : `\nCawCo: this command wrote nothing and did no work for ${secondsOf(QUIET_MS)} s, so it was stopped.\n`);
          running.stop("expired");
        },
        (queue) => tellWait(named, queue)
      );
      // Its group's CPU time is a sign of life too: a command silent by
      // nature (a large checkout's status, a repack) runs while it works.
      const cpuWatch = new AbortController();
      const leaderPid = spawnedPid(child);
      if (leaderPid !== undefined) {
        watchTreeCpu(leaderPid, () => clock.heard(), cpuWatch.signal);
      }
      if (workspace && leaderPid !== undefined) {
        watchInside(
          workspace.id,
          leaderPid,
          () => clock.heard(),
          cpuWatch.signal
        );
      }
      const collect = (into: Buffer[]) => {
        const scan = lines((line) => clock.line(line));
        return (chunk: Buffer) => {
          if (stopped === "overflowed") {
            return;
          }
          clock.heard();
          written += chunk.length;
          if (written > outputLimit) {
            stdout.length = 0;
            stderr.length = 0;
            running.stop("overflowed");
            resume(Effect.fail(new OutputOverflow(outputLimit, cmd)));
            return;
          }
          into.push(chunk);
          scan(chunk);
        };
      };
      child.stdout.on("data", collect(stdout));
      child.stderr.on("data", collect(stderr));
      child.on("error", (error) => {
        cpuWatch.abort();
        clock.stop();
        live.delete(running);
        letGo?.();
        resume(Effect.fail(error));
      });
      // A stopped command's KILL still comes after its leader closes: what is
      // left of its group (a child that let go of the pipes) goes with it.
      child.on("close", (code) => {
        cpuWatch.abort();
        clock.stop();
        live.delete(running);
        letGo?.();
        if (stopped === "overflowed") {
          return;
        }
        resume(
          Effect.succeed({
            ...(stopped === "cancelled" ? { cancelled: true as const } : {}),
            exitCode: stopped === "expired" ? 124 : (code ?? 1),
            stdout: Buffer.concat(stdout).toString("utf8"),
            stderr: Buffer.concat(stderr).toString("utf8") + said,
          })
        );
      });
    })
  );

/** A commit name a move may name: a sha, or a ref of plain words. */
const MOVE_TARGET = /^[\w./@^~-]+$/u;

/** How long a move on the host waits between looks at a boundary that still runs something. */
const BUSY_LOOK_MS = 2000;

/** worktree-guard.ts `denyPathspecs`, each as one shell word. */
const pathspecWords = async (
  workspace: WorkspaceRef,
  which: DenyPaths
): Promise<string> =>
  (await denyPathspecs(workspace, which)).map(shellQuote).join(" ");

/** worktree-guard.ts `shimPaths`'s `before`, as shell words: what a move is judged on before it runs. */
const moveWords = async (workspace: WorkspaceRef): Promise<string> =>
  (await shimPaths(workspace)).before.map(shellQuote).join(" ");

/**
 * The harness project config that commits no branch of `workspace`'s
 * origin holds change, of those reachable from `revs` there: core's
 * `HARNESS_CONFIG` (each harness's project config) at
 * any depth and in any letter case, and every clone-side deny path at the
 * root (the placed skills and memory among them, srt's own names aside;
 * worktree-guard.ts `denyPathspecs`), by path. A host harness loads them at a workspace's next
 * session, outside any boundary, so no workspace writes them, and no commit
 * of one carries them into a worktree either: a commit that changed them
 * through git's index alone (`git update-index --cacheinfo`, no file
 * written) would otherwise reach a worktree the host checks out, a `from`
 * cut's or a landing's, and its next session would run what they name.
 * What origin holds (the person's own commits, what landed) is never
 * counted, and the net change is what counts: a path a later commit puts
 * back as origin has it is no change. Against each commit origin holds where
 * `rev`'s own commits begin (`git rev-list --boundary`), a path counts only
 * when it differs from all of them; a history that shares none with origin
 * is read against the empty tree. Answers why a read failed, inside the
 * boundary, as an error.
 */
export const ownConfigChanges = async (
  workspace: WorkspaceRef,
  revs: readonly string[]
): Promise<string[]> => {
  const paths = await pathspecWords(workspace, "config");
  const changed = new Set<string>();
  for (const rev of revs) {
    if (!MOVE_TARGET.test(rev)) {
      throw new Error(`"${rev}" is no commit name`);
    }
    const listed = await insideRead(
      workspace,
      `git rev-list --boundary ${rev} --not --remotes=origin`
    );
    if (!listed.ok) {
      throw new Error(listed.why);
    }
    const own = listed.out.split("\n").filter(Boolean);
    if (own.length === 0) {
      continue;
    }
    const bases = own
      .filter((line) => line.startsWith("-"))
      .map((line) => line.slice(1));
    const against = bases.length > 0 ? bases : [EMPTY_TREE];
    let differs: Set<string> | undefined;
    for (const base of against) {
      const read = await insideRead(
        workspace,
        `git diff --name-only -z ${base} ${rev} -- ${paths}`
      );
      if (!read.ok) {
        throw new Error(read.why);
      }
      const names = new Set(namesIn(read.out));
      differs = differs
        ? new Set([...differs].filter((name) => names.has(name)))
        : names;
    }
    for (const name of differs ?? []) {
      changed.add(name);
    }
  }
  return [...changed].sort();
};

/** git's empty tree: what a history that shares no commit with origin is read against. */
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

/** The refusal of commits that change `paths` ({@link ownConfigChanges}), in words. */
export const ownConfigWords = (paths: readonly string[]): string =>
  `its commits change ${paths.join(", ")} from what origin holds: harness project config a host session loads outside any boundary, which no workspace's commit changes. Put each back as origin has it in a new commit (\`git update-index --cacheinfo\` to origin's blob, or \`git rm --cached\` one origin does not track), then try again`;

/** A read inside `workspace`'s boundary: git's stdout, or why it failed. */
const insideRead = async (
  workspace: WorkspaceRef,
  cmd: string
): Promise<{ ok: true; out: string } | { ok: false; why: string }> => {
  const read = await runHubCommand(
    workspace.path,
    `${SAFE_GIT_SHELL}${cmd}`,
    undefined,
    workspace
  );
  return read.exitCode === 0
    ? { ok: true, out: read.stdout }
    : {
        ok: false,
        why:
          read.stderr.trim() || read.stdout.trim() || `exit ${read.exitCode}`,
      };
};

/** The deny paths among NUL-ended `git diff --name-only -z` output. */
const namesIn = (out: string): string[] =>
  [...new Set(out.split("\0").filter(Boolean))].sort();

/**
 * A {@link CommandRun.moves} command in `workspace`: a landing's move to
 * its rebased commit (hub landing.ts `landedRebase`, `git reset --keep`), a
 * checkout of one. The boundary keeps every clone-side deny path
 * from its commands (clone-denies.ts `cloneDenies`: `.mcp.json`,
 * OpenCode's config, Claude Code's project settings), so a move that writes
 * one there fails, or, for a checkout without `--force`, prints "unable to
 * create file" and exits 0 with the file gone. A move whose commit holds
 * every deny path as HEAD does, in a worktree that holds them as HEAD does,
 * runs inside as any command does. Any other runs with git on this host
 * ({@link onHost}), as a first cut checks out before its boundary exists.
 * Either way, a move that ends 0 with a deny path the worktree holds other
 * than its HEAD does fails, naming them: nothing is dropped quietly. Before
 * any of it, a move of a HEAD or to a commit whose own commits change
 * harness project config ({@link ownConfigChanges}) does not run.
 */
const movedCommand = async (
  cwd: string,
  cmd: string,
  timeoutMs: Limit,
  workspace: WorkspaceRef,
  run: Followed
): Promise<CommandResult> => {
  const target = run.moves ?? "";
  if (!MOVE_TARGET.test(target)) {
    throw new Error(`runCommand cannot move to "${target}": no commit name`);
  }
  let own: string[];
  try {
    own = await ownConfigChanges(workspace, ["HEAD", target]);
  } catch (error) {
    return {
      exitCode: 1,
      stdout: "",
      stderr: error instanceof Error ? error.message : String(error),
    };
  }
  if (own.length > 0) {
    return {
      exitCode: 1,
      stdout: "",
      stderr: `CawCo: the move did not run: ${ownConfigWords(own)}.\n`,
    };
  }
  // A target whose harness config differs at any depth is moved on the
  // host too: the workspace's own git refuses such a move (worktree-guard.ts
  // `gitShim`), and the hub's runs through that git inside.
  const paths = await pathspecWords(workspace, "boundary");
  const touched = await insideRead(
    workspace,
    `git diff --name-only -z HEAD ${target} -- ${await moveWords(workspace)} && git diff --name-only -z HEAD -- ${paths}`
  );
  if (!touched.ok) {
    return { exitCode: 1, stdout: "", stderr: touched.why };
  }
  const writes = namesIn(touched.out);
  const { moves: _moved, ...plain } = run;
  const ran =
    writes.length === 0
      ? await runCommand(cwd, cmd, timeoutMs, workspace, plain)
      : await onHost(cwd, cmd, timeoutMs, workspace, run, writes);
  if (ran.exitCode !== 0 || ran.cancelled) {
    return ran;
  }
  const left = await insideRead(
    workspace,
    `git diff --name-only -z HEAD -- ${paths}`
  );
  if (!left.ok) {
    return { ...ran, exitCode: 1, stderr: `${ran.stderr}${left.why}\n` };
  }
  const dropped = namesIn(left.out);
  return dropped.length === 0
    ? ran
    : {
        ...ran,
        exitCode: 1,
        stderr: `${ran.stderr}CawCo: the move left ${dropped.join(", ")} other than HEAD has ${dropped.length === 1 ? "it" : "them"} in the workspace's worktree, paths its boundary keeps from every command.\n`,
      };
};

/**
 * A move ({@link movedCommand}) that writes deny paths `writes`, run with
 * git on this host while the workspace's sandbox is down and its sessions
 * live on ({@link whileSandboxDown}). Only a command that runs every git as
 * safe-git.ts says, in a clone whose `.git` is a folder and whose config
 * holds no key past the allowlist (`repositoryConfigProblem`), looked at
 * again once the sandbox is down. git-lfs smudges nothing here, where a
 * `.lfsconfig` could point it anywhere with the owner's credentials; a
 * target that marks files for LFS has them pulled inside the boundary
 * after. `$TMPDIR` is the workspace's scratch dir, as inside. While
 * something still runs in the boundary, the move waits (the run's `folder`
 * wait, which a run that may not wait is cancelled on), for the run's
 * `queueMaxMs` at most, then fails in words.
 */
const onHost = async (
  cwd: string,
  cmd: string,
  timeoutMs: Limit,
  workspace: WorkspaceRef,
  run: Followed,
  writes: readonly string[]
): Promise<CommandResult> => {
  if (!cmd.startsWith(SAFE_GIT_SHELL)) {
    throw new Error(
      `a move that writes ${writes.join(", ")} runs on the host, and only a command that runs git as safe-git.ts says runs there`
    );
  }
  await viewRunning(workspace.id);
  const refused = await hostGitRefusal(workspace);
  if (refused) {
    return { exitCode: 1, stdout: "", stderr: `${refused}\n` };
  }
  const deadline = Date.now() + run.queueMaxMs;
  let told = false;
  /** Why the move waits, as the last look found the boundary. */
  let words = "";
  // Looked at every BUSY_LOOK_MS after the last look ended, for the run's
  // `queueMaxMs` at most: the move's result, its cancel, or not yet.
  const look = fromPromise(async (): Promise<CommandResult | undefined> => {
    const down = await whileSandboxDown(workspace, async () => {
      const now = await hostGitRefusal(workspace);
      if (now) {
        return { exitCode: 1, stdout: "", stderr: `${now}\n` };
      }
      // In the copy as its layer holds it: a Linux view's, never the
      // person's folder beneath it (layer.ts).
      const [file = systemProgram("sh"), ...args] = inCopySync(
        workspace.id,
        cwd,
        [systemProgram("sh"), "-c", cmd]
      ).argv;
      return await spawned({
        file,
        args,
        cwd,
        cmd,
        env: {
          ...SAFE_GIT_ENV,
          ...scratchGitEnv(),
          GIT_LFS_SKIP_SMUDGE: "1",
          TMPDIR: workspaceScratchDir(workspace.id),
        },
        outputLimit: OUTPUT_LIMIT,
        timeoutMs,
        workspace,
        named: run,
      });
    });
    if ("ran" in down) {
      console.info(
        `[workspace] ${workspace.id}: \`${shownCommand(cmd)}\` ran on the host, its sandbox down, as it writes ${writes.join(", ")}`
      );
      return down.ran.exitCode === 0
        ? await largeFilesAfter(workspace, run.moves ?? "", down.ran)
        : down.ran;
    }
    if (cancelledEarly.delete(run.id)) {
      return CANCELLED;
    }
    words = `${down.busy}, and the move writes ${writes.join(", ")} on the host with its sandbox down`;
    if (Date.now() < deadline) {
      told = true;
      tellWait(run, { slot: "folder", holders: words });
    }
    return undefined;
  });
  try {
    const looked = await runPromise(
      lookUntil({ every: BUSY_LOOK_MS, deadlineMs: run.queueMaxMs }, look)
    );
    if (looked.kind === "found") {
      return looked.value;
    }
    return {
      exitCode: 1,
      stdout: "",
      stderr: `CawCo: the move did not run: ${words}, and it still did after ${Math.round(run.queueMaxMs / 1000)} s.\n`,
    };
  } finally {
    if (told) {
      tellWait(run, null);
    }
  }
};

/** Why git must not run on this host in `workspace`'s copy: its `.git` no folder of its own, or its config past the allowlist. */
const hostGitRefusal = async (
  workspace: WorkspaceRef
): Promise<string | undefined> => {
  const dotGit = join(copyPathSync(workspace.id, workspace.path), ".git");
  const found = await lstat(dotGit).catch(() => undefined);
  if (!found?.isDirectory()) {
    return `${dotGit} is ${found?.isSymbolicLink() ? "a link" : "no folder"}, which CawCo does not run git through on the host`;
  }
  return await repositoryConfigProblem(
    dotGit,
    await recordedPool(workspace.id)
  );
};

/** `ran`, once the large files `target` marks for LFS are pulled inside the boundary; its failure in words otherwise. */
const largeFilesAfter = async (
  workspace: WorkspaceRef,
  target: string,
  ran: CommandResult
): Promise<CommandResult> => {
  const marked = await insideRead(
    workspace,
    `if git grep -q filter=lfs ${target} -- ':(glob)**/.gitattributes'; then echo lfs; fi`
  );
  if (!marked.ok) {
    return { ...ran, exitCode: 1, stderr: `${ran.stderr}${marked.why}\n` };
  }
  if (marked.out.trim() !== "lfs") {
    return ran;
  }
  const pulled = await insideRead(workspace, "git lfs pull");
  return pulled.ok
    ? ran
    : { ...ran, exitCode: 1, stderr: `${ran.stderr}${pulled.why}\n` };
};
