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
  processArgs,
  processLineage,
  seatbeltLetsLookUp,
} from "@cawco/core/process-identity";
import { listedPid, signal as signalPid } from "@cawco/core/signal";
import { until } from "@cawco/core/until";
import { marksDirsOf } from "./exec";
import { walls } from "./outer";
import { type Seen, snapshot } from "./place-guard";
import { agentServersIn } from "./servers";
import {
  type Held,
  type Retiring,
  readHeld,
  readPlace,
  readRetiring,
  roOf,
  STOP_TIMEOUT_MS,
  stateDir,
  WHITESPACE,
} from "./state";

/**
 * What a Codex session runs its commands through in a boundary, as its
 * command line ends (harnesses/codex-home.ts `workspaceEnvironments`): one
 * server, started through the executor, as long as the session's process
 * lives. Its commands run below it, each in a group of its own.
 */
export const EXEC_SERVER = "exec-server --listen stdio";

/** Whether `command` is a {@link EXEC_SERVER}, or the executor that runs it. */
const isExecServer = (command: string): boolean =>
  command.endsWith(` ${EXEC_SERVER}`);

/**
 * What a Codex session's commands run through, of the work `work`: its
 * exec-server and that one's executor ({@link isExecServer}), the shells
 * above it, and what copies their streams, whose end is the server's too.
 * The commands below it each lead a group of their own, and none of these
 * does: what copies the server's output is its shell's child in the runner's
 * group (runner.ts `runnerText`, whose launch moves the shell alone).
 */
export const execServers = (
  seen: readonly Seen[],
  work: ReadonlySet<number>
): Set<number> => {
  const held = new Set(
    seen
      .filter((one) => work.has(one.pid) && isExecServer(one.command))
      .map((one) => one.pid)
  );
  if (held.size === 0) {
    return held;
  }
  const parents = new Map(seen.map((one) => [one.pid, one.ppid]));
  for (const pid of [...held]) {
    for (
      let above = parents.get(pid);
      above !== undefined && work.has(above);
      above = parents.get(above)
    ) {
      held.add(above);
    }
  }
  for (const one of seen) {
    if (held.has(one.ppid) && one.pgid !== one.pid) {
      held.add(one.pid);
    }
  }
  return held;
};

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

/** The workspace whose executor `argv` is, running a session's command (exec.ts `execScript`): its shell, itself and `--session`; undefined for anything else. */
const runsSessionCommandOf = (argv: readonly string[]): string | undefined => {
  const exec = argv[argv.indexOf("--session") - 1] ?? "";
  const id = basename(dirname(exec));
  return exec === join(workspacesDir(), id, "exec") ? id : undefined;
};

/** A command of a workspace's session, as the machine's processes show it. */
export interface SessionCommand {
  /** Its executor's. */
  readonly pid: number;
  readonly workspace: string;
}

/**
 * The commands of workspaces' sessions that run below process `root`, the
 * server a harness runs them from. An executor lives exactly as long as its command: a process the command left behind
 * keeps none, and none outlasts the command as a file it wrote might. What
 * else goes through one (an MCP server, a hook) doesn't call itself a
 * session's.
 */
export const sessionCommandsBelow = async (
  root: number
): Promise<SessionCommand[]> => {
  const below = inTree(await processLineage(), root);
  const found = await Promise.all(
    below.map(async ({ pid, ppid }) => {
      const args = await processArgs(pid);
      const workspace = args && runsSessionCommandOf(args.argv);
      return workspace === undefined ? [] : [{ pid, ppid, workspace }];
    })
  );
  const executing = found.flat();
  const pids = new Set(executing.map(({ pid }) => pid));
  // A subshell of an executor has its arguments.
  return executing
    .filter(({ ppid }) => !pids.has(ppid))
    .map(({ pid, workspace }) => ({ pid, workspace }));
};

/** What runs in a boundary for its sessions ({@link workRunning}): nothing, with both empty. */
export interface Running {
  /** Its commands, each by its executor's pid, or, of a Codex session's, which its exec-server starts with no executor, by its own. */
  readonly commands: readonly number[];
  /** Every process of its work, by pid. */
  readonly processes: readonly number[];
}

/**
 * What still runs in boundary generation `old` of workspace `id`: each
 * command its executor marked there and still waits on ({@link marksIn}),
 * whatever it listens on, and each process of its work ({@link
 * workProcesses}). THE ONE TEST that a boundary has a live command: every
 * look that would close or replace a generation, and the hold on idle sleep,
 * ask it, so a command with no listener keeps its boundary across an agent
 * restart and the handover after it, to its own end. What a Codex session
 * runs its commands through ({@link execServers}) is none of it, and stands
 * for the commands below it: it runs as long as the session does, and with
 * its boundary gone the session goes on in the next (harnesses/codex-place.ts).
 */
export const workRunning = async (
  seen: readonly Seen[],
  id: string,
  old: Pick<Retiring, "gen" | "pid">
): Promise<Running> => {
  const [marked, work] = await Promise.all([
    marksIn(seen, id, old.gen),
    workProcesses(seen, id, old),
  ]);
  const through = execServers(seen, new Set([...marked, ...work]));
  const processes = work.filter((pid) => !through.has(pid));
  const run = new Set(processes);
  return {
    commands: [
      ...marked.filter((pid) => !through.has(pid)),
      ...seen
        .filter((one) => run.has(one.pid) && through.has(one.ppid))
        .map((one) => one.pid),
    ].sort((a, b) => a - b),
    processes,
  };
};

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

