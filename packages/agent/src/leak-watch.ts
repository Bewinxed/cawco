/**
 * WHAT A SESSION STARTS AND LEAKS, THE SESSION IS TOLD. Nothing is stopped,
 * throttled or held for it: every run starts at once and runs to its own
 * end. Every {@link LOOK_MS} the agent reads each keeper child a session
 * runs in (its own process, its workspace's boundary, the OpenCode server it
 * runs on) and every process that child started, and tells the sessions it
 * touches, once per leak, as the hub's own word in their conversation (core
 * `LEAK_FOUND`, hub server.ts `tellSession`):
 *
 * - A PROCESS WHOSE MEMORY KEEPS CLIMBING: resident memory at or past
 *   {@link LEAK_MEMORY_GIB} and higher at each of the last {@link WINDOW}
 *   readings than at the one before it, by {@link CLIMB_MIN} in all. Said
 *   again each time it climbs another threshold's worth.
 * - PROCESSES LEFT BEHIND: a process the child started still running after
 *   the process that started it ended, once it has stayed so
 *   {@link ORPHAN_GRACE_MS} (a command's own output copiers outlive it by a
 *   moment). An orphan is reparented to whoever reaps for its parent: the
 *   service manager or init, above the child itself, or, inside a
 *   workspace's sandbox on Linux, the sandbox's init, which starts nothing
 *   of its own after its runner (boundary/state.ts `Place.idle`). A parent
 *   that runs on outside the child's cgroup has not ended: a browser moves
 *   its main process, alone, to a scope of its own ({@link isLeft}). A browser's
 *   crash handler, which Chromium starts orphaned and which ends with its
 *   browser, is one only once no process of its browser's install runs
 *   ({@link browsersHandlers}); a container's network helper, only once the
 *   process it serves has ended ({@link networkHelpers}).
 *
 * What a child started: on Linux, where the keeper gives each child a cgroup
 * of its own (sessiond cgroup.ts), every process in that cgroup, a
 * double-forked one included; on macOS, for a workspace's boundary, every
 * process its Seatbelt profile names its own (boundary/processes.ts `answering`),
 * wherever it moved. Beside those, its tree, as the keeper reads it (sessiond
 * server.ts `survey`): its descendants, and every process an earlier reading
 * found that is still the same process, so one whose parent ended is still
 * known as the child's. A process that a session's own shell double-forks on
 * a machine whose keeper has no cgroups is out of its tree from its first
 * instant, and is not seen.
 *
 * A delegate whose work item has ended takes no word, and is never told of a
 * leftover: what its session left running in its workspace ends as the hub
 * settles that workspace (hub workspaces.ts `endLeftWork`), or is kept while
 * an artifact shows it. Its parent is told of a climb in memory alone (hub
 * session-notes.ts `tellLeak`).
 *
 * The same reading says which children are working (agent awake.ts holds
 * idle sleep off for them): a child whose processes, itself aside, used at
 * least {@link WORKING_SHARE} of one core since the reading before. A run a
 * session started in its shell and left running past its turn (a probe kit
 * run, a typecheck, a release) is one; the MCP servers a harness keeps idle
 * beside it are not.
 *
 * Why: the owner's word, 2026-10-22, replacing the heavy-run slots that
 * queued every probe, typecheck, landing and release behind 8 fixed
 * slots: "the issue is runaway tests runaway processes etc, javascript
 * shouldn't crash such a machine, if a test leaks it should notify somehow so
 * the agent can fix it. But it doesn't stop it."
 */

import { readFile, readlink } from "node:fs/promises";
import { hostname } from "node:os";
import { basename, dirname, join } from "node:path";
import { CAWCO_ENV } from "@cawco/core/cawco-env";
import {
  cgroupMembers,
  cgroupOf,
  markedRow,
  markOf,
  treeOf,
} from "@cawco/core/child-tree";
import type { LeakFound } from "@cawco/core/harness";
import {
  commandLine,
  cpuTimeUsed,
  executablePath,
  type ProcessLineage,
  processArgs,
  processLineage,
  residentBytes,
} from "@cawco/core/process-identity";
import { shortId } from "@cawco/core/short-id";
import { cutShort } from "@cawco/core/words/helpers";
import { leakWords } from "@cawco/core/words/leaks";
import { firstNames } from "@cawco/providers/names";
import { parseProcId } from "./proc-id";
import { keeperChildren } from "./sessiond-client";

const GIB = 1024 ** 3;

/** How often every child's processes are read. Ours: a minute's climb is six readings, and a leftover is told within a reading of its grace. */
const LOOK_MS = 10_000;
/**
 * The readings a climb spans: six steps of {@link LOOK_MS}, a minute. Ours:
 * a test that leaks keeps leaking for as long as it runs, and a build's or
 * a bundler's peak rises for seconds, then falls.
 */
