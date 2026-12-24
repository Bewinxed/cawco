/**
 * Every system program CawCo runs, declared in one place with what needs it
 * ({@link PROGRAMS}), and the one way each is found ({@link systemProgram}).
 *
 * A program is found by name with `Bun.which` on this process's PATH as it
 * started ({@link STARTED_PATH}): the PATH the OS's service manager starts
 * CawCo's agent with, which `cawco service install` writes into the unit
 * from the installing shell's and the service manager's own (agent
 * service-manager/units.ts `servicePath`). That PATH is the OS's own answer to where its
 * programs are; CawCo keeps no list of directories. `getconf PATH` is not
 * that answer: it names only POSIX's standard utilities ("a value for the
 * PATH environment variable that accesses all of the standard utilities of
 * POSIX.1-2024", confstr(3) `_CS_PATH`), and glibc's is `/bin:/usr/bin`
 * (sysdeps/unix/confstr.h `CS_PATH`).
 *
 * The PATH is read once, as this module loads, and never again, so no
 * session's PATH reaches a lookup: a session runs in a process of its own,
 * with the environment the agent hands it; nothing in the agent writes its
 * own `process.env.PATH`, and were anything to, a lookup would still read
 * the start's.
 *
 * That PATH also holds dirs this user and every unsandboxed session or
 * plugin of theirs can write (`~/.local/bin`, a plugin's `bin`, a user
 * prefix's), often ahead of the OS's own. A program the sandbox itself runs
 * ({@link Program} `trusted`) is taken only from a copy this user cannot
 * change: sudo's `secure_path` ("To help protect scripts and programs that
 * execute other commands without first setting PATH to a safe value.
 * Otherwise, a user with limited privileges may be able to run arbitrary
 * commands by manipulating the PATH", sudoers(5)), judged by the file
 * system's own facts rather than a list of dirs, as OpenSSH's `safe_path`
 * judges a key file ("all components of the path to the file must be owned
 * by either the owner of the file or root and no directories must be group
 * or world writable", misc.c): {@link unchangeable}.
 *
 * Two programs are named by a path the OS keeps instead ({@link Program}
 * `at`), each with what keeps it: a script read on another machine names
 * its shell by the one path every OS has, and macOS's `cp -c` is Apple's
 * alone. Nothing else in CawCo's packages names a path under `/bin`,
 * `/sbin`, `/usr/bin` or `/usr/sbin` without a comment saying why
 * (scripts/lint/no-system-path.grit).
 *
 * What a delegate's workspace needs is read here too, in one answer,
 * {@link workspaceNeeds}: the machine's capability report carries it to the
 * hub and the machine's row (`workspace`, agent capabilities.ts), and a
 * delegate is refused by it before anything of its workspace starts (agent
 * workspace.ts `createWorkspace`, the folder read before a cut, daemon.ts
 * `CONTROL_REPO_ROOT`), and a boundary before its walls go up (boundary/ensure.ts
 * `ensure`). It is read fresh each time: a few lookups, so a program
 * installed a second ago counts at once.
 */
import {
  accessSync,
  constants,
  lstatSync,
  realpathSync,
  type Stats,
  statSync,
} from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname } from "node:path";
import type { MachineCapability, WorkspaceTool } from "./capabilities";
import type { ToolPlatform } from "./tools";
import {
  systemProgramMissing,
  workspaceNeedsRefusal,
} from "./words/workspace-needs";

/** This process's PATH as it started, frozen: the one PATH every lookup here reads. */
const STARTED_PATH: string = process.env.PATH ?? "";

/** A system program CawCo runs: what needs it, and how it is found. */
interface Program {
  /**
   * A path the OS keeps it at, used instead of a lookup, with what keeps it
   * in a comment beside it.
   */
  readonly at?: string;
  /**
   * What a delegate's workspace is refused by, before anything of it is
   * made, while the program is missing: its walls (Linux), or its checkout.
   */
  readonly before?: WorkspaceTool["need"];
  /** What needs it, in the words a refusal names it by. */
  readonly for: string;
  /** The OS it is run on, when only one. */
  readonly os?: ToolPlatform;
  /** The package that ships it, for the install command of a {@link before} program. */
  readonly package?: string;
  /**
   * The sandbox runs it, or it judges or carries what the sandbox does: only
   * a copy this user cannot change counts ({@link unchangeable}). Any other
   * is a convenience, and the first on the PATH does.
   */
  readonly trusted?: true;
}

