/**
 * What a name means where an expression stands: the bindings of its file's
 * top level (a Vue template's props among them), of the template blocks
 * round it (`{#each}`, `{@const}`, snippets, a Vue `v-for` and `v-slot`),
 * and of the functions round it (a component's props, a list
 * callback's item). A name the walk can't give a value is `opaque`, and an
 * expression that reads it leaves the reach open.
 */

import { type Code, childrenOf, type Node, nameOf, nodeAt } from "../source";
import { importOf } from "./modules";
import { everyNode, listAt } from "./tags";

/** A component call site an element stands in: its file (absolute) and the offset its tag starts at. */
export interface Use {
  file: string;
  /** A tag given a snippet the element stands in: its component hands the element props by the snippet's parameter, and doesn't draw it. */
  handed?: true;
  offset: number;
}

/** A key path into a value (`{ cls }` of an each block's item is `["cls"]`). */
type Keys = string[];

/** What a name is bound to. */
export type Binding =
  /** A declared value: its initialiser, and every value assigned to it later (a `let`, a `$state`). */
  | {
      alternatives: Node[];
      kind: "value";
      node: Node;
      /** Written other than by `=` (`+=`): its values can't be listed. */
      reassigned: boolean;
    }
  /** A function declaration. */
  | { kind: "function"; node: Node }
  | { imported: string; kind: "import"; source: string }
  /** A component's prop, passed at its use site, else its default. `component` is the component's function (JSX); null for a Svelte file's own props. */
  | {
      component: Node | null;
      fallback: Node | null;
      key: string;
      kind: "prop";
      /** The component writes it itself (`open = !open`, `bind:open`): what it was passed says nothing of it later. */
      written?: true;
    }
  /** A component's props as an object (`props`, a rest `...rest`), less the keys taken out before it; `written`, those the component writes through it itself (`props.open = !props.open`). */
  | {
      component: Node | null;
      excluded: string[];
      kind: "props";
      written?: ReadonlySet<string>;
    }
  /** A key path into another value (`const { root } = recipe()`). */
  | { keys: Keys; kind: "pick"; of: Node; without?: readonly string[] }
  /** An element of a list, then a key path (`{#each items as item}`, `items.map((item) => …)`). */
  | { keys: Keys; kind: "item"; of: Node }
  /** A snippet's parameter: the argument each `{@render}` of the snippet passes, then a key path. `holder` is the component tag the snippet is passed to as a prop, when it stands inside one. */
  | {
      holder: Node | null;
      index: number;
      keys: Keys;
      kind: "snippet";
      snippet: Node;
    }
  /** A parameter bound to the argument a call passed, read in the caller's scope. */
  | {
      caller: Scope;
      keys: Keys;
      kind: "arg";
      node: Node | null;
      rest: Node[] | null;
      /** The keys taken out before it, for the rest of a destructured one (`({ a, ...rest }) =>`). */
      without?: readonly string[];
    }
  | { kind: "class"; node: Node }
  /** A name with no value the walk can read (an index, an awaited value); `said`, what a class read through it comes from, for the person, where the file says. */
  | { kind: "opaque"; said?: string; why: string };

/** The bindings in force at a place, innermost frame last, and the use sites its component's props come from. */
export interface Scope {
  code: Code;
  frames: Map<string, Binding>[];
  uses: Use[];
}

/** A binding found, with the scope its value is read in (the frames up to the one that declares it). */
export interface Found {
  binding: Binding;
  scope: Scope;
}

/** The binding of `name` in `scope`, innermost first; null for a global. */
export function lookup(scope: Scope, name: string): Found | null {
  for (let at = scope.frames.length - 1; at >= 0; at -= 1) {
    const binding = scope.frames[at]?.get(name);
    if (binding) {
      return {
        binding,
        scope: { ...scope, frames: scope.frames.slice(0, at + 1) },
      };
    }
  }
  return null;
}

/* --- Patterns ------------------------------------------------------------- */

interface Named {
  fallback: Node | null;
  keys: Keys;
  name: string;
  /** For a rest element: the keys taken out before it. */
  rest: string[] | null;
}

/** The key a non-computed property of an object pattern or literal names; null for a computed one. */
const keyName = (property: Node): string | null => {
  if (property.computed) {
    return null;
  }
  const key = nodeAt(property, "key");
  return nameOf(key) ?? (typeof key?.value === "string" ? key.value : null);
};