const WINDOW = 6;
/**
 * The resident memory past which one process that keeps climbing is a leak,
 * in GiB (`CAWCO_LEAK_MEMORY_GIB` to set another, a number above 0). From
 * what runs here measured: a whole probe kit run, every process together,
 * peaks around 8 GiB (composer-canvas on build-box, 2026-10-14: 4.2 GiB peak
 * RSS over its scratch fleet, dashboard build and Chromium; the slot the old
 * heavy-run gate sized from it was twice that, 8 GiB); the largest child
 * tree on build-box on 2026-10-13 was 4.9 GB and the largest Claude session
 * 1.7 GB (sessiond cgroup.ts `CHILD_TASKS`). One process alone past what a
 * whole run reaches, still climbing, is past anything a run needs.
 */
const LEAK_MEMORY_GIB = 8;
const LEAK_MEMORY_ENV = "CAWCO_LEAK_MEMORY_GIB";
/** The least a climb rises over its {@link WINDOW}, in bytes. Ours: under it the readings are a process holding still. */
const CLIMB_MIN = 64 * 1024 ** 2;
/** How far one reading may fall below the one before and the climb still stand, a share. Ours: the allocator's give and take. */
const DIP = 0.01;
/** How long a process stays left behind before its session is told. */
const ORPHAN_GRACE_MS = 10_000;
/**
 * The share of one core a child's processes, itself aside, use between two
 * readings for the child to be working. Ours: an idle MCP server or shell
 * uses well under a hundredth of a core; a bundler, a test run or a compiler
 * uses most of one or more, and its waits for a build or a network answer
 * still sum above a quarter over {@link LOOK_MS}.
 */
const WORKING_SHARE = 0.25;
/** Where the cgroup v2 hierarchy is mounted. */
const CGROUP_ROOT = "/sys/fs/cgroup";
/** The keeper's groups of its children's own groups: `children`, and `children/workspaces` for a workspace's own processes (sessiond cgroup.ts `CHILDREN_GROUP`, `WORKSPACES_GROUP`). */
const CHILDREN_GROUPS = ["/children", "/children/workspaces"];
/** `/proc/<pid>/status`'s pids of a process, one per pid namespace it is in, innermost last. */
const NS_PID = /^NSpid:\s*(.+)$/mu;
const BLANKS = /\s+/u;

/** What a session is told of what its commands left running. */
type LeftWords = typeof leakWords.left;

/** Who a keeper child's leaks are told to, and where its processes run. */
interface LeakTarget {
  instanceIds: string[];
  /** What each of them is told of a leftover, where its harness has words of its own (`Harness.leftBehind`). */
  leftWords: ReadonlyMap<string, LeftWords>;
  /** The workspace whose boundary the child is, when it is one. */
  workspace?: string;
}

/** A process once: its pid and its start, so a pid given out again is another. */
const keyOf = (row: Pick<ProcessLineage, "pid" | "startSeconds">): string =>
  `${row.pid}@${row.startSeconds}`;

/** The leak threshold in bytes ({@link LEAK_MEMORY_GIB}), or why the setting is not one. */
const threshold = (): number => {
  const raw = process.env[LEAK_MEMORY_ENV];
  if (raw === undefined || raw === "") {
    return LEAK_MEMORY_GIB * GIB;
  }
  const gib = Number(raw);
  if (!(Number.isFinite(gib) && gib > 0)) {
    throw new Error(
      `${LEAK_MEMORY_ENV} is the resident memory of a leaking process, in GiB, a number above 0; it is "${raw}"`
    );
  }
  return gib * GIB;
};

const gib = (bytes: number): string =>
  `${(bytes / GIB).toFixed(bytes < GIB ? 2 : 1)} GiB`;

/** What a keeper's cgroup name keeps of a procId: the rest becomes `_` (sessiond cgroup.ts `openChildGroup`). */
const UNNAMEABLE = /[^A-Za-z0-9_-]/gu;

/**
 * Linux: the cgroup dir the keeper made for child `procId` (process `pid`),
 * when it made one: `children/<procId>-<serial>`, or
 * `children/workspaces/<procId>-<serial>` (sessiond cgroup.ts
 * `openChildGroup`). A keeper with no cgroups of its own runs its children
 * in its own group, which may itself be another keeper's child's (a scratch
 * fleet inside a workspace's boundary): that group is not this child's.
 */
const ownGroup = async (
  procId: string,
  pid: number
): Promise<string | undefined> => {
  if (process.platform !== "linux") {
    return;
  }
  const path = await cgroupOf(pid);
  return path &&
    CHILDREN_GROUPS.some((group) => dirname(path).endsWith(group)) &&
    basename(path).startsWith(`${procId.replace(UNNAMEABLE, "_")}-`)
    ? join(CGROUP_ROOT, path)
    : undefined;
};

