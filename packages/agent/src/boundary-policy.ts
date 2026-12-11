/**
 * A workspace's policy (`workspace-policy.ts`), as each boundary enforces it:
 * the settings of its @anthropic-ai/sandbox-runtime (srt) sandbox on Linux,
 * its Seatbelt profile on macOS. The one place the policy every harness's file
 * tools are judged by becomes what a shell command runs under, so shell, file
 * tools and both OSes answer to one policy. What either adds beyond the
 * policy is what that engine needs to hold it, each named where it is added.
 */
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import type {
  FilesystemPathEntry,
  SandboxRuntimeConfig,
} from "@anthropic-ai/sandbox-runtime";
import { DENIED_RESOLVED_ADDRESSES } from "@cawco/core/boundary-reach";
import { BROWSER_PORTS } from "@cawco/core/browser";
import { browserGatePort } from "@cawco/core/env-ports";
import { shellQuote } from "@cawco/core/shell-quote";
import type { Policy } from "@cawco/core/workspace-judge";
import { systemProgram } from "@cawco/core/workspace-needs";
import type { PathLink } from "@cawco/core/workspace-policy";
import { hubPorts } from "./hub-ports";

/**
 * Every port of {@link BROWSER_PORTS} (the machine's DevTools gate, and the
 * browsers' neko, DevTools and media ports), and the gate's port where a
 * second agent on the host moved it: none of them is dialled by a command of
 * a workspace on this machine.
 */
const browserPorts = (): number[] => [
  ...new Set([
    ...Array.from(
      { length: BROWSER_PORTS.last - BROWSER_PORTS.first + 1 },
      (_, at) => BROWSER_PORTS.first + at
    ),
    browserGatePort(),
  ]),
];

const within = (path: string, root: string): boolean =>
  root === "/" || path === root || path.startsWith(`${root}/`);

/** Each path as a name srt never reads as a glob (its README, "All platforms"). */
const literal = (paths: readonly string[]): FilesystemPathEntry[] =>
  [...new Set(paths)].map((path) => ({ path, literal: true as const }));

/** Where srt runs for one Linux workspace: what its settings name besides the policy. */
export interface SrtPlace {
  /**
   * Bun's `--bun` node shim dir, made on the host (bun-node-shim.ts), read
   * back into the sandbox's denied `/tmp`, where Bun looks for it.
   */
  readonly bunNode: string | undefined;
  /** The bwrap srt runs (its `bwrapPath`): {@link readOnlyDeniesBwrap}, as the workspace's boundary writes it. */
  readonly bwrap: string;
  /**
   * The container runtimes' sockets on this machine (boundary/runner.ts
   * `containerSockets`): their own dirs, and every socket the runtime
   * registry may dial, each as named and as the file it names.
   */
  readonly containerSockets: {
    readonly dirs: readonly string[];
    readonly sockets: readonly string[];
  };
  /**
   * The host stores the workspace's view lays an overlay over, each at its
   * own path (core workspace-stores.ts `StoreMount`): srt binds each
   * writable, and a write lands in the workspace's own upper, never in the
   * host's store. The srt host starts no sandbox unless each is an overlay
   * where it runs (boundary-host.ts).
   */
  readonly overlaid: readonly string[];
  /** The ripgrep srt scans the clone for its protected names with. */
  readonly rg: string;
  /**
   * srt's own temp dir for this workspace (`TMPDIR` of the host process):
   * its proxy bridge's socket is there, bound into the sandbox, so it is
   * read back under the denied `/run` it lies in. Short: a unix socket path
   * is capped at 108 bytes (srt #213).
   */
  readonly srtTmp: string;
}

/**
 * What a Linux workspace's srt hides of the container runtimes' sockets
 * ({@link SrtPlace.containerSockets}): each runtime dir whole, and each
 * endpoint's own dir whole when the policy reads and writes nothing in it
 * or above it (`DOCKER_HOST` at `/srv/docker/docker.sock`), so a socket the
 * runtime makes again behind a running sandbox is hidden too; else the
 * endpoint itself. `/run`, `/var/run`, `/tmp` and the home dir are hidden
 * already (core `LINUX_HOST_PRIVATE`, the policy's home deny): this is for
 * a socket outside them, or under a path the policy allows.
 */
