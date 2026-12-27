/**
 * Whether a repository's hook runs from a copy of its default branch exactly
 * as that branch has it: every script it runs is one of the branch's, every
 * file it reads is one kept with the project's Claude Code settings ({@link
 * HOOKS_OWN}), and it neither reads nor writes the project's folder, whose
 * files are the workspace's own. A hook that reads the project's
 * `package.json` asks what the workspace has made of it, which no copy says.
 *
 * It is told by reading the hook, before anything of it runs: its command
 * line and each shell script it runs as command-line.ts reads one, and each
 * Python and JavaScript one for what it loads (hook-programs.ts). What that
 * reading doesn't know fails it ({@link NotCopied}): a program it has no
 * entry for, a file named only as the hook runs, a script it can't read.
 *
 * The hook runs in the copy's folder (claude-repository-hooks.ts), so a path
 * with no `/` ahead is the copy's. `CLAUDE_PROJECT_DIR` still names the
 * project's folder, as every path in the event it is handed does: what it
 * says of a file's name is as true as ever, and only opening one fails it.
 * Where the hook's own command names one of the branch's files through that
 * variable, the word names the copy's in its place ({@link inCopy}).
 */
import { posix } from "node:path";
import { projectClaudeRelative } from "@cawco/core/claude-dirs";
import { shellQuote } from "@cawco/core/shell-quote";
import { unhandled } from "@cawco/core/unhandled";
import type { NotCopiedWhy } from "@cawco/core/words/session-rules";
import { Effect, Schema } from "effect";
import {
  forEachChild,
  parse,
  type SyntaxNode,
  type WordPart,
  type Word as Written,
} from "unbash";
import { type Entry, LINK } from "../default-branch";
import { lineRead } from "./command-line";
import { isText, type Ran, shown, textOf, type Word } from "./command-words";
import {
  HANDS_ON,
  HOOK_PROGRAMS,
  type HookProgram,
  type Language,
  languageOf,
  READ_SHELLS,
  SETS_LOADING,
  SYSTEM_PROGRAM,
} from "./hook-programs";

/** Why a hook doesn't run from the copy, and the part of it that says so. */
export class NotCopied extends Schema.TaggedError<NotCopied>()("NotCopied", {
  name: Schema.String,
  why: Schema.Literals(["opens", "rewrites", "runs", "unread"]),
}) {}

/** The files a project's folder has on its repository's default branch, by path from that folder. */
export interface BranchFiles {
  readonly entries: ReadonlyMap<string, Entry>;
  /** The text of the one at `path`. */
  readonly text: (path: string) => Effect.Effect<string>;
}

type Reached<T = void> = Effect.Effect<T, NotCopied>;

/** Where a project keeps what its hooks read, beside the settings that declare them. */
const HOOKS_OWN = projectClaudeRelative("");

/** What stands for the project's folder while a hook is read. */
const PROJECT = "/cawco-project";
const PROJECT_VARIABLE = "CLAUDE_PROJECT_DIR";
/** `${NAME}`, or with a word for when it is not set. */
const PLAIN_EXPANSION = /^\$\{\w+(?::?-[^}]*)?\}$/u;
const TOP_LEVEL =
  /^\$\(\s*git rev-parse --show-toplevel\s*(?:2>\s*\/dev\/null\s*)?\)$/u;

/** The line ahead of each text that is read, for what the variable says in it. */
const SAYS_PROJECT = `${PROJECT_VARIABLE}=${PROJECT}\n`;

/** That `name`, or the first line of it, is `why`. */
const fails = (why: NotCopiedWhy, name: string) => {
  const [line = ""] = name.replace(SAYS_PROJECT, "").trim().split("\n");
  return Effect.fail(
    new NotCopied({
      name: line.replaceAll(PROJECT, `$${PROJECT_VARIABLE}`),
      why,
    })
  );
};

// ------------------------------------------------------- the hook's own line