/** Each name an object pattern declares. */
function objectNames(pattern: Node, keys: Keys): Named[] {
  const taken: string[] = [];
  const out: Named[] = [];
  for (const property of listAt(pattern, "properties")) {
    if (property.type === "RestElement") {
      out.push(
        ...namesIn(nodeAt(property, "argument"), keys).map((one) => ({
          ...one,
          rest: [...taken],
        }))
      );
      continue;
    }
    const name = keyName(property);
    if (name === null) {
      continue;
    }
    taken.push(name);
    out.push(...namesIn(nodeAt(property, "value"), [...keys, name]));
  }
  return out;
}

/** Each name a binding pattern declares, with the key path to it and its default. */
export function namesIn(pattern: Node | null, keys: Keys = []): Named[] {
  switch (pattern?.type) {
    case "Identifier":
      return [
        { name: nameOf(pattern) ?? "", keys, fallback: null, rest: null },
      ];
    case "AssignmentPattern":
      return namesIn(nodeAt(pattern, "left"), keys).map((one) => ({
        ...one,
        fallback: one.fallback ?? nodeAt(pattern, "right"),
      }));
    case "ObjectPattern":
      return objectNames(pattern, keys);
    case "ArrayPattern":
      return listAt(pattern, "elements").flatMap((one, at) =>
        one.type === "RestElement" ? [] : namesIn(one, [...keys, String(at)])
      );
    case "RestElement":
      return namesIn(nodeAt(pattern, "argument"), keys);
    case undefined:
      return [];
    default:
      return [];
  }
}

/**
 * Whether `node` makes a component's props: Svelte's `$props()`, Vue's
 * `defineProps(…)`, alone or in `withDefaults(…)`.
 */
const isPropsCall = (node: Node | null): boolean =>
  isRune(node, "$props") ||
  isRune(node, "defineProps") ||
  (isRune(node, "withDefaults") &&
    isRune(listAt(node, "arguments")[0] ?? null, "defineProps"));

/** Whether `node` calls rune `name` (`$props()`, `$state(…)`, `$state.raw(…)`). */
export const isRune = (node: Node | null, name: string): boolean => {
  if (node?.type !== "CallExpression") {
    return false;
  }
  const callee = nodeAt(node, "callee");
  return (
    nameOf(callee) === name ||
    (callee?.type === "MemberExpression" &&
      nameOf(nodeAt(callee, "object")) === name &&
      nameOf(nodeAt(callee, "property")) === "raw")
  );
};

const frameIds = new WeakMap<Map<string, Binding>, number>();
let framesNamed = 0;

/** A frame's identity, which tells two bindings of one name apart. */
export const frameId = (frame: Map<string, Binding> | undefined): number => {
  if (!frame) {
    return -1;
  }
  let id = frameIds.get(frame);
  if (id === undefined) {
    framesNamed += 1;
    id = framesNamed;
    frameIds.set(frame, id);
  }
  return id;
};

/* --- A file's top level --------------------------------------------------- */

interface Writes {
  assigned: Map<string, Node[]>;
  /** Names the template binds (`bind:value={x}`): what is bound to them writes them. */
  bound: Set<string>;
  other: Set<string>;
}

const moduleFrames = new WeakMap<Code, Map<string, Binding>>();

/** What an expression names to write to: a name, or a key of one (`props.open`), as text; null for any other. */
function targetOf(node: Node | null): string | null {
  const isMember = node?.type === "MemberExpression" && !node.computed;
  const of = isMember ? nameOf(nodeAt(node, "object")) : null;
  return isMember
    ? of && `${of}.${nameOf(nodeAt(node, "property"))}`
    : nameOf(node);
}

/** What a template's `bind:` binds ({@link targetOf}); null for any other node. */
const boundBy = (node: Node): string | null =>
  node.type === "BindDirective" ? targetOf(nodeAt(node, "expression")) : null;

