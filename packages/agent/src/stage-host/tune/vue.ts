/**
 * A Vue single-file component as Tune reads it (Tune plan v3 §3.4, §4.1's
 * Vue row): the project's own compiler-sfc parses it (../vue-sfc.ts), and
 * its template is read into the shape a Svelte template has, so the setter
 * core's one walk reads it. Every span is an offset into the file's own
 * text, and every expression is parsed by Babel where it stands.
 *
 * - An element is a `RegularElement`, a tag the compiler resolves to a
 *   component a `Component`, named as written; a kebab-case tag also names
 *   the script binding Vue resolves it to (`resolves`: `<my-button>` is
 *   `MyButton`).
 * - `class="…"` and `:class="…"` (`v-bind:class`) are each a `class`
 *   attribute that `mergesInto` the tag's class: Vue joins them, so the walk
 *   reads every one. `v-bind="obj"` is a spread, whose `class` Vue joins too.
 * - A root element (the template's one element, or each of one `v-if`
 *   chain) takes the class its use site passes as well, through Vue's
 *   fallthrough attributes: it carries a spread of `$attrs`, unless the
 *   component sets `inheritAttrs: false`.
 * - `v-for` is an each block over its source, its item followed into the
 *   list; a `v-slot`'s props and any further `v-for` names are opaque.
 * - `ref`, `:ref` and a custom directive are code that reaches the element.
 * - A template the compiler reports an error in, or one in another language
 *   (Pug), is refused with why.
 */

import { parseExpression } from "@babel/parser";
import {
  VUE_ATTRIBUTE,
  VUE_COMPONENT,
  VUE_DIRECTIVE,
  VUE_ELEMENT,
  VUE_PLAIN,
  type VueAttribute,
  type VueBlock,
  type VueDirective,
  type VueNode,
  type VueRead,
} from "../vue-sfc";
import {
  type Code,
  type Node,
  nameOf,
  nodeAt,
  nodesAt,
  scriptProgram,
  type TagGives,
  type TemplateProps,
} from "./source";

/** Vue's own directives: any other `v-…` is a custom one, code that reaches the element. */
const BUILT_IN = new Set([
  "bind",
  "on",
  "if",
  "else",
  "else-if",
  "for",
  "show",
  "model",
  "slot",
  "text",
  "html",
  "once",
  "memo",
  "pre",
  "cloak",
  "is",
]);
/** `item in items`, `(item, index) of items` (compiler-core's `forAliasRE`). */
const FOR_ALIAS = /^([\s\S]*?)\s+(?:in|of)\s+(\S[\s\S]*)$/u;
/** A `v-for`'s names past its opening parenthesis and the space round it, and its closing one. */
const LEADING = /^\s*\(?\s*/u;
const CLOSING = /\s*\)?\s*$/u;
const HYPHEN_LETTER = /-(\w)/gu;

/** An expression of the template, parsed where it stands in the file. */
function expressionAt(text: string, at: number, file: string): Node {
  return parseExpression(text, {
    startIndex: at,
    sourceFilename: file,
    plugins: ["typescript", "estree"],
  }) as unknown as Node;
}

/** An expression, or null where it isn't one (a handler's statements). */
function maybeExpression(text: string, at: number, file: string): Node | null {
  try {
    return expressionAt(text, at, file);
  } catch {
    return null;
  }
}

/** The binding pattern a `v-for` or `v-slot` names: its params, as an arrow's, parsed where they stand. */
function paramsAt(text: string, at: number, file: string): Node[] {
  const arrow = maybeExpression(`(${text})=>0`, at - 1, file);
  return arrow ? nodesAt(arrow, "params") : [];
}

/** Each name a pattern binds. */
function patternNames(pattern: Node | null): string[] {
  switch (pattern?.type) {
    case "Identifier":
      return [nameOf(pattern) ?? ""];
    case "AssignmentPattern":
      return patternNames(nodeAt(pattern, "left"));
    case "RestElement":
      return patternNames(nodeAt(pattern, "argument"));
    case "ObjectPattern":
      return nodesAt(pattern, "properties").flatMap((one) =>
        patternNames(one.type === "RestElement" ? one : nodeAt(one, "value"))
      );
    case "ArrayPattern":
      return nodesAt(pattern, "elements").flatMap(patternNames);
    case undefined:
      return [];
    default:
      return [];
  }
}

