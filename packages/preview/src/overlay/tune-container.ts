/**
 * Whether an `@container` condition holds for an element, decided from
 * computed styles by the engine's own rule, or left undecided where they
 * can't tell. This is Tune's one judge of container conditions: WebKit
 * restyles the whole document for any added `@container` rule
 * (StyleInvalidator `shouldDirtyAllStyle`), so its probe sheet carries no
 * container wrapper and each condition is a token a pick writes into a
 * mark's value where it holds (tune-cascade.ts); who a written class moves is drawn by it (tune-lands.ts
 * `classWins`), and so does the judge of where a write's declarations count
 * in every engine (tune-holds.ts), for the given measures, the drawing and
 * the check after a keep.
 *
 * WebKit's rule, read at aa697ddd03 and main (ContainerQueryEvaluator.cpp,
 * ContainerQueryFeatures.cpp):
 * - three values: `and`, `or`, `not` over true, false and unknown, unknown
 *   at the top false; a feature WebKit doesn't know selects no container;
 * - a container is the nearest ancestor along the composed tree that passes
 *   the name filter and is valid for every size feature of the condition:
 *   `size` for any, `inline-size` for its inline axis alone, or for any
 *   axis where it has no box (a query against it is then unknown);
 * - a size feature compares the content box, resolved on the container's
 *   style (`em` is its own font size);
 * - `style(--x: v)` compares `v` with the container's computed value.
 *
 * Chromium's and Firefox's are the same but for the box: a container is
 * chosen by its type's axes alone (Blink container_query_evaluator.cc
 * `TypeMatches`, Gecko container_rule.rs `valid_container_info`), so one
 * with no box is `inline-size` for its inline axis alone there too, and a
 * query against it is unknown.
 *
 * Undecided, so the read answers `unseen` where a rule under it stands:
 * within 1.1 px of a threshold or where an auto scrollbar takes width (two
 * WebKits disagree there: an integer then, a `LayoutUnit` with the
 * scrollbar added back since csswg-drafts#10043), a unit other than `px`,
 * `rem` and `em`, a container whose `display` or `content-visibility` may
 * keep containment from applying, `aspect-ratio` and `orientation`, a
 * shadow boundary or slot on the way, `scroll-state()`, a style query on a
 * typed registration or with a value of more than one token. Experiment
 * E10 put this rule against each engine on 4,000 generated cases (WebKit
 * 27.2, Chromium 160, Firefox Nightly 164): 0 disagreements where it
 * decides.
 */

import { engine } from "./engine";

/** How near a threshold a size is left undecided, px. */
const BAND = 1.1;

/** The `display` values size containment applies to without doubt: a block container, flex or grid box, or list item, and their inline-level forms. */
const BOXED = new Set([
  "block",
  "flow-root",
  "flex",
  "grid",
  "list-item",
  "inline-block",
  "inline-flex",
  "inline-grid",
  "inline flow-root",
  "block flow",
  "block flow-root",
  "block flex",
  "block grid",
  "inline flex",
  "inline grid",
  "list-item block",
  "block list-item",
  "flow-root list-item",
]);

type Token = string | { body: string; fn: string };

type Query =
  | { kind: "feature"; tokens: Token[] }
  | { kind: "style"; body: string }
  | { kind: "scroll-state" }
  | { kind: "unknown" }
  | { args: Query[]; op: "and" | "or" | "not" };

interface Parsed {
  name: string | null;
  query: Query | null;
}

const DELIMITER = /[\s():,<>=]/u;
const SPACE = /\s/u;
const SINGLE = new Set(["(", ")", ":", ","]);
const COMPARING = new Set(["<", ">", "="]);

/** Where the parenthesis that closes the one opening at `open` stands; the text's end where none does. */
function closing(text: string, open: number): number {
  let depth = 0;
  for (let at = open; at < text.length; at += 1) {
    if (text[at] === "(") {
      depth += 1;
    } else if (text[at] === ")") {
      depth -= 1;
      if (depth === 0) {
        return at;
      }
    }
  }
  return text.length;
}