/** The pid a process has in its innermost pid namespace: what its session's shell calls it. */
const shownPid = async (pid: number): Promise<number> => {
  if (process.platform !== "linux") {
    return pid;
  }
  const status = await readFile(`/proc/${pid}/status`, "utf8").catch(() => "");
  const last = NS_PID.exec(status)?.[1]?.trim().split(BLANKS).at(-1);
  return last ? Number(last) : pid;
};

/** A process's command line, cut to one line a person reads. */
const commandOf = async (pid: number): Promise<string> => {
  const command = ((await commandLine(pid)) ?? "?").replaceAll("`", "'");
  return cutShort(command, 160);
};

/** Where a child's process runs, in words: its workspace, else this machine and its directory. */
const whereOf = async (target: LeakTarget, pid: number): Promise<string> => {
  if (target.workspace) {
    return `in workspace ${shortId(target.workspace)}`;
  }
  const cwd =
    process.platform === "linux"
      ? await readlink(`/proc/${pid}/cwd`).catch(() => undefined)
      : undefined;
  return `on ${hostname()}${cwd ? ` in ${cwd}` : ""}`;
};

/** One process's memory over the last readings, and the threshold multiple last told. */
interface Climb {
  readings: number[];
  told: number;
}

/** What the watch remembers between readings. */
interface Watching {
  climbs: Map<string, Climb>;
  /** Each process's CPU time at its last reading, in microseconds, and when it was read (epoch ms). */
  cpu: Map<string, { at: number; used: number }>;
  /** When each leftover was first seen left behind, by process. */
  left: Map<string, number>;
  /**
   * The leaks told and not yet ended, by id: the sessions told and the
   * processes it names; a memory leak's one process is `climbing`.
   */
  open: Map<
    string,
    { climbing?: string; instanceIds: string[]; keys: string[] }
  >;
  /** Leftovers already told. */
  told: Set<string>;
  /** Each child's processes as last read, by the child's own process, where it has no cgroup. */
  trees: Map<string, Map<number, number>>;
}

/**
 * The processes child `root` started, itself included, from `rows`: its
 * cgroup's when it has its own, else its tree ({@link Watching.trees}) and
 * `named`, the processes a macOS boundary's profile names its own.
 */
const membersOf = async (
  procId: string,
  root: ProcessLineage,
  rows: ReadonlyMap<number, ProcessLineage>,
  byParent: ReadonlyMap<number, ProcessLineage[]>,
  watching: Watching,
  named: readonly number[]
): Promise<Map<number, ProcessLineage>> => {
  const members = new Map<number, ProcessLineage>();
  const group = await ownGroup(procId, root.pid);
  if (group) {
    for (const pid of await cgroupMembers(group)) {
      const row = rows.get(pid);
      if (row) {
        members.set(pid, row);
      }
    }
    members.set(root.pid, root);
    return members;
  }
  const take = (row: ProcessLineage): void => {
    if (members.has(row.pid)) {
      return;
    }
    members.set(row.pid, row);
    for (const child of byParent.get(row.pid) ?? []) {
      take(child);
    }
  };
  take(root);
  for (const pid of named) {
    const row = rows.get(pid);
    if (row) {
      take(row);
    }
  }
  for (const [pid, start] of watching.trees.get(keyOf(root)) ?? []) {
    const row = rows.get(pid);
    if (row?.startSeconds === start) {
      take(row);
    }
  }
  watching.trees.set(
    keyOf(root),
    new Map([...members.values()].map((row) => [row.pid, row.startSeconds]))
  );
  return members;
};

/** A leak to tell: its id, the words the session reads, and what was found, for its row's line. */
interface Told {
  found: LeakFound;
  id: string;
  /** The processes it names, each by {@link keyOf}. */
  keys: string[];
  /** The words session `instanceId` reads. */
  words: (instanceId?: string) => string;
}

/**
 * A climb read once more: the words to tell when it is a leak not yet told
 * at this height, else nothing.
 */
const climbed = async (
  row: ProcessLineage,
  resident: number,
  watching: Watching,
  limit: number,
  target: LeakTarget
): Promise<Told | undefined> => {
  const key = keyOf(row);
  const climb = watching.climbs.get(key) ?? { readings: [], told: 0 };
  watching.climbs.set(key, climb);
  climb.readings = [...climb.readings, resident].slice(-(WINDOW + 1));
  const { readings } = climb;
  const first = readings[0] ?? 0;
  const steady =
    readings.length === WINDOW + 1 &&
    readings.every(
      (reading, at) =>
        at === 0 || reading >= (readings[at - 1] ?? 0) * (1 - DIP)
    ) &&
    resident - first >= CLIMB_MIN;
  const height = Math.floor(resident / limit);
  if (!steady || height < 1 || height <= climb.told) {
    return;
  }
  climb.told = height;
  const [command, pid, where] = await Promise.all([
    commandOf(row.pid),
    shownPid(row.pid),
    whereOf(target, row.pid),
  ]);
  const words = leakWords.memory(
    command,
    pid,
    where,
    gib(resident),
    gib(first),
    LOOK_MS / 1000,
    gib(limit)
  );
  return {
    id: `leak-memory-${key}-${height}`,
    found: { kind: "memory", command, resident: gib(resident) },
    keys: [key],
    words: () => words,
  };
};