/** A Vue camelised name (`my-button` is `myButton`). */
const camelised = (name: string): string =>
  name.replace(HYPHEN_LETTER, (_, letter: string) => letter.toUpperCase());

/** A name with its first letter upper case. */
const capitalised = (name: string): string =>
  name.charAt(0).toUpperCase() + name.slice(1);

/** What one file's template is read with: its text, its name, and the bindings its scripts declare. */
interface Reading {
  bindings: Set<string>;
  file: string;
  text: string;
}

/**
 * The binding a component tag resolves to among the script's (compiler-core
 * `resolveSetupReference`): the tag as written, camelised, capitalised;
 * null for one registered elsewhere (a global, an auto-import).
 */
function resolvedName(reading: Reading, tag: string): string | null {
  const camel = camelised(tag);
  return (
    [tag, camel, capitalised(camel)].find((one) => reading.bindings.has(one)) ??
    null
  );
}

/** A Svelte-shaped text part over a static attribute's value; `true` where it has none. */
function staticValue(text: string, attribute: VueAttribute): unknown {
  const { value } = attribute;
  if (!value) {
    return true;
  }
  const { start, end } = value.loc;
  const quoted = text[start.offset] === '"' || text[start.offset] === "'";
  const from = quoted ? start.offset + 1 : start.offset;
  const to = quoted ? end.offset - 1 : end.offset;
  return [{ type: "Text", start: from, end: to, data: value.content }];
}

/** An `ExpressionTag` over a directive's expression. */
function expressionTag(reading: Reading, directive: VueDirective): Node | null {
  const { exp } = directive;
  if (!exp) {
    return null;
  }
  const expression = expressionAt(
    exp.content,
    exp.loc.start.offset,
    reading.file
  );
  return {
    type: "ExpressionTag",
    start: exp.loc.start.offset,
    end: exp.loc.end.offset,
    expression,
  };
}

/** A static attribute in Svelte's shape: `class` merges into the tag's class; `ref` is code that reaches the element. */
function staticAttribute(reading: Reading, attribute: VueAttribute): Node {
  const span = {
    start: attribute.loc.start.offset,
    end: attribute.loc.end.offset,
  };
  if (attribute.name === "ref") {
    return { type: "UseDirective", name: "ref", ...span };
  }
  return {
    type: "Attribute",
    name: attribute.name,
    ...span,
    value: staticValue(reading.text, attribute),
    ...(attribute.name === "class" ? { mergesInto: "class" } : {}),
  };
}

/** What a `v-model` writes: its target, assigned a value the template can't list. */
function modelWrite(reading: Reading, directive: VueDirective): Node | null {
  const { exp } = directive;
  const target = exp
    ? maybeExpression(exp.content, exp.loc.start.offset, reading.file)
    : null;
  return target
    ? {
        type: "AssignmentExpression",
        operator: "?=",
        start: target.start,
        end: target.end,
        left: target,
        right: null,
      }
    : null;
}

/** A handler's code (`@click`), kept for the assignments it makes: an expression, or statements. */
function handlerCode(reading: Reading, directive: VueDirective): Node | null {
  const { exp } = directive;
  if (!exp) {
    return null;
  }
  const at = exp.loc.start.offset;
  return (
    maybeExpression(exp.content, at, reading.file) ??
    (() => {
      try {
        return scriptProgram(exp.content, `${reading.file}.ts`, at);
      } catch {
        return null;
      }
    })()
  );
}

/** A `v-bind` in Svelte's shape: `:class` merges into the tag's class, `v-bind="obj"` is a spread, `:ref` reaches the element. */
function bindAttribute(reading: Reading, directive: VueDirective): Node | null {
  const span = {
    start: directive.loc.start.offset,
    end: directive.loc.end.offset,
  };
  const value = expressionTag(reading, directive);
  if (!value) {
    return null;
  }
  const { arg } = directive;
  if (!arg) {
    return { type: "SpreadAttribute", ...span, expression: value.expression };
  }
  if (arg.isStatic === false) {
    // `:[name]="…"`: a key the template computes, which may be `class`.
    return { type: "SpreadAttribute", ...span, expression: value.expression };
  }
  if (arg.content === "ref") {
    return { type: "UseDirective", name: "ref", ...span };
  }
  return {
    type: "Attribute",
    name: arg.content,
    ...span,
    value,
    ...(arg.content === "class" ? { mergesInto: "class" } : {}),
  };
}

