/**
 * `boundary-host.ts SETTINGS RUNNER FIFO CLONE READY DENIES [PLACE...]`: a Linux workspace's boundary,
 * as sessiond holds it, one process per workspace (`boundary/`). It hosts
 * @anthropic-ai/sandbox-runtime (srt) in library mode: `SandboxManager` is a
 * module-level singleton, one config and one proxy per process, so each
 * workspace has its own process. It starts srt's proxy with the workspace's
 * settings and the ask callback below, and the relay in front of it that
 * presents srt's token for every client (proxy-relay.ts), wraps the workspace's runner (the
 * script RUNNER names, handed to bash inline) and runs it: every command of
 * the workspace then runs inside that one sandbox, handed in over FIFO.
 *
 * The wrapped command is a plain bwrap invocation, which this process `exec`s
 * through `sh`, so bwrap is this process's own child: bwrap's
 * `--die-with-parent` ends the sandbox with everything in it should this
 * process go unasked. Every sandbox this process ends itself (a guard's
 * restart, its close) it ends for certain, its init before its outer bwrap
 * (sandbox-end.ts `endSandbox`). Closing a boundary kills the same two; srt then sees
 * its child exit, and this process removes srt's proxy, its socat bridges and
 * its mount points before it exits with the sandbox's status (REPORT.md §5e).
 * The one sandbox it ends itself, when the host detaches one of its
 * protected binds, it starts again, under the same pid and FIFO, so the
 * workspace's sessions run on ({@link guard}).
 *
 * Before each sandbox it makes every dir srt is to bind back from under the
 * runtime dir (PLACE, {@link makePlaces}), and every clone-side deny path the clone lacks
 * (DENIES, `cloneDenies` in clone-denies.ts) a real, empty one
 * ({@link standIn}): srt binds an existing path onto itself and leaves
 * nothing on the host, where an absent one gets a read-only empty file a
 * host harness then reads as its config. So no absent name in a folder of the
 * person's reaches srt either ({@link closing}, closed-names.ts).
 *
 * It starts in the workspace's state dir, never the clone: Bun reads
 * `bunfig.toml` (its preloads) and `.env` from the directory it starts in,
 * and a command inside writes the clone. It moves to the clone before srt
 * reads its settings, because srt resolves its protected names against its
 * working directory.
 *
 * A plain Bun script, never a module of cawco, importing nothing of it but
 * these, which reach no other file of the repository: core's dir names
 * (`claude-dirs.ts`), the one list of what a clone protects
 * (`clone-denies.ts`), what is told of a name that isn't there
 * (`closed-names.ts`), mount table (`mount-table.ts`), the runner's name
 * (`boundary-nesting.ts`, with the host environment it reads,
 * `session-env.ts`, the fetch cap that environment leaves out,
 * `fetch-cap.ts` and its words, CawCo's variable names, `cawco-env.ts`, and
 * the system programs it names, `workspace-needs.ts` and its words, with
 * `words/helpers.ts`), socat backlog (`socat.ts`), hub preview origins
 * (`hub-previews.ts`), git dir test (`git-dir.ts`), safe git
 * (`safe-git.ts`) with its shell quoting (`shell-quote.ts`), srt's refusal
 * line (`srt-refusal.ts`) and state files (`state-file.ts`, with the test for
 * an absent path, `absent.ts`), the signal wall's sending half (`signal-wall.ts`,
 * through sandbox-end.ts and state-file.ts), and the agent's own proxy relay
 * (`proxy-relay.ts`, with the listener that ends its process when it cannot
 * listen, `listeners.ts` and `detach.ts`) and sandbox end (`sandbox-end.ts`):
 * a binary install runs its bundle (srt inside) on cawco's own runtime
 * (`BUN_BE_BUN=1`), a checkout runs it on bun.
 */
import {
  chmodSync,
  type FSWatcher,
  lstatSync,
  readdirSync,
  readFileSync,
  rmSync,
  type Stats,
  watch,
  writeFileSync,
} from "node:fs";
import { BlockList, isIP } from "node:net";
import { networkInterfaces } from "node:os";
import { dirname, join } from "node:path";
import {
  type SandboxAskCallback,
  SandboxManager,
  type SandboxRuntimeConfig,
  SandboxRuntimeConfigSchema,
} from "@anthropic-ai/sandbox-runtime";
import { RUNNER_NAME } from "@cawco/core/boundary-nesting";
import {
  type CloneDeny,
  CloneDenySchema,
  cloneDenies,
} from "@cawco/core/clone-denies";
import { makeFolderSync } from "@cawco/core/folders";
import { HUB_PREVIEWS_ENV } from "@cawco/core/preview/hub-previews";
import { SAFE_GIT_ENV, safeGitArgv } from "@cawco/core/safe-git";
import { shellQuote } from "@cawco/core/shell-quote";
import { writeStateFileSync } from "@cawco/core/state-file";
import { systemProgram, trustedPath } from "@cawco/core/workspace-needs";
import type { Subprocess } from "bun";
import { z } from "zod";
import {
  HOST_ENV,
  HOST_FILES,
  HOST_GONE_STATUS,
  HOST_USAGE,
  hostArgsOf,
  SANDBOX_NAME_ENV,
} from "./boundary/protocol";
import { closedNames, makeNoted, takeBack } from "./closed-names";
import { isGitDirSync } from "./git-dir";
import {
  leftMountPoint,
  mountedAnywhere,
  mountPointsOf,
  mountsIn,
  nsOf,
} from "./mount-table";
import {
  RELAY_SOCKET_ENV,
  RELAY_SOCKET_NAME,
  startProxyRelay,
} from "./proxy-relay";
import { endSandbox, parentOf } from "./sandbox-end";
import { srtRefusedLine } from "./srt-refusal";

