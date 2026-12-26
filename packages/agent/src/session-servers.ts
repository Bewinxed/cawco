import { CAWCO_ENV } from "@cawco/core/cawco-env";
import {
  listeningPorts,
  portsHeld,
  processArgs,
  processLineage,
  treeCpuTimes,
} from "@cawco/core/process-identity";
import { inTree } from "./boundary/processes";

/** A process group a session's command is, or began ({@link commandsOf}). */
interface Command {
  /** The session's processes in it. */
  pids: number[];
  /** Its leader's start: with its pid, this group and no other. */
  since: string;
  /** Begun by another command of the session's, a browser by a test run. */
  within: boolean;
}

/**
 * The shell commands session `instanceId` runs now, each by the process that
 * leads its group, with the session's processes in it. `harness` is the
 * process its commands run under ({@link HarnessSession.processId}).
 *
 * A session's processes carry its name in their environment
 * (`CAWCO_INSTANCE_ID`, as boundary/work.ts `sessionWork` finds them), in a
 * workspace's boundary or on the host. A command is the process group its
 * shell leads: the harness's own shell, which the harness started, or the
 * launch of a workspace's runner (runner.ts `LAUNCH`), whose environment is
 * the runner's. An OpenCode server is many sessions' and carries no one's
 * name, nor does what starts its commands (OpenCode's own daemon, below it),
 * so a group led by a process of the session's whose parent has no name is a
 * command when that parent is under `harness`; else it is the harness itself,
 * or one a command left behind as it ended: neither is a command running.
 */
const commandsOf = async (
  instanceId: string,
  harness: number | undefined
): Promise<Map<number, Command>> => {
  const mark = `${CAWCO_ENV.instanceId}=${instanceId}`;
  const lineage = await processLineage();
  const rows = new Map(lineage.map((row) => [row.pid, row]));
  const named = new Set<number>();
  await Promise.all(
    [...rows.keys()].map(async (pid) => {
      if ((await processArgs(pid))?.env?.includes(mark)) {
        named.add(pid);
      }
    })
  );
  const starts = new Set(inTree(lineage, harness).map(({ pid }) => pid));
  const commands = new Map<number, Command>();
  for (const pid of named) {
    const leader = rows.get(rows.get(pid)?.pgid ?? 0);
    if (
      leader &&
      (!named.has(leader.pid) ||
        named.has(leader.ppid) ||
        starts.has(leader.ppid))
    ) {
      const known = commands.get(leader.pid);
      commands.set(leader.pid, {
        pids: [...(known?.pids ?? []), pid],
        since: leader.since,
        within: named.has(leader.ppid),
      });
    }
  }
  return commands;
};

/**
 * How many of the commands session `instanceId` runs now are servers: each a
 * shell command still running with a process under it that listens on a TCP
 * port. No harness says which of its background tasks end by themselves
 * (Claude Code's `background_tasks_changed` names a build and a dev server
 * alike, `task_type: "local_bash"`), so the kernel is asked what each one
 * does: a server listens and stays, and its end is no result the session
 * waits for. Ports that can't be read make it no server: it counts as work.
 */
export const sessionServers = async (
  instanceId: string,
  harness: number | undefined
): Promise<number> => {
  const commands = await commandsOf(instanceId, harness);
  const serving = await Promise.all(
    [...commands.values()].map(async ({ pids }) =>
      (await Promise.all(pids.map(listeningPorts))).some(
        (ports) => ports !== undefined && ports.length > 0
      )
    )
  );
  return serving.filter(Boolean).length;
};

/** How far apart two looks at a session's servers are. Ours: a test that waits does something within a minute, and nobody waits on this. */
const REST_LOOK_MS = 60_000;

/** How many quiet looks in a row make a server one at rest. Ours. */
const REST_LOOKS = 5;

/**
 * The share of a core a command at rest uses at most. Ours: a dev server
 * nobody uses took 0.1% (Vite, 80 s) and a test run or a build a hundred times
 * that. One that looks for changes by polling took 2.3% (Vite, 400 files):
 * it counts as work.
 */
const REST_SHARE = 0.01;

/**
 * The servers among one session's commands that are at rest: they can be
 * ended and started again with nothing lost, which no other command can. A
 * test run starts a web server too, and a browser under test listens for what
 * drives it, so listening alone says nothing: nobody is connected to it, and
 * its whole group used next to no processor time, what it started and has
 * ended since among it, over {@link REST_LOOKS} looks in a row. What can't be read is no rest.
 */
export class ServersAtRest {
  readonly #harness: number;
  readonly #instanceId: string;
  #lookedAt = Number.NEGATIVE_INFINITY;
  #resting = 0;
  /** Each group as the last look found it, by its leader and start: the processor time its processes had used, and its quiet looks in a row. */
  #seen = new Map<string, { cpu: Map<number, number>; quiet: number }>();

  constructor(instanceId: string, harness: number) {
    this.#instanceId = instanceId;
    this.#harness = harness;
  }

  /** How many of the session's commands are servers at rest; none while anything else of it runs. Looks once in {@link REST_LOOK_MS}. */
  async count(): Promise<number> {
    const now = Date.now();
    if (now - this.#lookedAt < REST_LOOK_MS) {
      return this.#resting;
    }
    const sinceLast = now - this.#lookedAt;
    this.#lookedAt = now;
    const commands = [...(await commandsOf(this.#instanceId, this.#harness))];
    const looks = await Promise.all(
      commands.map(async ([leader, { pids, since, within }]) => {
        const key = `${leader}:${since}`;
        const cpu = await treeCpuTimes(leader, true);
        const last = this.#seen.get(key);
        const quiet =
          last !== undefined &&
          usedSince(last.cpu, cpu) <= REST_SHARE * sinceLast * 1000 &&
          (await servesNobody(pids));
        return { cpu, key, quiet: quiet ? last.quiet + 1 : 0, within };
      })
    );
    this.#seen = new Map(
      looks.map(({ cpu, key, quiet }) => [key, { cpu, quiet }])
    );
    this.#resting = looks.every(({ quiet }) => quiet >= REST_LOOKS)
      ? looks.filter(({ within }) => !within).length
      : 0;
    return this.#resting;
  }
}

/** The processor time the processes in `now` have used since `last`, in microseconds; one begun since, all of its. */
const usedSince = (
  last: ReadonlyMap<number, number>,
  now: ReadonlyMap<number, number>
): number =>
  [...now].reduce(
    (sum, [pid, used]) => sum + Math.max(0, used - (last.get(pid) ?? 0)),
    0
  );

/** Whether `pids` as one listen on a port, and nobody is connected to any they listen on. */
const servesNobody = async (pids: readonly number[]): Promise<boolean> => {
  const held = await Promise.all(pids.map(portsHeld));
  if (held.includes(undefined)) {
    return false;
  }
  const listening = new Set(held.flatMap((ports) => ports?.listening ?? []));
  return (
    listening.size > 0 &&
    !held.some((ports) => ports?.connected.some((port) => listening.has(port)))
  );
};
