/**
 * What a hook's programs open by themselves, as far as hook-reach.ts needs it
 * to say that a hook works on nothing but what it was handed: the programs
 * whose words say every file they open, and the modules of a language that
 * open none. A program, an option or a module that stands in neither is one
 * nothing is known of.
 */

/** The shells whose scripts are read (command-line.ts): the others write theirs in a language of their own. */
export const READ_SHELLS: ReadonlySet<string> = new Set(
  "ash bash dash ksh sh zsh".split(" ")
);

/** A program, by what its words say of the files it opens. */
export interface HookProgram {
  /** How many of its words, ahead of its files, are its own text (`grep`'s pattern). */
  readonly leading?: number;
  /** The options that say something the words don't, or open a file. */
  readonly refuses?: RegExp;
  /** What its own text ({@link leading}, or an option's value) can't hold, where that text can open a file or run a program. */
  readonly refusesText?: RegExp;
  /** The short options, by letter, that hand it its own text in place of the {@link leading} words. */
  readonly says?: string;
  /** The short options, by letter, that take the next word, which is no file. */
  readonly takes?: string;
  /** The long ones, with how many words each takes. */
  readonly takesLong?: Readonly<Record<string, number>>;
  /** Its files are written. */
  readonly writes?: true;
}

const named = (
  names: string,
  program: HookProgram | "words"
): [string, HookProgram | "words"][] =>
  names.split(" ").map((name) => [name, program]);

/** Each program a hook may run, by name (its own manual); `words` for one whose words name no file it opens. */
export const HOOK_PROGRAMS: ReadonlyMap<string, HookProgram | "words"> =
  new Map([
    ...named(
      ": basename break continue declare dirname echo exit export expr false getopts hash hostname id kill let local logger mktemp notify-send printf read readonly return seq set shift shopt sleep tput tr trap true type typeset umask uname unset wait whoami",
      "words"
    ),
    ...named("cat nl rev tac uniq wc", { refuses: /^--files0-from/u }),
    ...named("md5sum sha1sum sha256sum", { refuses: /^-c|^--check/u }),
    ...named("cut", { takes: "bcdf" }),
    ...named("date", {
      leading: Number.POSITIVE_INFINITY,
      refuses: /^-[rfs]|^--(?:file|reference|set)/u,
    }),
    ...named("fold", { takes: "w" }),
    ...named("base64", { refuses: /^-[io]/u, takes: "bw" }),
    ...named("head tail", { takes: "cn" }),
    ...named("paste", { takes: "d" }),
    ...named("shasum", { refuses: /^-c|^--check/u, takes: "a" }),
    ...named("sort", {
      refuses: /^-[oT]|^--(?:output|files0-from|temporary|compress)/u,
      takes: "kStT",
    }),
    ...named("egrep fgrep grep", {
      leading: 1,
      refuses:
        /^-[a-zA-Z]*[rRfd]|^--(?:recursive|dereference|file|exclude-from|directories)/u,
      says: "e",
      takes: "ABCm",
    }),
    ...named("sed", {
      leading: 1,
      refuses: /^-[a-zA-Z]*[if]|^--(?:in-place|file)/u,
      // Its commands that read, write and run: `r`, `R`, `w`, `W`, `e`, and `s///w` and `s///e`.
      refusesText:
        /(?:^|[;{}\n\d$/!,])\s*[eRrWw](?:\s|$)|\/[gpiImM\d]*[ew](?:[\s;]|$)/u,
      says: "e",
    }),
    ...named("awk gawk mawk", {
      leading: 1,
      refuses: /^-[^vF]|^--/u,
      refusesText:
        /\bsystem\b|\bgetline\b|(?<!\|)\|(?!\|)|\bprintf?\b[^;}\n]*>|@/u,
      takes: "vF",
    }),
    ...named("jq", {
      leading: 1,
      refuses:
        /^-[a-zA-Z]*[fL]|^--(?:from-file|library-path|rawfile|slurpfile|argfile|run-tests)/u,
      refusesText: /\b(?:import|include|input_filename)\b/u,
      takesLong: { "--arg": 2, "--argjson": 2, "--indent": 1 },
    }),
    ...named("mkdir rm rmdir tee touch truncate", {
      refuses: /^-[tT]|^--(?:reference|target)/u,
      takes: "dms",
      writes: true,
    }),
  ]);

