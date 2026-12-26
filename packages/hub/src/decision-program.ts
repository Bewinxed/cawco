/**
 * A decision page's program (Projects spec §5.8): an OpenUI Lang program
 * over CawCo's decision library (`@cawco/core/decisions-library`), which a
 * session passes to `artifact_create` as `program` (or writes as `page.oui`
 * beside its media) and revises with `artifact_update`'s `statements`,
 * merged by name with lang-core's `mergeStatements`.
 *
 * A page's program may also be an agent's block kept as an artifact
 * (tsk-330): the parser is chosen by the library the program is written
 * over, read from its root (core inline-blocks.ts `programLibraryOf`), and a
 * block's is checked as a block ({@link checkBlock}); the rest of this
 * header is a decision page's.
 *
 * - Parsed with lang-core's parser over the library's generated schema
 *   (`@cawco/core/decisions-spec`), as the page's host draws it.
 * - A component the library does not have is dropped and named, never
 *   drawn; any other mistake the parser reports is refused in its own words.
 * - Picks are kept by id, so ids are checked: every decision's is lowercase
 *   and its own on the page, every option's its own in its decision, and an
 *   `after` on the same page names a decision the page has.
 * - Every decision names its kind (core decides.ts), and a `look` one gives
 *   each option a picture (Image, Canvas, or Preview of the real element
 *   live): a choice of how something looks reaches the person drawn, never
 *   told.
 * - A Dials piece's every control is one the panel draws (core
 *   dial-config.ts): a spring, a curve or any shape it doesn't read is
 *   refused, named with its panel, its path and its kind.
 * - It cannot run code or reach the network: no Query, Mutation, `$state`
 *   or action step, and no URL or markup in its words (a Diagram's Mermaid
 *   is Pele's to escape, its links and images off).
 * - Its words are drawn in the house's sans face, so a sign that face
 *   doesn't draw (core house-faces.ts `undrawn`) is refused, named with its
 *   card and its string: a stand-in glyph or an emoji would show as an empty
 *   box or in a face that isn't the house's. Writing in a script the face
 *   lacks (Arabic, Japanese) passes, drawn in the reader's own font.
 *
 * The host page around it ({@link programHost}) is the hub's: the program
 * in a script tag the host bundle reads (agent `decision-host/`), served at
 * the artifact's route with the overlay, whose page hash is the program's.
 */

import blocksSpec from "@cawco/core/blocks-spec";
import type { Kind } from "@cawco/core/decides";
import { DECISION_ID } from "@cawco/core/decision-id";
import { type ProgramRead, readProgram } from "@cawco/core/decisions";
import {
  AFTER_REF,
  type DecisionComponentName,
} from "@cawco/core/decisions-library";
import spec from "@cawco/core/decisions-spec";
import { DRAWN_CONTROLS, dialsOfConfig } from "@cawco/core/dial-config";
import {
  facePreloads,
  named,
  SANS_FAMILY,
  undrawn,
} from "@cawco/core/house-faces";
import { CARDS_HOST } from "@cawco/core/house-root";
import { blockFile, programLibraryOf } from "@cawco/core/inline-blocks";
import { nulIn } from "@cawco/core/nul";
import { listWithin, TOOL_ANSWER_CHARS } from "@cawco/core/prompt-budget";
import { type PageLinks, programReferences } from "@cawco/core/reference-faces";
import { unhandled } from "@cawco/core/unhandled";
import { cutShort } from "@cawco/core/words/helpers";
import { transcriptWords } from "@cawco/core/words/transcript";
import { quoteAround } from "@cawco/providers/quote";
import {
  type ASTNode,
  createParser,
  type ElementNode,
  mergeStatements,
  parseExpression,
  split,
  tokenize,
} from "@openuidev/lang-core";
import { Predicate } from "effect";
import { ElysiaStatus, problem } from "elysia";

process.env.OPENUI_TELEMETRY_DISABLED = "1";
process.env.DO_NOT_TRACK = "1";

/** The program's file beside the page, in the artifact's folder and the project's `decisions/<name>/`. */
export const PROGRAM_FILE = "page.oui";

/** The longest program a page may be. Our bound: 21 cards with their media are about 20 KiB. */
// @limit measured: the largest update of a page artifact is 804 KiB, an upper bound for the program field (artifact_updates on build-box, 2026-11-26)
export const PROGRAM_MAX = 128 * 1024;

/** Where the host page's bundle is served on every preview origin (hub decision-host.ts). */
export const DECISION_ASSETS = "/__cawco/decision/";

const parser = createParser(spec.schema, spec.root);
/** A kept block's parser (core views-library.ts `blockLibrary`, tsk-330): a page whose root is a Column is a block's program. */
const blockParser = createParser(blocksSpec.schema, blocksSpec.root);

