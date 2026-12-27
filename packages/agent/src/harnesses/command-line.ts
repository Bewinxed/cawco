/**
 * Every command a command line runs, each on its own, however the line is
 * written: the one reading the person's command rules are held to on every
 * harness (agy-rules.ts, claude-command-rules.ts, codex-rules.ts,
 * opencode-own-rules.ts), each by its harness's own meaning of a rule.
 *
 * A shell reads a line in steps, and so does this, over the tree `unbash`
 * parses it into: words are put together from their quotes, escapes, braces,
 * variables and substitutions; a command that runs another (`env`, `xargs`,
 * `find -exec`), or text (`bash -c`, `eval`, `trap`, a here-document handed
 * to a shell), is opened up, and what it runs is read the same way. Nothing
 * runs. A variable, a function, an alias and a positional parameter are known
 * where the line itself says them; where it may say one of several, each is
 * read.
 *
 * What the line can't say stands in its word as a {@link Gap}, and
 * {@link mayBe} says whether a rule's command could still be the one. A gap
 * is `data` where it can only be what the line works on: a variable nothing in
 * the line sets, a file name a pattern finds, an item `xargs` or `read` takes
 * in. As a command's name it is unknown; as an argument it stands as it is
 * written. It is `output` where the line works it out by running something
 * else, and then it may be anything, an option among them.
 *
 * What a program does by itself is not read: a script in a file, `python -c`,
 * a git alias, a command sent to another machine or into a container.
 */
import vm from "node:vm";
import { errnoCode } from "@cawco/core/absent";
import { unhandled } from "@cawco/core/unhandled";
import {
  type Assignment,
  type AndOr as Chain,
  type CommandNode,
  forEachChild,
  type HereDoc,
  type ParameterExpansionPart,
  type PipelineNode,
  parse,
  type Redirection,
  type Script,
  type Command as SimpleCommand,
  type Statement,
  type SyntaxNode,
  type WordPart,
  type Word as Written,
} from "unbash";
import { braced } from "./command-braces";
import { operated } from "./command-expansion";
import {
  NUMBERS,
  PARALLEL,
  PASSES_ON,
  PLACES,
  PRINTS_DATA,
  PRINTS_PATH,
  RUNNERS,
  type Runner,
  SHELL_OPTIONS,
  SHELLS,
  SILENT,
  XARGS,
} from "./command-programs";
import {
  added,
  anyOf,
  asOne,
  asWritten,
  type Built,
  DEEPEST,
  dataGap,
  type Fields,
  fewest,
  fewOf,
  type Gap,
  HOME,
  isText,
  joined,
  LONGEST_WORD,
  lengthOf,
  linesOf,
  MOST_STEPS,
  MOST_WAYS,
  NUMBER,
  ofPath,
  once,
  outputGap,
  type Piece,
  type Prints,
  picks,
  programOf,
  put,
  type Ran,
  type Reads,
  SILENCE,
  shown,
  split,
  TooMuch,
  textOf,
  trimmed,
  unsplit,
  type Word,
  withFields,
} from "./command-words";

// ------------------------------------------------------ text read again

/** What stands in a text that is read again for a word it was given. */
const HELD = /(\d+)/u;
const HELD_END = "";
const HELD_START = "";

/** What the escapes of `echo -e` and `printf` say. */
const unescaped = (text: string): string =>
  text.includes("\\")
    ? (firstWord(`$'${text.replaceAll("'", "\\'")}'`)?.value ?? text)
    : text;

const firstWord = (text: string): Written | undefined => {
  const [first] = parse(text).commands;
  return first?.command.type === "Command" ? first.command.name : undefined;
};

// ------------------------------------------------------------ variables

type FunctionBody = Extract<CommandNode, { type: "Function" }>["body"];
/** What runs commands, a list of them among it. */
type Runs = CommandNode | FunctionBody;

/** What the line has said so far. */
interface Said {
  readonly aliases: Map<string, Word>;
  /** The functions running now, so one that calls itself ends. */
  readonly calling: ReadonlySet<string>;
  readonly functions: Map<string, FunctionBody>;
  /** What `$1`, `$2` and on are; none where nothing says. */
  positional: readonly Fields[] | undefined;
  readonly variables: Map<string, readonly Fields[]>;
}

/** What a command is run with. */
interface Around {
  readonly depth: number;
  readonly reads: Reads;
  readonly said: Said;
}