const NS_PIDS = /^NSpid:\s+(.+)$/mu;

/** Linux: process `pid`'s pid in each pid namespace it is in, outermost first (`/proc/<pid>/status`'s `NSpid`); none once it is gone. */
export const nsPids = async (pid: number): Promise<number[]> =>
  (
    NS_PIDS.exec(
      await readFile(`/proc/${pid}/status`, "utf8").catch(() => "")
    )?.[1] ?? ""
  )
    .trim()
    .split(WHITESPACE)
    .filter(Boolean)
    .map(Number);

/** The command that process `root` on the host (a harness's shell, or below it its executor) waits on in workspace `id`'s boundary: the generation it runs in, and its pid there. Undefined when none is marked ({@link marksDirsOf}). */
const commandBelow = async (
  id: string,
  root: number
): Promise<{ gen: string; pid: number } | undefined> => {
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
    for (const dir of marksDirsOf(id, gen)) {
      for (const pid of below) {
        const request = await read(join(dir, String(pid)));
        const inner = request && Number(await read(join(request, "pid")));
        if (inner && Number.isSafeInteger(inner) && inner > 1) {
          return { gen, pid: inner };
        }
      }
    }
  }
};

/**
 * The pid, inside workspace `id`'s boundary, of the command that process
 * `root` on the host waits on there ({@link commandBelow}): the number the
 * session's own shell knows it by, which leads its process group.
 */
export const innerPidOf = async (
  id: string,
  root: number
): Promise<number | undefined> => (await commandBelow(id, root))?.pid;

/**
 * The same command by its pid on this host: what its CPU time is read under
 * (hub-command.ts), since its processes are the runner's and never its
 * executor's. Linux: the process of the sandbox that has that pid in the
 * sandbox's own namespace; elsewhere there is one namespace. Undefined until
 * it runs.
 */
export const hostPidOf = async (
  id: string,
  root: number
): Promise<number | undefined> => {
  const command = await commandBelow(id, root);
  if (!command || walls() !== "bwrap") {
    return command?.pid;
  }
  const place = await readPlace(id, command.gen);
  if (!place) {
    return;
  }
  const level = (await nsPids(place.inner)).length - 1;
  for (const one of inTree(await processLineage(), place.inner)) {
    if ((await nsPids(one.pid))[level] === command.pid) {
      return one.pid;
    }
  }
};

/**
 * The executors whose command runs in generation `gen` of workspace `id`, or
 * is on its way into it, as each marked it ({@link marksDirsOf}): a mark
 * counts while its pid is an executor of the workspace in `seen`. A mark
 * whose executor is gone (one killed outright leaves its mark) is removed.
 */
const marksIn = async (
  seen: readonly Pick<Seen, "command" | "pid">[],
  id: string,
  gen: string
): Promise<number[]> => {
  const live = new Set(executors(seen, id));
  // One executor may stand in both folders: one an earlier build wrote runs
  // the executor written since in its own place.
  const marked = new Set<number>();
  await Promise.all(
    marksDirsOf(id, gen).map(async (dir) => {
      const names = await readdir(dir).catch(() => []);
      await Promise.all(
        names.map(async (name) => {
          const pid = Number(name);
          if (live.has(pid)) {
            marked.add(pid);
            return;
          }
          await rm(join(dir, name), { force: true });
        })
      );
    })
  );
  return [...marked];
};

/**
 * The workspaces with a command running in their boundary now, or on its way
 * in ({@link workRunning}), the current generation's and every retiring
 * one's. A generation no executor marked runs none; one that has marks is
 * read off the machine's processes, listed once for all of them. The agent's
 * hold on idle sleep counts these (awake.ts).
 */
export const workspacesWithCommands = async (): Promise<string[]> => {
  const ids = await readdir(workspacesDir()).catch(() => []);
  let table: Promise<Seen[]> | undefined;
  const found = await Promise.all(
    ids.map(async (id) => {
      const generations = [
        await readHeld(id).catch(() => undefined),
        ...(await readRetiring(id)),
      ].flatMap((held) => (held ? [held] : []));
      for (const held of generations) {
        const marks = await Promise.all(
          marksDirsOf(id, held.gen).map((dir) => readdir(dir).catch(() => []))
        );
        if (marks.flat().length === 0) {
          continue;
        }
        table ??= snapshot();
        const { commands } = await workRunning(await table, id, held);
        if (commands.length > 0) {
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
 * for the commands past it in generation `held` to end: each command arriving
 * meanwhile waits at the gate with no mark (exec.ts `execScript`), so only
 * those running are waited on ({@link workRunning}), for {@link COMMAND_DRAIN_MS} at most, but the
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
  held: Pick<Held, "gen" | "pid">
): Promise<number[]> => {
  const { past } = await until(
    async () => {
      const seen = await snapshot();
      const [{ commands }, marked] = await Promise.all([
        workRunning(seen, id, held),
        marksIn(seen, id, held.gen),
      ]);
      const servers = new Set(agentServersIn(id));
      return {
        past: commands.filter((pid) => !servers.has(pid)),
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
  /** Its commands ({@link Running.commands}), the agent's servers' left out. */
  readonly commands: readonly number[];
  /** The ports its own work listens on (narrowing.ts `workPorts`). */
  readonly ports: readonly number[];
  /** Every process of its work, by pid ({@link Running.processes}), the agent's servers' left out. */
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