const URL_LIKE =
  /[a-z][a-z0-9+.-]*:\/\/|(?:^|[\s"'(])(?:data|javascript|vbscript|mailto|blob|file|tel):|(?:^|[\s"'(/])www\.[a-z0-9-]+\./iu;
const MARKUP = /<\s*\/?\s*[a-z!][^>]*>/iu;
const CLOUD_MARKER = "]]>openui:";
const ACTIONS = new Set(["OpenUrl", "ToAssistant", "Run", "Set", "Reset"]);
/** lang-core's token kinds this reads (tokens.ts `T`, a const enum). */
const TOKEN = { Type: 17, BuiltinCall: 35 } as const;
const STATEMENT = /^([A-Za-z_$][\w$]*)\s*=/u;

/** What a program is once checked: its text, what it says, and the components it drops. */
interface CheckedProgram {
  dropped: string[];
  program: string;
  read: ProgramRead;
}

/** A program that could not be kept, under the code of its cause, every reason in a sentence. */
const programRefusal = <const Code extends string>(
  code: Code,
  problems: string[]
) => {
  const unique = [...new Set(problems)];
  return problem(422, {
    code,
    detail:
      unique.length === 1
        ? (unique[0] ?? "")
        : `The program has ${unique.length} problems:\n- ${listWithin(unique, TOOL_ANSWER_CHARS, "\n- ")}`,
  });
};

const isElement = (value: unknown): value is ElementNode =>
  typeof value === "object" &&
  value !== null &&
  "type" in value &&
  value.type === "element";

/** The library a program is written over (core inline-blocks.ts `programLibraryOf`): its refusals speak of it. */
type Library = ReturnType<typeof programLibraryOf>;

/** Why one of its words can't stand: a URL or markup, said for its library; null when it can. A Diagram's Mermaid is Pele's to escape. */
const wordProblem = (
  value: string,
  prop: string,
  component: string,
  library: Library
): string | null => {
  if (component === "Diagram" && prop === "mermaid") {
    return null;
  }
  const quoted = cutShort(value, 60);
  if (URL_LIKE.test(value)) {
    return library === "block"
      ? transcriptWords.blockUrlRefused(quoted)
      : `“${quoted}” is a URL: a decision page reaches no network; show the thing with Image, Canvas or Preview.`;
  }
  if (!MARKUP.test(value)) {
    return null;
  }
  return library === "block"
    ? transcriptWords.blockMarkupRefused(quoted)
    : `“${quoted}” holds markup: a page's words are plain.`;
};

/** Its words that point outside the page or hold markup. */
const unsafeWords = (root: ElementNode | null, library: Library): string[] => {
  const found: string[] = [];
  const look = (value: unknown, prop: string, component: string): void => {
    if (typeof value === "string") {
      const misfit = wordProblem(value, prop, component, library);
      if (misfit) {
        found.push(misfit);
      }
    } else if (Array.isArray(value)) {
      for (const each of value) {
        look(each, prop, component);
      }
    } else if (isElement(value)) {
      for (const [name, held] of Object.entries(value.props)) {
        look(held, name, value.typeName);
      }
    }
  };
  look(root, "", "");
  return found;
};

/** Props that name things rather than draw words: ids, references, files, and a component's look. */
const UNDRAWN_PROPS = new Set([
  "id",
  "after",
  "file",
  "alt",
  "artifact",
  "stories",
  "variant",
  "tone",
  "justify",
  "align",
]);
/** The components whose props a fault names by the prop alone ("its label"). */
const CARD_PARTS: ReadonlySet<string> = new Set<DecisionComponentName>([
  "Decisions",
  "Section",
  "Decision",
  "Option",
]);

/** Where a string stands, as a fault names it: its card and option, or the page's title or a Section's. */
interface WordsAt {
  decision?: string;
  option?: string;
  section?: string;
}

/** Why one string can't stand in the house face: the signs it lacks, where the string is, and what to write; null when it can. */
const glyphProblem = (
  value: string,
  prop: string,
  component: string,
  at: WordsAt
): string | null => {
  const missing = undrawn(value);
  const [first] = missing;
  if (!first) {
    return null;
  }
  const where = [
    at.decision ? `Decision "${at.decision}"` : null,
    at.option ? `option "${at.option}"` : null,
    !at.decision && at.section ? `Section "${at.section}"` : null,
  ].filter(Boolean);
  const what = CARD_PARTS.has(component)
    ? `its ${prop}`
    : `a ${component}'s ${prop}`;
  const lead =
    where.length > 0 ? `${where.join(", ")}: ${what}` : `The page's ${prop}`;
  const chars = missing.map(named).join(", ");
  return `${lead} “${quoteAround(value, value.indexOf(first))}” holds ${chars}, which ${SANS_FAMILY}, the page's face, doesn't draw: it would show as an empty box or in another face. Say what it stands for in words (an icon by its name, like "paperclip"), or leave it out.`;
};

/** Where an element's words stand: in its own card, option or Section, else where it stands itself. */
const within = (element: ElementNode, at: WordsAt): WordsAt => {
  const { id, title } = element.props;
  if (element.typeName === "Decision" && typeof id === "string") {
    return { decision: id };
  }
  if (element.typeName === "Option" && typeof id === "string") {
    return { ...at, option: id };
  }
  if (element.typeName === "Section" && typeof title === "string") {
    return { section: title };
  }
  return at;
};

/** Its strings that hold a sign the house face can't draw, each named with its card. */
const undrawnWords = (root: ElementNode | null): string[] => {
  const found: string[] = [];
  const look = (
    value: unknown,
    prop: string,
    component: string,
    at: WordsAt
  ): void => {
    if (typeof value === "string") {
      const misfit = UNDRAWN_PROPS.has(prop)
        ? null
        : glyphProblem(value, prop, component, at);
      if (misfit) {
        found.push(misfit);
      }
    } else if (Array.isArray(value)) {
      for (const each of value) {
        look(each, prop, component, at);
      }
    } else if (isElement(value)) {
      const inside = within(value, at);
      for (const [name, held] of Object.entries(value.props)) {
        look(held, name, value.typeName, inside);
      }
    }
  };
  look(root, "", "", {});
  return found;
};

/** A decision's own id and its options': lowercase, each its own; an option it recommends with its why, and only one where only one can be picked. */
const cardProblems = (
  card: ProgramRead["cards"][number],
  seen: Set<string>,
  kinds: readonly Kind[]
): string[] => {
  const problems: string[] = [];
  if (!DECISION_ID.test(card.id)) {
    problems.push(
      `Decision "${card.id}": an id is lowercase letters, digits and dashes, like "lead-mode".`
    );
  } else if (seen.has(card.id)) {
    problems.push(
      `Two decisions have the id "${card.id}": each needs its own, since its pick is kept by it.`
    );
  }
  seen.add(card.id);
  if (card.options.length < 2) {
    problems.push(
      `Decision "${card.id}" offers ${card.options.length === 1 ? "one option" : "no options"}: give it 2 to 5.`
    );
  }
  const options = new Set<string>();
  for (const option of card.options) {
    if (!DECISION_ID.test(option.id)) {
      problems.push(
        `Decision "${card.id}", option "${option.id}": an id is lowercase letters, digits and dashes.`
      );
    } else if (options.has(option.id)) {
      problems.push(
        `Decision "${card.id}" has two options "${option.id}": each needs its own id.`
      );
    }
    options.add(option.id);
  }
  // The card says its advice as "Recommended: <option>. <why>": it names one option, and needs the why.
  const recommended = card.options.filter((option) => option.recommended);
  if (recommended.length > 1) {
    problems.push(
      `Decision "${card.id}" recommends ${recommended.length} options: mark one at most.`
    );
  } else if (recommended.length === 1 && !card.why.trim()) {
    problems.push(
      `Decision "${card.id}" has no why: one sentence on why its recommended option.`
    );
  }
  if (!(card.kind && kinds.some((kind) => kind.id === card.kind))) {
    problems.push(
      `Decision "${card.id}" ${card.kind ? `files its choice under “${card.kind}”, which is not a kind` : "has no kind"}: give it one as its 9th argument, by id. ${kinds.map((kind) => `${kind.id}: ${kind.example}`).join("; ")}.`
    );
  }
  return problems;
};

/** The pieces that show the person a picture of an option: what a look decision's options each need. */
const PICTURES: ReadonlySet<string> = new Set<DecisionComponentName>([
  "Image",
  "Canvas",
  "Preview",
]);

/** Whether `value` holds a picture piece, in a Row or Column too. */
const holdsPicture = (value: unknown): boolean => {
  if (Array.isArray(value)) {
    return value.some(holdsPicture);
  }
  return (
    isElement(value) &&
    (PICTURES.has(value.typeName) || holdsPicture(value.props.children))
  );
};

/** Every Decision in the page, wherever it stands. */
const decisionsIn = (value: unknown): ElementNode[] => {
  if (Array.isArray(value)) {
    return value.flatMap(decisionsIn);
  }
  if (!isElement(value)) {
    return [];
  }
  return value.typeName === "Decision"
    ? [value]
    : decisionsIn(value.props.children);
};

/**
 * A look decision that doesn't show what the person judges. Every option
 * carries a picture (a choice between looks), and the Decision may carry
 * one too, as media the options share. Any other card leaves an option
 * bare, so a choice between looks never falls back to words.
 */
const lookProblems = (root: ElementNode | null): string[] =>
  decisionsIn(root).flatMap(({ props }) => {
    if (props.kind !== "look" || !Array.isArray(props.options)) {
      return [];
    }
    const options = props.options.filter(isElement);
    const bare = options.filter((option) => !holdsPicture(option.props.media));
    if (bare.length === 0) {
      return [];
    }
    const ids = bare.map((option) => `"${String(option.props.id)}"`).join(", ");
    return [
      `Decision "${String(props.id)}" is about how something looks: give each option a picture (Image, Canvas, or Preview of the element live); ${ids} ${bare.length === 1 ? "has" : "have"} none. A picture on the Decision is media its options share.`,
    ];
  });

/**
 * Every element named `name` in a reply's block (core inline-blocks.ts), as
 * the block parser reads its program, in any prop of any element: what
 * block-picks.ts asks a Pick by. None for a program that draws nothing.
 */
export const blockElementsNamed = (
  program: string,
  name: string
): ElementNode[] => elementsNamed(blockParser.parse(program).root, name);

/** Every element named `name` in the page, in any prop of any element. */
const elementsNamed = (value: unknown, name: string): ElementNode[] => {
  if (Array.isArray(value)) {
    return value.flatMap((one) => elementsNamed(one, name));
  }
  if (!isElement(value)) {
    return [];
  }
  return [
    ...(value.typeName === name ? [value] : []),
    ...Object.values(value.props).flatMap((one) => elementsNamed(one, name)),
  ];
};

/**
 * Each Option that sets `cost` or `builds`, the parts an option had before
 * 2026-12-25: an older page still reads (core decisions.ts
 * `nextOfOption`), and a new program says them in `next`.
 */
const retiredProblems = (root: ElementNode | null): string[] =>
  elementsNamed(root, "Option").flatMap(({ props }) => {
    const set = (["cost", "builds"] as const).filter(
      (part) => typeof props[part] === "string" && props[part].trim()
    );
    return set.length === 0
      ? []
      : [
          `Option "${String(props.id)}" sets ${set.map((part) => `\`${part}\``).join(" and ")}, which an option no longer has: say what happens next, its downside included, in \`next\`, and pass null in their places.`,
        ];
  });

