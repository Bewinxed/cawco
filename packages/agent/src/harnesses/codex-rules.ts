/**
 * The person's own Codex rules (`prefix_rule` in `*.rules`), held to every
 * command a line runs (command-line.ts). Codex holds them itself, to a line
 * that is plain words joined by `&&`, `||`, `;` and `|`, and to nothing in any
 * other (codex 0.180.0, core/src/exec_policy.rs
 * `commands_for_exec_policy_for_platform`). CawCo's hook (codex-hook.ts) asks
 * here about each command of the line, the plain ones too: Codex tells its
 * client nothing of one it refuses
 * (https://github.com/openai/codex/issues/70624).
 *
 * Codex reads the rules and matches them: `codex execpolicy check` says what
 * the files say of a command, and the same command, on a file that puts the
 * rules' calls in a list and fails with it, says what rules there are
 * ({@link rulesIn}). That list picks the commands worth asking about, so one
 * no rule could be about starts no process, and it answers for a command part
 * of which the line doesn't say, which Codex can't be asked about.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, isAbsolute, join } from "node:path";
import { runCaptured } from "@cawco/core/run-captured";
import { hostEnvironment } from "@cawco/core/session-env";
import { refusedCallWords } from "@cawco/core/words/refused-calls";
import { Effect, Schema } from "effect";
import { fromPromise, type Rejected } from "../rejected";
import { commandsIn } from "./command-line";
import {
  mayBe,
  spellingsOf,
  startsWith,
  unsaidIn,
  wordsOf,
} from "./command-match";
import type { Ran } from "./command-words";

/** What names each file codex-home.ts `keepOwnRules` writes, before the name of the person's own. */
export const OWN_RULES = "yours-";

/** Codex's rules for every person of a machine (its config/src/loader `system_config_toml_file`). */
export const SYSTEM_RULES = "/etc/codex/rules";

/** One rule that forbids a command or asks about it. */
interface CodexRule {
  /** Any letter case matches (`canonical_matching`). */
  readonly anyCase: boolean;
  readonly decision: "forbidden" | "prompt";
  readonly file: string;
  readonly justification: string;
  /** The words it starts with, each what it may be there. */
  readonly pattern: readonly (readonly string[])[];
}

/** What the rules say of a command: `why` names the rule, for the person and the model. */
export interface CodexRuling {
  readonly effect: "ask" | "deny";
  readonly why: string;
}

/** Codex's rules could not be read, or held to a command. */
export class CodexRulesError extends Schema.TaggedError<CodexRulesError>()(
  "CodexRulesError",
  { why: Schema.String }
) {
  override get message(): string {
    return this.why;
  }
}

const rulesFiles = (home: string): readonly string[] =>
  [join(home, "rules"), SYSTEM_RULES].flatMap((dir) =>
    existsSync(dir)
      ? readdirSync(dir)
          .filter((name) => name.endsWith(".rules"))
          .sort()
          .map((name) => join(dir, name))
      : []
  );

/** A file that says no such thing holds no rule this is about. */
export const HOLDS_BACK = /forbidden|prompt/u;
const INDENTED = /^(?=.*\S)/gmu;
const MARK = "CAWCO_RULES";

/** The rules of `texts` as one Starlark file that fails with them in a list, each with its file's place in `texts`. */
const listing = (texts: readonly string[]): string =>
  [
    ...texts.map(
      (text, index) =>
        `def _file${index}(prefix_rule, network_rule, host_executable):
    pass
${text.replaceAll(INDENTED, "    ")}
`
    ),
    `_said = []
def _of(file):
    def rule(pattern, decision = "allow", match = None, not_match = None, justification = None, canonical_matching = None):
        if decision != "allow":
            words = [[one] if type(one) == "string" else one for one in pattern]
            _said.append([file, decision, justification or "", "any case" if canonical_matching else "", words])
    return rule
def _none(*args, **named):
    pass
`,
    ...texts.map(
      (_text, index) => `_file${index}(_of("${index}"), _none, _none)`
    ),
    `fail("${MARK}" + str(_said))
`,
  ].join("\n");

