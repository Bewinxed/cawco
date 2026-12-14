/**
 * Where a class is written, read off the project's files with the
 * project's own parsers (click-to-tune-mechanics.md §3): a Svelte file with
 * its own `svelte/compiler` (`parse`, modern), a script or JSX file with
 * Babel's parser in its ESTree shape. From the stamped tag's class
 * expression, the inputs are followed to string literals: a literal on the
 * line; an array's entries; an object's keys; each branch of a ternary or
 * `&&`; a call's arguments (`cn`, `clsx`, `twMerge`); a variants function
 * bound to `tv()` or `cva()`, through its import, to that call's config
 * (its base, the variant values the call picks, the compound variants it
 * meets); an identifier to its `const`, `$derived` or imported binding; a
 * `class` prop to the component's call site. What can't be followed (a
 * class built from parts, a value from data, a spread) is named with its
 * line, and never written.
 *
 * Nothing is printed back from a syntax tree: every span is an offset into
 * the file's own text.
 */

import { readFileSync, statSync } from "node:fs";
import { parse as babelParse } from "@babel/parser";

/** A node of a syntax tree, as far as Tune reads it. */
export interface Node {
  end: number;
  start: number;
  type: string;
  [field: string]: unknown;
}

/** What parses a Svelte file: the project's own compiler. */
export type SvelteParse = (
  source: string,
  options: { filename: string; modern: true }
) => Node;

/** A file read once for a trace: its text and its syntax. */
export interface Code {
  file: string;
  /** Svelte: its template's root; none for a script. */
  fragment: Node | null;
  /** Its scripts' programs (a Svelte file's module and instance scripts; a script file's one). */
  programs: Node[];
  /** A Svelte file's style block: its content's offset and text. */
  style: { start: number; text: string } | null;
  text: string;
}

/** Where tracing reaches files and the project's resolver. */
export interface Reader {
  read: (file: string) => Code;
  resolve: (source: string, importer: string) => Promise<string | null>;
}

const isNode = (value: unknown): value is Node =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as Node).type === "string" &&
  typeof (value as Node).start === "number";

/** A node's children under `key`: its nodes (an array's holes left out); none where it holds none. */
export const nodesAt = (node: Node, key: string): Node[] => {
  const value = node[key];
  return Array.isArray(value) ? value.filter(isNode) : [];
};

/** A node's child under `key`, or null. */
export const nodeAt = (node: Node | null, key: string): Node | null => {
  const value = node?.[key];
  return isNode(value) ? value : null;
};

/** A node's `name` when it is text (an identifier's, an element's), or null. */
export const nameOf = (node: Node | null): string | null =>
  typeof node?.name === "string" ? node.name : null;

/** The nodes a Svelte fragment holds (an element's children, a block's body), which has no offsets of its own. */
const fragmentNodes = (value: unknown): Node[] => {
  const nodes =
    typeof value === "object" && value !== null
      ? (value as { nodes?: unknown }).nodes
      : undefined;
  return Array.isArray(nodes) ? nodes.filter(isNode) : [];
};

/** The keys of a node that hold no child: its parent, compiler metadata, positions. */
const NOT_CHILDREN = new Set(["parent", "metadata", "loc"]);