const runtimeSocketDenies = (
  policy: Policy,
  found: SrtPlace["containerSockets"]
): string[] => {
  const opened = [...policy.allowRead, ...policy.allowWrite];
  return [
    ...new Set([
      ...found.dirs,
      ...found.sockets.map((socket) => {
        const dir = dirname(socket);
        return opened.some((path) => within(path, dir) || within(dir, path))
          ? socket
          : dir;
      }),
    ]),
  ];
};

/**
 * The srt settings of a Linux workspace's sandbox. The network reaches any
 * public host (the host process's ask callback allows every name and refuses
 * an address literal in private space) and no name that resolves into
 * {@link DENIED_RESOLVED_ADDRESSES}; never `localhost`: srt's proxy dials from
 * the host, so that entry would hand a command the agent's and hub's own
 * loopback services (REPORT.md §5l). A dev server a command starts is reached
 * inside the sandbox's own network namespace.
 *
 * Every read-denied dir (the home dir, `/tmp`, `/run`) is an empty tmpfs that
 * srt mounts writable (srt #149), and that the bwrap srt runs
 * ({@link SrtPlace.bwrap}, {@link readOnlyDeniesBwrap}) remounts read-only once
 * what is bound back into it is in place: a write there fails at once with
 * EROFS naming its path, never lands in the sandbox's memory to vanish with
 * it. What a command writes is the policy's `allowWrite` (the clone, its
 * scratch dir with its `TMPDIR`, XDG config, data and state homes and
 * `XDG_RUNTIME_DIR`, and what every workspace shares) and the host stores
 * its view lays an overlay over ({@link SrtPlace.overlaid}), every tool's
 * store and the cache home among them, whose writes land in its own upper.
 *
 * Besides the policy:
 * - `/tmp` is read-denied: the host's `/tmp` holds other sessions' files and
 *   sockets; a command's `TMPDIR` is its scratch dir. srt cannot give a
 *   sandbox a private `/tmp` (srt #294).
 * - `/tmp/claude`, which srt always grants and every sandbox of the user
 *   shares, is write-denied (srt #654).
 * - srt's own temp dir and the resolver files under `/run` are read back, and
 *   Bun's `--bun` node shim dir under `/tmp` ({@link SrtPlace.bunNode}), which
 *   Bun only ever looks for there: read-only, so the shim the host's own bun
 *   runs through is never a workspace's to write.
 * - `allowAllUnixSockets`: the seccomp helper that would refuse every unix
 *   socket cannot start under Ubuntu's AppArmor profile for bwrap (srt #429);
 *   the sockets are hidden by path, and abstract ones are cut off by the
 *   sandbox's own network namespace (REPORT.md §5b).
 * - `allowGitConfig`, with the clone's own `.git/config` denied by name in the
 *   policy: srt's built-in `**\/.git/config` deny would refuse every repository
 *   a command clones inside the workspace (REPORT.md §5g).
 *
 * The browsers' ports ({@link BROWSER_PORTS}) need nothing here: `127.0.0.1`
 * inside the sandbox is its own network namespace's, and its proxy refuses
 * loopback; the container runtimes' sockets are under the denied home dir and
 * `/run` (workspace-policy.ts `LINUX_HOST_PRIVATE`).
 * - A write deny reaches srt only where the policy allows writes: everywhere
 *   else writes are refused anyway, and srt would make a mount point for each
 *   that does not exist yet.
 * - `mandatoryDenySearchDepth: 1`, srt's least: its own names are bound at
 *   its working directory alone, the clone's root, as the policy's are. srt
 *   lists `.mcp.json`, `.gitconfig`, `.vscode`, `.claude/commands`, a
 *   repository's `.git/hooks`, … with ripgrep down to this depth on every
 *   command and binds each it finds read-only (`linuxGetMandatoryDenyPaths`
 *   in linux-sandbox-utils.js at 0.0.81; a file down to the depth, a
 *   directory one level higher). At its default 3, a worktree or clone a
 *   session made in its clone held its checkout's copies under binds no
 *   command could undo: `rm` met "Device or resource busy" on a bound file
 *   and "Read-only file system" in a bound directory (2026-11-02, a
 *   worktree `.worktree-baseline/` with `.mcp.json` and `.vscode/`). What a
 *   host program loads is at the clone's root, bound; a nested copy is kept
 *   out of what lands instead (core clone-denies.ts `cloneDenies`). srt still
 *   binds whole a directory just below the root that ripgrep could not read
 *   (`unreadableDirectories`), at any depth setting.
 */