const ASSIGNS = /^([A-Za-z_]\w*)(\+?)=/u;
const DECLARES: ReadonlySet<string> = new Set(
  "declare export local readonly typeset".split(" ")
);
const RUNS_TEXT = /^-[A-Za-z]*c[A-Za-z]*$/u;
/** A command's options that make it say what it would run, not run it. */
const LOOKS_UP = /^-[pvV]*[vV][pvV]*$/u;
const FINDS_RUN: ReadonlySet<string> = new Set(
  "-exec -execdir -ok -okdir --exec --exec-batch -x -X".split(" ")
);
const STANDARD_INPUT: ReadonlySet<string> = new Set([
  "-",
  "/dev/fd/0",
  "/dev/stdin",
  "/proc/self/fd/0",
]);
/** `sudo -i`, `sudo -s`: a shell. */
const AS_SHELL = /^-[A-Za-z]*[is]/u;
/** `watch -x`: the words as they are, no shell. */
const BY_ITSELF = /^(?:-[a-z]*x|--exec$)/u;
/** `bash -s`: commands from what it reads, whatever words follow. */
const READS_ALL = /^-[A-Za-z]*s/u;
/** A shell's options under which it runs nothing. */
const RUNS_NOTHING = /^(?:--version|--help|-[A-Za-z]*n)$/u;
const NAMES = /^([^=\s]+)=/u;
const ECHO_OPTION = /^-[neE]+$/u;
const SHORT_OPTION = /^-[A-Za-z]/u;
const OPTION = /^-./u;
/** What `parallel`'s own list of inputs stands behind. */
const LISTED = /^:::\+?$/u;
const PRINTF_PART = /%(?:%|[-+ #0]*\d*(?:\.\d+)?[A-Za-z])/gu;

/** The tests of a file: `[[ -f name ]]`, and the two of `-nt`. */
const TESTS_FILE = /^-[abcdefghkprsuwxGLNOS]$/u;
const TESTS_FILES: ReadonlySet<string> = new Set(["-ef", "-nt", "-ot"]);

/** A file the line itself opens or looks at, by a redirect or in `[[ … ]]`: what a program does with its own words is that program's. */
interface Opened {
  readonly file: Word;
  readonly writes: boolean;
}

const DESCRIPTOR = /^(?:\d+-?|-)$/u;

/** Whether `redirect` names an open descriptor (`2>&1`, `<&3`, `>&-`), no file. */
const isDescriptor = ({
  operator,
  target,
}: Extract<Redirection, { type: "Redirect" }>): boolean =>
  (operator === ">&" || operator === "<&") &&
  DESCRIPTOR.test(target?.value ?? "");

/** One line's reading, as it goes. */
class Reading {
  readonly opened = new Map<string, Opened>();
  readonly ran = new Map<string, Ran>();
  /** The words put into a text that is read again ({@link HELD}). */
  readonly #held: Word[] = [];
  /** Above 0 inside what may run, or run again: a variable set there keeps what it had. */
  #maybe = 0;
  #steps = 0;
  /** How often a variable was set, to know a loop's body that sets one. */
  #sets = 0;
  /** The functions the line has called. */
  readonly #called = new Set<string>();
  /** What a call printed, by its words: one made again with every variable as it was is not read again. */
  readonly #calls = new Map<string, { prints: Prints; sets: number }>();

  // ---- what was found

  /** `words` are a command the line runs. */
  #found(words: Ran): void {
    const said = words.map((word, index) =>
      index === 0 ? word : asWritten(word)
    );
    this.ran.set(JSON.stringify(said), said);
  }

  /** `files` are each opened, to write where `writes`. */
  #opens(files: readonly Fields[], writes = false): void {
    for (const fields of files) {
      const opened = { file: asOne(fields), writes };
      this.opened.set(JSON.stringify(opened), opened);
    }
  }

  /** A part of the line that may run anything: `text` as it is written. */
  #any(text: string): Prints {
    this.#found([[outputGap(text)]]);
    return [[outputGap(text)]];
  }

  #step(count = 1): void {
    this.#steps += count;
    if (this.#steps > MOST_STEPS) {
      throw new TooMuch();
    }
  }

  #possibly<T>(reading: () => T): T {
    this.#maybe += 1;
    try {
      return reading();
    } finally {
      this.#maybe -= 1;
    }
  }

  // ---- the tree

  /** Reads `text` as a line of its own. */
  text(text: string, around: Around): Prints {
    if (around.depth > DEEPEST) {
      return this.#any(text);
    }
    return this.#parsed(parse(text), text, {
      ...around,
      depth: around.depth + 1,
    });
  }

  /**
   * What `script`, parsed from `text`, runs. One that doesn't parse is read as
   * far as it does, as bash runs the lines ahead of the one it stops at; what
   * the rest is to another shell (zsh, on a Mac) no one says.
   */
  #parsed(
    script: ReturnType<typeof parse> | undefined,
    text: string,
    around: Around
  ): Prints {
    if (script?.errors?.length) {
      this.#any(text);
    }
    return this.#script(script ?? { commands: [] }, around);
  }

  #script({ commands }: Pick<Script, "commands">, around: Around): Prints {
    return joined(commands.map((one) => this.#statement(one, around)));
  }

  #statement({ command }: Statement, around: Around): Prints {
    return command.type === "AndOr"
      ? this.#chain(command, around)
      : this.#pipeline(command, around);
  }

  #chain({ commands, operators }: Chain, around: Around): Prints {
    let prints: Prints = SILENCE;
    for (const [index, command] of commands.entries()) {
      const next =
        index === 0
          ? this.#pipeline(command, around)
          : this.#possibly(() => this.#pipeline(command, around));
      prints =
        operators[index - 1] === "||"
          ? once([...prints, ...next])
          : joined([prints, next]);
    }
    return prints;
  }

  #pipeline(node: PipelineNode, around: Around): Prints {
    if (node.type !== "Pipeline") {
      return this.#node(node, around);
    }
    let { reads } = around;
    for (const command of node.commands) {
      reads =
        node.commands.length > 1
          ? this.#possibly(() => this.#node(command, { ...around, reads }))
          : this.#node(command, around);
    }
    return reads ?? SILENCE;
  }

  /** What may run again: a loop's body, read again where it set a variable it may read. */
  #again(body: () => Prints): Prints {
    return this.#possibly(() => {
      const before = this.#sets;
      const prints = body();
      return this.#sets === before ? prints : once([...prints, ...body()]);
    });
  }

  #node(node: Runs, around: Around): Prints {
    switch (node.type) {
      case "Command":
        return this.#command(node, around);
      case "Redirected": {
        const { quiet, reads } = this.#redirects(node.redirects, around);
        const prints = this.#node(node.command, { ...around, reads });
        return quiet ? SILENCE : prints;
      }
      case "BraceGroup":
        return this.#script(node.body, around);
      case "Subshell":
        return this.#possibly(() => this.#script(node.body, around));
      case "CompoundList":
        return this.#script(node, around);
      case "Coproc":
        this.#possibly(() => this.#node(node.body, around));
        return SILENCE;
      case "Function":
        around.said.functions.set(node.name.value, node.body);
        return SILENCE;
      case "If": {
        this.#script(node.clause, around);
        return this.#possibly(() =>
          once([
            ...this.#script(node.then, around),
            ...node.elif.flatMap(({ clause, then }) => {
              this.#script(clause, around);
              return this.#script(then, around);
            }),
            ...(node.else ? this.#script(node.else, around) : SILENCE),
          ])
        );
      }
      case "While":
        return this.#again(() => {
          this.#script(node.clause, around);
          return this.#script(node.body, around);
        });
      case "For":
      case "Select":
        return this.#each(node, around);
      case "ArithmeticFor":
        this.#inside(node, around);
        return this.#again(() => this.#script(node.body, around));
      case "Case":
        this.#word(node.word, around);
        return this.#possibly(() =>
          once([
            ...SILENCE,
            ...node.items.flatMap(({ body, pattern }) => {
              for (const word of pattern) {
                this.#inside(word, around);
              }
              return this.#script(body, around);
            }),
          ])
        );
      case "ArithmeticCommand":
      case "TestCommand":
        this.#inside(node, around);
        return SILENCE;
      default:
        return unhandled("node", node);
    }
  }

  /** The commands a test, a sum or a pattern runs to be worked out. */
  #inside(node: SyntaxNode, around: Around): void {
    if (node.type === "TestUnary" && TESTS_FILE.test(node.operator)) {
      this.#opens(this.#word(node.operand, around, true));
    } else if (node.type === "TestBinary" && TESTS_FILES.has(node.operator)) {
      this.#opens(this.#word(node.left, around, true));
      this.#opens(this.#word(node.right, around, true));
    }
    forEachChild(node, (child) => {
      if (
        child.type === "CommandExpansion" ||
        child.type === "ProcessSubstitution" ||
        child.type === "ArithmeticCommandExpansion"
      ) {
        this.#parsed(child.script, child.text, around);
      } else if (child.type !== "CompoundList") {
        this.#inside(child, around);
      }
    });
  }

  /** A `for`'s body, read for each of its words. */
  #each(
    { body, name, wordlist }: Extract<SyntaxNode, { type: "For" | "Select" }>,
    around: Around
  ): Prints {
    const ways: readonly Fields[] = wordlist
      ? wordlist.flatMap((word) => this.#word(word, around))
      : (around.said.positional ?? [[[dataGap("$@")]]]);
    const items = once(ways.flat().map(unsplit));
    if (items.length === 0) {
      return SILENCE;
    }
    if (items.length > MOST_WAYS) {
      this.#set(
        name.value,
        items.map((item) => [item]),
        around
      );
      return this.#again(() => this.#script(body, around));
    }
    return once(
      items.flatMap((item) => {
        around.said.variables.set(name.value, [[item]]);
        return this.#again(() => this.#script(body, around));
      })
    );
  }

  // ---- words

  /** The ways `word` comes out, each the words it is by then. */
  #word(word: Written, around: Around, quoted = false): readonly Fields[] {
    if (!quoted && word.parts?.some(({ type }) => type === "BraceExpansion")) {
      const texts = braced(word.text);
      if (texts.length !== 1 || texts[0] !== word.text) {
        const sets = texts.map((text) => {
          const one = text ? firstWord(text) : undefined;
          return one ? this.#word(one, around) : [[]];
        });
        const ways = picks(sets);
        return ways
          ? fewOf(
              ways.map((way) => way.flat()),
              word.text
            )
          : sets.reduce((all, one) => [all.flat().concat(one.flat())]);
      }
    }
    const parts: readonly WordPart[] = word.parts ?? [
      {
        end: word.end,
        pos: word.pos,
        text: word.text,
        type: "Literal",
        value: word.value,
      },
    ];
    return this.#parts(parts, around, quoted, word.text);
  }

  #parts(
    parts: readonly WordPart[],
    around: Around,
    quoted: boolean,
    text: string
  ): readonly Fields[] {
    this.#step(parts.length);
    const adds = fewest(
      parts.map((part, index) => this.#part(part, around, quoted, index === 0)),
      (index) => (built: Built) =>
        added(built, [outputGap(parts[index]?.text ?? text, !quoted)])
    );
    let ways: readonly Built[] = [{ open: undefined, whole: [] }];
    for (const next of adds) {
      ways = ways.flatMap((way) => next.map((add) => add(way)));
    }
    const words = ways.map(({ open, whole }) =>
      open ? [...whole, open] : whole
    );
    if (words.flat().some((word) => lengthOf(word) > LONGEST_WORD)) {
      throw new TooMuch();
    }
    return once(words);
  }

  /** What `part` adds to the word it stands in, each way it may come out. */
  #part(
    part: WordPart,
    around: Around,
    quoted: boolean,
    first: boolean
  ): readonly ((built: Built) => Built)[] {
    const plain = (word: Word) => [(built: Built) => added(built, word)];
    switch (part.type) {
      case "Literal": {
        const { value } = part;
        const home =
          first && !quoted && (part.text === "~" || part.text.startsWith("~/"));
        return plain(
          this.#filled(home ? `${HOME}${value.slice(1)}` : value, quoted)
        );
      }
      case "SingleQuoted":
      case "AnsiCQuoted":
        return plain(this.#filled(part.value, true));
      case "DoubleQuoted":
      case "LocaleString":
        return this.#parts(part.parts, around, true, part.text).map(
          (fields) => (built) => {
            // `""` is a word, and `"$@"` with nothing in it is none.
            const some =
              fields.length === 0 && part.parts.length === 0 ? [[]] : fields;
            return withFields(built, {
              ends: false,
              fields: some,
              starts: false,
            });
          }
        );
      case "SimpleExpansion":
      case "ParameterExpansion":
        return this.#valued(this.#variable(part, around), part, quoted);
      case "CommandExpansion": {
        const prints = this.#possibly(() =>
          this.#parsed(part.script, part.text, around)
        );
        return this.#valued(
          prints.map((print) => [
            trimmed(print).map((piece) =>
              isText(piece) ? piece : { ...piece, text: part.text }
            ),
          ]),
          part,
          quoted
        );
      }
      case "ArithmeticExpansion":
        this.#inside(part, around);
        return plain(["0"]);
      case "ProcessSubstitution": {
        const prints = this.#possibly(() =>
          this.#parsed(part.script, part.text, around)
        );
        return plain([{ ...dataGap(part.text, false), prints }]);
      }
      // One left once the word's braces were taken apart is not told.
      case "BraceExpansion":
        return plain([outputGap(part.text, !quoted)]);
      case "ExtendedGlob":
      case "Glob":
        // A pattern the shell fills in with the names of files. One that
        // starts as an option does may be one.
        return [
          (built) =>
            added(built, [
              built.open?.[0] === undefined ||
              !String(built.open[0]).startsWith("-")
                ? dataGap(part.text, false)
                : outputGap(part.text, false),
            ]),
        ];
      default:
        return unhandled("part", part);
    }
  }

  /** The ways a value stands in a word: quoted as it is, else split at its spaces. */
  #valued(
    ways: readonly Fields[],
    part: WordPart,
    quoted: boolean
  ): readonly ((built: Built) => Built)[] {
    const each = part.text === "$@" || part.text.endsWith("[@]}");
    return ways.map((fields) => (built) => {
      if (!quoted) {
        let now = built;
        for (const [index, field] of fields.entries()) {
          if (index > 0 && now.open) {
            now = { open: undefined, whole: [...now.whole, now.open] };
          }
          now = withFields(now, split(field));
        }
        return now;
      }
      return each
        ? withFields(built, { ends: false, fields, starts: false })
        : added(built, unsplit(asOne(fields)));
    });
  }

  /** `text` with the words put into it ({@link HELD}) back in their places. */
  #filled(text: string, quoted: boolean): Word {
    if (!text.includes(HELD_START)) {
      return [text];
    }
    const pieces = text.split(HELD).flatMap((part, index): Word => {
      if (index % 2 === 1) {
        return this.#held[Number(part)] ?? [];
      }
      return part ? [part] : [];
    });
    return quoted ? unsplit(pieces) : pieces;
  }

  /** `word` as text that can be read again, its gaps held in place. */
  #asText(word: Word, whole = false): string {
    const hold = (pieces: Word) => {
      this.#held.push(pieces);
      return `${HELD_START}${this.#held.length - 1}${HELD_END}`;
    };
    return whole
      ? hold(word)
      : word.map((piece) => (isText(piece) ? piece : hold([piece]))).join("");
  }

  // ---- variables

  #set(
    name: string,
    ways: readonly Fields[],
    { said }: Around,
    { append = false, maybe = this.#maybe > 0 } = {}
  ): void {
    const before = said.variables.get(name);
    const now =
      append && before
        ? (picks([before, ways])?.map(([held = [], more = []]) =>
            held.length === 1 && more.length === 1
              ? [[...(held[0] ?? []), ...(more[0] ?? [])]]
              : [...held, ...more]
          ) ?? [[[outputGap(`$${name}`)]]])
        : ways;
    const kept = fewOf(maybe && before ? [...before, ...now] : now, `$${name}`);
    if (!Bun.deepEquals(before, kept)) {
      this.#sets += 1;
      said.variables.set(name, kept);
    }
  }

  #assign(assignment: Assignment, around: Around, maybe?: boolean): void {
    const { append, index, name, value } = assignment;
    if (index) {
      this.#inside(index, around);
    }
    const options = {
      append: append === true || index !== undefined,
      ...(maybe ? { maybe } : {}),
    };
    if (value.type === "Word") {
      const ways = this.#word(value, around, false).map((fields) =>
        // An assignment is never split.
        [asOne(fields)]
      );
      this.#set(name, ways, around, options);
      return;
    }
    const sets = value.elements.map((element) => this.#word(element, around));
    const ways = picks(sets)?.map((way) => way.flat()) ?? [
      sets.flatMap((ones) => ones.flat()),
    ];
    this.#set(name, ways, around, options);
  }

  /** What `$name` is, as the line says it; none where it doesn't. */
  #value(name: string, { said }: Around): readonly Fields[] | undefined {
    const set = said.variables.get(name);
    if (set) {
      return set;
    }
    if (name === "@" || name === "*") {
      return said.positional;
    }
    if (NUMBERS.has(name)) {
      return [[["0"]]];
    }
    if (NUMBER.test(name)) {
      return name === "0"
        ? undefined
        : said.positional?.map((fields) => {
            const one = fields[Number(name) - 1];
            return one ? [one] : [];
          });
    }
    if (name === "HOME") {
      return [[[HOME]]];
    }
    if (name === "IFS") {
      return [[[" "]]];
    }
    return PLACES.has(name) ? [[[`$${name}`]]] : undefined;
  }

  #variable(
    part: Extract<WordPart, { type: "ParameterExpansion" | "SimpleExpansion" }>,
    around: Around
  ): readonly Fields[] {
    const unsaid: readonly Fields[] = [[[dataGap(part.text)]]];
    if (part.type === "SimpleExpansion") {
      const name = part.text.slice(1);
      const value = this.#value(name, around);
      return name === "@" || name === "*"
        ? (value ?? unsaid)
        : (value?.map((fields) => fields.slice(0, 1)) ?? unsaid);
    }
    const { index, operation, parameter, prefix } = part;
    if (index) {
      this.#inside(index, around);
    }
    if (prefix === "#") {
      return [[["0"]]];
    }
    const held = this.#value(parameter, around);
    if (prefix === "!") {
      // The variable whose name this one holds.
      return (
        held?.flatMap((fields) => {
          const name = textOf(fields[0] ?? []);
          return (name && this.#value(name, around)) || unsaid;
        }) ?? unsaid
      );
    }
    const all = parameter === "@" || parameter === "*";
    const at = index?.value;
    const picked = held?.map((fields): Fields => {
      if (all || at === "@" || at === "*") {
        return fields;
      }
      return at === undefined || NUMBER.test(at)
        ? fields.slice(Number(at ?? 0)).slice(0, 1)
        : fields;
    });
    if (!operation) {
      return picked ?? unsaid;
    }
    return this.#operated(part, picked, around) ?? unsaid;
  }

  /** `${name…}` with an operation on what it holds (`held`). */
  #operated(
    { operation, parameter, text }: ParameterExpansionPart,
    held: readonly Fields[] | undefined,
    around: Around
  ): readonly Fields[] | undefined {
    if (operation?.type === "Default") {
      const other = this.#word(operation.operand, around);
      const { operator } = operation;
      switch (operator) {
        case "+":
        case ":+":
          return [...other, []];
        case "?":
        case ":?":
          return held;
        case "=":
        case ":=":
          this.#set(parameter, other, around, { maybe: true });
          return held ? [...held, ...other] : other;
        case "-":
        case ":-":
          return held ? [...held, ...other] : other;
        default:
          return unhandled("operator", operator);
      }
    }
    return held?.map((fields) =>
      fields.map((field): Word => {
        const value = textOf(field);
        if (value === undefined) {
          return field.map((piece) =>
            isText(piece) ? outputGap(text) : { ...piece, text }
          );
        }
        const done = operated(value, operation, (word) =>
          this.#only(word, around)
        );
        return [done ?? outputGap(text)];
      })
    );
  }

  /** `word` where there is one way it comes out, and the line says it. */
  #only(word: Written | undefined, around: Around): string | undefined {
    if (!word) {
      return "";
    }
    const [way, ...others] = this.#word(word, around, true);
    return way && others.length === 0 ? textOf(asOne(way)) : undefined;
  }

  // ---- commands

  #redirects(
    redirects: readonly Redirection[],
    around: Around
  ): { quiet: boolean; reads: Reads } {
    let { reads } = around;
    let quiet = false;
    for (const redirect of redirects) {
      if (redirect.type === "HereDoc") {
        reads = this.#document(redirect, around);
        continue;
      }
      const ways = redirect.target ? this.#word(redirect.target, around) : [];
      if (redirect.type === "HereString") {
        reads = ways.map((fields) => [...asOne(fields), "\n"]);
        continue;
      }
      if (!isDescriptor(redirect)) {
        this.#opens(ways, redirect.operator !== "<");
      }
      if (redirect.operator === "<" || redirect.operator === "<>") {
        reads = ways.flatMap((fields) => {
          const word = asOne(fields);
          return STANDARD_INPUT.has(textOf(word) ?? "")
            ? (reads ?? [])
            : readFrom(word);
        });
      } else if (
        redirect.operator !== "<&" &&
        redirect.operator !== ">&" &&
        (redirect.descriptor === undefined ||
          (redirect.descriptor.type === "FileDescriptor" &&
            redirect.descriptor.value === 1))
      ) {
        quiet = true;
      }
    }
    return { quiet, reads };
  }

  #document({ body, delimiter }: HereDoc, around: Around): Prints {
    return delimiter?.quoted || !body.parts
      ? [this.#filled(body.text, true)]
      : this.#parts(body.parts, around, true, body.text).map(asOne);
  }

  #command(node: SimpleCommand, around: Around): Prints {
    const { quiet, reads } = this.#redirects(node.redirects, around);
    for (const one of node.prefix) {
      if (one.type === "Assignment") {
        this.#assign(one, around, node.name !== undefined || undefined);
      }
    }
    if (!node.name) {
      // `$(<file)` prints the file.
      const taken = node.redirects.find(
        (one) => one.type === "Redirect" && one.operator === "<"
      );
      return taken ? [[outputGap("<")]] : SILENCE;
    }
    const declares = DECLARES.has(node.name.value);
    const sets = [
      this.#word(node.name, around),
      ...node.args.map((arg): readonly Fields[] => {
        if (arg.type === "Word") {
          return this.#word(arg, around);
        }
        if (declares) {
          this.#assign(arg, around);
          return [[[arg.text]]];
        }
        return arg.value.type === "Word"
          ? this.#word(arg.value, around).map((fields) => [
              [`${arg.name}${arg.append ? "+" : ""}=`, ...asOne(fields)],
            ])
          : [[[arg.text]]];
      }),
    ];
    const written = [node.name, ...node.args];
    const ways =
      picks(
        fewest(sets, (index) =>
          anyOf(sets[index] ?? [], written[index]?.text ?? "")
        )
      ) ?? [];
    const prints = once(
      ways.flatMap((way) => this.run(way.flat(), { ...around, reads }))
    );
    return quiet ? SILENCE : prints;
  }

  /** The line runs `words`: it is found, and what it runs in turn is read. */
  run(given: Ran, around: Around): Prints {
    this.#step(given.length);
    if (around.depth > DEEPEST) {
      return this.#any(shown(asOne(given)));
    }
    const [first, ...rest] = given;
    if (!first) {
      return SILENCE;
    }
    const head = ofPath(first);
    const words = [head, ...rest];
    this.#found(words);
    const name = textOf(programOf(head));
    if (name === undefined) {
      const [only] = head;
      if (
        head.length === 1 &&
        only !== undefined &&
        !isText(only) &&
        only.many &&
        rest.length > 0
      ) {
        // It may be nothing (`$SUDO rm x`), and the next word the command.
        this.run(rest, { ...around, depth: around.depth + 1 });
      }
      return [[outputGap(shown(head))]];
    }
    const inner = { ...around, depth: around.depth + 1 };
    const { said } = around;
    const alias = said.aliases.get(name);
    const body = said.functions.get(name);
    if (body && !said.calling.has(name)) {
      this.#called.add(name);
      const call = JSON.stringify([words, around.reads, [...said.calling]]);
      const made = this.#calls.get(call);
      if (made?.sets === this.#sets) {
        return made.prints;
      }
      const prints = this.#possibly(() =>
        this.#node(body, {
          ...inner,
          said: {
            ...said,
            calling: new Set([...said.calling, name]),
            positional: [rest],
          },
        })
      );
      this.#calls.set(call, { prints, sets: this.#sets });
      return prints;
    }
    if (alias && !said.calling.has(`alias ${name}`)) {
      this.#called.add(`alias ${name}`);
      this.text(this.#line([alias], rest), {
        ...inner,
        said: { ...said, calling: new Set([...said.calling, `alias ${name}`]) },
      });
    }
    return this.#program(name, rest, inner);
  }

  /** `texts`, then `words` each whole, as a line that can be read. */
  #line(texts: Fields, words: Fields): string {
    return [
      ...texts.map((text) => this.#asText(text)),
      ...words.map((word) => this.#asText(word, true)),
    ].join(" ");
  }

  /** Text handed to a shell, read; one the line works out by running something may be anything. */
  #shellText(text: Word, around: Around): Prints {
    const worked = text.find(
      (piece): piece is Gap => !isText(piece) && piece.kind === "output"
    );
    if (worked) {
      this.#any(worked.text);
    }
    return this.text(this.#asText(text), around);
  }

  /** What a shell reads its commands from. */
  #shellReads(name: string, around: Around): Prints {
    const { reads } = around;
    if (!reads) {
      return this.#any(name);
    }
    return once(
      reads.flatMap((read) => {
        const [only] = read;
        // A file's own text: a script like any it is told to run.
        return read.length === 1 &&
          only !== undefined &&
          !isText(only) &&
          only.kind === "data"
          ? [[outputGap(name)]]
          : this.#shellText(read, { ...around, reads: undefined });
      })
    );
  }

  #program(name: string, args: Ran, around: Around): Prints {
    const runner = RUNNERS.get(name);
    if (runner) {
      return this.#runner(name, runner, args, around);
    }
    if (SHELLS.has(name)) {
      return this.#shell(name, args, around);
    }
    switch (name) {
      case "eval":
        return args.length > 0 ? this.#shellText(asOne(args), around) : SILENCE;
      case "trap": {
        const [first, second] = args.filter((word) => textOf(word) !== "--");
        if (first && second && textOf(first) !== "-") {
          this.#possibly(() => this.#shellText(first, around));
        }
        return SILENCE;
      }
      case ".":
      case "source":
        return this.#sourced(args, around);
      case "alias":
        for (const word of args) {
          this.#alias(word, around);
        }
        return SILENCE;
      case "set": {
        const from = args.findIndex((word) => textOf(word) === "--");
        if (from >= 0) {
          around.said.positional = [args.slice(from + 1)];
        }
        return SILENCE;
      }
      case "shift": {
        const by = Number(textOf(args[0] ?? ["1"]) ?? 1);
        around.said.positional = around.said.positional?.map((fields) =>
          fields.slice(by)
        );
        return SILENCE;
      }
      case "read":
      case "mapfile":
      case "readarray":
        this.#taken(name, args, around);
        return SILENCE;
      case "find":
      case "fd":
      case "fdfind":
        this.#finds(args, around);
        break;
      case "gxargs":
      case "xargs":
        return this.#fed(name, XARGS, args, around);
      case "parallel":
        return this.#fed(name, PARALLEL, args, around);
      case "script":
      case "su":
        return this.#switched(name, args, around);
      default:
        if (DECLARES.has(name)) {
          this.#declared(args, around);
        }
    }
    return this.#printed(name, args, around);
  }

  /** `env`, `sudo` and the rest: the command after their own options. */
  #runner(name: string, runner: Runner, args: Ran, around: Around): Prints {
    const text = optionValue(args, name.endsWith("env") ? "S" : "", [
      "split-string",
    ]);
    if (text) {
      return this.text(this.#line([text.value], args.slice(text.next)), around);
    }
    if (
      (name === "command" || name === "builtin") &&
      LOOKS_UP.test(textOf(args[0] ?? []) ?? "")
    ) {
      return lookedUp(args.slice(1));
    }
    const starts = commandAt(args, runner);
    if (starts.length === 0) {
      return (name === "sudo" || name === "doas") &&
        args.some((word) => AS_SHELL.test(textOf(word) ?? ""))
        ? this.#shellReads(name, around)
        : SILENCE;
    }
    return once(
      starts.flatMap((start) => {
        const inner = args.slice(start);
        if (name === "flock" && RUNS_TEXT.test(textOf(inner[0] ?? []) ?? "")) {
          return this.#shellText(inner[1] ?? [], around);
        }
        const whole = args
          .slice(0, start)
          .some((word) => BY_ITSELF.test(textOf(word) ?? ""));
        // `watch` hands its words to a shell as one text, unless told not to.
        return name === "watch" && !whole
          ? this.#shellText(asOne(inner), around)
          : this.run(inner, around);
      })
    );
  }

  #shell(name: string, args: Ran, around: Around): Prints {
    const at = args.findIndex((word) => RUNS_TEXT.test(textOf(word) ?? ""));
    const [start] = commandAt(args, SHELL_OPTIONS);
    if (at >= 0 && (start === undefined || at < start)) {
      const [script, , ...positional] = args.slice(start ?? args.length);
      const said: Said = {
        ...around.said,
        positional: [positional],
      };
      return script ? this.#shellText(script, { ...around, said }) : SILENCE;
    }
    const file = start === undefined ? undefined : args[start];
    const reading = args
      .slice(0, start)
      .some((word) => READS_ALL.test(textOf(word) ?? ""));
    if (args.some((word) => RUNS_NOTHING.test(textOf(word) ?? ""))) {
      return [[outputGap(name)]];
    }
    if (!file || reading || STANDARD_INPUT.has(textOf(file) ?? "")) {
      return this.#shellReads(name, around);
    }
    return this.#file(file, args.slice((start ?? 0) + 1), around);
  }

  #sourced(args: Ran, around: Around): Prints {
    const [file, ...rest] = args;
    if (!file) {
      return SILENCE;
    }
    return STANDARD_INPUT.has(textOf(file) ?? "")
      ? this.#shellReads("source", around)
      : this.#file(file, rest, around);
  }

  /** A script a shell is told to run: what `<(…)` prints is read, and a file's is not. */
  #file(file: Word, positional: Ran, around: Around): Prints {
    const [only] = file;
    if (file.length === 1 && only && !isText(only) && only.prints) {
      for (const print of only.prints) {
        this.#shellText(print, {
          ...around,
          said: { ...around.said, positional: [positional] },
        });
      }
    }
    return [[outputGap(shown(file))]];
  }

  /** `su -c text` and `script -c text`; with no text each is a shell. */
  #switched(name: string, args: Ran, around: Around): Prints {
    const text = optionValue(args, "c", ["command"]);
    if (text) {
      return this.#shellText(text.value, around);
    }
    return this.#shellReads(name, around);
  }

  #alias(word: Word, { said }: Around): void {
    const [first] = word;
    const [start, name] =
      (first !== undefined && isText(first) && NAMES.exec(first)) || [];
    if (start && name) {
      const value = [String(first).slice(start.length), ...word.slice(1)];
      said.aliases.set(name, value);
    }
  }

  #declared(args: Ran, around: Around): void {
    for (const word of args) {
      const [first] = word;
      const [start, name, append] =
        (first !== undefined && isText(first) && ASSIGNS.exec(first)) || [];
      // One a word was put together to say (`export "$name=x"`); the rest
      // were set as they were read.
      if (start && name && word.length > 1) {
        this.#set(
          name,
          [[[String(first).slice(start.length), ...word.slice(1)]]],
          around,
          { append: append === "+" }
        );
      }
    }
  }

  /** `read`, `mapfile`: the variables they fill with what they are handed. */
  #taken(name: string, args: Ran, around: Around): void {
    const [start] = commandAt(args, {
      short: name === "read" ? "adinNptu" : "dnOsuCc",
    });
    const named = args
      .slice(start ?? args.length)
      .map((word) => textOf(word))
      .filter((one) => one !== undefined);
    const array = name === "read" ? optionValue(args, "a", []) : undefined;
    const names = [
      ...named,
      ...(array ? [textOf(array.value) ?? "REPLY"] : []),
    ];
    const lines = (around.reads ?? [[dataGap("read")]]).flatMap(linesOf);
    for (const one of names.length > 0
      ? names
      : [name === "read" ? "REPLY" : "MAPFILE"]) {
      const text = `$${one}`;
      const ways = lines.flatMap((line): readonly Fields[] => {
        if (textOf(line) === undefined) {
          return [[[dataGap(text)]]];
        }
        const { fields } = split(line);
        return [[line], fields, ...fields.map((field) => [field])];
      });
      this.#set(one, ways, around, { maybe: true });
    }
  }

  /** The commands `find` and `fd` run on what they find. */
  #finds(args: Ran, around: Around): void {
    for (const [index, word] of args.entries()) {
      if (!FINDS_RUN.has(textOf(word) ?? "")) {
        continue;
      }
      const rest = args.slice(index + 1);
      const end = rest.findIndex((one) =>
        [";", "+"].includes(textOf(one) ?? "")
      );
      const command = end < 0 ? rest : rest.slice(0, end);
      this.run(
        command.map((one) => put(one, "{}", [dataGap("{}", false)])),
        around
      );
    }
  }

  /** `xargs`, `parallel`: the command after their options, filled in with what they are handed. */
  #fed(name: string, runner: Runner, args: Ran, around: Around): Prints {
    const listed = args.findIndex((word) => LISTED.test(textOf(word) ?? ""));
    const own = listed < 0 ? args : args.slice(0, listed);
    const [start = own.length] = commandAt(own, runner);
    const command = own.slice(start);
    const handed =
      listed < 0
        ? (around.reads ?? [[dataGap(`<${name} input>`)]]).flatMap(linesOf)
        : args
            .slice(listed + 1)
            .filter((word) => !LISTED.test(textOf(word) ?? ""));
    const items = once(
      handed.map((line): Word =>
        textOf(line) === undefined ? [dataGap(`<${name} input>`)] : line
      )
    );
    if (command.length === 0) {
      // `parallel` runs its input; `xargs` echoes it.
      for (const item of name === "parallel" ? items : []) {
        this.#shellText(item, around);
      }
      return [[outputGap(name)]];
    }
    const filled = filledIn(command, items, markIn(name, own.slice(0, start)));
    for (const words of filled) {
      if (name === "parallel") {
        this.#shellText(asOne(words), { ...around, reads: undefined });
      } else {
        this.run(words, { ...around, reads: undefined });
      }
    }
    return [[outputGap(name)]];
  }

  // ---- what a command prints

  #printed(name: string, args: Ran, around: Around): Prints {
    const operands = args.filter((word) => {
      const text = textOf(word);
      return !(text?.startsWith("-") || NUMBER.test(text ?? ""));
    });
    if (SILENT.has(name)) {
      return SILENCE;
    }
    if (PRINTS_DATA.has(name)) {
      return [[dataGap(name)]];
    }
    if (PASSES_ON.has(name) && (operands.length === 0 || name === "tee")) {
      // With nothing said of its input, it is whatever is typed there.
      const reads = around.reads ?? [[outputGap(name)]];
      return name === "cat" || name === "tee"
        ? reads
        : once([...reads, ...reads.flatMap(linesOf)]);
    }
    if (PRINTS_PATH.has(`${name} ${textOf(args[0] ?? []) ?? ""}`)) {
      return [[dataGap(name)]];
    }
    switch (name) {
      case "echo": {
        const from = args.findIndex(
          (word) => !ECHO_OPTION.test(textOf(word) ?? "")
        );
        const said = asOne(from < 0 ? [] : args.slice(from));
        const escapes = args
          .slice(0, Math.max(from, 0))
          .some((word) => textOf(word)?.includes("e"));
        return once([
          [...said, "\n"],
          ...(escapes
            ? [
                [
                  ...said.map((one) => (isText(one) ? unescaped(one) : one)),
                  "\n",
                ],
              ]
            : []),
        ]);
      }
      case "printf":
        return this.#formatted(args, around);
      case "type":
      case "which":
        return lookedUp(operands);
      case "dirname":
        return operands.every((word) => !shown(word).startsWith("-"))
          ? [[dataGap(name)]]
          : [[outputGap(name)]];
      default:
        return [[outputGap(name)]];
    }
  }

  #formatted(args: Ran, around: Around): Prints {
    const into = optionValue(args, "v", []);
    const [format, ...values] = into ? args.slice(into.next) : args;
    const pattern = format && textOf(format);
    if (pattern === undefined) {
      return [[outputGap("printf")]];
    }
    const print: Piece[] = [];
    const left = [...values];
    do {
      let at = 0;
      for (const { 0: sign, index } of pattern.matchAll(PRINTF_PART)) {
        print.push(unescaped(pattern.slice(at, index)));
        at = index + sign.length;
        print.push(...(sign === "%%" ? ["%"] : (left.shift() ?? [])));
      }
      print.push(unescaped(pattern.slice(at)));
      // It starts over while words are left, where it takes any.
    } while (left.length > 0 && left.length < values.length);
    if (into) {
      this.#set(textOf(into.value) ?? "", [[print]], around);
      return SILENCE;
    }
    return [print];
  }

  /** The functions and aliases the line defines and never calls: a later line may. */
  uncalled(around: Around): void {
    const { aliases, functions } = around.said;
    const read = [
      ...[...functions].map(([name, body]) => ({
        name,
        run: (inside: Around) => this.#node(body, inside),
      })),
      ...[...aliases].map(([name, text]) => ({
        name: `alias ${name}`,
        run: (inside: Around) => this.text(this.#asText(text), inside),
      })),
    ];
    for (const { name, run: body } of read) {
      if (this.#called.has(name)) {
        continue;
      }
      const before = new Set(this.ran.keys());
      this.#possibly(() =>
        body({
          ...around,
          said: { ...around.said, calling: new Set([name]) },
        })
      );
      for (const [key, [head]] of this.ran) {
        // What it runs of what it will be handed, nothing here says.
        if (!before.has(key) && head && textOf(programOf(head)) === undefined) {
          this.ran.delete(key);
        }
      }
    }
  }
}

