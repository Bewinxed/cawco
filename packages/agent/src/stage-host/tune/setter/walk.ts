/**
 * The reach walk (plan 3.4): from the class attribute at an element's own
 * place, every string literal, template part and class-object key the
 * element's class can come from, each with its span.
 *
 * It works out which branch or variant gave a literal only where a constant
 * at the element's use says so (`size="sm"`, a prop left at its default).
 * It keeps two facts per literal, for each route it was reached by:
 * - the choices on the way (a conditional's branch, a variant group's
 *   option, a list's element, a snippet's render site): two literals whose
 *   routes take different branches of one choice exclude each other. A
 *   choice inside a function or a recipe is one per call, so two calls of
 *   one recipe in one class never exclude each other;
 * - the merging calls on the way, each by its place and the calls it was
 *   reached through.
 *
 * Names are followed to their bindings: a `const`, `$derived` or `{@const}`
 * (and every value a `let` is assigned), an import through the project's
 * resolver, a component prop to the tag that calls that component in the
 * element's chain of use sites (C6 D2), a snippet's parameter to the
 * arguments of its `{@render}`s (D3), a call into a project function
 * through its returns with its parameters bound to the call's arguments. A
 * recipe (`tv`, `cva`) and a merging call are known by `tables.ts`, matched
 * by resolved import. Only class positions are read for classes: a
 * recipe's variant picks, `defaultVariants` and compound conditions are
 * names, and an object is a class dictionary only where it stands as a
 * class.
 *
 * Anything the walk can't follow leaves the reach open, with where and
 * why: a value from data, a spread of unknown props, a call into code
 * outside both tables, a function that calls itself, and every place a
 * library merges props into an element the project's tag doesn't show
 * (D4: Base UI's `render`, Radix's `asChild`, but where what they put on it
 * is told apart, {@link Start.round}; an element a library hook draws
 * inside a project component). What a library's component hands a snippet
 * (bits-ui's `child`) is read in its own source.
 */

import { tuneWords as words } from "@cawco/core/words/tune";
import { Effect } from "effect";
import {
  attributeName,
  attributesOf,
  type Code,
  childrenOf,
  lineAt,
  type Node,
  nameOf,
  nodeAt,
  textOf,
} from "../source";
import { autoImports } from "../vue-uses";
import type { Merge } from "./merged";
import { mergerOf } from "./merger";
import { exported, imported } from "./modules";
import { inPackages, TuneProject } from "./project";
import {
  type Binding,
  callScope,
  frameId,
  isFunction,
  isRune,
  lookup,
  moduleFrame,
  namesIn,
  returnsOf,
  type Scope,
  scopeAt,
  thisScope,
  type Use,
} from "./scope";
import {
  CLASS_KEYS,
  callKindOf,
  describeExport,
  type MergeRule,
  type PackageExport,
} from "./tables";
import {
  classKeysOf,
  everyNode,
  isComponentTag,
  listAt,
  tagNameOf,
  tagPathAtOffset,
} from "./tags";
import type {
  Choice,
  Ctx,
  Instance,
  MergerSource,
  Recipe,
  Value,
} from "./values";

/* --- What a reach holds ---------------------------------------------------- */

/** One way the walk reached a literal. */
export interface Route {
  choices: Choice[];
  /** Whether every `a && b` it passes holds, where their tests are constants at this use ({@link Walk.constantOf}): true with none; null where one may change while the page runs. */
  held: boolean | null;
  /** The merging calls between the literal and the element, each by its id (the calls it was reached through, then its place). */
  merges: string[];
  /** It passes an `a && b`: with `a` false the literal isn't there, and no other is in its place, so it is no choice. */
  optional: boolean;
}

/** A class in a literal: its name and its offset in the file. */
interface Token {
  at: number;
  name: string;
}

/** A literal a class can come from. */
export interface Literal {
  end: number;
  /** A class object's key: its whole property (`"p-4": on`), which goes with its last class; absent for any other literal. */
  entry?: { end: number; start: number };
  /** Its file, absolute. */
  file: string;
  /** `file:start`, one per literal. */
  id: string;
  /** Where text can go in so the literal gains a class: just inside its opening quote or its first text; null for a name (an identifier key, a `class:` directive). */
  insertAt: number | null;
  /** A string, a template, a Svelte attribute's text, a class object's key, a `class:` directive. */
  kind: "string" | "template" | "text" | "key" | "directive";
  /** Its 1-based line. */
  line: number;
  routes: Route[];
  start: number;
  /** The whole classes it holds (a class touching an interpolation is built from parts and is none). */
  tokens: Token[];
}

/** Where the walk could not follow the class. */
export interface Open {
  file: string;
  line: number;
  /** Set where a function that puts classes together stopped the walk ({@link Walk.mergeUnproven}): any class passed through it is its own to keep or drop. */
  merger?: true;
  /** How many literals the walk had met before it: where what stopped it stands among them. */
  met: number;
  /** Set where it is a component's prop no use site was given for ({@link Reach.unplaced}). */
  prop?: true;
  /** What the class comes from, for the person, where the binding that stopped the walk says it (Astro's `Astro.props`). */
  said?: string;
  text: string;
  why: string;
}

/** A call the walk met in a class, and what it does to the classes (C8). */
interface CallMet {
  /** Where the call starts in its file. */
  at: number;
  callee: string;
  file: string;
  /** What the callee resolved to. */
  identity: string;
  line: number;
  /** What merges there, where the project's own merger is told ({@link Reach.merges}). */
  merger: MergerSource | null;
  /** Whether it merges; null where the walk could not tell. */
  merges: boolean | null;
  /** Its id as a route names it, when it merges. */
  merging: string | null;
  /** How it takes one more class: as a last argument (a merging, joining or project function), as a `class` key of its props (a recipe or a recipe's slot); null where the walk can't tell. */
  takes: "argument" | "class-key" | null;
}

/**
 * A spread that can give a tag's attribute in place of the one written for
 * it: one after the attribute (a later attribute replaces an earlier one),
 * or any where the tag writes none (one added stands before the spread, or
 * takes the place of what it gives). Its text and its line.
 */
export interface Replacing {
  line: number;
  text: string;
}

/** A component of the project's: a component file, or a function in a script. */
export interface Component {
  /** Its file, absolute. */
  file: string;
  /** Its function (JSX); null for a component file (`.svelte`, `.vue`, `.astro`). */
  fn: Node | null;
}

/** Where something stands in for a prop met past `choices`, `fallback` its default ({@link Passage.spares}). */
const sparedAt = (
  choices: readonly Choice[],
  fallback: Node | null
): Passage["spares"] => {
  const either = choices.filter(({ unpassed }) => unpassed === false);
  if (either.some(({ falsy }) => falsy)) {
    return "empty";
  }
  return either.length > 0 || (fallback !== null && !isEmptyText(fallback))
    ? "absent"
    : null;
};

/** What the branch at `at` of an `a ?? b` or an `a || b` is to a prop left out ({@link Choice}); nothing for a conditional's. */
const eitherSide = (
  { operator, type }: Node,
  at: number
): Pick<Choice, "falsy" | "unpassed"> =>
  type === "LogicalExpression"
    ? { unpassed: at === 1, ...(operator === "||" ? { falsy: true } : {}) }
    : {};

/** Whether a default is text with no class in it (`class: c = ""`). */
const isEmptyText = ({ type, value }: Node): boolean =>
  (type === "Literal" || type === "StringLiteral") &&
  typeof value === "string" &&
  value.trim() === "";

/** A component prop a class is read from: whose it is, by what key, and how it reaches the element. */
export interface PropRead {
  /** The choices on the way from the element's class to the prop: the class it gives reaches the element where each takes its branch. */
  choices: Choice[];
  key: string;
  /** The merging calls between the prop's value and the element (as a route names them). */
  merges: string[];
  /** How many literals the walk had met before it: where its classes stand among them. */
  met: number;
  /** The component whose prop it is. */
  of: Component;
  /** It passes an `a && b` on the way ({@link Route}). */
  optional: boolean;
}

/** A component prop the walk read at a use site: where a class added at that use site goes in. */
export interface Passage extends PropRead {
  /** Its attribute on the use-site tag; null where the tag passes it by a spread or not at all. */
  attribute: { end: number; start: number } | null;
  /** The use site binds it (`bind:open`), so the component or the page may change it. */
  bound: boolean;
  /** Its value is what reaches the element's class: false for a prop whose value is an object the element's tag spreads (`{...triggerData}`), of which a key may. */
  carriesClass: boolean;
  /** The component the use site calls, as its tag names it. */
  component: string;
  file: string;
  /** The component hands the element its props by a snippet, and doesn't draw it ({@link Use}): a class given here reaches the element, whose own tag stands elsewhere. */
  handed: boolean;
  /** How many of the element's use sites stand from this one out, it among them. */
  out: number;
  /** The spread on the use-site tag that can give the prop in place of one written there ({@link Replacing}); null for none. */
  replaced: Replacing | null;
  /** Where the component stands something else in for the prop: where a use leaves it out (`absent`: its default, the other side of a `??`), or passes it empty too (`empty`: of a `||`); null where it doesn't. */
  spares: "absent" | "empty" | null;
  /** Where the use-site tag starts in its file. */
  tag: number;
}

/** Everything the walk found for one element. */
export interface Reach {
  calls: CallMet[];
  literals: Literal[];
  /** Each merging call by its id (as a route names it), with the project's merger it goes through; null for one that can't be called. */
  merges: ReadonlyMap<string, Merge | null>;
  opens: Open[];
  passages: Passage[];
  /** The spread on the start tag that can give its class in place of one written there; null for none. */
  replaced: Replacing | null;
  /** The component props a class is read from that no use site was given for. */
  unplaced: PropRead[];
}

/* --- The walk's state ------------------------------------------------------- */

/** A context read past a spread's object: what it reads now is read as any value is. */
const withoutSpread = ({ spread: _, ...ctx }: Ctx): Ctx => ctx;

/** One config object of a recipe: its fields, where its values are read, and whether it is `tv`'s. */
interface Config {
  at: Ctx;
  fields: Map<string, Node>;
  tv: boolean;
  /** Whether every field it has is told: it spreads no other object in. */
  whole: boolean;
}

/** The option each variant group of one recipe call takes at this use ({@link Walk.pickOf}), null where it takes none; a group with no entry may take any. */
type Picks = ReadonlyMap<string, string | null>;

/** What an expression is, where it is a constant at this use ({@link Walk.constantOf}). */
interface Constant {
  is: unknown;
}

/** What calling a value does. */
type Callee =
  | { identity: string; kind: "join" }
  | { identity: string; kind: "merge"; merger: MergerSource | null }
  | {
      identity: string;
      kind: "maker";
      /** The package's own (`tv`), or what `createTV(options)` makes. */
      of: PackageExport;
      options: Value | null;
      rule: MergeRule;
      shape: "tv" | "cva";
    }
  | {
      identity: string;
      kind: "makes-recipe";
      of: PackageExport;
      rule: MergeRule;
      shape: "tv";
    }
  | { identity: string; kind: "makes-merge"; of: PackageExport }
  | {
      identity: string;
      kind: "makes-joiner";
      of: PackageExport;
      rule: MergeRule;
    }
  | { identity: string; kind: "curried"; of: PackageExport; rule: MergeRule }
  | {
      identity: string;
      inner: Node;
      innerCtx: Ctx;
      kind: "curried-result";
      of: PackageExport;
      rule: MergeRule;
    }
  | { kind: "recipe"; recipe: Recipe }
  | { instance: Instance; kind: "instance" }
  | { instance: Instance; kind: "slot"; slot: string }
  | { ctx: Ctx; fn: Node; kind: "function" }
  | { kind: "list-method"; method: string }
  | { identity: string; kind: "joins-props" }
  | { kind: "unknown"; why: string };

/** What a recipe config's `twMerge` option holds: absent, `false`, a merging function, another value, or unknown. */
type MergeOption = "false" | "function" | "other" | "unknown" | undefined;

type Walked<A> = Effect.Effect<A, never, TuneProject>;
type Take = (value: Value) => Walked<void>;

/** How deep the walk follows expressions before it calls a reach open: past any helper chain a design system writes. */
const DEPTH = 60;
/** How deep a project function's returns are followed to tell whether it merges. */
const MERGE_DEPTH = 4;
/** How many components a snippet is followed through, each handing it on among the rest of its props. */
const HANDED_DEPTH = 8;
const WHITESPACE = /\s/u;
const SPACES = /\s+/gu;
const WRAPPERS = new Set([
  "TSAsExpression",
  "TSSatisfiesExpression",
  "TSNonNullExpression",
  "ParenthesizedExpression",
  "ChainExpression",
  "TSTypeAssertion",
  "TSInstantiationExpression",
]);
/** List and string methods whose result's classes are their receiver's (and `concat`'s arguments'). */
const LIST_METHODS = new Set([
  "join",
  "filter",
  "concat",
  "trim",
  "toString",
  "flat",
  "trimStart",
  "trimEnd",
]);
const LISTY = new Set([
  "ArrayExpression",
  "Literal",
  "TemplateLiteral",
  "StringLiteral",
]);
const STRINGS = new Set(["Literal", "StringLiteral"]);
const CONSTANTS = new Set([
  "Literal",
  "StringLiteral",
  "NumericLiteral",
  "BooleanLiteral",
]);
const NOTHING = new Set([
  "UnaryExpression",
  "UpdateExpression",
  "NumericLiteral",
  "BooleanLiteral",
  "NullLiteral",
]);
const PASS_THROUGH = new Set([
  "ConditionalExpression",
  "LogicalExpression",
  "ParenthesizedExpression",
  "JSXExpressionContainer",
]);
const NODE_MODULES = "/node_modules/";

/** Each whitespace-separated class in `text`, with its offset there. */
function classesIn(text: string): { at: number; name: string }[] {
  const out: { at: number; name: string }[] = [];
  let at = 0;
  while (at < text.length) {
    while (at < text.length && WHITESPACE.test(text[at] ?? "")) {
      at += 1;
    }
    const from = at;
    while (at < text.length && !WHITESPACE.test(text[at] ?? "")) {
      at += 1;
    }
    if (at > from) {
      out.push({ at: from, name: text.slice(from, at) });
    }
  }
  return out;
}

/** A non-computed property key's text: an identifier's name or a string's value. */
const keyText = (key: Node | null): string | null => {
  if (key?.type === "Identifier") {
    return nameOf(key);
  }
  return typeof key?.value === "string" ? key.value : null;
};

/** A list element, or what a spread in its place spreads. */
const spreadOf = (element: Node): Node | null =>
  element.type === "SpreadElement" ? nodeAt(element, "argument") : element;

/** An object literal's own properties by key (non-computed, string or identifier keys). */
function fieldsOf(node: Node): Map<string, Node> {
  const out = new Map<string, Node>();
  for (const property of listAt(node, "properties")) {
    if (property.type === "SpreadElement" || property.computed) {
      continue;
    }
    const name = keyText(nodeAt(property, "key"));
    const value = nodeAt(property, "value");
    if (name !== null && value) {
      out.set(name, value);
    }
  }
  return out;
}

/** Whether an object literal names all it holds: it spreads nothing in, and computes no key. */
const namesAll = (node: Node): boolean =>
  node.type === "ObjectExpression" &&
  listAt(node, "properties").every(
    (one) => one.type !== "SpreadElement" && !one.computed
  );

/** An object literal's own properties, in order; none for any other value. */
const entriesOf = (node: Node | undefined): [string, Node][] =>
  node?.type === "ObjectExpression" ? [...fieldsOf(node)] : [];

/** A recipe's variant groups, its own before those only the recipe it extends has. */
const groupsOf = (configs: readonly Config[]): string[] => [
  ...new Set(
    configs
      .toReversed()
      .flatMap(({ fields }) => entriesOf(fields.get("variants")))
      .map(([group]) => group)
  ),
];

/** The branch option `option` of `group` is, of the recipe call `id` names: taken or not, where the call's pick is told. */
function optionChoice(
  { id, picks }: { id: string; picks: Picks },
  group: string,
  option: string
): Choice {
  const pick = picks.get(group);
  return {
    branch: option,
    id: `${id}:${group}`,
    ...(pick === undefined ? {} : { taken: pick === option }),
  };
}

/** Where a recipe called with `props` reads its pick of `group`, in the order it asks: each of them, then its configs' defaults, its own before one it extends; `told` where what stands there is all it says. */
const picksIn = (
  group: string,
  props: readonly { at: Ctx; node: Node }[],
  configs: readonly Config[]
): { at: Ctx; told: boolean; value: Node | undefined }[] => [
  ...props.map(({ at, node }) => ({
    at,
    told: namesAll(node),
    value: fieldsOf(node).get(group),
  })),
  ...configs.toReversed().map(({ at, fields, whole }) => {
    const defaults = fields.get("defaultVariants");
    return {
      at,
      told: whole && (defaults === undefined || namesAll(defaults)),
      value: defaults && fieldsOf(defaults).get(group),
    };
  }),
];

/** What a recipe reads constant `value` of a variant group as: an option (null for none of them), or, with `option` undefined, as given nothing, which leaves it to what is asked next. Null for a value that can't be told. */
function optionSaid(
  value: unknown,
  shape: Recipe["shape"]
): { option: string | null | undefined } | null {
  if (value === undefined) {
    return { option: undefined };
  }
  if (typeof value === "string") {
    // `cva` takes the default for empty text, `tv` its `false`.
    return { option: value || (shape === "tv" ? "false" : undefined) };
  }
  if (typeof value === "boolean" || typeof value === "number") {
    return { option: String(value) };
  }
  // `cva` takes no option for null; to `tv` it is `false` in a compound, and none elsewhere.
  return value === null && shape === "cva" ? { option: null } : null;
}