/** The word or function that starts at `at`, and where the text goes on after it. */
function wordAt(text: string, at: number): [Token, number] {
  let end = at;
  while (end < text.length && !DELIMITER.test(text[end] ?? "")) {
    end += 1;
  }
  if (text[end] === "(" && end > at) {
    // A function, taken whole.
    const close = closing(text, end);
    return [
      {
        fn: text.slice(at, end).toLowerCase(),
        body: text.slice(end + 1, close),
      },
      close + 1,
    ];
  }
  return [text.slice(at, end), end];
}

function tokenize(text: string): Token[] {
  const out: Token[] = [];
  let at = 0;
  while (at < text.length) {
    const char = text[at] ?? "";
    if (SPACE.test(char)) {
      at += 1;
    } else if (SINGLE.has(char)) {
      out.push(char);
      at += 1;
    } else if (COMPARING.has(char)) {
      const two = text[at + 1] === "=";
      out.push(two ? `${char}=` : char);
      at += two ? 2 : 1;
    } else {
      const [token, next] = wordAt(text, at);
      out.push(token);
      at = next;
    }
  }
  return out;
}

const word = (token: Token | undefined, ...words: string[]): boolean =>
  typeof token === "string" && words.includes(token.toLowerCase());

class Parser {
  private at = 0;
  private readonly tokens: Token[];

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  done(): boolean {
    return this.at >= this.tokens.length;
  }

  peek(): Token | undefined {
    return this.tokens[this.at];
  }

  take(): Token | undefined {
    const token = this.tokens[this.at];
    this.at += 1;
    return token;
  }

  query(): Query {
    if (word(this.peek(), "not")) {
      this.take();
      return { op: "not", args: [this.inParens()] };
    }
    const first = this.inParens();
    const args = [first];
    let op: "and" | "or" | null = null;
    while (word(this.peek(), "and", "or")) {
      const next = (this.take() as string).toLowerCase() as "and" | "or";
      if (op && op !== next) {
        throw new Error("mixed and and or");
      }
      op = next;
      args.push(this.inParens());
    }
    return op ? { op, args } : first;
  }

  private inParens(): Query {
    const token = this.take();
    if (token && typeof token === "object") {
      if (token.fn === "style") {
        return { kind: "style", body: token.body };
      }
      return token.fn === "scroll-state"
        ? { kind: "scroll-state" }
        : { kind: "unknown" };
    }
    if (token !== "(") {
      throw new Error("expected (");
    }
    let depth = 1;
    const start = this.at;
    for (; this.at < this.tokens.length; this.at += 1) {
      const one = this.tokens[this.at];
      if (one === "(") {
        depth += 1;
      } else if (one === ")") {
        depth -= 1;
        if (depth === 0) {
          break;
        }
      }
    }
    const inner = this.tokens.slice(start, this.at);
    this.take();
    const [lead] = inner;
    if (lead === "(" || word(lead, "not") || typeof lead === "object") {
      const nested = new Parser(inner);
      const query = nested.query();
      if (!nested.done()) {
        throw new Error("trailing tokens");
      }
      return query;
    }
    return { kind: "feature", tokens: inner };
  }
}

const parsedKept = new Map<string, Parsed | null>();

/** A container condition (an `@container`'s prelude) as a name and a query; null for one Tune can't read. */
function parsed(text: string): Parsed | null {
  if (parsedKept.has(text)) {
    return parsedKept.get(text) ?? null;
  }
  let out: Parsed | null = null;
  try {
    const tokens = tokenize(text.trim());
    let name: string | null = null;
    const [lead] = tokens;
    if (
      typeof lead === "string" &&
      !word(lead, "not", "and", "or") &&
      lead !== "("
    ) {
      name = lead;
      tokens.shift();
    }
    if (tokens.length === 0) {
      out = { name, query: null };
    } else {
      const parser = new Parser(tokens);
      const query = parser.query();
      out = parser.done() ? { name, query } : null;
    }
  } catch {
    out = null;
  }
  parsedKept.set(text, out);
  return out;
}