/** What a part of a word says, with {@link PROJECT} for the project's folder; undefined for one said only as it runs. */
const partText = (part: WordPart): string | undefined => {
  switch (part.type) {
    case "Literal":
    case "SingleQuoted":
      return part.value;
    case "DoubleQuoted":
      return partsText(part.parts);
    case "SimpleExpansion":
      return part.text === `$${PROJECT_VARIABLE}` ? PROJECT : undefined;
    case "ParameterExpansion":
      return part.parameter === PROJECT_VARIABLE &&
        !(part.prefix || part.index) &&
        PLAIN_EXPANSION.test(part.text)
        ? PROJECT
        : undefined;
    case "CommandExpansion":
      return TOP_LEVEL.test(part.text) ? PROJECT : undefined;
    case "AnsiCQuoted":
    case "ArithmeticExpansion":
    case "BraceExpansion":
    case "ExtendedGlob":
    case "Glob":
    case "LocaleString":
    case "ProcessSubstitution":
      return;
    default:
      return unhandled("part", part);
  }
};

const partsText = (parts: readonly WordPart[]): string | undefined => {
  const texts = parts.map(partText);
  return texts.includes(undefined) ? undefined : texts.join("");
};

/** `line` with each word that names one of the branch's `entries` through the project's folder naming the copy's, and each `cd` into that folder one into the copy. */
const inCopy = (line: string, { entries }: BranchFiles): string => {
  const put: { readonly at: Written; readonly text: string }[] = [];
  const look = (node: SyntaxNode): void => {
    if (node.type === "Word") {
      const said = node.parts ? partsText(node.parts) : undefined;
      const path = said?.startsWith(`${PROJECT}/`)
        ? posix.normalize(said.slice(PROJECT.length + 1))
        : undefined;
      if (path !== undefined && entries.has(path)) {
        put.push({ at: node, text: shellQuote(`./${path}`) });
        return;
      }
    }
    if (node.type === "Command" && node.name?.value === "cd") {
      const [to, ...more] = node.args;
      if (
        to?.type === "Word" &&
        more.length === 0 &&
        to.parts &&
        partsText(to.parts) === PROJECT
      ) {
        put.push({ at: to, text: "." });
        return;
      }
    }
    forEachChild(node, look);
  };
  look(parse(line));
  let placed = line;
  for (const { at, text } of put.toSorted((a, b) => b.at.pos - a.at.pos)) {
    placed = `${placed.slice(0, at.pos)}${text}${placed.slice(at.end)}`;
  }
  return placed;
};

// ------------------------------------------------------------ what it reads

const PLAIN_PATH = /^[\w./-]+$/u;
/** A script's first line: the program that runs it, and the first word it is given, `env`'s program. */
const FIRST_LINE =
  /^#!\s*(?:\S*\/)?([^/\s]+)(?:[ \t]+(?:-S[ \t]+)?([^\s-]\S*))?/u;
