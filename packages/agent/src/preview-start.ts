/**
 * How a preview's command starts its dev toolchain, read before CawCo
 * starts that toolchain itself (preview-stamp.ts, the owner's decision on
 * ask_b841c028: "CawCo starts it"). The command is followed the way its
 * shell and package manager would run it, through each script it runs,
 * to the toolchain's own CLI with its own options: those options are what
 * CawCo starts the toolchain with (preview-host/plan.ts), so the person
 * gets what their own command gives.
 *
 * CawCo starts it only when that is all the command does. A command that
 * does more than run its toolchain (a shell operator, a `pre` or `post`
 * script, a runner that starts several processes, a script run in another
 * package, an option CawCo doesn't pass on) is run as written, and the
 * reason is said: started by CawCo, the rest would be lost.
 */
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import {
  previewStartWords,
  type Unstamped,
} from "@cawco/core/words/preview-start";
import { z } from "zod";
import type {
  AstroPlan,
  NuxtPlan,
  RsbuildPlan,
  VitePlan,
} from "./preview-host/plan";
import { projectPackageFrom } from "./stage-host/project-package";

/**
 * The Astro major whose `dev()` a stage and a preview start: Astro's
 * "Programmatic Astro API (experimental)", whose "API signature may change"
 * (docs.astro.build/en/reference/programmatic-reference/). Read again and
 * moved on with each Astro major.
 */
export const ASTRO_MAJOR = 7;
/** The Rsbuild major whose `createRsbuild` options (`config`, `loadEnv`, `restart`) a preview's start was read against (@rsbuild/core 2.3.10). */
const RSBUILD_MAJOR = 2;
/** How deep scripts that run one another are followed. Ours: a `dev` script that runs another script, and that one a third, is already rare. */
const SCRIPT_DEPTH = 8;

/** A command read as words, or why it can't be. */
type Read<T> = { ok: true; value: T } | { ok: false; why: Unstamped };
const refused = <T>(why: Unstamped): Read<T> => ({ ok: false, why });
const read = <T>(value: T): Read<T> => ({ ok: true, value });

