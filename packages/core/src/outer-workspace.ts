/**
 * Whether this process itself runs inside a workspace's boundary: a scratch
 * daemon, or its keeper, that an agent started from its workspace's shell.
 * No boundary can be put inside another there (bwrap is left no namespace to
 * make, and Seatbelt never nests: boundary-nesting.ts), so what such a daemon
 * starts runs with no walls but the outer ones.
 *
 * THE ONE THING THAT MUST NEVER HAPPEN is a daemon on a host taken for one in
 * here: every delegate's commands would run as the person, unconfined. So:
 *
 * - The answer is the kernel's, of this process, never an environment
 *   variable's: `CAWCO_WORKSPACE` is one a host's daemon can be handed.
 * - Every fact must hold, and whatever cannot be told is a no, which leaves
 *   the daemon to put up its own walls, or be refused, as anywhere else.
 * - Walls pass by inheritance alone, so the process that starts a command
 *   without its own is the one that proves this: the keeper asks it of
 *   itself (sessiond.ts `SessiondSpawnWithin`), and what the daemon that asked
 *   for the start says of itself only chooses what it asks for.
 *
 * It says nothing of which walls the outer boundary has: what runs in here
 * reaches what the outer workspace's own shell does, no less and no more.
 */
import { lstatSync, readdirSync, readFileSync, readlinkSync } from "node:fs";
import { basename, dirname } from "node:path";
import { MEMBERSHIP_PREFIX, membershipName } from "./boundary-membership";
import { nestedSeatbeltRefusal, RUNNER_NAME } from "./boundary-nesting";
import { seatbeltLetsLookUp } from "./process-identity";
import { hostEnvironment } from "./session-env";
import { isWorkspaceId } from "./workspace-id";
import { systemProgram } from "./workspace-needs";

/** A runner's FIFO (agent boundary/state.ts `fifoOf`): in its workspace's read-only dir, whose name the group `id` holds. */
const RUNNER_FIFO =
  /^\/.*\/workspaces\/(?<id>[^/]+)\/ro\/runner-[0-9a-f]+\.fifo$/u;

/** The capability sets of `/proc/self/status`, all empty in a boundary, the bounding one with them: nothing here is ever root again. */
const CAPABILITY_SETS = ["CapInh", "CapPrm", "CapEff", "CapBnd", "CapAmb"];
const NO_CAPABILITY = /^0+$/u;

/**
 * The namespaces a Linux boundary's processes share, all five. Each is compared
 * with the runner's, never with the host's, so a boundary of any build is told
 * by the same rule.
 */
const NAMESPACES = ["pid", "mnt", "net", "user", "ipc"];

/** The first pid namespace of a machine, the host's (the kernel's `PROC_PID_INIT_INO`, 0xEFFFFFFC). */
const HOST_PIDS = "pid:[4026531836]";

/** A process's entry in `/proc`. */
const PID = /^\d+$/u;
const OCTAL_ESCAPE = /\\([0-7]{3})/gu;

/** What the kernel says of this process on Linux ({@link boundaryAround}). */
interface LinuxFacts {
  /** The process that is pid 1 to this one: its program, and its pid namespace. */
  readonly init: { readonly pids: string; readonly program: string };
  /** `/proc/self/mountinfo`: each mount point, and whether every mount on it is read-only. */
  readonly mounts: ReadonlyMap<string, boolean>;
  /** This process's {@link NAMESPACES}. */
  readonly namespaces: readonly string[];
  /** Each boundary runner `/proc` shows: its FIFO, and its {@link NAMESPACES}. */
  readonly runners: readonly {
    readonly fifo: string;
    readonly namespaces: readonly string[];
  }[];
  /** The pid `/proc/self` names: this process's own, where `/proc` is its own namespace's. */
  readonly self: string;
  /** `/proc/self/status`, by field. */
  readonly status: ReadonlyMap<string, string>;
}

const namespacesOf = (pid: number | string): string[] =>
  NAMESPACES.map((name) => readlinkSync(`/proc/${pid}/ns/${name}`));

/** Process `pid`'s FIFO and namespaces when it is a boundary's runner: its last two arguments, each whole, are {@link RUNNER_NAME} and a path. srt's own wrappers hold both words inside one long argument, and are none. */
const runnerAt = (pid: string): LinuxFacts["runners"] => {
  try {
    const [name, fifo] = readFileSync(`/proc/${pid}/cmdline`, "utf8")
      .split("\0")
      .slice(-3, -1);
    return name === RUNNER_NAME && fifo
      ? [{ fifo, namespaces: namespacesOf(pid) }]
      : [];
  } catch {
    // Gone, or another user's: no runner this process can tell it shares a boundary with.
    return [];
  }
};

const linuxFacts = (): LinuxFacts => {
  const mounts = new Map<string, boolean>();
  for (const line of readFileSync("/proc/self/mountinfo", "utf8").split("\n")) {
    const [, , , , at, options] = line.split(" ");
    if (at && options) {
      const path = at.replace(OCTAL_ESCAPE, (_, code: string) =>
        String.fromCharCode(Number.parseInt(code, 8))
      );
      const readOnly = options.split(",").includes("ro");
      mounts.set(path, readOnly && (mounts.get(path) ?? true));
    }
  }
  return {
    init: {
      pids: readlinkSync("/proc/1/ns/pid"),
      program: basename(readlinkSync("/proc/1/exe")),
    },
    mounts,
    namespaces: namespacesOf("self"),
    self: readlinkSync("/proc/self"),
    runners: readdirSync("/proc")
      .filter((name) => PID.test(name))
      .flatMap(runnerAt),
    status: new Map(
      readFileSync("/proc/self/status", "utf8")
        .split("\n")
        .map((line): [string, string] => {
          const at = line.indexOf(":");
          return [line.slice(0, at), line.slice(at + 1).trim()];
        })
    ),
  };
};

