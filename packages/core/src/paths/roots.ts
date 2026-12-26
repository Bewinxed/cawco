/**
 * The roots of CawCo's own folders on this machine, each a path alone: what
 * core folders.ts gives its mode to, and what every other path module builds
 * on. Nothing here imports the rest of core but its neighbour account-home.ts,
 * so any module may import it.
 */

import { createHash } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { accountHome } from "./account-home";

/**
 * `~/.cawco`: the agent's own home on this machine (accounts, workspaces'
 * state and scratch, carries, attachments, sessiond's socket without a
 * runtime dir). Private to its user (core folders.ts). `home`: another
 * machine's, as its daemon reported it; this one's by default.
 */
export const cawcoHomeDir = (home: string = homedir()): string =>
  join(home, ".cawco");

export const xdgConfigHome = (): string =>
  process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config");
export const xdgDataHome = (): string =>
  process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share");

/** CawCo's config dir: the CLI's `config.json`, the hub's env file, the release signing key. */
export const cawcoConfigDir = (): string => join(xdgConfigHome(), "cawco");

/** CawCo's data dir: the binary install, its runtime trees, the transcript index; on Linux the hub's database too. */
export const cawcoDataDir = (): string => join(xdgDataHome(), "cawco");

/** Where an installed hub keeps its database (`cawco.db`) and the backups beside it. */
export const hubDataDir = (): string =>
  process.platform === "darwin"
    ? join(homedir(), "Library", "Application Support", "cawco")
    : cawcoDataDir();

/**
 * Where every workspace's scratch dir is, one dir per workspace: under home,
 * so on disk (never tmpfs, which is RAM, and workspaces build large trees
 * there), and outside every clone (never in git status). Short, because
 * tools put unix sockets in `$TMPDIR` (paths/workspace.ts `SCRATCH_SOCKET_SUFFIX`).
 * Each dir in it goes when its workspace or session ends. `home`: another
 * machine's, as its daemon reported it; this one's by default.
 */
export const workspaceScratchRoot = (home: string = homedir()): string =>
  join(cawcoHomeDir(home), "tmp");

/**
 * What keeps git run in a scratch dir from the repository above it, a
 * person's dotfiles in their home, for every command of a session: git does
 * not go up into {@link workspaceScratchRoot} looking for one
 * (`GIT_CEILING_DIRECTORIES`, git(1): it resolves symlinks in each entry, and
 * never leaves out the current folder), so a repository in a scratch dir
 * works as anywhere. Ahead of `base`'s own entries, as an empty entry there
 * stops git resolving those after it.
 */
export const scratchGitEnv = (
  base: Readonly<Record<string, string | undefined>> = process.env
): Record<string, string> => {
  const held = base.GIT_CEILING_DIRECTORIES;
  const root = workspaceScratchRoot();
  return { GIT_CEILING_DIRECTORIES: held ? `${root}:${held}` : root };
};

/** Whether two paths name one folder, as written or as the disk resolves them. */
const sameFolder = (a: string, b: string): boolean => {
  if (resolve(a) === resolve(b)) {
    return true;
  }
  try {
    return realpathSync(a) === realpathSync(b);
  } catch {
    // One is not there: they are not one folder.
    return false;
  }
};

/**
 * Whether this process's folders are those of the account's own CawCo: its
 * HOME is the account's (launchd gives every job that one), and its data dir
 * is the default, or one `XDG_DATA_HOME` names that holds a release install.
 * Such an install is the account's too, since launchd holds one job of each
 * CawCo label per account. `current` is the link install.sh makes before it
 * runs the build, so every process of an install answers alike.
 *
 * An account with no home to read (account-home.ts) is taken as at its own:
 * the installed CawCo never leaves its sockets' folder for a lookup that
 * failed, and any other agent that lands there finds the installed one's
 * socket and refuses to start (sole-socket.ts).
 */