/** A workspace boundary's sandbox (boundary/sandboxes.ts `sandboxOf`): Linux's init and what it held at the start, the Mac's processes by its profile. */
type Sandbox =
  { idle: readonly number[]; inner: number } | { members: readonly number[] };

/** A browser's crash handler, by its file's name: Chromium's and Chrome's `chrome_crashpad_handler`, Edge's `msedge_crashpad_handler`, a Mac helper's `… Crashpad Handler`. */
const CRASH_HANDLER = /crashpad[_ ]handler$/iu;
const APP = ".app/";

/** The install a file is part of: its `.app` bundle on the Mac, else its folder (a browser's helpers and crash handler stand beside it). */
const installOf = (path: string): string => {
  const app = path.indexOf(APP);
  return app === -1 ? dirname(path) : path.slice(0, app + APP.length - 1);
};

/**
 * The crash handlers among `members` whose browser still runs: each one
 * whose install a process of `members` that is no crash handler runs from.
 * Chromium starts its crash handlers in a session of their own, their
 * parent gone at once (ppid 1: "the process that started them ended" from
 * their first instant), and each exits once every process it watches has
 * ("Generally speaking the handler process exits when all of its
 * connected clients have exited", crashpad-dev,
 * https://groups.google.com/a/chromium.org/g/crashpad-dev/c/Wpb6JjA75Vo).
 * So a handler is no leftover while its browser runs; once the browser has
 * ended, one still standing is.
 */
const browsersHandlers = async (
  members: ReadonlyMap<number, ProcessLineage>
): Promise<Set<number>> => {
  const files = await Promise.all(
    [...members.keys()].map(
      async (pid) => [pid, await executablePath(pid)] as const
    )
  );
  const handler = (file: string) => CRASH_HANDLER.test(basename(file));
  const running = new Set(
    files.flatMap(([, file]) =>
      file && !handler(file) ? [installOf(file)] : []
    )
  );
  return new Set(
    files.flatMap(([pid, file]) =>
      file && handler(file) && running.has(installOf(file)) ? [pid] : []
    )
  );
};

/** The process whose network namespace pasta serves, in its command line. */
const PASTA_SERVES =
  /\bpasta(?:\.avx2)?\s.*--netns[ =]\/proc\/(\d+)\/ns\/net\b/u;

/**
 * The network helpers among `left` whose container still runs: podman and
 * buildah start `pasta --netns /proc/<pid>/ns/net` for a rootless container
 * or a build's step. It puts itself in the background as it starts, so its
 * parent is gone from its first instant, and it exits when that namespace
 * does (pasta(1), `--no-netns-quit`). One still standing after the process
 * it names has ended is a leftover.
 */
const networkHelpers = async (
  left: readonly ProcessLineage[],
  rows: ReadonlyMap<number, ProcessLineage>
): Promise<Set<number>> => {
  const served = await Promise.all(
    left.map(async (row) => {
      const pid = PASTA_SERVES.exec((await commandLine(row.pid)) ?? "")?.[1];
      return pid && rows.has(Number(pid)) ? [row.pid] : [];
    })
  );
  return new Set(served.flat());
};

/** The processes of `left` that started without a parent and end by themselves with what they serve, which still runs. */
const helpersAtWork = async (
  left: readonly ProcessLineage[],
  members: ReadonlyMap<number, ProcessLineage>,
  rows: ReadonlyMap<number, ProcessLineage>
): Promise<Set<number>> => {
  if (left.length === 0) {
    return new Set();
  }
  const [handlers, networks] = await Promise.all([
    browsersHandlers(members),
    networkHelpers(left, rows),
  ]);
  return new Set([...handlers, ...networks]);
};

/** Who adopts what child `root`'s processes leave behind, outside any sandbox of its own: the kernel hands an orphan to a process above it, so one above `root`, or init. */
const adoptersOf = (
  root: number,
  rows: ReadonlyMap<number, ProcessLineage>
): Set<number> => {
  const above = new Set([1]);
  for (
    let at = rows.get(root)?.ppid;
    at && !above.has(at);
    at = rows.get(at)?.ppid
  ) {
    above.add(at);
  }
  return above;
};

