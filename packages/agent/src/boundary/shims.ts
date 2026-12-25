/**
 * The files a boundary's commands find in its read-only dir: the plain Bun
 * scripts it runs, and the shims for `xcodebuild`, git, Chromium and `gh` that
 * keep them working inside.
 */

import {
  readdir,
  readFile,
  readlink,
  realpath,
  rename,
  rm,
  symlink,
} from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { makeFolder } from "@cawco/core/folders";
import { workspaceCacheHome } from "@cawco/core/paths/workspace";
import { embeddedFile, standalone } from "@cawco/core/runtime";
import { shellQuote } from "@cawco/core/shell-quote";
import { workWords } from "@cawco/core/words/work";
import { systemProgram, trustedPath } from "@cawco/core/workspace-needs";
import { githubDoorOf } from "../github-door";
import { gitHelperDirOf } from "../hub-git";
import { logRelay } from "../log-relay";
import { GIT_MOVE, gitShim, shimPaths } from "../worktree-guard";
import { roOf, writeWhole } from "./state";

/** One of the plain Bun scripts the boundary runs: as the binary install embedded it (scripts/build-binary.ts), or the checkout's `source`. */
export const scriptText = (embedded: string, source: string): Promise<string> =>
  Bun.file(standalone ? embeddedFile(embedded) : source).text();

/**
 * Writes one of the plain Bun scripts the boundary runs into `dir`, under its
 * source name: from this checkout (`source`, by default in the agent's src, beside boundary/),
 * or as the binary install embedded it.
 */
const writeScript = async (
  dir: string,
  name: string,
  embedded: string,
  source = join(import.meta.dir, "..", name)
): Promise<string> => {
  const path = join(dir, name);
  await writeWhole(path, await scriptText(embedded, source), 0o644);
  return path;
};

/**
 * The tools a macOS boundary runs in its own way, each a shim on its PATH.
 * macOS sandboxes do not nest: the boundary is Seatbelt's sandbox, so a tool
 * that makes one of its own inside it fails (srt #67).
 *
 * - `swift build|test|run|package` gets `--disable-sandbox`: SwiftPM's
 *   "Disable using the sandbox when executing subprocesses"
 *   (docs.swift.org/…/packagemanagerdocs/swiftbuild), which also hands the
 *   compiler `-disable-sandbox` for macro servers
 *   (github.com/swiftlang/swift-package-manager/pull/7167). Its
 *   `--cache-path` and `--security-path` go in the workspace's cache home
 *   (SwiftPM's own, in `~/Library`, are the host's and read-only here), and
 *   so does its build dir, `--scratch-path`, one per package dir, unless the
 *   command names its own (REPORT.md §5m).
 * - `xcodebuild` gets the IDE defaults that turn off its package manifest and
 *   plugin sandboxes, as nixpkgs builds Xcode projects under its own sandbox,
 *   and `-disable-sandbox` in OTHER_SWIFT_FLAGS for macro plugin servers. Its
 *   DerivedData goes in the workspace's cache home, `DerivedData.noindex` (a
 *   name Spotlight never indexes), through the
 *   `IDECustomDerivedDataLocation` default, which every action takes, where
 *   `-derivedDataPath` is refused by some (`-showsdks`, exit 64); its
 *   package cache through `-packageCachePath`, which only a build or a
 *   package resolution takes. A build skips Xcode's macro and package
 *   plugin trust checks (`-skipMacroValidation`,
 *   `-skipPackagePluginValidation`), as the boundary's evaluation built with
 *   (REPORT.md, results/macos-run.txt): they ask whether the owner trusts a
 *   macro or plugin before it runs on the host, read from the host's
 *   `~/Library/org.swift.swiftpm/security`, which the boundary hides, and a
 *   workspace's build runs them inside the boundary. It runs with a home of its own
 *   ({@link writeXcodeHome}), so what Foundation puts under `~/Library/Caches`
 *   (SwiftPM's manifest cache among it) lands in the workspace's cache home.
 * - `log`, which Seatbelt refuses outright, asks the agent to run `log show`
 *   or `log stream` outside the boundary (`log-relay.ts`).
 *
 * Each finds the real tool with `xcrun --find`, so it follows the selected
 * Xcode. Nothing is set globally: the owner's own Xcode is untouched.
 */