/** A directive in Svelte's shape, as far as Tune reads it: binds, handlers' writes, code that reaches the element. */
function directiveAttribute(
  reading: Reading,
  directive: VueDirective
): Node | null {
  const span = {
    start: directive.loc.start.offset,
    end: directive.loc.end.offset,
  };
  switch (directive.name) {
    case "bind":
      return bindAttribute(reading, directive);
    case "on": {
      const code = handlerCode(reading, directive);
      return code ? { type: "VueHandler", ...span, code } : null;
    }
    case "model": {
      const write = modelWrite(reading, directive);
      return write ? { type: "VueHandler", ...span, code: write } : null;
    }
    default:
      return BUILT_IN.has(directive.name)
        ? null
        : { type: "UseDirective", name: directive.name, ...span };
  }
}

/** A tag's attributes in Svelte's shape. */
function attributesOf(reading: Reading, element: VueNode): Node[] {
  const out: Node[] = [];
  for (const prop of element.props ?? []) {
    let one: Node | null = null;
    if (prop.type === VUE_ATTRIBUTE) {
      one = staticAttribute(reading, prop);
    } else if (prop.type === VUE_DIRECTIVE) {
      one = directiveAttribute(reading, prop);
    }
    if (one) {
      out.push(one);
    }
  }
  return out;
}

/** Attributes that give a component no prop: Vue's own. */
const OWN_ATTRIBUTES = new Set(["is", "key", "ref"]);

/** The prop a directive gives a component, as it declares it: a bind's, a model's. Null for one whose name the template works out or a modifier changes (`:look.prop`), or that gives a whole object's; undefined for any other directive. */
function boundTo({
  arg,
  modifiers,
  name,
}: VueDirective): string | null | undefined {
  switch (name) {
    case "bind":
      return arg && arg.isStatic !== false && modifiers.length === 0
        ? camelised(arg.content)
        : null;
    case "html":
      return "innerHTML";
    case "model":
      return arg ? camelised(arg.content) : "modelValue";
    case "text":
      return "textContent";
    default:
      return;
  }
}

/** What a component's tag gives it ({@link TagGives}); its handlers aside, which every component takes. */
function givesOf({ props = [] }: VueNode): TagGives {
  const texts = props.flatMap((one): [string, string][] =>
    one.type === VUE_ATTRIBUTE && !OWN_ATTRIBUTES.has(one.name)
      ? [[camelised(one.name), one.value?.content ?? ""]]
      : []
  );
  const bound = props.map((one) =>
    one.type === VUE_DIRECTIVE ? boundTo(one) : undefined
  );
  const names = bound.flatMap((one) =>
    typeof one === "string" && !OWN_ATTRIBUTES.has(one) ? [one] : []
  );
  return {
    // One given both ways is what the two make together, and a style is handed on as an object.
    fixed: Object.fromEntries(
      texts.filter(([name]) => name !== "style" && !names.includes(name))
    ),
    names: [...new Set([...texts.map(([name]) => name), ...names])],
    open: bound.includes(null),
  };
}

/** A directive of `element` by name (`for`, `slot`). */
const directiveNamed = (
  element: VueNode,
  name: string
): VueDirective | undefined =>
  (element.props ?? []).find(
    (one): one is VueDirective =>
      one.type === VUE_DIRECTIVE && one.name === name
  );

/** Names a block binds that the walk can't give values: a further `v-for` name, a slot's props. */
const opaqueBlock = (names: string[], why: string, node: Node): Node => ({
  type: "OpaqueNames",
  start: node.start,
  end: node.end,
  names,
  why,
  body: { type: "Fragment", nodes: [node] },
});