/**
 * A Dials piece's controls the panel doesn't draw (core dial-config.ts,
 * the same reading the page draws it with): each named, by its panel, its
 * path and its kind, never dropped from the panel unsaid.
 */
const dialsProblems = (root: ElementNode | null): string[] =>
  elementsNamed(root, "Dials").flatMap(({ props }) => {
    const config: Record<string, unknown> = Predicate.isObject(props.config)
      ? props.config
      : {};
    return dialsOfConfig(config, () => false).unread.map(
      (one) =>
        `Dials "${String(props.name)}": ${one.path} is ${one.kind}, a control the panel doesn't draw. It draws ${DRAWN_CONTROLS}.`
    );
  });

/** A decision's `after`s: each an id or `page#id`, one on this page a decision it has, never itself. */
const afterProblems = (
  card: ProgramRead["cards"][number],
  ids: Set<string>
): string[] =>
  card.after.flatMap((ref) => {
    const found = AFTER_REF.exec(ref);
    if (!found) {
      return [
        `Decision "${card.id}" is after "${ref}": name a decision by its id, or "page#id" on another page.`,
      ];
    }
    if (found[1]) {
      return [];
    }
    if (found[2] === card.id) {
      return [`Decision "${card.id}" can't come after itself.`];
    }
    return ids.has(found[2] ?? "")
      ? []
      : [
          `Decision "${card.id}" is after "${ref}", which this page does not have; on another page, write "page#${ref}".`,
        ];
  });

