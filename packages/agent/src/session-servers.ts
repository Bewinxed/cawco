import { CAWCO_ENV } from "@cawco/core/cawco-env";
import {
  listeningPorts,
  processArgs,
  processLineage,
} from "@cawco/core/process-identity";

/**
 * How many of the commands session `instanceId` runs now are servers: each a
 * shell command still running with a process under it that listens on a TCP
 * port. No harness says which of its background tasks end by themselves
 * (Claude Code's `background_tasks_changed` names a build and a dev server
 * alike, `task_type: "local_bash"`), so the kernel is asked what each one
 * does: a server listens and stays, and its end is no result the session
 * waits for.
 *
 * A session's processes carry its name in their environment
 * (`CAWCO_INSTANCE_ID`, as boundary/work.ts `sessionWork` finds them), in a
 * workspace's boundary or on the host. A command is the process group its
 * shell leads: the harness's own shell, which the harness started, or the
 * launch of a workspace's runner (runner.ts `LAUNCH`), whose environment is
 * the runner's. A group led by a process of the session's that no process of
 * the session's started is the harness itself, or one a command left behind
 * as it ended: neither is a command running.
 */
export const sessionServers = async (instanceId: string): Promise<number> => {
  const mark = `${CAWCO_ENV.instanceId}=${instanceId}`;
  const rows = new Map((await processLineage()).map((row) => [row.pid, row]));
  const named = new Set<number>();
  await Promise.all(
    [...rows.keys()].map(async (pid) => {
      if ((await processArgs(pid))?.env?.includes(mark)) {
        named.add(pid);
      }
    })
  );
  const commands = new Map<number, number[]>();
  for (const pid of named) {
    const leader = rows.get(rows.get(pid)?.pgid ?? 0);
    if (leader && !(named.has(leader.pid) && !named.has(leader.ppid))) {
      commands.set(leader.pid, [...(commands.get(leader.pid) ?? []), pid]);
    }
  }
  const serving = await Promise.all(
    [...commands.values()].map(async (pids) =>
      (await Promise.all(pids.map(listeningPorts))).some(
        // Ports that can't be read make it no server: it counts as work.
        (ports) => ports !== undefined && ports.length > 0
      )
    )
  );
  return serving.filter(Boolean).length;
};