/** Each child node of `node`, in source order. */
export function childrenOf(node: Node): Node[] {
  const out: Node[] = [];
  for (const [key, value] of Object.entries(node)) {
    if (NOT_CHILDREN.has(key)) {
      continue;
    }
    if (Array.isArray(value)) {
      out.push(...value.filter(isNode));
    } else if (isNode(value)) {
      out.push(value);
    } else {
      out.push(...fragmentNodes(value));
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** The first node under `root` that `found` takes, depth first. */
export function findNode(
  root: Node,
  found: (node: Node) => boolean
): Node | null {
  if (found(root)) {
    return root;
  }
  for (const child of childrenOf(root)) {
    const hit = findNode(child, found);
    if (hit) {
      return hit;
    }
  }
  return null;
}

/** The offset of 1-based `line`, `column` in `text`. */
export function offsetAt(text: string, line: number, column: number): number {
  let at = 0;
  for (let n = 1; n < line; n += 1) {
    const next = text.indexOf("\n", at);
    if (next === -1) {
      return -1;
    }
    at = next + 1;
  }
  return at + column - 1;
}

/** The 1-based line of `offset` in `text`. */
export const lineAt = (text: string, offset: number): number =>
  text.slice(0, offset).split("\n").length;

/** A file Babel reads as a script: JavaScript or TypeScript, JSX or not. */
const SCRIPT_FILE = /\.[cm]?[jt]sx?$/u;
const TS_ONLY = /\.[cm]?ts$/u;

/** A script's program by Babel's parser, in ESTree's shape (as Svelte's compiler gives a script's). */
function scriptProgram(text: string, file: string): Node {
  const parsed = babelParse(text, {
    sourceType: "module",
    plugins: TS_ONLY.test(file)
      ? ["typescript", "decorators-legacy", "estree"]
      : ["typescript", "jsx", "decorators-legacy", "estree"],
    errorRecovery: false,
    sourceFilename: file,
  }) as unknown as { program: Node };
  return parsed.program;
}

const STYLE_BLOCK = /<style\b[^>]*>([\s\S]*?)<\/style\s*>/u;

/** A Svelte file's style block: where its content starts, and its text; null for none. */
const styleBlockOf = (text: string): Code["style"] => {
  const styled = text.match(STYLE_BLOCK);
  return styled?.index === undefined || styled[1] === undefined
    ? null
    : { start: styled.index + styled[0].indexOf(">") + 1, text: styled[1] };
};

const parsedFiles = new Map<string, { code: Code; mtime: number }>();
const propsCache = new WeakMap<Code, Map<string, string>>();

/** Drops cached parsed ASTs when a file changes on disk. */
export function forgetCode(file?: string): void {
  if (file) {
    parsedFiles.delete(file);
  } else {
    parsedFiles.clear();
  }
}

/** File `file` (absolute) read and parsed, reusing its cached AST while its mtime holds. */
export function readCodeCached(file: string, svelte: SvelteParse | null): Code {
  const mtime = statSync(file).mtimeMs;
  const cached = parsedFiles.get(file);
  if (cached?.mtime === mtime) {
    return cached.code;
  }
  const code = readCode(file, svelte);
  parsedFiles.set(file, { code, mtime });
  return code;
}

/** File `file` (absolute) read and parsed: Svelte by `svelte`, a script by Babel, anything else as text alone. */
function readCode(file: string, svelte: SvelteParse | null): Code {
  const text = readFileSync(file, "utf8");
  if (!file.endsWith(".svelte")) {
    return {
      file,
      text,
      fragment: null,
      programs: SCRIPT_FILE.test(file) ? [scriptProgram(text, file)] : [],
      style: null,
    };
  }
  if (!svelte) {
    throw new Error(
      `${file} is a Svelte file and the project's Svelte compiler isn't installed.`
    );
  }
  const root = svelte(text, { filename: file, modern: true });
  return {
    file,
    text,
    fragment: nodeAt(root, "fragment") ?? fragmentRoot(root),
    programs: ["module", "instance"].flatMap((key) => {
      const content = nodeAt(nodeAt(root, key), "content");
      return content ? [content] : [];
    }),
    style: styleBlockOf(text),
  };
}

/** A Svelte root's fragment, which has no offsets: a node standing for it over its nodes. */
const fragmentRoot = (root: Node): Node | null => {
  const nodes = fragmentNodes(root.fragment);
  return nodes.length > 0
    ? { type: "Fragment", start: 0, end: root.end, nodes }
    : null;
};

/* --- The element a stamp names ---------------------------------------- */

/** The tags a stamp can name: a Svelte element or a component's call, a JSX element. */
const TAGS = new Set([
  "RegularElement",
  "SvelteElement",
  "Component",
  "SvelteComponent",
  "JSXElement",
  "JSXOpeningElement",
]);
const ELEMENTS = new Set([
  "RegularElement",
  "SvelteElement",
  "JSXElement",
  "JSXOpeningElement",
]);

/** The tag whose node starts at `offset` of a file among `kinds`: a JSX element's opening tag stands for it. */
function tagAt(code: Code, offset: number, kinds: Set<string>): Node | null {
  const roots = code.fragment ? [code.fragment] : code.programs;
  for (const root of roots) {
    const hit = findNode(
      root,
      (node) => node.start === offset && kinds.has(node.type)
    );
    if (hit) {
      return hit.type === "JSXElement" ? nodeAt(hit, "openingElement") : hit;
    }
  }
  return null;
}

/** The element written at offset `at` of a Svelte template or a script's JSX: its tag's node. */
export const elementAt = (code: Code, at: number): Node | null =>
  tagAt(code, at, ELEMENTS);

/** The element whose tag starts at `offset` of a file, a component's call site among them. */
export const elementAtOffset = (code: Code, offset: number): Node | null =>
  tagAt(code, offset, TAGS);

/** A tag's attributes, Svelte's or JSX's. */
export const attributesOf = (element: Node): Node[] =>
  nodesAt(element, "attributes");

/** A tag's name as written. */
export const tagNameOf = (element: Node): string =>
  nameOf(element) ?? nameOf(nodeAt(element, "name")) ?? "";

/** An attribute's name (`class`, `className`, `style`), or a directive's (`class:active` is `active` of kind `ClassDirective`). */
export const attributeName = (attribute: Node): string =>
  nameOf(attribute) ?? nameOf(nodeAt(attribute, "name")) ?? "";

/* --- Tracing a class to its literals ---------------------------------- */

/** One place a class stands written. */
export interface Hit {
  /** The literal's classes. */
  classes: string[];
  /** The conditions over the branch it stands in, as written (`group.layout === "tiles"`). */
  conditions: string[];
  /** The key is a class directive (`class:name`). */
  directive: boolean;
  end: number;
  file: string;
  /** The literal holding it: its span, for finding it again and for its other classes. */
  literal: { end: number; start: number };
  /** The variant values a variants call picked to reach it (`variant: option`). */
  picks: string[];
  /** Reached through a component's prop, at its call site in another file. */
  prop: { file: string; offset: number } | null;
  /** Reached through a binding at the top of a file (`const OPTION = "…"`, read as `class={OPTION}`), the nearest one to the literal: its name, the file that declares it, and its initialiser's span. Every tag that reads the binding draws the literal. */
  shared: Shared | null;
  /** An object key that is its own name (`{ active }`): it can't be renamed. */
  shorthand: boolean;
  /** The class's own span. */
  start: number;
  /** Reached through a variants function: its name and the file that declares it. */
  variants: { file: string; name: string } | null;
}

/** A binding at the top of a file a class literal is shared through: its name, its file, its initialiser's span. */
export interface Shared {
  file: string;
  init: { end: number; start: number };
  name: string;
}

/** Where a trace could not follow the class: the expression as written, and where. */
export interface Stop {
  file: string;
  line: number;
  text: string;
}

/** Where tracing stands: the file it reads, the conditions over it, and how it got there. */
interface Path {
  /** The innermost component call site the element stands in, for its props: file and the tag's offset there. */
  call: { file: string; offset: number } | null;
  code: Code;
  conditions: string[];
  depth: number;
  /** The variant values of a variants call the path stands under (`variant: option`). */
  picks: string[];
  prop: Hit["prop"];
  shared: Hit["shared"];
  variants: Hit["variants"];
}

/** How deep a trace follows bindings, imports and props before it calls the class computed. Ours: past any helper chain a design system writes. */
const DEPTH = 12;

const WHITESPACE = /\s/u;
const SPACE_RUN = /\s+/gu;

/** Each class in `text` with its offset there, whitespace-separated. */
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

/** The node's text in its file. */
export const textOf = (code: Code, node: Node): string =>
  code.text.slice(node.start, node.end);

/** A literal's value as a string (`true` is "true"); null for anything else. */
const literalOf = (node: Node | null | undefined): string | null => {
  if (!(
    node &&
    ["Literal", "StringLiteral", "BooleanLiteral", "NumericLiteral"].includes(
      node.type
    )
  )) {
    return null;
  }
  const { value } = node;
  return value === null || value === undefined ? null : String(value);
};

/** An object literal's non-computed properties by key, string keys and identifier keys alike. */
export function propertiesOf(node: Node): Map<string, Node> {
  const out = new Map<string, Node>();
  for (const property of nodesAt(node, "properties")) {
    const key = nodeAt(property, "key");
    const value = nodeAt(property, "value");
    const name = key?.type === "Identifier" ? nameOf(key) : literalOf(key);
    if (
      property.type !== "SpreadElement" &&
      !property.computed &&
      typeof name === "string" &&
      value
    ) {
      out.set(name, value);
    }
  }
  return out;
}

/** The variant values a variants call names: a literal's value, null where it names one by anything else; none at all where it spreads its picks. */
function pickedOf(asked: Node | null): Map<string, string | null> {
  const out = new Map<string, string | null>();
  if (asked?.type !== "ObjectExpression") {
    return out;
  }
  if (
    nodesAt(asked, "properties").some((one) => one.type === "SpreadElement")
  ) {
    return out;
  }
  for (const [key, value] of propertiesOf(asked)) {
    if (key !== "class" && key !== "className") {
      out.set(key, literalOf(value));
    }
  }
  return out;
}

/** A rune's argument (`$derived(x)`, `$state(x)`) is its value; `$derived.by` is code. */
export function unwrapRune(node: Node): Node {
  if (node.type !== "CallExpression") {
    return node;
  }
  const name = nameOf(nodeAt(node, "callee"));
  const [first] = nodesAt(node, "arguments");
  return (name === "$derived" || name === "$state") && first ? first : node;
}

/** A call made by `tv()` or `cva()`: its maker's name; null for any other. */
export const variantsMaker = (node: Node | null): "tv" | "cva" | null => {
  if (node?.type !== "CallExpression") {
    return null;
  }
  const name = nameOf(nodeAt(node, "callee"));
  return name === "tv" || name === "cva" ? name : null;
};

/** The conditions under which a variants config's value applies: picked by the call, else by default, else (named by no literal) every value. */
const applies = (
  picked: Map<string, string | null>,
  defaulted: Map<string, string | null>,
  key: string,
  value: string | null
): boolean => {
  const chosen = picked.has(key) ? picked.get(key) : defaulted.get(key);
  return chosen === undefined || chosen === null || chosen === value;
};

/** The object literals of an array literal (a config's `compoundVariants`), each as its properties. */
const objectsIn = (list: Node | undefined): Map<string, Node>[] =>
  list?.type === "ArrayExpression"
    ? nodesAt(list, "elements")
        .filter((one) => one.type === "ObjectExpression")
        .map((one) => propertiesOf(one))
    : [];

/** Whether a compound's conditions (every key but `skipped`) are met by what is picked, else by default. */
const meets = (
  entries: Map<string, Node>,
  picked: Map<string, string | null>,
  defaulted: Map<string, string | null>,
  skipped: string[]
): boolean =>
  [...entries].every(
    ([key, value]) =>
      skipped.includes(key) || applies(picked, defaulted, key, literalOf(value))
  );

/** A Tracer follows class expressions to the literals that hold one class. */
export class Tracer {
  readonly hits: Hit[] = [];
  readonly stops: Stop[] = [];
  private readonly reader: Reader;
  private readonly token: string;

  constructor(reader: Reader, token: string) {
    this.reader = reader;
    this.token = token;
  }

  /** A stop: the expression the trace couldn't follow. */
  private stop(path: Path, node: Node): void {
    this.stops.push({
      file: path.code.file,
      line: lineAt(path.code.text, node.start),
      text: textOf(path.code, node).replace(SPACE_RUN, " ").slice(0, 120),
    });
  }

  /** The class in a run of literal text: `text` stands at `offset` of the file, `literal` holds it. */
  private inText(
    path: Path,
    text: string,
    offset: number,
    literal: { end: number; start: number }
  ): void {
    const classes = classesIn(text);
    for (const one of classes) {
      if (one.name === this.token) {
        this.hits.push({
          file: path.code.file,
          start: offset + one.at,
          end: offset + one.at + one.name.length,
          literal,
          classes: classes.map((each) => each.name),
          conditions: path.conditions,
          picks: path.picks,
          variants: path.variants,
          shared: path.shared,
          prop: path.prop,
          shorthand: false,
          directive: false,
        });
      }
    }
  }

  /** A Svelte attribute's value (true, one expression tag, or text and expression tags), or a JSX attribute's. */
  async attribute(path: Path, value: unknown): Promise<void> {
    const parts = Array.isArray(value) ? value : [value];
    for (const part of parts.filter(isNode)) {
      if (part.type === "Text") {
        this.inText(path, textOf(path.code, part), part.start, {
          start: part.start,
          end: part.end,
        });
        continue;
      }
      const wrapped =
        part.type === "ExpressionTag" || part.type === "JSXExpressionContainer"
          ? nodeAt(part, "expression")
          : part;
      if (wrapped) {
        await this.expression(path, wrapped);
      }
    }
  }

  /** The followers of each kind of expression a class list is written in (clsx's shapes: strings, arrays, objects). */
  private readonly kinds: Record<
    string,
    (path: Path, node: Node) => Promise<void> | void
  > = {
    Literal: (path, node) => this.literal(path, node),
    StringLiteral: (path, node) => this.literal(path, node),
    TemplateLiteral: (path, node) => this.template(path, node),
    ConditionalExpression: (path, node) => this.conditional(path, node),
    LogicalExpression: (path, node) => this.logical(path, node),
    ArrayExpression: (path, node) => this.array(path, node),
    ObjectExpression: (path, node) => this.object(path, node),
    TSAsExpression: (path, node) => this.inner(path, node),
    TSSatisfiesExpression: (path, node) => this.inner(path, node),
    TSNonNullExpression: (path, node) => this.inner(path, node),
    ParenthesizedExpression: (path, node) => this.inner(path, node),
    ChainExpression: (path, node) => this.inner(path, node),
    Identifier: (path, node) => this.identifier(path, node),
    CallExpression: (path, node) => this.call(path, node),
    MemberExpression: (path, node) => this.member(path, node),
  };

  /** An expression whose value is a class list. */
  async expression(path: Path, node: Node): Promise<void> {
    const follow = Object.hasOwn(this.kinds, node.type)
      ? this.kinds[node.type]
      : undefined;
    if (path.depth > DEPTH || !follow) {
      this.stop(path, node);
      return;
    }
    await follow({ ...path, depth: path.depth + 1 }, node);
  }

  /** A string literal: the text between its quotes (a class name holds no escape). */
  private literal(path: Path, node: Node): void {
    if (typeof node.value === "string") {
      this.inText(
        path,
        path.code.text.slice(node.start + 1, node.end - 1),
        node.start + 1,
        { start: node.start, end: node.end }
      );
    }
  }

  /** A template: each class wholly inside one of its runs of text (one touching an interpolation is built from parts), then its interpolations. */
  private async template(path: Path, node: Node): Promise<void> {
    for (const quasi of nodesAt(node, "quasis")) {
      const raw = textOf(path.code, quasi);
      const classes = classesIn(raw);
      for (const one of classes) {
        const touches =
          (one.at === 0 && quasi.start > node.start + 1) ||
          (one.at + one.name.length === raw.length && quasi.end < node.end - 1);
        if (one.name === this.token && !touches) {
          this.hits.push({
            file: path.code.file,
            start: quasi.start + one.at,
            end: quasi.start + one.at + one.name.length,
            literal: { start: node.start, end: node.end },
            classes: classes.map((each) => each.name),
            conditions: path.conditions,
            picks: path.picks,
            variants: path.variants,
            shared: path.shared,
            prop: path.prop,
            shorthand: false,
            directive: false,
          });
        }
      }
    }
    for (const one of nodesAt(node, "expressions")) {
      await this.expression(path, one);
    }
  }

  /** A ternary: each branch, under its test or the test's negation. */
  private async conditional(path: Path, node: Node): Promise<void> {
    const test = nodeAt(node, "test");
    const said = test ? textOf(path.code, test) : "";
    const consequent = nodeAt(node, "consequent");
    const alternate = nodeAt(node, "alternate");
    if (consequent) {
      await this.expression(
        { ...path, conditions: [...path.conditions, said] },
        consequent
      );
    }
    if (alternate) {
      await this.expression(
        { ...path, conditions: [...path.conditions, `!(${said})`] },
        alternate
      );
    }
  }

  /** `a && b`: b, while a holds; `a || b`, `a ?? b`: both. */
  private async logical(path: Path, node: Node): Promise<void> {
    const left = nodeAt(node, "left");
    const right = nodeAt(node, "right");
    if (!(left && right)) {
      return;
    }
    if (node.operator === "&&") {
      await this.expression(
        { ...path, conditions: [...path.conditions, textOf(path.code, left)] },
        right
      );
      return;
    }
    await this.expression(path, left);
    await this.expression(path, right);
  }

  /** An array: each entry, a spread's argument for a spread. */
  private async array(path: Path, node: Node): Promise<void> {
    for (const one of nodesAt(node, "elements")) {
      const entry =
        one.type === "SpreadElement" ? nodeAt(one, "argument") : one;
      if (entry) {
        await this.expression(path, entry);
      }
    }
  }

  /** An expression wrapped in another (`x as T`, `x!`, `(x)`): the inner one. */
  private async inner(path: Path, node: Node): Promise<void> {
    const inner = nodeAt(node, "expression");
    if (inner) {
      await this.expression(path, inner);
    }
  }

  /** An object of classes: each key a class, its value whether it applies. */
  private async object(path: Path, node: Node): Promise<void> {
    for (const property of nodesAt(node, "properties")) {
      if (property.type === "SpreadElement") {
        const argument = nodeAt(property, "argument");
        if (argument) {
          await this.expression(path, argument);
        }
        continue;
      }
      this.objectKey(path, property);
    }
  }

  /** One key of an object of classes. */
  private objectKey(path: Path, property: Node): void {
    const key = nodeAt(property, "key");
    const value = nodeAt(property, "value");
    if (!(key && value)) {
      return;
    }
    const inner = {
      ...path,
      conditions: [...path.conditions, textOf(path.code, value)],
    };
    if (property.computed) {
      this.stop(path, key);
    } else if (key.type === "Literal" || key.type === "StringLiteral") {
      this.inText(
        inner,
        path.code.text.slice(key.start + 1, key.end - 1),
        key.start + 1,
        { start: key.start, end: key.end }
      );
    } else if (key.type === "Identifier" && nameOf(key) === this.token) {
      this.hits.push({
        file: path.code.file,
        start: key.start,
        end: key.end,
        literal: { start: key.start, end: key.end },
        classes: [this.token],
        conditions: inner.conditions,
        picks: path.picks,
        variants: path.variants,
        shared: path.shared,
        prop: path.prop,
        shorthand: true,
        directive: false,
      });
    }
  }

  /** An identifier: its binding in its file followed (a `const`, a `$derived`, an import, a prop). */
  private async identifier(path: Path, node: Node): Promise<void> {
    const name = nameOf(node) ?? "";
    const bound = bindingOf(path.code, name);
    if (bound?.kind === "value") {
      await this.expression(
        { ...path, shared: sharedOf(path.code, name, bound.node) },
        unwrapRune(bound.node)
      );
      return;
    }
    if (bound?.kind === "import") {
      const target = await this.reader.resolve(bound.source, path.code.file);
      const code = target ? this.read(target) : null;
      const exported = code
        ? await resolveExport(this.reader, code, bound.imported)
        : null;
      if (exported) {
        await this.expression(
          {
            ...path,
            code: exported.code,
            shared: sharedOf(exported.code, exported.name, exported.node),
          },
          unwrapRune(exported.node)
        );
        return;
      }
      this.stop(path, node);
      return;
    }
    if (bound?.kind === "prop") {
      await this.prop(path, node, bound);
      return;
    }
    this.stop(path, node);
  }

  /** A prop: what its call site passes, else its default. */
  private async prop(
    path: Path,
    node: Node,
    bound: Extract<Binding, { kind: "prop" }>
  ): Promise<void> {
    const passed = this.passed(path, bound.key);
    if (passed) {
      await this.attribute(passed.path, passed.value);
    } else if (bound.fallback) {
      await this.expression(path, bound.fallback);
    } else if (!path.call) {
      this.stop(path, node);
    }
  }

  /** What the component call site passes for prop `key`: its attribute's value there, read in the caller's file. */
  private passed(
    path: Path,
    key: string
  ): { path: Path; value: unknown } | null {
    const { call } = path;
    const code = call ? this.read(call.file) : null;
    const tag = call && code ? elementAtOffset(code, call.offset) : null;
    const attribute = tag
      ? attributesOf(tag).find(
          (one) =>
            (one.type === "Attribute" || one.type === "JSXAttribute") &&
            attributeName(one) === key
        )
      : undefined;
    if (!(call && code && attribute)) {
      return null;
    }
    return {
      path: {
        ...path,
        code,
        call: null,
        prop: { file: call.file, offset: call.offset },
      },
      value: attribute.value,
    };
  }

  /** A call: a variants function's config, else its arguments (`cn`, `clsx`, `twMerge` pass their arguments on). */
  private async call(path: Path, node: Node): Promise<void> {
    const callee = nodeAt(node, "callee");
    const args = nodesAt(node, "arguments");
    const slot = callee ? slotOf(path.code, callee) : null;
    if (slot && (await this.slotCall(path, slot, args[0] ?? null))) {
      return;
    }
    if (callee?.type !== "Identifier") {
      this.stop(path, node);
      return;
    }
    const variants = await this.variantsCall(path, nameOf(callee) ?? "");
    if (variants) {
      await this.config(variants.path, variants.config, args[0] ?? null, path);
      return;
    }
    for (const one of args) {
      const entry =
        one.type === "SpreadElement" ? nodeAt(one, "argument") : one;
      if (entry) {
        await this.expression(path, entry);
      }
    }
  }

  /**
   * A slot function of a `tv()` recipe's instance called (`looks.root()`,
   * `root()` destructured from one): the slot's literals the instance's
   * picks and the slot call's own reach, and a class the slot call passes.
   * False where the instance is no slotted recipe's.
   */
  private async slotCall(
    path: Path,
    slot: { instance: Node; slot: string },
    asked: Node | null
  ): Promise<boolean> {
    const name = nameOf(nodeAt(slot.instance, "callee")) ?? "";
    const variants = await this.variantsCall(path, name);
    const [config] = variants ? nodesAt(variants.config, "arguments") : [];
    const fields =
      config?.type === "ObjectExpression" ? propertiesOf(config) : null;
    if (!(variants && fields?.has("slots"))) {
      return false;
    }
    const [made] = nodesAt(slot.instance, "arguments");
    const picked = new Map([...pickedOf(made ?? null), ...pickedOf(asked)]);
    const defaults = fields.get("defaultVariants");
    const defaulted = defaults ? pickedOf(defaults) : new Map();
    await this.slotConfig(variants.path, fields, slot.slot, picked, defaulted);
    const passed =
      asked?.type === "ObjectExpression" ? propertiesOf(asked) : null;
    const own = passed?.get("class") ?? passed?.get("className");
    if (own) {
      await this.expression(path, own);
    }
    return true;
  }

  /**
   * One slot's literals in a slotted `tv()` config: `slots[slot]` (and
   * `base` for the `base` slot); each picked variant value's class for the
   * slot (an object of slots, or a string, which is the `base` slot's);
   * each compound variant met (its `class` an object of slots or the base's
   * string); each compound slot met that names the slot.
   */
  private async slotConfig(
    path: Path,
    fields: Map<string, Node>,
    slot: string,
    picked: Map<string, string | null>,
    defaulted: Map<string, string | null>
  ): Promise<void> {
    const base = fields.get("base");
    if (base && slot === "base") {
      await this.expression(path, base);
    }
    await this.slotted(path, fields.get("slots"), slot);
    const variants = fields.get("variants");
    for (const [key, values] of variants?.type === "ObjectExpression"
      ? propertiesOf(variants)
      : []) {
      for (const [value, classes] of values.type === "ObjectExpression"
        ? propertiesOf(values)
        : []) {
        if (applies(picked, defaulted, key, value)) {
          await this.slotted(
            { ...path, picks: [...path.picks, `${key}: ${value}`] },
            classes,
            slot
          );
        }
      }
    }
    for (const entries of objectsIn(fields.get("compoundVariants"))) {
      if (meets(entries, picked, defaulted, ["class", "className"])) {
        await this.slotted(
          path,
          entries.get("class") ?? entries.get("className"),
          slot
        );
      }
    }
    await this.compoundSlots(
      path,
      fields.get("compoundSlots"),
      slot,
      picked,
      defaulted
    );
  }

  /** A slotted config's `compoundSlots`: each met that names the slot. */
  private async compoundSlots(
    path: Path,
    list: Node | undefined,
    slot: string,
    picked: Map<string, string | null>,
    defaulted: Map<string, string | null>
  ): Promise<void> {
    for (const entries of objectsIn(list)) {
      const named = entries.get("slots");
      const names =
        named?.type === "ArrayExpression"
          ? nodesAt(named, "elements").map((each) => literalOf(each))
          : [];
      const classes = entries.get("class") ?? entries.get("className");
      if (
        classes &&
        names.includes(slot) &&
        meets(entries, picked, defaulted, ["slots", "class", "className"])
      ) {
        await this.expression(path, classes);
      }
    }
  }

  /** A slotted config's class for `slot`: an object of slots' own key, or a string, which is the `base` slot's. */
  private async slotted(
    path: Path,
    classes: Node | undefined,
    slot: string
  ): Promise<void> {
    if (classes?.type === "ObjectExpression") {
      const own = propertiesOf(classes).get(slot);
      if (own) {
        await this.expression(path, own);
      }
    } else if (classes && slot === "base") {
      await this.expression(path, classes);
    }
  }

  /** The `tv()` or `cva()` call identifier `name` is bound to, in its own file; null when it is none. */
  private async variantsCall(
    path: Path,
    name: string
  ): Promise<{ config: Node; path: Path } | null> {
    const bound = bindingOf(path.code, name);
    let code: Code | null = path.code;
    let init: Node | null = bound?.kind === "value" ? bound.node : null;
    let exported = name;
    if (bound?.kind === "import") {
      const target = await this.reader.resolve(bound.source, path.code.file);
      const loaded = target ? this.read(target) : null;
      const resolved = loaded
        ? await resolveExport(this.reader, loaded, bound.imported)
        : null;
      code = resolved?.code ?? null;
      init = resolved?.node ?? null;
      exported = resolved?.name ?? bound.imported;
    }
    if (!(code && init && variantsMaker(init))) {
      return null;
    }
    return {
      config: init,
      path: {
        ...path,
        code,
        variants: { file: code.file, name: exported },
        shared: null,
      },
    };
  }

  /**
   * A variants config's literals the call picks: `tv({ base, variants,
   * compoundVariants, defaultVariants })` or `cva(base, { … })`, with the
   * variant values the call names (an argument it names by anything but a
   * literal picks every value), and a class the call passes itself.
   */
  private async config(
    path: Path,
    made: Node,
    asked: Node | null,
    caller: Path
  ): Promise<void> {
    const [first, second] = nodesAt(made, "arguments");
    const cva = variantsMaker(made) === "cva";
    const config = cva ? second : first;
    if (cva && first) {
      await this.expression(path, first);
    }
    const fields =
      config?.type === "ObjectExpression"
        ? propertiesOf(config)
        : new Map<string, Node>();
    const base = fields.get("base");
    if (base) {
      await this.expression(path, base);
    }
    const picked = pickedOf(asked);
    const defaults = fields.get("defaultVariants");
    const defaulted = defaults ? pickedOf(defaults) : new Map();
    await this.variantValues(path, fields.get("variants"), picked, defaulted);
    await this.compounds(
      path,
      fields.get("compoundVariants"),
      picked,
      defaulted
    );
    const passed =
      asked?.type === "ObjectExpression" ? propertiesOf(asked) : null;
    const own = passed?.get("class") ?? passed?.get("className");
    if (own) {
      await this.expression(caller, own);
    }
  }

  /** A config's `variants`: each value the call picks (or every value of a variant it names by no literal). */
  private async variantValues(
    path: Path,
    variants: Node | undefined,
    picked: Map<string, string | null>,
    defaulted: Map<string, string | null>
  ): Promise<void> {
    if (variants?.type !== "ObjectExpression") {
      return;
    }
    for (const [key, values] of propertiesOf(variants)) {
      if (values.type !== "ObjectExpression") {
        continue;
      }
      for (const [value, classes] of propertiesOf(values)) {
        if (applies(picked, defaulted, key, value)) {
          await this.expression(
            { ...path, picks: [...path.picks, `${key}: ${value}`] },
            classes
          );
        }
      }
    }
  }

  /** A config's `compoundVariants`: each whose conditions the call meets. */
  private async compounds(
    path: Path,
    compound: Node | undefined,
    picked: Map<string, string | null>,
    defaulted: Map<string, string | null>
  ): Promise<void> {
    for (const entries of objectsIn(compound)) {
      const classes = entries.get("class") ?? entries.get("className");
      if (
        classes &&
        meets(entries, picked, defaulted, ["class", "className"])
      ) {
        await this.expression(path, classes);
      }
    }
  }

  /** A member: an object's own property, when the object is a literal bound in reach. */
  private async member(path: Path, node: Node): Promise<void> {
    const object = nodeAt(node, "object");
    const property = nodeAt(node, "property");
    const key =
      !node.computed && property?.type === "Identifier"
        ? nameOf(property)
        : literalOf(property);
    const bound =
      object?.type === "Identifier"
        ? bindingOf(path.code, nameOf(object) ?? "")
        : null;
    const value = bound?.kind === "value" ? unwrapRune(bound.node) : null;
    const field =
      value?.type === "ObjectExpression" && typeof key === "string"
        ? propertiesOf(value).get(key)
        : undefined;
    if (field) {
      await this.expression(path, field);
      return;
    }
    this.stop(path, node);
  }

  private read(file: string): Code | null {
    try {
      return this.reader.read(file);
    } catch {
      return null;
    }
  }
}

/** A tracing path from an element in `code`, under component call site `call`. */
export const pathFrom = (code: Code, call: Path["call"]): Path => ({
  code,
  conditions: [],
  picks: [],
  variants: null,
  shared: null,
  prop: null,
  call,
  depth: 0,
});

/* --- Bindings at the top of a file ------------------------------------ */

/** What an identifier is bound to at the top of a file's scripts. */
export type Binding =
  | {
      /** Declared `const`: nothing assigns it again. */
      constant: boolean;
      /** Where its declarator starts. */
      declared: number;
      kind: "value";
      node: Node;
    }
  | { imported: string; kind: "import"; source: string }
  | { fallback: Node | null; key: string; kind: "prop" }
  /** A key destructured from a value (`const { root } = railVariants()`): the key and the value it is taken from. */
  | { key: string; kind: "member"; of: Node };

/** A statement as it declares: an export's declaration, else itself. */
const declared = (statement: Node): Node =>
  statement.type === "ExportNamedDeclaration"
    ? (nodeAt(statement, "declaration") ?? statement)
    : statement;

/** Each statement at the top of a file's scripts, as it declares. */
const topStatements = (code: Code): Node[] =>
  code.programs.flatMap((program) => nodesAt(program, "body").map(declared));

/** Each declarator at the top of a file's scripts. */
const topDeclarators = (code: Code): Node[] =>
  topStatements(code)
    .filter((one) => one.type === "VariableDeclaration")
    .flatMap((one) => nodesAt(one, "declarations"));

/** The binding a class literal is shared through: `name`, declared in `code` with initialiser `init`. */
const sharedOf = (code: Code, name: string, init: Node): Shared => ({
  file: code.file,
  name,
  init: { start: init.start, end: init.end },
});

/** The binding at the top of `code`'s scripts whose initialiser holds `offset`: the place every tag reading it draws from; null for a literal written anywhere else. */
export function sharedAt(code: Code, offset: number): Shared | null {
  for (const declarator of topDeclarators(code)) {
    const id = nodeAt(declarator, "id");
    const init = nodeAt(declarator, "init");
    const name = id?.type === "Identifier" ? nameOf(id) : null;
    if (name && init && init.start <= offset && offset < init.end) {
      return sharedOf(code, name, init);
    }
  }
  return null;
}

/** Whether an initialiser is Svelte's `$props()`. */
const isProps = (init: Node | null): boolean =>
  init?.type === "CallExpression" &&
  nameOf(nodeAt(init, "callee")) === "$props";

/** A prop of a `$props()` destructuring: its key, its local name, its default. */
interface PropBinding {
  fallback: Node | null;
  key: string;
  local: string;
}

/** The props a `$props()` destructuring declares, the rest spread under key `...`. */
const propBindings = (pattern: Node): PropBinding[] =>
  nodesAt(pattern, "properties").flatMap((property): PropBinding[] => {
    if (property.type === "RestElement") {
      return [
        {
          key: "...",
          local: nameOf(nodeAt(property, "argument")) ?? "",
          fallback: null,
        },
      ];
    }
    const key = nodeAt(property, "key");
    const value = nodeAt(property, "value");
    const assigned = value?.type === "AssignmentPattern";
    const local = assigned ? nodeAt(value, "left") : value;
    return [
      {
        key:
          key?.type === "Identifier"
            ? (nameOf(key) ?? "")
            : String(literalOf(key)),
        local: nameOf(local) ?? "",
        fallback: assigned ? nodeAt(value, "right") : null,
      },
    ];
  });

/** An import of `name` among a file's imports: what it imports from where. */
function importOf(code: Code, name: string): Binding | null {
  for (const statement of topStatements(code)) {
    if (statement.type !== "ImportDeclaration") {
      continue;
    }
    for (const specifier of nodesAt(statement, "specifiers")) {
      if (nameOf(nodeAt(specifier, "local")) === name) {
        const imported = nodeAt(specifier, "imported");
        return {
          kind: "import",
          imported:
            specifier.type === "ImportSpecifier"
              ? (nameOf(imported) ?? String(literalOf(imported)))
              : "default",
          source: String(nodeAt(statement, "source")?.value),
        };
      }
    }
  }
  return null;
}

/**
 * A slot function of a variants recipe's instance, as a call's callee
 * names it: `looks.root` (`const looks = railVariants({ look })`),
 * `railVariants({ look }).root`, or `root` destructured from an instance
 * (`const { root } = railVariants()`). The instance's call and the slot's
 * name; null for any other callee. Whether the instance's callee is a
 * recipe is the caller's to read.
 */
export function slotOf(
  code: Code,
  callee: Node
): { instance: Node; slot: string } | null {
  let object: Node | null = null;
  let slot: string | null = null;
  if (callee.type === "MemberExpression" && !callee.computed) {
    object = nodeAt(callee, "object");
    slot = nameOf(nodeAt(callee, "property"));
  } else if (callee.type === "Identifier") {
    const bound = bindingOf(code, nameOf(callee) ?? "");
    if (bound?.kind === "member") {
      object = bound.of;
      slot = bound.key;
    }
  }
  if (object?.type === "Identifier") {
    const bound = bindingOf(code, nameOf(object) ?? "");
    object = bound?.kind === "value" ? unwrapRune(bound.node) : null;
  }
  return object?.type === "CallExpression" &&
    nodeAt(object, "callee")?.type === "Identifier" &&
    slot
    ? { instance: object, slot }
    : null;
}

/** Identifier `name`'s binding at the top level of `code`'s scripts; null where it is bound elsewhere (a function's parameter, a block's `each`). */
export function bindingOf(code: Code, name: string): Binding | null {
  const imported = importOf(code, name);
  if (imported) {
    return imported;
  }
  for (const statement of topStatements(code)) {
    if (statement.type !== "VariableDeclaration") {
      continue;
    }
    const value = declaredValue(statement, name);
    if (value) {
      return value;
    }
    const prop = declaredProp(statement, name);
    if (prop) {
      return prop;
    }
  }
  return null;
}

/** Identifier `name` as declaration `statement` binds it to a value: its initialiser, and whether it is `const`. */
function declaredValue(statement: Node, name: string): Binding | null {
  for (const declarator of nodesAt(statement, "declarations")) {
    const id = nodeAt(declarator, "id");
    const init = nodeAt(declarator, "init");
    if (id?.type === "Identifier" && nameOf(id) === name && init) {
      return {
        kind: "value",
        node: init,
        constant: statement.kind === "const",
        declared: declarator.start,
      };
    }
  }
  return null;
}

/** Identifier `name` as declaration `statement` binds it to a prop of `$props()`. */
function declaredProp(statement: Node, name: string): Binding | null {
  for (const declarator of nodesAt(statement, "declarations")) {
    const id = nodeAt(declarator, "id");
    const init = nodeAt(declarator, "init");
    if (id?.type !== "ObjectPattern" || !init) {
      continue;
    }
    const prop = propBindings(id).find(
      (one) => one.local === name && one.key !== "..."
    );
    if (prop && isProps(init)) {
      return { kind: "prop", key: prop.key, fallback: prop.fallback };
    }
    if (prop) {
      return { kind: "member", key: prop.key, of: unwrapRune(init) };
    }
  }
  return null;
}

interface ResolvedExport {
  code: Code;
  name: string;
  node: Node;
}

async function resolveFromModule(
  reader: Reader,
  fromFile: string,
  specifier: string,
  name: string,
  seen: Set<string>
): Promise<ResolvedExport | null> {
  const target = await reader.resolve(specifier, fromFile);
  if (!target) {
    return null;
  }
  try {
    return await resolveExport(reader, reader.read(target), name, seen);
  } catch {
    return null;
  }
}

async function resolveExportSpecifier(
  reader: Reader,
  code: Code,
  statement: Node,
  specifier: Node,
  seen: Set<string>
): Promise<ResolvedExport | null> {
  const localNode = nodeAt(specifier, "local");
  const localName = nameOf(localNode) ?? literalOf(localNode) ?? "";
  const source = nodeAt(statement, "source");
  if (typeof source?.value === "string") {
    return await resolveFromModule(
      reader,
      code.file,
      source.value,
      localName,
      seen
    );
  }
  const bound = bindingOf(code, localName);
  if (bound?.kind === "value") {
    return { code, name: localName, node: bound.node };
  }
  if (bound?.kind === "import") {
    return await resolveFromModule(
      reader,
      code.file,
      bound.source,
      bound.imported,
      seen
    );
  }
  return null;
}

async function resolveNamedExport(
  reader: Reader,
  code: Code,
  statement: Node,
  name: string,
  seen: Set<string>
): Promise<ResolvedExport | null> {
  const declaration = nodeAt(statement, "declaration");
  const named = declaration
    ? nodesAt(declaration, "declarations").find(
        (one) => nameOf(nodeAt(one, "id")) === name
      )
    : undefined;
  if (named) {
    const init = nodeAt(named, "init");
    return init ? { code, name, node: init } : null;
  }
  const specifier = nodesAt(statement, "specifiers").find((one) => {
    const exported = nodeAt(one, "exported");
    return (nameOf(exported) ?? literalOf(exported)) === name;
  });
  return specifier
    ? await resolveExportSpecifier(reader, code, statement, specifier, seen)
    : null;
}

/** What module `code` exports as `name`, following re-exports (`export { x } from`, `export * from`) to its defining file. */
export async function resolveExport(
  reader: Reader,
  code: Code,
  name: string,
  seen = new Set<string>()
): Promise<ResolvedExport | null> {
  const key = `${code.file}\0${name}`;
  if (seen.has(key) || seen.size >= DEPTH) {
    return null;
  }
  seen.add(key);
  for (const statement of code.programs.flatMap((p) => nodesAt(p, "body"))) {
    if (statement.type === "ExportAllDeclaration") {
      const source = nodeAt(statement, "source");
      if (typeof source?.value !== "string") {
        continue;
      }
      const hit = await resolveFromModule(
        reader,
        code.file,
        source.value,
        name,
        seen
      );
      if (hit) {
        return hit;
      }
    } else if (statement.type === "ExportNamedDeclaration") {
      const hit = await resolveNamedExport(reader, code, statement, name, seen);
      if (hit) {
        return hit;
      }
    }
  }
  return null;
}

/** The props a Svelte component file takes, by key, from its `$props()` destructuring: each local name (`...` for the rest). */
export function propsOf(code: Code): Map<string, string> {
  const cached = propsCache.get(code);
  if (cached) {
    return cached;
  }
  const out = new Map<string, string>();
  for (const declarator of topDeclarators(code)) {
    const id = nodeAt(declarator, "id");
    if (id?.type === "ObjectPattern" && isProps(nodeAt(declarator, "init"))) {
      for (const prop of propBindings(id)) {
        out.set(prop.key, prop.local);
      }
    }
  }
  propsCache.set(code, out);
  return out;
}