/** An id that names no artifact, or several: its refusal in words (artifacts/access.ts `artifactNamed`). */
export type ArtifactUnnamed = ReturnType<
  typeof problem<404, { code: "artifact-unnamed"; detail: string }>
>;

/**
 * The artifact an id names, whole: the artifacts service's resolver
 * (access.ts `whole`, handles.ts), its refusal in words when it names none
 * or several.
 */
export type ArtifactNamed = (asked: string) => string | ArtifactUnnamed;

/** `artifact`'s whole id for `id`, or why it names none: its refusal's words, or what it threw. */
const wholeOf = (
  artifact: ArtifactNamed,
  id: string
): string | { why: string } => {
  try {
    const full = artifact(id);
    return typeof full === "string" ? full : { why: full.response.detail };
  } catch (error) {
    return { why: error instanceof Error ? error.message : String(error) };
  }
};

/** What its Images name: a file each. */
const mediaProblems = (read: ProgramRead): string[] =>
  read.images.flatMap((file) =>
    file && !file.includes("..")
      ? []
      : [
          `Image("${file}"): name a file in your work folder, or an absolute path.`,
        ]
  );

/**
 * `program` with each Canvas and Preview naming its artifact by its whole
 * id, as `artifact` resolves the id written (a handle, a name), and why one
 * names none. With no resolver (a check of the program alone) the ids
 * stand as written.
 */
const wholeArtifacts = (
  program: string,
  read: ProgramRead,
  artifact: ArtifactNamed | undefined
): { problems: string[]; program: string } => {
  const problems: string[] = [];
  let whole = program;
  for (const { component, id } of artifact ? read.artifacts : []) {
    const full = artifact ? wholeOf(artifact, id) : id;
    if (typeof full !== "string") {
      problems.push(`${component}("${id}"): ${full.why}`);
      continue;
    }
    if (full !== id) {
      whole = whole
        .replaceAll(JSON.stringify(id), JSON.stringify(full))
        .replaceAll(`'${id}'`, `'${full}'`);
    }
  }
  return { problems, program: whole };
};

/** Its ids, `after`s and media, as picks and the graph need them. */
const idProblems = (read: ProgramRead, kinds: readonly Kind[]): string[] => {
  const seen = new Set<string>();
  const problems = read.cards.flatMap((card) =>
    cardProblems(card, seen, kinds)
  );
  return [
    ...problems,
    ...read.cards.flatMap((card) => afterProblems(card, seen)),
    ...mediaProblems(read),
  ];
};

/** The opener each closer ends. */
const CLOSES: Record<string, string> = { ")": "(", "]": "[", "}": "{" };
/** The closer each opener needs. */
const CLOSERS: Record<string, string> = { "(": ")", "[": "]", "{": "}" };

/** Where a line and column fall in `text`, 1-based, at offset `at`. */
const lineAt = (text: string, at: number): { column: number; line: number } => {
  const before = text.slice(0, at).split("\n");
  return { line: before.length, column: (before.at(-1)?.length ?? 0) + 1 };
};

/** An opener `text` leaves open: a quote, or a bracket. */
interface Unclosed {
  at: number;
  char: string;
  quote: boolean;
}

/**
 * What `text` leaves open at its end, by lang-core's `autoClose` scan
 * (statements.ts): an open string first, else the innermost open bracket;
 * null when everything closes.
 */
const unclosedIn = (text: string): Unclosed | null => {
  const open: Unclosed[] = [];
  let quote: Unclosed | null = null;
  let escaped = false;
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at] ?? "";
    if (escaped) {
      escaped = false;
    } else if (quote) {
      escaped = char === "\\";
      quote = char === quote.char ? null : quote;
    } else if (char === '"' || char === "'") {
      quote = { at, char, quote: true };
    } else if (CLOSERS[char]) {
      open.push({ at, char, quote: false });
    } else if (CLOSES[char] && open.at(-1)?.char === CLOSES[char]) {
      open.pop();
    }
  }
  return quote ?? open.at(-1) ?? null;
};