/** The object literals of an array literal (a config's `compoundVariants`), each as its properties. */
const objectsIn = (list: Node | undefined): Map<string, Node>[] =>
  listAt(list ?? null, "elements")
    .filter((one) => one.type === "ObjectExpression")
    .map((one) => fieldsOf(one));

/** Whether `key` is one a recipe takes a class by. */
const isClassKey = (key: string): boolean =>
  CLASS_KEYS.some((one) => one === key);

/** The variant options a compound asks for, by group: each it names one of; one of several isn't told apart. */
const optionsOf = (compound: Map<string, Node>): [string, string][] =>
  [...compound].flatMap(([group, { type, value }]): [string, string][] =>
    type.endsWith("Literal") && !isClassKey(group) && value !== undefined
      ? [[group, String(value)]]
      : []
  );

/** A recipe entry's or a call's class: its `class`, else its `className`. */
const classField = (fields: Map<string, Node>): Node | undefined =>
  fields.get("class") ?? fields.get("className");

/** A `+` chain's operands, left to right. */
function flattenPlus(node: Node): Node[] {
  const left = nodeAt(node, "left");
  const right = nodeAt(node, "right");
  if (
    node.type === "BinaryExpression" &&
    node.operator === "+" &&
    left &&
    right
  ) {
    return [...flattenPlus(left), ...flattenPlus(right)];
  }
  return [node];
}

/** A file's path from its `src/` on, for reading. */
const short = (file: string): string => {
  const at = file.lastIndexOf("/src/");
  return at === -1 ? file : file.slice(at + 1);
};

/** Each `{@render name(…)}` in a Svelte file: its path from the template's root, and its arguments. */
function renderSites(
  code: Code,
  name: string
): { args: Node[]; path: Node[] }[] {
  if (!code.fragment) {
    return [];
  }
  const out: { args: Node[]; path: Node[] }[] = [];
  const visit = (node: Node, path: Node[]) => {
    const here = [...path, node];
    if (node.type === "RenderTag") {
      let call = nodeAt(node, "expression");
      if (call?.type === "ChainExpression") {
        call = nodeAt(call, "expression");
      }
      if (
        call?.type === "CallExpression" &&
        nameOf(nodeAt(call, "callee")) === name
      ) {
        out.push({ args: listAt(call, "arguments"), path: here });
      }
    }
    for (const child of childrenOf(node)) {
      visit(child, here);
    }
  };
  visit(code.fragment, []);
  return out;
}

/** Why a JSX tag's element gets props a library merges in (a `render` prop or key, an `asChild` parent), with the tag that has it do so where there is one; null when it doesn't (D4). */
function mergedBy(path: Node[]): { by: Node | null; why: string } | null {
  const opening = path.at(-1);
  let at = path.length - 2;
  if (
    opening?.type !== "JSXOpeningElement" ||
    path[at]?.type !== "JSXElement"
  ) {
    return null;
  }
  const parent = path[at - 1];
  const holder = nodeAt(parent ?? null, "openingElement");
  if (
    parent?.type === "JSXElement" &&
    holder &&
    attributesOf(holder).some((one) => attributeName(one) === "asChild")
  ) {
    return {
      by: holder,
      why: "the child of an `asChild` component, which merges props into it",
    };
  }
  at -= 1;
  while (at >= 0 && PASS_THROUGH.has((path[at] as Node).type)) {
    at -= 1;
  }
  const above = path[at];
  if (above?.type === "JSXAttribute" && attributeName(above) === "render") {
    return {
      by: path[at - 1] ?? null,
      why: "rendered by its component through the `render` prop, which merges props into it",
    };
  }
  if (above?.type === "Property" && nameOf(nodeAt(above, "key")) === "render") {
    return {
      by: null,
      why: "handed to a library as `render`, which merges props into it",
    };
  }
  return null;
}

/** A class built in parts (a template, a Svelte attribute's text and tags, a `+` chain): its text runs and the expressions between them. */
class Parts {
  readonly #code: Code;
  readonly #kind: Literal["kind"];
  readonly #segments: Node[];

  constructor(code: Code, kind: Literal["kind"], segments: Node[]) {
    this.#code = code;
    this.#kind = kind;
    this.#segments = segments;
  }

  /** Whether a segment is text: a template's or an attribute's run, or a string of a `+` chain. */
  isText(node: Node | undefined): boolean {
    return (
      node !== undefined &&
      (node.type === "Text" ||
        node.type === "TemplateText" ||
        (STRINGS.has(node.type) &&
          this.#kind === "string" &&
          typeof node.value === "string"))
    );
  }

  /** Where a text segment's own text starts: inside a string's quotes. */
  inside(node: Node): number {
    return STRINGS.has(node.type) ? node.start + 1 : node.start;
  }

  #raw(node: Node): string {
    return STRINGS.has(node.type)
      ? this.#code.text.slice(node.start + 1, node.end - 1)
      : this.#code.text.slice(node.start, node.end);
  }

  /** Whether the segment beside an expression leaves white space (or nothing) on its side: `end` its last character, else its first. */
  #spaced(node: Node | undefined, end: boolean): boolean {
    if (!(node && this.isText(node))) {
      return true;
    }
    const text = this.#raw(node);
    const edge = end ? text.at(-1) : text[0];
    return text.length === 0 || WHITESPACE.test(edge ?? "");
  }

  /** Whether expression segment `at` stands apart from the text round it, so it is a class of its own. */
  apart(at: number): boolean {
    return (
      this.#spaced(this.#segments[at - 1], true) &&
      this.#spaced(this.#segments[at + 1], false)
    );
  }

  /** Text segment `at`'s whole classes, and whether one touches an expression (a class built from parts). */
  textClasses(at: number): { glued: boolean; tokens: Token[] } {
    const segment = this.#segments[at] as Node;
    const text = this.#raw(segment);
    const touchesBefore = at > 0 && !this.isText(this.#segments[at - 1]);
    const touchesAfter =
      at < this.#segments.length - 1 && !this.isText(this.#segments[at + 1]);
    const tokens: Token[] = [];
    let glued = false;
    for (const one of classesIn(text)) {
      if (
        (touchesBefore && one.at === 0) ||
        (touchesAfter && one.at + one.name.length === text.length)
      ) {
        glued = true;
      } else {
        tokens.push({ name: one.name, at: this.inside(segment) + one.at });
      }
    }
    return { glued, tokens };
  }
}

/** Whether an attribute names prop or attribute `key` (a `bind:` too). */
const namesKey = (attribute: Node, key: string): boolean =>
  (attribute.type === "Attribute" ||
    attribute.type === "JSXAttribute" ||
    attribute.type === "BindDirective") &&
  attributeName(attribute) === key;

/** The name a component tag calls: the binding Vue resolves a kebab-case tag to (`<my-button>` is `MyButton`, vue.ts `resolves`), else the tag as written. */
const calledName = (code: Code, tag: Node): string =>
  typeof tag.resolves === "string" ? tag.resolves : tagNameOf(code, tag);

/** Whether two routes are the same: the same choices and the same merging calls. */
const sameRoute = (a: Route, b: Route): boolean =>
  a.optional === b.optional &&
  a.held === b.held &&
  a.merges.length === b.merges.length &&
  a.merges.every((one, at) => b.merges[at] === one) &&
  a.choices.length === b.choices.length &&
  a.choices.every(
    (one, at) =>
      b.choices[at]?.id === one.id && b.choices[at]?.branch === one.branch
  );

/** Whether conditions all hold: false where one doesn't, null where one can't be told and none is known not to. */
export function allHold(said: readonly (boolean | null)[]): boolean | null {
  if (said.includes(false)) {
    return false;
  }
  return said.includes(null) ? null : true;
}

/** One element's walk: what it found so far. */
class Walk {
  readonly calls: CallMet[] = [];
  readonly literals = new Map<string, Literal>();
  readonly opens: Open[] = [];
  readonly passages: Passage[] = [];
  readonly unplaced: PropRead[] = [];
  /** The spread on the start tag that can give its class in place of one written there. */
  replaced: Replacing | null = null;
  readonly #project: TuneProject["Service"];
  /** What is known of the components round the element ({@link Start.round}). */
  readonly #round: Start["round"];

  constructor(project: TuneProject["Service"], round?: Start["round"]) {
    this.#project = project;
    this.#round = round;
  }

  /* --- Bookkeeping ---------------------------------------------------------- */

  literal(ctx: Ctx, found: Omit<Literal, "id" | "line" | "routes">): void {
    const id = `${found.file}:${found.start}`;
    const route: Route = {
      choices: ctx.choices,
      held: ctx.held,
      merges: ctx.merges,
      optional: ctx.optional,
    };
    const had = this.literals.get(id);
    if (!had) {
      const line = lineAt(ctx.scope.code.text, found.start);
      this.literals.set(id, { ...found, id, line, routes: [route] });
    } else if (!had.routes.some((one) => sameRoute(one, route))) {
      had.routes.push(route);
    }
  }

  open(
    node: Node | null,
    ctx: Ctx,
    why: string,
    said?: string,
    kind?: "merger" | "prop"
  ): void {
    const { code } = ctx.scope;
    this.opens.push({
      met: this.literals.size,
      ...(node
        ? {
            file: code.file,
            line: lineAt(code.text, node.start),
            text: textOf(code, node).replace(SPACES, " ").slice(0, 100),
            why,
          }
        : { file: code.file, line: 0, text: "", why }),
      ...(said ? { said } : {}),
      ...(kind ? { [kind]: true } : {}),
    });
  }

  /** A call that puts classes together, whose merging the walk can't prove: the reach opened at `at` (the function, where it is one of the project's), naming `name`. Which class wins there is then not read as a join. */
  mergeUnproven(at: Node, ctx: Ctx, name: string): void {
    const why = `whether \`${name}\` merges classes isn't in its code`;
    const { code } = ctx.scope;
    const line = lineAt(code.text, at.start);
    if (
      !this.opens.some(
        (one) => one.file === code.file && one.line === line && one.why === why
      )
    ) {
      this.open(at, ctx, why, words.mergeUnproven(name), "merger");
    }
  }

  /** The reach opened at a server template's construct (`{% if a %}`, `{{ tone }}`), said in `say`'s words with the construct quoted. */
  templated(node: Node, ctx: Ctx, say: (construct: string) => string): void {
    const construct = textOf(ctx.scope.code, node);
    this.open(node, ctx, say(construct), say(construct));
  }

  /** The reach opened at the tag `path` ends with where a component it is given to may put classes on it ({@link mergedBy}), said after `where`. */
  openMerged(path: Node[], ctx: Ctx, where = ""): void {
    const merged = this.#round ? null : mergedBy(path);
    if (merged) {
      const name = merged.by && tagNameOf(ctx.scope.code, merged.by);
      this.open(
        path.at(-1) as Node,
        ctx,
        `${where}${merged.why}`,
        words.mayClass(name)
      );
    }
  }

  /** `open` unless the walk only asks (`quiet`). */
  openUnless(
    quiet: boolean,
    node: Node | null,
    ctx: Ctx,
    why: string,
    said?: string
  ): void {
    if (!quiet) {
      this.open(node, ctx, why, said);
    }
  }

  choiceId(node: Node, ctx: Ctx): string {
    return `${ctx.instance}|${ctx.scope.code.file}:${node.start}`;
  }