const LISTED = new RegExp(`fail: ${MARK}(\\[.*\\])$`, "mu");
const CAUSE = /Caused by:\s*(?:starlark error: )?(?:error: )?(.+)/u;
/** The escapes Starlark writes a string with that JSON doesn't read. */
const ESCAPE = /\\(?:x([0-9a-f]{2})|U([0-9a-f]{8})|(.))/gu;
const Listed = Schema.Array(
  Schema.Tuple([
    Schema.String,
    Schema.String,
    Schema.String,
    Schema.String,
    Schema.Array(Schema.Array(Schema.String)),
  ])
);
const decodeListed = Schema.decodeUnknownEffect(Schema.fromJsonString(Listed));

const jsonOf = (starlark: string): string =>
  starlark.replaceAll(
    ESCAPE,
    (all, byte?: string, wide?: string, other?: string) => {
      const code = byte ?? wide;
      if (code !== undefined) {
        return JSON.stringify(
          String.fromCodePoint(Number.parseInt(code, 16))
        ).slice(1, -1);
      }
      return other === "'" ? "'" : all;
    }
  );

/** The command-line of `codex execpolicy check` over `files`, run to its end. */
const checked = (
  codex: string,
  home: string,
  files: readonly string[],
  words: readonly string[]
) =>
  fromPromise(() =>
    runCaptured(
      [
        codex,
        "execpolicy",
        "check",
        "--resolve-host-executables",
        ...files.flatMap((file) => ["--rules", file]),
        "--",
        ...words,
      ],
      { env: { ...hostEnvironment(), CODEX_HOME: home } }
    )
  );

/** The rules already listed, by the texts they stand in: a text read once is not read again. */
const listed = new Map<string, readonly CodexRule[]>();

/** Each rule of `files` that forbids a command or asks about it, as Codex reads them. */
const rulesIn = Effect.fn("codexRulesIn")(function* (
  codex: string,
  home: string,
  files: readonly string[]
) {
  const read = files
    .map((file) => ({ file, text: readFileSync(file, "utf8") }))
    .filter(({ text }) => HOLDS_BACK.test(text));
  if (read.length === 0) {
    return [];
  }
  const key = JSON.stringify(read);
  const known = listed.get(key);
  if (known) {
    return known;
  }
  const { stderr } = yield* Effect.acquireUseRelease(
    fromPromise(() => mkdtemp(join(tmpdir(), "codex-rules-"))),
    (dir) =>
      Effect.gen(function* () {
        const file = join(dir, "listing.rules");
        yield* fromPromise(() =>
          writeFile(file, listing(read.map(({ text }) => text)))
        );
        return yield* checked(codex, home, [file], ["true"]);
      }),
    (dir) =>
      fromPromise(() => rm(dir, { force: true, recursive: true })).pipe(
        Effect.ignore
      )
  );
  const [, said] = LISTED.exec(stderr) ?? [];
  if (said === undefined) {
    // What Codex can't read is under "Caused by:", its first line the error.
    const [, cause = stderr] = CAUSE.exec(stderr) ?? [];
    return yield* new CodexRulesError({ why: cause.trim() });
  }
  const rows = yield* decodeListed(jsonOf(said)).pipe(
    Effect.mapError(({ message }) => new CodexRulesError({ why: message }))
  );
  const rules = rows.map(
    ([at, decision, justification, anyCase, pattern]): CodexRule => ({
      anyCase: anyCase !== "",
      decision: decision === "forbidden" ? decision : "prompt",
      file: read[Number(at)]?.file ?? "",
      justification,
      pattern,
    })
  );
  listed.set(key, rules);
  return rules;
});

const Checked = Schema.fromJsonString(
  Schema.Struct({ decision: Schema.optional(Schema.String) })
);
const decodeChecked = Schema.decodeUnknownEffect(Checked);

const inOneCase = (text: string): string =>
  text.normalize("NFD").toLowerCase().normalize("NFD");

