/**
 * A component's props as its own source declares them, for the design
 * map's card (design-map.ts): read by Babel's parser from the file's text,
 * so it answers in a workspace with nothing installed. The stage's docgen
 * (stage-host docgen.ts) reads them with the project's TypeScript checker
 * when a states file is drawn; this read follows only what the file itself
 * declares, and names what it could not follow.
 *
 * - Svelte 5: `let { a, b = 1 }: Props = $props()`, the type an interface or
 *   alias of the file; Svelte 4: `export let a: T = d`.
 * - Vue: `defineProps<T>()`, `withDefaults(defineProps<T>(), {…})`, a
 *   destructured `defineProps`, and the runtime object form.
 * - React, Preact, Solid: the component's first parameter, typed inline, by
 *   a local type, `FC<Props>` or `forwardRef<El, Props>`.
 */

import { parse } from "@babel/parser";
import {
  type PropKind,
  type PropMeta,
  TOKEN_TYPES,
  type TokenType,
} from "@cawco/core/stage";

interface Node {
  end?: number | null;
  leadingComments?: { type: string; value: string }[] | null;
  start?: number | null;
  type: string;
  [field: string]: unknown;
}

const isNode = (value: unknown): value is Node =>
  typeof value === "object" &&
  value !== null &&
  "type" in value &&
  typeof value.type === "string";

const child = (node: Node | null | undefined, field: string): Node | null => {
  const found = node?.[field];
  return isNode(found) ? found : null;
};
const children = (node: Node | null | undefined, field: string): Node[] => {
  const found = node?.[field];
  return Array.isArray(found) ? found.filter(isNode) : [];
};

/** Every node under `root`, depth first. */
function* walk(root: Node): Generator<Node> {
  yield root;
  for (const [field, value] of Object.entries(root)) {
    if (field === "leadingComments" || field === "trailingComments") {
      continue;
    }
    for (const one of Array.isArray(value) ? value : [value]) {
      if (isNode(one)) {
        yield* walk(one);
      }
    }
  }
}