/**
 * The entries of `~/Library` an xcodebuild inside a macOS boundary writes,
 * each its own in the workspace's cache home ({@link writeXcodeHome}): Foundation's
 * caches dir, where SwiftPM keeps its shared cache and manifest database
 * (`swiftPMCacheDirectory`, FileManager's caches dir + `org.swift.swiftpm`,
 * Sources/Basics/FileSystem/FileSystem+Extensions.swift), the logs, and
 * SwiftPM's configuration and security dir.
 */
const XCODE_OWN_LIBRARY = ["Caches", "Logs", "org.swift.swiftpm"];

/** The home a macOS workspace's xcodebuild runs with (`CFFIXED_USER_HOME`): in the part of its state dir a command reads. */
const xcodeHomeOf = (id: string): string => join(roOf(id), "xcode-home");

/** Where {@link XCODE_OWN_LIBRARY}'s entries live, in the workspace's cache home (core paths/workspace.ts `workspaceCacheHome`). */
const xcodeLibraryCache = (id: string): string =>
  join(workspaceCacheHome(id), "xcode-library");

/**
 * The home xcodebuild runs with inside a macOS boundary. Seatbelt lets it
 * write nothing under the host's `~/Library`, and xcodebuild keeps SwiftPM's
 * manifest database under `~/Library/Caches/org.swift.swiftpm/manifests`
 * whatever `-packageCachePath` says, so package resolution failed ("The file
 * “ManifestLoading” couldn’t be saved in the folder “manifests”", Nightly C,
 * 2026-10-10). Opening the host's would let a workspace plant manifest
 * results the owner's own Xcode then trusts. `CFFIXED_USER_HOME` is the home
 * CoreFoundation, and Foundation through it, hands the process instead of
 * the account's; this one's `Library` holds a link to each entry of the
 * host's `~/Library`, which Seatbelt judges where it lands (the policy reads
 * `Developer` and `Preferences`: the simulators, Xcode's settings), and, for
 * {@link XCODE_OWN_LIBRARY}, a link into the workspace's cache home, which the
 * shim makes inside. Written here, on the host, only in the read-only part
 * of the state dir: nothing the workspace writes is followed. Each link is
 * replaced by a rename, so an xcodebuild running meanwhile never finds one
 * missing.
 */
const writeXcodeHome = async (id: string): Promise<void> => {
  const library = join(xcodeHomeOf(id), "Library");
  await makeFolder(library);
  const hostLibrary = join(homedir(), "Library");
  const names = await readdir(hostLibrary).catch(() => []);
  const links = new Map<string, string>([
    ...names.map((name): [string, string] => [name, join(hostLibrary, name)]),
    ...XCODE_OWN_LIBRARY.map((name): [string, string] => [
      name,
      join(xcodeLibraryCache(id), name),
    ]),
  ]);
  await Promise.all(
    [...links].map(async ([name, target]) => {
      const link = join(library, name);
      if ((await readlink(link).catch(() => undefined)) === target) {
        return;
      }
      const temporary = `${link}.${process.pid}.tmp`;
      await rm(temporary, { force: true });
      await symlink(target, temporary);
      await rename(temporary, link);
    })
  );
};

/**
 * The `git` first on workspace `id`'s commands' PATH and its judge, in its
 * read-only bin (worktree-guard.ts `gitShim`), on both OSes: a session's
 * move of the worktree never ends 0 with a path the boundary keeps dropped
 * or stale, whichever harness runs it.
 */
export const writeGitShim = async (id: string, path: string): Promise<void> => {
  const bin = gitHelperDirOf(id);
  await makeFolder(bin);
  const shim = gitShim(
    id,
    bin,
    await realpath(path),
    await shimPaths({ id, path })
  );
  await Promise.all([
    writeWhole(join(bin, "git"), shim.git, 0o755),
    writeWhole(join(bin, GIT_MOVE), shim.move, 0o755),
  ]);
};