/** Every way `pattern`'s words may be picked, one of each. */
const picked = (
  pattern: CodexRule["pattern"]
): readonly (readonly string[])[] =>
  pattern.reduce<readonly (readonly string[])[]>(
    (ways, words) => ways.flatMap((way) => words.map((word) => [...way, word])),
    [[]]
  );

/** Whether `rule` could name the command `words`, whatever the file says of the paths its program has. */
const couldName = ({ pattern }: CodexRule, words: readonly string[]): boolean =>
  pattern.every((ones, at) => {
    const word = words[at];
    return (
      word !== undefined &&
      ones.some((one) => {
        const [is, said] = [inOneCase(one), inOneCase(word)];
        return is === said || (at === 0 && is === basename(said));
      })
    );
  });

/** `ran` as Codex is asked about it. It finds a program by its whole path itself, and holds a file to the paths it lists. */
const askedAs = (ran: Ran): readonly Ran[] => {
  const [name = ""] = wordsOf(ran);
  return spellingsOf(ran).filter(
    (one) => !isAbsolute(name) || wordsOf(one)[0] === name
  );
};

const saidOf = ({ file, justification, pattern }: CodexRule) => {
  const name = basename(file);
  const words = pattern.map((ones) => ones.join("|")).join(" ");
  return {
    rule: justification ? `${words} (“${justification}”)` : words,
    where: refusedCallWords.codexSource(
      name.startsWith(OWN_RULES)
        ? { file: name.slice(OWN_RULES.length), whose: "person" }
        : {
            file: name,
            whose: file.startsWith(SYSTEM_RULES) ? "machine" : "account",
          }
    ),
  };
};

/** What the rules a session of Codex home `home` runs under say of the command line `line`: a denial before an ask, and a rule that covers a command before one that only may. */
export const codexRuling = Effect.fn("codexRuling")(function* (
  codex: () => Promise<string>,
  home: string,
  line: string
): Effect.fn.Return<CodexRuling | undefined, CodexRulesError | Rejected> {
  const files = rulesFiles(home);
  if (!files.some((file) => HOLDS_BACK.test(readFileSync(file, "utf8")))) {
    return;
  }
  const bin = yield* fromPromise(codex);
  const rules = yield* rulesIn(bin, home, files);
  if (rules.length === 0) {
    return;
  }
  const ran = commandsIn(line).flatMap(askedAs);
  const asked = ran.flatMap((one) => {
    const words = wordsOf(one);
    const about = rules.filter((rule) => couldName(rule, words));
    return about.length > 0 ? [{ about, words }] : [];
  });
  const decided = yield* Effect.forEach(
    asked,
    ({ about, words }) =>
      Effect.gen(function* () {
        const { stderr, stdout } = yield* checked(bin, home, files, words);
        const { decision } = yield* decodeChecked(stdout).pipe(
          Effect.mapError(() => new CodexRulesError({ why: stderr.trim() }))
        );
        const rule = about.find((one) => one.decision === decision) ?? about[0];
        return decision === undefined || decision === "allow" || !rule
          ? []
          : [{ decision, rule }];
      }),
    { concurrency: "unbounded" }
  );
  const covering = decided.flat();
  const unsaid = ran.filter((one) => unsaidIn(one) !== undefined);
  for (const effect of ["deny", "ask"] as const) {
    const about = (decision: string) =>
      (decision === "forbidden") === (effect === "deny");
    const covers = covering.find(({ decision }) => about(decision));
    if (covers) {
      const said = saidOf(covers.rule);
      return {
        effect,
        why:
          effect === "deny"
            ? refusedCallWords.byRule([said])
            : refusedCallWords.askedByRule(said),
      };
    }
    for (const rule of rules.filter(({ decision }) => about(decision))) {
      const patterns = picked(rule.pattern).map(startsWith);
      const may = unsaid.find((one) =>
        patterns.some((pattern) => mayBe(one, pattern))
      );
      if (may) {
        return {
          effect,
          why: refusedCallWords.commandUntold(
            saidOf(rule),
            unsaidIn(may) ?? { text: line }
          ),
        };
      }
    }
  }
});