  /** A file the walk reads past the element's own, or null with the reach opened. */
  read(file: string, ctx: Ctx, node: Node | null): Walked<Code | null> {
    return this.#project.read(file).pipe(
      Effect.map((code): Code | null => code),
      Effect.catchTag("SourceUnreadable", (error) =>
        Effect.sync(() => {
          this.open(node, ctx, error.message);
          return null;
        })
      )
    );
  }

  /* --- The tag ------------------------------------------------------------- */

  /** The classes a tag's attributes give: its class attribute, its `class:` directives, Solid's `classList`, a spread that may carry a class. */
  tagClasses(
    tag: Node,
    ctx: Ctx,
    keys: { key: string; list: string | null }
  ): Walked<void> {
    return Effect.gen({ self: this }, function* () {
      for (const attribute of attributesOf(tag)) {
        if (attribute.type === "ClassDirective") {
          this.directive(attribute, ctx);
        }
        if (attribute.type === "TemplateAttribute") {
          // A server template's syntax among the tag's attributes: it may write a class, or another in place of the one written.
          this.templated(attribute, ctx, words.templateAttributes);
          const { code } = ctx.scope;
          this.replaced ??= {
            line: lineAt(code.text, attribute.start),
            text: textOf(code, attribute),
          };
        }
      }
      for (const key of keys.list ? [keys.key, keys.list] : [keys.key]) {
        const { replaced, values } = yield* this.passedAt(tag, key, ctx, false);
        this.replaced ??= replaced;
        for (const value of values) {
          yield* this.classesOfValue(value);
        }
      }
    });
  }

  /** A `class:name` directive: the name is the class. */
  directive(attribute: Node, ctx: Ctx): void {
    this.literal(ctx, {
      file: ctx.scope.code.file,
      start: attribute.start,
      end: attribute.end,
      kind: "directive",
      insertAt: null,
      tokens: [
        {
          name: attributeName(attribute),
          at: attribute.start + "class:".length,
        },
      ],
    });
  }

  /** A Svelte attribute's value (true, one expression tag, text and expression tags) or a JSX attribute's. */
  attributeValue(value: unknown, ctx: Ctx): Walked<void> {
    return Effect.gen({ self: this }, function* () {
      if (value === true || value === null || value === undefined) {
        return;
      }
      if (Array.isArray(value)) {
        yield* this.parts(
          value.filter(
            (one): one is Node => typeof one === "object" && one !== null
          ),
          ctx,
          "text"
        );
        return;
      }
      const node = value as Node;
      if (
        node.type === "ExpressionTag" ||
        node.type === "JSXExpressionContainer"
      ) {
        const expression = nodeAt(node, "expression");
        if (expression && expression.type !== "JSXEmptyExpression") {
          yield* this.classes(expression, ctx);
        }
        return;
      }
      yield* this.classes(node, ctx);
    });
  }

  /* --- Classes ------------------------------------------------------------- */

  /** The classes an expression in a class's place gives. */
  classes(node: Node, ctx: Ctx): Walked<void> {
    return Effect.gen({ self: this }, function* () {
      if (ctx.depth > DEPTH) {
        this.open(node, ctx, "deeper than the walk follows");
        return;
      }
      const inner: Ctx = { ...ctx, depth: ctx.depth + 1 };
      const wrapped = WRAPPERS.has(node.type)
        ? nodeAt(node, "expression")
        : null;
      if (wrapped) {
        yield* this.classes(wrapped, inner);
        return;
      }
      if (NOTHING.has(node.type) || WRAPPERS.has(node.type)) {
        return;
      }
      yield* this.classesOfNode(node, inner);
    });
  }

  /** `classes` past its depth guard and wrappers: by the node's kind. */
  classesOfNode(node: Node, ctx: Ctx): Walked<void> {
    const each = (branch: Node, at: Ctx) => this.classes(branch, at);
    switch (node.type) {
      case "Literal":
      case "StringLiteral":
        return Effect.sync(() => {
          if (typeof node.value === "string") {
            this.stringLiteral(node, ctx);
          }
        });
      case "TemplateLiteral":
        return this.template(node, ctx);
      case "ArrayExpression":
        return this.eachClass(listAt(node, "elements").map(spreadOf), ctx);
      case "ObjectExpression":
        return this.dictionary(node, ctx);
      case "ConditionalExpression":
        return this.branches(
          node,
          [nodeAt(node, "consequent"), nodeAt(node, "alternate")],
          ctx,
          each
        );
      case "LogicalExpression":
        return this.logical(node, ctx, each);
      case "BinaryExpression":
        return node.operator === "+"
          ? this.parts(flattenPlus(node), ctx, "string")
          : Effect.void;
      case "SequenceExpression":
        return this.eachClass(
          [listAt(node, "expressions").at(-1) ?? null],
          ctx
        );
      case "Identifier":
      case "MemberExpression":
        return this.valuesOf(node, ctx).pipe(
          Effect.flatMap((values) =>
            Effect.forEach(values, (value) => this.classesOfValue(value), {
              discard: true,
            })
          )
        );
      case "CallExpression":
        return this.call(node, ctx);
      default:
        return Effect.sync(() =>
          this.open(node, ctx, `a ${node.type} the walk doesn't read`)
        );
    }
  }

  /** The classes each of `nodes` gives, in a class's place. */
  eachClass(nodes: readonly (Node | null)[], ctx: Ctx): Walked<void> {
    return Effect.forEach(
      nodes,
      (node) => (node ? this.classes(node, ctx) : Effect.void),
      { discard: true }
    );
  }

  /** The classes a value gives. */
  classesOfValue(value: Value): Walked<void> {
    return Effect.gen({ self: this }, function* () {
      if ("node" in value) {
        yield* this.classes(value.node, value.ctx);
      } else if ("parts" in value) {
        yield* this.attributeValue(value.parts, value.ctx);
      } else if ("list" in value) {
        for (const one of value.list) {
          yield* this.classes(one, value.ctx);
        }
      } else if ("props" in value) {
        this.open(null, value.ctx, "a component's whole props used as a class");
      } else if ("pkg" in value) {
        this.open(
          null,
          value.ctx,
          `a package's export used as a class (${describeExport(value.pkg)})`
        );
      } else if ("svelte" in value || "module" in value) {
        this.open(null, value.ctx, "a component or a module used as a class");
      } else {
        this.open(
          null,
          value.ctx,
          "a recipe's slot function used as a class without a call"
        );
      }
    });
  }

  /** A string literal: the text between its quotes is one literal. */
  stringLiteral(node: Node, ctx: Ctx): void {
    const text = ctx.scope.code.text.slice(node.start + 1, node.end - 1);
    const tokens = classesIn(text).map((one) => ({
      name: one.name,
      at: node.start + 1 + one.at,
    }));
    if (tokens.length > 0) {
      this.literal(ctx, {
        file: ctx.scope.code.file,
        start: node.start,
        end: node.end,
        kind: "string",
        insertAt: node.start + 1,
        tokens,
      });
    }
  }

  /** A template literal: its text runs (one literal), and its interpolations. */
  template(node: Node, ctx: Ctx): Walked<void> {
    const segments: Node[] = [];
    const expressions = listAt(node, "expressions");
    for (const [at, quasi] of listAt(node, "quasis").entries()) {
      segments.push({
        type: "TemplateText",
        start: quasi.start,
        end: quasi.end,
      });
      const expression = expressions[at];
      if (expression) {
        segments.push(expression);
      }
    }
    return this.parts(segments, ctx, "template", node.start + 1);
  }

  /**
   * Text runs with expressions between them (a template, a Svelte
   * attribute, a `+` chain): the runs' whole classes are one literal; an
   * expression with white space (or an edge) on both sides is walked as a
   * class; one touching a run's class builds that class from parts, and
   * leaves the reach open.
   */
  parts(
    segments: Node[],
    ctx: Ctx,
    kind: Literal["kind"],
    insertAt?: number
  ): Walked<void> {
    const read = new Parts(ctx.scope.code, kind, segments);
    return Effect.gen({ self: this }, function* () {
      const filled = segments.find((one) => one.type === "TemplateTag");
      if (filled) {
        // A server template fills part of the class in: said first, as what stops the walk.
        this.templated(filled, ctx, words.templateFills);
      }
      const tokens: Token[] = [];
      for (const [at, segment] of segments.entries()) {
        tokens.push(...(yield* this.part(read, at, segment, ctx)));
      }
      const first = segments.find((one) => read.isText(one));
      const last = segments.at(-1);
      if (first && last && tokens.length > 0) {
        this.literal(ctx, {
          file: ctx.scope.code.file,
          start: first.start,
          end: last.end,
          kind,
          insertAt: insertAt ?? read.inside(first),
          tokens,
        });
      }
    });
  }

  /** One segment of a class built in parts: a text run's whole classes, or an expression walked as a class of its own; one glued to the other opens the reach. */
  part(read: Parts, at: number, segment: Node, ctx: Ctx): Walked<Token[]> {
    if (segment.type === "TemplateTag") {
      // Opened once for the whole value, by `parts`.
      return Effect.succeed([]);
    }
    if (read.isText(segment)) {
      const found = read.textClasses(at);
      if (found.glued) {
        this.open(segment, ctx, "a class built from parts");
      }
      return Effect.succeed(found.tokens);
    }
    if (!read.apart(at)) {
      this.open(segment, ctx, "a class built from parts");
      return Effect.succeed([]);
    }
    const expression =
      segment.type === "ExpressionTag"
        ? nodeAt(segment, "expression")
        : segment;
    return this.eachClass([expression], ctx).pipe(Effect.as([]));
  }

  /** A class object (clsx's dictionary): each key is a class, whatever its value. */
  dictionary(node: Node, ctx: Ctx): Walked<void> {
    return Effect.forEach(
      listAt(node, "properties"),
      (property) => this.dictionaryEntry(property, ctx),
      { discard: true }
    );
  }

  /** One property of a class object: a spread's or a computed key's classes, or its key as a literal. */
  dictionaryEntry(property: Node, ctx: Ctx): Walked<void> {
    const key = nodeAt(property, "key");
    if (property.type === "SpreadElement") {
      return this.eachClass([nodeAt(property, "argument")], ctx);
    }
    if (key && property.computed) {
      return this.classes(key, ctx);
    }
    return Effect.sync(() => this.keyLiteral(key, property, ctx));
  }

  /** A class object's key as a literal: an identifier is one class (a name, not text), a string its classes. */
  keyLiteral(key: Node | null, property: Node, ctx: Ctx): void {
    const { code } = ctx.scope;
    const entry = { start: property.start, end: property.end };
    if (key?.type === "Identifier") {
      this.literal(ctx, {
        file: code.file,
        start: key.start,
        end: key.end,
        entry,
        kind: "key",
        insertAt: null,
        tokens: [{ name: nameOf(key) ?? "", at: key.start }],
      });
      return;
    }
    if (!key || typeof key.value !== "string") {
      return;
    }
    const tokens = classesIn(code.text.slice(key.start + 1, key.end - 1)).map(
      (one) => ({ name: one.name, at: key.start + 1 + one.at })
    );
    if (tokens.length > 0) {
      this.literal(ctx, {
        file: code.file,
        start: key.start,
        end: key.end,
        entry,
        kind: "key",
        insertAt: key.start + 1,
        tokens,
      });
    }
  }

  /** `a ? b : c`: two branches of one choice. */
  branches(
    node: Node,
    branches: (Node | null)[],
    ctx: Ctx,
    each: (branch: Node, at: Ctx) => Walked<void>
  ): Walked<void> {
    return Effect.gen({ self: this }, function* () {
      const id = this.choiceId(node, ctx);
      const taken = yield* this.takesFirst(node, ctx);
      const named = this.testName(node, ctx);
      for (const [at, branch] of branches.entries()) {
        if (branch) {
          const choice: Choice = {
            id,
            branch: String(at),
            of: branches.length,
            ...(taken === null ? {} : { taken: taken === (at === 0) }),
            ...(named ? { test: named } : {}),
            ...eitherSide(node, at),
          };
          yield* each(branch, { ...ctx, choices: [...ctx.choices, choice] });
        }
      }
    });
  }

  /** Whether a conditional, `a ?? b` or `a || b` takes its first branch, where what says so is a constant for this element ({@link constantOf}); null where it may change while the page runs, and for any other node. */
  takesFirst(node: Node, ctx: Ctx): Walked<boolean | null> {
    const test =
      node.type === "ConditionalExpression" ? nodeAt(node, "test") : null;
    if (test) {
      return this.taken(test, ctx);
    }
    const left =
      node.type === "LogicalExpression" ? nodeAt(node, "left") : null;
    if (!left) {
      return Effect.succeed(null);
    }
    return this.constantOf(left, ctx).pipe(
      Effect.map((one) => {
        if (!one) {
          return null;
        }
        return node.operator === "??"
          ? one.is !== null && one.is !== undefined
          : Boolean(one.is);
      })
    );
  }

  /** What a conditional tests, where that is one name bound in the file: the name's own key, in this call; null for any other node. */
  testName(node: Node, ctx: Ctx): string | null {
    const test =
      node.type === "ConditionalExpression" ? nodeAt(node, "test") : null;
    const name = test?.type === "Identifier" ? nameOf(test) : null;
    const found = name ? lookup(ctx.scope, name) : null;
    return found
      ? `${ctx.instance}|${found.scope.code.file}:${name}:${frameId(found.scope.frames.at(-1))}`
      : null;
  }

  /** Whether a conditional's test holds, where it is a constant for this element ({@link constantOf}); null where it may change while the page runs. */
  taken(test: Node, ctx: Ctx): Walked<boolean | null> {
    return this.constantOf(test, ctx).pipe(
      Effect.map((one) => (one ? Boolean(one.is) : null))
    );
  }

  /**
   * What a test's expression is, where it is a constant for this element: a
   * literal, or a prop the component never writes that its use site passes
   * a literal for, or leaves at a literal default (`area`, true unless
   * `area={false}`); the opposite of one, one compared with another
   * (`look === "bar"`), or `&&` and `||` of them where the ones known
   * decide it. Null for any other: it may change while the page runs.
   */
  constantOf(node: Node, ctx: Ctx): Walked<Constant | null> {
    const inner = WRAPPERS.has(node.type) ? nodeAt(node, "expression") : null;
    if (inner) {
      return this.constantOf(inner, ctx);
    }
    const argument =
      node.type === "UnaryExpression" && node.operator === "!"
        ? nodeAt(node, "argument")
        : null;
    if (argument) {
      return this.constantOf(argument, ctx).pipe(
        Effect.map((one) => one && { is: !one.is })
      );
    }
    if (CONSTANTS.has(node.type) && "value" in node) {
      return Effect.succeed({ is: node.value });
    }
    if (node.type === "BinaryExpression" || node.type === "LogicalExpression") {
      return this.comparedOf(node, ctx);
    }
    return this.isProp(node, ctx)
      ? this.propOf(node, ctx)
      : Effect.succeed(null);
  }

  /** Whether an expression is a prop the component never writes: one it takes by name, or a key of its props as one object (`props.size`), where a Vue file says what it is left out. */
  isProp(node: Node, ctx: Ctx): boolean {
    const isMember = node.type === "MemberExpression" && !node.computed;
    const name = nameOf(isMember ? nodeAt(node, "object") : node);
    const found = name ? lookup(ctx.scope, name) : null;
    if (!(found && isMember)) {
      return found?.binding.kind === "prop" && !found.binding.written;
    }
    const { binding, scope } = found;
    const key = nameOf(nodeAt(node, "property")) ?? "";
    const declared = scope.code.templateProps?.declared;
    return (
      binding.kind === "props" &&
      !binding.excluded.includes(key) &&
      !binding.written?.has(key) &&
      (!declared || declared.some((one) => one.key === key))
    );
  }

  /** What `a === b`, `a !== b`, `a && b` or `a || b` is ({@link constantOf}), as far as its two sides say; null for any other operator. */
  comparedOf(node: Node, ctx: Ctx): Walked<Constant | null> {
    const left = nodeAt(node, "left");
    const right = nodeAt(node, "right");
    if (!(left && right)) {
      return Effect.succeed(null);
    }
    return Effect.gen({ self: this }, function* () {
      const a = yield* this.constantOf(left, ctx);
      const b = yield* this.constantOf(right, ctx);
      switch (node.operator) {
        case "===":
          return a && b && { is: a.is === b.is };
        case "!==":
          return a && b && { is: a.is !== b.is };
        case "&&":
          // Either one falsy decides whether the two hold.
          return [a, b].find((one) => one && !one.is) ?? (a && b);
        case "||":
          return [a, b].find((one) => one?.is) ?? (a && b);
        default:
          return null;
      }
    });
  }

  /** What a prop ({@link isProp}) holds at this use ({@link constantOf}); null for one whose value the walk can't list. */
  propOf(test: Node, ctx: Ctx): Walked<Constant | null> {
    return Effect.gen({ self: this }, function* () {
      // Asked aloud, so what the walk can't follow is heard, then forgotten: the test gives the element no class.
      const opened = this.opens.length;
      const passed = this.passages.length;
      const unplaced = this.unplaced.length;
      const [value, ...more] = yield* this.valuesOf(test, ctx);
      const unsure =
        this.opens.length > opened ||
        this.passages.slice(passed).some((one) => one.bound);
      this.opens.length = opened;
      this.passages.length = passed;
      this.unplaced.length = unplaced;
      if (unsure || more.length > 0) {
        return null;
      }
      // A prop no use site passes and no default stands for is undefined.
      return value ? yield* this.passedOf(value) : { is: undefined };
    });
  }

  /** What a constant a use site passes is ({@link constantOf}): `area`, `area={false}`, `area="x"`. */
  passedOf(value: Value): Walked<Constant | null> {
    if ("node" in value) {
      return this.constantOf(value.node, value.ctx);
    }
    if (!("parts" in value)) {
      return Effect.succeed(null);
    }
    if (value.parts === true) {
      return Effect.succeed({ is: true });
    }
    const [one, ...more] = [value.parts as Node | Node[]].flat();
    if (!one || more.length > 0) {
      return Effect.succeed(null);
    }
    if (one.type === "Text") {
      return Effect.succeed({ is: textOf(value.ctx.scope.code, one) });
    }
    const expression = nodeAt(one, "expression");
    return expression
      ? this.constantOf(expression, value.ctx)
      : Effect.succeed(null);
  }

  /** `a && b`: b alone (a falsy `a` gives no class), with whether `a` holds; `a || b`, `a ?? b`: one of the two. */
  logical(
    node: Node,
    ctx: Ctx,
    each: (branch: Node, at: Ctx) => Walked<void>
  ): Walked<void> {
    const left = nodeAt(node, "left");
    const right = nodeAt(node, "right");
    if (node.operator !== "&&") {
      return this.branches(node, [left, right], ctx, each);
    }
    return left && right
      ? Effect.gen({ self: this }, function* () {
          const now = yield* this.taken(left, ctx);
          yield* each(right, {
            ...ctx,
            held: allHold([ctx.held, now]),
            optional: true,
          });
        })
      : Effect.void;
  }

  /* --- Calls --------------------------------------------------------------- */

  /** A call in a class's place. */
  call(node: Node, ctx: Ctx): Walked<void> {
    const args = listAt(node, "arguments");
    if (isRune(node, "$derived") || isRune(node, "$state")) {
      return this.eachClass([args[0] ?? null], ctx);
    }
    const callee = nodeAt(node, "callee") as Node;
    return this.calleeOf(callee, ctx).pipe(
      Effect.flatMap((kind) => this.callOf(node, callee, args, kind, ctx))
    );
  }

  /** The merging calls met, each with the project's merger it goes through; a function of the project's own merges in what it calls, and is none of them. */
  mergesMet(): Walked<Reach["merges"]> {
    return Effect.gen({ self: this }, function* () {
      const out = new Map<string, Merge | null>();
      for (const { merger, merges, merging } of this.calls) {
        if (merging && merger) {
          out.set(
            merging,
            yield* mergerOf(merger, (node, ctx) =>
              this.valuesOf(node, { ...ctx, depth: 0 }, true)
            )
          );
        } else if (merging && merges === null) {
          out.set(merging, null);
        }
      }
      return out;
    });
  }

  /** Call `node` met: recorded, and the merging calls a class passed into it stands under. */
  met(
    node: Node,
    callee: Node,
    ctx: Ctx,
    identity: string,
    merges: boolean | null,
    {
      merger = null,
      takes = null,
    }: Partial<Pick<CallMet, "merger" | "takes">> = {}
  ): string[] {
    const { code } = ctx.scope;
    const merging = `${ctx.instance}|merge:${code.file}:${node.start}`;
    this.calls.push({
      at: node.start,
      callee: textOf(code, callee).replace(SPACES, " ").slice(0, 60),
      file: code.file,
      line: lineAt(code.text, node.start),
      identity,
      merger: merges === false ? null : merger,
      merges,
      merging: merges === false ? null : merging,
      takes,
    });
    return merges === false ? ctx.merges : [...ctx.merges, merging];
  }

  /** The classes call `node` gives, by what its callee is. */
  callOf(
    node: Node,
    callee: Node,
    args: Node[],
    kind: Callee,
    ctx: Ctx
  ): Walked<void> {
    const record = (
      identity: string,
      merges: boolean | null,
      merger: MergerSource | null,
      takes: CallMet["takes"] = "argument"
    ) => this.met(node, callee, ctx, identity, merges, { merger, takes });
    const named = textOf(ctx.scope.code, callee);
    switch (kind.kind) {
      case "join":
        return this.eachClass(args.map(spreadOf), {
          ...ctx,
          merges: record(kind.identity, false, null),
        });
      case "merge":
        return this.eachClass(args.map(spreadOf), {
          ...ctx,
          merges: record(kind.identity, true, kind.merger),
        });
      case "curried-result":
        return this.mergeRule(kind.rule, args[0] ?? null, ctx).pipe(
          Effect.tap((said) =>
            Effect.sync(() => {
              if (said === null) {
                this.mergeUnproven(node, ctx, named);
              }
            })
          ),
          Effect.flatMap((said) =>
            this.eachClass(listAt(kind.inner, "arguments"), {
              ...kind.innerCtx,
              choices: ctx.choices,
              instance: ctx.instance,
              held: ctx.held,
              optional: ctx.optional,
              merges: record(kind.identity, said, {
                configs: [args[0] ? { node: args[0], ctx } : null],
                how: "curried",
                of: kind.of,
              }),
            })
          )
        );
      case "recipe":
        if (kind.recipe.merges === null) {
          this.mergeUnproven(node, ctx, named);
        }
        return this.recipeClasses(
          { recipe: kind.recipe, call: node, ctx },
          "base",
          args[0] ?? null,
          {
            ...ctx,
            merges: record(
              kind.recipe.identity,
              kind.recipe.merges,
              kind.recipe.merger,
              "class-key"
            ),
          }
        );
      case "slot":
        if (kind.instance.recipe.merges === null) {
          this.mergeUnproven(node, ctx, named);
        }
        return this.recipeClasses(kind.instance, kind.slot, args[0] ?? null, {
          ...ctx,
          merges: record(
            `${kind.instance.recipe.identity} slot ${kind.slot}`,
            kind.instance.recipe.merges,
            kind.instance.recipe.merger,
            "class-key"
          ),
        });
      case "function":
        return this.functionCall(
          node,
          kind.fn,
          kind.ctx,
          args,
          ctx,
          (identity, merges) => record(identity, merges, null),
          named
        );
      case "list-method":
        return this.eachClass(
          [
            callee.type === "MemberExpression"
              ? nodeAt(callee, "object")
              : null,
            ...(kind.method === "concat" ? args : []),
          ],
          ctx
        );
      case "curried":
      case "instance":
      case "joins-props":
      case "maker":
      case "makes-joiner":
      case "makes-merge":
      case "makes-recipe":
      case "unknown":
        return Effect.sync(() =>
          this.unfollowed(node, kind, ctx, (identity, merges) =>
            record(identity, merges, null, null)
          )
        );
    }
  }

  /** A call whose classes the walk can't list: recorded, and the reach opened. */
  unfollowed(
    node: Node,
    kind: Callee,
    ctx: Ctx,
    met: (identity: string, merges: boolean | null) => string[]
  ): void {
    if (kind.kind === "instance") {
      met(
        `${kind.instance.recipe.identity} instance`,
        kind.instance.recipe.merges
      );
      this.open(node, ctx, "a slotted recipe's instance used as a class");
    } else if (kind.kind === "unknown") {
      met(`unknown: ${kind.why}`, null);
      this.open(node, ctx, `a call the walk can't follow (${kind.why})`);
    } else {
      const identity = "identity" in kind ? kind.identity : kind.kind;
      met(identity, null);
      this.open(node, ctx, `a call that returns a function (${identity})`);
    }
  }

  /**
   * Whether project function `fn` (called `named` where it is called)
   * merges the classes it is passed, judged by what its returns can be
   * ({@link functionMerges}), and the call met with that: where it can't be
   * told, the reach opens at the function, naming it. One judgment for
   * every way the walk reaches the call: a call in a class's place
   * ({@link functionCall}), and a call a class takes its value from through
   * an attribute, a name or a member ({@link callValues}).
   */
  judgeMerge(
    fn: Node,
    defined: Ctx,
    met: (identity: string, merges: boolean | null) => string[],
    named: string
  ): Walked<string[]> {
    return Effect.gen({ self: this }, function* () {
      const { code } = defined.scope;
      const merges = yield* this.functionMerges(fn, defined, 0);
      if (merges === null) {
        this.mergeUnproven(fn, defined, named);
      }
      return met(
        `project function ${short(code.file)}:${lineAt(code.text, fn.start)}`,
        merges
      );
    });
  }

  /** A call into a project function (called `named` there): its returns, its parameters bound to the call's arguments. */
  functionCall(
    node: Node,
    fn: Node,
    defined: Ctx,
    args: Node[],
    ctx: Ctx,
    met: (identity: string, merges: boolean | null) => string[],
    named: string
  ): Walked<void> {
    return Effect.gen({ self: this }, function* () {
      const key = `fn:${defined.scope.code.file}:${fn.start}`;
      if (ctx.trail.includes(key)) {
        this.open(node, ctx, "a function that calls itself");
        return;
      }
      const { code } = defined.scope;
      yield* this.judgeMerge(fn, defined, met, named);
      const instance = `${ctx.instance}>${ctx.scope.code.file}:${node.start}`;
      // Its merge stands between its returns and the class: a class it is passed is merged inside it.
      const inner: Ctx = {
        ...ctx,
        scope: callScope(fn, defined.scope, args, ctx.scope),
        instance,
        trail: [...ctx.trail, key],
      };
      const returns = returnsOf(fn);
      const id = `${instance}|returns:${code.file}:${fn.start}`;
      for (const [at, value] of returns.entries()) {
        yield* this.classes(
          value,
          returns.length > 1
            ? {
                ...inner,
                choices: [...inner.choices, { id, branch: String(at) }],
              }
            : inner
        );
      }
    });
  }

  /**
   * One slot's literals of a recipe called with props `asked` (plan 5): the
   * slot's base and slot classes, each variant option's class for the slot
   * (the options of one group exclude each other), each compound's, and the
   * class the call passes. An option is told as the one taken, or not, where
   * what the call picks it by is a constant at this use ({@link pickOf}).
   */
  recipeClasses(
    instance: Instance,
    slot: string,
    asked: Node | null,
    ctx: Ctx
  ): Walked<void> {
    return Effect.gen({ self: this }, function* () {
      const { recipe } = instance;
      const id = `${ctx.instance}|recipe:${instance.ctx.scope.code.file}:${instance.call.start}`;
      const [own] = listAt(instance.call, "arguments");
      const props = [
        ...(asked ? [{ at: ctx, node: asked }] : []),
        ...(own && own !== asked && instance.call !== recipe.call
          ? [{ at: instance.ctx, node: own }]
          : []),
      ];
      yield* this.recipeConfig(
        recipe,
        slot,
        { id, props },
        {
          ...recipe.ctx,
          choices: ctx.choices,
          instance: ctx.instance,
          held: ctx.held,
          optional: ctx.optional,
          merges: ctx.merges,
          trail: ctx.trail,
          depth: ctx.depth,
        }
      );
      if (asked) {
        yield* this.passedClass(asked, ctx);
      }
      if (
        slot === "base" &&
        instance.call !== asked &&
        recipe.call !== instance.call &&
        own &&
        own !== asked
      ) {
        yield* this.passedClass(own, { ...instance.ctx, merges: ctx.merges });
      }
    });
  }

  /** The classes a recipe config's value gives for one slot: an object of slots names it, a class is the base slot's. */
  forSlot(
    classes: Node | undefined,
    slot: string,
    slotted: boolean,
    ctx: Ctx
  ): Walked<void> {
    if (!classes) {
      return Effect.void;
    }
    if (classes.type === "ObjectExpression" && slotted) {
      const own = fieldsOf(classes).get(slot);
      return own ? this.classes(own, ctx) : Effect.void;
    }
    return slot === "base" ? this.classes(classes, ctx) : Effect.void;
  }

  /** A recipe's config literals for one slot, its `extend`s followed, in the order `tv` gives their classes: every base, then each variant group's options, then the compounds, an extended recipe's before the one that extends it. */
  recipeConfig(
    recipe: Recipe,
    slot: string,
    { id, props }: { id: string; props: readonly { at: Ctx; node: Node }[] },
    ctx: Ctx
  ): Walked<void> {
    return Effect.gen({ self: this }, function* () {
      const [first] = listAt(recipe.call, "arguments");
      if (recipe.shape === "cva" && first) {
        yield* this.classes(first, ctx);
      }
      const configs = yield* this.configsOf(recipe, ctx, new Set());
      const slotted = configs.some(({ fields }) => fields.has("slots"));
      for (const { at, fields, tv } of configs) {
        yield* this.baseFields(fields, slot, slotted, tv, at);
      }
      const groups = groupsOf(configs);
      const picks = new Map<string, string | null>();
      for (const group of groups) {
        const pick = yield* this.pickOf(group, props, configs, recipe.shape);
        if (pick !== undefined) {
          picks.set(group, pick);
        }
      }
      const picked = { id, picks };
      yield* this.variantFields(configs, groups, slot, slotted, picked);
      for (const config of configs) {
        yield* this.compoundFields(config, slot, slotted, picked);
      }
    });
  }

  /**
   * The option of `group` a recipe called with `props` (a slot's own before
   * its recipe's) takes at this use, as `cva` and `tv` read it: what the
   * first of them that isn't undefined says, else the recipe's default,
   * where either is a constant ({@link constantOf}). Null where it takes
   * none; undefined where it can't be told.
   */
  pickOf(
    group: string,
    props: readonly { at: Ctx; node: Node }[],
    configs: readonly Config[],
    shape: Recipe["shape"]
  ): Walked<string | null | undefined> {
    return Effect.gen({ self: this }, function* () {
      for (const { at, told, value } of picksIn(group, props, configs)) {
        if (!told) {
          return;
        }
        const one = value
          ? yield* this.constantOf(value, at)
          : { is: undefined };
        const pick = one ? optionSaid(one.is, shape) : null;
        if (!pick) {
          return;
        }
        if (pick.option !== undefined) {
          return pick.option;
        }
      }
      return shape === "tv" ? "false" : null;
    });
  }

  /** A recipe's config objects, those of the recipes it extends before its own. */
  configsOf(recipe: Recipe, ctx: Ctx, seen: Set<Node>): Walked<Config[]> {
    return Effect.gen({ self: this }, function* () {
      if (seen.has(recipe.call)) {
        return [];
      }
      seen.add(recipe.call);
      const [first, second] = listAt(recipe.call, "arguments");
      const configNode = recipe.shape === "cva" ? second : first;
      const out: Config[] = [];
      const configs = configNode ? yield* this.valuesOf(configNode, ctx) : [];
      for (const value of configs) {
        if (!("node" in value) || value.node.type !== "ObjectExpression") {
          this.open(null, value.ctx, "a recipe config the walk can't read");
          continue;
        }
        const fields = fieldsOf(value.node);
        out.push(
          ...(yield* this.extended(fields.get("extend"), value.ctx, seen)),
          {
            at: value.ctx,
            fields,
            tv: recipe.shape === "tv",
            whole: namesAll(value.node),
          }
        );
      }
      return out;
    });
  }

  /** The config objects of the recipe a config's `extend` names. */
  extended(
    extend: Node | undefined,
    at: Ctx,
    seen: Set<Node>
  ): Walked<Config[]> {
    if (!extend) {
      return Effect.succeed([]);
    }
    return Effect.gen({ self: this }, function* () {
      const parent = yield* this.calleeOfValue(
        yield* this.valuesOf(extend, at)
      );
      if (parent.kind === "recipe") {
        return yield* this.configsOf(
          parent.recipe,
          { ...at, scope: parent.recipe.ctx.scope },
          seen
        );
      }
      this.open(extend, at, "a recipe's `extend` the walk can't follow");
      return [];
    });
  }

  /** One config object's base for one slot: `tv`'s `base` for the base slot, and the slot's own entry in `slots`. */
  baseFields(
    fields: Config["fields"],
    slot: string,
    slotted: boolean,
    tv: boolean,
    at: Ctx
  ): Walked<void> {
    const slots = tv ? fields.get("slots") : undefined;
    return Effect.all(
      [
        tv && slot === "base"
          ? this.forSlot(fields.get("base"), slot, slotted, at)
          : Effect.void,
        this.eachClass(
          [
            slots?.type === "ObjectExpression"
              ? (fieldsOf(slots).get(slot) ?? null)
              : null,
          ],
          at
        ),
      ],
      { discard: true }
    );
  }

  /** One config object's `compoundVariants` and `compoundSlots` for one slot, each on the options it asks for: branches of their groups' choices, as the options are ({@link variantFields}). */
  compoundFields(
    { at, fields }: Pick<Config, "at" | "fields">,
    slot: string,
    slotted: boolean,
    picked: { id: string; picks: Picks }
  ): Walked<void> {
    const on = (entry: Map<string, Node>): Ctx => ({
      ...at,
      choices: [
        ...at.choices,
        ...optionsOf(entry).map(([group, option]) =>
          optionChoice(picked, group, option)
        ),
      ],
      held: null,
      optional: true,
    });
    return Effect.all(
      [
        Effect.forEach(
          objectsIn(fields.get("compoundVariants")),
          (entry) => this.forSlot(classField(entry), slot, slotted, on(entry)),
          { discard: true }
        ),
        Effect.forEach(
          objectsIn(fields.get("compoundSlots")).filter((entry) =>
            listAt(entry.get("slots") ?? null, "elements").some(
              (one) => one.value === slot
            )
          ),
          (entry) => this.eachClass([classField(entry) ?? null], on(entry)),
          { discard: true }
        ),
      ],
      { discard: true }
    );
  }

  /** Each variant group's options for one slot: the options of one group are branches of one choice. A recipe's own groups come before those only the recipe it extends has. */
  variantFields(
    configs: readonly Config[],
    groups: readonly string[],
    slot: string,
    slotted: boolean,
    picked: { id: string; picks: Picks }
  ): Walked<void> {
    const options = configs.flatMap(({ at, fields }) =>
      entriesOf(fields.get("variants")).flatMap(([group, each]) =>
        entriesOf(each).map(([option, classes]) => ({
          at,
          classes,
          group,
          option,
        }))
      )
    );
    return Effect.forEach(
      groups.flatMap((group) => options.filter((one) => one.group === group)),
      ({ at, classes, group, option }) =>
        this.forSlot(classes, slot, slotted, {
          ...at,
          choices: [...at.choices, optionChoice(picked, group, option)],
        }),
      { discard: true }
    );
  }

  /** The class a recipe call passes in its props (`{ class }`, `{ className }`); the variant picks beside it are not classes. */
  passedClass(asked: Node, ctx: Ctx): Walked<void> {
    return this.valuesOf(asked, ctx).pipe(
      Effect.flatMap((values) =>
        Effect.forEach(values, (value) => this.passedValue(value, ctx), {
          discard: true,
        })
      )
    );
  }

  /** One value a recipe call's props can be: an object literal's class keys and spreads, else its class keys as projected. */
  passedValue(value: Value, ctx: Ctx): Walked<void> {
    if (!("node" in value && value.node.type === "ObjectExpression")) {
      return Effect.forEach(
        CLASS_KEYS,
        (key) =>
          this.project(value, key, ctx, (inner) => this.classesOfValue(inner)),
        { discard: true }
      );
    }
    return Effect.forEach(
      listAt(value.node, "properties"),
      (property) => this.passedProperty(property, value.ctx),
      { discard: true }
    );
  }

  /** One property of a recipe call's props: its class, a spread that may carry one; a computed key opens the reach. */
  passedProperty(property: Node, ctx: Ctx): Walked<void> {
    const spread =
      property.type === "SpreadElement" ? nodeAt(property, "argument") : null;
    if (spread) {
      return Effect.forEach(
        CLASS_KEYS,
        (key) => this.spreadKey(spread, key, ctx),
        { discard: true }
      );
    }
    if (property.computed) {
      return Effect.sync(() =>
        this.open(property, ctx, "a recipe call's computed prop")
      );
    }
    const name = keyText(nodeAt(property, "key"));
    const value = nodeAt(property, "value");
    return value && (CLASS_KEYS as readonly (string | null)[]).includes(name)
      ? this.classes(value, ctx)
      : Effect.void;
  }

  /** A spread's value of its class key, when it may carry one. */
  spreadKey(argument: Node, key: string, ctx: Ctx): Walked<void> {
    return Effect.gen({ self: this }, function* () {
      for (const value of yield* this.valuesOf(argument, ctx)) {
        yield* this.project(value, key, ctx, (inner) =>
          this.classesOfValue(inner)
        );
      }
    });
  }

  /* --- What a callee is ------------------------------------------------------ */

  calleeOf(callee: Node, ctx: Ctx): Walked<Callee> {
    return Effect.gen({ self: this }, function* () {
      const method =
        callee.type === "MemberExpression" && !callee.computed
          ? nameOf(nodeAt(callee, "property"))
          : null;
      const receiver = method ? nodeAt(callee, "object") : null;
      if (
        method === "by" &&
        receiver?.type === "Identifier" &&
        nameOf(receiver) === "$derived"
      ) {
        return {
          kind: "unknown",
          why: "$derived.by is read through its function",
        } as const;
      }
      if (
        method &&
        receiver &&
        LIST_METHODS.has(method) &&
        (yield* this.holdsList(receiver, ctx))
      ) {
        return { kind: "list-method", method } as const;
      }
      return yield* this.calleeOfValue(yield* this.valuesOf(callee, ctx, true));
    });
  }

  /** Whether every value `node` can be is a list or a string: a literal one, a rest parameter's arguments, or what a list's or a string's method hands back (`parts.filter(Boolean)`). */
  holdsList(node: Node, ctx: Ctx): Walked<boolean> {
    return Effect.gen({ self: this }, function* () {
      const values = yield* this.valuesOf(node, ctx, true);
      if (values.length === 0) {
        return false;
      }
      for (const one of values) {
        if ("list" in one || ("node" in one && LISTY.has(one.node.type))) {
          continue;
        }
        if (!("node" in one && one.node.type === "CallExpression")) {
          return false;
        }
        const kind = yield* this.calleeOf(
          nodeAt(one.node, "callee") as Node,
          one.ctx
        );
        if (kind.kind !== "list-method") {
          return false;
        }
      }
      return true;
    });
  }

  /** What calling a package's export does. */
  packageCallee(pkg: PackageExport): Callee {
    const kind = callKindOf(pkg);
    const identity = describeExport(pkg);
    switch (kind?.kind) {
      case undefined:
        return { kind: "unknown", why: `${identity} is in neither table` };
      case "recipe":
        return {
          kind: "maker",
          identity,
          of: pkg,
          shape: kind.shape,
          rule: kind.merges,
          options: null,
        };
      case "join":
      case "joins-props":
        return { kind: kind.kind, identity };
      case "merge":
        return {
          kind: "merge",
          identity,
          merger: { configs: [], how: "call", of: pkg },
        };
      case "makes-merge":
        return { kind: "makes-merge", identity, of: pkg };
      case "curried":
        return { kind: "curried", identity, of: pkg, rule: kind.merges };
      case "makes-joiner":
        return { kind: "makes-joiner", identity, of: pkg, rule: kind.merges };
      case "makes-recipe":
        return {
          kind: "makes-recipe",
          identity,
          of: pkg,
          rule: kind.merges,
          shape: kind.shape,
        };
      default:
        return { kind: "unknown", why: identity };
    }
  }

  /** What calling one of `values` does; unknown unless they agree on one. */
  calleeOfValue(values: Value[]): Walked<Callee> {
    return Effect.gen({ self: this }, function* () {
      if (values.length > 1) {
        return yield* this.agreedCallee(values);
      }
      const [value] = values;
      if (!value) {
        return { kind: "unknown", why: "not resolved" } as const;
      }
      if ("pkg" in value) {
        return this.packageCallee(value.pkg);
      }
      if ("slot" in value) {
        return {
          kind: "slot",
          instance: value.instance,
          slot: value.slot,
        } as const;
      }
      if (!("node" in value)) {
        return {
          kind: "unknown",
          why: "a value that is not a function",
        } as const;
      }
      const { node, ctx } = value;
      if (isFunction(node)) {
        return { kind: "function", fn: node, ctx } as const;
      }
      if (node.type !== "CallExpression") {
        return { kind: "unknown", why: `a ${node.type}` } as const;
      }
      return yield* this.madeBy(node, ctx);
    });
  }

  /** What calling a name of several values does (a `let` and each value assigned to it, a conditional's branches): a merge where every one is a merge, a join where every one is a plain join, else unknown. */
  agreedCallee(values: Value[]): Walked<Callee> {
    return Effect.gen({ self: this }, function* () {
      const each: Callee[] = [];
      for (const one of values) {
        each.push(yield* this.calleeOfValue([one]));
      }
      const [first] = each;
      if (
        (first?.kind === "merge" || first?.kind === "join") &&
        each.every((one) => one.kind === first.kind)
      ) {
        const identities = new Set(
          each.map((one) => ("identity" in one ? one.identity : ""))
        );
        const identity = [...identities].join(" or ");
        return first.kind === "merge"
          ? ({
              kind: "merge",
              identity,
              merger: identities.size === 1 ? first.merger : null,
            } as const)
          : ({ kind: "join", identity } as const);
      }
      return { kind: "unknown", why: "one of several functions" } as const;
    });
  }

  /** What calling the result of call `node` does: a recipe a maker made, a merge a factory made, a recipe's instance. */
  madeBy(node: Node, ctx: Ctx): Walked<Callee> {
    return Effect.gen({ self: this }, function* () {
      const made = yield* this.calleeOf(nodeAt(node, "callee") as Node, ctx);
      const [first, second] = listAt(node, "arguments");
      const madeBy = (of: PackageExport): MergerSource => ({
        configs: listAt(node, "arguments").map((one) => ({ node: one, ctx })),
        how: "made",
        of,
      });
      switch (made.kind) {
        case "makes-recipe":
          return {
            kind: "maker",
            identity: `${made.identity}(…)`,
            of: made.of,
            shape: made.shape,
            rule: made.rule,
            options: first ? { node: first, ctx } : null,
          } as const;
        case "maker":
          return yield* this.recipeBy(made, node, second, ctx);
        case "makes-merge":
          return {
            kind: "merge",
            identity: `${made.identity}(…)`,
            merger: madeBy(made.of),
          } as const;
        case "makes-joiner": {
          const merges = yield* this.mergeRule(made.rule, first ?? null, ctx);
          if (merges === null) {
            return {
              kind: "unknown",
              why: `whether ${made.identity}(…) merges, which its config doesn't say`,
            } as const;
          }
          return merges
            ? ({
                kind: "merge",
                identity: `${made.identity}(…)`,
                merger: madeBy(made.of),
              } as const)
            : ({ kind: "join", identity: `${made.identity}(…)` } as const);
        }
        case "curried":
          return {
            kind: "curried-result",
            identity: made.identity,
            inner: node,
            innerCtx: ctx,
            of: made.of,
            rule: made.rule,
          } as const;
        case "recipe":
          return {
            kind: "instance",
            instance: { recipe: made.recipe, call: node, ctx },
          } as const;
        case "curried-result":
        case "function":
        case "instance":
        case "join":
        case "joins-props":
        case "list-method":
        case "merge":
        case "slot":
        case "unknown":
          return {
            kind: "unknown",
            why: `the result of a call (${made.kind})`,
          } as const;
      }
    });
  }

  /** The recipe `maker` makes by call `node`, its own options `options` (`tv(config, options)`). */
  recipeBy(
    maker: Extract<Callee, { kind: "maker" }>,
    node: Node,
    options: Node | undefined,
    ctx: Ctx
  ): Walked<Callee> {
    return Effect.gen({ self: this }, function* () {
      const own =
        maker.shape === "tv" && options ? { node: options, ctx } : null;
      const merges = yield* this.recipeMerges(maker, own);
      const { code } = ctx.scope;
      return {
        kind: "recipe",
        recipe: {
          call: node,
          ctx,
          identity: `${maker.shape} recipe ${short(code.file)}:${lineAt(code.text, node.start)} (${maker.identity})`,
          merger: {
            configs: maker.options ? [maker.options, own] : [own],
            how: maker.options ? "tv-made" : "tv",
            of: maker.of,
          },
          merges,
          shape: maker.shape,
        },
      } as const;
    });
  }

  /** Whether a recipe made by `maker` merges, its own options (`tv(config, options)`) over the maker's. */
  recipeMerges(
    maker: Extract<Callee, { kind: "maker" }>,
    own: Value | null
  ): Walked<boolean | null> {
    return Effect.gen({ self: this }, function* () {
      const ownSays = own ? yield* this.twMergeOption(own) : undefined;
      if (ownSays !== undefined) {
        return ruleSays(maker.rule, ownSays);
      }
      const makerSays = maker.options
        ? yield* this.twMergeOption(maker.options)
        : undefined;
      return ruleSays(maker.rule, makerSays);
    });
  }

  /** Whether config `config` makes `rule` merge. */
  mergeRule(
    rule: MergeRule,
    config: Node | null,
    ctx: Ctx
  ): Walked<boolean | null> {
    return config
      ? this.twMergeOption({ node: config, ctx }).pipe(
          Effect.map((says) => ruleSays(rule, says))
        )
      : Effect.succeed(ruleSays(rule, undefined));
  }

  /** What a config's `twMerge` option holds. */
  twMergeOption(config: Value): Walked<MergeOption> {
    return Effect.gen({ self: this }, function* () {
      const objects =
        "node" in config
          ? yield* this.valuesOf(config.node, config.ctx, true)
          : [];
      const [object] = objects;
      if (!(
        objects.length === 1 &&
        object &&
        "node" in object &&
        object.node.type === "ObjectExpression"
      )) {
        return "unknown" as const;
      }
      const option = fieldsOf(object.node).get("twMerge");
      if (!option) {
        return listAt(object.node, "properties").some(
          (one) => one.type === "SpreadElement"
        )
          ? ("unknown" as const)
          : undefined;
      }
      if (option.type === "Literal" || option.type === "BooleanLiteral") {
        return option.value === false ? ("false" as const) : ("other" as const);
      }
      const callee = yield* this.calleeOfValue(
        yield* this.valuesOf(option, object.ctx, true)
      );
      // A merging function, followed through one of the project's that forwards to it (`(...lists) => merger(...lists)`); one proven to join is another value; anything else can't be told.
      const merges = yield* this.mergesOfCallee(callee, 0);
      if (merges === null) {
        return "unknown" as const;
      }
      return merges ? ("function" as const) : ("other" as const);
    });
  }

  /** Whether a project function's result merges what it is passed: each of its returns a merging call (`cn`'s `twMerge(clsx(inputs))`), followed through what it forwards to; null where its returns disagree or can't be told. */
  functionMerges(
    fn: Node,
    defined: Ctx,
    depth: number
  ): Walked<boolean | null> {
    return Effect.gen({ self: this }, function* () {
      if (depth > MERGE_DEPTH) {
        return null;
      }
      const inside: Ctx = {
        ...defined,
        scope: callScope(fn, defined.scope, [], defined.scope),
      };
      const results: (boolean | null)[] = [];
      for (const value of returnsOf(fn)) {
        results.push(yield* this.returnMerges(value, fn, inside, depth, 0));
      }
      return agreed(results);
    });
  }

  /**
   * Whether `value`, returned by project function `fn`, merges what `fn` is
   * passed, by what it can be. A call says by its callee, but a list's or a
   * string's method (`.join(" ")`, `.filter(…)`) by what its receiver holds:
   * `[...seen.values()].join(" ")` joins nothing it can tell. A
   * conditional's values must agree (`a && b` hands back `b` or nothing). A
   * string, a template, a sum, an array or an object joins, where none of
   * its parts merges. A name says as {@link nameMerges} does. Anything else
   * can't be told, and the walk names `fn` for it where it is called.
   */
  returnMerges(
    value: Node,
    fn: Node,
    inside: Ctx,
    depth: number,
    hops: number
  ): Walked<boolean | null> {
    return Effect.gen({ self: this }, function* () {
      if (hops > DEPTH) {
        return null;
      }
      const again = (one: Node | null): Walked<boolean | null> =>
        one
          ? this.returnMerges(one, fn, inside, depth, hops + 1)
          : Effect.succeed(false);
      const inner = innerOf(value);
      if (inner) {
        return yield* again(inner);
      }
      if (OWN_VALUES.has(value.type)) {
        return false;
      }
      switch (value.type) {
        case "CallExpression": {
          const callee = nodeAt(value, "callee") as Node;
          const kind = yield* this.calleeOf(callee, inside);
          if (kind.kind === "list-method") {
            // A list's or a string's method hands back what its receiver holds (and `concat` what it is passed too): it joins only where they do, whatever the last call is.
            return agreed(
              yield* Effect.forEach(
                [
                  nodeAt(callee, "object"),
                  ...(kind.method === "concat"
                    ? listAt(value, "arguments")
                    : []),
                ],
                again
              )
            );
          }
          // Where it can't be told, the function that hands it back is named, by its caller.
          return yield* this.mergesOfCallee(kind, depth);
        }
        case "ConditionalExpression":
        case "LogicalExpression":
          return agreed(yield* Effect.forEach(branchesOf(value), again));
        case "TemplateLiteral":
        case "BinaryExpression":
        case "ArrayExpression": {
          const said = yield* Effect.forEach(partsOf(value), again);
          return said.every((one) => one === false) ? false : null;
        }
        case "Identifier":
          return yield* this.nameMerges(value, fn, inside, again);
        default:
          return null;
      }
    });
  }

  /** Whether a name `fn` hands back merges what `fn` is passed: one of its own parameters, handed back as it came, joins; one taken out of a value (`const { tabindex, ...rest } = props`) says as that does; a name bound once in it says by its value, but a list or an object `fn` fills as it runs ({@link changedIn}), which holds more than it was declared with; anything else can't be told. */
  nameMerges(
    value: Node,
    fn: Node,
    inside: Ctx,
    again: (one: Node | null) => Walked<boolean | null>
  ): Walked<boolean | null> {
    const name = nameOf(value) ?? "";
    const binding = lookup(inside.scope, name)?.binding;
    const params = listAt(fn, "params").flatMap((param) =>
      namesIn(param).map((one) => one.name)
    );
    if (binding?.kind === "arg" && params.includes(name)) {
      return Effect.succeed(false);
    }
    if (binding?.kind === "pick") {
      return again(binding.of);
    }
    return binding?.kind === "value" &&
      !binding.reassigned &&
      binding.alternatives.length === 0 &&
      !(CONTAINERS.has(binding.node.type) && changedIn(fn, name))
      ? again(binding.node)
      : Effect.succeed(null);
  }

  /** Whether calling `kind` merges what it is passed. */
  mergesOfCallee(kind: Callee, depth: number): Walked<boolean | null> {
    switch (kind.kind) {
      case "merge":
        return Effect.succeed(true);
      case "recipe":
        return Effect.succeed(kind.recipe.merges);
      case "slot":
        return Effect.succeed(kind.instance.recipe.merges);
      case "function":
        return this.functionMerges(kind.fn, kind.ctx, depth + 1);
      case "join":
      case "joins-props":
      case "list-method":
        return Effect.succeed(false);
      case "curried":
      case "curried-result":
      case "instance":
      case "maker":
      case "makes-joiner":
      case "makes-merge":
      case "makes-recipe":
      case "unknown":
        return Effect.succeed(null);
    }
  }

  /* --- Values ----------------------------------------------------------------- */

  /**
   * What an expression can evaluate to: object and array literals,
   * functions, calls, literals, a package's export, a component's props.
   * `quiet` asks without leaving the reach open (to classify a callee).
   */
  valuesOf(node: Node, ctx: Ctx, quiet = false): Walked<Value[]> {
    return Effect.gen({ self: this }, function* () {
      if (ctx.depth > DEPTH) {
        this.openUnless(quiet, node, ctx, "deeper than the walk follows");
        return [];
      }
      const inner: Ctx = { ...ctx, depth: ctx.depth + 1 };
      if (WRAPPERS.has(node.type)) {
        const wrapped = nodeAt(node, "expression");
        return wrapped ? yield* this.valuesOf(wrapped, inner, quiet) : [];
      }
      switch (node.type) {
        case "Identifier":
          return nameOf(node) === "undefined"
            ? []
            : yield* this.identifier(node, inner, quiet);
        case "MemberExpression":
          return yield* this.member(node, inner, quiet);
        case "ThisExpression": {
          const own = lookup(inner.scope, "this");
          return own
            ? yield* this.binding(
                own.binding,
                node,
                { ...inner, scope: own.scope },
                inner,
                quiet
              )
            : [{ node, ctx: inner }];
        }
        case "ConditionalExpression":
        case "LogicalExpression": {
          const out: Value[] = [];
          const each = (branch: Node, at: Ctx): Walked<void> =>
            this.valuesOf(branch, at, quiet).pipe(
              Effect.map((found) => out.push(...found)),
              Effect.asVoid
            );
          yield* node.type === "LogicalExpression"
            ? this.logical(node, inner, each)
            : this.branches(
                node,
                [nodeAt(node, "consequent"), nodeAt(node, "alternate")],
                inner,
                each
              );
          return out;
        }
        case "CallExpression":
          return yield* this.callValues(node, inner, quiet);
        default:
          return [{ node, ctx: inner }];
      }
    });
  }

  /** What `object.key` (or `object[key]`) can evaluate to. */
  member(node: Node, ctx: Ctx, quiet: boolean): Walked<Value[]> {
    return Effect.gen({ self: this }, function* () {
      const object = nodeAt(node, "object") as Node;
      const property = nodeAt(node, "property") as Node;
      let key: string | null = nameOf(property);
      if (node.computed) {
        const literal = property.value;
        key =
          typeof literal === "string" || typeof literal === "number"
            ? String(literal)
            : null;
      }
      const out: Value[] = [];
      for (const value of yield* this.valuesOf(object, ctx, quiet)) {
        yield* this.project(
          value,
          key,
          ctx,
          (one) =>
            Effect.sync(() => {
              out.push(one);
            }),
          quiet,
          node
        );
      }
      return out;
    });
  }

  /** What a call can evaluate to: a rune's value, what the function it derives by returns ({@link derivesBy}), a function's returns, else the call itself. */
  callValues(node: Node, ctx: Ctx, quiet: boolean): Walked<Value[]> {
    return Effect.gen({ self: this }, function* () {
      const args = listAt(node, "arguments");
      const [first] = args;
      if ((isRune(node, "$derived") || isRune(node, "$state")) && first) {
        return yield* this.valuesOf(first, ctx, quiet);
      }
      const callee = nodeAt(node, "callee") as Node;
      if (first && derivesBy(callee, first, ctx.scope)) {
        const given = yield* this.returnValues(
          first,
          ctx,
          [],
          ctx,
          quiet,
          null
        );
        return callee.type === "Identifier"
          ? given.map((one) => ({ ...one, ref: true as const }))
          : given;
      }
      const kind = yield* this.calleeOf(callee, ctx);
      if (kind.kind === "joins-props") {
        // What it hands back holds what each object it is given does, as a literal that spreads them all.
        const spread = args.map((one) =>
          one.type === "SpreadElement"
            ? one
            : {
                type: "SpreadElement",
                start: one.start,
                end: one.end,
                argument: one,
              }
        );
        const joined: Node = {
          type: "ObjectExpression",
          start: node.start,
          end: node.end,
          properties: spread,
        };
        return [{ node: joined, ctx }];
      }
      if (kind.kind === "function") {
        // A class taken from the call passes through the function: its merge judged as at a call in a class's place, before anything inside it is walked.
        if (!quiet) {
          yield* this.judgeMerge(
            kind.fn,
            kind.ctx,
            (identity, merges) =>
              this.met(node, callee, ctx, identity, merges, {
                takes: "argument",
              }),
            textOf(ctx.scope.code, callee)
          );
        }
        return yield* this.returnValues(
          kind.fn,
          kind.ctx,
          args,
          ctx,
          quiet,
          node
        );
      }
      return [{ node, ctx }];
    });
  }

  /** The values a function returns when called with `args` from `caller`. */
  returnValues(
    fn: Node,
    defined: Ctx,
    args: Node[],
    caller: Ctx,
    quiet: boolean,
    call: Node | null
  ): Walked<Value[]> {
    return Effect.gen({ self: this }, function* () {
      if (!isFunction(fn)) {
        this.openUnless(quiet, fn, caller, "a function the walk can't read");
        return [];
      }
      const key = `fn:${defined.scope.code.file}:${fn.start}`;
      if (caller.trail.includes(key)) {
        this.openUnless(
          quiet,
          call ?? fn,
          caller,
          "a function that calls itself"
        );
        return [];
      }
      const instance = call
        ? `${caller.instance}>${caller.scope.code.file}:${call.start}`
        : caller.instance;
      const inner: Ctx = {
        ...caller,
        scope: callScope(fn, defined.scope, args, caller.scope),
        instance,
        trail: [...caller.trail, key],
      };
      const returns = returnsOf(fn);
      const id = `${instance}|returns:${defined.scope.code.file}:${fn.start}`;
      const out: Value[] = [];
      for (const [at, value] of returns.entries()) {
        const branch =
          returns.length > 1
            ? {
                ...inner,
                choices: [...inner.choices, { id, branch: String(at) }],
              }
            : inner;
        out.push(...(yield* this.valuesOf(value, branch, quiet)));
      }
      return out;
    });
  }

  /** What a name is bound to, as values. */
  identifier(node: Node, ctx: Ctx, quiet: boolean): Walked<Value[]> {
    const name = nameOf(node) ?? "";
    const found = lookup(ctx.scope, name);
    if (!found) {
      this.openUnless(quiet, node, ctx, `\`${name}\` isn't bound in the file`);
      return Effect.succeed([]);
    }
    const key = `${found.scope.code.file}:${name}:${frameId(found.scope.frames.at(-1))}`;
    // A name met again on its own way: its values are the ones its first meeting lists.
    if (ctx.trail.includes(key)) {
      return Effect.succeed([]);
    }
    return this.binding(
      found.binding,
      node,
      { ...ctx, scope: found.scope, trail: [...ctx.trail, key] },
      ctx,
      quiet
    );
  }

  binding(
    binding: Binding,
    node: Node,
    at: Ctx,
    ctx: Ctx,
    quiet: boolean
  ): Walked<Value[]> {
    switch (binding.kind) {
      case "value":
        return this.valueBinding(binding, node, at, ctx, quiet);
      case "class":
      case "function":
        return Effect.succeed([{ node: binding.node, ctx: at }]);
      case "import":
        return this.importBinding(binding, node, at, ctx, quiet);
      case "prop":
        return this.propValues(
          binding.key,
          binding.fallback,
          node,
          at,
          quiet,
          binding.component
        );
      case "props":
        return Effect.succeed([
          { props: binding.excluded, component: binding.component, ctx: at },
        ]);
      case "pick":
      case "item":
        return this.pickValues(binding, node, at, ctx, quiet);
      case "snippet":
        return this.snippetValues(binding, node, at, ctx, quiet);
      case "arg":
        return this.argValues(binding, node, ctx, quiet);
      case "opaque":
        this.openUnless(
          quiet,
          node,
          ctx,
          `\`${nameOf(node)}\` is ${binding.why}`,
          binding.said
        );
        return Effect.succeed([]);
    }
  }

  /** A declared value, and every value assigned to it later (each a branch of one choice). */
  valueBinding(
    binding: Extract<Binding, { kind: "value" }>,
    node: Node,
    at: Ctx,
    ctx: Ctx,
    quiet: boolean
  ): Walked<Value[]> {
    return Effect.gen({ self: this }, function* () {
      if (binding.reassigned) {
        this.openUnless(
          quiet,
          node,
          ctx,
          `\`${nameOf(node)}\` is written in place (\`+=\`)`
        );
        return [];
      }
      const all = [binding.node, ...binding.alternatives];
      if (all.length === 1) {
        return yield* this.valuesOf(binding.node, at, quiet);
      }
      const id = `${ctx.instance}|assigned:${at.scope.code.file}:${binding.node.start}`;
      const out: Value[] = [];
      for (const [index, one] of all.entries()) {
        out.push(
          ...(yield* this.valuesOf(
            one,
            { ...at, choices: [...at.choices, { id, branch: String(index) }] },
            quiet
          ))
        );
      }
      return out;
    });
  }

  /** An imported name: a package's export, a component, a namespace, or the binding a project file defines. */
  importBinding(
    binding: Extract<Binding, { kind: "import" }>,
    node: Node,
    at: Ctx,
    ctx: Ctx,
    quiet: boolean
  ): Walked<Value[]> {
    return Effect.gen({ self: this }, function* () {
      const found = yield* imported(
        binding.source,
        binding.imported,
        at.scope.code.file
      );
      switch (found.kind) {
        case "package":
          return [{ pkg: found.of, ctx: at }];
        case "component":
          return [{ svelte: found.code, ctx: at }];
        case "module":
          return [{ module: found.code, ctx: at }];
        case "binding":
          return yield* this.definedValues(
            found.code,
            found.name,
            node,
            at,
            ctx,
            quiet
          );
        case "unresolved":
          this.openUnless(
            quiet,
            node,
            ctx,
            `the import \`${binding.imported}\` from "${binding.source}" can't be followed: ${found.why}`
          );
          return [];
      }
    });
  }

  /** What file `code` binds `name` to at its top level (`default`: its default export). */
  definedValues(
    code: Code,
    name: string,
    node: Node,
    at: Ctx,
    ctx: Ctx,
    quiet: boolean
  ): Walked<Value[]> {
    const scope: Scope = { code, frames: [moduleFrame(code)], uses: [] };
    if (name === "default") {
      const declaration = code.programs
        .flatMap((one) => listAt(one, "body"))
        .find((one) => one.type === "ExportDefaultDeclaration");
      const value = nodeAt(declaration ?? null, "declaration");
      return value
        ? this.valuesOf(value, { ...at, scope }, quiet)
        : Effect.succeed([]);
    }
    const own = scope.frames[0]?.get(name);
    if (own) {
      return this.binding(own, node, { ...at, scope }, ctx, quiet);
    }
    this.openUnless(
      quiet,
      node,
      ctx,
      `\`${name}\` isn't declared at the top of ${short(code.file)}`
    );
    return Effect.succeed([]);
  }

  /** Each key of `keys` taken from `values` in turn. */
  keyed(
    values: Value[],
    keys: string[],
    at: Ctx,
    node: Node,
    quiet: boolean
  ): Walked<Value[]> {
    return Effect.gen({ self: this }, function* () {
      let out = values;
      for (const key of keys) {
        const next: Value[] = [];
        for (const value of out) {
          yield* this.project(
            value,
            key,
            at,
            (one) =>
              Effect.sync(() => {
                next.push(one);
              }),
            quiet,
            node
          );
        }
        out = next;
      }
      return out;
    });
  }

  /** A key path into another value, or an element of a list then a key path. */
  pickValues(
    binding: Extract<Binding, { kind: "pick" | "item" }>,
    node: Node,
    at: Ctx,
    ctx: Ctx,
    quiet: boolean
  ): Walked<Value[]> {
    return Effect.gen({ self: this }, function* () {
      const values = yield* this.valuesOf(binding.of, at, quiet);
      if (binding.kind === "pick") {
        return lessOf(
          yield* this.keyed(values, binding.keys, at, node, quiet),
          binding.without
        );
      }
      const items: Value[] = [];
      const id = `${ctx.instance}|item:${at.scope.code.file}:${binding.of.start}`;
      for (const value of values) {
        if ("node" in value && value.node.type === "ArrayExpression") {
          for (const [index, element] of listAt(
            value.node,
            "elements"
          ).entries()) {
            items.push(
              ...(yield* this.valuesOf(
                element,
                {
                  ...value.ctx,
                  choices: [
                    ...value.ctx.choices,
                    { id, branch: String(index) },
                  ],
                },
                quiet
              ))
            );
          }
        } else if ("list" in value) {
          for (const element of value.list) {
            items.push(...(yield* this.valuesOf(element, value.ctx, quiet)));
          }
        } else {
          this.openUnless(
            quiet,
            node,
            ctx,
            `\`${nameOf(node)}\` is an element of a list the walk can't read`
          );
        }
      }
      return yield* this.keyed(items, binding.keys, at, node, quiet);
    });
  }

  /** A parameter: the argument the call passed, read where the call stands. */
  argValues(
    binding: Extract<Binding, { kind: "arg" }>,
    node: Node,
    ctx: Ctx,
    quiet: boolean
  ): Walked<Value[]> {
    return Effect.gen({ self: this }, function* () {
      // The calls the walk is inside of are not on the argument's way.
      const caller: Ctx = {
        ...ctx,
        scope: binding.caller,
        trail: ctx.trail.filter((one) => !one.startsWith("fn:")),
      };
      if (binding.rest) {
        return [{ list: binding.rest, ctx: caller }];
      }
      const values = binding.node
        ? yield* this.valuesOf(binding.node, caller, quiet)
        : [];
      return lessOf(
        yield* this.keyed(values, binding.keys, caller, node, quiet),
        binding.without
      );
    });
  }

  /** Each of `values` handed to `take`. */
  takeEach(values: Walked<Value[]>, take: Take): Walked<void> {
    return values.pipe(
      Effect.flatMap((each) => Effect.forEach(each, take, { discard: true }))
    );
  }

  /** Key `key` of a value (null: a key computed at run time, so any of them), each handed to `take`. */
  project(
    value: Value,
    key: string | null,
    ctx: Ctx,
    take: Take,
    quiet = false,
    at: Node | null = null
  ): Walked<void> {
    if (key !== null && value.without?.includes(key)) {
      return Effect.void;
    }
    if (value.ref && key === "value") {
      // A template reads the `value` key of an object a `computed` gives with the same words a script reads the `computed` itself.
      const isEither =
        "node" in value &&
        value.node.type === "ObjectExpression" &&
        fieldsOf(value.node).has("value");
      const { ref: _ref, ...own } = value;
      return isEither
        ? Effect.sync(() =>
            this.openUnless(
              quiet,
              at,
              ctx,
              "`.value` of a `computed` that gives an object with a `value` of its own"
            )
          )
        : take(own);
    }
    if ("props" in value) {
      return this.propsMember(value, key, ctx, take, quiet, at);
    }
    if ("list" in value) {
      const index = key === null ? Number.NaN : Number(key);
      const picked = Number.isNaN(index)
        ? value.list
        : value.list.slice(index, index + 1);
      return Effect.forEach(
        picked,
        (one) => this.takeEach(this.valuesOf(one, value.ctx, quiet), take),
        { discard: true }
      );
    }
    if ("module" in value) {
      return this.moduleMember(value, key, ctx, take, quiet, at);
    }
    if ("pkg" in value && key) {
      const { name } = value.pkg;
      const member = name === "*" ? key : `${name}.${key}`;
      return take({ pkg: { ...value.pkg, name: member }, ctx: value.ctx });
    }
    if ("node" in value) {
      return this.nodeMember(value, key, ctx, take, quiet, at);
    }
    const what =
      "pkg" in value
        ? `a member of ${describeExport(value.pkg)}`
        : "a member of a value the walk can't read";
    return Effect.sync(() => this.openUnless(quiet, at, ctx, what));
  }

  /** Key `key` of a component's props: the prop its use site passes (none for a key taken out before a rest). */
  propsMember(
    value: Extract<Value, { props: string[] }>,
    key: string | null,
    ctx: Ctx,
    take: Take,
    quiet: boolean,
    at: Node | null
  ): Walked<void> {
    if (key === null) {
      return Effect.sync(() =>
        this.openUnless(
          quiet,
          at,
          ctx,
          "a component prop read by a computed key"
        )
      );
    }
    return value.props.includes(key)
      ? Effect.void
      : this.takeEach(
          this.propValues(
            key,
            // A Vue file declares its props' defaults apart from the object that holds them.
            value.ctx.scope.code.templateProps?.declared.find(
              (one) => one.key === key
            )?.fallback ?? null,
            at,
            value.ctx,
            quiet,
            value.component
          ),
          take
        );
  }

  /** Key `key` of a module's namespace: what the module exports under it. */
  moduleMember(
    value: Extract<Value, { module: Code }>,
    key: string | null,
    ctx: Ctx,
    take: Take,
    quiet: boolean,
    at: Node | null
  ): Walked<void> {
    return Effect.gen({ self: this }, function* () {
      const found = key === null ? null : yield* exported(value.module, key);
      switch (found?.kind) {
        case "component":
          yield* take({ svelte: found.code, ctx: value.ctx });
          return;
        case "package":
          yield* take({ pkg: found.of, ctx: value.ctx });
          return;
        case "binding":
          if (!at) {
            this.openUnless(
              quiet,
              null,
              ctx,
              `\`.${key}\` of a module, read by no name`
            );
            return;
          }
          for (const one of yield* this.definedValues(
            found.code,
            found.name,
            at,
            value.ctx,
            ctx,
            quiet
          )) {
            yield* take(one);
          }
          return;
        case undefined:
        case "module":
        case "unresolved":
          this.openUnless(
            quiet,
            at,
            ctx,
            `\`.${key ?? "[…]"}\` of a module the walk can't follow`
          );
      }
    });
  }

  /** Key `key` of an object or array literal, or a slot of a recipe's instance. */
  nodeMember(
    value: Extract<Value, { node: Node }>,
    key: string | null,
    ctx: Ctx,
    take: Take,
    quiet: boolean,
    at: Node | null
  ): Walked<void> {
    const { node } = value;
    if (node.type === "ObjectExpression") {
      return this.objectMember(value, key, ctx, take, quiet, at);
    }
    if (node.type === "ArrayExpression") {
      return this.arrayMember(value, key, ctx, take, quiet, at);
    }
    if (key !== null && node.type === "ClassDeclaration") {
      return this.staticMember(value, key, ctx, take, quiet, at);
    }
    if (key !== null && node.type === "NewExpression") {
      return this.instanceMember(value, key, ctx, take, quiet, at);
    }
    return Effect.gen({ self: this }, function* () {
      const kind =
        node.type === "CallExpression" && key !== null
          ? yield* this.calleeOfValue([value])
          : null;
      if (kind?.kind === "instance" && key !== null) {
        yield* take({ slot: key, instance: kind.instance, ctx: value.ctx });
        return;
      }
      this.openUnless(quiet, at, ctx, `\`.${key ?? "[…]"}\` of a ${node.type}`);
    });
  }

  /** Static method `key` of a class. */
  staticMember(
    value: Extract<Value, { node: Node }>,
    key: string,
    ctx: Ctx,
    take: Take,
    quiet: boolean,
    at: Node | null
  ): Walked<void> {
    const method = membersOf(value.node).find(
      (one) =>
        one.type === "MethodDefinition" &&
        one.kind === "method" &&
        one.static === true &&
        keyNamed(one) === key
    );
    const fn = nodeAt(method ?? null, "value");
    return fn
      ? take({ node: fn, ctx: value.ctx })
      : Effect.sync(() =>
          this.openUnless(quiet, at, ctx, `\`.${key}\` of a class`)
        );
  }

  /** Field `key` of the instance `new X(…)` makes: what its class declares it with, or what its constructor assigns it, read with `this` the instance. A field written anywhere else in the class, and one it doesn't declare so, can't be told. */
  instanceMember(
    value: Extract<Value, { node: Node }>,
    key: string,
    ctx: Ctx,
    take: Take,
    quiet: boolean,
    at: Node | null
  ): Walked<void> {
    const { node: made } = value;
    return Effect.gen({ self: this }, function* () {
      const callee = nodeAt(made, "callee");
      const [of] = callee ? yield* this.valuesOf(callee, value.ctx, true) : [];
      const field =
        of && "node" in of && of.node.type === "ClassDeclaration"
          ? fieldOf(of.node, key)
          : null;
      if (!(of && field)) {
        this.openUnless(
          quiet,
          at,
          ctx,
          `\`.${key}\` of an instance the walk can't read`
        );
        return;
      }
      const { scope: caller } = value.ctx;
      const defined = field.by
        ? callScope(field.by, of.ctx.scope, listAt(made, "arguments"), caller)
        : of.ctx.scope;
      const inside: Ctx = {
        ...value.ctx,
        scope: thisScope(defined, made, caller),
      };
      yield* this.takeEach(this.valuesOf(field.value, inside, quiet), take);
    });
  }

  /** Key `key` of an array literal: its element at that index; a computed key takes every element, each a branch of one choice. */
  arrayMember(
    value: Extract<Value, { node: Node }>,
    key: string | null,
    ctx: Ctx,
    take: Take,
    quiet: boolean,
    at: Node | null
  ): Walked<void> {
    const index = key === null ? null : Number(key);
    if (index !== null && Number.isNaN(index)) {
      return Effect.sync(() =>
        this.openUnless(quiet, at, ctx, `\`.${key}\` of a list`)
      );
    }
    const id = `${ctx.instance}|index:${value.ctx.scope.code.file}:${value.node.start}`;
    const elements = [...listAt(value.node, "elements").entries()].filter(
      ([position]) => index === null || position === index
    );
    return Effect.forEach(
      elements,
      ([position, element]) => {
        const choices =
          index === null
            ? [...value.ctx.choices, { id, branch: String(position) }]
            : value.ctx.choices;
        return this.takeEach(
          this.valuesOf(element, { ...value.ctx, choices }, quiet),
          take
        );
      },
      { discard: true }
    );
  }

  /** Key `key` of each object `spreads` puts in an object literal. */
  eachSpread(
    value: Extract<Value, { node: Node }>,
    spreads: Node[],
    key: string,
    ctx: Ctx,
    take: Take,
    quiet: boolean,
    at: Node | null
  ): Walked<void> {
    return Effect.forEach(
      spreads,
      (spread) =>
        this.takeEach(this.valuesOf(spread, value.ctx, quiet), (inner) =>
          this.project(inner, key, ctx, take, quiet, at)
        ),
      { discard: true }
    );
  }

  /** Key `key` of an object literal: its field, and each spread after it that may carry it (every one where it has no such field); a computed key takes every field. */
  objectMember(
    value: Extract<Value, { node: Node }>,
    key: string | null,
    ctx: Ctx,
    take: Take,
    quiet: boolean,
    at: Node | null
  ): Walked<void> {
    const { node } = value;
    const fields = fieldsOf(node);
    const field = key === null ? undefined : fields.get(key);
    // A spread after the field can replace it, as a tag's does its attribute ({@link passedAt}); one before it can't.
    const spreads = listAt(node, "properties")
      .filter(
        (one) =>
          one.type === "SpreadElement" &&
          (field === undefined || one.start > field.start)
      )
      .map((one) => nodeAt(one, "argument"))
      .filter((one): one is Node => one !== null);
    if (key !== null) {
      const own = field
        ? this.takeEach(this.valuesOf(field, value.ctx, quiet), take)
        : Effect.void;
      return own.pipe(
        Effect.andThen(
          this.eachSpread(value, spreads, key, ctx, take, quiet, at)
        )
      );
    }
    const id = `${ctx.instance}|key:${value.ctx.scope.code.file}:${node.start}`;
    return Effect.forEach(
      [...fields],
      ([name, one]) =>
        this.takeEach(
          this.valuesOf(
            one,
            {
              ...value.ctx,
              choices: [...value.ctx.choices, { id, branch: name }],
            },
            quiet
          ),
          take
        ),
      { discard: true }
    ).pipe(
      Effect.tap(() =>
        Effect.sync(() => {
          if (spreads.length > 0) {
            this.openUnless(
              quiet,
              at,
              ctx,
              "a computed key into an object with a spread"
            );
          }
        })
      )
    );
  }

  /**
   * A component prop: the value its use site passes (an attribute, or a
   * spread that may carry it), else its default. The element's chain of use
   * sites is the render tree, innermost first; the component's own use site
   * is the first tag in it that calls the component, its name resolved as
   * any name is (D2): a provider in the component's own file can wrap the
   * whole tree (shadcn's `sidebar.tsx`).
   *
   * The two are the branches of one choice, as `a ?? b`'s are: the default
   * is on the elements whose use passes nothing, and on no other its line
   * draws. Where no use site is found, the page may still say what it
   * passes ({@link Ctx.given}): nothing of this name, and the default is
   * taken.
   */
  propValues(
    key: string,
    fallback: Node | null,
    node: Node | null,
    at: Ctx,
    quiet: boolean,
    component: Node | null
  ): Walked<Value[]> {
    const id = `${at.instance}|default:${at.scope.code.file}:${fallback?.start}`;
    const point = { id, of: 2 };
    /** The default's values, `taken` where the use is known to pass nothing. */
    const fallbackValues = (taken: Pick<Choice, "taken">) =>
      fallback
        ? this.valuesOf(
            fallback,
            {
              ...at,
              choices: [
                ...at.choices,
                { ...point, ...taken, branch: "1", unpassed: true },
              ],
            },
            quiet
          )
        : Effect.succeed<Value[]>([]);
    return Effect.gen({ self: this }, function* () {
      const index = yield* this.useSiteOf(at, component);
      if (index === null) {
        const isLeftOut = this.unplacedProp(key, node, at, quiet, component);
        return yield* fallbackValues(isLeftOut ? { taken: true } : {});
      }
      const opened = this.opens.length;
      const { passed, values } = yield* this.useSiteValues(
        index,
        key,
        node,
        at,
        quiet,
        component,
        fallback
      );
      if (passed || !fallback) {
        return values;
      }
      // Asked quietly, what the walk can't follow is not heard, so a use that seems to pass nothing may.
      const isLeftOut =
        !quiet && values.length === 0 && this.opens.length === opened;
      return [
        // What a spread on the use may pass.
        ...values.map((one) => ({
          ...one,
          ctx: {
            ...one.ctx,
            choices: [
              ...one.ctx.choices,
              { ...point, branch: "0", unpassed: false },
            ],
          },
        })),
        ...(yield* fallbackValues(isLeftOut ? { taken: true } : {})),
      ];
    });
  }

  /** A prop whose use site isn't found, heard; whether the page says that use leaves it out ({@link Ctx.given}). */
  unplacedProp(
    key: string,
    node: Node | null,
    at: Ctx,
    quiet: boolean,
    component: Node | null
  ): boolean {
    const given = component ? undefined : at.given.get(at.scope.code.file);
    const isLeftOut = given !== undefined && !given.has(key);
    if (!(quiet || isLeftOut)) {
      this.open(
        node,
        at,
        `\`${key}\` may be passed where this component is used, and the page doesn't say where that is`,
        undefined,
        "prop"
      );
    }
    if (!quiet && at.spread !== true) {
      this.unplaced.push(this.readOf(key, at, component));
    }
    return isLeftOut;
  }

  /** A prop of `component` as the walk reads it here. */
  readOf(key: string, at: Ctx, component: Node | null): PropRead {
    return {
      choices: at.choices,
      key,
      merges: at.merges,
      met: this.literals.size,
      of: { file: at.scope.code.file, fn: component },
      optional: at.optional,
    };
  }

  /** What use site `index` of the scope's chain passes for prop `key`, recorded as a passage the reach makes. */
  useSiteValues(
    index: number,
    key: string,
    node: Node | null,
    at: Ctx,
    quiet: boolean,
    component: Node | null,
    fallback: Node | null = null
  ): Walked<{ passed: boolean; values: Value[] }> {
    return Effect.gen({ self: this }, function* () {
      const { uses } = at.scope;
      const use = uses[index] as Use;
      const code = yield* this.read(use.file, at, node);
      const path = code ? tagPathAtOffset(code, use.offset) : null;
      const tag = path?.at(-1);
      if (!(code && path && tag)) {
        this.openUnless(
          quiet,
          node,
          at,
          `the use site of \`${key}\` can't be read`
        );
        return { passed: true, values: [] };
      }
      if (!quiet) {
        this.openMerged(
          path,
          { ...at, scope: scopeAt(code, path, []) },
          "its use site is "
        );
      }
      const scope = scopeAt(code, path, uses.slice(index + 1));
      const found = yield* this.passedAt(tag, key, { ...at, scope }, quiet);
      if (!quiet) {
        this.passages.push({
          ...this.readOf(key, at, component),
          handed: use.handed === true,
          out: uses.length - index,
          bound: found.attribute?.type === "BindDirective",
          // A class written where the prop is left out makes the prop the one that stands.
          choices: at.choices.map(({ taken, ...one }) =>
            taken === undefined || one.unpassed === false
              ? one
              : { ...one, taken }
          ),
          component: tagNameOf(code, tag),
          carriesClass: at.spread !== true,
          file: code.file,
          tag: tag.start,
          attribute: found.attribute
            ? { start: found.attribute.start, end: found.attribute.end }
            : null,
          replaced: found.replaced,
          spares: sparedAt(at.choices, fallback),
        });
      }
      return found;
    });
  }

  /**
   * What a tag passes for prop or attribute `key`: its attribute, and each
   * spread after it that may carry the key (a later one overrides an earlier
   * one; a spread may lack the key, so the ones before it still count).
   * `passed` says an attribute names the key for certain, `replaced` the
   * spread that can give it in that attribute's place (told where the walk
   * opens the reach for what it can't follow, so never of a `quiet` ask).
   */
  passedAt(
    tag: Node,
    key: string,
    ctx: Ctx,
    quiet: boolean
  ): Walked<{
    attribute: Node | null;
    passed: boolean;
    replaced: Replacing | null;
    values: Value[];
  }> {
    return Effect.gen({ self: this }, function* () {
      const values: Value[] = [];
      let joined: Node | null = null;
      let replaced: Replacing | null = null;
      for (const attribute of [...attributesOf(tag)].reverse()) {
        if (attribute.mergesInto === key) {
          // An attribute the framework joins with the tag's others of its key (Vue's `class` and `:class`, Astro's `class` and `class:list`): every one gives the key, and so does every spread.
          values.push(...(yield* this.attributeValues(attribute, ctx, quiet)));
          joined ??= attribute;
          continue;
        }
        if (namesKey(attribute, key)) {
          values.push(...(yield* this.attributeValues(attribute, ctx, quiet)));
          return { attribute, passed: true, replaced, values };
        }
        const opened = this.opens.length;
        const given = yield* this.spreadValues(attribute, key, ctx, quiet);
        if (given.length > 0 || this.opens.length > opened) {
          const { code } = ctx.scope;
          replaced ??= {
            line: lineAt(code.text, attribute.start),
            text: textOf(code, attribute),
          };
        }
        values.push(...given);
      }
      return {
        attribute: joined,
        passed: joined !== null,
        // Where the framework joins every class the tag is given, none replaces another.
        replaced: joined ? null : replaced,
        values,
      };
    });
  }

  /** What a spread attribute may pass for `key`; nothing for any other attribute. */
  spreadValues(
    attribute: Node,
    key: string,
    ctx: Ctx,
    quiet: boolean
  ): Walked<Value[]> {
    const spread =
      attribute.type === "SpreadAttribute" ||
      attribute.type === "JSXSpreadAttribute"
        ? (nodeAt(attribute, "expression") ?? nodeAt(attribute, "argument"))
        : null;
    if (!spread) {
      return Effect.succeed([]);
    }
    const out: Value[] = [];
    // The spread's object read as one, its key then read as any value is.
    return this.takeEach(
      this.valuesOf(spread, { ...ctx, spread: true }, quiet),
      (value) =>
        this.project(
          { ...value, ctx: withoutSpread(value.ctx) },
          key,
          ctx,
          (one) =>
            Effect.sync(() => {
              out.push(one);
            }),
          quiet,
          spread
        )
    ).pipe(Effect.as(out));
  }

  /** The values one attribute gives its key. */
  attributeValues(attribute: Node, ctx: Ctx, quiet: boolean): Walked<Value[]> {
    const value =
      attribute.type === "BindDirective"
        ? nodeAt(attribute, "expression")
        : attribute.value;
    if (attribute.type === "BindDirective") {
      return value
        ? this.valuesOf(value as Node, ctx, quiet)
        : Effect.succeed([]);
    }
    if (attribute.type !== "JSXAttribute" || Array.isArray(value)) {
      return Effect.succeed([{ parts: value, ctx }]);
    }
    const node = value as Node | null;
    if (node?.type === "JSXExpressionContainer") {
      const expression = nodeAt(node, "expression");
      return expression
        ? this.valuesOf(expression, ctx, quiet)
        : Effect.succeed([]);
    }
    // `<X prop />` passes `true`; `<X prop="…" />` its string.
    return Effect.succeed([
      {
        node: node ?? {
          type: "Literal",
          start: attribute.start,
          end: attribute.end,
          value: true,
        },
        ctx,
      },
    ]);
  }

  /**
   * A snippet's parameter: the argument each `{@render}` of the snippet
   * passes at that index (D3). A snippet written inside a component's tag
   * is that component's prop of the snippet's name, rendered in the
   * component's own file, whose props come from this tag; any other is
   * rendered in its own file. One render site is taken per pick, so the
   * sites exclude each other.
   */
  snippetValues(
    binding: Extract<Binding, { kind: "snippet" }>,
    node: Node,
    at: Ctx,
    ctx: Ctx,
    quiet: boolean
  ): Walked<Value[]> {
    return Effect.gen({ self: this }, function* () {
      const name = nameOf(nodeAt(binding.snippet, "expression")) ?? "";
      let host: Code = at.scope.code;
      let { uses } = at.scope;
      let callee = name;
      if (binding.holder) {
        const renderer = yield* this.rendererOf(binding.holder, name, at);
        if ("why" in renderer) {
          this.openUnless(
            quiet,
            node,
            ctx,
            `\`${nameOf(node)}\` is a parameter of ${renderer.why}`
          );
          return [];
        }
        ({ callee, host, uses } = renderer);
      }
      const sites = renderSites(host, callee);
      if (sites.length === 0) {
        this.openUnless(
          quiet,
          node,
          ctx,
          `\`${nameOf(node)}\` is a parameter of the snippet \`${name}\`, rendered nowhere the walk can see`
        );
        return [];
      }
      const id = `${ctx.instance}|render:${host.file}:${binding.snippet.start}`;
      const out: Value[] = [];
      for (const [index, site] of sites.entries()) {
        const arg = site.args[binding.index];
        if (!arg) {
          continue;
        }
        const scope = scopeAt(host, site.path, uses);
        // A snippet rendered at one site is no choice: what reaches the element through it always does.
        const choices =
          sites.length > 1
            ? [...at.choices, { id, branch: String(index) }]
            : at.choices;
        const values = yield* this.valuesOf(
          arg,
          { ...at, scope, choices },
          quiet
        );
        out.push(...(yield* this.keyed(values, binding.keys, at, node, quiet)));
      }
      return out;
    });
  }

  /**
   * The component that renders snippet `name` given to component tag
   * `holder`, as its file names it: the one the tag calls, or, where that
   * takes it among the rest of its props, the one it hands those on to
   * (`<Primitive.Trigger {...restProps} />`); a library's is read in its
   * package. With the use sites from there out.
   */
  rendererOf(
    holder: Node,
    name: string,
    at: Ctx,
    hops = 0
  ): Walked<{ callee: string; host: Code; uses: Use[] } | { why: string }> {
    return Effect.gen({ self: this }, function* () {
      const { code } = at.scope;
      const holderName = tagNameOf(code, holder);
      const host = yield* inPackages(this.componentOf(holder, at));
      if (!host) {
        return { why: `a snippet a library renders (<${holderName}>)` };
      }
      const uses: Use[] = [
        { file: code.file, offset: holder.start, handed: true },
        ...at.scope.uses,
      ];
      const bound = [...moduleFrame(host).entries()];
      const callee = bound.find(
        ([, one]) => one.kind === "prop" && one.key === name
      )?.[0];
      if (callee) {
        return { callee, host, uses };
      }
      const rests = bound.flatMap(([local, one]) =>
        one.kind === "props" && !one.excluded.includes(name) ? [local] : []
      );
      const [path, ...others] = handedOn(host, rests, name);
      if (!path || others.length > 0 || hops > HANDED_DEPTH) {
        return {
          why: `the snippet \`${name}\`, which <${holderName}> takes through a rest prop`,
        };
      }
      return yield* this.rendererOf(
        path.at(-1) as Node,
        name,
        { ...at, scope: scopeAt(host, path, uses) },
        hops + 1
      );
    });
  }

  /** What a component tag's name evaluates to (`Button`, `Sidebar.MenuButton`), or what a Vue one is bound to, asked quietly. */
  tagValues(tag: Node, at: Ctx): Walked<Value[]> {
    const bound = boundComponent(tag);
    if (bound) {
      return this.valuesOf(bound, at, true);
    }
    const [head, ...rest] = calledName(at.scope.code, tag).split(".");
    if (!head) {
      return Effect.succeed([]);
    }
    return this.valuesOf(
      { type: "Identifier", name: head, start: tag.start, end: tag.start },
      at,
      true
    ).pipe(Effect.flatMap((values) => this.keyed(values, rest, at, tag, true)));
  }

  /**
   * The project's own component a component tag calls (a function or a
   * `.svelte` file in the project), where it is written: its function in its
   * file, or the file. An element a library draws whose nearest project use
   * site is such a tag was drawn by library code that component's render
   * calls (Base UI's `useRender`), so no project tag holds its class (D4),
   * and its class is written in that component; null for any other tag.
   */
  projectComponentOf(
    tag: Node,
    at: Ctx
  ): Walked<{ ctx: Ctx; node: Node | null } | null> {
    if (!isComponentTag(tag)) {
      return Effect.succeed(null);
    }
    return this.tagValues(tag, at).pipe(
      Effect.map((values) => {
        for (const one of values) {
          if ("svelte" in one) {
            return {
              ctx: { ...one.ctx, scope: scopeAt(one.svelte, [], []) },
              node: null,
            };
          }
          if (
            "node" in one &&
            isFunction(one.node) &&
            !one.ctx.scope.code.file.includes(NODE_MODULES)
          ) {
            return { ctx: one.ctx, node: one.node };
          }
        }
        return null;
      })
    );
  }

  /** The index in the scope's use chain of the tag that calls the scope's component (`component`, a function; null: the Svelte file itself). */
  useSiteOf(at: Ctx, component: Node | null): Walked<number | null> {
    const owner = at.scope.code.file;
    const found = Effect.gen({ self: this }, function* () {
      for (const [index, use] of at.scope.uses.entries()) {
        const code = yield* this.#project
          .read(use.file)
          .pipe(Effect.orElseSucceed(() => null));
        const path = code ? tagPathAtOffset(code, use.offset) : null;
        const tag = path?.at(-1);
        if (!(code && path && tag)) {
          continue;
        }
        const called = yield* this.componentsOfTag(tag, {
          ...at,
          scope: scopeAt(code, path, []),
        });
        if (
          called.some(({ file, fn }) =>
            component ? fn === component : !fn && file === owner
          )
        ) {
          return index;
        }
        // A Vue component tag no script of its file binds: the auto-import (Nuxt's) of the component file its name registers.
        if (
          called.length === 0 &&
          !component &&
          tag.type === "Component" &&
          owner.endsWith(".vue") &&
          autoImports(owner, tagNameOf(code, tag))
        ) {
          return index;
        }
      }
      return null;
    });
    // A library's component is called by the name its package exports it by.
    return owner.includes(NODE_MODULES) ? inPackages(found) : found;
  }

  /** What a component tag calls: the component's function (through `forwardRef`/`memo`), or a component file. */
  componentsOfTag(tag: Node, at: Ctx): Walked<Component[]> {
    return this.drawnByTag(tag, at).pipe(
      Effect.map((drawn) => drawn.filter((one) => one !== null))
    );
  }

  /** What a tag draws by: each component it may call, null for one the walk can't tell; none for a tag that names an element (`<Comp>` of `const Comp = href ? "a" : "button"` too). */
  drawnByTag(tag: Node, at: Ctx): Walked<(Component | null)[]> {
    const head = calledName(at.scope.code, tag).split(".")[0] ?? "";
    if (
      !isComponentTag(tag) ||
      (head[0] === head[0]?.toLowerCase() && !boundComponent(tag))
    ) {
      return Effect.succeed([]);
    }
    return this.tagValues(tag, at).pipe(
      Effect.map((values) =>
        values.length === 0
          ? [null]
          : values.flatMap((value): (Component | null)[] => {
              if ("svelte" in value) {
                return [{ file: value.svelte.file, fn: null }];
              }
              return "node" in value ? componentIn(value) : [null];
            })
      )
    );
  }

  /** The project file of the component a tag calls (`<Tip>`, `<Sidebar.MenuButton>`); null for a library's or one the walk can't follow. */
  componentOf(tag: Node, at: Ctx): Walked<Code | null> {
    return this.tagValues(tag, at).pipe(
      Effect.map((values) => {
        const [one] = values;
        return values.length === 1 && one && "svelte" in one
          ? one.svelte
          : null;
      })
    );
  }
}