/** Every value assigned to each name anywhere under `roots` (`x = …`), the names a template binds, and those written other ways (`x += …`), a key of a name as a name is ({@link targetOf}). */
function writesIn(roots: readonly Node[]): Writes {
  const assigned = new Map<string, Node[]>();
  const bound = new Set<string>();
  const other = new Set<string>();
  for (const root of roots) {
    for (const node of everyNode(root)) {
      bound.add(boundBy(node) ?? "");
      const name =
        node.type === "AssignmentExpression"
          ? targetOf(nodeAt(node, "left"))
          : null;
      const right = nodeAt(node, "right");
      if (name && node.operator === "=" && right) {
        assigned.set(name, [...(assigned.get(name) ?? []), right]);
      } else if (name) {
        other.add(name);
      }
    }
  }
  return { assigned, bound, other };
}

/** The bindings declared at the top of a file's scripts, kept per parse. */
export function moduleFrame(code: Code): Map<string, Binding> {
  const kept = moduleFrames.get(code);
  if (kept) {
    return kept;
  }
  const frame = new Map<string, Binding>();
  const writes = writesIn([
    ...code.programs,
    ...(code.fragment ? [code.fragment] : []),
  ]);
  // A Vue template reads its component's props by name, and as `$attrs` and `$props`: the script's own names stand over them.
  for (const one of code.templateProps?.declared ?? []) {
    frame.set(one.key, {
      kind: "prop",
      key: one.key,
      fallback: one.fallback,
      component: null,
    });
  }
  for (const one of code.templateProps?.objects ?? []) {
    frame.set(one.name, {
      kind: "props",
      excluded: one.excluded,
      component: null,
    });
  }
  for (const one of code.opaque ?? []) {
    frame.set(one.name, { kind: "opaque", why: one.why, said: one.said });
  }
  for (const raw of code.programs.flatMap((one) => listAt(one, "body"))) {
    const statement =
      raw.type === "ExportNamedDeclaration" ||
      raw.type === "ExportDefaultDeclaration"
        ? (nodeAt(raw, "declaration") ?? raw)
        : raw;
    declareStatement(frame, statement, writes);
    if (raw.type === "ImportDeclaration") {
      declareImports(frame, code, raw);
    }
  }
  moduleFrames.set(code, frame);
  return frame;
}

/** Declares the names an import statement binds into `frame`. */
function declareImports(
  frame: Map<string, Binding>,
  code: Code,
  statement: Node
): void {
  for (const specifier of listAt(statement, "specifiers")) {
    const local = nameOf(nodeAt(specifier, "local"));
    const imported = local ? importOf(code, local) : null;
    if (local && imported) {
      frame.set(local, { kind: "import", ...imported });
    }
  }
}

/** A name a props pattern declares (`$props()`, a component's first parameter): one prop, or the rest of them. */
const propBinding = (
  one: Named,
  component: Node | null,
  writes: Writes | null = null
): Binding =>
  one.rest
    ? { kind: "props", excluded: one.rest, component }
    : {
        kind: "prop",
        key: one.keys[0] ?? one.name,
        fallback: one.fallback,
        component,
        ...(writes?.assigned.has(one.name) ||
        writes?.bound.has(one.name) ||
        writes?.other.has(one.name)
          ? { written: true }
          : {}),
      };

/** The keys a destructuring takes out before its rest `one`; nothing for any other name. */
const leftBy = ({ rest }: Named): { without?: readonly string[] } =>
  rest ? { without: rest } : {};

/** A name a destructuring declares: a key path into its initialiser. */
const pickBinding = (one: Named, init: Node | null): Binding =>
  init
    ? { kind: "pick", of: init, keys: one.keys, ...leftBy(one) }
    : { kind: "opaque", why: "declared with no value" };

/** What a variable declared by name binds: the component's props as one object (`const props = defineProps(…)`), its value and every value assigned it later, or nothing readable. */
function namedBinding(
  name: string,
  init: Node | null,
  constant: boolean,
  writes: Writes | null
): Binding {
  if (isPropsCall(init)) {
    const keys = [
      ...(writes?.assigned.keys() ?? []),
      ...(writes?.bound ?? []),
      ...(writes?.other ?? []),
    ].filter((one) => one.startsWith(`${name}.`));
    return {
      kind: "props",
      excluded: [],
      component: null,
      written: new Set(keys.map((one) => one.slice(name.length + 1))),
    };
  }
  return init
    ? {
        kind: "value",
        node: init,
        alternatives: constant ? [] : (writes?.assigned.get(name) ?? []),
        reassigned: !constant && Boolean(writes?.other.has(name)),
      }
    : { kind: "opaque", why: "declared with no value" };
}