/** What reading the file `word` names gives: what `<(…)` prints, or a file's text. */
const readFrom = (word: Word): Prints => {
  const [only] = word;
  return only !== undefined && !isText(only) && only.prints
    ? only.prints
    : [[dataGap(shown(word))]];
};

/** What `command -v name` and `which name` print: the name, or its path. */
const lookedUp = (names: Ran): Prints =>
  names.length === 0
    ? [[outputGap("which")]]
    : once(
        names.flatMap((name) => [
          name,
          [dataGap(shown(name), false), "/", ...name],
        ])
      );

/** What stands for an item in the command `xargs` or `parallel` runs, by its `options`; none where items go behind it. */
const markIn = (name: string, options: Ran): string | undefined => {
  const into = optionValue(options, "I", ["replace"]);
  if (into) {
    return textOf(into.value);
  }
  return name === "parallel" ||
    options.some((word) => ["-i", "--replace"].includes(textOf(word) ?? ""))
    ? "{}"
    : undefined;
};

/** `command` as it is run on `items`: with each in the place of `mark`, or behind it, all at once and one by one. */
const filledIn = (
  command: Ran,
  items: readonly Word[],
  mark: string | undefined
): readonly Ran[] => {
  if (
    mark !== undefined &&
    command.some((word) => shown(word).includes(mark))
  ) {
    return items.map((item) =>
      command.map((word) => put(word, mark, unsplit(item)))
    );
  }
  const each = items.map((item) => split(item).fields);
  return [
    [...command, ...each.flat()],
    ...(items.length > 1 ? each.map((fields) => [...command, ...fields]) : []),
  ];
};