/**
 * Address space no command dials by an address literal. srt judges only the
 * address a name resolves to (resolved-address-guard.ts: "An IP literal on the
 * allowlist is an explicit choice and is never re-judged here"), so a literal
 * the ask callback lets through is dialed as written. IPv6 forms that carry an
 * IPv4 address (mapped, compatible, NAT64, 6to4) are refused whole. One list
 * per family: node's BlockList matches an IPv4 address against an IPv6 rule
 * for the IPv4-mapped range too, so one list would refuse every IPv4 address.
 */
const DENIED_V4 = (() => {
  const list = new BlockList();
  for (const [net, prefix] of [
    ["0.0.0.0", 8],
    ["10.0.0.0", 8],
    ["100.64.0.0", 10],
    ["127.0.0.0", 8],
    ["169.254.0.0", 16],
    ["172.16.0.0", 12],
    ["192.0.0.0", 24],
    ["192.168.0.0", 16],
    ["224.0.0.0", 4],
    ["240.0.0.0", 4],
  ] as const) {
    list.addSubnet(net, prefix, "ipv4");
  }
  list.addAddress("100.100.100.200", "ipv4");
  list.addAddress("168.63.129.16", "ipv4");
  return list;
})();

const DENIED_V6 = (() => {
  const list = new BlockList();
  for (const [net, prefix] of [
    ["::", 96],
    ["::ffff:0:0", 96],
    ["64:ff9b::", 96],
    ["64:ff9b:1::", 48],
    ["2002::", 16],
    ["fc00::", 7],
    ["fe80::", 10],
    ["ff00::", 8],
  ] as const) {
    list.addSubnet(net, prefix, "ipv6");
  }
  return list;
})();

/** `host` as the resolver reads it: inet_aton shorthand (`127.1`, `2130706433`) spelled out, brackets dropped. */
const canonical = (host: string): string | undefined => {
  const bare =
    host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
  const url = `http://${isIP(bare) === 6 ? `[${bare}]` : bare}/`;
  if (!URL.canParse(url)) {
    return;
  }
  const { hostname } = new URL(url);
  return hostname.startsWith("[") ? hostname.slice(1, -1) : hostname;
};

/** Whether `address`, an IP literal, is this host's own or denied ({@link DENIED_V4}, {@link DENIED_V6}). */
const deniedAddress = (address: string): boolean => {
  const denied =
    isIP(address) === 6
      ? DENIED_V6.check(address, "ipv6")
      : DENIED_V4.check(address, "ipv4");
  if (denied) {
    return true;
  }
  return Object.values(networkInterfaces())
    .flat()
    .some((one) => one?.address.toLowerCase() === address.toLowerCase());
};

/**
 * The loopback names (RFC 6761): srt's guard lets an allowed one resolve to
 * loopback ("The reserved loopback names (`localhost` and anything under
 * `.localhost`) resolve to loopback — that is what allow-listing them asks
 * for", resolved-address-guard.ts), and through the proxy, which dials from
 * the host, that is the host's own loopback: the agent and the hub.
 */
const TRAILING_DOTS = /\.+$/u;

const loopbackName = (name: string): boolean =>
  name === "localhost" || name.endsWith(".localhost");

/**
 * Every host name the settings name no rule for comes here, as srt's proxy
 * meets it: any name but a loopback name is allowed (srt's guard then refuses
 * one that resolves into loopback, private, tailnet or this host's own
 * space), and an address literal only outside the denied space ({@link deniedAddress}). A host this
 * cannot read is refused.
 */
const ask: SandboxAskCallback = ({ host }) => {
  const name = canonical(host)?.toLowerCase().replace(TRAILING_DOTS, "");
  if (!name) {
    return Promise.resolve(false);
  }
  const allowed = isIP(name) === 0 ? !loopbackName(name) : !deniedAddress(name);
  if (!allowed) {
    console.error(
      `cawco: the workspace's sandbox refused ${name}, an address of this machine or its network`
    );
  }
  return Promise.resolve(allowed);
};

const handed = hostArgsOf(process.argv.slice(2));
if (!handed) {
  console.error(HOST_USAGE);
  process.exit(64);
}
const { settingsFile, runnerFile, fifo, clone, readyLine, deniesFile, places } =
  handed;