/**
 * `read` as srt may bind it back with the overlaid stores `overlaid` written
 * under it: whole when none lies under it, else what it holds beside them,
 * each the same way. srt binds a hidden dir's write paths back first and its
 * read paths after (linux-sandbox-utils.js `pushReadDenyDirMounts` at
 * 0.0.81), and bwrap binds a read path whole with every mount under it,
 * made read-only: a read of `~/.local/share/uv` laid over the overlay at
 * `~/.local/share/uv/python`, and uv could install no Python there. What
 * `read` holds is listed now; one it cannot list stays whole.
 */
const readAround = (read: string, overlaid: readonly string[]): string[] => {
  if (!overlaid.some((store) => store !== read && within(store, read))) {
    return [read];
  }
  let names: string[];
  try {
    names = readdirSync(read);
  } catch {
    return [read];
  }
  return names.flatMap((name) => {
    const path = join(read, name);
    return overlaid.includes(path) ? [] : readAround(path, overlaid);
  });
};

export const srtSettings = (
  policy: Policy,
  place: SrtPlace
): SandboxRuntimeConfig => ({
  network: {
    allowedDomains: [],
    deniedDomains: [],
    deniedResolvedAddresses: DENIED_RESOLVED_ADDRESSES,
    allowLocalBinding: true,
    allowAllUnixSockets: true,
  },
  filesystem: {
    denyRead: literal([
      ...policy.denyRead,
      "/tmp",
      ...runtimeSocketDenies(policy, place.containerSockets),
    ]),
    allowRead: literal([
      ...policy.allowRead.flatMap((read) => readAround(read, place.overlaid)),
      ...place.overlaid,
      place.srtTmp,
      ...(place.bunNode ? [place.bunNode] : []),
      "/run/systemd/resolve/stub-resolv.conf",
      "/run/systemd/resolve/resolv.conf",
    ]),
    allowWrite: literal([...policy.allowWrite, ...place.overlaid]),
    denyWrite: literal([
      ...policy.denyWrite.filter((path) =>
        [...policy.allowWrite, ...place.overlaid].some((root) =>
          within(path, root)
        )
      ),
      "/tmp/claude",
    ]),
    allowGitConfig: true,
  },
  ripgrep: { command: place.rg },
  mandatoryDenySearchDepth: 1,
  bwrapPath: place.bwrap,
});

/**
 * The bwrap a Linux workspace's srt runs, by srt's own `bwrapPath` setting
 * ("absolute path to the bwrap (bubblewrap) binary", sandbox-config.js): the
 * host's bwrap `real`, with `--remount-ro` on each tmpfs srt mounts. srt
 * mounts a tmpfs only over a read-denied dir (`--tmpfs`, linux-sandbox-utils.js
 * `pushReadDenyDirMounts` at 0.0.81), and a tmpfs is writable: "inside the
 * sandbox it is an EMPTY WRITABLE directory" (srt's README; srt #149). Each
 * remount goes after all of srt's mounts, just before the command, which srt
 * always ends its words with (`-- SHELL -c COMMAND`), so every mount point
 * inside a tmpfs is made first; bwrap's `--remount-ro` "works only on the
 * specified mount point, without changing any other mount point under the
 * specified path" (bwrap(1)), so what srt binds back into it, the clone and
 * the scratch dir among them, keeps its own flags. srt moves its mounts into
 * a file bwrap reads through `--args FD` when the line would be too long; the
 * launcher reads them from that fd by its own open (`/proc/self/fd/FD`), so
 * bwrap still reads the file from its start. What srt runs with no tmpfs (its
 * namespace probe, `--version`) runs as it is. A command whose words this
 * cannot read starts no sandbox, in its own words.
 *
 * Before the remounts, each of `links` (core workspace-policy.ts
 * `pathLinksUnder`: the links on the way of a PATH dir in a hidden dir) is
 * made again (`--symlink`) where it lies in one of those tmpfs, so the
 * PATH's own spelling of the dir (`~/.sdkman/candidates/java/current/bin`)
 * leads where srt bound it back, its real path. One where srt bound
 * something at or above its path is left as srt made it.
 */