/**
 * Linux: the programs a workspace's sandbox keeps from working, each with how
 * its stand-in runs the real one (`$real`) and what proves, once that has
 * failed, that the sandbox is why:
 * - sudo: bwrap starts every sandbox with the kernel's `no_new_privs`, under
 *   which "execve() promises not to grant the privilege to do anything that
 *   could not have been done without the execve() call" (kernel.org,
 *   userspace-api/no_new_privs): no call of it ever works in one.
 * - podman: rootless, it needs a user namespace, and the sandbox makes none.
 *   Its own words then are `cannot clone: No space left on device`, on its
 *   own stderr, which its stand-in passes on as it reads it: a call that
 *   fails for anything else (a wrong flag) never says them.
 */
const hostOnly = () => ({
  podman: {
    proof: '[[ $said == *"cannot clone: "* ]]',
    // Passed on through the very fd this was started with, a read at a time:
    // a file opened again would be written over from its start.
    run: `exec 3>&1 4>&2
said=$("$real" "$@" 2>&1 >&3 3>&- 4>&- | ${shellQuote(systemProgram("perl"))} -e 'open(my $err, ">&=", 4); while (sysread(STDIN, my $read, 65536)) { syswrite($err, $read); syswrite(STDOUT, $read) }'; exit "\${PIPESTATUS[0]}")`,
  },
  sudo: {
    proof: "grep -q '^NoNewPrivs:[[:space:]]*1' /proc/self/status",
    run: '"$real" "$@"',
  },
});

const NO_NEW_PRIVS = /^NoNewPrivs:\s*1/mu;

/**
 * Linux: each of {@link hostOnly} this machine has, stood in for in
 * workspace `id`'s read-only bin, which its commands search first. The
 * stand-in runs the real one, and when the sandbox is why that failed, says
 * so, and whose work it is instead: the program's own words name a full disk
 * or a flag. One that fails for its own reasons says nothing more. A program
 * the machine lacks has none, so a script that looks for it still finds it
 * missing; nor has sudo where this agent may gain no privileges itself,
 * as the sandbox is not why there.
 */
export const writeHostOnlyShims = async (id: string): Promise<void> => {
  if (process.platform !== "linux") {
    return;
  }
  const bin = gitHelperDirOf(id);
  await makeFolder(bin);
  const bound = NO_NEW_PRIVS.test(await readFile("/proc/self/status", "utf8"));
  await Promise.all(
    Object.entries(hostOnly()).map(async ([program, { proof, run }]) => {
      const file = join(bin, program);
      const there = Bun.which(program, { PATH: trustedPath() });
      if (!there || (program === "sudo" && bound)) {
        await rm(file, { force: true });
        return;
      }
      await writeWhole(
        file,
        `#!${systemProgram("bash")}
# CawCo workspace ${id}: ${program}, saying when the workspace's sandbox is why it failed.
own=${shellQuote(`:${bin}:`)}
path=:$PATH:
path=\${path//"$own"/:}
real=$(PATH=\${path#:} command -v ${program}) || { echo "${program}: command not found" >&2; exit 127; }
${run}
status=$?
if [ "$status" != 0 ] && ${proof}; then
  echo ${shellQuote(`cawco: ${workWords.hostOnly(program)}`)} >&2
fi
exit "$status"
`,
        0o755
      );
    })
  );
};

