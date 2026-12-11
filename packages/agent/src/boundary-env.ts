/** The environment every command a workspace runs starts with. */

import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { hostPlaywrightBrowsers } from "@cawco/core/paths/host-policy";
import { xdgDataHome } from "@cawco/core/paths/roots";
import {
  workspaceCacheHome,
  workspaceRuntimeDir,
  workspaceScratchDir,
  workspaceTmpDir,
} from "@cawco/core/paths/workspace";
import { hostJavaHome } from "@cawco/core/workspace-needs";
import {
  type StoreName,
  workspaceStoresSync,
} from "@cawco/core/workspace-stores";
import { versionManagerEnv } from "./version-managers";

/**
 * Where the host's operating system keeps its trusted CA certificates: the
 * bundles and dirs Go's crypto/x509 looks for, in its order
 * (src/crypto/x509/root_linux.go: "Possible certificate files; stop after
 * finding one"), on macOS the bundle the system ships at /etc/ssl/cert.pem.
 */
const HOST_CA_FILES: Record<string, readonly string[]> = {
  linux: [
    "/etc/ssl/certs/ca-certificates.crt", // Debian, Ubuntu, Gentoo
    "/etc/pki/tls/certs/ca-bundle.crt", // Fedora, RHEL 6
    "/etc/ssl/ca-bundle.pem", // openSUSE
    "/etc/pki/tls/cacert.pem", // OpenELEC
    "/etc/pki/ca-trust/extracted/pem/tls-ca-bundle.pem", // CentOS, RHEL 7
    "/etc/ssl/cert.pem", // Alpine
  ],
  darwin: ["/etc/ssl/cert.pem"],
};
const HOST_CA_DIRS: Record<string, readonly string[]> = {
  linux: ["/etc/ssl/certs", "/etc/pki/tls/certs"],
  darwin: [],
};

/**
 * `SSL_CERT_FILE` and `SSL_CERT_DIR` naming the host's own CA store (the
 * first bundle and dir of {@link HOST_CA_FILES} and {@link HOST_CA_DIRS}
 * this host has), for every command a workspace runs: OpenSSL reads them
 * before the CA paths it was built with, so whatever binary is first on
 * PATH verifies TLS against the host's store. A curl from a relocated
 * package prefix was built with one that does not exist (zerobrew's,
 * `/home/linuxbrew/.linuxbrew/etc/openssl@3`) and verified no certificate.
 * Empty on a host that has neither.
 */
export const hostCaEnv = (): Record<string, string> => {
  const isFile = (path: string): boolean =>
    existsSync(path) && statSync(path).isFile();
  const isDir = (path: string): boolean =>
    existsSync(path) && statSync(path).isDirectory();
  const file = (HOST_CA_FILES[process.platform] ?? []).find(isFile);
  const dir = (HOST_CA_DIRS[process.platform] ?? []).find(isDir);
  return {
    ...(file ? { SSL_CERT_FILE: file } : {}),
    ...(dir ? { SSL_CERT_DIR: dir } : {}),
  };
};

/**
 * A workspace's own XDG config, data and state homes, in its scratch dir: so
 * made with it and gone with it (boundary/package-managers.ts `makeDirs`, `closeBoundary`). A
 * CLI that writes its own state there as it starts (OpenCode makes
 * `$XDG_DATA_HOME/opencode/log` at boot) runs inside the boundary, and the
 * person's real ones (OpenCode's `auth.json`, its `opencode.json`, its
 * database) stay hidden: the boundary refuses every write under home, which
 * on macOS failed that start with EEXIST.
 */
export const workspaceXdgDirs = (
  id: string
): { config: string; data: string; state: string } => {
  const root = join(workspaceScratchDir(id), "xdg");
  return {
    config: join(root, "config"),
    data: join(root, "data"),
    state: join(root, "state"),
  };
};

/**
 * The environment every command of workspace `id` runs with for its XDG base
 * dirs: its own config, data and state homes ({@link workspaceXdgDirs}). Its
 * cache home is the host's, under its view's overlay, or its own
 * ({@link workspaceStoreEnv}). uv's tools in the host's data home are still
 * read there (`uv tool dir` follows `XDG_DATA_HOME`), and its managed
 * Pythons are a store ({@link workspaceStoreEnv}). A version manager that
 * follows these homes is pointed back at its root on the host
 * ({@link workspaceManagerEnv}). Git's own config dir goes on being read
 * through a link in the config home (boundary/package-managers.ts `makeDirs`).
 */
export const workspaceXdgEnv = (id: string): Record<string, string> => {
  const own = workspaceXdgDirs(id);
  return {
    XDG_CONFIG_HOME: own.config,
    XDG_DATA_HOME: own.data,
    XDG_STATE_HOME: own.state,
    UV_TOOL_DIR: join(xdgDataHome(), "uv", "tools"),
  };
};

/**
 * A workspace's own home for Maestro, in its scratch dir: Maestro's JVM takes
 * it as `user.home` ({@link workspaceMaestroEnv}).
 */