/** Declares what a variable declaration binds into `frame`. */
function declareVariables(
  frame: Map<string, Binding>,
  statement: Node,
  writes: Writes | null
): void {
  const constant = statement.kind === "const";
  for (const declarator of listAt(statement, "declarations")) {
    const id = nodeAt(declarator, "id");
    const init = nodeAt(declarator, "init");
    if (id?.type === "Identifier") {
      const name = nameOf(id) ?? "";
      frame.set(name, namedBinding(name, init, constant, writes));
      continue;
    }
    const props = isPropsCall(init);
    for (const one of namesIn(id)) {
      frame.set(
        one.name,
        props ? propBinding(one, null, writes) : pickBinding(one, init)
      );
    }
  }
}

/** Declares what one statement binds (a variable declaration, a function) into `frame`. */
function declareStatement(
  frame: Map<string, Binding>,
  statement: Node,
  writes: Writes | null
): void {
  const name = nameOf(nodeAt(statement, "id"));
  switch (statement.type) {
    case "FunctionDeclaration":
      if (name) {
        frame.set(name, { kind: "function", node: statement });
      }
      return;
    case "ClassDeclaration":
      if (name) {
        frame.set(name, { kind: "class", node: statement });
      }
      return;
    case "TSEnumDeclaration":
      if (name) {
        frame.set(name, { kind: "opaque", why: "an enum" });
      }
      return;
    case "VariableDeclaration":
      declareVariables(frame, statement, writes);
      return;
    default:
  }
}

/* --- A Svelte template's blocks ------------------------------------------- */

/** The fragment of `block` (a block's body, an if's branch) that holds `child`, as its nodes. */
function fragmentHolding(block: Node, child: Node): Node[] {
  for (const value of Object.values(block)) {
    const nodes =
      typeof value === "object" && value !== null
        ? (value as { nodes?: unknown }).nodes
        : undefined;
    if (Array.isArray(nodes) && nodes.includes(child)) {
      return nodes as Node[];
    }
  }
  return [];
}

/** The frame an `{#each}` adds for its item and index. */
function eachFrame(block: Node, frame: Map<string, Binding>): void {
  const of = nodeAt(block, "expression");
  for (const one of namesIn(nodeAt(block, "context"))) {
    frame.set(
      one.name,
      of
        ? { kind: "item", of, keys: one.keys }
        : { kind: "opaque", why: "an each block's item" }
    );
  }
  if (typeof block.index === "string") {
    frame.set(block.index, { kind: "opaque", why: "an each block's index" });
  }
}

/** The frame a `{#snippet}` adds for its parameters. */
function snippetFrame(
  block: Node,
  above: Node | undefined,
  frame: Map<string, Binding>
): void {
  const holder =
    above &&
    (above.type === "Component" || above.type === "SvelteComponent") &&
    fragmentHolding(above, block).length > 0
      ? above
      : null;
  for (const [index, parameter] of listAt(block, "parameters").entries()) {
    for (const one of namesIn(parameter)) {
      frame.set(one.name, {
        kind: "snippet",
        snippet: block,
        index,
        keys: one.keys,
        holder,
      });
    }
  }
}

/** The frames the template blocks round `path`'s last node add, outermost first. */
function templateFrames(path: Node[]): Map<string, Binding>[] {
  const frames: Map<string, Binding>[] = [];
  for (let at = 0; at < path.length - 1; at += 1) {
    const frame = blockFrame(
      path[at] as Node,
      path[at + 1] as Node,
      path[at - 1]
    );
    if (frame.size > 0) {
      frames.push(frame);
    }
  }
  return frames;
}