export const readOnlyDeniesBwrap = (
  real: string,
  links: readonly PathLink[] = []
): string => `#!${systemProgram("bash")}
set -u
real=${shellQuote(real)}
words=("$@")
count=$#
head=("$@")
tail=()
if (( count >= 4 )) && [[ \${words[count-4]} == -- && \${words[count-2]} == -c ]]; then
  head=("\${words[@]:0:count-4}")
  tail=("\${words[@]:count-4}")
fi
landings=()
binds=()
link_at=(${links.map((link) => shellQuote(link.at)).join(" ")})
link_to=(${links.map((link) => shellQuote(link.to)).join(" ")})
scan() {
  local all=("$@") at=0 fd word
  while (( at < \${#all[@]} )); do
    case \${all[at]} in
      --tmpfs)
        landings+=("\${all[at+1]}")
        at=$((at + 2))
        ;;
      --bind|--ro-bind|--dev-bind|--bind-try|--ro-bind-try|--dev-bind-try)
        binds+=("\${all[at+2]}")
        at=$((at + 3))
        ;;
      --args)
        fd=\${all[at+1]}
        local file=()
        while IFS= read -r -d '' word || [[ -n $word ]]; do
          file+=("$word")
        done < "/proc/self/fd/$fd" || {
          echo "cawco: srt's bwrap mounts on fd $fd could not be read, so its read-denied dirs cannot be made read-only and no sandbox starts" >&2
          exit 125
        }
        scan "\${file[@]}"
        at=$((at + 2))
        ;;
      *)
        at=$((at + 1))
        ;;
    esac
  done
}
scan "\${head[@]}"
if (( \${#landings[@]} == 0 )); then
  exec "$real" "$@"
fi
if (( \${#tail[@]} == 0 )); then
  echo "cawco: srt's bwrap words do not end in '-- SHELL -c COMMAND', so its read-denied dirs cannot be made read-only and no sandbox starts" >&2
  exit 125
fi
declare -A seen=()
remounts=()
for landing in "\${landings[@]}"; do
  if [[ -z \${seen[$landing]:-} ]]; then
    seen[$landing]=1
    remounts+=(--remount-ro "$landing")
  fi
done
under() { [[ $1 == "$2" || $1 == "$2"/* ]]; }
symlinks=()
for i in "\${!link_at[@]}"; do
  at=\${link_at[i]}
  hidden=
  for landing in "\${landings[@]}"; do under "$at" "$landing" && hidden=1; done
  for bound in "\${binds[@]}"; do under "$at" "$bound" && hidden=; done
  [[ -n $hidden ]] && symlinks+=(--symlink "\${link_to[i]}" "$at")
done
exec "$real" "\${head[@]}" "\${symlinks[@]}" "\${remounts[@]}" "\${tail[@]}"
`;