export const workspaceMaestroHome = (id: string): string =>
  join(workspaceScratchDir(id), "maestro");

/**
 * Maestro's JVM options for every command of workspace `id`: its home in the
 * workspace ({@link workspaceMaestroHome}) and its temp dir the workspace's
 * `TMPDIR`. Maestro has no home setting of its own: its deps go to
 * `Paths.get(System.getProperty("user.home"), ".maestro", "deps", name)`
 * (maestro-cli Unpacker.kt `binaryDependency`), its logs and sessions under
 * that home too, and its iOS driver and xcodebuild's output to
 * `java.io.tmpdir` (on macOS the per-user temp dir, every app's). Its
 * launcher passes `MAESTRO_OPTS` to `java` ("You can also use JAVA_OPTS and
 * MAESTRO_OPTS to pass JVM options to this script"), each word through
 * `xargs`, so a quoted path keeps its spaces. Its state already follows
 * `XDG_STATE_HOME` (EnvUtils.kt `xdgStateHome`). A caller that sets
 * `MAESTRO_OPTS` itself appends to this one.
 *
 * And `JAVA_HOME`, the machine's JDK ({@link hostJavaHome}), which the
 * workspace reads (workspace-policy.ts `workspacePolicy`): the launcher runs
 * `$JAVA_HOME/bin/java`, else the PATH's `java`, and on macOS that is
 * /usr/bin/java, a stub that finds only JDKs installed for java_home(1)
 * ("Unable to locate a Java Runtime" with Homebrew's alone). None when the
 * machine has no JDK; the launcher then says so.
 */
export const workspaceMaestroEnv = (id: string): Record<string, string> => {
  const java = hostJavaHome();
  return {
    MAESTRO_OPTS: `"-Duser.home=${workspaceMaestroHome(id)}" "-Djava.io.tmpdir=${workspaceTmpDir(id)}"`,
    ...(java && { JAVA_HOME: java }),
  };
};

/**
 * Where workspace `id` reaches store `name` (core workspace-stores.ts): the
 * host's own path under its view's overlay on Linux, its own clone on
 * macOS; none when it reaches no such store.
 */
export const storeAt = (id: string, name: StoreName): string | undefined =>
  workspaceStoresSync(id)?.stores.find((store) => store.name === name)?.at;

/**
 * The environment every command of workspace `id` runs with for the stores
 * and caches its tools keep, each tool pointed at the host store the
 * workspace reaches (core workspace-stores.ts), or at its own cache home
 * (`workspaceCacheHome`) for what is the workspace's alone. Each is turned on
 * here or in the workspace's own config home (boundary/package-managers.ts),
 * never in the project's files, so a project's own setting still wins where
 * the tool lets it:
 *
 * - `XDG_CACHE_HOME`: on Linux the host's cache home, so Grype's database,
 *   Hugging Face's models and Playwright's browsers are the host's, and what
 *   a tool adds is the workspace's, in its view's upper; on macOS its own.
 * - Bun: `BUN_INSTALL_CACHE_DIR`, the host's bun store; the isolated linker
 *   and the global virtual store in its global bunfig
 *   (package-managers.ts `writeBunConfig`).
 * - uv: `UV_CACHE_DIR`, the host's uv cache, and on Linux
 *   `UV_LINK_MODE=symlink`: across the overlay's mount uv's default
 *   (hardlink) "falling back to full copy" of every file into each
 *   environment, and a symlink links to the host's unpacked wheel. On macOS
 *   uv clones from the workspace's own clone of the cache, its default.
 *   `UV_PYTHON_INSTALL_DIR`, the host's managed Pythons as the workspace
 *   reaches them, so uv runs the interpreters the host has and installs one
 *   it lacks into the workspace's upper or clone; a host with no uv leaves it
 *   to uv's default, the workspace's own data home.
 * - npm: `npm_config_cache`, the host's npm cache: nothing it holds is
 *   downloaded again, and npm copies it into the project.
 * - pnpm and Yarn: their stores in the workspace's config and data homes
 *   (package-managers.ts `writePnpmConfig`, `linkYarnFolder`).
 * - Go: `GOMODCACHE`, the host's module cache, read in place; `GOCACHE`, the
 *   build cache, the workspace's own: Go touches each entry's mtime as it
 *   uses it ("We set the mtime on a cache file on each use",
 *   src/cmd/go/internal/cache/cache.go), which over an overlay would copy
 *   every entry it touches up.
 * - Cargo: `CARGO_HOME`, the host's under its view's overlay, its
 *   credentials denied (core paths/host-policy.ts `credentialStores`); on
 *   macOS its own clone, the credentials left out of it (host-stores.ts
 *   `cloneStores`). Maven reads the host's
 *   `~/.m2/repository` at its own path, under its overlay.
 * - Gradle: `GRADLE_RO_DEP_CACHE`, the host's dependency cache, Gradle's own
 *   read-only cache it reads in place and never writes
 *   (docs.gradle.org/current/userguide/dependency_caching.html#sec:shared-readonly-cache),
 *   and `GRADLE_USER_HOME`, the workspace's own, where it writes the rest.
 * - node-gyp's headers and impeccable's engines and hook state, in the cache
 *   home.
 */