/** The characters an unquoted word can't hold and stay a plain word, by what of the shell they are. */
const SHELL: [RegExp, string][] = [
  [/[|&;]/u, "command list"],
  [/[<>]/u, "redirect"],
  [/[()]/u, "subshell"],
  [/[$`]/u, "expansion"],
  [/[*?[]/u, "glob"],
  [/['"]/u, "unclosed quote"],
];

/**
 * One piece of a command line, at the scan's place: blanks (1), a
 * single-quoted text (2), a double-quoted text (3), a backslash's escape
 * (4), plain characters (5), or any other character, which is the shell's
 * own (6).
 */
const SEGMENT =
  /(\s+)|'([^']*)'|"((?:[^"\\]|\\[\s\S])*)"|\\([\s\S]?)|([^\s'"\\|&;<>()$`*?[]+)|([\s\S])/suy;
/** An expansion a double-quoted text holds: a `$` or a backtick no backslash escapes. */
const QUOTED_EXPANSION = /(?:^|[^\\])(?:\\\\)*[$`]/su;
/** The escapes a double-quoted text keeps the character of. */
const QUOTED_ESCAPE = /\\([$`"\\\n])/gsu;
/** A run of operator characters: `&&` and `>>` as one. */
const OPERATOR = /^[|&;<>]+/u;

/** What of the shell `char` is, unquoted. */
const shellOf = (char: string): string =>
  SHELL.find(([chars]) => chars.test(char))?.[1] ?? "syntax";

/** A double-quoted text's characters; null where it expands something. */
const quotedText = (body: string): string | null =>
  QUOTED_EXPANSION.test(body)
    ? null
    : body.replace(QUOTED_ESCAPE, (_, kept: string) =>
        kept === "\n" ? "" : kept
      );

/** One piece of a command line read: blanks between words, the end (a comment), text of a word, or what of the shell it is. */
type Piece =
  | { kind: "blank" }
  | { kind: "end" }
  | { kind: "text"; text: string }
  | { kind: "shell"; what: string };

/** The piece SEGMENT matched at `at` of `line` (its groups), where a word has `started` or not. */
function pieceOf(
  [, blank, single, double, escaped, plain, other]: string[],
  line: string,
  at: number,
  started: boolean
): Piece {
  if (blank !== undefined) {
    return { kind: "blank" };
  }
  if (other !== undefined) {
    const operator = line.slice(at).match(OPERATOR)?.[0] ?? other;
    return { kind: "shell", what: `${shellOf(other)} \`${operator}\`` };
  }
  if (plain !== undefined && !started && plain.startsWith("#")) {
    return { kind: "end" };
  }
  if (plain !== undefined && !started && plain.startsWith("~")) {
    return { kind: "shell", what: "home expansion" };
  }
  if (double !== undefined) {
    const text = quotedText(double);
    return text === null
      ? { kind: "shell", what: "expansion" }
      : { kind: "text", text };
  }
  return {
    kind: "text",
    text: single ?? plain ?? (escaped === "\n" ? "" : (escaped ?? "")),
  };
}

/**
 * `line` as the words a POSIX shell splits it into: unquoted, single- and
 * double-quoted text and backslash escapes. A line that uses more of the
 * shell than words (an operator, a redirect, an expansion, a glob, a
 * leading `~`) is refused with what it uses: only words are read exactly.
 */
function shellWords(line: string): Read<string[]> {
  const words: string[] = [];
  let word: string | null = null;
  SEGMENT.lastIndex = 0;
  while (SEGMENT.lastIndex < line.length) {
    const at = SEGMENT.lastIndex;
    const piece = pieceOf(SEGMENT.exec(line) ?? [], line, at, word !== null);
    if (piece.kind === "shell") {
      return refused(previewStartWords.shell(piece.what, line));
    }
    if (piece.kind === "end") {
      break;
    }
    if (piece.kind === "text") {
      word = (word ?? "") + piece.text;
    } else if (word !== null) {
      words.push(word);
      word = null;
    }
  }
  if (word !== null) {
    words.push(word);
  }
  return read(words);
}

/** A package's manifest, as far as its scripts and dependencies. */
const ManifestSchema = z.object({
  scripts: z.record(z.string(), z.string()).optional(),
  dependencies: z.record(z.string(), z.string()).optional(),
  devDependencies: z.record(z.string(), z.string()).optional(),
});
type Manifest = z.infer<typeof ManifestSchema>;

/** The nearest package.json at or above `dir`, and where it is; null where there is none. */
function manifestAt(
  dir: string
): { dir: string; file: string; manifest: Manifest } | null {
  for (let at = dir; ; at = dirname(at)) {
    const file = join(at, "package.json");
    if (existsSync(file)) {
      const parsed = ManifestSchema.safeParse(
        JSON.parse(readFileSync(file, "utf8"))
      );
      return parsed.success
        ? { dir: at, file, manifest: parsed.data }
        : { dir: at, file, manifest: {} };
    }
    if (dirname(at) === at) {
      return null;
    }
  }
}

/** The bin `name` a script run from `dir` finds: each `node_modules/.bin` from `dir` up, as a package manager puts them on a script's PATH. */
function binAt(dir: string, name: string): string | null {
  for (let at = dir; ; at = dirname(at)) {
    const file = join(at, "node_modules", ".bin", name);
    if (existsSync(file)) {
      return realpathSync(file);
    }
    if (dirname(at) === at) {
      return null;
    }
  }
}

/** One step of a command, as its shell and package manager run it. */
interface Run {
  /** Whether a `--bun` asked bun to run the toolchain's node scripts. */
  bun: boolean;
  /** Where it runs. */
  cwd: string;
  /** How many scripts deep it is. */
  depth: number;
  /** The variables a `NAME=value` or `cross-env` set for it. */
  env: Record<string, string>;
  words: string[];
}

/** The dev toolchain a command ends in, with its own arguments. */
interface Followed {
  args: string[];
  bin: string;
  /** The bin's file, absolute. */
  binFile: string;
  bun: boolean;
  cwd: string;
  env: Record<string, string>;
}

/** The toolchains CawCo starts, by their bins' names. */
const TOOLCHAIN_BINS: Record<string, Toolchain> = {
  vite: "vite",
  astro: "astro",
  nuxt: "nuxt",
  nuxi: "nuxt",
  rsbuild: "rsbuild",
};
export type Toolchain = "vite" | "astro" | "nuxt" | "rsbuild";

/** A package manager option that runs the script in another package, or several. */
const ELSEWHERE = new Set([
  "-C",
  "--prefix",
  "--dir",
  "--cwd",
  "-w",
  "--workspace",
  "--workspaces",
  "-ws",
  "-F",
  "--filter",
  "-r",
  "--recursive",
  "--parallel",
  "--workspace-root",
]);

const ENV_ASSIGNMENT = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/su;
/** A bin named by its path in the package's own `.bin`. */
const LOCAL_BIN = /^(?:\.\/)?node_modules\/\.bin\/([^/]+)$/u;
/** A bin runner's option that runs a bin of another package than the project's. */
const OTHER_PACKAGE = /^(?:-p|--package|-c|--call)(?:=|$)/u;

/** A step's words past `from`, a leading `--` dropped: the arguments a package manager hands the script or bin. */
const passed = (words: string[], from: number): string[] => {
  const rest = words.slice(from);
  return rest[0] === "--" ? rest.slice(1) : rest;
};

/** `words` with a package manager's own options before its first word that isn't one; refused at one that runs it elsewhere. */
function managerOptions(
  words: string[],
  command: string,
  run: Run
): Read<{ at: number; bun: boolean }> {
  let { bun } = run;
  let at = 1;
  for (; at < words.length; at += 1) {
    const word = words[at] ?? "";
    if (!word.startsWith("-") || word === "--") {
      break;
    }
    const name = word.split("=")[0] ?? word;
    if (ELSEWHERE.has(name)) {
      return refused(previewStartWords.elsewhere(`\`${name}\``, command));
    }
    if (word === "--bun") {
      bun = true;
    }
  }
  return read({ at, bun });
}

/**
 * A script `name` of the package at or above `run`'s cwd, run with `args`:
 * its text read as the step it runs. Refused where the package has no such
 * script, and where the run also runs its `pre` or `post` script, which
 * npm, Yarn 1 and bun do and pnpm does where its project says so: CawCo
 * reads the package's scripts, not its manager's settings.
 */
function scriptRun(run: Run, name: string, args: string[]): Read<Run> {
  if (run.depth >= SCRIPT_DEPTH) {
    return refused(previewStartWords.tooDeep(SCRIPT_DEPTH));
  }
  const found = manifestAt(run.cwd);
  if (!found) {
    return refused(previewStartWords.noScript(name, "No package.json"));
  }
  const scripts = found.manifest.scripts ?? {};
  const body = scripts[name];
  if (body === undefined) {
    return refused(
      previewStartWords.noScript(
        name,
        relative(run.cwd, found.file) || "its package.json"
      )
    );
  }
  const others = [`pre${name}`, `post${name}`].filter(
    (other) => scripts[other] !== undefined
  );
  if (others.length > 0) {
    return refused(
      previewStartWords.lifecycle(
        name,
        others
          .map((other) => `\`${other}\` (\`${scripts[other]}\`)`)
          .join(" and ")
      )
    );
  }
  const words = shellWords(body);
  if (!words.ok) {
    return words;
  }
  return read({
    ...run,
    cwd: found.dir,
    depth: run.depth + 1,
    words: [...words.value, ...args],
  });
}

/** Whether the package at or above `cwd` has a script `name`. */
const hasScript = (cwd: string, name: string): boolean =>
  manifestAt(cwd)?.manifest.scripts?.[name] !== undefined;

/** A bin run by `name` with `args`: the toolchain it is, or refused. */
function binRun(run: Run, name: string, args: string[]): Read<Followed> {
  if (!(name in TOOLCHAIN_BINS)) {
    return refused(previewStartWords.notToolchain(name));
  }
  const binFile = name.includes("/")
    ? resolve(run.cwd, name)
    : binAt(run.cwd, name);
  if (!(binFile && existsSync(binFile))) {
    return refused(previewStartWords.notInstalled(name, run.cwd));
  }
  return read({
    bin: name,
    binFile: realpathSync(binFile),
    args,
    bun: run.bun,
    cwd: run.cwd,
    env: run.env,
  });
}

/** The step after `run`, or the toolchain it ends in. */
type Next = Read<{ run: Run } | { followed: Followed }>;
const step = (run: Read<Run>): Next =>
  run.ok ? read({ run: run.value }) : run;
const ends = (followed: Read<Followed>): Next =>
  followed.ok ? read({ followed: followed.value }) : followed;

/** A word a package manager runs: a script of that name where the package has one, else a bin. */
const scriptOrBin = (run: Run, name: string, args: string[]): Next =>
  hasScript(run.cwd, name)
    ? step(scriptRun(run, name, args))
    : ends(binRun(run, name, args));

/** One step of `run` as its package manager or shell runs it. */
function stepOf(run: Run, command: string): Next {
  const [head, ...rest] = run.words;
  if (head === undefined) {
    return refused(previewStartWords.empty);
  }
  const assigned = ENV_ASSIGNMENT.exec(head);
  if (assigned) {
    return read({
      run: {
        ...run,
        env: { ...run.env, [assigned[1] ?? ""]: assigned[2] ?? "" },
        words: rest,
      },
    });
  }
  if (head === "cross-env") {
    return read({ run: { ...run, words: rest } });
  }
  const bin = head.match(LOCAL_BIN)?.[1];
  if (bin) {
    return ends(binRun(run, bin, rest));
  }
  switch (head) {
    case "npm":
      return npmStep(run, command);
    case "pnpm":
    case "yarn":
      return managerStep(run, command, head);
    case "bun":
      return bunStep(run, command);
    case "npx":
    case "pnpx":
    case "bunx":
      return execStep(run, command, 1);
    default:
      return ends(binRun(run, head, rest));
  }
}

/** `npm run <script>`, `npm start`, `npm exec <bin>`: npm passes the script only what follows `--`. */
function npmStep(run: Run, command: string): Next {
  const options = managerOptions(run.words, command, run);
  if (!options.ok) {
    return options;
  }
  const { at } = options.value;
  const sub = run.words[at];
  const rest = run.words.slice(at + 1);
  const dash = rest.indexOf("--");
  const args = dash === -1 ? [] : rest.slice(dash + 1);
  const own = dash === -1 ? rest : rest.slice(0, dash);
  for (const word of own) {
    const name = word.split("=")[0] ?? word;
    if (ELSEWHERE.has(name)) {
      return refused(previewStartWords.elsewhere(`\`${name}\``, command));
    }
  }
  if (sub === "start") {
    return step(scriptRun(run, "start", args));
  }
  if (sub === "run" || sub === "run-script" || sub === "rum" || sub === "urn") {
    const script = own.find((word) => !word.startsWith("-"));
    return script === undefined
      ? refused(previewStartWords.notDev(command))
      : step(scriptRun(run, script, args));
  }
  if (sub === "exec" || sub === "x") {
    return execStep({ ...run, words: run.words.slice(at) }, command, 1);
  }
  return refused(previewStartWords.notToolchain(`npm ${sub ?? ""}`.trim()));
}

/** `pnpm` and `yarn`: `run <script>`, `exec <bin>`, `start`, or `<name>`, a script of that name else a bin; the rest goes to it. */
function managerStep(run: Run, command: string, manager: string): Next {
  const options = managerOptions(run.words, command, run);
  if (!options.ok) {
    return options;
  }
  const { at } = options.value;
  const sub = run.words[at];
  if (sub === undefined) {
    return refused(previewStartWords.notDev(command));
  }
  if (sub === "workspace" || sub === "workspaces") {
    return refused(previewStartWords.elsewhere(`\`${sub}\``, command));
  }
  if (sub === "dlx") {
    return refused(previewStartWords.notToolchain(`${manager} dlx`));
  }
  if (sub === "exec") {
    return execStep({ ...run, words: run.words.slice(at) }, command, 1);
  }
  if (sub === "run" || sub === "run-script") {
    const script = run.words[at + 1];
    return script === undefined
      ? refused(previewStartWords.notDev(command))
      : step(scriptRun(run, script, passed(run.words, at + 2)));
  }
  return scriptOrBin(run, sub, passed(run.words, at + 1));
}

/** `bun run <script|bin>`, `bun x <bin>`, `bun <script|bin>`; `--bun` has bun run the toolchain. */
function bunStep(run: Run, command: string): Next {
  const options = managerOptions(run.words, command, run);
  if (!options.ok) {
    return options;
  }
  const { at, bun } = options.value;
  const withBun = { ...run, bun };
  const sub = run.words[at];
  if (sub === undefined) {
    return refused(previewStartWords.notDev(command));
  }
  if (sub === "x") {
    return execStep({ ...withBun, words: run.words.slice(at) }, command, 1);
  }
  if (sub === "run") {
    const inner = managerOptions(run.words.slice(at), command, withBun);
    if (!inner.ok) {
      return inner;
    }
    const name = run.words[at + inner.value.at];
    return name === undefined
      ? refused(previewStartWords.notDev(command))
      : scriptOrBin(
          { ...withBun, bun: inner.value.bun },
          name,
          passed(run.words, at + inner.value.at + 1)
        );
  }
  return scriptOrBin(withBun, sub, passed(run.words, at + 1));
}

/** A bin runner (`npx`, `bunx`, `pnpm exec`, `npm exec`): its options, then the bin and its arguments. */
function execStep(run: Run, command: string, from: number): Next {
  let { bun } = run;
  let at = from;
  for (; at < run.words.length; at += 1) {
    const word = run.words[at] ?? "";
    if (word === "--") {
      at += 1;
      break;
    }
    if (!word.startsWith("-")) {
      break;
    }
    if (OTHER_PACKAGE.test(word)) {
      return refused(
        previewStartWords.elsewhere(`\`${word.split("=")[0]}\``, command)
      );
    }
    if (word === "--bun") {
      bun = true;
    }
  }
  const name = run.words[at];
  return name === undefined
    ? refused(previewStartWords.notDev(command))
    : ends(binRun({ ...run, bun }, name, run.words.slice(at + 1)));
}

/**
 * `command`, run in `cwd`, followed to the dev toolchain it ends in, with
 * the arguments and environment it would get; refused with why where it
 * does more, or other, than run one.
 */
export function followCommand(command: string, cwd: string): Read<Followed> {
  const words = shellWords(command);
  if (!words.ok) {
    return words;
  }
  // Each step takes a word, or enters a script, which counts to SCRIPT_DEPTH: it ends.
  let run: Run = { words: words.value, cwd, env: {}, bun: false, depth: 0 };
  for (;;) {
    const next = stepOf(run, command);
    if (!next.ok) {
      return next;
    }
    if ("followed" in next.value) {
      return read(next.value.followed);
    }
    ({ run } = next.value);
  }
}

// ── The toolchains' own options ──────────────────────────────────────────

/**
 * How a toolchain's CLI reads one option of its dev command: what it
 * takes, and the key its value is kept under; none for CawCo's own (the
 * preview's port and host, and no browser opened), whose value is read and
 * dropped.
 */
interface Option {
  key: string | null;
  /**
   * `value`: `--mode x` or `--mode=x`; `values`: a value each time, a list;
   * `flag`: on or off (`--force`, `--no-force`, `--force=false`, `--force
   * false`); `maybe`: a value where the next word is no option, else on
   * (`--host`, `--host 0.0.0.0`).
   */
  takes: "value" | "values" | "flag" | "maybe";
}
const keyed = (key: string, takes: Option["takes"]): Option => ({ key, takes });
const ours = (takes: Option["takes"]): Option => ({ key: null, takes });

/** What a command's options set, by key, and its positional words. */
interface Options {
  positionals: string[];
  values: Record<string, string | boolean | string[]>;
}

const KEBAB = /-([a-z])/gu;
/** An option word's value written into it: `--port=3000`. */
const INLINE_VALUE = /[=](.*)/su;
/** An option word's leading dashes. */
const DASHES = /^--?/u;
/** A negated option's `no-`. */
const NEGATED = /^no-/u;

/** `kebab-case` as `camelCase`, as CAC and yargs-parser read an option either way. */
const camel = (name: string): string =>
  name.replace(KEBAB, (_, letter: string) => letter.toUpperCase());

/** An option word (`--name`, `--name=value`, `--no-name`, `-n`) as `spec` names it: its option, its inline value, whether it is negated; null where the spec names none. */
function optionOf(
  word: string,
  spec: Record<string, Option>
): { inline: string | undefined; negated: boolean; option: Option } | null {
  const long = word.startsWith("--");
  const [raw = "", inline] = word.slice(long ? 2 : 1).split(INLINE_VALUE);
  const named = spec[long ? camel(raw) : raw];
  if (named) {
    return { option: named, inline, negated: false };
  }
  const negated =
    long && raw.startsWith("no-") ? spec[camel(raw.slice(3))] : undefined;
  return negated?.takes === "flag"
    ? { option: negated, inline, negated: true }
    : null;
}

/** Whether `option` takes the next word, `next`, as its value: a value always; an optional value where it is no option; on or off where it says so, as CAC and yargs-parser read `--force false`. */
const takesNext = (option: Option, next: string | undefined): boolean => {
  if (next === undefined) {
    return false;
  }
  switch (option.takes) {
    case "value":
    case "values":
      return true;
    case "maybe":
      return !next.startsWith("-");
    case "flag":
      return next === "true" || next === "false";
  }
};

/** `values` with `option` set from `value`; false where it takes a value and has none. */
function setOption(
  values: Options["values"],
  { key, takes }: Option,
  value: string | undefined,
  negated: boolean
): boolean {
  if ((takes === "value" || takes === "values") && value === undefined) {
    return false;
  }
  if (key === null) {
    return true;
  }
  const before = values[key];
  if (takes === "values") {
    values[key] = [...(Array.isArray(before) ? before : []), value ?? ""];
  } else if (takes === "flag") {
    values[key] = !negated && value !== "false";
  } else {
    values[key] = value ?? true;
  }
  return true;
}

/** The option at `args[at]` set into `values` by `spec`: how many words past it it took; null where `spec` names none, or it takes a value and has none. */
function optionAt(
  args: string[],
  at: number,
  spec: Record<string, Option>,
  values: Options["values"]
): number | null {
  const found = optionOf(args[at] ?? "", spec);
  if (!found) {
    return null;
  }
  const next = args[at + 1];
  const taken = found.inline === undefined && takesNext(found.option, next);
  const value = found.inline ?? (taken ? next : undefined);
  return setOption(values, found.option, value, found.negated)
    ? Number(taken)
    : null;
}

/**
 * `args` read by `spec` (each option's name, long without its dashes, or
 * its one-letter alias): refused at an option the spec doesn't name, which
 * CawCo would not pass on. After `--`, the CLI reads no option, and CawCo
 * passes nothing on either.
 */
function optionsOf(
  args: string[],
  spec: Record<string, Option>,
  toolchain: string
): Read<Options> {
  const values: Options["values"] = {};
  const positionals: string[] = [];
  for (let at = 0; at < args.length; at += 1) {
    const word = args[at] ?? "";
    if (word === "--") {
      return at + 1 < args.length
        ? refused(previewStartWords.option(toolchain, args.slice(at).join(" ")))
        : read({ values, positionals });
    }
    if (!word.startsWith("-") || word === "-") {
      positionals.push(word);
      continue;
    }
    const taken = optionAt(args, at, spec, values);
    if (taken === null) {
      return refused(
        previewStartWords.option(toolchain, word.split("=")[0] ?? word)
      );
    }
    at += taken;
  }
  return read({ values, positionals });
}

/** The value at `key` as a string; undefined where it isn't one. */
const text = (options: Options, key: string): string | undefined => {
  const value = options.values[key];
  return typeof value === "string" ? value : undefined;
};
/** The value at `key` as on or off; undefined where it isn't set. */
const flag = (options: Options, key: string): boolean | undefined => {
  const value = options.values[key];
  return typeof value === "boolean" ? value : undefined;
};

/** Vite's own options for `vite [root]` (vite 8.4 dist/node/cli.js), each as it reaches `createServer`. */
const VITE_OPTIONS: Record<string, Option> = {
  c: keyed("configFile", "value"),
  config: keyed("configFile", "value"),
  base: keyed("base", "value"),
  l: keyed("logLevel", "value"),
  logLevel: keyed("logLevel", "value"),
  clearScreen: keyed("clearScreen", "flag"),
  configLoader: keyed("configLoader", "value"),
  m: keyed("mode", "value"),
  mode: keyed("mode", "value"),
  cors: keyed("cors", "flag"),
  force: keyed("force", "flag"),
  experimentalBundle: keyed("bundledDev", "flag"),
  // The CLI's own lock on the project: a CawCo preview holds none.
  bypassLock: ours("flag"),
  host: ours("maybe"),
  port: ours("value"),
  open: ours("maybe"),
  strictPort: ours("flag"),
};

/** `vite`, `vite dev`, `vite serve` with `args`, as `createServer` takes them. */
function vitePlan(args: string[]): Read<VitePlan> {
  const [first] = args;
  const own = first === "dev" || first === "serve" ? args.slice(1) : args;
  if (
    first &&
    !first.startsWith("-") &&
    !(first === "dev" || first === "serve") &&
    ["build", "preview", "optimize"].includes(first)
  ) {
    return refused(previewStartWords.notDev(`vite ${first}`));
  }
  const options = optionsOf(own, VITE_OPTIONS, "Vite");
  if (!options.ok) {
    return options;
  }
  const [root, extra] = options.value.positionals;
  if (extra !== undefined) {
    return refused(previewStartWords.argument("Vite", extra));
  }
  const o = options.value;
  return read({
    toolchain: "vite",
    root,
    base: text(o, "base"),
    mode: text(o, "mode"),
    configFile: text(o, "configFile"),
    configLoader: text(o, "configLoader"),
    logLevel: text(o, "logLevel"),
    clearScreen: flag(o, "clearScreen"),
    cors: flag(o, "cors"),
    force: flag(o, "force"),
    bundledDev: flag(o, "bundledDev"),
  });
}

/** Astro's own options for `astro dev` (astro 7.5 dist/cli/flags.js `flagsToAstroInlineConfig`, dist/cli/dev). */
const ASTRO_OPTIONS: Record<string, Option> = {
  root: keyed("root", "value"),
  config: keyed("configFile", "value"),
  mode: keyed("mode", "value"),
  site: keyed("site", "value"),
  base: keyed("base", "value"),
  force: keyed("force", "flag"),
  verbose: keyed("verbose", "flag"),
  silent: keyed("silent", "flag"),
  allowedHosts: keyed("allowedHosts", "maybe"),
  // The CLI's own: its lock file, its background server and its log's form.
  ignoreLock: ours("flag"),
  background: ours("flag"),
  json: ours("flag"),
  host: ours("maybe"),
  port: ours("value"),
  open: ours("maybe"),
};

/** Astro's log level, as its CLI makes it of `--verbose` and `--silent`. */
const astroLogLevel = (o: Options): AstroPlan["logLevel"] => {
  if (flag(o, "verbose")) {
    return "debug";
  }
  return flag(o, "silent") ? "silent" : undefined;
};

/** `astro dev` with `args`, as `dev()` takes them. */
function astroPlan(args: string[]): Read<AstroPlan> {
  if (args[0] !== "dev") {
    return refused(
      previewStartWords.notDev(["astro", ...args.slice(0, 1)].join(" "))
    );
  }
  const options = optionsOf(args.slice(1), ASTRO_OPTIONS, "Astro");
  if (!options.ok) {
    return options;
  }
  const o = options.value;
  const [extra] = o.positionals;
  if (extra !== undefined) {
    return refused(previewStartWords.argument("Astro", extra));
  }
  const hosts = o.values.allowedHosts;
  return read({
    toolchain: "astro",
    root: text(o, "root"),
    configFile: text(o, "configFile"),
    mode: text(o, "mode"),
    site: text(o, "site"),
    base: text(o, "base"),
    force: flag(o, "force"),
    logLevel: astroLogLevel(o),
    allowedHosts:
      typeof hosts === "string"
        ? hosts.split(",")
        : hosts === true || undefined,
  });
}

/** Rsbuild's own options for `rsbuild [dev]` (@rsbuild/core 2.3 dist `setupCommands`). */
const RSBUILD_OPTIONS: Record<string, Option> = {
  base: keyed("base", "value"),
  c: keyed("config", "value"),
  config: keyed("config", "value"),
  configLoader: keyed("configLoader", "value"),
  distPath: keyed("distPath", "value"),
  sourceMap: keyed("sourceMap", "flag"),
  envDir: keyed("envDir", "value"),
  envMode: keyed("envMode", "value"),
  environment: keyed("environment", "values"),
  logLevel: keyed("logLevel", "value"),
  m: keyed("mode", "value"),
  mode: keyed("mode", "value"),
  r: keyed("root", "value"),
  root: keyed("root", "value"),
  env: keyed("env", "flag"),
  o: ours("maybe"),
  open: ours("maybe"),
  port: ours("value"),
  strictPort: ours("flag"),
  host: ours("maybe"),
};

/** `rsbuild`, `rsbuild dev` with `args`, as `rsbuild dev` makes its instance. */
function rsbuildPlan(args: string[]): Read<RsbuildPlan> {
  const [first] = args;
  if (first && !first.startsWith("-") && first !== "dev") {
    return refused(previewStartWords.notDev(`rsbuild ${first}`));
  }
  const options = optionsOf(
    first === "dev" ? args.slice(1) : args,
    RSBUILD_OPTIONS,
    "Rsbuild"
  );
  if (!options.ok) {
    return options;
  }
  const o = options.value;
  const [extra] = o.positionals;
  if (extra !== undefined) {
    return refused(previewStartWords.argument("Rsbuild", extra));
  }
  const { environment } = o.values;
  return read({
    toolchain: "rsbuild",
    base: text(o, "base"),
    config: text(o, "config"),
    configLoader: text(o, "configLoader"),
    distPath: text(o, "distPath"),
    sourceMap: flag(o, "sourceMap"),
    envDir: text(o, "envDir"),
    envMode: text(o, "envMode"),
    environment: (Array.isArray(environment) ? environment : []).flatMap(
      (one) => one.split(",")
    ),
    logLevel: text(o, "logLevel"),
    mode: text(o, "mode"),
    root: text(o, "root"),
    env: flag(o, "env") !== false,
  });
}

/** Nuxt's own `nuxt dev` options that are CawCo's on a preview: its port and host, and whatever opens or shares it beyond the machine (@nuxt/cli 4.1 dist dev). */
const NUXT_OURS: Record<string, "value" | "flag"> = {
  p: "value",
  port: "value",
  h: "value",
  host: "value",
  public: "flag",
  o: "flag",
  open: "flag",
  "open.url": "value",
  clipboard: "flag",
  qr: "flag",
  tunnel: "flag",
  strictPort: "flag",
};

/** `nuxt dev` with `args`: every argument passed on to Nuxt's own CLI but the ones that are CawCo's. */
function nuxtPlan(args: string[], bin: string): Read<NuxtPlan> {
  if (args[0] !== "dev") {
    return refused(
      previewStartWords.notDev(["nuxt", ...args.slice(0, 1)].join(" "))
    );
  }
  const kept: string[] = [];
  for (let at = 1; at < args.length; at += 1) {
    const word = args[at] ?? "";
    const [raw = "", inline] = word.replace(DASHES, "").split(INLINE_VALUE);
    const name = word.startsWith("-") ? camel(raw.replace(NEGATED, "")) : "";
    const own = NUXT_OURS[name];
    if (!own) {
      kept.push(word);
      continue;
    }
    if (own === "value" && inline === undefined) {
      at += 1;
    }
  }
  return read({ toolchain: "nuxt", bin, args: kept });
}

/** What a CawCo-started preview starts, read from the command's toolchain and its arguments. */
type ToolchainPlan = VitePlan | AstroPlan | RsbuildPlan | NuxtPlan;

/** The toolchain's own names, as a person reads them. */
export const TOOLCHAIN_NAMES: Record<Toolchain, string> = {
  vite: "Vite",
  astro: "Astro",
  nuxt: "Nuxt",
  rsbuild: "Rsbuild",
};

/** The major of package `name` the project at `cwd` has installed. */
const installedMajor = (
  cwd: string,
  name: string
): { major: number; version: string } => {
  const { version } = projectPackageFrom(cwd, name);
  return { major: Number.parseInt(version, 10), version };
};

/** The toolchain `followed` ends in, read into what CawCo starts it with; refused with why where CawCo can't start it as its command would. */
export function toolchainPlan(followed: Followed): Read<ToolchainPlan> {
  const toolchain = TOOLCHAIN_BINS[followed.bin];
  switch (toolchain) {
    case "vite":
      return vitePlan(followed.args);
    case "astro": {
      const { major, version } = installedMajor(followed.cwd, "astro");
      return major === ASTRO_MAJOR
        ? astroPlan(followed.args)
        : refused(
            previewStartWords.version("Astro", `Astro ${ASTRO_MAJOR}`, version)
          );
    }
    case "rsbuild": {
      const { major, version } = installedMajor(followed.cwd, "@rsbuild/core");
      return major === RSBUILD_MAJOR
        ? rsbuildPlan(followed.args)
        : refused(
            previewStartWords.version(
              "Rsbuild",
              `Rsbuild ${RSBUILD_MAJOR}`,
              version
            )
          );
    }
    case "nuxt":
      return nuxtPlan(followed.args, followed.binFile);
    default:
      return refused(previewStartWords.notToolchain(followed.bin));
  }
}

/** Whether the package at or above `cwd` names `name` among its dependencies. */
export const dependsOn = (cwd: string, name: string): boolean => {
  const manifest = manifestAt(cwd)?.manifest;
  return Boolean(
    manifest?.dependencies?.[name] ?? manifest?.devDependencies?.[name]
  );
};