const SIZE_NAME = /^(min-|max-)?(width|height|inline-size|block-size)$/iu;
const MIN_OR_MAX = /^(min|max)-/iu;
/** The comparison a `min-` or `max-` name makes. */
const PREFIX_OP: Record<string, string> = { "min-": ">=", "max-": "<=" };
const BOTH_AXES = /^(min-|max-)?(aspect-ratio|orientation)$/iu;
const FLIPPED: Record<string, string> = {
  "<": ">",
  ">": "<",
  "<=": ">=",
  ">=": "<=",
  "=": "=",
};

interface SizeTest {
  op: string;
  value: Token;
}

interface SizeFeature {
  boolean?: true;
  feature: string;
  tests: SizeTest[];
}

const isSizeName = (token: Token | undefined): token is string =>
  typeof token === "string" && SIZE_NAME.test(token);
const isOp = (token: Token | undefined): token is string =>
  typeof token === "string" && token in FLIPPED;

/** A size feature's name and comparisons: `name: v`, `name op v`, `v op name`, `v op name op v`, or the name alone; null for another shape. */
function sizeFeature(tokens: readonly Token[]): SizeFeature | null {
  const [a, b, c, d, e] = tokens;
  if (tokens.length === 3 && isSizeName(a) && b === ":" && c !== undefined) {
    const [, prefix = "", feature = ""] =
      a.toLowerCase().match(SIZE_NAME) ?? [];
    return { feature, tests: [{ op: PREFIX_OP[prefix] ?? "=", value: c }] };
  }
  if (
    tokens.length === 3 &&
    isSizeName(a) &&
    isOp(b) &&
    c !== undefined &&
    !MIN_OR_MAX.test(a)
  ) {
    return { feature: a.toLowerCase(), tests: [{ op: b, value: c }] };
  }
  if (tokens.length === 3 && isSizeName(c) && isOp(b) && a !== undefined) {
    return {
      feature: c.toLowerCase(),
      tests: [{ op: FLIPPED[b] ?? b, value: a }],
    };
  }
  if (
    tokens.length === 5 &&
    isSizeName(c) &&
    isOp(b) &&
    isOp(d) &&
    a !== undefined &&
    e !== undefined
  ) {
    return {
      feature: c.toLowerCase(),
      tests: [
        { op: FLIPPED[b] ?? b, value: a },
        { op: d, value: e },
      ],
    };
  }
  if (tokens.length === 1 && isSizeName(a) && !MIN_OR_MAX.test(a)) {
    return { feature: a.toLowerCase(), tests: [], boolean: true };
  }
  return null;
}

const bothAxes = (tokens: readonly Token[]): boolean =>
  tokens.some((one) => typeof one === "string" && BOTH_AXES.test(one));

interface Needs {
  scroll: boolean;
  size: Set<string>;
  unknown: boolean;
}

function needsOf(
  query: Query | null,
  out: Needs = { scroll: false, size: new Set(), unknown: false }
): Needs {
  if (!query) {
    return out;
  }
  if ("op" in query) {
    for (const one of query.args) {
      needsOf(one, out);
    }
  } else if (query.kind === "scroll-state") {
    out.scroll = true;
  } else if (query.kind === "unknown") {
    out.unknown = true;
  } else if (query.kind === "feature") {
    if (bothAxes(query.tokens)) {
      out.size.add("width");
      out.size.add("height");
    } else {
      const feature = sizeFeature(query.tokens);
      if (feature) {
        out.size.add(feature.feature);
      } else {
        out.unknown = true;
      }
    }
  }
  return out;
}

/** WebKit's values: true, false, unknown. Tune's doubt is a set of more than one. */
type Value = "T" | "F" | "U";
const ALL: ReadonlySet<Value> = new Set<Value>(["T", "F", "U"]);
function and2(a: Value, b: Value): Value {
  if (a === "F" || b === "F") {
    return "F";
  }
  return a === "U" || b === "U" ? "U" : "T";
}
function or2(a: Value, b: Value): Value {
  if (a === "T" || b === "T") {
    return "T";
  }
  return a === "U" || b === "U" ? "U" : "F";
}
const NOT: Record<Value, Value> = { T: "F", F: "T", U: "U" };
const not1 = (a: Value): Value => NOT[a];

