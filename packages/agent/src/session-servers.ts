import { CAWCO_ENV } from "@cawco/core/cawco-env";
import {
  listeningPorts,
  processArgs,
  processLineage,
} from "@cawco/core/process-identity";
import { inTree } from "./boundary/processes";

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
): Promise<Map<number, number[]>> => {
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
  const commands = new Map<number, number[]>();
  for (const pid of named) {
    const leader = rows.get(rows.get(pid)?.pgid ?? 0);
    if (
      leader &&
      (!named.has(leader.pid) ||
        named.has(leader.ppid) ||
        starts.has(leader.ppid))
    ) {
      commands.set(leader.pid, [...(commands.get(leader.pid) ?? []), pid]);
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
    [...commands.values()].map(async (pids) =>
      (await Promise.all(pids.map(listeningPorts))).some(
        (ports) => ports !== undefined && ports.length > 0
      )
    )
  );
  return serving.filter(Boolean).length;
};