/** `values` less the keys a destructuring took out before its rest. */
const lessOf = (
  values: Value[],
  without: readonly string[] | undefined
): Value[] =>
  without?.length
    ? values.map((one) => ({
        ...one,
        without: [...(one.without ?? []), ...without],
      }))
    : values;

/** The name a class declares `member` by; null for a computed or a private one. */
const keyNamed = (member: Node): string | null =>
  member.computed ? null : keyText(nodeAt(member, "key"));

/** What a class declares, in order. */
const membersOf = (of: Node): Node[] =>
  listAt(nodeAt(of, "body") as Node, "body");

/** The value field `key` of class `of`'s instances holds: what the class declares it with, or what its constructor (`by`) assigns it. Null where the class declares no such field, or writes it any other way. */
function fieldOf(
  of: Node,
  key: string
): { by: Node | null; value: Node } | null {
  const members = membersOf(of);
  const field = members.find(
    (one) =>
      one.type === "PropertyDefinition" &&
      one.static !== true &&
      keyNamed(one) === key
  );
  if (!field) {
    return null;
  }
  const written = members.flatMap((member) =>
    [...everyNode(member)]
      .filter((one) => one.type === "AssignmentExpression" && isOwn(one, key))
      .map((one) => ({ member, one }))
  );
  const declared = nodeAt(field, "value");
  const [first, ...more] = written;
  if (!first) {
    return declared && { by: null, value: declared };
  }
  const value = nodeAt(first.one, "right");
  return !declared &&
    more.length === 0 &&
    first.member.kind === "constructor" &&
    first.one.operator === "=" &&
    value
    ? { by: nodeAt(first.member, "value"), value }
    : null;
}