/** `node` inside the `v-for` on its element: an each block over the source, its item the list's element; any other name opaque. */
function forBlock(reading: Reading, directive: VueDirective, node: Node): Node {
  const { exp } = directive;
  const [, alias, list] = exp?.content.match(FOR_ALIAS) ?? [];
  if (!(exp && alias !== undefined && list !== undefined)) {
    return opaqueBlock([], "a v-for's name", node);
  }
  const at = exp.loc.start.offset;
  const lead = alias.match(LEADING)?.[0].length ?? 0;
  const names = alias.slice(lead).replace(CLOSING, "");
  const params = paramsAt(names, at + lead, reading.file);
  const sourceAt = at + exp.content.lastIndexOf(list);
  const source = maybeExpression(list, sourceAt, reading.file);
  const [item, ...rest] = params;
  const block: Node = {
    type: "EachBlock",
    start: node.start,
    end: node.end,
    expression: source,
    context: item ?? null,
    body: { type: "Fragment", nodes: [node] },
  };
  const others = rest.flatMap(patternNames);
  return others.length > 0
    ? opaqueBlock(others, "a v-for's index or key", block)
    : block;
}

/** The names a `v-slot` binds for the nodes inside it (its props, destructured or whole). */
function slotNames(reading: Reading, directive: VueDirective): string[] {
  const { exp } = directive;
  return exp
    ? paramsAt(exp.content, exp.loc.start.offset, reading.file).flatMap(
        patternNames
      )
    : [];
}

/** The node an element is, in Svelte's shape. */
function elementNode(reading: Reading, element: VueNode): Node {
  const span = { start: element.loc.start.offset, end: element.loc.end.offset };
  let nodes = (element.children ?? []).flatMap((child) =>
    templateNodes(reading, child)
  );
  const slot = directiveNamed(element, "slot");
  if (slot) {
    const names = slotNames(reading, slot);
    if (names.length > 0) {
      const inner: Node = {
        type: "Fragment",
        start: span.start,
        end: span.end,
        nodes,
      };
      nodes = [opaqueBlock(names, "a slot's prop", inner)];
    }
  }
  const tag = element.tag ?? "";
  if (element.tagType === VUE_COMPONENT) {
    const resolves = resolvedName(reading, tag);
    return {
      type: "Component",
      name: tag,
      ...(resolves && resolves !== tag ? { resolves } : {}),
      ...span,
      attributes: attributesOf(reading, element),
      gives: givesOf(element),
      fragment: { nodes },
    };
  }
  if (element.tagType === VUE_PLAIN) {
    return {
      type: "RegularElement",
      name: tag,
      ...span,
      attributes: attributesOf(reading, element),
      fragment: { nodes },
    };
  }
  // A `<slot>` or a `<template>`: no element of its own. What a slot hands on to the content it is given stands in its attributes.
  return tag === "slot"
    ? {
        type: "SlotTag",
        ...span,
        attributes: attributesOf(reading, element),
        fragment: { nodes },
      }
    : { type: "Fragment", ...span, nodes };
}

/** A template node in Svelte's shape: an element (in its `v-for`), else nothing Tune reads. */
function templateNodes(reading: Reading, node: VueNode): Node[] {
  if (node.type !== VUE_ELEMENT) {
    return [];
  }
  const own = elementNode(reading, node);
  const each = directiveNamed(node, "for");
  return [each ? forBlock(reading, each, own) : own];
}

/** Whether an element is a root that takes its use site's attributes: an element or a component, not a `<template>` or `<slot>`. */
const inherits = (element: VueNode): boolean =>
  element.tagType === VUE_PLAIN || element.tagType === VUE_COMPONENT;

/**
 * The template's roots that take the use site's attributes (Vue's
 * fallthrough): its one element, or each of one `v-if` chain; none where
 * it renders a fragment (more elements, or text beside them).
 */
