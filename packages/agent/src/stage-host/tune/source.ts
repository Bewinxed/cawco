/**
 * Where a class is written, read off the project's files with the
 * project's own parsers (click-to-tune-mechanics.md §3): a Svelte file with
 * its own `svelte/compiler` (`parse`, modern), a Vue file with its own
 * `vue/compiler-sfc` (./vue.ts), an Astro file with its own Astro's
 * compiler (./astro.ts), a script or JSX file with Babel's parser in its
 * ESTree shape, an HTML file or a server's template as the browser parses
 * the HTML it writes (preview html-places.ts). A Vue template and
 * an HTML file are read into the shape Svelte gives a template, and an
 * Astro one into JSX, so one walk reads all of them. From the stamped tag's class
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

import { statSync } from "node:fs";
import { parse as babelParse } from "@babel/parser";
import {
  HTML_FILE,
  type HtmlAttribute,
  type HtmlElement,
  htmlElements,
} from "@cawco/preview/html-places";
import { sourceText } from "./text";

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

/** A component file read whole by its framework's own compiler (./vue.ts, ./astro.ts). */
type ComponentRead = (file: string, text: string) => Code;

/** The project's own parsers for the files a trace reads; null where it has none. */
export interface Parsers {
  astro: ComponentRead | null;
  svelte: SvelteParse | null;
  vue: ComponentRead | null;
}

/** A file read once for a trace: its text and its syntax. */
export interface Code {
  /**
   * The attribute its tags take their class by: `class` in a Svelte, Vue
   * or Astro template, `className` in JSX.
   */
  classKey: "class" | "className";
  file: string;
  /** A Svelte or Vue template's root, in Svelte's shape; none for a script or an Astro file, whose template is JSX among its programs. */
  fragment: Node | null;
  /** Names the file reads that a framework gives it with no value the walk can read (Astro's `Astro`), each with why, and what a class read through it comes from, for the person. */
  opaque?: { name: string; said: string; why: string }[];
  /** Its scripts' programs (a Svelte file's module and instance scripts, a Vue file's scripts, an Astro file's frontmatter and its template as JSX; a script file's one). */
  programs: Node[];
  /** Its style blocks, in the order the file writes them: each one's content's offset and text, and whether the framework scopes it to the component. */
  styles: StyleBlock[];
  /** A Vue component's props its template reads by name, `$attrs` and `$props` among them (./vue.ts); none elsewhere. */
  templateProps?: TemplateProps;
  text: string;
}

/** A component's style block: its content's offset and text. */
export interface StyleBlock {
  scoped: boolean;
  start: number;
  text: string;
}

/** What a Vue template reads as its component's props: each declared prop by key (`fallback`, what it is where a use leaves it out, null for nothing), and the object names (`$attrs` less the declared ones, `$props`). */
export interface TemplateProps {
  declared: { fallback: Node | null; key: string }[];
  objects: { excluded: string[]; name: string }[];
}