/**
 * Whether what started `row` has ended: its parent is one of `adopters`. A
 * parent that is neither one nor among `members` still runs, moved out of
 * the child's cgroup, and is read by its own parent in turn: Chromium asks
 * systemd for a scope of its own (`StartTransientUnit`) for its main process
 * alone, and the zygotes and services it started stay in the cgroup they
 * began in (2026-11-22: three of a running Playwright script's browser were
 * told as left behind).
 */
const isLeft = (
  row: ProcessLineage,
  members: { has: (pid: number) => boolean },
  adopters: ReadonlySet<number>,
  rows: ReadonlyMap<number, ProcessLineage>
): boolean => {
  const passed = new Set<number>();
  let at: number | undefined = row.ppid;
  while (at !== undefined && !passed.has(at)) {
    if (adopters.has(at)) {
      return true;
    }
    if (members.has(at)) {
      return false;
    }
    passed.add(at);
    at = rows.get(at)?.ppid;
  }
  return false;
};

/** The leftovers of `members` past their grace and not yet told, in words; nothing when there are none. */
const leftovers = async (
  root: ProcessLineage,
  members: ReadonlyMap<number, ProcessLineage>,
  rows: ReadonlyMap<number, ProcessLineage>,
  sandbox: Sandbox | undefined,
  watching: Watching,
  target: LeakTarget
): Promise<Told | undefined> => {
  const init = sandbox && "inner" in sandbox ? sandbox : undefined;
  const idle = new Set(init?.idle);
  const adopters = adoptersOf(root.pid, rows);
  if (init) {
    adopters.add(init.inner);
  }
  const now = Date.now();
  const orphans = [...members.values()].filter(
    (row) =>
      row.pid !== root.pid &&
      !idle.has(row.pid) &&
      isLeft(row, members, adopters, rows) &&
      !watching.told.has(keyOf(row))
  );
  const serving = await helpersAtWork(orphans, members, rows);
  const due: ProcessLineage[] = [];
  for (const row of orphans) {
    const key = keyOf(row);
    // Its grace starts over once what it serves has ended.
    if (serving.has(row.pid)) {
      watching.left.delete(key);
      continue;
    }
    const since = watching.left.get(key) ?? now;
    watching.left.set(key, since);
    if (now - since >= ORPHAN_GRACE_MS) {
      due.push(row);
    }
  }
  if (due.length === 0) {
    return;
  }
  for (const row of due) {
    watching.told.add(keyOf(row));
  }
  const named = await Promise.all(
    firstNames(due).shown.map(async (row) => {
      const [command, pid] = await Promise.all([
        commandOf(row.pid),
        shownPid(row.pid),
      ]);
      const minutes = Math.max(
        0,
        Math.round((now / 1000 - row.startSeconds) / 60)
      );
      return `\`${command}\` (pid ${pid}, started ${minutes} min ago)`;
    })
  );
  const where = await whereOf(target, root.pid);
  return {
    id: `leak-left-${due.map(keyOf).join(",")}`,
    found: { kind: "left", count: due.length },
    keys: due.map(keyOf),
    words: (instanceId = "") =>
      (target.leftWords.get(instanceId) ?? leakWords.left)(
        due.length,
        named.join(", "),
        due.length - named.length,
        where
      ),
  };
};

/** Forgets what no process in `alive` is any more. */
const forget = (watching: Watching, alive: ReadonlySet<string>): void => {
  for (const map of [watching.climbs, watching.left, watching.cpu]) {
    for (const key of map.keys()) {
      if (!alive.has(key)) {
        map.delete(key);
      }
    }
  }
  for (const key of watching.told) {
    if (!alive.has(key)) {
      watching.told.delete(key);
    }
  }
  for (const key of watching.trees.keys()) {
    if (!alive.has(key)) {
      watching.trees.delete(key);
    }
  }
};

/** How the watch reaches the agent: who a child's leaks are told to, a boundary's sandbox, and the telling. */
interface LeakOptions {
  /** A leak told before has ended ({@link endedLeaks}): its sessions and its id. */
  ended: (instanceIds: string[], id: string) => void;
  sandboxOf: (
    workspace: string,
    pid: number,
    pids: readonly number[]
  ) => Promise<Sandbox | undefined>;
  targetOf: (procId: string, pid: number) => LeakTarget;
  tell: (
    instanceId: string,
    id: string,
    words: string,
    found: LeakFound
  ) => void;
}

/** One reading of the machine's process table, by pid and by parent. */
interface Table {
  byParent: ReadonlyMap<number, ProcessLineage[]>;
  rows: ReadonlyMap<number, ProcessLineage>;
}

/**
 * What child `root`'s processes, itself aside, did since their last reading:
 * the share of one core they used together and the busiest one's pid, or
 * nothing when none was read before.
 */
