/**
 * sessiond protocol types — the P0 (mechanical extraction) slice of the
 * sessiond design. Status: design only, matching the design document's own
 * header. **Types and endpoint derivation live here; nothing else.** No
 * runtime, no binary, no spawning — leaf P1 builds the daemon against this.
 *
 * Deviation from the design doc, by operator order (PLAN.md contract C7):
 * there is no `CAWCO_SESSIOND` feature flag. Do not add one here.
 *
 * See the design document §3.4 (the verbs sessiond owns), §5 (capability
 * strings and version tolerance), §6 (ring bounds), §9 (socket mode) and §12
 * (endpoint derivation) for the reasoning behind every shape below.
 */

import { createHash } from "node:crypto";
import { existsSync, readdirSync, readlinkSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { makeFolderSync } from "./folders";
import type { ChildLimit } from "./harness";
import { darwinSocketRoot, workspaceScratchRoot } from "./paths/roots";
import type { BuildInfo, SessionLimits } from "./protocol";
import { shortLink } from "./socket-root";
import type { CommandAckStage } from "./stream";

/**
 * Capability string a sessiond speaks, exchanged in `attach`/`welcome`
 * (design §5). A breaking revision is a new string, never a change to this
 * one's meaning.
 */
export const SESSIOND_V1 = "sessiond.v1";

/** What sessiond spawns: built entirely agent-side and handed over opaque (design §3.2). */
export interface ProcSpec {
  args: string[];
  command: string;
  cwd?: string;
  env?: Record<string, string>;
  /**
   * What of the keeper's own environment the child starts with, under `env`:
   * a session's (`session-env.ts` `sessionEnvironment`, the default), or a
   * harness server's (`serverEnvironment`: no `CAWCO_*` at all).
   */
  inherit?: "server" | "session";
  /**
   * A workspace's own process (its boundary, where a delegate's builds,
   * probes and scratch fleets run, or its judge): on Linux the keeper starts
   * it under the workspaces' memory ceiling (sessiond cgroup.ts
   * `WORKSPACES_GROUP`), apart from the person's own sessions.
   */
  workspace?: true;
}

/**
 * `value`, a spawn's spec off the keeper's socket, as a {@link ProcSpec}:
 * undefined when it names no command. Arguments and environment entries that
 * are not strings are left out, as the keeper starts nothing it cannot pass.
 */
export const procSpecOf = (value: unknown): ProcSpec | undefined => {
  if (typeof value !== "object" || value === null) {
    return;
  }
  const field = (key: string): unknown => Reflect.get(value, key);
  const command = field("command");
  if (typeof command !== "string") {
    return;
  }
  const args = field("args");
  const cwd = field("cwd");
  const env = field("env");
  const inherit = field("inherit");
  return {
    command,
    args: Array.isArray(args)
      ? args.filter((arg): arg is string => typeof arg === "string")
      : [],
    ...(typeof cwd === "string" ? { cwd } : {}),
    ...(typeof env === "object" && env !== null
      ? {
          env: Object.fromEntries(
            Object.entries(env).filter(
              (entry): entry is [string, string] => typeof entry[1] === "string"
            )
          ),
        }
      : {}),
    ...(inherit === "server" || inherit === "session" ? { inherit } : {}),
    ...(field("workspace") === true ? { workspace: true as const } : {}),
  };
};

/**
 * agent → sessiond: start a child under sessiond's custody. `procId` is
 * minted by the agent, so sessiond never sees the harness it belongs to;
 * `commandId` names the ack that answers this one spawn.
 */
interface SessiondSpawn {
  commandId: string;
  procId: string;
  spec: ProcSpec;
  type: "spawn";
}

/**
 * agent → sessiond: start a child that has no walls of its own, being inside
 * workspace `within`'s boundary already: a workspace's runner, for a daemon
 * that itself runs in one (outer-workspace.ts). The keeper starts it, so the
 * child is held only if the keeper is: it reads that of itself, and refuses
 * unless `within` is the workspace the kernel shows around it. A request of its
 * own, never a field of `spawn`: a keeper of a build before it answers
 * `unsupported` and starts nothing, where it would pass over a field.
 */
interface SessiondSpawnWithin {
  commandId: string;
  procId: string;
  spec: ProcSpec;
  type: "spawn_within";
  within: string;
}

/**
 * agent → sessiond: the fleet's session limits as the hub said them last.
 * The keeper holds them and writes them to the cgroup of every child it
 * starts from then on, whoever asks for the start (sessiond cgroup.ts), until
 * the next `limits` replaces them. A field absent is no such limit; a keeper
 * no agent has told yet holds none. The agent says them on every connection
 * it opens, before anything else it sends there, and again on every change.
 */
interface SessiondSetLimits {
  commandId: string;
  limits: SessionLimits;
  type: "limits";
}

/** agent → sessiond: bytes on the child's stdin. Opaque — sessiond never parses them. */
interface SessiondWrite {
  commandId: string;
  data: string;
  procId: string;
  type: "write";
}

/** agent → sessiond: a signal for the child, by name (design §3.4 — "Signal names are the whole vocabulary"). */
interface SessiondSignal {
  commandId: string;
  procId: string;
  sig: NodeJS.Signals;
  type: "signal";
}

/** agent → sessiond: close the child's stdin (the SDK's own EOF + grace path). */
interface SessiondStdinEnd {
  commandId: string;
  procId: string;
  type: "stdin_end";
}

/**
 * A keeper that speaks `release` ({@link SessiondRelease}) says so in its
 * welcome's capabilities beside {@link SESSIOND_V1}. One that does not keeps
 * every dead child for as long as it lives, as every keeper before it did.
 */
export const SESSIOND_RELEASE = "sessiond.release";

/**
 * agent → sessiond: the dead child `pid` under `procId` is settled where the
 * agent follows it (its end read by the one thing that needed it), and the
 * keeper lets it go: out of every welcome and listing, its ring with it.
 * Refused while that process is alive; done for one the keeper no longer
 * holds, or holds under another pid (a start since under the same id, whose
 * own end is its own follower's to settle).
 */
interface SessiondRelease {
  commandId: string;
  pid: number;
  procId: string;
  type: "release";
}

/**
 * How long a keeper is given to stop, in seconds, as its unit says it
 * (`TimeoutStopSec=`, launchd's `ExitTimeOut`): its drain gives what it holds
 * a grace inside it (sessiond server.ts `DRAIN_TIMEOUT_MS`). Said by the
 * unit, never left to the machine: systemd's default is 90 s but the
 * person's to set (`DefaultTimeoutStopSec=`; Omarchy sets 2 s, and a keeper
 * stopped there was killed with everything it held after two), and
 * launchd's is 20 s.
 */
export const KEEPER_STOP_SEC = 90;

/** A keeper that speaks `keep` ({@link SessiondKeep}) says so in its welcome's capabilities beside {@link SESSIOND_V1}. */
export const SESSIOND_KEEP = "sessiond.keep";

/** A running process of a child's tree that goes on without it, with everything below it ({@link SessiondKeep}). */
export interface KeptJob {
  pid: number;
  /** The id it is held and listed under from then on. */
  procId: string;
  /** Its start, as core process-identity.ts `ProcessLineage.since` names it: with the pid, this process and no later one. */
  started: string;
}

/**
 * agent → sessiond: `jobs`, processes the child `procId` started, are held
 * from now on for themselves: each is out of the child's tree, so no end of
 * the child reaches it, and is listed, signalled and drained as a child of
 * this keeper under its own id until everything of it has ended. It has no
 * stdin here, no lines, and no exit code: it is not the keeper's own
 * process. All of them, or none and a refusal.
 */
interface SessiondKeep {
  commandId: string;
  jobs: KeptJob[];
  procId: string;
  type: "keep";
}

/**
 * `value`, a `keep`'s jobs off the keeper's socket: undefined when any of
 * them names no process.
 */
export const keptJobsOf = (value: unknown): KeptJob[] | undefined => {
  if (!Array.isArray(value) || value.length === 0) {
    return;
  }
  const jobs = value.flatMap((one: unknown): KeptJob[] => {
    if (typeof one !== "object" || one === null) {
      return [];
    }
    const pid: unknown = Reflect.get(one, "pid");
    const procId: unknown = Reflect.get(one, "procId");
    const started: unknown = Reflect.get(one, "started");
    return typeof pid === "number" &&
      Number.isSafeInteger(pid) &&
      pid > 1 &&
      typeof procId === "string" &&
      procId !== "" &&
      typeof started === "string"
      ? [{ pid, procId, started }]
      : [];
  });
  return jobs.length === value.length ? jobs : undefined;
};

/**
 * agent → sessiond: follow a child's stdout ring. `afterSeq` present is a
 * resume; absent follows from now — the same subscribe choreography as the
 * Ledger Protocol's {@link import('./stream').StreamSubscribe}.
 */
interface SessiondSubscribe {
  afterSeq?: number;
  procId: string;
  type: "subscribe";
}

/** agent → sessiond: what is alive, right now. */
interface SessiondList {
  type: "list";
}

/** One child as sessiond currently knows it. */
export interface SessiondProcInfo {
  alive: boolean;
  /**
   * Where the child was spawned, echoed back from its {@link ProcSpec}.
   *
   * An agent that restarted knows sessiond is holding a child but not what
   * directory it belongs to, and a reattach needs one. Without this the only
   * survivors it could adopt were the ones the hub happened to name — so a
   * session the hub had written off was left running with nobody pumping it.
   */
  cwd?: string;
  exitCode?: number;
  /** The ring's current head seq for this child. */
  head: number;
  pid: number;
  procId: string;
  /**
   * The signal a dead child was killed by. With `exitCode` it is the whole of
   * how it ended: a child killed by a signal has no exit code, and a reader
   * that learns of the death from a listing (not a `proc.exit`) has nothing
   * else to say it is over. The OS names it through Node, and a platform can
   * name one `NodeJS.Signals` does not list: held as the provider's string.
   */
  signal?: string;
  /** A dead child's last words on stderr ({@link SessiondExit.stderr}). */
  stderr?: string;
}

/**
 * sessiond → agent: the reply to `attach`/`list`. `epoch` is a per-boot UUID
 * (design §7's srcEpoch) — a cursor from a previous epoch is a dead cursor,
 * never replayed against.
 */
export interface SessiondWelcome {
  build: BuildInfo;
  capabilities: readonly string[];
  /**
   * Linux, cgroup v2: the cgroup this keeper starts its children under, as
   * `/proc/<pid>/cgroup` names it (its `children` group, or its own when it
   * makes none). A start's room is read under the memory limits at and above
   * it (agent machine-room.ts `measureMemoryRoom`). Absent elsewhere.
   */
  cgroup?: string;
  epoch: string;
  procs: SessiondProcInfo[];
  type: "welcome";
}

/** sessiond → agent: one line of a child's stdout, sequenced within its epoch. */
export interface SessiondLine {
  data: string;
  procId: string;
  seq: number;
}

/** sessiond → agent, live fan-out of one sequenced line. */
interface SessiondDelta {
  event: SessiondLine;
  type: "proc.line";
}

/** sessiond → agent when the requested gap is inside the ring: contiguous, ascending. */
interface SessiondBacklog {
  events: SessiondLine[];
  procId: string;
  type: "proc.backlog";
}

/**
 * sessiond → agent when the gap is unrecoverable — the ring overflowed, or
 * `afterSeq` names a dead epoch. An honest refusal, never a partial replay
 * (design §6); the agent says so with a `FRAMES_LOST` frame.
 */
interface SessiondReset {
  nextSeq: number;
  /**
   * The earliest seq sessiond can still serve, when it holds one at all.
   *
   * `nextSeq` answers "where does MY stream resume" — past `head`, because a
   * refused subscriber is left following from now. That is the right answer
   * for a wrapper feeding the SDK, and the wrong one for a caller that asked
   * from the ring's start to READ what is there: it names a line the child has
   * not written yet, so a peek that reopens on it reads nothing at all. This
   * field is the other question — "how far back do you go" — and is absent
   * only when the ring has nothing left (`oldest > head`), or from a sessiond
   * built before it existed.
   */
  oldest?: number;
  procId: string;
  type: "proc.reset";
}

/** sessiond → agent: a child exited. Delivered once per procId per epoch. */
interface SessiondExit {
  exitCode: number | null;
  /** The process that exited: what a {@link SessiondRelease} of it names. Absent from a keeper that predates it. */
  pid?: number;
  procId: string;
  /** The signal it was killed by, as the OS names it ({@link SessiondProcInfo.signal}). */
  signal: string | null;
  /**
   * The last of what the child wrote on stderr, as bytes the keeper never
   * read (sessiond server.ts `STDERR_TAIL_BYTES`): what a process that
   * refused to start said about why. Absent when it wrote nothing there, and
   * from a keeper that predates it.
   */
  stderr?: string;
  type: "proc.exit";
}

/**
 * sessiond → every attached agent: a child reached a limit its cgroup holds
 * it to. `tasks`: a fork or clone in it was refused at its `pids.max`
 * (`pids.events` max rose); `memory`: the kernel's OOM killer ended a process
 * in it at its `memory.max` (`memory.events` oom_kill rose). Said once per
 * run of refusals: a fork loop refused every moment is one report, and it is
 * said again only after a quiet reading. `count` is the counter's value then,
 * which, with `group`, names the report: every connection hears it, and an
 * agent holding several says it once.
 */
export interface SessiondLimit {
  count: number;
  /** The child's cgroup, by its name under the keeper's `children`. */
  group: string;
  limit: ChildLimit;
  /** The limit: tasks, or bytes. */
  max: number;
  pid: number;
  procId: string;
  type: "proc.limit";
}

/**
 * sessiond → agent, the lifecycle of a mutating command. Unknown message
 * types are answered, never fatal (design §5): sessiond replies `failed`
 * with `reason: 'unsupported: <type>'` and keeps the connection; the agent
 * treats that as a capability probe result, not an error.
 */
export interface SessiondAck {
  commandId: string;
  reason?: string;
  stage: CommandAckStage;
  type: "ack";
}

/**
 * sessiond → every attached agent, once, when it starts to drain (a SIGTERM:
 * its service is stopping or restarting). From then it starts no child and
 * accepts no connection; its children are ended and it exits. A client that
 * hears it carries no new work to this keeper: the next start dials whichever
 * keeper listens next.
 */
interface SessiondDraining {
  type: "draining";
}

/** The reason a `spawn` sent to a draining keeper is refused with. */
export const SESSIOND_DRAINING =
  "draining: it is shutting down and starts nothing more";

/**
 * How a `spawn` refused at the machine's process limit starts its `reason`:
 * `process-limit: <which limit, and how full>`. The keeper refuses rather than
 * start a child that would leave it no room for its own threads (a Bun process
 * that cannot create one aborts, and takes every child it holds with it).
 */
export const SESSIOND_PROCESS_LIMIT = "process-limit";

export type SessiondClientMessage =
  | SessiondSpawn
  | SessiondSpawnWithin
  | SessiondSetLimits
  | SessiondWrite
  | SessiondSignal
  | SessiondStdinEnd
  | SessiondRelease
  | SessiondKeep
  | SessiondSubscribe
  | SessiondList;

export type SessiondServerMessage =
  | SessiondWelcome
  | SessiondDelta
  | SessiondBacklog
  | SessiondReset
  | SessiondExit
  | SessiondLimit
  | SessiondAck
  | SessiondDraining;

/**
 * The socket dial string a caller connects/listens on — filesystem unix
 * socket on linux/darwin, a reserved named-pipe name on win32 (design §12).
 * `node:net` accepts all three shapes in `listen()`/`connect()`; only the
 * derivation branches.
 *
 * - linux : `$XDG_RUNTIME_DIR/cawco/sessiond.sock`, else `~/.cawco/sessiond.sock`.
 *   `XDG_RUNTIME_DIR` is safe here because the install path already requires
 *   lingering, which keeps the runtime dir alive across logout; `~/.cawco`
 *   covers ad-hoc runs.
 * - darwin: `~/.cawco/sessiond.sock` always, reached by its short name
 *   `<socket root>/c-<home hash>/sessiond.sock`
 *   ({@link sessiondLinkDir}):
 *   `sun_path` is 104 bytes on darwin, and `~/.cawco/sessiond-<version>.sock`
 *   under a long username passes it. The socket file stays in `~/.cawco`, so
 *   a keeper and a launchd unit of an earlier build are where they were.
 * - win32 : `\\.\pipe\cawco-sessiond-<user>` — a name reservation. Windows
 *   implementation is out of scope for this leaf; only the string is fixed
 *   so nothing downstream has to change when it lands.
 */
export const sessiondEndpoint = (): string => {
  switch (process.platform) {
    case "win32": {
      const user = process.env.USERNAME ?? process.env.USER ?? "default";
      return `\\\\.\\pipe\\cawco-sessiond-${user}`;
    }
    case "darwin":
      return join(sessiondLinkDir(), "sessiond.sock");
    case "aix":
    case "android":
    case "cygwin":
    case "freebsd":
    case "haiku":
    case "linux":
    case "netbsd":
    case "openbsd":
    case "sunos":
      break;
  }
  // linux, and every other platform Node reports: same derivation as
  // linux's documented case, since XDG_RUNTIME_DIR is the same signal
  // wherever it is set.
  const runtimeDir = process.env.XDG_RUNTIME_DIR;
  return runtimeDir
    ? join(runtimeDir, "cawco", "sessiond.sock")
    : join(homedir(), ".cawco", "sessiond.sock");
};

/**
 * macOS: sessiond's dir `~/.cawco` by its short name
 * (`c-<home hash>` in the socket root, `root`, paths/roots.ts
 * `darwinSocketRoot`; socket-root.ts `shortLink`), made or made again first.
 * Every derivation of the endpoint passes here, so after a restart clears
 * `/private/tmp` whichever side starts first makes the name again. The dir is
 * made before its name: on a new HOME nobody has made it yet, and nothing can
 * be made through a link to a dir that is not there.
 */
const sessiondLinkDir = (root?: string): string => {
  const dir = sessiondHomeDir();
  makeFolderSync(dir);
  return shortLink(sessiondLinkName(), dir, root);
};

/**
 * macOS: the short name `endpoint` lies through made again, when it is this
 * HOME's ({@link sessiondHomePath}): run by sessiond before it binds an
 * endpoint its unit names, in the socket root the unit names, which is the
 * one its writer had. Nothing for any other endpoint.
 */
export const makeSessiondLink = (endpoint: string): void => {
  if (sessiondHomePath(endpoint) !== endpoint) {
    sessiondLinkDir(dirname(dirname(endpoint)));
  }
};

/**
 * sessiond's dir under `home`, `<home>/.cawco`, as an absolute path whatever
 * HOME says: a link in the socket root resolves a relative target against
 * the root itself, so a HOME given as `build/…/home.XXXXXX` (the release's
 * signing run of `cawco --version`) named a dir that was never there.
 */
const sessiondHomeDir = (home: string = homedir()): string =>
  resolve(home, ".cawco");

/** The short name of sessiond's dir (`~/.cawco`) on macOS ({@link shortLink}). */
const SESSIOND_LINK = "c";

/**
 * The short name's own name: `c-` and its HOME's first 8 hex of sha256, so
 * the name alone says whose dir it is, in whichever root a unit names it.
 */
const sessiondLinkName = (home: string = homedir()): string =>
  // @limit measured: 8 hex characters are 32 bits of SHA-256; one link per HOME of one user on one machine, so two collide after about 2^16 names
  `${SESSIOND_LINK}-${createHash("sha256").update(home).digest("hex").slice(0, 8)}`;

/** {@link sessiondLinkDir}'s path alone, nothing made. */
const sessiondLinkPath = (): string =>
  join(darwinSocketRoot(), sessiondLinkName());

/**
 * {@link sessiondEndpoint}'s path alone, nothing made: what a unit file or a
 * layout names, read where nothing is dialled yet. sessiond makes the short
 * name itself before it binds there (sessiond main.ts), and every dialler
 * through {@link sessiondEndpoint}. A CLI that only names the endpoint (its
 * layout, read as `cawco --version` starts) leaves no link in the socket
 * root behind it.
 */
export const sessiondEndpointPath = (): string =>
  process.platform === "darwin"
    ? join(sessiondLinkPath(), "sessiond.sock")
    : sessiondEndpoint();

/** A workspace's scratch dir's short name (paths/workspace.ts `linkWorkspaceTmp`): `t-<id8>`. */
const SCRATCH_LINK = /^t-[0-9a-f]{8}$/u;

/**
 * macOS: removes each short name in the socket root this agent made for a
 * workspace's scratch dir that is gone: a `t-<id8>` link to
 * `~/.cawco/tmp/<id8>`, with nothing there. Every other entry is left as it
 * is, a link to another HOME's scratch dir among them: an agent of an earlier
 * build under a HOME of its own keeps its names in the account's root. Which
 * links went; none elsewhere.
 */
export const sweepDeadShortLinks = (): string[] => {
  if (process.platform !== "darwin") {
    return [];
  }
  const root = darwinSocketRoot();
  let names: string[];
  try {
    names = readdirSync(root);
  } catch {
    return [];
  }
  return names.filter((name) => {
    if (!SCRATCH_LINK.test(name)) {
      return false;
    }
    const link = join(root, name);
    const scratch = join(workspaceScratchRoot(), name.slice("t-".length));
    try {
      if (readlinkSync(link) !== scratch || existsSync(scratch)) {
        return false;
      }
      unlinkSync(link);
      return true;
    } catch {
      // Gone already, or no link: left as it is.
      return false;
    }
  });
};

/**
 * `path` as it lies on disk under `~/.cawco` when it is named through this
 * HOME's short name ({@link sessiondLinkDir}), in whichever socket root: a
 * unit's recorded endpoint names the root its writer had. Else as it is.
 * What a record keyed by the endpoint is keyed by, the same whichever name
 * reached it.
 */
export const sessiondHomePath = (path: string): string => {
  const link = dirname(path);
  return process.platform === "darwin" &&
    basename(link) === sessiondLinkName() &&
    dirname(link).startsWith("/private/tmp/cawco")
    ? join(homedir(), ".cawco", basename(path))
    : path;
};