/** Every system program CawCo runs, by the name it is found by. */
const PROGRAMS = {
  asdf: { for: "asking where the host's asdf keeps its installs" },
  bash: {
    trusted: true,
    for: "a workspace's executor, runner and git shims",
    before: "walls",
    package: "bash",
  },
  bwrap: {
    trusted: true,
    for: "a Linux workspace's walls and its view",
    before: "walls",
    os: "linux",
    package: "bubblewrap",
  },
  brew: {
    for: "finding Homebrew's JDK, which Maestro runs on, and a Homebrew under the home dir",
  },
  /**
   * The Bun the person runs, the one a workspace's commands find on the
   * same PATH: asked where its store is, and run on the host to fill that
   * store from each landed lockfile (agent host-stores.ts).
   */
  bun: { for: "the host's bun store, which workspaces link from" },
  caffeinate: { for: "keeping a Mac awake while work runs", os: "darwin" },
  cat: {
    trusted: true,
    for: "a workspace judge's rewrite of an older session's command",
  },
  conda: { for: "asking where the host's conda is" },
  coredumpctl: { for: "the paths a Linux workspace is denied", os: "linux" },
  curl: { for: "the probe kit's reach checks and stand-ins" },
  /**
   * Apple's, for `cp -c` (clonefile(2)), which GNU's cp, ahead of it on a
   * Homebrew PATH, has not. `/bin` is macOS's own: "System Integrity
   * Protection includes protection for these parts of the system: /System,
   * /usr, /bin, /sbin, /var" (support.apple.com/102149).
   */
  cp: {
    for: "a macOS workspace's APFS copy",
    os: "darwin",
    at: "/bin/cp",
  },
  env: { for: "the probe kit's place probes" },
  find: {
    trusted: true,
    for: "a workspace's check for files linked elsewhere",
  },
  git: { for: "a workspace's checkout", before: "checkout", package: "git" },
  go: { for: "asking where the host's Go module cache is" },
  grep: { for: "the probe kit's SSH box" },
  goenv: { for: "asking where the host's goenv keeps its versions" },
  ioreg: { for: "reading whether a Mac's screen is locked", os: "darwin" },
  /**
   * Apple's answer to "a value for $JAVA_HOME" (java_home(1)), under `/usr`,
   * which macOS protects ({@link PROGRAMS} `cp`).
   */
  java_home: {
    for: "finding the JDK Maestro runs on",
    os: "darwin",
    at: "/usr/libexec/java_home",
  },
  jenv: { for: "asking where the host's jenv keeps its versions" },
  journalctl: { for: "the paths a Linux workspace is denied", os: "linux" },
  kill: { for: "the probe kit's SSH box" },
  launchctl: {
    trusted: true,
    for: "a macOS workspace's walls, which deny it",
    os: "darwin",
  },
  log: {
    trusted: true,
    for: "a macOS workspace's system log relay",
    os: "darwin",
  },
  mise: {
    for: "asking where the host's mise keeps its installs, and its global config",
  },
  md5: { for: "a macOS workspace's swift build folders", os: "darwin" },
  mkfifo: { trusted: true, for: "a workspace's runner" },
  mv: { trusted: true, for: "a place's guard" },
  nodenv: { for: "asking where the host's nodenv keeps its versions" },
  npm: { for: "asking where the host's npm cache is" },
  nsenter: {
    trusted: true,
    for: "a Linux workspace's view and a preview's bridge",
    os: "linux",
  },
  osascript: {
    for: "hearing a Mac go to sleep and a phone's passkey advert",
    os: "darwin",
  },
  perl: {
    trusted: true,
    for: "a workspace's hook, runner and git door",
    before: "walls",
    package: "perl",
  },
  pnpm: { for: "asking where the host's pnpm store is" },
  pyenv: { for: "asking where the host's pyenv keeps its versions" },
  python3: { for: "the probe kit's Simulator driver", os: "darwin" },
  rbenv: { for: "asking where the host's rbenv keeps its versions" },
  rm: {
    trusted: true,
    for: "a workspace judge's rewrite of an older session's command",
  },
  rustup: { for: "asking where the host's rustup keeps its toolchains" },
  "sandbox-exec": {
    trusted: true,
    for: "a macOS workspace's walls",
    os: "darwin",
  },
  security: { for: "the probe kit's keychain checks", os: "darwin" },
  sed: { for: "the probe kit's SSH box" },
  setpriv: { trusted: true, for: "a preview's bridge", os: "linux" },
  setsid: { trusted: true, for: "a preview's bridge", os: "linux" },
  /**
   * The shell, by the one path every OS CawCo runs on keeps it, so a script
   * CawCo writes for another machine (a join's, an installer's) names it
   * right there: the FHS requires it in `/bin` ("sh: POSIX compatible
   * command shell", FHS 3.0 §3.4.2), the distros outside the FHS link it
   * there, and macOS protects `/bin` ({@link PROGRAMS} `cp`). POSIX itself
   * promises no path ("the standard PATH to the shell cannot be assumed to
   * be either /bin/sh or /usr/bin/sh", sh(1)).
   */
  sh: { for: "every shell CawCo starts", at: "/bin/sh" },
  sleep: { for: "the probe kit's held processes" },
  socat: {
    trusted: true,
    for: "a Linux workspace's network walls",
    before: "walls",
    os: "linux",
    package: "socat",
  },
  ssh: { for: "the probe kit's SSH checks" },
  sshd: { for: "the probe kit's SSH targets" },
  tail: { for: "the probe kit's SSH box" },
  /**
   * Windows' own, for ending a process with every process it started:
   * "/T Ends the specified process and any child processes started by it"
   * (learn.microsoft.com/windows-server/administration/windows-commands/taskkill).
   */
  taskkill: {
    for: "ending a stopped Antigravity CLI image run's whole process tree",
    os: "win32",
  },
  true: { for: "the check for a macOS sandbox around CawCo" },
  uname: { for: "the probe kit's SSH target" },
  uv: { for: "asking where the host's uv cache is" },
  "xcode-select": {
    for: "finding the Xcode a macOS workspace builds with",
    os: "darwin",
  },
  xcrun: { for: "a macOS workspace's swift and xcodebuild", os: "darwin" },
  zsh: { for: "the probe kit's file-event checks", os: "darwin" },
} as const satisfies Record<string, Program>;