/** Those that run the command after their options, which is read as one of its own (command-line.ts), and what else their options can do. */
export const HANDS_ON: ReadonlyMap<string, RegExp | undefined> = new Map([
  ["builtin", undefined],
  ["command", undefined],
  ["env", /^-[a-zA-Z]*[CS]|^--(?:chdir|split)/u],
  ["exec", undefined],
  ["nice", undefined],
  ["nohup", undefined],
  ["stdbuf", undefined],
  ["time", /^-[a-zA-Z]*o|^--output/u],
  ["timeout", undefined],
  ["xargs", /^-[a-zA-Z]*a|^--arg-file/u],
]);

/** Where an operating system keeps its programs, and Homebrew its own: no workspace writes one. */
export const SYSTEM_PROGRAM =
  /^\/(?:usr\/|usr\/local\/|opt\/homebrew\/)?bin\/([^/]+)$/u;

/** A script's setting of what a program is looked for by, or loads as it starts, past an addition of an operating system's own folders to its `PATH`. */
export const SETS_LOADING =
  /\b(?:PATH\+?=(?!["']?(?:(?:\/usr(?:\/local)?|\/opt\/homebrew)?\/s?bin:)*\$\{?PATH\}?(?::(?:\/usr(?:\/local)?|\/opt\/homebrew)?\/s?bin)*["']?(?:[\s;]|$))|(?:BASH_ENV|CDPATH|ENV|LD_\w+|DYLD_\w+|PYTHON\w+|NODE_(?:OPTIONS|PATH)|BUN_\w+|PERL5\w*)=)/u;

/** What a language's script loads, or the name in it that may open a file or run a program. */
type Loads =
  { readonly loads: readonly string[] } | { readonly unknown: string };

/** A language whose scripts are read for what they load. */
export interface Language {
  /** Each file a module it loads from beside it may be, in the order the language looks. */
  readonly beside: (module: string) => readonly string[];
  /** The option that hands it its text. */
  readonly inline: RegExp;
  /** What `text` loads that opens files or runs programs by nothing but the scripts it names. */
  readonly loads: (text: string) => Loads;
  /** Its modules that open no file and run no program. */
  readonly modules: ReadonlySet<string>;
  /** The options that leave what it loads as it is. */
  readonly options: RegExp;
}

const setOf = (names: string): ReadonlySet<string> => new Set(names.split(" "));

const PYTHON_IMPORT =
  /(?:^|[;:])[ \t]*(?:from[ \t]+([\w.]+)[ \t]+import\b|import[ \t]+([^;\n#]+))/gmu;
/** What opens a file or runs a program with nothing imported, or reaches what does by another name. */
const PYTHON_OPENS =
  /(?<![\w.])(?:open|exec|eval|compile|breakpoint|globals|locals|vars|getattr|setattr)\s*\(|[(,=][ \t]*(?:open|exec|eval|compile|getattr)[ \t]*(?:[,)\n]|$)|__import__|__(?:builtins|loader|spec|globals|subclasses|class|dict)__|\bsys\.(?!(?:argv|exit|maxsize|platform|stderr|stdin|stdout|version_info)\b)|\bos\.(?!(?:environ|getenv|linesep|sep)\b|path\.(?:basename|commonpath|commonprefix|dirname|expanduser|isabs|join|normcase|normpath|sep|split|splitext)\b)|\bfrom[ \t]+(?:os|sys)[ \t]+import\b|\b(?:os|sys)[ \t]+as\b/u;

const PYTHON_MODULE = /^\w+$/u;
const WHITE_SPACE = /\s/u;

const PYTHON: Language = {
  beside: (module) =>
    PYTHON_MODULE.test(module) ? [`${module}.py`, `${module}/__init__.py`] : [],
  inline: /^-[uBEsSI]*c$/u,
  loads: (text) => {
    const opens = PYTHON_OPENS.exec(text);
    if (opens) {
      return { unknown: opens[0] };
    }
    return {
      loads: [...text.matchAll(PYTHON_IMPORT)].flatMap(
        ([, from, names = ""]) =>
          from
            ? [from]
            : names
                .split(",")
                .map((name) => name.trim().split(WHITE_SPACE)[0] ?? "")
      ),
    };
  },
  modules: setOf(
    "__future__ abc base64 binascii bisect calendar collections collections.abc contextlib copy dataclasses datetime decimal difflib enum fnmatch functools hashlib heapq hmac html ipaddress itertools json math operator os os.path pprint random re secrets shlex signal statistics string struct sys textwrap time traceback types typing unicodedata urllib.parse zlib"
  ),
  options: /^-[uBEsSI]+$/u,
};

const SCRIPT_IMPORT =
  /\b(?:from|import)\s*["']([^"']+)["']|\brequire\s*\(\s*["']([^"']+)["']\s*\)/gu;
/** `fs`, loaded for {@link READS_INPUT} alone. */
const LOADS_FS =
  /(?:import\s+(?:(?:\*\s+as\s+)?fs|\{\s*readFileSync\s*\})\s+from\s*|(?:const|let|var)\s+(?:fs|\{\s*readFileSync\s*\})\s*=\s*require\s*\(\s*)["'](?:node:)?fs["']/gu;
/** Its reading of its standard input. */
const READS_INPUT =
  /\b(?:fs\.)?readFileSync\s*\(\s*(?:0|["']\/dev\/stdin["']|process\.stdin\.fd)\s*(?=[,)])/gu;
/** What opens a file, runs a program or loads a module with none imported, or reaches what does by another name. */
const SCRIPT_OPENS =
  /["'](?:node:)?fs["']|\bfs\s*[.[]|\breadFileSync\b|\bimport\s*\(|\brequire\b(?!\s*\(\s*["'])|\beval\b|\bFunction\b|\bfetch\b|\bWebSocket\b|\bWorker\b|\bDeno\b|\bBun\b(?!\.stdin\b)|\bglobalThis\b|\bimport\.meta\b(?!\.(?:dirname|filename|url)\b)|\bprocess\b(?!\.(?:argv|env|exit|exitCode|hrtime|nextTick|off|on|once|pid|platform|stderr|stdin|stdout|uptime|version|versions)\b)/u;

const SCRIPT_BESIDE = /^\.\.?\//u;

const SCRIPT: Language = {
  beside: (module) =>
    SCRIPT_BESIDE.test(module)
      ? ["", ".js", ".mjs", ".cjs", ".ts", ".mts", ".json"].map(
          (extension) => `${module}${extension}`
        )
      : [],
  inline: /^(?:-e|-p|--eval|--print)$/u,
  loads: (text) => {
    const rest = text.replace(LOADS_FS, "").replace(READS_INPUT, "");
    const opens = SCRIPT_OPENS.exec(rest);
    return opens
      ? { unknown: opens[0] }
      : {
          loads: [...rest.matchAll(SCRIPT_IMPORT)].map(
            ([, one, other]) => one ?? other ?? ""
          ),
        };
  },
  modules: new Set(
    [
      ...setOf(
        "assert buffer crypto events os path path/posix querystring readline string_decoder timers url util"
      ),
    ].flatMap((name) => [name, `node:${name}`])
  ),
  options: /^--(?:no-warnings|experimental-strip-types|disable-warning=\S+)$/u,
};

const PYTHON_NAME = /^python(?:3(?:\.\d+)?)?$/u;

/** The language the program `name` runs a script of, where it is one that is read. */
export const languageOf = (name: string): Language | undefined => {
  if (PYTHON_NAME.test(name)) {
    return PYTHON;
  }
  return name === "node" || name === "bun" ? SCRIPT : undefined;
};