/** What a component's tag in a Vue template gives it, each prop by the name its component declares it by: those written as text with it (`fixed`), and whether it may give any besides (`v-bind="x"`). */
export interface TagGives {
  fixed: Readonly<Record<string, string>>;
  names: readonly string[];
  open: boolean;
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

/**
 * A script's program by Babel's parser, in ESTree's shape (as Svelte's
 * compiler gives a script's); `at` where the script starts in its file (a
 * Vue file's `<script>` block), so every offset is the file's.
 */
export function scriptProgram(text: string, file: string, at = 0): Node {
  const parsed = babelParse(text, {
    sourceType: "module",
    plugins: TS_ONLY.test(file)
      ? ["typescript", "decorators-legacy", "estree"]
      : ["typescript", "jsx", "decorators-legacy", "estree"],
    errorRecovery: false,
    sourceFilename: file,
    startIndex: at,
  }) as unknown as { program: Node };
  return parsed.program;
}

const STYLE_BLOCK = /<style\b[^>]*>([\s\S]*?)<\/style\s*>/u;

/** A Svelte file's style block, scoped as Svelte scopes every one: where its content starts, and its text. */
const styleBlocksOf = (text: string): StyleBlock[] => {
  const styled = text.match(STYLE_BLOCK);
  return styled?.index === undefined || styled[1] === undefined
    ? []
    : [
        {
          start: styled.index + styled[0].indexOf(">") + 1,
          text: styled[1],
          scoped: true,
        },
      ];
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
export function readCodeCached(file: string, parsers: Parsers): Code {
  const mtime = statSync(file).mtimeMs;
  const cached = parsedFiles.get(file);
  if (cached?.mtime === mtime) {
    return cached.code;
  }
  const code = readCode(file, parsers);
  parsedFiles.set(file, { code, mtime });
  return code;
}

/**
 * An attribute's value as Svelte gives one: its text as one `Text`, or,
 * with a template's constructs in it, its text runs with a `TemplateTag`
 * for each construct between them (as Svelte puts an `ExpressionTag`).
 */
function valueNodes(value: NonNullable<HtmlAttribute["value"]>): Node[] {
  const text = (start: number, end: number): Node => ({
    type: "Text",
    start,
    end,
    data: value.text.slice(start - value.start, end - value.start),
    raw: value.text.slice(start - value.start, end - value.start),
  });
  const out: Node[] = [];
  let from = value.start;
  for (const one of value.templates) {
    const start = Math.max(one.start, value.start);
    const end = Math.min(one.end, value.end);
    if (start > from) {
      out.push(text(from, start));
    }
    out.push({ type: "TemplateTag", start, end });
    from = end;
  }
  if (from < value.end || out.length === 0) {
    out.push(text(from, value.end));
  }
  return out;
}

/**
 * An HTML file's elements (preview html-places.ts) in the shape Svelte's
 * compiler gives a template, which every read of a tag's attributes takes:
 * each element a `RegularElement` at its `<`, each attribute an `Attribute`
 * whose value is its text (inside its quotes, {@link valueNodes}), or
 * `true` for none; a template's construct among its attributes, and a
 * directive written as one, a `TemplateAttribute`, what it gives the
 * template's to say.
 */
function htmlFragment(text: string): Node {
  const nodeOf = (element: HtmlElement): Node => ({
    type: "RegularElement",
    name: element.tag,
    start: element.start,
    end: element.end,
    attributes: [
      ...element.attributes.map((one): Node =>
        one.templated
          ? { type: "TemplateAttribute", start: one.start, end: one.end }
          : {
              type: "Attribute",
              name: one.name,
              start: one.start,
              end: one.end,
              value: one.value ? valueNodes(one.value) : true,
            }
      ),
      ...element.templates.map((one): Node => ({
        type: "TemplateAttribute",
        ...one,
      })),
    ].sort((a, b) => a.start - b.start),
    fragment: { nodes: element.children.map(nodeOf) },
  });
  return {
    type: "Fragment",
    start: 0,
    end: text.length,
    nodes: htmlElements(text).map(nodeOf),
  };
}

/** File `file` (absolute) read and parsed ({@link codeOf}). */
const readCode = (file: string, parsers: Parsers): Code =>
  codeOf(file, sourceText(file), parsers);

/** Text `text` of file `file` (absolute) parsed: Svelte, Vue and Astro by the project's own compilers, a script by Babel, HTML and a server's template as the browser parses the HTML (preview html-places.ts), anything else as text alone. */
export function codeOf(file: string, text: string, parsers: Parsers): Code {
  if (HTML_FILE.test(file)) {
    return {
      file,
      text,
      classKey: "class",
      fragment: htmlFragment(text),
      programs: [],
      styles: [],
    };
  }
  if (file.endsWith(".vue")) {
    if (!parsers.vue) {
      throw new Error(
        `${file} is a Vue file and the project's Vue compiler (vue/compiler-sfc) isn't installed.`
      );
    }
    return parsers.vue(file, text);
  }
  if (file.endsWith(".astro")) {
    if (!parsers.astro) {
      throw new Error(
        `${file} is an Astro file and the project's Astro compiler (@astrojs/compiler-rs) isn't installed.`
      );
    }
    return parsers.astro(file, text);
  }
  if (!file.endsWith(".svelte")) {
    return {
      file,
      text,
      classKey: "className",
      fragment: null,
      programs: SCRIPT_FILE.test(file) ? [scriptProgram(text, file)] : [],
      styles: [],
    };
  }
  const { svelte } = parsers;
  if (!svelte) {
    throw new Error(
      `${file} is a Svelte file and the project's Svelte compiler isn't installed.`
    );
  }
  const root = svelte(text, { filename: file, modern: true });
  return {
    file,
    text,
    classKey: "class",
    fragment: nodeAt(root, "fragment") ?? fragmentRoot(root),
    programs: ["module", "instance"].flatMap((key) => {
      const content = nodeAt(nodeAt(root, key), "content");
      return content ? [content] : [];
    }),
    styles: styleBlocksOf(text),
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

/** Whether `node` is an element or a component's use, whole: a JSX one's opening tag alone isn't. */
export const isTag = (node: Node): boolean =>
  TAGS.has(node.type) && node.type !== "JSXOpeningElement";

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

/** Whether a `style:` directive sets its value as important (`style:color|important`). */
export const isImportantDirective = ({ modifiers }: Node): boolean =>
  Array.isArray(modifiers) && modifiers.includes("important");

/** An attribute's name (`class`, `className`, `style`), or a directive's (`class:active` is `active` of kind `ClassDirective`). */
export const attributeName = (attribute: Node): string =>
  nameOf(attribute) ?? nameOf(nodeAt(attribute, "name")) ?? "";

/* --- Tracing a class to its literals ---------------------------------- */

/** One place a class stands written. */
export interface Hit {
  /** Where it stands in an `@apply`'s list, its literal the `@apply`, up to its `;`: the span of the block that holds that. */
  applied?: { end: number; start: number };
  /** The literal's classes. */
  classes: string[];
  /** It applies under a condition: an element of its line may not have it. */
  conditional: boolean;
  /** The key is a class directive (`class:name`). */
  directive: boolean;
  end: number;
  /** A class object's key: its whole property, which goes with its last class. */
  entry?: { end: number; start: number };
  file: string;
  /** Those of them every element the literal applies on carries: no merge drops one for a class given with it. */
  lasting: string[];
  /** The literal holding it: its span, for finding it again and for its other classes. */
  literal: { end: number; start: number };
  /** Reached through a component's prop, at its call site in another file. */
  prop: { file: string; offset: number } | null;
  /** Reached through a binding at the top of a file (`const OPTION = "…"`, read as `class={OPTION}`), the nearest one to the literal: its name, the file that declares it, and its initialiser's span. Every tag that reads the binding draws the literal. */
  shared: Shared | null;
  /** The component whose own classes come once it is gone (setter/setters.ts `LiteralSpan.spares`). */
  spares: { component: string; empty: boolean } | null;
  /** The class's own span. */
  start: number;
  /** It stands in for a prop its use leaves out (setter/setters.ts `LiteralSpan.unpassed`). */
  unpassed: boolean;
  /** The conditions it applies under, as a person reads them (`size: small`; setter/setters.ts `LiteralSpan.choices`). */
  when: string[];
}

/** How deep an export is followed through re-exports before it is called unresolved. */
const DEPTH = 12;

/** A binding at the top of a file a class literal is shared through: its name, its file, its initialiser's span. */
export interface Shared {
  file: string;
  init: { end: number; start: number };
  name: string;
}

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

/** A rune's argument (`$derived(x)`, `$state(x)`) is its value; `$derived.by` is code. */
function unwrapRune(node: Node): Node {
  if (node.type !== "CallExpression") {
    return node;
  }
  const name = nameOf(nodeAt(node, "callee"));
  const [first] = nodesAt(node, "arguments");
  return (name === "$derived" || name === "$state") && first ? first : node;
}

/* --- Bindings at the top of a file ------------------------------------ */

/** What an identifier is bound to at the top of a file's scripts. */
type Binding =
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

/** Identifier `name`'s binding at the top level of `code`'s scripts; null where it is bound elsewhere (a function's parameter, a block's `each`). */
function bindingOf(code: Code, name: string): Binding | null {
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