/** Whether an assignment writes `this.key`. */
function isOwn(assignment: Node, key: string): boolean {
  const left = nodeAt(assignment, "left");
  return (
    left?.type === "MemberExpression" &&
    !left.computed &&
    nodeAt(left, "object")?.type === "ThisExpression" &&
    keyText(nodeAt(left, "property")) === key
  );
}

/** Whether component tag `tag` is given a prop or a snippet `name` of its own: an attribute, a snippet written in it, or, for `children`, what else stands in it. */
function givesOwn(tag: Node, name: string): boolean {
  const { nodes = [] } = (tag.fragment ?? {}) as { nodes?: Node[] };
  return (
    attributesOf(tag).some((one) => attributeName(one) === name) ||
    nodes.some((one) =>
      one.type === "SnippetBlock"
        ? nameOf(nodeAt(one, "expression")) === name
        : name === "children" &&
          one.type !== "Comment" &&
          !(one.type === "Text" && String(one.data).trim() === "")
    )
  );
}

/** The component tags of `host`'s template that take props `rests` whole (`{...restProps}`), each as the nodes down to it: none of them where one is given a `name` of its own beside them ({@link givesOwn}). */
function handedOn(
  { fragment }: Code,
  rests: readonly string[],
  name: string
): Node[][] {
  const out: Node[][] = [];
  const visit = (node: Node, above: Node[]): boolean => {
    const path = [...above, node];
    const takes =
      isComponentTag(node) &&
      attributesOf(node).some(
        (one) =>
          one.type === "SpreadAttribute" &&
          rests.includes(nameOf(nodeAt(one, "expression")) ?? "")
      );
    if (takes) {
      out.push(path);
    }
    return (
      !(takes && givesOwn(node, name)) &&
      childrenOf(node).every((one) => visit(one, path))
    );
  };
  return fragment && visit(fragment, []) ? out : [];
}