export const writeShims = async (
  id: string,
  runtime: string
): Promise<void> => {
  const bin = gitHelperDirOf(id);
  await makeFolder(bin);
  await writeXcodeHome(id);
  await writeScript(
    roOf(id),
    "boundary-log-protocol.ts",
    "boundary/log-protocol.ts"
  );
  const client = await writeScript(
    roOf(id),
    "boundary-log.ts",
    "boundary/log.ts"
  );
  const { port, token } = logRelay();
  const cache = workspaceCacheHome(id);
  const swiftpm = shellQuote(join(cache, "swiftpm"));
  await Promise.all([
    writeWhole(
      join(bin, "swift"),
      `#!${systemProgram("bash")}
# CawCo workspace ${id}: swift, with SwiftPM's own sandbox off inside the boundary's
# and its caches and build dir in the workspace's cache home.
swift=$(${systemProgram("xcrun")} --find swift) || exit 1
case "\${1:-}" in
  build | test | run | package)
    command=$1
    shift
    scratch=()
    case " $* " in
      *" --scratch-path"* | *" --build-path"*) ;;
      *) scratch=(--scratch-path ${swiftpm}/build/"$(${systemProgram("md5")} -q -s "$PWD")") ;;
    esac
    exec "$swift" "$command" --disable-sandbox --cache-path ${swiftpm}/cache --security-path ${swiftpm}/security "\${scratch[@]}" "$@"
    ;;
esac
exec "$swift" "$@"
`,
      0o755
    ),
    writeWhole(
      join(bin, "xcodebuild"),
      `#!${systemProgram("bash")}
# CawCo workspace ${id}: xcodebuild, with its package and macro sandboxes off inside the boundary's
# and its DerivedData and package cache in the workspace's cache home.
xcodebuild=$(${systemProgram("xcrun")} --find xcodebuild) || exit 1
flags=
builds=
packages=
args=()
for arg in "$@"; do
  case $arg in
    OTHER_SWIFT_FLAGS=*)
      args+=("$arg -disable-sandbox")
      flags=1
      ;;
    build | build-for-testing | test | archive | analyze | install)
      args+=("$arg")
      builds=1
      ;;
    test-without-building | clean | installsrc | -resolvePackageDependencies)
      args+=("$arg")
      builds=1
      ;;
    -packageCachePath)
      args+=("$arg")
      packages=1
      ;;
    *) args+=("$arg") ;;
  esac
done
[ -n "$flags" ] || args+=('OTHER_SWIFT_FLAGS=$(inherited) -disable-sandbox')
[ -z "$builds" ] || [ -n "$packages" ] || args+=(-packageCachePath ${swiftpm}/xcode)
[ -z "$builds" ] || args+=(-skipMacroValidation -skipPackagePluginValidation)
# A home of its own, whose Caches, Logs and org.swift.swiftpm are the workspace's cache home.
mkdir -p ${XCODE_OWN_LIBRARY.map((name) => shellQuote(join(xcodeLibraryCache(id), name))).join(" ")} || exit 1
export CFFIXED_USER_HOME=${shellQuote(xcodeHomeOf(id))}
exec "$xcodebuild" -IDEPackageSupportDisableManifestSandbox=YES -IDEPackageSupportDisablePluginExecutionSandbox=YES -IDECustomDerivedDataLocation=${shellQuote(join(cache, "DerivedData.noindex"))} "\${args[@]}"
`,
      0o755
    ),
    // The xcrun a build before this one wrote, which waited on a heavy-run
    // slot through a `cawco heavy-run` that no longer exists.
    rm(join(bin, "xcrun"), { force: true }),
    writeWhole(
      join(bin, "log"),
      `#!${systemProgram("sh")}
# CawCo workspace ${id}: log show and log stream, run by the agent outside the boundary.
${standalone ? "export BUN_BE_BUN=1\n" : ""}exec ${[runtime, client, String(port), token].map(shellQuote).join(" ")} "$@"
`,
      0o755
    ),
  ]);
};

/**
 * The gh config dir every workspace's commands run with (`GH_CONFIG_DIR`,
 * exec.ts `commandEnv`), read-only inside: `http_unix_socket`
 * names the workspace's GitHub door, so gh sends every request there in the
 * clear (go-gh pkg/api/client_options.go `resolveOptions`: "if
 * opts.UnixDomainSocket == \"\" … cfg.Get([]string{\"http_unix_socket\"})"),
 * and its login is a placeholder the door replaces with the host's token.
 * `version: "1"` is the config gh would migrate to, so it writes nothing
 * here.
 */
export const guardedGhConfigOf = (id: string): string =>
  join(roOf(id), "gh-guarded");

/** The placeholder gh signs in with in a workspace: no token at all. */
const GH_PLACEHOLDER = "cawco-github-door";

export const writeGuardedGhConfig = async (id: string): Promise<void> => {
  const dir = guardedGhConfigOf(id);
  await makeFolder(dir);
  await Promise.all([
    writeWhole(
      join(dir, "config.yml"),
      `# CawCo workspace ${id}: gh reaches GitHub through the workspace's GitHub door.\nversion: "1"\nhttp_unix_socket: ${JSON.stringify(githubDoorOf(id))}\n`,
      0o644
    ),
    writeWhole(
      join(dir, "hosts.yml"),
      `github.com:\n    git_protocol: https\n    user: cawco\n    oauth_token: ${GH_PLACEHOLDER}\n    users:\n        cawco:\n            oauth_token: ${GH_PLACEHOLDER}\n`,
      0o644
    ),
  ]);
};