const cpuSince = async (
  root: ProcessLineage,
  members: ReadonlyMap<number, ProcessLineage>,
  watching: Watching
): Promise<{ busiest: number; share: number } | undefined> => {
  const shares = await Promise.all(
    [...members.values()].map(async (row) => {
      const used = await cpuTimeUsed(row.pid);
      if (used === undefined) {
        return;
      }
      const key = keyOf(row);
      const at = Date.now();
      const before = watching.cpu.get(key);
      watching.cpu.set(key, { at, used });
      return row.pid === root.pid || !before || at <= before.at
        ? undefined
        : {
            pid: row.pid,
            share: (used - before.used) / 1000 / (at - before.at),
          };
    })
  );
  let busiest: { pid: number; share: number } | undefined;
  let share = 0;
  for (const one of shares) {
    if (one) {
      share += one.share;
      busiest = !busiest || one.share > busiest.share ? one : busiest;
    }
  }
  return busiest ? { busiest: busiest.pid, share } : undefined;
};

/** One keeper child read once: its leaks found, told to its sessions; the words for its work when it is {@link WORKING_SHARE} busy. */
const lookAtChild = async (
  child: { pid: number; procId: string; target: LeakTarget },
  table: Table,
  watching: Watching,
  limit: number,
  options: LeakOptions
): Promise<string | undefined> => {
  const root = table.rows.get(child.pid);
  if (!root) {
    return;
  }
  const sandbox = child.target.workspace
    ? await options.sandboxOf(child.target.workspace, child.pid, [
        ...table.rows.keys(),
      ])
    : undefined;
  const members = await membersOf(
    child.procId,
    root,
    table.rows,
    table.byParent,
    watching,
    sandbox && "members" in sandbox ? sandbox.members : []
  );
  const memory = await Promise.all(
    [...members.values()].map(async (row) => {
      const resident = await residentBytes(row.pid);
      return resident === undefined
        ? undefined
        : climbed(row, resident, watching, limit, child.target);
    })
  );
  const left = await leftovers(
    root,
    members,
    table.rows,
    sandbox,
    watching,
    child.target
  );
  for (const found of [...memory, left]) {
    if (found) {
      console.warn(
        `[leaks] ${child.procId}: ${found.words()} (told ${child.target.instanceIds.join(", ")})`
      );
      for (const instanceId of child.target.instanceIds) {
        options.tell(
          instanceId,
          found.id,
          found.words(instanceId),
          found.found
        );
      }
      watching.open.set(found.id, {
        instanceIds: child.target.instanceIds,
        keys: found.keys,
        ...(found.found.kind === "memory" ? { climbing: found.keys[0] } : {}),
      });
    }
  }
  const cpu = await cpuSince(root, members, watching);
  if (!cpu || cpu.share < WORKING_SHARE) {
    return;
  }
  return `\`${await commandOf(cpu.busiest)}\` in session ${child.target.instanceIds.map((id) => shortId(id)).join(", ")} (${Math.round(cpu.share * 100)}% of a core)`;
};

/**
 * The leaks told that have ended since, each said to `ended` once and
 * forgotten: every process it named gone from `alive`, or the one a memory
 * leak names fallen back under `limit` at its last reading (it is told
 * again should it climb past it again).
 */
const endedLeaks = (
  watching: Watching,
  alive: ReadonlySet<string>,
  limit: number,
  ended: LeakOptions["ended"]
): void => {
  for (const [id, leak] of watching.open) {
    const climb = leak.climbing
      ? watching.climbs.get(leak.climbing)
      : undefined;
    const fell =
      climb !== undefined && (climb.readings.at(-1) ?? limit) < limit;
    if (!(fell || leak.keys.every((key) => !alive.has(key)))) {
      continue;
    }
    if (climb && fell) {
      climb.told = 0;
    }
    watching.open.delete(id);
    console.info(
      `[leaks] ${id} ended (${fell ? "its memory fell back" : "its processes are gone"}), told ${leak.instanceIds.join(", ")}`
    );
    ended(leak.instanceIds, id);
  }
};

/** The keeper children working at the watch's last reading, in words: what awake.ts holds idle sleep off for. */
let working: readonly string[] = [];

/** The runs the sessions' processes are working on, as the leak watch last read them ({@link WORKING_SHARE}). */
export const runsWorking = (): readonly string[] => working;

/** Who each keeper child's leaks are told to, as the watch was started ({@link watchLeaks}). */
let targeting: LeakOptions["targetOf"] | undefined;
/** What the watch remembers between readings, from its start on. */
let remembered: Watching | undefined;