/**
 * Makes each PLACE the host lacks, owner-only (0700, as a runtime dir is),
 * before every sandbox: the dirs srt binds back from under the denied
 * runtime dir (the workspace's door dir, srt's own temp dir). srt restores a
 * read carve-out of a denied dir only if it exists as it wraps ("Not
 * restoring … nothing there resolves (absent, dangling or unreadable)",
 * `pushReadDenyDirMounts` in linux-sandbox-utils.js at 0.0.84), and this
 * sandbox lives as long as the workspace, so a dir made after the wrap never
 * shows inside: the door's sockets, made in it later, would be out of reach.
 * A bound dir shows every entry made in it afterwards.
 */
const makePlaces = (): void => {
  for (const place of places) {
    makeFolderSync(place, { mode: 0o700 });
  }
};
const settings: SandboxRuntimeConfig = SandboxRuntimeConfigSchema.parse(
  JSON.parse(readFileSync(settingsFile, "utf8"))
);
const runner = readFileSync(runnerFile, "utf8");
/** Where each closed name made on the host is noted (closed-names.ts). */
const closedNotes = z.string().min(1).parse(process.env[HOST_ENV.closedNotes]);

/** The clone-side deny paths the agent named (workspace-policy.ts `workspaceDenies`), each with what stands in for it. */
const denies: CloneDeny[] = z
  .array(CloneDenySchema)
  .parse(JSON.parse(readFileSync(deniesFile, "utf8")));
/** `<state>/sandbox`: `OUTER INNER IDLE...`, the running sandbox's pids, which the executor and the agent read. */
const placeFile = join(process.cwd(), HOST_FILES.sandbox);
/** `<state>/namespace`: the running sandbox's pid namespace and outer bwrap (`NAMESPACE OUTER`), then its name, which the executor tells a command's sandbox by (boundary/state.ts `namespaceOf`); empty while one starts. */
const namespaceFile = join(process.cwd(), HOST_FILES.namespace);
/** What {@link namespaceFile} holds of the sandbox `name`, which `outer` runs, of init `inner`; nothing for an init gone already, whose sandbox's exit is then read. */
const namespaceLines = (name: string, inner: number, outer: number): string => {
  const space = nsOf(inner, "pid");
  return space ? `${space} ${outer}\n${name}\n` : "";
};
/** `<state>/guarded`: the running sandbox's protected binds, which the executor checks before every command. */
const guardedFile = join(process.cwd(), HOST_FILES.guarded);
/**
 * `<state>/restarts.json`: each restart of the sandbox for a guarded path
 * changed on the host, `{at, path, inner}`, oldest first, written before the
 * line saying it, which the agent records it from (boundary/ensure.ts
 * `recordHostRestarts`).
 */
const restartsFile = join(process.cwd(), HOST_FILES.restarts);
const restarts: { at: number; inner: number | null; path: string }[] = [];
const lstatOf = (path: string): Stats | undefined => {
  try {
    return lstatSync(path);
  } catch {
    // Not there: nothing to look at.
    return undefined;
  }
};

/**
 * Whether the folder this boundary holds is a plain folder, not a
 * repository's copy: a place (`CAWCO_PLACE`), or a delegate's copy of a
 * folder that is no repository or a design folder (`CAWCO_FOLDER`, agent
 * layer.ts, boundary/plan.ts).
 */
const plainFolder =
  process.env[HOST_ENV.place] === "1" || process.env[HOST_ENV.folder] === "1";

/**
 * Why the folder this boundary holds is no longer there to hold, when it is
 * not: a delegate's copy of a repository whose `.git` is no repository
 * (`isGitDirSync`), or a plain folder ({@link plainFolder}) that is no
 * folder. Nothing is ever made at a copy's path but by its create: one
 * deleted under a running sandbox stays gone, rather than refilled with
 * stand-ins (`standIn`) into a husk.
 */
const goneReason = (): string | undefined => {
  if (plainFolder) {
    return lstatOf(clone)?.isDirectory()
      ? undefined
      : `${clone} is not a folder`;
  }
  return isGitDirSync(join(clone, ".git"))
    ? undefined
    : `${clone} is not a git clone any more`;
};

/** Ends this boundary without a sandbox: the folder it holds is gone ({@link goneReason}). */

const refuseGone = (reason: string): never => {
  // On stdout, as a line: the agent names a boundary that did not start by
  // what it heard (`ready` in boundary/).
  console.log(
    `cawco: ${reason}, so the workspace's boundary closes and no sandbox starts there`
  );
  process.exit(HOST_GONE_STATUS);
};

const goneAtStart = goneReason();
if (goneAtStart) {
  refuseGone(goneAtStart);
}
/** Where the runner starts. */
const runsIn = process.env[HOST_ENV.sandboxCwd] || clone;
// srt resolves its own mandatory names against this working directory and
// makes a mount point for each that is absent, where a command writes. A
// clone's are stood in for (standIn). A plain folder's are not srt's to make:
// it stays in the state dir, which no command writes, and what is closed in the
// folder is handed to it by name ({@link closing}).
if (!plainFolder) {
  process.chdir(clone);
}

/**
 * What this boundary exits with when srt refuses to build its sandbox,
 * having said so on stdout as a line, as its other refusals are
 * (`srtRefusedLine`, srt-refusal.ts).
 */
const SRT_REFUSED_STATUS = 1;

/** The paths the agent listed in the environment as `name` ({@link HOST_ENV}); none where it listed none. */
const pathsIn = (name: string): string[] =>
  z.array(z.string()).parse(JSON.parse(process.env[name] ?? "[]"));