function combine(
  sets: readonly ReadonlySet<Value>[],
  join: (a: Value, b: Value) => Value
): Set<Value> {
  let acc = new Set(sets[0] ?? []);
  for (const next of sets.slice(1)) {
    const out = new Set<Value>();
    for (const a of acc) {
      for (const b of next) {
        out.add(join(a, b));
      }
    }
    acc = out;
  }
  return acc;
}

const horizontal = (style: CSSStyleDeclaration): boolean =>
  style.writingMode.startsWith("horizontal");

const boxless = (style: CSSStyleDeclaration): boolean =>
  style.display === "contents" || style.display === "none";

/** Whether an element of computed `style` is a container for every size feature of `size` (`isValidContainer`). */
function validFor(
  style: CSSStyleDeclaration,
  size: ReadonlySet<string>
): boolean {
  if (size.size === 0) {
    return true;
  }
  const types = style.containerType.split(SPACES);
  if (types.includes("size")) {
    return true;
  }
  if (!types.includes("inline-size")) {
    return false;
  }
  // WebKit's alone: without a principal box the container matches for any axis, and a query against it is unknown.
  if (engine === "webkit" && boxless(style)) {
    return true;
  }
  const across = horizontal(style);
  for (const feature of size) {
    if (
      feature === "block-size" ||
      (feature === "width" && !across) ||
      (feature === "height" && across)
    ) {
      return false;
    }
  }
  return true;
}

const SPACES = /\s+/u;
const RANGE = /[<>]/u;
const LENGTH = /^(-?\d*\.?\d+)(px|rem|em)$/iu;
const ONE_TOKEN = /^(-?[\w-]+|-?\d*\.?\d+[a-z%]*)$/iu;
const STYLE_TEST = /^(--[\w-]+)\s*(?::\s*([\s\S]*))?$/u;

/** Each document's element of Tune's own whose style a typed registration shows on: the span in Tune's closed root (tune-cascade.ts `Installed.initial`). */
const references = new WeakMap<Document, Element>();

/** `el` made the element a typed registration is read on in its document. */
export const referTo = (el: Element): void => {
  references.set(el.ownerDocument, el);
};

/**
 * One read's judge: each element's computed style taken once, and each
 * condition's verdict on an element kept, since a read asks the same few of
 * the same chain.
 */
export class Containers {
  private readonly styles = new Map<Element, CSSStyleDeclaration>();
  private readonly verdicts = new Map<Element, Map<string, Verdict>>();

  private styleOf(el: Element): CSSStyleDeclaration {
    let style = this.styles.get(el);
    if (!style) {
      style = (el.ownerDocument.defaultView ?? window).getComputedStyle(el);
      this.styles.set(el, style);
    }
    return style;
  }

  /** Whether container condition `text` (an `@container`'s prelude) holds for `el`. */
  decide(el: Element, text: string): Verdict {
    let kept = this.verdicts.get(el);
    if (!kept) {
      kept = new Map();
      this.verdicts.set(el, kept);
    }
    let verdict = kept.get(text);
    if (!verdict) {
      const why: string[] = [];
      const values = this.level(el, text, why);
      const holds = new Set([...values].map((one) => one === "T"));
      verdict =
        holds.size === 1
          ? { holds: holds.has(true) }
          : { undecided: why.join("; ") || "undecided" };
      kept.set(text, verdict);
    }
    return verdict;
  }

  /** One `@container` level: its container chosen, then its query's values. */
  private level(el: Element, text: string, why: string[]): ReadonlySet<Value> {
    const read = parsed(text);
    if (!read) {
      why.push("a condition Tune can't read");
      return ALL;
    }
    const needs = needsOf(read.query);
    if (needs.scroll) {
      why.push("scroll-state()");
      return ALL;
    }
    if (needs.unknown) {
      // A feature WebKit doesn't know selects no container: false.
      return new Set(["F"]);
    }
    let crossed = false;
    let container: Element | null = null;
    for (let up = composedParent(el); up; up = composedParent(up.el)) {
      crossed ||= up.crossed;
      const style = this.styleOf(up.el);
      if (read.name && !style.containerName.split(SPACES).includes(read.name)) {
        continue;
      }
      if (validFor(style, needs.size)) {
        container = up.el;
        break;
      }
    }
    if (crossed) {
      why.push("a shadow boundary or slot on the way to the container");
      return ALL;
    }
    if (!container) {
      return new Set(["F"]);
    }
    if (!read.query) {
      return new Set(["T"]);
    }
    const style = this.styleOf(container);
    const judge = (query: Query): ReadonlySet<Value> => {
      if ("op" in query) {
        if (query.op === "not") {
          return new Set([...judge(query.args[0] as Query)].map(not1));
        }
        return combine(query.args.map(judge), query.op === "and" ? and2 : or2);
      }
      if (query.kind === "style") {
        return this.styleLeaf(query.body, container, style, why);
      }
      if (query.kind === "feature") {
        return this.sizeLeaf(query.tokens, container, style, why);
      }
      return ALL;
    };
    return judge(read.query);
  }