/** The value of the short option `letter`, or a long one of `names`, in a program's words, and where the words after it start. */
const optionValue = (
  args: Ran,
  letter: string,
  names: readonly string[]
): { next: number; value: Word } | undefined => {
  for (const [index, word] of args.entries()) {
    const [first = ""] = word;
    if (first === "--") {
      return;
    }
    const inside = isText(first) ? valueFrom(first, letter, names) : undefined;
    const next = args[index + 1];
    if (inside === undefined || !isText(first)) {
      continue;
    }
    if (inside < first.length || word.length > 1) {
      return {
        next: index + 1,
        value: [first.slice(inside), ...word.slice(1)],
      };
    }
    if (next) {
      return { next: index + 2, value: next };
    }
  }
};

/** Where in `text` the value of the option it is starts, its end where the value is the next word; none where it isn't one of `letter` or `names`. */
const valueFrom = (
  text: string,
  letter: string,
  names: readonly string[]
): number | undefined => {
  if (names.some((name) => text.startsWith(`--${name}`))) {
    return text.includes("=") ? text.indexOf("=") + 1 : text.length;
  }
  const at = letter && SHORT_OPTION.test(text) ? text.indexOf(letter) : -1;
  return at > 0 ? at + 1 : undefined;
};

/**
 * Where in a program's words (`args`) the command it runs starts, past its
 * own options: each place it may, where a word can't be told.
 */