export const workspaceStoreEnv = (id: string): Record<string, string> => {
  const own = workspaceCacheHome(id);
  const at = (name: StoreName) => storeAt(id, name);
  const cache = at("cache") ?? own;
  const named = (
    name: StoreName,
    variable: string,
    path = at(name)
  ): Record<string, string> => (path ? { [variable]: path } : {});
  return {
    ...named("bun", "BUN_INSTALL_CACHE_DIR"),
    ...named("uv", "UV_CACHE_DIR"),
    ...named("uv-python", "UV_PYTHON_INSTALL_DIR"),
    ...(process.platform === "linux" && at("uv")
      ? { UV_LINK_MODE: "symlink" }
      : {}),
    ...named("npm", "npm_config_cache"),
    ...named("go", "GOMODCACHE"),
    GOCACHE: join(own, "go-build"),
    ...named("cargo", "CARGO_HOME"),
    ...named("gradle", "GRADLE_RO_DEP_CACHE"),
    GRADLE_USER_HOME: join(own, "gradle"),
    // node-gyp's headers. Its default is env-paths' cache dir (bin/node-gyp.js:
    // `prog.devDir = envPaths('node-gyp', { suffix: '' }).cache`): on Linux
    // `$XDG_CACHE_HOME/node-gyp`, on macOS `~/Library/Caches/node-gyp`, a host
    // cache, whatever XDG_CACHE_HOME says, and outside the boundary. node-gyp
    // reads its options from two env prefixes (lib/node-gyp.js), and each
    // package manager forwards only one of them to an install script:
    // - `npm_config_<key>`: `bun install` passes inherited `npm_config_*` to a
    //   dependency's install script and drops every inherited `npm_package_*`
    //   (it fills those from the package being installed), so this is the one
    //   a native dependency's node-gyp sees under bun (one whose install
    //   script builds when no prebuilt fits). npm 11 warns of it ("Unknown
    //   env config").
    // - `npm_package_config_node_gyp_<key>`: "the preferred way to set options
    //   for node-gyp since npm v11", which npm passes through (run-script
    //   make-spawn-args.js: `...process.env`) and keeps once it drops the other.
    npm_config_devdir: join(cache, "node-gyp"),
    npm_package_config_node_gyp_devdir: join(cache, "node-gyp"),
    XDG_CACHE_HOME: cache,
    XDG_RUNTIME_DIR: workspaceRuntimeDir(id),
    // The impeccable skill's engines, one folder per version. Its launcher
    // runs `$IMPECCABLE_HOME/bin/<version>/impeccable` for the version its
    // skill pins, and else downloads it there, checked against the release's
    // .sha256 (skills/impeccable/scripts/impeccable: `cache_root=
    // "${IMPECCABLE_HOME:-${HOME:-/nonexistent}/.impeccable}"`). Its default,
    // `~/.impeccable`, is read-only inside a boundary ("cannot create cache
    // directory: …/.impeccable/bin/0.1.17"), so a workspace fetches each
    // version into its cache home, and the next command runs it from there.
    IMPECCABLE_HOME: join(cache, "impeccable"),
    // impeccable's hook state (`hook.cache.json`, `hook.pending.json`), which
    // its hook otherwise writes into the clone's `.impeccable/`, hidden only
    // by the clone's own excludes, so every finished item found a file in no
    // commit. With this root set the hook keeps it in a folder per project
    // path here instead (crates/hook/src/hook_lib.rs `hook_state_dir`: "When
    // IMPECCABLE_CACHE_ROOT is set, state relocates to a per-project
    // subdirectory of that root instead, so project roots stay free of tool
    // artifacts"). The hook runs through the CLI's shell prefix, so with this
    // environment.
    IMPECCABLE_CACHE_ROOT: join(cache, "impeccable", "hook"),
    PLAYWRIGHT_BROWSERS_PATH: hostPlaywrightBrowsers(),
  };
};

/**
 * The environment every command of workspace `id`, cut as `clone`, runs with
 * for the version managers it reaches (version-managers.ts
 * `versionManagerEnv`): each manager's root pinned to where the workspace
 * reaches it, and mise's installs and the clone's trust. Read from the
 * workspace's record of its stores, so none before it has one.
 */
export const workspaceManagerEnv = (
  id: string,
  clone: string
): Record<string, string> =>
  versionManagerEnv(workspaceStoresSync(id)?.stores ?? [], clone);

/**
 * The variables that name a key agent's socket: ssh-agent's, GPG's, the
 * desktop keyring's. Every workspace command runs without them, so nothing
 * inside signs or logs in with the host's keys, wherever the socket lies.
 */
export const AGENT_SOCKET_ENV = [
  "SSH_AUTH_SOCK",
  "SSH_AGENT_PID",
  "GPG_AGENT_INFO",
  "GNOME_KEYRING_CONTROL",
] as const;