/** The names template block `block` binds where its child `child` stands (`above` the node round the block). */
function blockFrame(
  block: Node,
  child: Node,
  above: Node | undefined
): Map<string, Binding> {
  const frame = new Map<string, Binding>();
  const holding = fragmentHolding(block, child);
  // The item is bound in the block's body, not its `{:else}` (a Svelte fragment has no span, so it is no node of its own).
  const body = block.body as { nodes?: unknown } | undefined;
  if (
    block.type === "EachBlock" &&
    Array.isArray(body?.nodes) &&
    body.nodes.includes(child)
  ) {
    eachFrame(block, frame);
  }
  if (block.type === "SnippetBlock") {
    snippetFrame(block, above, frame);
  }
  if (block.type === "OpaqueNames" && holding.length > 0) {
    // Names a template block binds with no value the walk reads (a Vue slot's props, a `v-for`'s index).
    for (const name of block.names as string[]) {
      frame.set(name, { kind: "opaque", why: String(block.why) });
    }
  }
  if (block.type === "AwaitBlock") {
    for (const one of ["value", "error"].flatMap((key) =>
      namesIn(nodeAt(block, key))
    )) {
      frame.set(one.name, { kind: "opaque", why: "an awaited value" });
    }
  }
  for (const node of holding) {
    const declaration =
      node.type === "ConstTag" ? nodeAt(node, "declaration") : null;
    if (declaration) {
      declareStatement(frame, declaration, null);
    }
  }
  return frame;
}

/* --- Functions round a JSX tag (or any expression in a script) ------------- */

const FUNCTIONS = new Set([
  "FunctionDeclaration",
  "FunctionExpression",
  "ArrowFunctionExpression",
]);
const LIST_CALLBACKS = new Set([
  "map",
  "flatMap",
  "forEach",
  "filter",
  "find",
  "some",
  "every",
]);
const TOP = new Set([
  "Program",
  "ExportNamedDeclaration",
  "ExportDefaultDeclaration",
]);
/** Wrappers a component is declared through (`forwardRef(…)`, `memo(…)`). */
const WRAPPING_CALLS = new Set(["forwardRef", "memo"]);

/** Whether a node is a function. */
export const isFunction = (node: Node | null | undefined): boolean =>
  Boolean(node && FUNCTIONS.has(node.type));

/** What is written to each name under a block, read once: a name stands in as many scopes as the walk meets it in. */
const blockWrites = new WeakMap<Node, Writes>();
const writesUnder = (block: Node): Writes => {
  const kept = blockWrites.get(block) ?? writesIn([block]);
  blockWrites.set(block, kept);
  return kept;
};

/** Declares a block's own statements (its variables, with every value given them in it, and its functions) into `frame`. */
function declareBlock(frame: Map<string, Binding>, block: Node): void {
  for (const statement of listAt(block, "body")) {
    declareStatement(frame, statement, writesUnder(block));
  }
}

/**
 * Whether the function at `path[at]` is a component: declared at the top of
 * the file (`function Card(…)`, `const Card = (…) =>`, `export default
 * function`), directly or through `forwardRef`/`memo`. Any other function's
 * parameters are not props.
 */
function isComponent(path: Node[], at: number): boolean {
  let above = at - 1;
  const holder = path[above];
  if (holder?.type === "CallExpression") {
    const callee = nodeAt(holder, "callee");
    const name = nameOf(callee) ?? nameOf(nodeAt(callee, "property"));
    if (!(name && WRAPPING_CALLS.has(name))) {
      return false;
    }
    above -= 1;
  }
  const parent = path[above];
  if (!parent) {
    return false;
  }
  if (TOP.has(parent.type)) {
    return true;
  }
  return (
    parent.type === "VariableDeclarator" &&
    path[above - 1]?.type === "VariableDeclaration" &&
    TOP.has(path[above - 2]?.type ?? "")
  );
}

/** A component's first parameter: its props, destructured or whole. */
function bindProps(
  frame: Map<string, Binding>,
  param: Node | null,
  component: Node
): void {
  if (!param) {
    return;
  }
  const body = nodeAt(component, "body");
  if (param.type === "Identifier") {
    frame.set(nameOf(param) ?? "", {
      kind: "props",
      excluded: [],
      component,
    });
    return;
  }
  for (const one of namesIn(param)) {
    frame.set(one.name, propBinding(one, component, body && writesUnder(body)));
  }
}

/** An inner function's parameters: a list callback's first is an element of the list; any other is opaque. */
function bindCallback(
  frame: Map<string, Binding>,
  fn: Node,
  holder: Node | null,
  params: Node[]
): void {
  const callee =
    holder?.type === "CallExpression" ? nodeAt(holder, "callee") : null;
  const method =
    callee?.type === "MemberExpression"
      ? nameOf(nodeAt(callee, "property"))
      : null;
  const list =
    method &&
    LIST_CALLBACKS.has(method) &&
    listAt(holder, "arguments")[0] === fn
      ? nodeAt(callee, "object")
      : null;
  for (const [at, param] of params.entries()) {
    for (const one of namesIn(param)) {
      frame.set(
        one.name,
        at === 0 && list
          ? { kind: "item", of: list, keys: one.keys }
          : { kind: "opaque", why: "a function's parameter" }
      );
    }
  }
}