/** A system program CawCo runs ({@link PROGRAMS}). */
export type SystemProgram = keyof typeof PROGRAMS;

/** Whether `name` is a {@link SystemProgram}. */
const isSystemProgram = (name: string): name is SystemProgram =>
  Object.hasOwn(PROGRAMS, name);

/** The PATH every lookup reads ({@link STARTED_PATH}): what CawCo's own tools run with, its hook, executor and host among them. */
export const startedPath = (): string => STARTED_PATH;

/** Whether this process, as `uid` in `groups`, could write the file `info` describes. */
const writableBy = (info: Stats, uid: number, groups: number[]): boolean => {
  const [sticky, groupWrite, otherWrite] = [0o1000, 0o020, 0o002].map(
    // biome-ignore lint/suspicious/noBitwiseOperators: a stat mode's sticky, group-write and other-write bits, each tested as a mask
    (bit) => (info.mode & bit) !== 0
  );
  // A dir anyone may add to but none may rename another's entry in (/tmp's
  // sticky bit) is safe while what is in it is checked. A link's own mode
  // means nothing ("the permissions of an ordinary symbolic link are not
  // used in any operations; the permissions are always 0777", symlink(7)):
  // for both, only who owns it counts.
  const modeless = info.isSymbolicLink() || (info.isDirectory() && sticky);
  return (
    (uid !== 0 && info.uid === uid) ||
    (!modeless && otherWrite) ||
    (!modeless && groupWrite && groups.includes(info.gid))
  );
};

/** Whether `path` and every dir above it, each by `read` (lstat or stat), are past this user's changing. */
const chainUnchangeable = (
  path: string,
  read: (at: string) => Stats,
  uid: number,
  groups: number[],
  home: string
): boolean => {
  for (let at = path; ; at = dirname(at)) {
    if (
      (uid === 0 && (at === home || at.startsWith(`${home}/`))) ||
      writableBy(read(at), uid, groups)
    ) {
      return false;
    }
    if (at === dirname(at)) {
      return true;
    }
  }
};

/**
 * Whether the program at `path` is one this user cannot change: the file
 * and every dir above it, as named and as its links resolve, are neither
 * owned by this user nor writable by a group of theirs or by anyone. Root
 * owns everything it could change, so for root it is whatever lies outside
 * its home dir, where its own installs and sessions write.
 */
const unchangeable = (path: string): boolean => {
  const uid = process.getuid?.() ?? 0;
  const groups = process.getgroups?.() ?? [];
  const home = homedir();
  try {
    return (
      chainUnchangeable(path, lstatSync, uid, groups, home) &&
      chainUnchangeable(realpathSync(path), statSync, uid, groups, home)
    );
  } catch {
    return false;
  }
};