/**
 * The host stores srt's settings let a command write (boundary/plan.ts
 * `overlaid`), each of which the workspace's view lays an overlay over: one
 * that is not an overlay mount where this host runs (a view mounted again
 * since the plan read it, a host that never entered its view) would bind the
 * host's own store writable into the sandbox, so none starts.
 */
const notLaidOver = (): string[] => {
  const paths = pathsIn(HOST_ENV.overlaid);
  if (paths.length === 0) {
    return [];
  }
  const overlays = new Set(
    mountsIn("self").flatMap(({ at, type }) => (type === "overlay" ? [at] : []))
  );
  return paths.filter((path) => !overlays.has(path));
};
const bare = notLaidOver();
if (bare.length > 0) {
  console.log(
    `cawco: ${bare.join(", ")} ${bare.length === 1 ? "is" : "are"} no overlay of this workspace's view where its boundary runs, so no sandbox starts: its commands would write the host's own store`
  );
  process.exit(SRT_REFUSED_STATUS);
}

try {
  await SandboxManager.initialize(settings, ask);
} catch (error) {
  console.log(srtRefusedLine(error));
  await SandboxManager.reset();
  process.exit(SRT_REFUSED_STATUS);
}

/**
 * The relay in front of srt's proxy (proxy-relay.ts): it presents srt's
 * token for every request, so a client that drops the URL's credential
 * (Chromium) gets out as every other does. Its socket is in srt's own temp
 * dir (this process's `TMPDIR`), which the sandbox binds back as it binds
 * srt's bridge sockets there. With no proxy of srt's to relay to, no sandbox
 * starts: its commands would have no way out.
 */
const relaySocket = join(process.env.TMPDIR ?? "", RELAY_SOCKET_NAME);
const srtPort = SandboxManager.getProxyPort();
const srtToken = SandboxManager.getProxyAuthToken();
if (!(process.env.TMPDIR && srtPort && srtToken)) {
  console.log(
    `cawco: srt started no proxy of its own to relay to (TMPDIR ${process.env.TMPDIR ?? "unset"}, port ${srtPort ?? "none"}, ${srtToken ? "a" : "no"} token), so the workspace's sandbox has no way out and its boundary closes`
  );
  await SandboxManager.reset();
  process.exit(1);
}
const relay = await startProxyRelay({
  socket: relaySocket,
  upstream: { host: "127.0.0.1", port: srtPort },
  credential: `srt:${srtToken}`,
  // The hub's own preview origins, dialed from here (proxy-relay.ts).
  previews: process.env[HUB_PREVIEWS_ENV],
});

/** The clone's directories above `path`, outermost first. */
const above = (path: string): string[] => {
  const dirs: string[] = [];
  for (
    let dir = dirname(path);
    dir.startsWith(`${clone}/`);
    dir = dirname(dir)
  ) {
    dirs.unshift(dir);
  }
  return dirs;
};

/**
 * {@link standIn} for one path: its parents made as the clone's own
 * directories, then the path itself. A mount point an earlier sandbox left
 * (`left`) may still be held by that sandbox: an older boundary runs on
 * beside this one until nothing runs in it (`handOver` in boundary/), and
 * unlinking the file it binds would drop its deny there. So a file's stand-in
 * is written into it in place, its inode kept, and a dir's is made only once
 * no mount namespace holds it (`mountedAnywhere`); until then srt covers it
 * again, and the agent replaces this boundary once nothing runs in it.
 */
const makeStandIn = (
  path: string,
  empty: Exclude<CloneDeny["empty"], { kind: "none" }>,
  left: boolean
): void => {
  for (const dir of above(path)) {
    const stat = lstatOf(dir);
    if (!stat) {
      makeFolderSync(dir, { exclusive: true });
    } else if (!stat.isDirectory()) {
      throw new Error(`${dir} is not a directory of the clone`);
    }
  }
  if (left && empty.kind === "file") {
    chmodSync(path, 0o644);
    // In place, never renamed over: this inode is the mount point a sandbox
    // left, and a rename would put another file where the mount is.
    writeFileSync(path, empty.text, { flag: "r+" });
    if (empty.readOnly) {
      chmodSync(path, 0o444);
    }
    return;
  }
  if (left) {
    if (mountedAnywhere(path)) {
      throw new Error(
        "an earlier sandbox still holds the mount point left there"
      );
    }
    rmSync(path);
  }
  if (empty.kind === "dir") {
    makeFolderSync(path, { exclusive: true });
    if (empty.readOnly) {
      chmodSync(path, 0o555);
    }
  } else {
    // Writable whatever the umask unless it is read-only, which holds text:
    // an empty file with no write bits is what this host takes for a mount
    // point an earlier sandbox left (leftMountPoint), and would replace at
    // the next start.
    // In place: its folder is the clone's own, made above or there already,
    // and a clone deleted since is never made again by this write.
    writeStateFileSync(path, empty.text, {
      exclusive: true,
      inPlace: true,
      mode: empty.readOnly ? 0o444 : 0o644,
    });
  }
};