/** Where it runs and where it ran before: in the copy, no longer the session's folder. */
const RUNS_AT = /\$\{?(?:OLD)?PWD\b/u;
/** A hook's change of the call it judges, which no workspace session takes (fleet-hook-guard.ts). */
const REWRITES = /updatedInput/u;
/** `[`'s own tests of a file: its `-a` is most often "and". */
const FILE_TEST = /^-[bcdefghkprsuwxGLNOS]$/u;
const FILE_TESTS: ReadonlySet<string> = new Set(["-ef", "-nt", "-ot"]);
/** What reads a script into the shell itself. */
const READS_IN: ReadonlySet<string> = new Set([".", "source"]);
/** `-c`, alone or with options that say nothing of what the shell reads as it starts. */
const RUNS_TEXT = /^-[a-hj-km-z]*c$/u;
/** `-o`, whose next word is an option's name. */
const NAMES_OPTION = /^[-+][a-z]*o$/u;
/** A shell's options that say nothing of what it runs. */
const SHELL_SAYS = /^[-+][abefhkmnuvxBCEHPT]+$/u;

/** A shell script's words for its own folder, as it is run (`$0`) or read into another (`BASH_SOURCE` alone tells it there). */
const ownFolder = (text: string, path: string, isSourced: boolean): string => {
  const folder = `./${posix.dirname(path)}`;
  if (!PLAIN_PATH.test(folder)) {
    return text;
  }
  const self = String.raw`"?(?:${isSourced ? "" : String.raw`\$0|\$\{0\}|`}\$\{BASH_SOURCE(?:\[0\])?\}|\$BASH_SOURCE)"?`;
  const named = String.raw`\$\(\s*dirname\s+(?:--\s+)?${self}\s*\)`;
  const quiet = String.raw`(?:\s*(?:&>|>)\s*\/dev\/null(?:\s*2>&1)?)?`;
  return text
    .replace(
      new RegExp(
        String.raw`\$\(\s*cd\s+(?:--\s+)?"?${named}"?${quiet}\s*&&\s*pwd(?:\s+-P)?\s*\)`,
        "gu"
      ),
      folder
    )
    .replace(new RegExp(named, "gu"), folder);
};

/** The words a program is handed, by what they are to it. */
interface Handed {
  readonly files: readonly Word[];
  readonly options: readonly Word[];
  /** Its own text. */
  readonly texts: readonly Word[];
}

/** One option's letters. */
const LETTERS = /^-\w+$/u;

/** How many words after the option `text` of `program` are its own, and whether one is the program's text. */
const optionOf = (
  { says = "", takes = "", takesLong }: HookProgram,
  text: string
): { readonly isText: boolean; readonly words: number } => {
  const last = LETTERS.test(text) ? (text.at(-1) ?? "") : "";
  if (last && says.includes(last)) {
    return { isText: true, words: 1 };
  }
  return {
    isText: false,
    words: last && takes.includes(last) ? 1 : (takesLong?.[text] ?? 0),
  };
};

/** What `word` starts with, as far as the line says. */
const startOf = ([start]: Word): string =>
  start !== undefined && isText(start) ? start : "";

/** `args` as `program` takes them. */
const handedTo = (program: HookProgram, args: readonly Word[]): Handed => {
  const files: Word[] = [];
  const options: Word[] = [];
  const texts: Word[] = [];
  const end = args.findIndex((arg) => textOf(arg) === "--");
  const says = [...(program.says ?? "")];
  let leading = program.leading ?? 0;
  for (let at = 0; at < args.length; at += 1) {
    const arg = args[at] ?? [];
    const text = startOf(arg);
    if (text.startsWith("-") && text !== "-" && (end < 0 || at <= end)) {
      const option = optionOf(program, text);
      options.push(arg);
      // Its text may be in the option's own word (`-e's/a/b/'`).
      if (says.some((letter) => text.includes(letter))) {
        texts.push(arg, ...(option.isText ? [args[at + 1] ?? []] : []));
        leading = 0;
      }
      at += option.words;
    } else {
      (leading > 0 ? texts : files).push(arg);
      leading -= 1;
    }
  }
  return { files, options, texts };
};

/** One hook's reading. */
class Reach {
  /** The branch's files it runs or reads. */
  readonly files = new Set<string>();
  readonly #branch: BranchFiles;
  /** The functions of each shell script read, by its path. */
  readonly #read = new Map<string, ReadonlySet<string>>();

  constructor(branch: BranchFiles) {
    this.#branch = branch;
  }

  /** A shell text, in the copy's folder: the functions it defines. */
  readonly shell: (text: string) => Reached<ReadonlySet<string>> =
    Effect.fnUntraced({ self: this }, function* (text: string) {
      if (REWRITES.test(text)) {
        return yield* fails("rewrites", text);
      }
      const by = SETS_LOADING.exec(text) ?? RUNS_AT.exec(text);
      if (by) {
        return yield* fails("opens", by[0]);
      }
      const { defines, opened, ran } = lineRead(`${SAYS_PROJECT}${text}`);
      for (const { file, writes } of opened) {
        yield* this.#opens(file, writes);
      }
      const known = new Set(defines);
      for (const [head, file] of ran) {
        if (head && file && READS_IN.has(textOf(head) ?? "")) {
          const path = yield* this.#own(file);
          for (const name of yield* this.#script(path, "sourced")) {
            known.add(name);
          }
        }
      }
      for (const one of ran) {
        yield* this.#runs(one, known);
      }
      return known;
    });

  /** The branch's file `word` names. */
  #own(word: Word): Reached<string> {
    const text = textOf(word);
    const path = text && !text.startsWith("/") ? posix.normalize(text) : "";
    const entry = this.#branch.entries.get(path);
    if (!entry || entry.mode === LINK) {
      return fails("opens", shown(word));
    }
    this.files.add(path);
    return Effect.succeed(path);
  }

  /** The file `word` names, to be read: one of the hook's own. */
  readonly #reads: (word: Word) => Reached = Effect.fnUntraced(
    { self: this },
    function* (word: Word) {
      if (!(yield* this.#own(word)).startsWith(HOOKS_OWN)) {
        return yield* fails("opens", shown(word));
      }
    }
  );

  /** `word` as a file that is opened: outside the project's folder, or to read, one of the hook's own. */
  #opens(word: Word, writes = false): Reached {
    const text = textOf(word);
    if (
      text === "-" ||
      (text?.startsWith("/") &&
        posix.normalize(text) !== PROJECT &&
        !posix.normalize(text).startsWith(`${PROJECT}/`))
    ) {
      return Effect.void;
    }
    return writes ? fails("opens", shown(word)) : this.#reads(word);
  }

  /** The script at `path`, as `how` runs it: a shell, a language, the shell that reads it into itself, or by its own first line. */
  readonly #script: (
    path: string,
    how: Language | "shell" | "sourced" | "itself"
  ) => Reached<ReadonlySet<string>> = Effect.fnUntraced(
    { self: this },
    function* (path: string, how: Language | "shell" | "sourced" | "itself") {
      const read = this.#read.get(path);
      if (read) {
        return read;
      }
      // One that comes back to itself is read already.
      this.#read.set(path, new Set());
      const text = yield* this.#branch.text(path);
      let as = how;
      if (as === "itself") {
        const [, program = "sh", argument] = FIRST_LINE.exec(text) ?? [];
        const name = program === "env" ? (argument ?? "") : program;
        const language = languageOf(name);
        if (!(language || READ_SHELLS.has(name))) {
          return yield* fails("runs", name || path);
        }
        as = language ?? "shell";
      }
      if (typeof as === "string") {
        const defines = yield* this.shell(
          ownFolder(text, path, as === "sourced")
        );
        this.#read.set(path, defines);
        return defines;
      }
      yield* this.#text(text, as, posix.dirname(path));
      // What its language takes a script beside it for.
      for (let folder = posix.dirname(path); ; folder = posix.dirname(folder)) {
        const manifest = posix.join(folder, "package.json");
        if (this.#branch.entries.has(manifest)) {
          this.files.add(manifest);
        }
        if (folder === ".") {
          return new Set<string>();
        }
      }
    }
  );

  /** A `language`'s `text`, whose own modules are looked for in `folder`. */
  readonly #text: (
    text: string,
    language: Language,
    folder: string
  ) => Reached = Effect.fnUntraced(
    { self: this },
    function* (text: string, language: Language, folder: string) {
      if (REWRITES.test(text)) {
        return yield* fails("rewrites", text);
      }
      const found = language.loads(text);
      if ("unknown" in found) {
        return yield* fails("unread", found.unknown);
      }
      for (const module of found.loads) {
        const beside = language
          .beside(module)
          .map((name) => posix.join(folder, name))
          .find((name) => this.#branch.entries.has(name));
        if (beside !== undefined) {
          if (beside.endsWith(".json")) {
            yield* this.#reads([beside]);
          } else {
            yield* this.#script(yield* this.#own([beside]), language);
          }
        } else if (!language.modules.has(module)) {
          return yield* fails("unread", module);
        }
      }
    }
  );

  /** The command `ran`, beside the shell functions `known`. */
  readonly #runs: (ran: Ran, known: ReadonlySet<string>) => Reached =
    Effect.fnUntraced(
      { self: this },
      function* ([head = [], ...args]: Ran, known: ReadonlySet<string>) {
        const said = textOf(head);
        if (said === undefined) {
          return yield* fails("runs", shown(head));
        }
        const name = SYSTEM_PROGRAM.exec(said)?.[1] ?? said;
        if (name.includes("/")) {
          yield* this.#script(yield* this.#own(head), "itself");
          return;
        }
        if (known.has(name) || READS_IN.has(name)) {
          return;
        }
        if (name === "cd") {
          const [to, ...more] = args;
          if (!to || textOf(to) !== "." || more.length > 0) {
            return yield* fails("opens", args.map(shown).join(" ") || "~");
          }
          return;
        }
        if (name === "test" || name === "[") {
          return yield* this.#tests(args);
        }
        if (HANDS_ON.has(name)) {
          const refused = args.find((arg) =>
            HANDS_ON.get(name)?.test(shown(arg))
          );
          return refused
            ? yield* fails("runs", `${name} ${shown(refused)}`)
            : undefined;
        }
        if (READ_SHELLS.has(name)) {
          return yield* this.#shells(name, args);
        }
        const language = languageOf(name);
        if (language) {
          return yield* this.#interprets(name, language, args);
        }
        const program = HOOK_PROGRAMS.get(name);
        if (!program) {
          return yield* fails("runs", name);
        }
        if (program !== "words") {
          yield* this.#works(name, program, args);
        }
      }
    );

  /** `[ … ]`, by the files it looks at. */
  readonly #tests: (args: readonly Word[]) => Reached = Effect.fnUntraced(
    { self: this },
    function* (args: readonly Word[]) {
      for (const [at, arg] of args.entries()) {
        const operator = textOf(arg) ?? "";
        const isBetween = FILE_TESTS.has(operator);
        const [before, after] = [args[at - 1], args[at + 1]];
        if (after && (isBetween || FILE_TEST.test(operator))) {
          yield* this.#opens(after);
        }
        if (before && isBetween) {
          yield* this.#opens(before);
        }
      }
    }
  );

  /** A shell and the script it runs; what it is given with `-c` is read as a command of its own (command-line.ts). */
  readonly #shells: (name: string, args: readonly Word[]) => Reached =
    Effect.fnUntraced(
      { self: this },
      function* (name: string, args: readonly Word[]) {
        for (let at = 0; at < args.length; at += 1) {
          const arg = args[at] ?? [];
          const text = textOf(arg) ?? "";
          if (RUNS_TEXT.test(text)) {
            return;
          }
          if (NAMES_OPTION.test(text)) {
            at += 1;
          } else if (!SHELL_SAYS.test(text)) {
            yield* this.#script(yield* this.#own(arg), "shell");
            return;
          }
        }
        return yield* fails("runs", name);
      }
    );

  /** A language's program and the script or the text it runs. */
  readonly #interprets: (
    name: string,
    language: Language,
    args: readonly Word[]
  ) => Reached = Effect.fnUntraced(
    { self: this },
    function* (name: string, language: Language, args: readonly Word[]) {
      const runs = name === "bun" && textOf(args[0] ?? []) === "run" ? 1 : 0;
      const words = args
        .slice(runs)
        .filter((arg) => !language.options.test(textOf(arg) ?? ""));
      const [first, next] = words;
      if (!first) {
        return yield* fails("runs", name);
      }
      if (!language.inline.test(textOf(first) ?? "")) {
        const path = yield* this.#own(first).pipe(
          Effect.catch(() => fails("runs", `${name} ${shown(first)}`))
        );
        yield* this.#script(path, language);
        return;
      }
      const text = textOf(next ?? []);
      if (text === undefined) {
        return yield* fails("runs", `${name} ${shown(first)}`);
      }
      yield* this.#text(text, language, ".");
    }
  );

  /** `program`, called `name`, by the words that name its files. */
  readonly #works: (
    name: string,
    program: HookProgram,
    args: readonly Word[]
  ) => Reached = Effect.fnUntraced(
    { self: this },
    function* (name: string, program: HookProgram, args: readonly Word[]) {
      const { files, options, texts } = handedTo(program, args);
      const option = options.find((one) => program.refuses?.test(shown(one)));
      if (option) {
        return yield* fails("opens", `${name} ${shown(option)}`);
      }
      const text = texts.find((one) => program.refusesText?.test(shown(one)));
      if (text) {
        return yield* fails("unread", `${name} ${shown(text)}`);
      }
      for (const file of files) {
        yield* this.#opens(file, program.writes);
      }
    }
  );
}

/** The hook `line` as it runs in the copy, and the branch's files the copy holds for it. */
export const copiedHook = Effect.fnUntraced(function* (
  line: string,
  branch: BranchFiles
): Effect.fn.Return<
  { readonly files: ReadonlySet<string>; readonly line: string },
  NotCopied
> {
  const reach = new Reach(branch);
  const placed = inCopy(line, branch);
  yield* reach.shell(placed);
  return { files: reach.files, line: placed };
});