/**
 * The dirs of {@link startedPath} this user cannot change ({@link
 * unchangeable}), in its order: the PATH the sandbox's own scripts run with
 * (its executor, hook, judge, host and runner), which find their tools by
 * name, so none of them is a copy a session or plugin could have put there.
 */
export const trustedPath = (): string =>
  STARTED_PATH.split(delimiter)
    .filter((dir) => dir.length > 0 && unchangeable(dir))
    .join(delimiter);

/**
 * `name` as an absolute path: where its OS keeps it, else the first on
 * {@link startedPath}, and for a {@link Program} `trusted` the first there
 * that is {@link unchangeable}; none when it is not there.
 */
export const findProgram = (name: SystemProgram): string | undefined => {
  const program: Program = PROGRAMS[name];
  if (program.at) {
    return program.at;
  }
  if (!program.trusted) {
    return Bun.which(name, { PATH: STARTED_PATH }) ?? undefined;
  }
  for (const dir of STARTED_PATH.split(delimiter)) {
    const found = dir ? Bun.which(name, { PATH: dir }) : null;
    if (found && unchangeable(found)) {
      return found;
    }
  }
};

/**
 * `name` as an absolute path ({@link findProgram}). Refuses, naming the
 * program, what needs it and where it was looked for, when it is not there:
 * read before what needs it is made.
 */
export const systemProgram = (name: SystemProgram): string => {
  const found = findProgram(name);
  if (!found) {
    const program: Program = PROGRAMS[name];
    throw new Error(
      systemProgramMissing(
        name,
        program.for,
        foldersOf(STARTED_PATH),
        program.trusted ?? false
      )
    );
  }
  return found;
};

/** Whether `home` is a JDK: a `bin/java` this user may run. */
const isJdk = (home: string | undefined): home is string => {
  if (!home?.startsWith("/")) {
    return false;
  }
  try {
    accessSync(`${home}/bin/java`, constants.X_OK);
    return true;
  } catch {
    return false;
  }
};

/** What `argv` prints, trimmed, when it exits 0; none when it fails or is missing. */
const printed = (argv: string[]): string | undefined => {
  const ran = Bun.spawnSync(argv, {
    env: { ...process.env, PATH: STARTED_PATH },
    stdout: "pipe",
    stderr: "ignore",
  });
  return ran.exitCode === 0 ? ran.stdout.toString().trim() : undefined;
};

/**
 * Homebrew's openjdk under `brew --prefix openjdk`: its JDK home is
 * `libexec/openjdk.jdk/Contents/Home` on macOS and `libexec` on Linux
 * (homebrew-core openjdk.rb, whose caveat links that bundle into
 * /Library/Java/JavaVirtualMachines for java_home(1) to find).
 */
const brewJdk = (): string | undefined => {
  const brew = findProgram("brew");
  const prefix = brew && printed([brew, "--prefix", "openjdk"]);
  if (!prefix) {
    return;
  }
  return process.platform === "darwin"
    ? `${prefix}/libexec/openjdk.jdk/Contents/Home`
    : `${prefix}/libexec`;
};

/** The resolved JDK, once looked for ({@link hostJavaHome}). */
let javaHome: { readonly at: string | undefined } | undefined;

/**
 * The JDK this machine's Java tools run on (Maestro's launcher takes
 * `$JAVA_HOME/bin/java`, else whatever `java` the PATH has), found the
 * platform's way: the agent's own `JAVA_HOME`; else, on macOS, Apple's
 * java_home(1); else Homebrew's openjdk ({@link brewJdk}). Each counts only
 * when it holds a `bin/java` this user may run. Looked for once, as the agent
 * starts (daemon.ts `runDaemon`), and kept; none when there is none, and then
 * a tool that needs Java says so itself.
 */
export const hostJavaHome = (): string | undefined => {
  if (!javaHome) {
    const appleJdk = (): string | undefined => {
      const at = findProgram("java_home");
      return process.platform === "darwin" && at ? printed([at]) : undefined;
    };
    let found: string | undefined;
    for (const candidate of [() => process.env.JAVA_HOME, appleJdk, brewJdk]) {
      const home = candidate();
      if (isJdk(home)) {
        found = home;
        break;
      }
    }
    javaHome = { at: found };
  }
  return javaHome.at;
};