/**
 * git-lfs's format marker in the clone's `.git/config`, written before a
 * sandbox binds the file. git-lfs writes `lfs.repositoryformatversion` into
 * any repository it runs in that lacks it, by git's lock-and-rename; the
 * agent runs it on the host in the clone (hub-git.ts: `git lfs push` before
 * a push through the git door, `git lfs fetch` after one that moved refs),
 * and the rename drops the sandbox's read-only bind on `.git/config`, so the
 * guard stops the sandbox and the push or fetch that set it off is cut off,
 * having landed (exit 137, "the boundary stopped while this command ran").
 * Written only while no mount namespace holds the file: an older boundary
 * still running beside this one keeps its bind. `git config --file` makes
 * the file it names, so it runs only while the clone is one
 * ({@link goneReason}), looked at again just before: a clone deleted under
 * it is otherwise left a `.git/config` of this one stanza (stand-ins.ts
 * `LFS_MARKER`).
 */
const markLfs = (): void => {
  const config = join(clone, ".git", "config");
  if (!lstatOf(config)?.isFile() || mountedAnywhere(config) || goneReason()) {
    return;
  }
  const has = Bun.spawnSync(
    safeGitArgv([
      "config",
      "--file",
      config,
      "--get",
      "lfs.repositoryformatversion",
    ]),
    { env: { ...process.env, ...SAFE_GIT_ENV }, stdout: "ignore" }
  );
  if (has.exitCode === 0 || goneReason()) {
    return;
  }
  const set = Bun.spawnSync(
    safeGitArgv([
      "config",
      "--file",
      config,
      "lfs.repositoryformatversion",
      "0",
    ]),
    { env: { ...process.env, ...SAFE_GIT_ENV }, stderr: "pipe" }
  );
  if (set.exitCode !== 0) {
    console.error(
      `cawco: git-lfs's format marker could not be written into ${config} before the workspace's sandbox started, so a host-side git-lfs run will restart the sandbox once: ${set.stderr.toString().trim()}`
    );
  }
};

/**
 * Makes each deny path the clone lacks a real, valid, empty one, before a
 * sandbox starts: srt then binds it onto itself, and nothing of the sandbox
 * is left on the host (`cloneDenies`). One the clone has is left exactly as
 * it is (a tracked config stays as the repository has it), but for a mount
 * point an earlier sandbox left, which is no one's config. Nothing is made
 * under a directory that is not the clone's own (a symlink, a file): srt
 * then stands in for the path as it always has. The workspace's
 * `info/exclude` keeps every one out of git's status, each by its own line
 * (`listStandIns` in stand-ins.ts). A file's stand-in is 0644: one with no
 * write bits is what this host takes for a mount point an earlier sandbox
 * left ({@link leftMountPoint}), and makes again at every start.
 *
 * Nothing in a plain folder (`CAWCO_FOLDER`): what this host writes in a
 * folder's view lands in the view's upper, the delegate's change set, so the
 * view's stand-ins are a layer of their own beneath the folder (agent layer.ts
 * `standInsOf`); a design folder keeps no denies (core workspace-policy.ts
 * `workspaceDenies`); and neither is a repository for git-lfs to mark.
 */
