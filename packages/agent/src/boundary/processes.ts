/**
 * The processes of a workspace's boundaries: which belong to which generation,
 * the executors' commands running in each, and ending them.
 */

import { readdir, readFile, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import {
  MEMBERSHIP_PREFIX,
  membershipName,
} from "@cawco/core/boundary-membership";
import { RUNNER_NAME } from "@cawco/core/boundary-nesting";
import { BEAT_MS } from "@cawco/core/bounded";
import { workspacesDir } from "@cawco/core/paths/workspace";
import {
  commandLine as commandLineOf,
  processArgs,
  processLineage,
  seatbeltLetsLookUp,
} from "@cawco/core/process-identity";
import { listedPid, signal as signalPid } from "@cawco/core/signal";
import { until } from "@cawco/core/until";
import { commandsOf } from "./exec";
import { walls } from "./outer";
import { type Seen, snapshot } from "./place-guard";
import { agentServersIn } from "./servers";
import {
  type Retiring,
  readHeld,
  readPlace,
  readRetiring,
  roOf,
  STOP_TIMEOUT_MS,
  stateDir,
} from "./state";

/**
 * What a Codex session runs its commands through in a boundary, as its
 * command line ends (harnesses/codex-home.ts `workspaceEnvironments`): one
 * server, started through the executor, as long as the session's process
 * lives. Its commands run below it, each in a group of its own.
 */
export const EXEC_SERVER = "exec-server --listen stdio";

/** Whether `command` is a {@link EXEC_SERVER}, or the executor that runs it. */
export const isExecServer = (command: string): boolean =>
  command.endsWith(` ${EXEC_SERVER}`);

/** The shells between the runner and a command: its request's subshell, and the one that runs it (runner.ts `runnerText`). */
const RUNS_COMMAND =
  /--norc --noprofile -c (?:fifo=\$1\b|set -- "\$1" "\$CAWCO_SEARCHABLE_PATH")/u;
/** What copies a command's streams there, by its command line. */
const COPIES_STREAM = /^cat(?: \S+\/\.run\.[^/\s]+\/in)?$/u;

/**
 * The commands `one` stands for: itself, or, where it only runs commands (the
 * runner's shells for one, a {@link EXEC_SERVER}), those below it in `seen`.
 */
export const commandsOfWork = (seen: readonly Seen[], one: Seen): Seen[] =>
  RUNS_COMMAND.test(one.command) || isExecServer(one.command)
    ? seen
        .filter(
          (child) =>
            child.ppid === one.pid && !COPIES_STREAM.test(child.command)
        )
        .flatMap((child) => commandsOfWork(seen, child))
    : [one];

/**
 * Linux: `inner`, the sandbox's init, and every process that descends from
 * it, by each one's parent. Nothing started in the sandbox leaves that tree:
 * every command is the runner's, inside, and an orphan (a `setsid -f`, a
 * double fork) goes to a subreaper or the init of its parent's own pid
 * namespace, never one above (the kernel's `find_new_reaper`), so to `inner`
 * or below it, in the sandbox's namespace or any nested in it. A parent is
 * read off `/proc/<pid>/stat`, which needs no access to the process; a pid
 * namespace's link does (`ptrace_may_access`), and a process in a namespace
 * nested below the sandbox's has another one, so neither tells.
 */
export const inTree = <Row extends Pick<Seen, "pid" | "ppid">>(
  seen: readonly Row[],
  inner: number | undefined
): Row[] => {
  const root = seen.find((one) => one.pid === inner);
  if (!root) {
    return [];
  }
  const children = new Map<number, Row[]>();
  for (const one of seen) {
    const siblings = children.get(one.ppid);
    if (siblings) {
      siblings.push(one);
    } else {
      children.set(one.ppid, [one]);
    }
  }
  // Each pid once: the table is read a process at a time, so a pid that
  // ended and came back meanwhile could read as its own ancestor.
  const tree = new Map([[root.pid, root]]);
  for (const one of tree.values()) {
    for (const child of children.get(one.pid) ?? []) {
      tree.set(child.pid, child);
    }
  }
  return [...tree.values()];
};

/**
 * macOS: of `seen`, every process that runs in a boundary on this machine,
 * whichever: each one's Seatbelt profile refuses {@link MEMBERSHIP_PREFIX},
 * as every boundary's does, and as no unsandboxed process's or permissive
 * sandbox's does. The kernel is read once a process here, and only these are
 * asked a boundary's own name after ({@link answering}). None off macOS,
 * where a sandbox's processes are its init's tree ({@link inTree}).
 */
export const inBoundaries = (seen: readonly Pick<Seen, "pid">[]): number[] =>
  process.platform === "darwin"
    ? seen
        .map((one) => one.pid)
        .filter(
          (pid) =>
            pid !== process.pid &&
            seatbeltLetsLookUp(pid, MEMBERSHIP_PREFIX) === false
        )
    : [];

/**
 * macOS: of `bounded` ({@link inBoundaries}), the processes of the boundary
 * that answers to `name` ({@link membershipName}): a workspace's, every
 * generation of it, or one generation's. THE READING of a macOS boundary's
 * processes: whatever each runs, wherever it moved (`setsid`, a double fork,
 * adopted by launchd), whatever environment it has or the kernel withholds,
 * its profile is the one its runner started under.
 */
export const answering = (bounded: readonly number[], name: string): number[] =>
  bounded.filter((pid) => seatbeltLetsLookUp(pid, name) === true);

/**
 * What runs below runner `runner` inside another boundary (outer.ts), by pid: on
 * Linux everything it started, which never leaves its tree, since it is the
 * subreaper of it (runner.ts `bareRunnerArgv`); on macOS what still has its
 * parent.
 */
const belowRunner = (
  seen: readonly Pick<Seen, "pid" | "ppid">[],
  runner: number
): number[] =>
  inTree(seen, runner)
    .map((one) => one.pid)
    .filter((pid) => pid !== runner);

/** A runner's FIFO by its file's name (state.ts `fifoOf`), its generation the group. */
const RUNNER_FIFO = /^runner-(.+)\.fifo$/u;

/** How many times {@link killReading} reads and kills before it stops: enough for a process forked between a reading and its kill. */
const KILL_PASSES = 5;

/**
 * SIGKILLs every process `read` reads, reading again after each round until
 * a reading finds none it has not killed already, so a process forked
 * between a reading and its parent's kill goes too. Answers the pids it
 * killed.
 */
const killReading = async (
  read: () => Promise<number[]>
): Promise<number[]> => {
  const killed = new Set<number>();
  for (let pass = 0; pass < KILL_PASSES; pass += 1) {
    const fresh = (await read()).filter((pid) => !killed.has(pid));
    if (fresh.length === 0) {
      break;
    }
    for (const pid of fresh) {
      signalPid(listedPid(pid), "SIGKILL");
      killed.add(pid);
    }
  }
  return [...killed];
};

/**
 * Inside another boundary (outer.ts): SIGKILLs the runners of workspace `id`'s
 * generations `of` picks, everything below each first ({@link belowRunner},
 * {@link killReading}): with its runner gone, what it started would go to the
 * outer sandbox's init, where nothing tells whose it was. Each is known by
 * its own arguments, its FIFO among them, whether or not a keeper still holds
 * it: one whose keeper was killed outright runs on, held by none.
 */
export const killBareRunners = async (
  id: string,
  of: (gen: string) => boolean
): Promise<void> => {
  const rows = await processLineage();
  const named = await Promise.all(
    rows.map(async (row) => {
      const [name, fifo = ""] =
        (await processArgs(row.pid))?.argv.slice(-2) ?? [];
      const gen =
        name === RUNNER_NAME && dirname(fifo) === roOf(id)
          ? RUNNER_FIFO.exec(basename(fifo))?.[1]
          : undefined;
      return gen !== undefined && of(gen) ? [row] : [];
    })
  );
  const own = new Set(named.flat().map((row) => row.pid));
  // A request's subshell is a fork of its runner, with the same arguments, and goes as what is below it.
  const runners = named
    .flat()
    .filter((row) => !own.has(row.ppid))
    .map((row) => row.pid);
  await killReading(async () => {
    const seen = await processLineage();
    return runners.flatMap((runner) => belowRunner(seen, runner));
  });
  for (const runner of runners) {
    signalPid(listedPid(runner), "SIGKILL");
  }
};

/**
 * macOS: SIGKILLs every process that answers to `name` and to none of the
 * names `keep` lists ({@link answering}, {@link killReading}). Nothing off
 * macOS: there a sandbox's processes end with its outer bwrap
 * (stop.ts `stopBoundary`). Answers the pids it killed.
 */
export const killAnswering = (
  name: string,
  keep: readonly string[] = []
): Promise<number[]> =>
  process.platform === "darwin"
    ? killReading(async () =>
        answering(inBoundaries(await processLineage()), name).filter(
          (pid) =>
            !keep.some((other) => seatbeltLetsLookUp(pid, other) === true)
        )
      )
    : Promise.resolve([]);

/**
 * Whether `command` runs the executor `exec`: as `<exec> …`, or as the
 * interpreter its shebang names, `/bin/bash <exec> …`. Naming the path is not
 * enough: the workspace's judge is handed it as an argument (judge-process.ts `judgeFor`)
 * and runs as long as the workspace does, so an older boundary that counted
 * it would never close.
 */
const runsExecutor = (command: string, exec: string): boolean => {
  const startsWith = (text: string) =>
    text === exec || text.startsWith(`${exec} `);
  return (
    startsWith(command) || startsWith(command.slice(command.indexOf(" ") + 1))
  );
};

/** The executors on their way into workspace `id`'s boundary ({@link runsExecutor}). */
export const executors = (
  seen: readonly Pick<Seen, "command" | "pid">[],
  id: string
): number[] => {
  const exec = join(stateDir(id), "exec");
  return seen
    .filter((one) => one.pid !== process.pid && runsExecutor(one.command, exec))
    .map((one) => one.pid);
};

/**
 * Whether anything still runs in boundary generation `old` of workspace
 * `id`: a command its executor marked there and still waits on ({@link
 * commandsIn}), whatever it listens on, or a process of its work ({@link
 * workProcesses}).
 */
export const busyOld = async (
  seen: Seen[],
  id: string,
  old: Retiring
): Promise<boolean> =>
  (await commandsIn(seen, id, old.gen)).length > 0 ||
  (await workProcesses(seen, id, old)).length > 0;

/**
 * The processes of the work in boundary generation `old` of workspace `id`,
 * by pid, a command's and what a command left. On Linux each is anything
 * that descends from its sandbox's init and was not there when its runner
 * was ready ({@link inTree}), a server a command left behind with
 * `setsid -f` or a double fork among them, in the sandbox's pid namespace or
 * one nested in it. On macOS each is anything but its runner that answers to
 * that generation's name ({@link answering}), a `setsid` or double-forked
 * process among them, whatever it runs. Inside another boundary (outer.ts) each is
 * anything below its runner ({@link belowRunner}).
 */
export const workProcesses = async (
  seen: readonly Pick<Seen, "pid" | "ppid">[],
  id: string,
  old: Pick<Retiring, "gen" | "pid">
): Promise<number[]> => {
  switch (walls()) {
    case "bwrap": {
      const place = await readPlace(id, old.gen);
      const idle = new Set(place?.idle);
      return inTree(seen, place?.inner)
        .filter((one) => !idle.has(one.pid))
        .map((one) => one.pid);
    }
    case "seatbelt":
      return answering(inBoundaries(seen), membershipName(id, old.gen)).filter(
        (pid) => pid !== old.pid
      );
    case "outer":
      return belowRunner(seen, old.pid);
  }
};

/**
 * The pid, inside workspace `id`'s boundary, of the command that process
 * `root` on the host (a harness's shell, or below it its executor) waits on
 * there: the number the session's own shell knows it by, which leads its
 * process group. Undefined when none is marked ({@link commandsOf}).
 */
export const innerPidOf = async (
  id: string,
  root: number
): Promise<number | undefined> => {
  const below = new Set([root]);
  const rows = await processLineage();
  for (let grew = true; grew;) {
    grew = false;
    for (const row of rows) {
      if (!below.has(row.pid) && below.has(row.ppid)) {
        below.add(row.pid);
        grew = true;
      }
    }
  }
  const read = (file: string): Promise<string> =>
    readFile(file, "utf8").then(
      (text) => text.trim(),
      () => ""
    );
  for (const gen of await readdir(join(stateDir(id), "boundaries")).catch(
    (): string[] => []
  )) {
    for (const pid of below) {
      const request = await read(join(commandsOf(id, gen), String(pid)));
      const inner = request && Number(await read(join(request, "pid")));
      if (inner && Number.isSafeInteger(inner) && inner > 1) {
        return inner;
      }
    }
  }
};

/**
 * The executors whose command runs in generation `gen` of workspace `id`, or
 * is on its way into it, as each marked it ({@link commandsOf}): a mark
 * counts while its pid is an executor of the workspace in `seen`. A mark
 * whose executor is gone (one killed outright leaves its mark) is removed.
 * THE ONE TEST that a boundary has a live command: every look that would
 * close or replace a generation asks it first ({@link busyOld}), whatever
 * the command listens on, so a command with no listener keeps its boundary
 * across an agent restart and the handover after it, to its own end.
 */
export const commandsIn = async (
  seen: readonly Pick<Seen, "command" | "pid">[],
  id: string,
  gen: string
): Promise<number[]> => {
  const dir = commandsOf(id, gen);
  const names = await readdir(dir).catch(() => []);
  const live = new Set(executors(seen, id));
  const marked: number[] = [];
  await Promise.all(
    names.map(async (name) => {
      const pid = Number(name);
      if (live.has(pid)) {
        marked.push(pid);
        return;
      }
      await rm(join(dir, name), { force: true });
    })
  );
  return marked.sort((a, b) => a - b);
};

/**
 * The workspaces with a command running in their boundary now, or on its way
 * in: {@link commandsIn} asked of each generation's marks, the current one's
 * and every retiring one's, each marked pid's command line read alone rather
 * than the machine's whole process list. The agent's hold on idle sleep
 * counts these (awake.ts).
 */
export const workspacesWithCommands = async (): Promise<string[]> => {
  const ids = await readdir(workspacesDir()).catch(() => []);
  const found = await Promise.all(
    ids.map(async (id) => {
      const generations = [
        await readHeld(id).catch(() => undefined),
        ...(await readRetiring(id)),
      ].flatMap((held) => (held ? [held.gen] : []));
      for (const gen of generations) {
        const marks = await readdir(commandsOf(id, gen)).catch(() => []);
        const seen = await Promise.all(
          marks.map(async (name) => ({
            pid: Number(name),
            command: (await commandLineOf(Number(name))) ?? "",
          }))
        );
        if (marks.length > 0 && (await commandsIn(seen, id, gen)).length > 0) {
          return id;
        }
      }
    })
  );
  return found.filter((id): id is string => id !== undefined);
};

/**
 * How long a look at a kept boundary holds the gate up for the commands
 * already past it to end ({@link commandsEnded}), each command arriving
 * meanwhile waiting at it. Our call: a session's quick commands (a read, a
 * `git status`, one test file) end well within it, and a command that
 * arrives then waits no longer than this beyond the handover's own start.
 */
const COMMAND_DRAIN_MS = 3000;

/** How often {@link commandsEnded} reads whether the commands it waits on have ended. */
const COMMAND_DRAIN_LOOK_MS = 100;

/**
 * Waits, with workspace `id`'s gate up (its caller's, decisions.ts `behindGate`),
 * for the commands past it in generation `gen` to end: each command arriving
 * meanwhile waits at the gate with no mark (exec.ts `execScript`), so only
 * those marked are waited on, for {@link COMMAND_DRAIN_MS} at most, but the
 * agent's own servers' (servers.ts `agentServers`), which never end on their
 * own and move with the handover instead (servers.ts `moveServers`). It stops
 * waiting at once when an executor this agent started waits at the gate (a
 * preview's server the stage starts): a command past the
 * gate may be waiting on it (the tool call that serves the preview), and
 * neither would end. Answers the commands still running then; none once
 * they all ended.
 */
export const commandsEnded = async (
  id: string,
  gen: string
): Promise<number[]> => {
  const { past } = await until(
    async () => {
      const seen = await snapshot();
      const marked = await commandsIn(seen, id, gen);
      const servers = new Set(agentServersIn(id));
      return {
        past: marked.filter((pid) => !servers.has(pid)),
        // The agent's executors not past the gate: those waiting at it.
        waiting: executors(
          seen.filter((one) => one.ppid === process.pid),
          id
        ).filter((pid) => !marked.includes(pid)),
      };
    },
    {
      deadline: Date.now() + COMMAND_DRAIN_MS,
      done: ({ past: ran, waiting }) => ran.length === 0 || waiting.length > 0,
      every: COMMAND_DRAIN_LOOK_MS,
    }
  );
  return past;
};

/**
 * Whether the work `work` found in a boundary a look waits to replace is
 * worth the look's wait at the gate ({@link commandsEnded}): commands alone,
 * none of them among `before`, those running at the look before (staleness.ts `keptRunning`, staleness.ts `stubbed`). One seen then has run a look or more (a
 * build, a test run), and is waited for with the gate down; a listener is no
 * command, and ends when its work stops it.
 */
export const drainable = (work: Work, before: readonly number[]): boolean =>
  work.ports.length === 0 &&
  work.commands.length > 0 &&
  !work.commands.some((pid) => before.includes(pid));

/**
 * What narrowing.ts `workLeft` found running in a boundary: its work's own
 * (its commands, processes and ports), and apart from them the agent's own
 * servers there (servers.ts `serversIn`).
 */
export interface Work {
  /** Its commands, by executor pid ({@link commandsIn}), the agent's servers' left out. */
  readonly commands: readonly number[];
  /** The ports its own work listens on (narrowing.ts `workPorts`). */
  readonly ports: readonly number[];
  /** Every process of its work, by pid ({@link workProcesses}), the agent's servers' left out. */
  readonly processes: readonly number[];
  /** The agent's own servers there, their executors and processes, by pid: they move with a handover (servers.ts `moveServers`), and keep nothing as it is. */
  readonly servers: readonly number[];
  /** What runs, in words ("runs a command (executor 6824)", "listens on 5222", "serves a stage (executor 6901)"). */
  readonly words: string;
}

/**
 * Whether `work` is the work's own and keeps its boundary as it is until it
 * ends: a command or a process that is not the agent's own server's. A
 * boundary whose work is only the agent's servers is handed over, and they
 * start again in the new one (servers.ts `moveServers`).
 */
export const ownWork = (work: Work): boolean =>
  work.commands.length > 0 || work.processes.length > 0;

/**
 * How long what a session left running in a workspace is given to end on
 * SIGTERM before it is killed (work.ts `endSessionWork`). Ours: a TERM ends a
 * shell, a build and a `sleep` at once; a mac-slot keeper's EXIT trap shuts
 * its simulator down and frees its slot, which takes a few seconds on a
 * loaded Mac; five is the boundary's own stop wait ({@link STOP_TIMEOUT_MS}).
 */
export const WORK_GRACE_MS = STOP_TIMEOUT_MS;

/** How long work.ts `endSessionWork` waits for its SIGKILL to land before it says what is left. */
export const KILL_WAIT_MS = 2000;

/** How often the boundaries are looked at for quiet ones: each beat (core bounded.ts `BEAT_MS`), so one closes inside a beat of its quiet spell's end (holding.ts `recentlyHeld`). */
export const QUIET_SWEEP_MS = BEAT_MS;