/** Whether a call of `callee` is a value worked out by the function it is given first: Svelte's `$derived.by`, Vue's `computed`, by its import or, in a Vue file that binds no such name, as Nuxt gives it. A Vue one given a getter and a setter (`computed({ get, set })`) isn't told. */
function derivesBy(callee: Node, first: Node, scope: Scope): boolean {
  if (callee.type === "MemberExpression") {
    return (
      nameOf(nodeAt(callee, "object")) === "$derived" &&
      nameOf(nodeAt(callee, "property")) === "by"
    );
  }
  const name = nameOf(callee);
  if (!(name && isFunction(first))) {
    return false;
  }
  const binding = lookup(scope, name)?.binding;
  return binding
    ? binding.kind === "import" &&
        binding.source === "vue" &&
        binding.imported === "computed"
    : name === "computed" && scope.code.file.endsWith(".vue");
}

/** What Vue's `<component :is="…">` draws, as its expression; null for any other tag. */
const boundComponent = (tag: Node): Node | null => {
  const isDynamic =
    tag.type === "Component" && nameOf(tag)?.toLowerCase() === "component";
  const is = isDynamic
    ? attributesOf(tag).find((one) => attributeName(one) === "is")
    : undefined;
  return nodeAt(nodeAt(is ?? null, "value"), "expression");
};