/**
 * What the commands of the session whose harness is keeper child `child`
 * left running: each process of the child's whose parent has ended and whose
 * parent's own end left nothing above it, as a leftover reads ({@link
 * leftovers}, its grace aside), one a process group. What is the child's is
 * read by the keeper's own rule for what it ends ({@link endsWithChild}),
 * with what the watch has seen of its tree, so nothing the keeper would end
 * is missed. `shellMark` is the
 * variable the harness's shell sets and what else it starts lacks: an
 * orphan whose environment can be read and has no such mark is an MCP
 * server's or a hook's helper, which ends with the harness. None before the
 * watch has started.
 */
export const leftRoots = async (
  child: { pid: number; procId: string },
  shellMark: string | undefined
): Promise<ProcessLineage[]> => {
  const lineage = await processLineage();
  const rows = new Map(lineage.map((row) => [row.pid, row]));
  const root = rows.get(child.pid);
  if (!(root && remembered)) {
    return [];
  }
  const known = new Map(
    [...(remembered.trees.get(keyOf(root)) ?? [])].flatMap(([pid, start]) => {
      const row = rows.get(pid);
      return row?.startSeconds === start ? [[pid, row.started] as const] : [];
    })
  );
  const members = new Map(
    (await endsWithChild(child.procId, child.pid, known)).flatMap((pid) => {
      const row = rows.get(pid);
      return row ? [[pid, row] as const] : [];
    })
  );
  const left = orphansIn(child.pid, [...members.keys()], rows);
  const pids = new Set(left.map((row) => row.pid));
  const serving = await helpersAtWork(left, members, rows);
  const roots = left.filter(
    (row) =>
      !(pids.has(row.ppid) || serving.has(row.pid)) &&
      (row.pgid === row.pid || !pids.has(row.pgid))
  );
  const own = await Promise.all(
    roots.map(async (row) => {
      const env = (await processArgs(row.pid))?.env ?? [];
      return (
        shellMark === undefined ||
        env.length === 0 ||
        env.some((variable) => variable.startsWith(`${shellMark}=`))
      );
    })
  );
  return roots.filter((_row, at) => own[at]);
};

/**
 * Linux: what session `instanceId` left running on the host, outside any
 * workspace's boundary: in the cgroup the keeper gave a child that runs for
 * that session alone (its harness, never a server several sessions share),
 * each process whose parent has ended, as a leftover reads
 * ({@link leftovers}, its grace aside), and everything below one. A
 * double-forked server, a daemon's detached helper and what a stack the
 * session ran let go of are found wherever they moved, cgroups being
 * inherited; the harness itself and what it still runs are not. What a
 * workspace's boundary holds is the boundary's to read (boundary/work.ts
 * `sessionWork`). None where the keeper has no cgroups, or before the watch
 * has started.
 */
export const leftBehind = async (
  instanceId: string
): Promise<ProcessLineage[]> => {
  const target = targeting;
  if (process.platform !== "linux" || !target) {
    return [];
  }
  const lineage = await processLineage();
  const rows = new Map(lineage.map((row) => [row.pid, row]));
  const found = new Map<number, ProcessLineage>();
  for (const child of await keeperChildren()) {
    const touched = target(child.procId, child.pid);
    const own =
      !touched.workspace &&
      touched.instanceIds.length === 1 &&
      touched.instanceIds[0] === instanceId;
    const group = own ? await ownGroup(child.procId, child.pid) : undefined;
    if (group) {
      for (const row of orphansIn(
        child.pid,
        await cgroupMembers(group),
        rows
      )) {
        found.set(row.pid, row);
      }
    }
  }
  return [...found.values()];
};

/**
 * The processes that end as session `instanceId` does. Its harness, where
 * the keeper runs one for that session alone, ends with everything it
 * started, a command left behind with `&`, `nohup` or `setsid` among them:
 * read by the keeper's own rule for what it ends (core child-tree.ts
 * `treeOf`, and the child's cgroup). A server several sessions may share
 * (OpenCode's) runs on: what still hangs from it and names no other session
 * ends with this one's turn and its folder's services, and what a command
 * left behind goes on.
 */
export const endsWithSession = async (
  instanceId: string
): Promise<ReadonlySet<number>> => {
  const ending = new Set<number>();
  const target = targeting;
  if (!target) {
    return ending;
  }
  for (const { pid, procId } of await keeperChildren()) {
    if (!target(procId, pid).instanceIds.includes(instanceId)) {
      continue;
    }
    const { kind } = parseProcId(procId);
    if (kind === "boundary") {
      // A workspace's, which no session with a folder of its own runs in.
      continue;
    }
    for (const one of await (kind === "opencode-server"
      ? endsOnServer(pid, instanceId)
      : endsWithChild(procId, pid))) {
      ending.add(one);
    }
  }
  return ending;
};