function fallthroughRoots(template: VueNode): VueNode[] {
  const children = (template.children ?? []).filter(
    (one) => one.type !== 3 && !(one.type === 2 && one.loc.source.trim() === "")
  );
  if (children.some((one) => one.type !== VUE_ELEMENT)) {
    return [];
  }
  if (children.length === 1) {
    return children.filter(inherits);
  }
  const [first, ...rest] = children;
  const chained =
    first &&
    directiveNamed(first, "if") &&
    rest.every(
      (one, at) =>
        directiveNamed(one, "else-if") ||
        (at === rest.length - 1 && directiveNamed(one, "else"))
    );
  return chained ? children.filter(inherits) : [];
}

/** Each statement at the top of a program, its export unwrapped. */
const topLevel = (program: Node): Node[] =>
  nodesAt(program, "body").map((one) =>
    one.type === "ExportNamedDeclaration"
      ? (nodeAt(one, "declaration") ?? one)
      : one
  );

/** The names a program declares at its top: its imports, variables, functions and classes. */
function declaredNames(programs: Node[]): Set<string> {
  const names = new Set<string>();
  for (const statement of programs.flatMap(topLevel)) {
    if (statement.type === "ImportDeclaration") {
      for (const specifier of nodesAt(statement, "specifiers")) {
        names.add(nameOf(nodeAt(specifier, "local")) ?? "");
      }
    } else if (statement.type === "VariableDeclaration") {
      for (const declarator of nodesAt(statement, "declarations")) {
        for (const name of patternNames(nodeAt(declarator, "id"))) {
          names.add(name);
        }
      }
    } else {
      const name = nameOf(nodeAt(statement, "id"));
      if (name) {
        names.add(name);
      }
    }
  }
  return names;
}

const callNamed = (node: Node | null, name: string): boolean =>
  node?.type === "CallExpression" && nameOf(nodeAt(node, "callee")) === name;

/** Every call named `name` under `node`. */
function callsNamed(node: Node, name: string, out: Node[] = []): Node[] {
  if (callNamed(node, name)) {
    out.push(node);
  }
  for (const value of Object.values(node)) {
    for (const one of Array.isArray(value) ? value : [value]) {
      if (
        typeof one === "object" &&
        one !== null &&
        typeof (one as Node).type === "string"
      ) {
        callsNamed(one as Node, name, out);
      }
    }
  }
  return out;
}

/** A key of an object literal's property, or a type member's. */
function keyOf(property: Node): string | null {
  const key = nodeAt(property, "key");
  if (property.computed) {
    return null;
  }
  return nameOf(key) ?? (typeof key?.value === "string" ? key.value : null);
}

/** The keys an object literal writes, each with its value. */
function objectEntries(node: Node | null): Map<string, Node> {
  const out = new Map<string, Node>();
  for (const property of node ? nodesAt(node, "properties") : []) {
    const key = keyOf(property);
    const value = nodeAt(property, "value");
    if (key && value) {
      out.set(key, value);
    }
  }
  return out;
}

/** The interfaces and type aliases a component's scripts declare, by name. */
const typesNamed = (programs: Node[]): ReadonlyMap<string, Node> =>
  new Map(
    programs
      .flatMap(topLevel)
      .filter(
        ({ type }) =>
          type === "TSInterfaceDeclaration" || type === "TSTypeAliasDeclaration"
      )
      .map((one) => [nameOf(nodeAt(one, "id")) ?? "", one])
  );

/** A type out of its name, its annotation and its parentheses, as far as `types` says: null for one named elsewhere. */
function namedType(
  type: Node | null,
  types: ReadonlyMap<string, Node>,
  seen: readonly Node[] = []
): Node | null {
  if (!type) {
    return null;
  }
  switch (type.type) {
    case "TSTypeAnnotation":
    case "TSParenthesizedType":
    case "TSTypeAliasDeclaration":
      return namedType(nodeAt(type, "typeAnnotation"), types, seen);
    case "TSTypeReference": {
      const named = types.get(nameOf(nodeAt(type, "typeName")) ?? "");
      return named && !seen.includes(named)
        ? namedType(named, types, [...seen, named])
        : null;
    }
    default:
      return type;
  }
}