/** The component a value is: a function, one a wrapper holds (`memo(Card)`), or, in a package, whatever its file makes there (Vue's `defineComponent({ … })`); none for an element's name, null where it can't be told. */
function componentIn({
  ctx,
  node,
}: Extract<Value, { node: Node }>): (Component | null)[] {
  const { file } = ctx.scope.code;
  if (typeof node.value === "string") {
    return [];
  }
  if (isFunction(node)) {
    return [{ file, fn: node }];
  }
  const wrapped =
    node.type === "CallExpression" ? listAt(node, "arguments")[0] : undefined;
  if (wrapped && isFunction(wrapped)) {
    return [{ file, fn: wrapped }];
  }
  if (node.type === "ClassDeclaration") {
    return [null];
  }
  return [file.includes(NODE_MODULES) ? { file, fn: null } : null];
}

/** Node kinds a function hands back as classes of their own, joining nothing it is passed. */
const OWN_VALUES = new Set([
  "Literal",
  "StringLiteral",
  "NumericLiteral",
  "BooleanLiteral",
  "NullLiteral",
  // What is read of an object, or of an instance, is walked where it is read, each call in it judged there.
  "ObjectExpression",
  "NewExpression",
]);

/** Values a function can fill after it declares them: a list, an object. */
const CONTAINERS = new Set(["ArrayExpression", "ObjectExpression"]);
/** Methods that change the list, set or map they are called on. */
const CHANGERS = new Set([
  "push",
  "unshift",
  "splice",
  "pop",
  "shift",
  "sort",
  "reverse",
  "fill",
  "copyWithin",
  "set",
  "add",
  "delete",
  "clear",
]);