/** What the keeper ends with its child `procId` (process `pid`), itself included, as it would read it now; `known` is what was seen of its tree before, by pid with its start. */
const endsWithChild = async (
  procId: string,
  pid: number,
  known?: ReadonlyMap<number, string>
): Promise<number[]> => {
  const [group, cgroup, marked, lineage] = await Promise.all([
    ownGroup(procId, pid),
    cgroupOf(pid),
    markOf(pid),
    processLineage(),
  ]);
  const tree = await treeOf(
    { alive: true, cgroup, known, mark: marked?.tree, pid },
    // Its own cgroup holds whatever its mark would find.
    group ? lineage : await Promise.all(lineage.map(markedRow))
  );
  return [...tree.keys(), ...(group ? await cgroupMembers(group) : [])];
};

/** What still hangs from the server at `pid` and is not another session's than `instanceId`, by the session its environment names. */
const endsOnServer = async (
  pid: number,
  instanceId: string
): Promise<number[]> => {
  const rows = await processLineage();
  const below = new Set([pid]);
  for (let grew = true; grew;) {
    grew = false;
    for (const row of rows) {
      if (!below.has(row.pid) && below.has(row.ppid)) {
        below.add(row.pid);
        grew = true;
      }
    }
  }
  below.delete(pid);
  const named = `${CAWCO_ENV.instanceId}=`;
  const ends = await Promise.all(
    [...below].map(async (one) =>
      ((await processArgs(one))?.env ?? []).some(
        (variable) =>
          variable.startsWith(named) && variable !== `${named}${instanceId}`
      )
        ? []
        : [one]
    )
  );
  return ends.flat();
};

/**
 * The processes among `pids` (a child's cgroup) whose parent has ended, child
 * `root` aside, and every one of `pids` below one of them, from `rows`.
 */
const orphansIn = (
  root: number,
  pids: readonly number[],
  rows: ReadonlyMap<number, ProcessLineage>
): ProcessLineage[] => {
  const members = new Set([root, ...pids]);
  const adopters = adoptersOf(root, rows);
  const taken = new Set(
    pids.filter((pid) => {
      const row = rows.get(pid);
      return (
        row !== undefined &&
        pid !== root &&
        isLeft(row, members, adopters, rows)
      );
    })
  );
  for (let grew = true; grew;) {
    grew = false;
    for (const pid of members) {
      const row = rows.get(pid);
      if (row && !taken.has(pid) && taken.has(row.ppid)) {
        taken.add(pid);
        grew = true;
      }
    }
  }
  return [...taken].flatMap((pid) => rows.get(pid) ?? []);
};

/**
 * Starts the watch: every {@link LOOK_MS}, each keeper child `targetOf`
 * names sessions for is read, and each leak found is handed to `tell` with
 * its sessions, its id (one leak's, the same however often it is found) and
 * its words. `sandboxOf` answers a workspace boundary's sandbox (boundary/sandboxes.ts
 * `sandboxOf`). Once per agent.
 */
export const watchLeaks = (options: LeakOptions): void => {
  targeting = options.targetOf;
  const watching: Watching = {
    climbs: new Map(),
    cpu: new Map(),
    left: new Map(),
    open: new Map(),
    trees: new Map(),
    told: new Set(),
  };
  remembered = watching;
  /** The last look's failure, said once until it changes. */
  let failed: string | undefined;
  const look = async (): Promise<void> => {
    const limit = threshold();
    const children = (await keeperChildren())
      .map((child) => ({
        ...child,
        target: options.targetOf(child.procId, child.pid),
      }))
      .filter((child) => child.target.instanceIds.length > 0);
    if (children.length === 0 && watching.open.size === 0) {
      forget(watching, new Set());
      working = [];
      return;
    }
    // Read while a leak told is open, sessions or none: a leftover outlives
    // the session that left it.
    const lineage = await processLineage();
    const byParent = new Map<number, ProcessLineage[]>();
    for (const row of lineage) {
      byParent.set(row.ppid, [...(byParent.get(row.ppid) ?? []), row]);
    }
    const table: Table = {
      rows: new Map(lineage.map((row) => [row.pid, row])),
      byParent,
    };
    const now: string[] = [];
    for (const child of children) {
      const work = await lookAtChild(child, table, watching, limit, options);
      if (work) {
        now.push(work);
      }
    }
    working = now;
    const alive = new Set(lineage.map(keyOf));
    endedLeaks(watching, alive, limit, options.ended);
    forget(watching, alive);
  };
  const again = (): void => {
    setTimeout(() => {
      look()
        .then(() => {
          failed = undefined;
        })
        .catch((error: unknown) => {
          const why = error instanceof Error ? error.message : String(error);
          if (why !== failed) {
            failed = why;
            console.error(
              `[leaks] a look at the sessions' processes failed: ${why}`
            );
          }
        })
        .finally(again);
    }, LOOK_MS).unref();
  };
  again();
};