/** Where the tools are looked for: this machine as it runs, or a stand-in. */
export interface ToolPlaces {
  /** How a tool is found; the first on {@link path} when none is given. */
  find?: (name: SystemProgram) => string | undefined;
  /** The PATH they are looked for on: the agent's as it started. */
  path: string;
  platform: NodeJS.Platform;
}

const here = (): ToolPlaces => ({
  find: findProgram,
  path: STARTED_PATH,
  platform: process.platform,
});

/** The package managers CawCo installs with, Linux's in the order they are asked for. */
const LINUX_MANAGERS: readonly [string, (packages: string) => string][] = [
  [
    "apt-get",
    (packages) => `sudo apt-get update && sudo apt-get install -y ${packages}`,
  ],
  ["dnf", (packages) => `sudo dnf install -y ${packages}`],
  ["pacman", (packages) => `sudo pacman -S --needed ${packages}`],
  ["apk", (packages) => `sudo apk add ${packages}`],
];
const MAC_MANAGERS: readonly [string, (packages: string) => string][] = [
  ["brew", (packages) => `brew install ${packages}`],
];

/**
 * The command that installs `packages` with this machine's package manager
 * (apt, dnf, pacman or apk on Linux, Homebrew on macOS); undefined when it
 * has none of them.
 */
export const packageInstall = (
  packages: readonly string[],
  where: ToolPlaces = here()
): string | undefined => {
  const managers = where.platform === "darwin" ? MAC_MANAGERS : LINUX_MANAGERS;
  const manager = managers.find(([command]) =>
    Bun.which(command, { PATH: where.path })
  );
  return manager?.[1](packages.join(" "));
};

/** A tool a workspace needs here. */
interface Needed {
  command: SystemProgram;
  need: WorkspaceTool["need"];
  package: string;
}

/**
 * Every program a delegate's workspace needs here ({@link Program}
 * `before`), `need` alone when given: the walls' on Linux, where CawCo
 * builds them, and the checkout's everywhere.
 */
const toolsFor = (
  where: ToolPlaces,
  need: WorkspaceTool["need"] | undefined
): Needed[] =>
  Object.keys(PROGRAMS)
    .filter(isSystemProgram)
    .flatMap((command) => {
      const program: Program = PROGRAMS[command];
      return program.before &&
        program.package &&
        (need === undefined || program.before === need) &&
        (program.before === "checkout" || where.platform === "linux")
        ? [
            {
              command,
              need: program.before,
              package: program.package,
            },
          ]
        : [];
    });

/** The folders of `searched` that are there, each once, in its order: where a missing tool was looked for. */
const foldersOf = (searched: string): string[] => [
  ...new Set(
    searched
      .split(delimiter)
      .filter(
        (dir) =>
          dir.length > 0 &&
          (statSync(dir, { throwIfNoEntry: false })?.isDirectory() ?? false)
      )
  ),
];

/**
 * The `workspace` capability: whether this machine has what a delegate's
 * workspace needs and, when it does not, each tool it lacks, the one
 * command that installs them all, and the refusal a delegate here gets.
 * `need` narrows it to the walls' tools alone (a boundary of a person's own
 * folder, which no checkout is cut for).
 */
export const workspaceNeeds = (
  where: ToolPlaces = here(),
  need?: WorkspaceTool["need"]
): MachineCapability => {
  const find =
    where.find ??
    ((name: SystemProgram) =>
      Bun.which(name, { PATH: where.path }) ?? undefined);
  const missing = toolsFor(where, need)
    .filter((tool) => !find(tool.command))
    .map((tool): WorkspaceTool => ({
      ...tool,
      lookedIn: foldersOf(where.path).join(":"),
    }));
  if (missing.length === 0) {
    return { id: "workspace", available: true, installCommand: "" };
  }
  // A Mac with no Homebrew gets git from Apple's command line tools.
  const installCommand =
    packageInstall(
      missing.map((tool) => tool.package),
      where
    ) ?? (where.platform === "darwin" ? "xcode-select --install" : "");
  return {
    id: "workspace",
    available: false,
    missing,
    installCommand,
    reason: workspaceNeedsRefusal(missing, installCommand),
  };
};

/** Refuses, in {@link workspaceNeeds}' words, while this machine lacks what a delegate's workspace needs. */
export const refuseShortOfWorkspace = (): void => {
  const needs = workspaceNeeds();
  if (!needs.available) {
    throw new Error(needs.reason);
  }
};