const commandAt = (args: Ran, runner: Runner, from = 0): readonly number[] => {
  const at = pastOptions(args, runner, from) + (runner.operands ?? 0);
  if (at >= args.length) {
    return [];
  }
  const [first = ""] = args[at] ?? [];
  // A word that may be nothing, or an option: what follows it may be it too.
  return isText(first) || !first.many
    ? [at]
    : [at, ...commandAt(args, { ...runner, operands: 0 }, at + 1)];
};

/** Where the words behind a program's options, and behind the variables it sets, start, from the word at `from` on. */
const pastOptions = (args: Ran, runner: Runner, from: number): number => {
  let options = true;
  for (let at = from; at < args.length; at += 1) {
    const word = args[at] ?? [];
    const [first = ""] = word;
    const lead = isText(first) ? first : "";
    if (options && lead === "--") {
      options = false;
    } else if (options && OPTION.test(lead)) {
      at += Number(takesNext(lead, word.length === 1, runner));
    } else if (!(runner.assigns && ASSIGNS.test(lead))) {
      return at;
    }
  }
  return args.length;
};

/** Whether the option `text` takes the next word for its value. */
const takesNext = (
  text: string,
  whole: boolean,
  { long = [], short = "" }: Runner
): boolean => {
  if (!whole) {
    return false;
  }
  if (text.startsWith("--")) {
    return long.includes(text.slice(2));
  }
  const letters = text.slice(1);
  const at = [...letters].findIndex((letter) => short.includes(letter));
  return at >= 0 && at === letters.length - 1;
};