const standIn = (): void => {
  if (process.env[HOST_ENV.folder] === "1") {
    return;
  }
  markLfs();
  for (const { path, empty } of denies) {
    const found = lstatOf(path);
    if (empty.kind === "none" || (found && !leftMountPoint(found))) {
      continue;
    }
    try {
      makeStandIn(path, empty, found !== undefined);
    } catch (error) {
      console.error(
        `cawco: ${path} could not be made before the workspace's sandbox started, so srt stands in for it: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }
};

/** Whether this holds a delegate's view of a folder, whose names are the view's stand-ins (agent layer.ts `standInsOf`). */
const folderView =
  process.env[HOST_ENV.folder] === "1" && !process.env[HOST_ENV.sandboxCwd];

/** The device `path` is on, or the nearest folder above it that is there. */
const deviceOf = (path: string): number => {
  for (let at = path; ; at = dirname(at)) {
    const found = lstatOf(at);
    if (found?.isDirectory()) {
      return found.dev;
    }
  }
};

/** Every closed name this boundary made on the host. */
const madeHere = new Set<string>();

/**
 * srt's lists for this sandbox, the names it closes as closed-names.ts has
 * them told: read before each start, since what is there changes.
 */
const closing = (): SandboxRuntimeConfig["filesystem"] => {
  const listed = (entries: SandboxRuntimeConfig["filesystem"]["denyRead"]) =>
    (entries ?? []).map((entry) =>
      typeof entry === "string" ? entry : entry.path
    );
  const literal = (paths: readonly string[]) =>
    paths.map((path) => ({ literal: true as const, path }));
  const { filesystem } = settings;
  const denyRead = listed(filesystem.denyRead);
  // Each layer of the workspace's own, by the device its folders are on.
  const layers = [
    ...pathsIn(HOST_ENV.overlaid),
    ...(folderView ? [clone] : []),
  ].map((at) => ({ at, device: deviceOf(at) }));
  const { closed, make } = closedNames({
    allowWrite: listed(filesystem.allowWrite),
    denyRead,
    denyWrite: [
      ...listed(filesystem.denyWrite),
      ...(folderView
        ? cloneDenies(clone).flatMap(({ path, srt }) => (srt ? [path] : []))
        : []),
    ],
    files: new Set(pathsIn(HOST_ENV.closedFiles)),
    mounts: mountsIn("self").map(({ at }) => at),
    own: (path) =>
      (!plainFolder && path.startsWith(`${clone}/`)) ||
      layers.some(
        ({ at, device }) =>
          path.startsWith(`${at}/`) && deviceOf(path) === device
      ),
  });
  makeNoted(closedNotes, make);
  for (const { path } of make) {
    madeHere.add(path);
  }
  return {
    ...filesystem,
    // What comes to be at a made name meanwhile is the person's, and hidden.
    denyRead: literal([...denyRead, ...madeHere]),
    denyWrite: literal(closed),
  };
};

/**
 * What srt is to protect in the clone with read-only binds, each with the
 * inode it has as the sandbox is wrapped: every path of the one list of
 * what CawCo protects in a clone (core clone-denies.ts `cloneDenies`),
 * whatever DENIES names, and every DENIES path besides (a place's own
 * protected config), that the clone has as a file or directory of its own,
 * and the clone's directories above them, which srt binds too so that what holds a deny path cannot be renamed. The
 * kernel drops such a bind in every other mount namespace when the host
 * renames or unlinks what it covers (a host-side `git config` locks, then
 * renames), and nothing can put it back into a running sandbox
 * (REPORT.md §5d).
 */
const toProtect = (): Map<string, string> => {
  const found = new Map<string, string>();
  const paths = new Set([
    ...cloneDenies(clone).map(({ path }) => path),
    ...denies.map(({ path }) => path),
  ]);
  for (const path of paths) {
    for (const each of [...above(path), path]) {
      const stat = lstatOf(each);
      if (stat && !stat.isSymbolicLink()) {
        found.set(each, `${stat.dev}:${stat.ino}`);
      }
    }
  }
  return found;
};

/** A path as `/proc/<pid>/mountinfo` spells it (the kernel's `seq_escape` of space, tab, newline and backslash). */
const mountinfoSpelling = (path: string): string =>
  path.replace(
    /[ \t\n\\]/gu,
    (char) => `\\${char.charCodeAt(0).toString(8).padStart(3, "0")}`
  );

/** A process's entry in `/proc`. */
const PID = /^\d+$/u;

/**
 * `inner` and every process that descends from it, by each one's parent:
 * the sandbox, in its own pid namespace and any nested in it. The agent
 * judges an older boundary by the same tree (`inTree` in boundary/).
 */
const treeOf = (inner: number): number[] => {
  const children = new Map<number, number[]>();
  for (const pid of readdirSync("/proc").filter((name) => PID.test(name))) {
    const parent = parentOf(Number(pid));
    if (parent === undefined) {
      continue;
    }
    const siblings = children.get(parent);
    if (siblings) {
      siblings.push(Number(pid));
    } else {
      children.set(parent, [Number(pid)]);
    }
  }
  const tree = new Set([inner]);
  for (const pid of tree) {
    for (const child of children.get(pid) ?? []) {
      tree.add(child);
    }
  }
  return [...tree];
};

/** One sandbox: the outer bwrap, the init beneath it, and the protected binds it started with. */
interface Sandbox {
  detached?: string;
  readonly guarded: readonly string[];
  readonly inner: number;
  readonly proc: Subprocess<"ignore", "pipe", "pipe">;
}

/** A sandbox that ended before its runner was ready: bwrap's status. */
interface Unstarted {
  readonly status: number;
}

// What the runner starts with: nothing of this process's own environment but
// who the user is. Each command brings its own (the executor's request).
const inherited = [
  "HOME",
  "USER",
  "LOGNAME",
  "LANG",
  "CAWCO_WORKSPACE",
  // A place: nothing a command starts outlives it (boundary/runner.ts `LAUNCH`).
  HOST_ENV.place,
];
const runnerEnv = {
  // The dirs of the agent's PATH no session can change, which this host was
  // handed (boundary/plan.ts `planFor`), where srt finds socat and bash too.
  PATH: trustedPath(),
  // The relay's socket, which the runner bridges into the sandbox (proxy-relay.ts `RELAY_STEP`).
  [RELAY_SOCKET_ENV]: relaySocket,
  ...Object.fromEntries(
    inherited.flatMap((name) => {
      const value = process.env[name];
      return value === undefined ? [] : [[name, value]];
    })
  ),
};

/**
 * Starts one sandbox around the runner and answers it once the runner is
 * ready, after `<state>/sandbox` names it; the runner's ready line is passed
 * on only then, so whoever waits for it finds the file. Every line the
 * runner says is passed on.
 *
 * What bwrap and srt say on stderr before the runner is ready is passed on
 * as lines too: sessiond streams a process's stdout alone, and the agent
 * says why a boundary did not start from the lines it heard (`ready` in
 * boundary/), so a refused sandbox is named with bwrap's own words, not
 * an exit status alone. After that, stderr is this process's own, as before.
 */
const startSandbox = async (): Promise<Sandbox | Unstarted> => {
  makePlaces();
  standIn();
  // No sandbox is named from here until this one is: its runner may take a
  // command first, which the executor then waits to place (exec.ts
  // `followTaker`).
  writeStateFileSync(namespaceFile, "");
  const protect = toProtect();
  let wrapped: string;
  try {
    wrapped = await SandboxManager.wrapWithSandbox(
      [
        systemProgram("bash"),
        "--norc",
        "--noprofile",
        "-c",
        runner,
        RUNNER_NAME,
        fifo,
      ]
        .map(shellQuote)
        .join(" "),
      undefined,
      { filesystem: closing() }
    );
  } catch (error) {
    // No sandbox was started and srt holds no profile of it open, so the
    // boundary closes without the loop's per-command cleanup, which srt
    // says never to run for a wrap that threw (`LinuxSandboxProfileError`).
    console.log(srtRefusedLine(error));
    current = undefined;
    return await finish({ status: SRT_REFUSED_STATUS });
  }
  const name = crypto.randomUUID();
  const proc = Bun.spawn([systemProgram("sh"), "-c", `exec ${wrapped}`], {
    cwd: runsIn,
    env: { ...runnerEnv, [SANDBOX_NAME_ENV]: name },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const outer = proc.pid;
  let started = false;
  const { promise, resolve } = Promise.withResolvers<Sandbox | Unstarted>();
  // What stderr says before the runner is ready is kept: said as lines if
  // the sandbox ends there, on stderr if it starts.
  const early: string[] = [];
  const stderrDone = (async () => {
    const decoder = new TextDecoder();
    let pending = "";
    for await (const chunk of proc.stderr) {
      if (started) {
        process.stderr.write(chunk);
        continue;
      }
      pending += decoder.decode(chunk, { stream: true });
      let end = pending.indexOf("\n");
      while (end >= 0) {
        early.push(pending.slice(0, end).trim());
        pending = pending.slice(end + 1);
        end = pending.indexOf("\n");
      }
    }
    early.push(pending.trim());
  })();
  proc.exited.then(async (status) => {
    if (started) {
      return;
    }
    await stderrDone;
    for (const line of early) {
      if (line) {
        console.log(line);
      }
    }
    resolve({ status });
  });
  (async () => {
    const decoder = new TextDecoder();
    let pending = "";
    for await (const chunk of proc.stdout) {
      pending += decoder.decode(chunk, { stream: true });
      let end = pending.indexOf("\n");
      while (end >= 0) {
        const line = pending.slice(0, end);
        pending = pending.slice(end + 1);
        end = pending.indexOf("\n");
        if (line !== readyLine) {
          console.log(line);
          continue;
        }
        const inner = Number.parseInt(
          readFileSync(`/proc/${outer}/task/${outer}/children`, "utf8").trim(),
          10
        );
        const idle = treeOf(inner);
        const mounted = mountPointsOf(inner) ?? new Set<string>();
        // Guarded: each bind srt made, and each path the host changed while
        // the sandbox started, whose bind is gone already ({@link guard}
        // stops this sandbox for it at once). One srt did not bind, the same
        // file as before, is not srt's to protect.
        const guarded = [...protect].flatMap(([path, inode]) => {
          if (mounted.has(path)) {
            return [path];
          }
          const now = lstatOf(path);
          return now && `${now.dev}:${now.ino}` === inode ? [] : [path];
        });
        const sandbox: Sandbox = { proc, inner, guarded };
        started = true;
        for (const said of early.splice(0)) {
          if (said) {
            console.error(said);
          }
        }
        writeStateFileSync(
          guardedFile,
          guarded.map((path) => `${mountinfoSpelling(path)}\n`).join("")
        );
        // Before the place, so whoever reads these pids finds their namespace.
        writeStateFileSync(namespaceFile, namespaceLines(name, inner, outer));
        writeStateFileSync(placeFile, `${outer} ${inner} ${idle.join(" ")}\n`);
        resolve(sandbox);
        console.log(line);
      }
    }
  })();
  return await promise;
};

let current: Sandbox | undefined;
let stopping = false;

/**
 * Kills `sandbox` with everything in it, for certain: its init, the pid
 * namespace's process 1, then its outer bwrap (sandbox-end.ts), never the
 * outer alone, whose death ends the namespace only through bwrap's
 * `--die-with-parent`. Its exit then ends the sandbox's run below.
 */
const kill = (sandbox: Sandbox): void => {
  endSandbox({ inner: sandbox.inner, outer: sandbox.proc.pid }, () =>
    sandbox.proc.kill("SIGKILL")
  );
};

/** Kills the sandbox, with everything in it, when one of its protected binds is gone. */
const guard = (): void => {
  const sandbox = current;
  if (!sandbox || sandbox.detached) {
    return;
  }
  const mounted = mountPointsOf(sandbox.inner);
  const lost = mounted && sandbox.guarded.find((path) => !mounted.has(path));
  if (lost) {
    sandbox.detached = lost;
    kill(sandbox);
  }
};

let watchers: FSWatcher[] = [];

/**
 * The host's own view of each directory holding a guarded bind, armed for
 * each sandbox (a directory a restart made anew is watched anew): a rename
 * or an unlink of a guarded path is seen as it lands, before any command
 * could write through the detached name. Then one look at once, for a
 * change that landed while the sandbox started, before these could see it.
 * The executor checks again before each command, and signals here when it
 * finds one gone.
 */
const watchGuarded = (sandbox: Sandbox): void => {
  for (const watcher of watchers) {
    watcher.close();
  }
  const guarded = new Set(sandbox.guarded);
  watchers = [...new Set(sandbox.guarded.map((path) => dirname(path)))].flatMap(
    (dir) => {
      try {
        const watcher = watch(dir, (_event, name) => {
          if (name && guarded.has(join(dir, name))) {
            guard();
          }
        });
        // A watched directory that goes is a guarded path gone.
        watcher.on("error", guard);
        return [watcher];
      } catch {
        // Gone already: the look below finds what was in it unbound.
        return [];
      }
    }
  );
  guard();
};
process.on("SIGUSR1", guard);
/**
 * Whether this boundary was told to stop (the agent's `stopBoundary`): its
 * sandbox's end is then the stop it asked for, never one said unasked, and
 * it exits 0, whatever its sandbox's kill read as.
 */
let asked = false;
for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"] as const) {
  process.on(signal, () => {
    asked = true;
    stopping = true;
    if (current) {
      kill(current);
    }
  });
}

let finishing: Promise<never> | undefined;

/**
 * This boundary's one way out, taken once whoever asks first: the sandbox
 * killed with everything in it, its files gone, srt's proxies, bridges and
 * mount points taken down, then the process exits with the sandbox's status,
 * or with {@link HOST_GONE_STATUS} when the folder it holds is gone.
 */
const finish = (end: { status: number } | { gone: string }): Promise<never> => {
  finishing ??= (async () => {
    stopping = true;
    if (current) {
      kill(current);
    }
    rmSync(placeFile, { force: true });
    rmSync(guardedFile, { force: true });
    rmSync(namespaceFile, { force: true });
    relay.close();
    rmSync(relaySocket, { force: true });
    await SandboxManager.reset();
    takeBack(closedNotes, madeHere);
    if ("gone" in end) {
      refuseGone(end.gone);
    }
    return process.exit("status" in end ? end.status : HOST_GONE_STATUS);
  })();
  return finishing;
};

/**
 * Watches the folder this boundary holds, for its whole life: the moment it
 * is gone ({@link goneReason}), the boundary closes ({@link finish}). The
 * clone itself and its `.git` are watched, not the sandbox's binds, so this
 * neither waits for the guard to see a bind go nor for the stopped sandbox's
 * exit to be read: a clone deleted under a running sandbox, or renamed away,
 * closes its boundary as the deletion lands (an inotify event, then srt's
 * bounded teardown: its bridges are killed within 1.5s).
 */
const watchClone = (): void => {
  const look = (): void => {
    const gone = goneReason();
    if (gone) {
      finish({ gone }).catch((error: unknown) => {
        console.error(
          `cawco: the boundary could not close after ${gone}: ${error instanceof Error ? error.message : String(error)}`
        );
        process.exit(HOST_GONE_STATUS);
      });
    }
  };
  for (const dir of plainFolder ? [clone] : [clone, join(clone, ".git")]) {
    try {
      // Every change in the folder or its `.git` is looked at: a look is
      // three stats, and the folder going is one of them.
      watch(dir, look).on("error", look);
    } catch {
      // Not there to watch: the look says why.
      look();
    }
  }
};
watchClone();

for (;;) {
  // Before every sandbox, the first and each one started again: a clone
  // deleted under a running sandbox drops its protected binds, and the
  // sandbox stopped for that never starts in its path again.
  const gone = goneReason();
  if (gone) {
    await finish({ gone });
  }
  const sandbox = await startSandbox();
  current = "proc" in sandbox ? sandbox : undefined;
  if (current) {
    watchGuarded(current);
  }
  const status = "proc" in sandbox ? await sandbox.proc.exited : sandbox.status;
  const lost = current?.detached;
  SandboxManager.cleanupAfterCommand();
  if (stopping || !lost) {
    if (!stopping) {
      // On stdout, as a line, as below: a sandbox that ends unasked (its
      // runner exited, its outer bwrap killed) ends this boundary, and the
      // agent's log is where that is said.
      console.log(
        `cawco: the sandbox ${current?.inner ?? "starting"} ended with status ${status}, so the workspace's boundary closes`
      );
    }
    await finish({ status: asked ? 0 : status });
  }
  // Recorded, then said on stdout, as a line: the keeper drains stderr
  // unread, and the agent says each line its host says after the sandbox is
  // ready (`watchHost` in boundary/), so a restart, which ends everything
  // in the workspace, is in its log and its record.
  restarts.push({
    at: Date.now(),
    inner: current?.inner ?? null,
    path: String(lost),
  });
  writeStateFileSync(restartsFile, `${JSON.stringify(restarts)}\n`);
  console.log(
    `cawco: ${lost} was changed on the host, which drops its protection inside the sandbox, so the sandbox ${current?.inner} was stopped with everything in it and starts again`
  );
}