/**
 * Why `text` does not parse whole: the string or call it leaves open, named
 * by its statement and where it opens; null when everything closes.
 * lang-core's parse closes them for a streaming reply and only flags
 * `meta.incomplete`: a kept page is no stream, so it is refused instead.
 */
const unclosedProblem = (text: string): string | null => {
  const left = unclosedIn(text);
  if (!left) {
    return null;
  }
  const [statement] = text
    .slice(0, left.at)
    .split("\n")
    .flatMap((each) => STATEMENT.exec(each)?.[1] ?? [])
    .slice(-1);
  const { line, column } = lineAt(text, left.at);
  const what = left.quote
    ? `the string opened at line ${line}, column ${column} is never closed: end it with ${left.char}`
    : `the ${left.char} opened at line ${line}, column ${column} is never closed: close it with ${CLOSERS[left.char]}`;
  return statement
    ? `${statement}: ${what}.`
    : `${what[0]?.toUpperCase()}${what.slice(1)}.`;
};

/** The components a parse dropped, by name, once each. */
const droppedIn = (result: ReturnType<typeof parser.parse>): string[] => [
  ...new Set(
    result.meta.errors
      .filter((error) => error.code === "unknown-component")
      .map((error) => error.component)
      .filter((name): name is string => !!name)
  ),
];

/** What a program's checks refuse in their own words: a Query, a Mutation, `$variables`, and drawing nothing. */
interface ParsedWords {
  /** The library the program is written over, whose words its refusals use. */
  library: Library;
  mutation: string;
  nothing: string;
  query: string;
  state: string;
}

/**
 * `result`'s refusal with every reason, in `words` and the parser's own
 * (its unknown components are dropped, never refused), then its words
 * that reach out, hold markup, or hold a sign the house face lacks;
 * null when it passes.
 */
const parsedRefusal = (
  result: ReturnType<typeof parser.parse>,
  words: ParsedWords
) => {
  const problems = [
    ...result.queryStatements.map(
      (query) => `${query.statementId} = Query(…): ${words.query}`
    ),
    ...result.mutationStatements.map(
      (mutation) => `${mutation.statementId} = Mutation(…): ${words.mutation}`
    ),
    ...(Object.keys(result.stateDeclarations).length > 0 ? [words.state] : []),
    ...result.meta.errors
      .filter((error) => error.code !== "unknown-component")
      .map((error) =>
        error.statementId
          ? `${error.statementId}: ${error.message}`
          : error.message
      ),
  ];
  if (!result.root && problems.length === 0) {
    problems.push(words.nothing);
  }
  if (problems.length > 0) {
    return programRefusal("program-unparsed", problems);
  }
  const unsafe = [
    ...unsafeWords(result.root, words.library),
    ...undrawnWords(result.root),
  ];
  if (unsafe.length > 0) {
    return programRefusal("program-unsafe-words", unsafe);
  }
  return null;
};

/**
 * A block's program kept as a page (tsk-330), already through the size,
 * code and closing checks: parsed over the block library, holding its data
 * as written (no Query, Mutation or `$variable`), every mistake the parser
 * reports refused in its own words, its words plain and in the house face.
 * It asks nothing, so it has no cards or ids; each file its Image, Video
 * and Audio name is one it may show (core `blockFile`), and each Preview
 * names its artifact whole, as `artifact` resolves it.
 */
const checkBlock = (program: string, artifact: ArtifactNamed | undefined) => {
  const result = blockParser.parse(program);
  const refused = parsedRefusal(result, {
    library: "block",
    query: "a block holds its data as you wrote it.",
    mutation: "a block runs none.",
    state: "A block keeps no $variables: write its values as they are.",
    nothing: `The block draws nothing: it needs root = ${blocksSpec.root}(…), reaching every part of it.`,
  });
  if (refused) {
    return refused;
  }
  const read = readProgram(result.root);
  const whole = wholeArtifacts(program, read, artifact);
  const problems = [
    ...read.images.flatMap((file) =>
      blockFile(file) ? [] : [transcriptWords.blockFileRefused(file)]
    ),
    ...whole.problems,
  ];
  if (problems.length > 0) {
    return programRefusal("block-files-unfit", problems);
  }
  const checked: CheckedProgram = {
    program: whole.program,
    read:
      whole.program === program
        ? read
        : readProgram(blockParser.parse(whole.program).root),
    dropped: droppedIn(result),
  };
  return checked;
};

/**
 * `raw` as a decision page's program, or its refusal with every
 * reason: its size and code first, then the parser's mistakes, then its ids,
 * each Canvas's and Preview's resolved whole by `artifact` when given.
 */