/** How long one line is read before the rest of it is taken as any, as the whole process waits on it. */
// @limit measured: the longest script of this repository (136 KB, more than Linux takes as one argument) takes half a second, 1.6 at worst on a loaded machine, and the parser takes up to 19 over a line that never closes what it opens (webpro-nl/unbash#36)
const LONGEST_READING_MS = 2000;

/** What `work` runs in, for its time limit alone: it is this module's own code, reached through the one name there. */
const timed = vm.createContext({ work: (): void => undefined });
const WORK = new vm.Script("work()");

/** Runs `work` to its end, or gives it up where it stands once {@link LONGEST_READING_MS} have passed: whether it ended. */
const readInTime = (work: () => void): boolean => {
  timed.work = work;
  try {
    WORK.runInContext(timed, { timeout: LONGEST_READING_MS });
    return true;
  } catch (error) {
    if (errnoCode(error) !== "ERR_SCRIPT_EXECUTION_TIMEOUT") {
      throw error;
    }
    return false;
  }
};

/** The lines given up for their time, by hash: each would take as long again. */
const gaveUp = new Set<ReturnType<typeof Bun.hash>>();

/** What a line runs and opens. */
export interface LineRead {
  /** The functions it defines, by name. */
  readonly defines: ReadonlySet<string>;
  readonly opened: readonly Opened[];
  /** Every command it runs, each once. A part that may be any is a command of one gap, as is a line that can't be read whole. */
  readonly ran: readonly Ran[];
}

/** {@link LineRead} of `line`. */
export const lineRead = (line: string): LineRead => {
  const unread: Ran = [[{ ...outputGap(line), unread: true }]];
  if (gaveUp.has(Bun.hash(line))) {
    return { defines: new Set(), opened: [], ran: [unread] };
  }
  const reading = new Reading();
  const around: Around = {
    depth: 0,
    reads: undefined,
    said: {
      aliases: new Map(),
      calling: new Set(),
      functions: new Map(),
      positional: undefined,
      variables: new Map(),
    },
  };
  let whole = false;
  try {
    whole = readInTime(() => {
      reading.text(line, around);
      reading.uncalled(around);
    });
    if (!whole) {
      gaveUp.add(Bun.hash(line));
    }
  } catch (error) {
    if (!(error instanceof TooMuch)) {
      throw error;
    }
  }
  return {
    defines: new Set(around.said.functions.keys()),
    opened: [...reading.opened.values()],
    ran: [...reading.ran.values(), ...(whole ? [] : [unread])],
  };
};

/** Every command `line` runs ({@link LineRead}). */
export const commandsIn = (line: string): readonly Ran[] => lineRead(line).ran;