const accountsOwn = (): boolean => {
  const account = accountHome();
  if (account !== undefined && !sameFolder(homedir(), account)) {
    return false;
  }
  return (
    sameFolder(xdgDataHome(), join(homedir(), ".local", "share")) ||
    existsSync(join(cawcoDataDir(), "binary", "current"))
  );
};

/**
 * macOS: the one folder for every socket and short name of this agent, its
 * hub, its keeper and its CLI:
 *  - `/private/tmp/cawco-<uid>` for the account's own CawCo ({@link accountsOwn});
 *  - `/private/tmp/cawco.<hash>` for any other, a development build or a test
 *    under a HOME or data dir of its own: 8 hex of its uid, `~/.cawco` and
 *    data dir. So two agents never meet in one, and its path is the same
 *    length whatever the uid.
 *
 * This user's own (0700, made and checked before a socket goes in it,
 * socket-root.ts `ownSocketRoot`). A real path, as the Seatbelt profile
 * matches paths (`/tmp` is a link to it), and one whose sockets a workspace
 * reaches only by name: the profile denies every socket under `/private/tmp`
 * (boundary/runner.ts `LAUNCHD_SOCKETS`) but the doors it names, and a
 * workspace writes nothing there.
 */
export const darwinSocketRoot = (): string => {
  const uid = process.getuid?.();
  if (uid === undefined) {
    throw new Error("this process has no user id to name its socket dir by");
  }
  if (accountsOwn()) {
    return join("/private/tmp", `cawco-${uid}`);
  }
  const key = createHash("sha256")
    .update([uid, resolve(cawcoHomeDir()), resolve(cawcoDataDir())].join("\0"))
    .digest("hex")
    // @limit measured: 8 hex characters are 32 bits of SHA-256; one folder per agent a person runs beside their own, so two collide after about 2^16 of them, and the second refuses to start (sole-socket.ts)
    .slice(0, 8);
  return join("/private/tmp", `cawco.${key}`);
};

/**
 * The roots of CawCo's own folders on this machine:
 *  - `~/.cawco`: accounts, workspaces' state, scratch dirs and cache,
 *    carries, attachments, previews' and containers' sockets without a
 *    runtime dir, diagnostics, launchd start records;
 *  - the data dir (`~/.local/share/cawco`): the binary install and its
 *    runtime trees, the fleet sync's files, browser profiles, the transcript
 *    index, session records; on Linux the hub's database and projects;
 *  - the config dir (`~/.config/cawco`): the CLI's config, the machine key,
 *    the release env file;
 *  - the hub's data dir on macOS (`~/Library/Application Support/cawco`);
 *  - the socket dirs: `$XDG_RUNTIME_DIR/cawco`, `cawco-ws`, `cawco-ssh` and
 *    `cawco-srt` on Linux, this agent's own under `/private/tmp` on macOS
 *    ({@link darwinSocketRoot}).
 * Each gets its mode by this list (core folders.ts), and no workspace writes in
 * one but in the parts of it that are the workspace's (host-policy.ts
 * `cawcoOwn`).
 */
export const ownRoots = (): string[] => {
  const runtime = process.env.XDG_RUNTIME_DIR;
  return [
    ...new Set([
      cawcoHomeDir(),
      cawcoDataDir(),
      cawcoConfigDir(),
      hubDataDir(),
      ...(process.platform === "linux" && runtime
        ? ["cawco", "cawco-ws", "cawco-ssh", "cawco-srt"].map((name) =>
            join(runtime, name)
          )
        : []),
      ...(process.platform === "darwin" ? [darwinSocketRoot()] : []),
    ]),
  ].map((root) => resolve(root));
};

/** The name of the folder that holds the folders sessions' credential files are in, one per session process, that hold nothing else (agent session-credential.ts). */
export const CREDENTIALS_DIR_NAME = "as";

/** The name of the part of a workspace's state dir a command inside its boundary reads (paths/workspace.ts `workspaceReadOnlyDir`). */
export const READ_ONLY_DIR_NAME = "ro";