const checkProgram = (
  raw: string,
  kinds: readonly Kind[],
  artifact?: ArtifactNamed
) => {
  const program = `${raw.trim()}\n`;
  const block = programLibraryOf(program) === "block";
  if (program.length > PROGRAM_MAX) {
    const kib = Math.round(program.length / 1024);
    return programRefusal("program-too-large", [
      block
        ? transcriptWords.blockTooLarge(kib, PROGRAM_MAX / 1024)
        : `The program is ${kib} KiB; a decision page's is ${PROGRAM_MAX / 1024} KiB at most. Split the page.`,
    ]);
  }
  const nul = nulIn(program);
  if (nul) {
    return programRefusal("program-nul", [
      `The program holds a NUL character at ${nul}, which no page can show. Take it out.`,
    ]);
  }
  if (program.includes(CLOUD_MARKER)) {
    return programRefusal("program-cloud-markers", [
      block
        ? transcriptWords.blockCloudMarkers
        : "The program carries OpenUI Cloud markers: a decision page is a program alone, and runs no scripts.",
    ]);
  }
  const actions = tokenize(program)
    .filter(
      (token) =>
        (token.t === TOKEN.BuiltinCall && ACTIONS.has(String(token.v))) ||
        (token.t === TOKEN.Type && token.v === "Action")
    )
    .map((token) =>
      block
        ? transcriptWords.blockAction(String(token.v))
        : `@${token.v} is an action: a decision page runs none.`
    );
  if (actions.length > 0) {
    return programRefusal("program-runs-actions", actions);
  }
  const unclosed = unclosedProblem(program);
  if (unclosed) {
    return programRefusal("program-left-open", [unclosed]);
  }
  if (block) {
    return checkBlock(program, artifact);
  }
  const result = parser.parse(program);
  const refused = parsedRefusal(result, {
    library: "decisions",
    query:
      "a decision page holds your words and the person's picks, never data.",
    mutation: "a decision page runs none.",
    state:
      "A decision page keeps no $variables: the person's picks are kept by decision id.",
    nothing: `The program draws nothing: it needs root = ${spec.root}(…), reaching every part of it.`,
  });
  if (refused) {
    return refused;
  }
  const read = readProgram(result.root);
  const whole = wholeArtifacts(program, read, artifact);
  const ids = [
    ...idProblems(read, kinds),
    ...retiredProblems(result.root),
    ...lookProblems(result.root),
    ...dialsProblems(result.root),
    ...whole.problems,
  ];
  if (ids.length > 0) {
    return programRefusal("program-ids-unfit", ids);
  }
  const checked: CheckedProgram = {
    program: whole.program,
    read:
      whole.program === program
        ? read
        : readProgram(parser.parse(whole.program).root),
    dropped: droppedIn(result),
  };
  return checked;
};

/** A program read without checks: what the hub draws from a page it already keeps. */
export const readKept = (program: string): ProgramRead =>
  readProgram(
    (programLibraryOf(program) === "block" ? blockParser : parser).parse(
      program
    ).root
  );

/** Every word a program draws: each string of its tree, but a prop that names rather than draws (an id, a file) and a Diagram's Mermaid. */
function* drawnWords(
  value: unknown,
  prop = "",
  component = ""
): Generator<string> {
  if (typeof value === "string") {
    if (!(
      UNDRAWN_PROPS.has(prop) ||
      (component === "Diagram" && prop === "mermaid")
    )) {
      yield value;
    }
  } else if (Array.isArray(value)) {
    for (const each of value) {
      yield* drawnWords(each, prop, component);
    }
  } else if (isElement(value)) {
    for (const [name, held] of Object.entries(value.props)) {
      yield* drawnWords(held, name, value.typeName);
    }
  }
}

/**
 * What a kept program links to (core reference-faces.ts `PageLinks`): the
 * `cawco:` references its words name (`programReferences`), and the
 * artifacts its Canvas and Preview pieces show (`readProgram`'s
 * `artifacts`), each once. The whole of what a page drawn from it may
 * learn the faces of, and ask its host to open. Read from the program the
 * hub checked and keeps, never from anything the page says.
 */
export const keptLinks = (program: string): PageLinks => {
  const { root } = (
    programLibraryOf(program) === "block" ? blockParser : parser
  ).parse(program);
  return {
    references: programReferences(drawnWords(root)),
    artifacts: [...new Set(readProgram(root).artifacts.map((one) => one.id))],
  };
};

/** Each statement of a program by its name, as written. */
const statementsOf = (program: string): Map<string, string> => {
  const found = new Map<string, string>();
  let name: string | null = null;
  for (const line of program.split("\n")) {
    const [, statement] = STATEMENT.exec(line) ?? [];
    if (statement) {
      name = statement;
      found.set(name, line.trim());
    } else if (name && line.trim()) {
      found.set(name, `${found.get(name)}\n${line.trim()}`);
    }
  }
  return found;
};

/** Where a Decision's kind stands among its arguments, by the library's own order. */
const KIND_ARG = Object.keys(spec.schema.$defs.Decision.properties).indexOf(
  "kind"
);

/** An expression as openui-lang writes it: the parser's AST printed back, every compound child in parentheses. */
const printed = (node: ASTNode): string => {
  const inner = (child: ASTNode): string =>
    child.k === "BinOp" || child.k === "Ternary" || child.k === "UnaryOp"
      ? `(${printed(child)})`
      : printed(child);
  switch (node.k) {
    case "Comp":
      return `${node.fn ? "@" : ""}${node.name}(${node.args.map(printed).join(", ")})`;
    case "Str":
      return JSON.stringify(node.v);
    case "Num":
    case "Bool":
      return String(node.v);
    case "Null":
      return "null";
    case "Arr":
      return `[${node.els.map(printed).join(", ")}]`;
    case "Obj":
      return `{${node.entries.map(([key, value]) => `${JSON.stringify(key)}: ${printed(value)}`).join(", ")}}`;
    case "Ref":
    case "Ph":
    case "StateRef":
    case "RuntimeRef":
      return node.n;
    case "BinOp":
      return `${inner(node.left)} ${node.op} ${inner(node.right)}`;
    case "UnaryOp":
      return `${node.op}${inner(node.operand)}`;
    case "Ternary":
      return `${inner(node.cond)} ? ${inner(node.then)} : ${inner(node.else)}`;
    case "Member":
      return `${inner(node.obj)}.${node.field}`;
    case "Index":
      return `${inner(node.obj)}[${printed(node.index)}]`;
    case "Assign":
      return `${node.target} = ${printed(node.value)}`;
    default:
      return unhandled("program expression", node);
  }
};