/** Whether `fn` changes what `name` holds anywhere in its body, a function inside it too: a method that changes it called on it, a key of it written, or it handed to a call that may change it. */
function changedIn(fn: Node, name: string): boolean {
  const named = (node: Node | null): boolean =>
    node !== null &&
    (innerOf(node) ?? node).type === "Identifier" &&
    nameOf(innerOf(node) ?? node) === name;
  const into = (node: Node | null): boolean =>
    node?.type === "MemberExpression" && named(nodeAt(node, "object"));
  const visit = (node: Node): boolean => {
    if (node.type === "CallExpression") {
      const callee = nodeAt(node, "callee");
      if (
        (into(callee) &&
          CHANGERS.has(nameOf(nodeAt(callee as Node, "property")) ?? "")) ||
        listAt(node, "arguments").some(named)
      ) {
        return true;
      }
    }
    if (
      (node.type === "AssignmentExpression" && into(nodeAt(node, "left"))) ||
      (node.type === "UpdateExpression" && into(nodeAt(node, "argument")))
    ) {
      return true;
    }
    return childrenOf(node).some(visit);
  };
  const body = nodeAt(fn, "body");
  return body ? visit(body) : false;
}

/** What a wrapper (`x as T`, `(x)`) or a spread (`...x`) holds; null for any other node. */
function innerOf(node: Node): Node | null {
  if (WRAPPERS.has(node.type)) {
    return nodeAt(node, "expression");
  }
  return node.type === "SpreadElement" ? nodeAt(node, "argument") : null;
}

/** The values a conditional can hand back: both branches; both sides of `a || b` and `a ?? b`; only the right of `a && b`, whose left is handed back only when it is falsy, carrying no class. */
function branchesOf(node: Node): (Node | null)[] {
  if (node.type === "ConditionalExpression") {
    return [nodeAt(node, "consequent"), nodeAt(node, "alternate")];
  }
  return node.operator === "&&"
    ? [nodeAt(node, "right")]
    : [nodeAt(node, "left"), nodeAt(node, "right")];
}

/** The parts a template, a sum or an array joins. */
function partsOf(node: Node): (Node | null)[] {
  if (node.type === "BinaryExpression") {
    return [nodeAt(node, "left"), nodeAt(node, "right")];
  }
  return listAt(
    node,
    node.type === "TemplateLiteral" ? "expressions" : "elements"
  );
}

/** What answers say together: true, or false, where every one says it (and false where there are none), else null. */
function agreed(said: readonly (boolean | null)[]): boolean | null {
  if (said.length > 0 && said.every((one) => one === true)) {
    return true;
  }
  return said.every((one) => one === false) ? false : null;
}

/** Whether `rule` merges, by what its config's `twMerge` says. */
function ruleSays(rule: MergeRule, says: MergeOption): boolean | null {
  switch (rule) {
    case "always":
      return true;
    case "never":
      return false;
    case "unless-false":
      return says === "unknown" ? null : says !== "false";
    case "if-function":
      return says === "unknown" ? null : says === "function";
  }
}

/** Where a walk starts: the tag (last in `path`) in `code`, and the element's use sites, innermost first. */
export interface Start {
  code: Code;
  /** The element is a library's, placed at its nearest project use site (`path` ends at that component tag). */
  drawnByLibrary: boolean;
  /** What the components it stands in were given ({@link Ctx.given}); absent where the page can't tell. */
  given?: Ctx["given"];
  path: Node[];
  /** What the components round the element, which may have been given it to draw (`asChild`, `render`), put on it (setters.ts `slotOf`): `told`, nothing the walk doesn't have; or the tag of one that may (`by`), which opens the reach. Undefined where that isn't known, and the tag's own words say whether one may. */
  round?: "told" | { by: Omit<Start, "round"> } | undefined;
  uses: Use[];
}

/** What a walk found. */
const foundBy = (walk: Walk): Walked<Reach> =>
  walk.mergesMet().pipe(
    Effect.map((merges) => ({
      literals: [...walk.literals.values()],
      merges,
      opens: walk.opens,
      calls: walk.calls,
      passages: walk.passages,
      replaced: walk.replaced,
      unplaced: walk.unplaced,
    }))
  );

/** Where a walk begins: at the last node of `path` in `code`, on no condition. */
const beginsAt = ({
  code,
  given = new Map(),
  path,
  uses,
}: Omit<Start, "drawnByLibrary">): Ctx => ({
  scope: scopeAt(code, path, uses),
  given,
  choices: [],
  held: true,
  merges: [],
  optional: false,
  depth: 0,
  instance: "",
  trail: [],
});

/** The classes given for prop `key` where a component is called: by the tag `path` ends with, or, where it is called by code, by the value `given` there. */
export const givenTo = Effect.fnUntraced(function* (
  start: Omit<Start, "drawnByLibrary">,
  key: string,
  given: Node | null
): Effect.fn.Return<Reach, never, TuneProject> {
  const { path } = start;
  const walk = new Walk(yield* TuneProject);
  const ctx = beginsAt(start);
  if (given) {
    yield* walk.classes(given, ctx);
    return yield* foundBy(walk);
  }
  const { values } = yield* walk.passedAt(path.at(-1) as Node, key, ctx, false);
  for (const value of values) {
    yield* walk.classesOfValue(value);
  }
  return yield* foundBy(walk);
});

/** The components the tag `path` ends with calls; none where the walk can't tell. */
export const calledAt = Effect.fnUntraced(function* ({
  code,
  path,
}: Pick<Start, "code" | "path">): Effect.fn.Return<
  Component[],
  never,
  TuneProject
> {
  const walk = new Walk(yield* TuneProject);
  return yield* walk.componentsOfTag(
    path.at(-1) as Node,
    beginsAt({ code, path, uses: [] })
  );
});

/** What the tag `path` ends with draws by ({@link Walk.drawnByTag}). */
export const drawnAt = Effect.fnUntraced(function* ({
  code,
  path,
}: Pick<Start, "code" | "path">): Effect.fn.Return<
  (Component | null)[],
  never,
  TuneProject
> {
  const walk = new Walk(yield* TuneProject);
  return yield* walk.drawnByTag(
    path.at(-1) as Node,
    beginsAt({ code, path, uses: [] })
  );
});

/** What the name of the tag `path` ends with can hold at this use. */
const valuesNamed = Effect.fnUntraced(function* (
  start: Omit<Start, "drawnByLibrary">
): Effect.fn.Return<Value[], never, TuneProject> {
  const walk = new Walk(yield* TuneProject);
  const values = yield* walk.tagValues(
    start.path.at(-1) as Node,
    beginsAt(start)
  );
  return values.filter(({ ctx }) =>
    ctx.choices.every(({ taken }) => taken !== false)
  );
});

/** The element's name a value is; null for any other. */
const elementIn = (value: Value): string | null =>
  "node" in value && typeof value.node.value === "string"
    ? value.node.value
    : null;

/** The elements the tag `path` ends with opens by a name its file binds (`<Comp>` of `const Comp = asChild ? Slot : "button"`): each its name can hold at this use. */
export const elementsNamed = (start: Omit<Start, "drawnByLibrary">) =>
  valuesNamed(start).pipe(
    Effect.map((values) => values.map(elementIn).filter((one) => one !== null))
  );

/** The package's component the tag `path` ends with calls at this use, where it is no element's; null where that may be another. */
export const packageNamed = (start: Omit<Start, "drawnByLibrary">) =>
  valuesNamed(start).pipe(
    Effect.map((values): PackageExport | null => {
      const [one, ...others] = values.filter(
        (value) => elementIn(value) === null
      );
      return one && "pkg" in one && others.length === 0 ? one.pkg : null;
    })
  );

/**
 * The reach of the element whose tag ends `start.path`: every literal its
 * class can come from, every place the walk could not follow, the calls it
 * met and the use-site props it read.
 */
export const reachOf = Effect.fnUntraced(function* (
  start: Start
): Effect.fn.Return<Reach, never, TuneProject> {
  const project = yield* TuneProject;
  const { round } = start;
  const walk = new Walk(project, round);
  const tag = start.path.at(-1) as Node;
  const ctx = beginsAt(start);
  walk.openMerged(start.path, ctx);
  if (typeof round === "object") {
    const { by } = round;
    const at = by.path.at(-1) as Node;
    const name = tagNameOf(by.code, at);
    walk.open(
      at,
      beginsAt(by),
      `drawn by \`${name}\`, which may add classes to what it is given`,
      words.mayClass(name)
    );
  }
  const component = start.drawnByLibrary
    ? yield* walk.projectComponentOf(tag, ctx)
    : null;
  if (component) {
    // Stopped where the class is written: in the component whose render the library's call draws the element in, not at the tag that uses it.
    const name = tagNameOf(start.code, tag);
    walk.open(
      component.node,
      component.ctx,
      `drawn by a library call inside <${name}>'s own render, not by a tag in the project's files`,
      words.drawnInRender(name)
    );
  }
  yield* walk.tagClasses(tag, ctx, classKeysOf(start.code, tag, project.jsx));
  return yield* foundBy(walk);
});
