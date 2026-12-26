/**
 * What the programs a command line names do with their own words, as far as
 * command-line.ts needs it to find every command the line runs: those that run
 * the command named after their options, and those whose output can't be a
 * command or one of its options.
 */

/** A program that runs the command after its own options. */
export interface Runner {
  /** It takes `NAME=value` words ahead of the command. */
  readonly assigns?: true;
  /** Its long options that take the next word as their value. */
  readonly long?: readonly string[];
  /** How many words of its own come ahead of the command. */
  readonly operands?: number;
  /** Its short options that take a value, by letter. */
  readonly short?: string;
}

const PLAIN: Runner = {};

/** Those whose options are the same under a name of their own. */
const COREUTILS = {
  env: {
    assigns: true,
    long: ["argv0", "chdir", "env0-from", "split-string", "unset"],
    short: "aCSu",
  },
  nice: { long: ["adjustment"], short: "n" },
  nohup: PLAIN,
  stdbuf: { long: ["error", "input", "output"], short: "eio" },
  time: { long: ["format", "output"], short: "fo" },
  timeout: { long: ["kill-after", "signal"], operands: 1, short: "ks" },
} as const satisfies Record<string, Runner>;

/** The programs that run the command after their options, by name (each one's own manual). */
export const RUNNERS: ReadonlyMap<string, Runner> = new Map<string, Runner>([
  ...Object.entries(COREUTILS),
  // As Homebrew names GNU's on macOS.
  ...Object.entries(COREUTILS).map(
    ([name, runner]) => [`g${name}`, runner] as const
  ),
  ["-", PLAIN],
  ["builtin", PLAIN],
  ["busybox", PLAIN],
  ["caffeinate", { short: "tw" }],
  ["chroot", { long: ["groups", "userspec"], operands: 1 }],
  ["chrt", { long: ["pid"], operands: 1, short: "DPTp" }],
  ["command", PLAIN],
  ["dbus-run-session", { long: ["config-file", "dbus-daemon"] }],
  ["doas", { short: "Cu" }],
  ["dumb-init", { long: ["rewrite"], short: "r" }],
  ["eatmydata", PLAIN],
  ["entr", PLAIN],
  ["exec", { short: "a" }],
  ["fakeroot", { long: ["faked", "lib"], short: "bils" }],
  [
    "flock",
    {
      long: ["conflict-exit-code", "timeout", "wait"],
      operands: 1,
      short: "Ew",
    },
  ],
  [
    "ionice",
    { long: ["class", "classdata", "pgid", "pid", "uid"], short: "cnPpu" },
  ],
  ["ltrace", { short: "adeFlnopsuwxX" }],
  ["nocorrect", PLAIN],
  ["noglob", PLAIN],
  ["nsenter", { long: ["setgid", "setuid", "target"], short: "GSt" }],
  ["setpriv", { long: ["groups", "regid", "reuid"] }],
  ["setsid", PLAIN],
  ["strace", { short: "abeEIoOpPsSuUX" }],
  [
    "sudo",
    {
      assigns: true,
      long: [
        "chdir",
        "chroot",
        "close-from",
        "command-timeout",
        "group",
        "host",
        "other-user",
        "prompt",
        "role",
        "type",
        "user",
      ],
      short: "CDghpRrTtUu",
    },
  ],
  [
    "systemd-run",
    {
      long: [
        "description",
        "host",
        "machine",
        "property",
        "setenv",
        "slice",
        "unit",
      ],
      short: "EHMpu",
    },
  ],
  ["taskset", { operands: 1 }],
  ["tini", { short: "ep" }],
  ["toybox", PLAIN],
  ["unbuffer", PLAIN],
  ["unshare", { long: ["root", "setgid", "setuid", "wd"], short: "GRSw" }],
  ["watch", { long: ["equexit", "interval", "shotsdir"], short: "nqs" }],
]);

/** What follows `xargs`' options, whose input fills the command in. */
export const XARGS: Runner = {
  long: [
    "arg-file",
    "delimiter",
    "max-args",
    "max-chars",
    "max-lines",
    "max-procs",
    "process-slot-var",
  ],
  short: "adEILnPRsS",
};

/** GNU `parallel`'s, whose input fills the command in too. */
export const PARALLEL: Runner = {
  long: [
    "arg-file",
    "colsep",
    "delay",
    "jobs",
    "joblog",
    "max-args",
    "retries",
    "timeout",
  ],
  short: "aCjnNP",
};

/** Shells, which run the text after `-c`, the file named after their options, or what they are handed to read. */
export const SHELLS: ReadonlySet<string> = new Set(
  "ash bash csh dash fish ksh mksh rbash sh tcsh zsh".split(" ")
);

/** A shell's own options that take the next word. */
export const SHELL_OPTIONS: Runner = {
  long: ["init-file", "rcfile"],
  short: "oO",
};

/** Commands that print nothing. */
export const SILENT: ReadonlySet<string> = new Set(
  ": [ alias cd chmod cp export false local mkdir mv popd pushd readonly return rm rmdir set shift shopt sleep source test touch trap true umask unset wait".split(
    " "
  )
);

/** Programs that print a number, an absolute path or an id: never a command, nor one of its options. */
export const PRINTS_DATA: ReadonlySet<string> = new Set(
  "arch gmktemp grealpath hostname id mktemp nproc pgrep pidof pwd realpath uname wc whoami".split(
    " "
  )
);

/** The same of a program with its first word: a folder, a commit's id. */
export const PRINTS_PATH: ReadonlySet<string> = new Set([
  "brew --prefix",
  "git rev-parse",
  "npm prefix",
  "npm root",
]);

/** Programs that hand on what they read, some of it or all. */
export const PASSES_ON: ReadonlySet<string> = new Set(
  "cat head sort tac tail tee uniq".split(" ")
);

/** Variables the machine sets, that name a place, a person or a language and never a command. */
export const PLACES: ReadonlySet<string> = new Set(
  "CI COLUMNS HOSTNAME LANG LC_ALL LINES LOGNAME OLDPWD PATH PWD TERM TMP TMPDIR USER XDG_CACHE_HOME XDG_CONFIG_HOME XDG_DATA_HOME XDG_RUNTIME_DIR XDG_STATE_HOME".split(
    " "
  )
);

/** Variables that hold a number, the shell's own signs among them. */
export const NUMBERS: ReadonlySet<string> = new Set(
  "! # $ ? BASHPID EPOCHSECONDS EUID GROUPS LINENO PPID RANDOM SECONDS SHLVL SRANDOM UID".split(
    " "
  )
);