/**
 * The statements of `program` that hold a Decision for cards `cards` filed
 * under kind `from`, each with that Decision's kind written as `to`, as a
 * revision merges them (Decision rules, a kind removed). Read with lang-core's
 * own statement parser, so the card's id and kind count however they are
 * written: inline, or through a statement they name. A Decision written
 * inline in another statement rewrites that statement.
 */
export const refiledStatements = (
  program: string,
  cards: readonly string[],
  from: string,
  to: string
): string => {
  const statements = new Map(
    split(tokenize(program)).map((statement) => [
      statement.id,
      parseExpression(statement.tokens),
    ])
  );
  /** A node's string, through the statements it names. */
  const stringOf = (node: ASTNode | undefined, seen = 0): unknown => {
    if (node?.k === "Ref" && seen < statements.size) {
      return stringOf(statements.get(node.n), seen + 1);
    }
    return node?.k === "Str" ? node.v : undefined;
  };
  /** `node` with every Decision of `cards` under `from` refiled; the same node when none is. */
  const refiled = (node: ASTNode): ASTNode => {
    if (node.k === "Arr") {
      const els = node.els.map(refiled);
      return els.some((el, at) => el !== node.els[at])
        ? { ...node, els }
        : node;
    }
    if (node.k !== "Comp") {
      return node;
    }
    const args = node.args.map(refiled);
    const own =
      node.name === "Decision" &&
      cards.includes(String(stringOf(args[0]))) &&
      stringOf(args[KIND_ARG]) === from;
    if (own) {
      args[KIND_ARG] = { k: "Str", v: to };
    }
    return own || args.some((arg, at) => arg !== node.args[at])
      ? { ...node, args }
      : node;
  };
  return [...statements]
    .flatMap(([id, node]) => {
      const now = refiled(node);
      return now === node ? [] : [`${id} = ${printed(now)}`];
    })
    .join("\n");
};

/**
 * The statements of `program` that list the Decision of card `cardId`, each
 * without it, as a revision merges them: the card, and what only it named,
 * leaves the page. "" when the program asks no such card.
 */
export const withoutCardStatements = (
  program: string,
  cardId: string
): string => {
  const statements = new Map(
    split(tokenize(program)).map((statement) => [
      statement.id,
      parseExpression(statement.tokens),
    ])
  );
  /** `node` through the statements it names. */
  const resolved = (
    node: ASTNode | undefined,
    seen = 0
  ): ASTNode | undefined =>
    node?.k === "Ref" && seen < statements.size
      ? resolved(statements.get(node.n), seen + 1)
      : node;
  const isCard = (node: ASTNode): boolean => {
    const own = resolved(node);
    const ownId = own?.k === "Comp" ? resolved(own.args[0]) : undefined;
    return (
      own?.k === "Comp" &&
      own.name === "Decision" &&
      ownId?.k === "Str" &&
      ownId.v === cardId
    );
  };
  /** `node` with no list in it holding the card; the same node when none does. */
  const without = (node: ASTNode): ASTNode => {
    if (node.k === "Arr") {
      const els = node.els.filter((el) => !isCard(el)).map(without);
      return els.length < node.els.length ||
        els.some((el, at) => el !== node.els[at])
        ? { ...node, els }
        : node;
    }
    if (node.k !== "Comp") {
      return node;
    }
    const args = node.args.map(without);
    return args.some((arg, at) => arg !== node.args[at])
      ? { ...node, args }
      : node;
  };
  return [...statements]
    .flatMap(([id, node]) => {
      const now = without(node);
      return now === node ? [] : [`${id} = ${printed(now)}`];
    })
    .join("\n");
};

/** What a revision changed, by statement name: new ones, rewritten ones, and those it dropped (unreachable now). */
export interface StatementChange {
  added: string[];
  removed: string[];
  replaced: string[];
}

/**
 * `statements` merged into `existing` by name (lang-core `mergeStatements`:
 * the same name replaces, a new name is added, what nothing reaches is
 * dropped), and what that changed. Statements that leave a string or call
 * open are refused as written ({@link unclosedProblem}), before the merge
 * can carry the open tail into a statement of the page's.
 */