const SCRIPT_BLOCK = /<script\b([^>]*)>([\s\S]*?)<\/script>/gu;
const MODULE_SCRIPT = /\bmodule\b|context\s*=\s*["']module["']/u;
const SINGLE_FILE = /\.(?:svelte|vue)$/u;
const JSX_FILE = /\.[jt]sx$/u;
/** Types a framework's content goes by: a slot, never an arg (docgen.ts's). */
const SLOT_TYPE = /^(?:Snippet|ReactNode|ReactElement|JSX\.Element|VNode)\b/u;
const ARRAY_TYPE = /^(?:Readonly)?Array$/u;
const WHITESPACE = /\s+/gu;
const STARS = /^\s*\*+\s?/u;
const NUMERIC = /^-?\d+(?:\.\d+)?$/u;
const CAPITALISED = /^[A-Z]/u;

/** One parsed script with its text, which a node's `start`/`end` index. */
interface Script {
  body: Node;
  text: string;
}

const scriptsOf = (file: string, text: string): Script[] => {
  const blocks = SINGLE_FILE.test(file)
    ? [...text.matchAll(SCRIPT_BLOCK)]
        .map((one) => ({ attrs: one[1] ?? "", code: one[2] ?? "" }))
        // The instance (or setup) script first: its `$props()` and `defineProps` are the component's.
        .sort(
          (a, b) =>
            Number(MODULE_SCRIPT.test(a.attrs)) -
            Number(MODULE_SCRIPT.test(b.attrs))
        )
        .map((one) => one.code)
    : [text];
  return blocks.flatMap((code) => {
    try {
      const body = parse(code, {
        sourceType: "module",
        plugins: JSX_FILE.test(file) ? ["typescript", "jsx"] : ["typescript"],
        errorRecovery: true,
      }).program as unknown;
      return isNode(body) ? [{ body, text: code }] : [];
    } catch {
      return [];
    }
  });
};

const textOf = (script: Script, node: Node | null): string =>
  node ? script.text.slice(node.start ?? 0, node.end ?? 0) : "";
const oneLine = (text: string): string => text.replace(WHITESPACE, " ").trim();

/** A member's JSDoc, its leading block comment without its stars, tags left out. */
const docOf = (node: Node): string | null => {
  const block = node.leadingComments
    ?.filter((one) => one.type === "CommentBlock" && one.value.startsWith("*"))
    .at(-1);
  if (!block) {
    return null;
  }
  const text = block.value
    .split("\n")
    .map((line) => line.replace(STARS, "").trim())
    .filter((line) => line && !line.startsWith("@"))
    .join(" ");
  return text || null;
};

const keyName = (node: Node | null): string | null => {
  if (node?.type === "Identifier") {
    return String(node.name);
  }
  return node?.type === "StringLiteral" ? String(node.value) : null;
};

/** A declared prop before it is said: its type node (or its kind, read off a variants table), optional mark and description. */
interface Member {
  description: string | null;
  fixed?: Kind & { raw: string };
  optional: boolean;
  script: Script;
  type: Node | null;
}

/**
 * What the file declares that a props type reads: each type by name (an
 * interface whole, an alias by what it stands for), and each variants
 * table (`tv({ variants })`, `cva(base, { variants })`) by its binding,
 * each variant's values as its keys write them, which `VariantProps<typeof
 * table>` takes.
 */
interface Declared {
  types: Map<string, { node: Node; script: Script }>;
  variants: Map<string, Map<string, string[]>>;
}

/** A variants table's variants: the `variants` object of any object argument of the call. */
const variantsOf = (call: Node): Map<string, string[]> | null => {
  for (const argument of children(call, "arguments")) {
    const variants = children(argument, "properties").find(
      (property) => keyName(child(property, "key")) === "variants"
    );
    const table = child(variants, "value");
    if (table?.type === "ObjectExpression") {
      return new Map(
        children(table, "properties").flatMap((variant) => {
          const name = keyName(child(variant, "key"));
          const values = children(child(variant, "value"), "properties")
            .map((value) => {
              const key = child(value, "key");
              return key?.type === "NumericLiteral"
                ? String(key.value)
                : keyName(key);
            })
            .filter((value): value is string => value !== null);
          return name ? [[name, values] as [string, string[]]] : [];
        })
      );
    }
  }
  return null;
};

/** One node's declaration, when it is a type or a variants table, kept in `declared`. */
function declare(declared: Declared, node: Node, script: Script): void {
  const name = keyName(child(node, "id"));
  const init = unwrapped(child(node, "init"));
  const target = child(node, "typeAnnotation");
  if (!name) {
    return;
  }
  if (node.type === "TSInterfaceDeclaration") {
    declared.types.set(name, { node, script });
  } else if (node.type === "TSTypeAliasDeclaration" && target) {
    declared.types.set(name, { node: target, script });
  } else if (
    node.type === "VariableDeclarator" &&
    init?.type === "CallExpression"
  ) {
    const table = variantsOf(init);
    if (table) {
      declared.variants.set(name, table);
    }
  }
}

const declaredIn = (scripts: Script[]): Declared => {
  const declared: Declared = { types: new Map(), variants: new Map() };
  for (const script of scripts) {
    for (const node of walk(script.body)) {
      declare(declared, node, script);
    }
  }
  return declared;
};

/** A variant's values as a prop's kind: a boolean where they are `true` and `false`, else an enum of them. */
const variantKind = (values: string[]): Required<Pick<Kind, "raw">> & Kind =>
  values.length > 0 && values.every((one) => one === "true" || one === "false")
    ? { kind: "boolean", raw: "boolean" }
    : {
        kind: "enum",
        options: values.map((one) => (NUMERIC.test(one) ? Number(one) : one)),
        raw: values.map((one) => JSON.stringify(one)).join(" | "),
      };

/** The variants table `VariantProps<typeof table>` names, when the file declares it. */
const variantTable = (
  node: Node | null,
  declared: Declared
): Map<string, string[]> | undefined => {
  const typeName = keyName(child(node, "typeName"));
  const [query] = children(
    child(node, "typeParameters") ?? child(node, "typeArguments"),
    "params"
  );
  const table = keyName(child(query, "exprName"));
  return typeName === "VariantProps" && query?.type === "TSTypeQuery" && table
    ? declared.variants.get(table)
    : undefined;
};

/** What a type's members read into: each prop by name, and the parts declared past this file, as written. */
interface Read {
  members: Map<string, Member>;
  outside: string[];
}

const UTILITY = new Set(["Omit", "Pick", "Partial", "Required"]);

/** Literal keys of `"a" | "b"`. */
const literalKeys = (node: Node | null): string[] => {
  if (node?.type === "TSUnionType") {
    return children(node, "types").flatMap(literalKeys);
  }
  const literal = child(node, "literal");
  return node?.type === "TSLiteralType" && literal?.type === "StringLiteral"
    ? [String(literal.value)]
    : [];
};

function readMembers(
  node: Node | null,
  script: Script,
  declared: Declared,
  read: Read,
  seen: Set<string>
): void {
  if (!node) {
    return;
  }
  switch (node.type) {
    case "TSParenthesizedType":
      readMembers(child(node, "typeAnnotation"), script, declared, read, seen);
      return;
    case "TSIntersectionType":
      for (const one of children(node, "types")) {
        readMembers(one, script, declared, read, seen);
      }
      return;
    case "TSTypeLiteral":
    case "TSInterfaceBody":
      for (const member of children(
        node,
        node.type === "TSTypeLiteral" ? "members" : "body"
      )) {
        const name = keyName(child(member, "key"));
        if (member.type === "TSPropertySignature" && name) {
          read.members.set(name, {
            type: child(child(member, "typeAnnotation"), "typeAnnotation"),
            optional: member.optional === true,
            description: docOf(member),
            script,
          });
        } else if (member.type === "TSMethodSignature" && name) {
          read.members.set(name, {
            type: member,
            optional: member.optional === true,
            description: docOf(member),
            script,
          });
        }
      }
      return;
    case "TSInterfaceDeclaration":
      for (const heritage of children(node, "extends")) {
        readNamed(heritage, "expression", script, declared, read, seen);
      }
      readMembers(child(node, "body"), script, declared, read, seen);
      return;
    case "TSTypeReference":
      readNamed(node, "typeName", script, declared, read, seen);
      return;
    default:
      read.outside.push(oneLine(textOf(script, node)));
  }
}

/** `Omit`, `Pick`, `Partial` or `Required` over the members `inner` read, into `read`. */
function applyUtility(
  utility: string,
  keys: string[],
  inner: Read,
  read: Read
): void {
  const optional: Record<string, boolean | undefined> = {
    Partial: true,
    Required: false,
  };
  for (const [key, member] of inner.members) {
    const kept =
      (utility !== "Omit" || !keys.includes(key)) &&
      (utility !== "Pick" || keys.includes(key));
    if (kept) {
      read.members.set(key, {
        ...member,
        optional: optional[utility] ?? member.optional,
      });
    }
  }
  read.outside.push(...inner.outside);
}

/** A named type (a reference, an interface's `extends`): the file's own declaration read, a utility over one applied, anything else named as past this file. */
function readNamed(
  node: Node,
  field: string,
  script: Script,
  declared: Declared,
  read: Read,
  seen: Set<string>
): void {
  const name = keyName(child(node, field));
  const params = children(
    child(node, "typeParameters") ?? child(node, "typeArguments"),
    "params"
  );
  const own = name ? declared.types.get(name) : undefined;
  const table = variantTable(node, declared);
  if (table) {
    for (const [variant, values] of table) {
      read.members.set(variant, {
        type: null,
        fixed: variantKind(values),
        optional: true,
        description: null,
        script,
      });
    }
    return;
  }
  if (name && own && !seen.has(name)) {
    readMembers(own.node, own.script, declared, read, new Set([...seen, name]));
    return;
  }
  const [over, keys] = params;
  if (name && UTILITY.has(name) && over) {
    const inner: Read = { members: new Map(), outside: [] };
    readMembers(over, script, declared, inner, seen);
    applyUtility(name, literalKeys(keys ?? null), inner, read);
    return;
  }
  read.outside.push(oneLine(textOf(script, node)));
}

const NULLISH = new Set([
  "TSUndefinedKeyword",
  "TSNullKeyword",
  "TSVoidKeyword",
]);

/** A literal type's value: a string's or a number's; undefined for any other. */
const literalValue = (node: Node): string | number | undefined => {
  const literal = child(node, "literal");
  if (node.type !== "TSLiteralType" || !literal) {
    return;
  }
  if (literal.type === "StringLiteral") {
    return String(literal.value);
  }
  return literal.type === "NumericLiteral" ? Number(literal.value) : undefined;
};

/** A prop's kind, an enum's options, and (read off a variants table) its type as written. */
interface Kind {
  kind: PropKind;
  options?: (string | number)[];
  raw?: string;
}

/** What kind of arg a prop's type takes, and an enum's options, as docgen.ts's kinds say it. */
function kindOf(
  node: Node | null,
  declared: Declared,
  seen: Set<string> = new Set()
): Kind {
  if (!node) {
    return { kind: "other" };
  }
  const members = (
    node.type === "TSUnionType" ? children(node, "types") : [node]
  ).filter((one) => !NULLISH.has(one.type));
  const [only] = members;
  if (members.length === 1 && only && only !== node) {
    return kindOf(only, declared, seen);
  }
  const values = members.map(literalValue);
  if (
    members.length > 0 &&
    values.every((one) => one !== undefined) &&
    members.every((one) => one.type === "TSLiteralType")
  ) {
    return { kind: "enum", options: values.filter((one) => one !== undefined) };
  }
  if (
    members.length > 1 &&
    members.every(
      (one) =>
        one.type === "TSBooleanKeyword" ||
        (one.type === "TSLiteralType" &&
          child(one, "literal")?.type === "BooleanLiteral")
    )
  ) {
    return { kind: "boolean" };
  }
  if (members.length > 1) {
    const kinds = members.map((one) => kindOf(one, declared, seen).kind);
    const slot = kinds.find((kind) => kind === "slot" || kind === "function");
    return { kind: slot ?? "other" };
  }
  switch (node.type) {
    case "TSStringKeyword":
    case "TSTemplateLiteralType":
      return { kind: "string" };
    case "TSNumberKeyword":
      return { kind: "number" };
    case "TSBooleanKeyword":
      return { kind: "boolean" };
    case "TSFunctionType":
    case "TSMethodSignature":
      return { kind: "function" };
    case "TSArrayType":
    case "TSTupleType":
      return { kind: "array" };
    case "TSTypeLiteral":
      return { kind: "object" };
    case "TSParenthesizedType":
      return kindOf(child(node, "typeAnnotation"), declared, seen);
    case "TSIndexedAccessType":
      return indexedKind(node, declared);
    case "TSTypeReference":
      return referenceKind(node, declared, seen);
    default:
      return { kind: "other" };
  }
}

/** `VariantProps<typeof table>["size"]`: the table's variant. */
function indexedKind(node: Node, declared: Declared): Kind {
  const table = variantTable(child(node, "objectType"), declared);
  const [index] = literalKeys(child(node, "indexType"));
  const values = index ? table?.get(index) : undefined;
  return values ? variantKind(values) : { kind: "other" };
}

/** A type's name as written: `Snippet`, `JSX.Element`. */
const typeNameOf = (node: Node | null): string =>
  node?.type === "TSQualifiedName"
    ? `${typeNameOf(child(node, "left"))}.${keyName(child(node, "right"))}`
    : (keyName(node) ?? "");

/** A named type's kind: a slot, a token type, an array, or the file's own alias followed. */
function referenceKind(
  node: Node,
  declared: Declared,
  seen: Set<string>
): Kind {
  const name = typeNameOf(child(node, "typeName"));
  const bare = name.split(".").at(-1) ?? name;
  if (SLOT_TYPE.test(name)) {
    return { kind: "slot" };
  }
  if (bare in TOKEN_TYPES) {
    return { kind: TOKEN_TYPES[bare as TokenType] };
  }
  if (ARRAY_TYPE.test(name)) {
    return { kind: "array" };
  }
  const own = declared.types.get(name);
  if (own && !seen.has(name) && own.node.type !== "TSInterfaceDeclaration") {
    return kindOf(own.node, declared, new Set([...seen, name]));
  }
  return { kind: own ? "object" : "other" };
}

/** The props `pattern` (an object pattern) destructures: each name with its default as written; the rest's name when it has one. */
const destructured = (
  pattern: Node | null,
  script: Script
): { defaults: Map<string, string | null>; rest: boolean } => {
  const defaults = new Map<string, string | null>();
  let rest = false;
  if (pattern?.type !== "ObjectPattern") {
    return { defaults, rest };
  }
  for (const property of children(pattern, "properties")) {
    if (property.type === "RestElement") {
      rest = true;
      continue;
    }
    const name = keyName(child(property, "key"));
    const value = child(property, "value");
    if (name) {
      defaults.set(
        name,
        value?.type === "AssignmentPattern"
          ? oneLine(textOf(script, child(value, "right")))
          : null
      );
    }
  }
  return { defaults, rest };
};

/** An object literal's entries as written, by key: `withDefaults`'s defaults. */
const objectEntries = (
  node: Node | null,
  script: Script
): Map<string, string> =>
  new Map(
    children(node, "properties").flatMap((property) => {
      const name = keyName(child(property, "key"));
      const value = child(property, "value");
      return name && value
        ? [[name, oneLine(textOf(script, value))] as [string, string]]
        : [];
    })
  );

/** What the component's declaration found: its props type (or its members, read straight off it), its destructuring's defaults, and defaults set apart from it. */
interface Declaration {
  defaults: Map<string, string | null>;
  /** Svelte 4's `export let`s, Vue's runtime `defineProps({…})`: members with no type to read them from. */
  members?: Map<string, Member>;
  script: Script;
  type: Node | null;
}

const unwrapped = (node: Node | null): Node | null =>
  node &&
  (node.type === "TSAsExpression" || node.type === "TSSatisfiesExpression")
    ? unwrapped(child(node, "expression"))
    : node;

const calleeName = (node: Node | null): string | null =>
  node?.type === "CallExpression" ? keyName(child(node, "callee")) : null;

const typeArgument = (node: Node | null, at = 0): Node | null =>
  children(
    child(node, "typeParameters") ?? child(node, "typeArguments"),
    "params"
  )[at] ?? null;

const annotation = (node: Node | null): Node | null =>
  child(child(node, "typeAnnotation"), "typeAnnotation");

/** Svelte 5's `$props()` declarator, or Svelte 4's `export let`s. */
function svelteDeclaration(scripts: Script[]): Declaration | null {
  for (const script of scripts) {
    for (const node of walk(script.body)) {
      const init = unwrapped(child(node, "init"));
      if (node.type === "VariableDeclarator" && calleeName(init) === "$props") {
        const id = child(node, "id");
        return {
          script,
          type: annotation(id) ?? typeArgument(init),
          defaults: destructured(id, script).defaults,
        };
      }
    }
  }
  return svelte4Declaration(scripts);
}

/** An untyped `export let`'s kind by its initialiser's literal. */
const LITERAL_KIND: Record<string, PropKind> = {
  StringLiteral: "string",
  NumericLiteral: "number",
  BooleanLiteral: "boolean",
  ArrayExpression: "array",
  ObjectExpression: "object",
};

/** A statement's `export let` declarators: Svelte 4's props. */
const exportedLets = (statement: Node): Node[] => {
  const declaration = child(statement, "declaration");
  return statement.type === "ExportNamedDeclaration" &&
    declaration?.type === "VariableDeclaration" &&
    declaration.kind === "let"
    ? children(declaration, "declarations")
    : [];
};

/** One `export let` as a prop: its member and its default as written. */
const letProp = (
  declarator: Node,
  statement: Node,
  script: Script
): { fallback: string | null; member: Member; name: string } | null => {
  const id = child(declarator, "id");
  const name = keyName(id);
  const init = child(declarator, "init");
  const type = annotation(id);
  const literal = type ? undefined : LITERAL_KIND[init?.type ?? ""];
  return name
    ? {
        name,
        fallback: init ? oneLine(textOf(script, init)) : null,
        member: {
          type,
          ...(literal ? { fixed: { kind: literal, raw: literal } } : {}),
          optional: init !== null,
          description: docOf(statement),
          script,
        },
      }
    : null;
};

/** Svelte 4's `export let`s: each typed by its annotation (or its initialiser's literal), its initialiser its default. */
function svelte4Declaration(scripts: Script[]): Declaration | null {
  const members = new Map<string, Member>();
  const defaults = new Map<string, string | null>();
  for (const script of scripts) {
    for (const statement of children(script.body, "body")) {
      for (const declarator of exportedLets(statement)) {
        const prop = letProp(declarator, statement, script);
        if (prop) {
          members.set(prop.name, prop.member);
          defaults.set(prop.name, prop.fallback);
        }
      }
    }
  }
  const [first] = scripts;
  return members.size > 0 && first
    ? { script: first, type: null, defaults, members }
    : null;
}

/** The defaults `defineProps` call `call` is given: `withDefaults`' object over it, and a destructuring of it. */
function vueDefaults(script: Script, call: Node): Map<string, string | null> {
  const defaults = new Map<string, string | null>();
  for (const outer of walk(script.body)) {
    const [first, second] = children(outer, "arguments");
    const given =
      calleeName(outer) === "withDefaults" && first === call
        ? objectEntries(second ?? null, script)
        : [];
    for (const [name, value] of given) {
      defaults.set(name, value);
    }
    const bound =
      outer.type === "VariableDeclarator" && child(outer, "init") === call
        ? destructured(child(outer, "id"), script).defaults
        : [];
    for (const [name, value] of bound) {
      defaults.set(name, value ?? defaults.get(name) ?? null);
    }
  }
  return defaults;
}

/** Vue's `defineProps`, with `withDefaults`' defaults and a destructuring's. */
function vueDeclaration(scripts: Script[]): Declaration | null {
  for (const script of scripts) {
    for (const node of walk(script.body)) {
      if (calleeName(node) !== "defineProps") {
        continue;
      }
      const defaults = vueDefaults(script, node);
      const [runtime] = children(node, "arguments");
      return {
        script,
        type: typeArgument(node),
        defaults,
        ...(runtime?.type === "ObjectExpression"
          ? { members: runtimeMembers(runtime, script, defaults) }
          : {}),
      };
    }
  }
  return null;
}

const FUNCTION = new Set([
  "FunctionDeclaration",
  "FunctionExpression",
  "ArrowFunctionExpression",
]);

/** A function that may be a React component: its node, its name, and the props type its binding gives it. */
interface Candidate {
  fn: Node;
  name: string;
  script: Script;
  type: Node | null;
}

/** `node` as a candidate: a named function, or a binding to a function, one wrapped included (`forwardRef(…)`, `memo(…)`, `memo(forwardRef(…))`). */
function candidateOf(node: Node, script: Script): Candidate | null {
  const id = child(node, "id");
  const name = keyName(id);
  if (!name) {
    return null;
  }
  if (node.type === "FunctionDeclaration") {
    return { fn: node, name, script, type: null };
  }
  if (node.type !== "VariableDeclarator") {
    return null;
  }
  let at = unwrapped(child(node, "init"));
  let forwarded: Node | null = null;
  while (at?.type === "CallExpression") {
    if (calleeName(at)?.endsWith("forwardRef")) {
      forwarded = typeArgument(at, 1);
    }
    at = unwrapped(children(at, "arguments")[0] ?? null);
  }
  return at && FUNCTION.has(at.type)
    ? { fn: at, name, script, type: forwarded ?? typeArgument(annotation(id)) }
    : null;
}

/** A React component's first parameter, and its type: inline, `FC<Props>` on its binding, or `forwardRef<El, Props>`. */
function reactDeclaration(scripts: Script[], name: string): Declaration | null {
  const candidates: Candidate[] = [];
  for (const script of scripts) {
    for (const node of walk(script.body)) {
      const one = candidateOf(node, script);
      if (one) {
        candidates.push(one);
      }
    }
  }
  const found =
    candidates.find((one) => one.name === name) ??
    candidates.find((one) => CAPITALISED.test(one.name));
  if (!found) {
    return null;
  }
  const [param = null] = children(found.fn, "params");
  const pattern =
    param?.type === "AssignmentPattern" ? child(param, "left") : param;
  return {
    script: found.script,
    type: annotation(pattern) ?? found.type,
    defaults: destructured(pattern, found.script).defaults,
  };
}

/** A Vue runtime prop's constructor as its kind. */
const RUNTIME_KINDS: Record<string, PropKind> = {
  String: "string",
  Number: "number",
  Boolean: "boolean",
  Function: "function",
  Array: "array",
  Object: "object",
};

/** Vue's runtime props object read into members: `{ a: String, b: { type: Number, required: true, default: 1 } }`. */
function runtimeMembers(
  runtime: Node,
  script: Script,
  defaults: Map<string, string | null>
): Map<string, Member> {
  const members = new Map<string, Member>();
  for (const property of children(runtime, "properties")) {
    const name = keyName(child(property, "key"));
    const value = child(property, "value");
    if (!(name && value)) {
      continue;
    }
    const options =
      value.type === "ObjectExpression" ? objectEntries(value, script) : null;
    const made = options?.get("type") ?? textOf(script, value);
    if (options?.has("default")) {
      defaults.set(name, options.get("default") ?? null);
    }
    members.set(name, {
      type: null,
      fixed: { kind: RUNTIME_KINDS[made] ?? "other", raw: made },
      optional: options?.get("required") !== "true",
      description: docOf(property),
      script,
    });
  }
  return members;
}

/** The component's props declaration, by its framework. */
const declarationOf = (
  file: string,
  scripts: Script[],
  name: string
): Declaration | null => {
  if (file.endsWith(".svelte")) {
    return svelteDeclaration(scripts);
  }
  return file.endsWith(".vue")
    ? vueDeclaration(scripts)
    : reactDeclaration(scripts, name);
};

/** Component `file`'s props as its source declares them, with what the read could not follow. */
export function sourceProps(
  file: string,
  text: string,
  name: string
): { note: string | null; props: PropMeta[] } {
  const scripts = scriptsOf(file, text);
  const declared = declaredIn(scripts);
  const declaration = declarationOf(file, scripts, name);
  if (!declaration) {
    return { props: [], note: "Its source declares no props." };
  }
  const read: Read = {
    members: new Map(declaration.members),
    outside: [],
  };
  readMembers(declaration.type, declaration.script, declared, read, new Set());
  // A destructured name its type doesn't declare (the type is past this file, or there is none).
  for (const destructuredName of declaration.defaults.keys()) {
    if (!read.members.has(destructuredName)) {
      read.members.set(destructuredName, {
        type: null,
        optional: true,
        description: null,
        script: declaration.script,
      });
    }
  }
  const props = [...read.members].map(([prop, member]): PropMeta => {
    const fallback = declaration.defaults.get(prop) ?? null;
    const { kind, options } =
      member.fixed ??
      (member.type?.type === "TSMethodSignature"
        ? { kind: "function" as const }
        : kindOf(member.type, declared));
    const written = member.type
      ? oneLine(textOf(member.script, member.type))
      : "";
    return {
      name: prop,
      // Untyped where the file declares nothing for it: a name its destructuring alone gives.
      type: { name: kind, raw: member.fixed?.raw ?? written },
      required: !member.optional && fallback === null,
      defaultValue: fallback,
      description: member.description,
      ...(options ? { options } : {}),
    };
  });
  return {
    props,
    note:
      read.outside.length > 0
        ? `Also takes ${read.outside.join(", ")}, declared past this file.`
        : null,
  };
}