  private sizeLeaf(
    tokens: readonly Token[],
    container: Element,
    style: CSSStyleDeclaration,
    why: string[]
  ): ReadonlySet<Value> {
    const both = bothAxes(tokens);
    const feature = both ? null : sizeFeature(tokens);
    const asked = new Set<string>();
    if (both) {
      asked.add("width").add("height");
    } else if (feature) {
      asked.add(feature.feature);
    }
    // A container this feature can't ask, or one with no box: unknown, as WebKit has it.
    if (!validFor(style, asked) || boxless(style)) {
      return new Set(["U"]);
    }
    const refused = refusal(both, feature, style);
    if (refused || !feature) {
      why.push(refused ?? "a size feature Tune can't read");
      return ALL;
    }
    const sizes = this.sizesOf(feature.feature, container, style);
    if (!sizes) {
      why.push("a container size that is no length");
      return ALL;
    }
    const out = new Set<Value>();
    for (const size of sizes) {
      const value = this.compared(size, feature.tests, container, style, why);
      if (!value) {
        return ALL;
      }
      out.add(value);
    }
    if (out.size > 1) {
      why.push("an auto scrollbar decides it");
    }
    return out;
  }

  /** The content size a feature compares, read off the container's style: one, or two where an auto scrollbar takes it (WebKit at aa697ddd03 measures without it, at main with it added back); null where it is no length. */
  private sizesOf(
    feature: string,
    container: Element,
    style: CSSStyleDeclaration
  ): number[] | null {
    const side = (name: string) =>
      Number.parseFloat(style.getPropertyValue(name)) || 0;
    const borderBox = style.boxSizing === "border-box";
    const across = horizontal(style);
    const onWidth =
      feature === "width" ||
      (feature === "inline-size" && across) ||
      (feature === "block-size" && !across);
    const [start, end] = onWidth ? ["left", "right"] : ["top", "bottom"];
    const box =
      side(`padding-${start}`) +
      side(`padding-${end}`) +
      side(`border-${start}-width`) +
      side(`border-${end}-width`);
    const size =
      Number.parseFloat(onWidth ? style.width : style.height) -
      (borderBox ? box : 0);
    if (!Number.isFinite(size)) {
      return null;
    }
    const html = container as HTMLElement;
    const borders = side(`border-${start}-width`) + side(`border-${end}-width`);
    const bar = onWidth
      ? html.offsetWidth - html.clientWidth - borders
      : html.offsetHeight - html.clientHeight - borders;
    const auto = (onWidth ? style.overflowY : style.overflowX).includes("auto");
    return bar > 0.5 && auto ? [size, size + bar] : [size];
  }

  /** A size against a feature's comparisons; null where one is in a unit Tune can't resolve or within {@link BAND} of its threshold. */
  private compared(
    size: number,
    tests: readonly SizeTest[],
    container: Element,
    style: CSSStyleDeclaration,
    why: string[]
  ): Value | null {
    let value: Value = "T";
    for (const test of tests) {
      const limit = this.lengthOf(test.value, container, style);
      if (limit === null) {
        why.push("a length in a unit Tune can't resolve");
        return null;
      }
      if (Math.abs(size - limit) <= BAND) {
        why.push(`within ${BAND}px of ${test.value as string}`);
        return null;
      }
      if (!compare(size, test.op, limit)) {
        value = "F";
      }
    }
    return value;
  }

