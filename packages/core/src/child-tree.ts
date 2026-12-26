/**
 * What a session keeper's child started, wherever it went: the one rule for
 * what ends with it. The keeper ends by it (sessiond server.ts `#sweep`),
 * and the agent says by it what a session's end will take before it does
 * (agent leak-watch.ts `endsWithSession`).
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { CAWCO_ENV } from "./cawco-env";
import { processArgs } from "./process-identity";

/** A process as one reading of the table lists it. */
export interface TreeRow {
  /** Its command line, its arguments joined by a space, in a marked reading ({@link markedRow}). */
  command?: string;
  pgid: number;
  pid: number;
  ppid: number;
  /** Its start: with the pid, what says a pid seen later is still the same process. */
  started: string;
  /** The tree mark its environment carries, in a marked reading. */
  tree?: string;
}

/** The child whose tree is asked for. */
export interface TreeChild {
  alive: boolean;
  /** What it started and its keeper holds for itself since (core `SessiondKeep`), by pid: none of its tree, wherever it hangs. */
  apart?: ReadonlySet<number>;
  /**
   * The cgroup it started in, as `/proc/<pid>/cgroup` names it: its own
   * group, or the keeper's where it has none. Undefined where there is no
   * cgroup v2 (macOS, a v1 or hybrid host), and nothing is read for it.
   */
  cgroup?: string;
  /** What an earlier reading found of its tree, by pid, each with its start. */
  known?: ReadonlyMap<number, string>;
  /** Its tree mark: the value of `CAWCO_SESSIOND_TREE` it was started with. */
  mark: string | undefined;
  pid: number;
}

const MARK = `${CAWCO_ENV.sessiondTree}=`;

/** The tree mark process `pid`'s environment carries, with its command line; undefined for one that carries none, is gone or is not ours to read. */
export const markOf = async (
  pid: number
): Promise<{ command: string; tree: string } | undefined> => {
  const args = await processArgs(pid);
  const tree = args?.env
    ?.find((variable) => variable.startsWith(MARK))
    ?.slice(MARK.length);
  return args && tree ? { command: args.argv.join(" "), tree } : undefined;
};

/** `row` with the tree mark its environment carries, and its command line, when it carries one. */
export const markedRow = async (row: TreeRow): Promise<TreeRow> => ({
  ...row,
  ...(await markOf(row.pid)),
});

/** The cgroup v2 path a `/proc/<pid>/cgroup` text names (its `0::` line); undefined where it has none. */
export const cgroupNamed = (text: string): string | undefined =>
  text
    .split("\n")
    .find((line) => line.startsWith("0::"))
    ?.slice(3)
    .trim();

/** Process `pid`'s cgroup v2 path; undefined where it has none, or is gone. */
export const cgroupOf = async (pid: number): Promise<string | undefined> =>
  cgroupNamed(await readFile(`/proc/${pid}/cgroup`, "utf8").catch(() => ""));

/**
 * Every process in the cgroup whose directory is `dir` and in each group
 * below it, by pid, as their `cgroup.procs` list them now. Empty for a group
 * gone.
 */
export const cgroupMembers = async (dir: string): Promise<number[]> => {
  const [own, below] = await Promise.all([
    readFile(join(dir, "cgroup.procs"), "utf8").catch(() => ""),
    readdir(dir, { withFileTypes: true }).catch(() => []),
  ]);
  const nested = await Promise.all(
    below
      .filter((entry) => entry.isDirectory())
      .map((entry) => cgroupMembers(join(dir, entry.name)))
  );
  return [
    ...own
      .split("\n")
      .map(Number)
      .filter((pid) => Number.isSafeInteger(pid) && pid > 1),
    ...nested.flat(),
  ];
};

/**
 * Of `running`, what is still in `child`'s cgroup or one below it: the child
 * itself while it lives, wherever it is, and every other process whose
 * `/proc/<pid>/cgroup` names the child's group. One gone since the table was
 * read is dropped too: there is nothing left to signal. Everything is kept
 * where the child has no cgroup to read (no cgroup v2).
 */
const stillIn = async (
  child: TreeChild,
  running: Map<number, string>
): Promise<Map<number, string>> => {
  const own = child.cgroup;
  if (own === undefined) {
    return running;
  }
  const read = await Promise.all(
    [...running].map(async ([pid, started]) => {
      if (pid === child.pid && child.alive) {
        return [pid, started, true] as const;
      }
      const at = await cgroupOf(pid);
      return [
        pid,
        started,
        at !== undefined && (at === own || at.startsWith(`${own}/`)),
      ] as const;
    })
  );
  return new Map(
    read.flatMap(([pid, started, inside]) => (inside ? [[pid, started]] : []))
  );
};

/**
 * Everything `child` started that is running now, itself included while it
 * lives, by pid with its start: its descendants by parentage, the process
 * group it leads, what an earlier reading found that is still the same
 * process, every process that carries its tree mark in a marked reading, and
 * the descendants of all those.
 *
 * Parentage alone misses what was reparented before the reading, and the
 * group alone misses what left it: a shell the child ran with job control,
 * a browser its driver launched detached. Both together still miss a
 * process that left the group and was orphaned since the last reading: an
 * MCP server's helper started with `setsid` whose launcher exited, under
 * init by the time the child dies. Its environment still carries the
 * child's mark, and every reading taken where the tree is ended or
 * signalled is marked (sessiond server.ts `readTree`). macOS withholds the
 * environment of Apple's platform binaries (`/bin/sleep`, `/bin/bash`), so
 * there the mark finds only the rest (node, a browser, any tool installed
 * apart from the system).
 *
 * ONLY WHAT IS STILL IN THE CHILD'S CGROUP IS ITS TREE. A process that left
 * it was put elsewhere on purpose, by itself or by the service manager:
 * conmon, which podman moves into a `libpod-conmon-<id>.scope` of its own
 * after its double fork and `setsid()`, or anything a user moved into a
 * scope of its own. It is dropped from the tree and never signalled: CawCo
 * signals no process it did not start. A container a session's work started
 * is ended through its runtime as the session ends (agent
 * session-containers.ts), never by a signal from here. The child itself is
 * its own while it lives, wherever it is.
 */
export const treeOf = async (
  child: TreeChild,
  table: readonly TreeRow[]
): Promise<Map<number, string>> => {
  const byParent = new Map<number, TreeRow[]>();
  for (const row of table) {
    const siblings = byParent.get(row.ppid);
    if (siblings) {
      siblings.push(row);
    } else {
      byParent.set(row.ppid, [row]);
    }
  }
  const running = new Map<number, string>();
  const take = (row: TreeRow): void => {
    if (running.has(row.pid) || child.apart?.has(row.pid)) {
      return;
    }
    running.set(row.pid, row.started);
    for (const below of byParent.get(row.pid) ?? []) {
      take(below);
    }
  };
  for (const row of table) {
    // The child's own pid is the child only while it lives: afterwards the
    // number is the system's to hand out again.
    const own =
      (child.mark !== undefined && row.tree === child.mark) ||
      child.known?.get(row.pid) === row.started ||
      (row.pid === child.pid ? child.alive : row.pgid === child.pid);
    if (own) {
      take(row);
    }
  }
  return await stillIn(child, running);
};