/**
 * The workspace whose Linux boundary the process `facts` are of runs in: none
 * unless all of these hold. What else makes each true, and so why none is
 * enough alone:
 *
 * - It has no capability, can gain none, and has given up new privileges. So
 *   do a container run with every capability dropped (Kubernetes' restricted
 *   pods), a systemd unit with an empty `CapabilityBoundingSet=`, Flatpak and
 *   any other sandbox bwrap makes. A plain host, an SSH session, WSL2, Toolbox
 *   and Distrobox do not.
 * - Its pid namespace is not the host's, and that namespace's pid 1 is a
 *   bwrap. A container's, a WSL2 distribution's and a unit's with
 *   `PrivatePIDs=` is not the host's either; pid 1 is a bwrap in Flatpak, in
 *   Steam's runtime and in another tool's srt sandbox (Claude Code's own).
 * - A CawCo boundary's runner is in every namespace it is in ({@link
 *   NAMESPACES}). A daemon with walls of its own to put up sees its
 *   workspaces' runners in `/proc`, on a host as in a container, each in
 *   namespaces of its boundary's own. What joined the pid namespace alone
 *   (`nsenter --pid`) is not in the rest.
 * - That runner's folder, its workspace's read-only one, is a mount point
 *   here, and every mount on it and on `/` is read-only. Only the boundary's
 *   bwrap binds that folder onto itself; on the host it is a plain folder,
 *   and a container handed `~/.cawco` has its mount there. The runners a
 *   daemon starts in here have plain folders too, and prove nothing.
 */
const boundaryAround = (facts: LinuxFacts): string | undefined => {
  const [pids] = facts.namespaces;
  if (
    facts.self !== String(process.pid) ||
    facts.status.get("NoNewPrivs") !== "1" ||
    !CAPABILITY_SETS.every((set) =>
      NO_CAPABILITY.test(facts.status.get(set) ?? "")
    ) ||
    pids === HOST_PIDS ||
    facts.init.pids !== pids ||
    facts.init.program !== "bwrap" ||
    facts.mounts.get("/") !== true
  ) {
    return;
  }
  const own = facts.runners.find(
    (runner) =>
      runner.namespaces.every((one, at) => one === facts.namespaces[at]) &&
      facts.mounts.get(dirname(runner.fifo)) === true &&
      (lstatSync(runner.fifo, { throwIfNoEntry: false })?.isFIFO() ?? false)
  );
  return RUNNER_FIFO.exec(own?.fifo ?? "")?.groups?.id;
};

/**
 * Whether bwrap can make no sandbox here, by its own words, asked for the
 * least it makes. Where it can, a daemon puts up its own walls: running with
 * none is only ever in place of a refusal.
 */
const bwrapRefused = (): boolean => {
  const tried = Bun.spawnSync(
    [
      systemProgram("bwrap"),
      "--unshare-user",
      "--dev-bind",
      "/",
      "/",
      systemProgram("true"),
    ],
    {
      env: hostEnvironment(),
      stdin: "ignore",
      stdout: "ignore",
      stderr: "pipe",
    }
  );
  return tried.exitCode === 1 && tried.stderr.toString().startsWith("bwrap: ");
};

/**
 * The workspace whose macOS boundary this process runs in: its Seatbelt
 * profile refuses the names every boundary answers under and allows this
 * workspace's (boundary-membership.ts). A process under no profile, or a
 * permissive one, is let look up both; any other profile, neither.
 * `CAWCO_WORKSPACE` is only the name asked about: the kernel answers whether
 * it is this process's. And Seatbelt refuses a profile beneath it.
 */
const seatbeltAround = (): string | undefined => {
  const named = process.env.CAWCO_WORKSPACE;
  return named &&
    seatbeltLetsLookUp(process.pid, MEMBERSHIP_PREFIX) === false &&
    seatbeltLetsLookUp(process.pid, membershipName(named)) === true &&
    nestedSeatbeltRefusal() !== undefined
    ? named
    : undefined;
};

/** The workspace whose Linux boundary this process runs in ({@link boundaryAround}), and where it can make no sandbox. */
const linuxAround = (): string | undefined => {
  const id = process.platform === "linux" && boundaryAround(linuxFacts());
  return id && bwrapRefused() ? id : undefined;
};

const lookAround = (): string | undefined => {
  try {
    const id = process.platform === "darwin" ? seatbeltAround() : linuxAround();
    return id && isWorkspaceId(id) ? id : undefined;
  } catch {
    // Something of it could not be read, so it is not known: a no.
  }
};

let around: { readonly id: string | undefined } | undefined;

/**
 * The workspace whose boundary this process runs in, as the kernel shows it;
 * undefined anywhere else, and wherever it cannot be told. Looked at once: a
 * process never leaves its namespaces without a capability, nor its Seatbelt
 * profile, and gains neither.
 */
export const outerWorkspace = (): string | undefined => {
  around ??= { id: lookAround() };
  return around.id;
};