/** The properties a props type has, those of the types it joins and extends with them; none of a type named elsewhere. */
function membersOf(
  type: Node | null,
  types: ReadonlyMap<string, Node>,
  seen: readonly Node[] = []
): Node[] {
  const is = namedType(type, types);
  if (!is || seen.includes(is)) {
    return [];
  }
  const within = [...seen, is];
  switch (is.type) {
    case "TSTypeLiteral":
      return nodesAt(is, "members");
    case "TSInterfaceDeclaration":
      return [
        ...nodesAt(nodeAt(is, "body") ?? is, "body"),
        ...nodesAt(is, "extends").flatMap((one) =>
          membersOf(
            types.get(nameOf(nodeAt(one, "expression")) ?? "") ?? null,
            types,
            within
          )
        ),
      ];
    case "TSIntersectionType":
    case "TSUnionType":
      return nodesAt(is, "types").flatMap((one) =>
        membersOf(one, types, within)
      );
    default:
      return [];
  }
}

/** Whether a prop's type takes a boolean, which Vue casts it by. */
function takesBoolean(
  type: Node | null,
  types: ReadonlyMap<string, Node>
): boolean {
  const is = namedType(type, types);
  if (!is) {
    return false;
  }
  switch (is.type) {
    case "TSBooleanKeyword":
      return true;
    case "TSLiteralType":
      return typeof nodeAt(is, "literal")?.value === "boolean";
    case "TSUnionType":
      return nodesAt(is, "types").some((one) => takesBoolean(one, types));
    default:
      return false;
  }
}

/** What Vue gives a prop with a Boolean type that is left out, as a value written at `at`. */
const castFalse = ({ start }: Node): Node => ({
  type: "BooleanLiteral",
  value: false,
  start,
  end: start,
});

/** What a prop declared at run time is where it is left out: its `default`, `false` for a Boolean type, else null for nothing. */
function runtimeDefault(declared: Node): Node | null {
  const options =
    declared.type === "ObjectExpression" ? objectEntries(declared) : null;
  const type = options ? options.get("type") : declared;
  const isBoolean = [
    type,
    ...(type?.type === "ArrayExpression" ? nodesAt(type, "elements") : []),
  ].some((one) => one && nameOf(one) === "Boolean");
  return options?.get("default") ?? (isBoolean ? castFalse(declared) : null);
}

/** The props an array of names or an object declares at run time, each with what it is where left out. */
const runtimeProps = (node: Node | undefined): [string, Node | null][] =>
  node?.type === "ArrayExpression"
    ? nodesAt(node, "elements").flatMap((one): [string, null][] =>
        typeof one.value === "string" ? [[one.value, null]] : []
      )
    : [...objectEntries(node ?? null)].map(([key, value]) => [
        key,
        runtimeDefault(value),
      ]);

/** The props a component's `defineProps` declares, or its options object's `props`, each with what it is where a use leaves it out: its default (`withDefaults`', or its own), `false` for one a Boolean type casts, null for nothing. Of a type named in another file, those its defaults name. */
function declaredProps(programs: Node[]): ReadonlyMap<string, Node | null> {
  const [defined] = programs.flatMap((one) => callsNamed(one, "defineProps"));
  if (!defined) {
    const options = objectEntries(optionsOf(programs));
    return new Map(runtimeProps(options.get("props")));
  }
  const given =
    nodeAt(defined, "typeArguments") ?? nodeAt(defined, "typeParameters");
  const [typed] = given ? nodesAt(given, "params") : [];
  if (!typed) {
    return new Map(runtimeProps(nodesAt(defined, "arguments")[0]));
  }
  const types = typesNamed(programs);
  const [defaults] = programs.flatMap((one) => callsNamed(one, "withDefaults"));
  return new Map<string, Node | null>([
    ...membersOf(typed, types).flatMap((one): [string, Node | null][] => {
      const key = keyOf(one);
      const isBoolean = takesBoolean(nodeAt(one, "typeAnnotation"), types);
      return key ? [[key, isBoolean ? castFalse(one) : null]] : [];
    }),
    ...objectEntries(
      defaults ? (nodesAt(defaults, "arguments")[1] ?? null) : null
    ),
  ]);
}