/**
 * The frames the functions and blocks round `path`'s last node add. The
 * outermost function of the file is the component: its first parameter is
 * its props. An inner function passed to a list's `map` takes an element of
 * that list; any other parameter is opaque.
 */
function functionFrames(path: Node[]): Map<string, Binding>[] {
  const frames: Map<string, Binding>[] = [];
  for (let at = 0; at < path.length - 1; at += 1) {
    const node = path[at] as Node;
    if (isFunction(node)) {
      const frame = new Map<string, Binding>();
      const params = listAt(node, "params");
      if (isComponent(path, at)) {
        bindProps(frame, params[0] ?? null, node);
      } else {
        bindCallback(frame, node, path[at - 1] ?? null, params);
      }
      const body = nodeAt(node, "body");
      if (body?.type === "BlockStatement") {
        declareBlock(frame, body);
      }
      frames.push(frame);
    } else if (
      node.type === "BlockStatement" &&
      at > 0 &&
      !isFunction(path[at - 1])
    ) {
      const frame = new Map<string, Binding>();
      declareBlock(frame, node);
      frames.push(frame);
    }
  }
  return frames;
}

/** The scope at the last node of `path` in `code`, standing in use sites `uses`. */
export function scopeAt(code: Code, path: Node[], uses: Use[]): Scope {
  const frames = [moduleFrame(code)];
  frames.push(...(code.fragment ? templateFrames(path) : functionFrames(path)));
  return { code, frames, uses };
}

/** The scope of a function's body called with `args` from `caller`: its definition's scope, its parameters bound. */
export function callScope(
  fn: Node,
  defined: Scope,
  args: Node[],
  caller: Scope
): Scope {
  const frame = new Map<string, Binding>();
  for (const [at, param] of listAt(fn, "params").entries()) {
    const target =
      param.type === "AssignmentPattern" ? nodeAt(param, "left") : param;
    if (target?.type === "RestElement") {
      const name = nameOf(nodeAt(target, "argument"));
      if (name) {
        frame.set(name, {
          kind: "arg",
          node: null,
          rest: args.slice(at),
          caller,
          keys: [],
        });
      }
      continue;
    }
    const given = args[at];
    const arg =
      given ??
      (param.type === "AssignmentPattern" ? nodeAt(param, "right") : null);
    const from = given ? caller : defined;
    // A destructured parameter: each name a key path into the argument.
    for (const one of namesIn(target)) {
      frame.set(one.name, {
        kind: "arg",
        node: arg,
        rest: null,
        caller: from,
        keys: one.keys,
        ...leftBy(one),
      });
    }
  }
  if (fn.type !== "ArrowFunctionExpression") {
    frame.set("this", { kind: "opaque", why: "its function's own" });
  }
  const body = nodeAt(fn, "body");
  if (body?.type === "BlockStatement") {
    declareBlock(frame, body);
  }
  return { ...defined, frames: [...defined.frames, frame] };
}

/** A function's return values: its expression body, or each `return` not inside a nested function. */
export function returnsOf(fn: Node): Node[] {
  const body = nodeAt(fn, "body");
  if (!body) {
    return [];
  }
  if (body.type !== "BlockStatement") {
    return [body];
  }
  const out: Node[] = [];
  const visit = (node: Node) => {
    if (node.type === "ReturnStatement") {
      const argument = nodeAt(node, "argument");
      if (argument) {
        out.push(argument);
      }
      return;
    }
    for (const child of childrenOf(node)) {
      if (!isFunction(child)) {
        visit(child);
      }
    }
  };
  visit(body);
  return out;
}

/** `scope` where `this` is the instance `made` makes (`new State(…)`), read where that stands. */
export const thisScope = (scope: Scope, made: Node, caller: Scope): Scope => ({
  ...scope,
  frames: [
    ...scope.frames,
    new Map<string, Binding>([
      ["this", { kind: "arg", node: made, rest: null, caller, keys: [] }],
    ]),
  ],
});