  /** A threshold in px: `rem` on the root's font size, `em` on the container's own; null for any other unit. */
  private lengthOf(
    value: Token,
    container: Element,
    style: CSSStyleDeclaration
  ): number | null {
    const [, amount = "", unit = ""] =
      typeof value === "string" ? (value.match(LENGTH) ?? []) : [];
    if (!amount) {
      return null;
    }
    const of: Record<string, () => number> = {
      px: () => 1,
      rem: () =>
        Number.parseFloat(
          this.styleOf(container.ownerDocument.documentElement).fontSize
        ),
      em: () => Number.parseFloat(style.fontSize),
    };
    return Number.parseFloat(amount) * (of[unit.toLowerCase()]?.() ?? 1);
  }

  private styleLeaf(
    body: string,
    container: Element,
    style: CSSStyleDeclaration,
    why: string[]
  ): ReadonlySet<Value> {
    const text = body.trim();
    if (RANGE.test(text)) {
      why.push("a style() range");
      return ALL;
    }
    const [, name = "", raw] = text.match(STYLE_TEST) ?? [];
    if (!name) {
      why.push("style() of a standard property");
      return ALL;
    }
    if (this.typed(container.ownerDocument, name)) {
      why.push("a typed registration");
      return ALL;
    }
    const have = style.getPropertyValue(name).trim();
    const want = raw?.trim();
    if (want === undefined) {
      if (have === "") {
        why.push("style(--x) reads empty");
        return ALL;
      }
      return new Set(["T"]);
    }
    if (!ONE_TOKEN.test(want) || want.includes("var(")) {
      why.push("a style() value of more than one token");
      return ALL;
    }
    if (have === want) {
      return new Set(["T"]);
    }
    if (have.toLowerCase() === want.toLowerCase()) {
      why.push("values that differ by case");
      return ALL;
    }
    return new Set(["F"]);
  }

  /** Whether `name` is registered with a typed syntax in `doc`: `initial` then computes to a value on Tune's own reference element, an empty one otherwise. Kept for the document's life. */
  private typed(doc: Document, name: string): boolean {
    let kept = typedKept.get(doc);
    if (!kept) {
      kept = new Map();
      typedKept.set(doc, kept);
    }
    let typed = kept.get(name);
    if (typed === undefined) {
      const ref = references.get(doc) as HTMLElement | undefined;
      if (!ref?.isConnected) {
        return true;
      }
      ref.style.setProperty(name, "initial");
      typed = this.styleOf(ref).getPropertyValue(name).trim() !== "";
      ref.style.removeProperty(name);
      kept.set(name, typed);
    }
    return typed;
  }
}

const typedKept = new WeakMap<Document, Map<string, boolean>>();

/** A verdict on a condition: it holds or not; or why Tune can't tell. */
export type Verdict = { holds: boolean } | { undecided: string };

/** Why a size feature on a container of `style` is left undecided; null where it can be decided. */
function refusal(
  both: boolean,
  feature: SizeFeature | null,
  style: CSSStyleDeclaration
): string | null {
  if (both) {
    return "aspect-ratio or orientation";
  }
  if (!BOXED.has(style.display)) {
    return `a container of display ${style.display}`;
  }
  if (style.contentVisibility && style.contentVisibility !== "visible") {
    return "content-visibility";
  }
  return feature?.boolean ? "a size feature with no value" : null;
}

function compare(size: number, op: string, limit: number): boolean {
  switch (op) {
    case "<":
      return size < limit;
    case "<=":
      return size <= limit;
    case ">":
      return size > limit;
    case ">=":
      return size >= limit;
    default:
      return size === limit;
  }
}

/** An element's parent along the composed tree, and whether the step crosses a slot or a shadow boundary. */
function composedParent(el: Element): { crossed: boolean; el: Element } | null {
  if (el.assignedSlot) {
    return { el: el.assignedSlot, crossed: true };
  }
  if (el.parentElement) {
    return { el: el.parentElement, crossed: false };
  }
  const up = el.parentNode;
  return up && up.nodeType === Node.DOCUMENT_FRAGMENT_NODE && "host" in up
    ? { el: (up as ShadowRoot).host, crossed: true }
    : null;
}