/** A component's options object: its `<script>`'s default export. */
const optionsOf = (programs: Node[]): Node | null => {
  for (const statement of programs.flatMap((one) => nodesAt(one, "body"))) {
    if (statement.type === "ExportDefaultDeclaration") {
      const declaration = nodeAt(statement, "declaration");
      const object =
        declaration?.type === "CallExpression"
          ? nodesAt(declaration, "arguments")[0]
          : declaration;
      return object?.type === "ObjectExpression" ? object : null;
    }
  }
  return null;
};

/** Whether the component turns its fallthrough off (`inheritAttrs: false`), in `defineOptions` or its options object. */
function inheritsAttrs(programs: Node[], options: Node | null): boolean {
  const given = [
    ...programs
      .flatMap((one) => callsNamed(one, "defineOptions"))
      .map((call) => nodesAt(call, "arguments")[0] ?? null),
    options,
  ];
  return !given.some((object) => {
    const value = objectEntries(object).get("inheritAttrs");
    return value?.value === false;
  });
}

/** What the template reads of its component's props: each declared prop with what it is where left out, `$attrs` less them, `$props`. */
function templateProps(programs: Node[]): TemplateProps {
  const props = declaredProps(programs);
  return {
    declared: [...props].map(([key, fallback]) => ({ key, fallback })),
    objects: [
      { name: "$attrs", excluded: [...props.keys()] },
      { name: "$props", excluded: [] },
    ],
  };
}

/** A script block parsed where it stands, by its `lang`. */
const scriptOf = (file: string, block: VueBlock | null): Node[] =>
  block
    ? [
        scriptProgram(
          block.content,
          `${file}.${block.lang === "ts" ? "ts" : "tsx"}`,
          block.loc.start.offset
        ),
      ]
    : [];

/** A compiler's error as words: its message, or the value itself. */
function messageOf(error: unknown): string {
  if (typeof error === "object" && error !== null && "message" in error) {
    return String((error as { message: unknown }).message);
  }
  return String(error);
}

/** A Vue file read with the project's compiler into Tune's `Code`. */
export function vueCode(file: string, text: string, read: VueRead): Code {
  const { descriptor, errors } = read(text, file);
  const [error] = errors;
  if (error !== undefined) {
    throw new Error(`the project's Vue compiler reports: ${messageOf(error)}`);
  }
  const { template } = descriptor;
  if (template?.lang && template.lang !== "html") {
    throw new Error(
      `its template is written in ${template.lang}, which Tune doesn't read.`
    );
  }
  const programs = [
    ...scriptOf(file, descriptor.script),
    ...scriptOf(file, descriptor.scriptSetup),
  ];
  const reading: Reading = { file, text, bindings: declaredNames(programs) };
  const props = templateProps(programs);
  const ast = template?.ast;
  let fragment: Node | null = null;
  if (ast && template) {
    const roots = inheritsAttrs(programs, optionsOf(programs))
      ? new Set(fallthroughRoots(ast).map((one) => one.loc.start.offset))
      : new Set<number>();
    const nodes = (ast.children ?? []).flatMap((child) =>
      templateNodes(reading, child)
    );
    for (const node of nodes) {
      markRoot(node, roots);
    }
    fragment = {
      type: "Fragment",
      start: template.loc.start.offset,
      end: template.loc.end.offset,
      nodes,
    };
  }
  return {
    file,
    text,
    classKey: "class",
    fragment,
    programs,
    styles: descriptor.styles.map((one) => ({
      start: one.loc.start.offset,
      text: one.content,
      scoped: Boolean(one.scoped),
    })),
    templateProps: props,
  };
}

/** A root that takes its use site's attributes gets a spread of `$attrs`, as Vue's fallthrough joins them (through a `v-for` block it doesn't stand in, being a root). */
function markRoot(node: Node, roots: Set<number>): void {
  const target =
    node.type === "RegularElement" || node.type === "Component" ? node : null;
  if (!(target && roots.has(target.start))) {
    return;
  }
  const attributes = nodesAt(target, "attributes");
  // No text of the file's: where the walk stops at it, it says why (trace.ts `openSaid`).
  const at = target.start;
  attributes.push({
    type: "SpreadAttribute",
    start: at,
    end: at,
    expression: { type: "Identifier", name: "$attrs", start: at, end: at },
  });
  target.attributes = attributes;
}