export const mergeProgram = (existing: string, statements: string) => {
  const unclosed = unclosedProblem(statements);
  if (unclosed) {
    return programRefusal("program-left-open", [unclosed]);
  }
  const merged = `${mergeStatements(existing, statements, "root").trim()}\n`;
  const before = statementsOf(existing);
  const after = statementsOf(merged);
  const change: StatementChange = {
    added: [...after.keys()].filter((name) => !before.has(name)),
    replaced: [...after.keys()].filter(
      (name) => before.has(name) && before.get(name) !== after.get(name)
    ),
    removed: [...before.keys()].filter((name) => !after.has(name)),
  };
  return { merged, change };
};

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
};
const escaped = (value: string): string =>
  value.replaceAll(/[&<>"]/gu, (char) => ESCAPES[char] ?? char);

/** A file an Image names, as the page keeps it: its address beside the page, and its bytes. */
interface ProgramFile {
  bytes: Uint8Array;
  /** `files/<n>-<name>`, from the page's folder. */
  path: string;
}

/** A program built into its page: what it is, what it says, the files its Images show, and the host page around it. */
export interface BuiltProgram extends CheckedProgram {
  files: ProgramFile[];
  html: string;
}

/** What an Image's file reads as: its bytes, or why it can't be read, in a sentence. */
export type ImageRead = { bytes: Uint8Array } | { problem: string };

const FILE_NAME = /[^A-Za-z0-9._-]+/gu;

/** Each file `program`'s Images name, once, in the order its page keeps them. */
const imageNames = (read: ProgramRead): string[] => [...new Set(read.images)];

/** Where a page keeps the file Image `name` shows, the `index`th its program names: `files/<n>-<name>`, from the page's folder. */
const imagePath = (name: string, index: number): string =>
  `files/${index}-${(name.split("/").at(-1) ?? "image").replace(FILE_NAME, "-")}`;

/**
 * The files a page built from kept program `program` shows, by the name
 * each Image gives: where each stands in the page's folder.
 */
export const keptImagePaths = (program: string): Map<string, string> =>
  new Map(
    imageNames(readKept(program)).map((name, index) => [
      name,
      imagePath(name, index),
    ])
  );

/**
 * `raw` checked and built: each Canvas's and Preview's artifact resolved
 * whole by `artifact`, each file its Images name read with `image`
 * (refused, every reason at once, when one can't be), and the host page
 * around the program naming each by its address beside the page.
 */
export const buildProgram = async (
  raw: string,
  image: (file: string) => Promise<ImageRead>,
  artifact: ArtifactNamed,
  kinds: readonly Kind[]
) => {
  const checked = checkProgram(raw, kinds, artifact);
  if (checked instanceof ElysiaStatus) {
    return checked;
  }
  const names = imageNames(checked.read);
  const reads = await Promise.all(names.map(image));
  const problems = reads.flatMap((read, index) =>
    "problem" in read ? [`Image("${names[index]}"): ${read.problem}`] : []
  );
  if (problems.length > 0) {
    return programRefusal("program-image-unread", problems);
  }
  const files = reads.flatMap((read, index) =>
    "bytes" in read
      ? [{ path: imagePath(names[index], index), bytes: read.bytes }]
      : []
  );
  const addresses = Object.fromEntries(
    names.map((name, index) => [name, files[index]?.path ?? ""])
  );
  const built: BuiltProgram = {
    ...checked,
    files,
    html: programHost(checked.program, checked.read.title, addresses),
  };
  return built;
};

/** A JSON value in a script tag, nothing in it able to close the tag. */
export const scriptJson = (id: string, value: unknown): string =>
  `<script type="application/json" id="${id}">${JSON.stringify(value).replaceAll("<", "\\u003c")}</script>`;

/** The house faces' sheet on every preview origin (hub decision-host.ts): a program's page links it, an HTML page's kit CSS imports it. */
export const FACES_SHEET = `${DECISION_ASSETS}faces.css`;
/**
 * The faces a decision page's first paint sets, preloaded from its head as
 * the hub serves it (core house-faces.ts `facePreloads`), every page alike,
 * whenever it was written, with the sheet its cards stand on (decision-host.ts
 * `cards.css`): found only once the faces' sheet was applied and
 * the page's text laid out, they arrived after its first paint, and the
 * page's words moved 41px as they swapped in.
 */
export const PAGE_PRELOADS = `${facePreloads(DECISION_ASSETS)}<link rel="preload" as="style" crossorigin href="${DECISION_ASSETS}cards.css">`;
/** The plain CawCo icon every decision page names (hub decision-host.ts `icon.png`): a page in a tab of its own asks for no `/favicon.ico`, which its origin doesn't serve. */
export const PAGE_ICON = `${DECISION_ASSETS}icon.png`;
/**
 * An HTML page's dials (its `{{DIALS}}`, decision-page.ts): the host's dials
 * entry on every preview origin (hub decision-host.ts), after a stand-in
 * `cawcoDials` that holds each call until the entry, a deferred module,
 * draws it on the design graph's own dial controls in a shadow root of its
 * own, on a sheet only that root loads: the page's own elements take none
 * of the house's styles.
 */
export const PAGE_DIALS = `<script>window.cawcoDialsHeld=[];window.cawcoDials=function(name,config){var controller={values:{},listeners:[],subscribe:function(listener){controller.listeners.push(listener);return function(){};},destroy:function(){}};window.cawcoDialsHeld.push({name:name,config:config,controller:controller});return controller;};</script>
<script type="module" src="${DECISION_ASSETS}dials.js"></script>`;

/** The page the hub serves for a program: the house faces, its host bundle, the element its cards stand in (core house-root.ts), the program and its files' addresses in script tags, nothing else. */
const programHost = (
  program: string,
  title: string,
  files: Record<string, string>
): string =>
  `<!doctype html>
<html lang="en" data-cawco-head-room>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${escaped(title || "Decision page")}</title>
<link rel="icon" type="image/png" href="${PAGE_ICON}">
<link rel="stylesheet" crossorigin href="${FACES_SHEET}">
<link rel="stylesheet" crossorigin href="${DECISION_ASSETS}host.css">
<script type="module" src="${DECISION_ASSETS}host.js"></script>
</head>
<body>
<div id="${CARDS_HOST}"></div>
<script type="text/openui" id="cawco-program">${program.replaceAll("</", "<\\/")}</script>
${scriptJson("cawco-files", files)}
</body>
</html>
`;