/** A path as a Seatbelt string. */
const sbString = (path: string): string =>
  `"${path.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;

const depth = (path: string): number => path.split("/").filter(Boolean).length;

/**
 * The keychain's mach services. Seatbelt's `allow default` lets any command
 * look them up, and securityd reads the login keychain on its caller's
 * behalf, past the file deny: `git credential-osxkeychain get` or `security
 * find-internet-password` would hand a workspace a stored password. These are
 * the names sandy-seatbelt's baseline denies so "common Keychain APIs [do
 * not become] credential deputies" (docs.rs/crate/sandy-seatbelt, baseline.rs),
 * with `com.apple.security.authhost`, which the keychain layers of isol8 and
 * tftio-silent-critic allow beside them. `com.apple.trustd*`, which verifies
 * TLS certificates, is not among them.
 */
const KEYCHAIN_MACH_SERVICES = [
  "com.apple.SecurityServer",
  "com.apple.securityd",
  "com.apple.securityd.xpc",
  "com.apple.securityd.general",
  "com.apple.securityd.systemkeychain",
  "com.apple.security.keychaind",
  "com.apple.secd",
  "com.apple.security.agent",
  "com.apple.security.authhost",
];

/**
 * THE NAMES A macOS BOUNDARY'S PROCESSES ARE KNOWN BY. macOS keeps no tree
 * of a sandbox's processes and no namespace around them, and withholds the
 * environment of every Apple platform binary (xnu kern_sysctl.c
 * `sysctl_procargsx` reads it only when the "target process is not
 * cs_restricted", SIP is off or the caller holds
 * `com.apple.private.read-environment-variables`), so a `setsid`,
 * double-forked `/bin/sleep` that launchd adopted carried no marker anyone
 * could read. What every process of a boundary does carry, through fork,
 * exec, `setsid`, a double fork and adoption by launchd, whatever its binary
 * and environment, is the Seatbelt profile its runner started under: the
 * kernel holds it with the process, and none inside can leave or replace it
 * ("sandbox-exec: sandbox_apply: Operation not permitted", measured inside
 * one). Each profile therefore lets its processes look up two Mach service
 * names nobody registers, its workspace's and its generation's, and refuses
 * every other name under {@link MEMBERSHIP_PREFIX}; the agent asks the
 * kernel which profile allows which (core process-identity.ts
 * `seatbeltLetsLookUp`, Seatbelt's `sandbox_check`). A process answers to a
 * boundary's name when its profile allows that name and refuses the bare
 * prefix: an unsandboxed process and a permissive foreign sandbox allow the
 * prefix, any other foreign sandbox refuses the name. Measured on the Mac
 * (2026-10-20): each sandbox's escaped `/bin/sleep`, its parent launchd and
 * its environment unreadable, answered to its own name alone; a second
 * sandbox with a byte-identical profile answered to the same name; of 380
 * other sandboxed processes of the user, the only ones that answered were
 * those two sandboxes' own runners and the `sleep` each was polling with.
 * It reads all 803 processes of the Mac in 3.6 ms.
 */
export const MEMBERSHIP_PREFIX = "dev.cawco.boundary.";

/** The name workspace `id`'s boundaries answer to, or, given `gen`, that generation's alone ({@link MEMBERSHIP_PREFIX}). */
export const membershipName = (id: string, gen?: string): string =>
  gen === undefined
    ? `${MEMBERSHIP_PREFIX}${id}`
    : `${MEMBERSHIP_PREFIX}${id}/${gen}`;

/** What a macOS profile names besides the policy. */
export interface SeatbeltPlace {
  /**
   * The tool, git and GitHub doors' sockets, the unix sockets under
   * CawCo's dirs a command connects to, and its `TMPDIR`'s short name
   * (paths/workspace.ts `workspaceTmpDir`), through which a tool reaches its own socket.
   */
  readonly doors: readonly string[];
  /**
   * Where a host's key agents, apps and CawCo's own sockets are (CawCo's
   * state, sessiond's dir, launchd's ssh-agent, Apple's per-user temp and
   * cache dirs): no command connects to a socket under one, even one a
   * workspace writes.
   */
  readonly hostSockets: readonly string[];
  /** The names its processes answer to ({@link membershipName}): its workspace's and its generation's. */
  readonly members: readonly string[];
  /**
   * The host sockets a command still connects to, each a Seatbelt regex over
   * the socket's whole path, inside a dir of {@link hostSockets}: each booted
   * simulator's testmanagerd (boundary/runner.ts `TEST_MANAGER_SOCKET`) and its
   * remote automation (boundary/runner.ts `REMOTE_AUTOMATION_SOCKET`).
   */
  readonly reachedHostSockets: readonly string[];
}

/**
 * The clone's dirs that hold a write-denied path, between the clone and it
 * (`.git` for `.git/config` and `.git/hooks`, `.claude` for Claude Code's
 * project settings). Seatbelt judges a path as it is named at each call, so
 * a deny on `.git/hooks` alone let a command rename `.git` away, write the
 * hooks under the new name and rename it back: measured inside a Mac
 * workspace on 2026-10-23, `mv .git .git-probe` exited 0 and so did `touch
 * .git-probe/hooks/probe-touch`. Each is denied as a literal: the dir itself
 * is never renamed, removed or made again, and what it holds is written as
 * the rest of the policy says. srt's binds hold the same on Linux: a mount
 * point is never renamed (boundary-host.ts `toProtect`).
 */
const holdersIn = (policy: Policy): string[] => {
  const holders = new Set<string>();
  for (const path of policy.denyWrite) {
    if (!(path !== policy.clone && within(path, policy.clone))) {
      continue;
    }
    for (let dir = dirname(path); dir !== policy.clone; dir = dirname(dir)) {
      holders.add(dir);
    }
  }
  return [...holders].sort();
};

const LETTER = /[a-z]/iu;
const AS_IS = /[0-9/]/u;
const UNSPELLED = /[\]\\^"\n]/u;
const PLAIN = /[a-z0-9/]/iu;

/** One character of a path as a Seatbelt regex matches it in either case; nothing for one this does not spell. */
const caseClass = (char: string): string | undefined => {
  if (LETTER.test(char)) {
    return `[${char.toLowerCase()}${char.toUpperCase()}]`;
  }
  if (AS_IS.test(char)) {
    return char;
  }
  return UNSPELLED.test(char) ? undefined : `[${char}]`;
};

/**
 * A Seatbelt regex for `path` as written in the clone `clone`, its part below
 * the clone in any letter case: the clone's volume is case-insensitive on a
 * Mac as it comes (APFS), so `.MCP.json` is the file Claude Code reads as
 * `.mcp.json`, and a deny that names one spelling holds no other. Nothing
 * for a path outside the clone, or one with a character this does not spell.
 */
const anyCase = (clone: string, path: string): string | undefined => {
  if (!(path !== clone && within(path, clone))) {
    return;
  }
  const parts = [...clone].map((char) =>
    PLAIN.test(char) ? char : caseClass(char)
  );
  const below = [...path.slice(clone.length)].map(caseClass);
  const all = [...parts, ...below];
  return all.every((part) => part !== undefined) ? all.join("") : undefined;
};

/**
 * The Seatbelt profile of a macOS workspace's runner. Seatbelt lets the last
 * matching rule win, so the read rules come in order of depth, a deny before
 * an allow of the same depth: the most specific entry decides, an allow
 * wins a tie (srt's README, "Filesystem Isolation"), as srt decides on Linux.
 * Every directory above an allowed path inside a denied one answers a
 * lookup alone (its metadata), never its listing: a tool that resolves its
 * own path climbs through them. The policy's paths are real paths, as
 * Seatbelt matches.
 *
 * Besides the policy: signals stay inside the sandbox, `launchctl` does not
 * run (so nothing reaches launchd), the scratch dir itself cannot be removed,
 * no keychain service is looked up ({@link KEYCHAIN_MACH_SERVICES}), its
 * processes answer to its workspace's and generation's names alone
 * ({@link MEMBERSHIP_PREFIX}), and no
 * unix socket under {@link SeatbeltPlace.hostSockets} or a read-denied path
 * (the home dir, every credential store) is reached but the tool, git and
 * GitHub doors' and those under the workspace's own writable roots: tools put their
 * own sockets where they write and connect back to them (a browser's process
 * singleton in `$TMPDIR`, a language server, a probe's sessiond under
 * `$XDG_CACHE_HOME`). So a daemon's socket under home stays out of reach
 * (Colima's `~/.colima/default/docker.sock`, a key agent's), and so do the
 * agent's and sessiond's, every other workspace's clone, scratch dir and
 * doors, and every host app's in the per-user temp and cache dirs (VS Code's
 * git askpass, a browser's singleton): Apple's build tools write those dirs
 * but bind no socket there, and Chromium binds its singleton in `$TMPDIR`,
 * the scratch dir. The cache is every workspace's, as on Linux: a socket one binds
 * there another reaches, as it already reaches every file the other writes
 * there. Of the host's sockets, only {@link SeatbeltPlace.reachedHostSockets}
 * are reached, each by its whole path. Allows come after denies, as srt writes its `allowUnixSockets`
 * (`(allow network-outbound (remote unix-socket (subpath …)))`,
 * macos-sandbox-utils.ts). The network is the host's: Seatbelt cannot judge a
 * destination by the name it resolves. Of it, every port of the browsers
 * ({@link BROWSER_PORTS}) is refused on this machine's loopback: a project's
 * Chromium answers its DevTools port to anyone who reaches it, and agents
 * reach a browser through its gate alone, from outside every boundary.
 * Seatbelt filters loopback by port only ("The only valid input for IP is
 * localhost or *, meaning that you can only filter by port", Apple's
 * Sandbox Guide), so it is one rule per port.
 */
export const seatbeltProfile = (
  policy: Policy,
  place: SeatbeltPlace
): string => {
  const reads = [
    ...policy.denyRead.map((path) => ({ path, allow: false })),
    ...policy.allowRead.map((path) => ({ path, allow: true })),
  ].sort(
    (a, b) => depth(a.path) - depth(b.path) || Number(a.allow) - Number(b.allow)
  );
  const socketDenies = [...new Set([...place.hostSockets, ...policy.denyRead])];
  // The workspace's own writable roots a socket deny covers: its clone, its
  // scratch dir and what every workspace shares, all under home. Never a root that
  // is or holds a host socket dir: Apple's per-user temp and cache dirs are
  // writable here and the host's too.
  const ownSockets = policy.allowWrite.filter(
    (root) =>
      socketDenies.some((denied) => within(root, denied)) &&
      !place.hostSockets.some((host) => within(host, root))
  );
  const lookups = new Set<string>();
  for (const path of policy.allowRead) {
    for (let dir = dirname(path); dir !== "/"; dir = dirname(dir)) {
      if (policy.denyRead.some((denied) => within(dir, denied))) {
        lookups.add(dir);
      }
    }
  }
  return [
    "(version 1)",
    "(allow default)",
    // A command signals its own boundary's processes alone. Measured on the
    // Mac (2026-10-20), from inside a sandbox started as a keeper starts one
    // and through a live workspace's executor: kill(pid, 0) over every pid
    // was let through for its own processes and for zombies only (xnu
    // kern_sig.c `kill` answers 0 for a zombie before any permission check,
    // and nothing reaches one); SIGCONT was refused to its keeper, the
    // keeper's other child, an unrelated process of the user and an
    // ancestor. The kernel adds no exemption of its own: xnu mac_process.c
    // `mac_proc_check_signal` hands every signal to the policy,
    // `MAC_CHECK(proc_check_signal, …)`.
    "(deny signal)",
    "(allow signal (target same-sandbox))",
    ...reads.map(
      ({ path, allow }) =>
        `(${allow ? "allow" : "deny"} file-read* (subpath ${sbString(path)}))`
    ),
    ...[...lookups].map(
      (path) => `(allow file-read-metadata (literal ${sbString(path)}))`
    ),
    "(deny file-write*)",
    "(allow file-write*",
    ...policy.allowWrite.map((path) => `  (subpath ${sbString(path)})`),
    '  (literal "/dev/null") (literal "/dev/zero") (literal "/dev/dtracehelper")',
    // The pseudo-terminal multiplexer, which openpty() opens read-write: its
    // pairs are `/dev/ttys…`, allowed above. Refused, xcodebuild cannot launch
    // a UI test runner (Maestro's driver) on a simulator: "Pseudo Terminal
    // Setup Error … Errno: 1 … Operation not permitted".
    '  (literal "/dev/ptmx")',
    '  (regex #"^/dev/tty") (regex #"^/dev/fd/"))',
    ...policy.denyWrite.map(
      (path) => `(deny file-write* (subpath ${sbString(path)}))`
    ),
    ...holdersIn(policy).map(
      (dir) => `(deny file-write* (literal ${sbString(dir)}))`
    ),
    // The same in any letter case, below the clone ({@link anyCase}).
    ...policy.denyWrite.flatMap((path) => {
      const pattern = anyCase(policy.clone, path);
      return pattern
        ? [`(deny file-write* (regex #"^${pattern}(/.*)?$"))`]
        : [];
    }),
    ...holdersIn(policy).flatMap((dir) => {
      const pattern = anyCase(policy.clone, dir);
      return pattern ? [`(deny file-write* (regex #"^${pattern}$"))`] : [];
    }),
    // Its contents are the workspace's to write; the scratch dir itself stays.
    `(deny file-write-unlink (literal ${sbString(policy.scratch)}))`,
    `(deny process-exec (literal ${sbString(systemProgram("launchctl"))}))`,
    "(deny mach-lookup",
    ...KEYCHAIN_MACH_SERVICES.map(
      (service) => `  (global-name ${sbString(service)})`
    ),
    ")",
    `(deny mach-lookup (global-name-prefix ${sbString(MEMBERSHIP_PREFIX)}))`,
    "(allow mach-lookup",
    ...place.members.map((name) => `  (global-name ${sbString(name)})`),
    ")",
    ...socketDenies.map(
      (path) =>
        `(deny network-outbound (remote unix-socket (subpath ${sbString(path)})))`
    ),
    ...[...place.doors, ...ownSockets].map(
      (path) =>
        `(allow network-outbound (remote unix-socket (subpath ${sbString(path)})))`
    ),
    ...place.reachedHostSockets.map(
      (pattern) =>
        `(allow network-outbound (remote unix-socket (path-regex #"${pattern}")))`
    ),
    ...browserPorts().map(
      (port) => `(deny network-outbound (remote ip "localhost:${port}"))`
    ),
    ...hubPorts().map(
      (port) => `(deny network-outbound (remote ip "*:${port}"))`
    ),
    "",
  ].join("\n");
};
