/**
 * Every place the project calls one of its components: each tag that names
 * it (`<Button>`, `<Sidebar.MenuButton>`, a Vue auto-import's
 * `<BaseCard>`), and each call by code (`mount(App, …)`, `h(Button, …)`, a
 * story's `component: Button`). Read from the files, as callers.ts reads a
 * recipe's uses: the page's own use sites name those it draws.
 *
 * A component goes by several names: its own, an alias it is exported or
 * wrapped under (`export { default as MenuButton } from …`,
 * `memo(Button)`), what an import calls it. The names are gathered first,
 * across the modules that hand it on; then each file that may name it is
 * read, and what each name is there is resolved as the walk resolves any
 * (walk.ts `calledAt`). Where a component is handed on as a value (a list
 * of components, a prop), what calls it isn't told, and the place is said.
 */

import { basename, dirname, extname } from "node:path";
import { STORY_FILE } from "@cawco/core/stage";
import { Effect } from "effect";
import { sourceFiles, textOfFile } from "../callers";
import {
  attributeName,
  type Code,
  childrenOf,
  lineAt,
  type Node,
  nameOf,
  nodeAt,
} from "../source";
import { autoImports, registeredNames } from "../vue-uses";
import { type Exported, exported, imported, importedName } from "./modules";
import { TuneProject } from "./project";
import { isComponentTag, listAt, tagNameOf } from "./tags";
import { type Component, calledAt, drawnAt } from "./walk";

/** Where one call of a component stands: the nodes down to its tag, or to the call that makes it. */
export interface ComponentCall {
  code: Code;
  /** The objects its props are given in, where code calls it; null for a tag, whose attributes are its props. */
  given: Node[] | null;
  path: Node[];
}

/** A place that hands a component on, or a file that names it and can't be read (no line): what is given to it there isn't told. */
export interface Untold {
  file: string;
  line: number | null;
}
/** The place of offset `at` in `code`. */
export const placeIn = ({ file, text }: Code, at: number): Untold => ({
  file,
  line: lineAt(text, at),
});

interface ComponentUses {
  calls: ComponentCall[];
  untold: Untold[];
}

/** Each component's uses, by its root and its place, until a source file changes. */
const kept = new Map<string, ComponentUses>();
/** Forgets every component's uses, a source file having changed. */
export const forgetComponentUses = (): void => kept.clear();

/** What the project calls a component. */
interface Known {
  /** Each binding that is it, as `file\0name`: `default` for a script's default export. */
  bound: Set<string>;
  /** The files whose default export it is. */
  files: Set<string>;
  /** The names it is exported under, but `default`. */
  names: Set<string>;
  of: Component;
}

/** What a name is in a file: the component, a module it may be a member of, or not told. */
type Local = "component" | "module" | "untold";

const VUE_FILE = /\.vue$/u;
const EXPORTS = /\bexport\b/u;
/** An import of a folder's own index by its path alone (`from "."`, `from "../"`). */
const FOLDER = /^\.{1,2}(?:\/\.\.)*\/?$/u;
/** Functions that draw the component they are handed first, with the props after it. */
const DRAWS = new Set([
  "createApp",
  "createElement",
  "createSSRApp",
  "createVNode",
  "h",
  "hydrate",
  "mount",
  "render",
]);
const UPPERCASE = /(?<=[a-z\d])(?=[A-Z])/gu;
const SPECIAL = /[$.*+?^{}()|[\]\\]/gu;
/** Expression nodes of TypeScript that hold a value; every other `TS…` node is a type. */
const TYPED_VALUES = new Set([
  "TSAsExpression",
  "TSSatisfiesExpression",
  "TSNonNullExpression",
  "TSInstantiationExpression",
  "TSTypeAssertion",
]);

/** `node` out of its type assertions and parentheses. */
const bare = (node: Node | null): Node | null =>
  node &&
  (TYPED_VALUES.has(node.type) || node.type === "ParenthesizedExpression")
    ? bare(nodeAt(node, "expression"))
    : node;

/** Whether `node` is function `fn`, or a wrapper's call on it (`memo(forwardRef(fn))`). */
const wraps = (node: Node | null, fn: Node): boolean => {
  const inner = bare(node);
  return (
    inner === fn ||
    (inner?.type === "CallExpression" &&
      wraps(listAt(inner, "arguments")[0] ?? null, fn))
  );
};

/** A file's top-level statements, an export's declaration for its statement. */
const statementsOf = (code: Code): Node[] =>
  code.programs.flatMap((program) => listAt(program, "body"));

/** The names a file's top level gives function `fn`, `default` among them. */
function namesOf(code: Code, fn: Node): string[] {
  return statementsOf(code).flatMap((statement) => {
    const exports = statement.type.startsWith("Export");
    const declared = exports ? nodeAt(statement, "declaration") : statement;
    const names =
      declared?.type === "VariableDeclaration"
        ? listAt(declared, "declarations")
            .filter((one) => wraps(nodeAt(one, "init"), fn))
            .map((one) => nameOf(nodeAt(one, "id")))
        : [declared === fn ? nameOf(nodeAt(fn, "id")) : null];
    return [
      ...names.filter((one) => one !== null),
      ...(statement.type === "ExportDefaultDeclaration" && wraps(declared, fn)
        ? ["default"]
        : []),
    ];
  });
}

/** The last part of an import's path a file is imported by: a script's name without its extension, or its folder's for an `index`. */
function importedBy(file: string): string {
  const name = basename(file);
  const stem = name.slice(0, name.length - extname(name).length);
  return stem === "index" ? basename(dirname(file)) : stem;
}

/** What finds a component's names in a file's text: any file that names it holds one. */
function mentions({ files, names, of }: Known): RegExp {
  const words = [...names, ...[...files].map(importedBy)];
  const tags = VUE_FILE.test(of.file)
    ? [...registeredNames(of.file)].flatMap((one) => [
        one,
        one.replace(UPPERCASE, "-").toLowerCase(),
      ])
    : [];
  const said = [...words, ...tags].map((one) => one.replace(SPECIAL, "\\$&"));
  return new RegExp(`(?<![\\w$])(?:Lazy)?(?:${said.join("|")})(?![\\w$])`, "u");
}

/** Whether an import resolved is the component: null where it can't be followed. */
function isOurs(known: Known, found: Exported): boolean | null {
  switch (found.kind) {
    case "component":
      return known.files.has(found.code.file);
    case "binding":
      return known.bound.has(`${found.code.file}\0${found.name}`);
    case "unresolved":
      return null;
    case "module":
    case "package":
      return false;
  }
}

const asLocal = (ours: boolean | null): Local | null => {
  if (ours === null) {
    return "untold";
  }
  return ours ? "component" : null;
};

/** A name an import binds: `*` for a whole module. */
interface Import {
  local: string;
  name: string;
  source: string;
}

/** The names a file's imports bind, its types' aside. */
const importedIn = (code: Code): Import[] =>
  statementsOf(code).flatMap((statement) => {
    const source = nodeAt(statement, "source")?.value;
    return statement.type === "ImportDeclaration" &&
      statement.importKind !== "type" &&
      typeof source === "string"
      ? listAt(statement, "specifiers").map((one) => ({
          local: nameOf(nodeAt(one, "local")) ?? "",
          name: importedName(one),
          source,
        }))
      : [];
  });

/** Whether import or export `name` from `source` may be the component's, by its name or its file's. */
const mayBe = (
  { files, names }: Known,
  { name, source }: Pick<Import, "name" | "source">
): boolean =>
  name === "default"
    ? FOLDER.test(source) ||
      [...files].some((file) => source.includes(importedBy(file)))
    : names.has(name);

/** What each name an import of `code` binds is, of those that may be the component. */
const importsOf = Effect.fnUntraced(function* (code: Code, known: Known) {
  const out = new Map<string, Local>();
  for (const one of importedIn(code)) {
    const { local, name, source } = one;
    if (name === "*") {
      out.set(local, "module");
    } else if (mayBe(known, one)) {
      const is = asLocal(
        isOurs(known, yield* imported(source, name, code.file))
      );
      if (is) {
        out.set(local, is);
      }
    }
  }
  return out;
});

/** The name a call is made by: a function's, or a method's. */
const calleeName = (call: Node): string => {
  const callee = nodeAt(call, "callee");
  return nameOf(callee) ?? nameOf(nodeAt(callee, "property")) ?? "";
};

/** Whether an expression hands back a name of `locals` as it stands: the name, either side of a choice, or a wrapper's call on it. */
function handsBack(
  node: Node | null,
  locals: ReadonlyMap<string, Local>
): boolean {
  const inner = bare(node);
  if (!inner) {
    return false;
  }
  switch (inner.type) {
    case "Identifier": {
      const is = locals.get(nameOf(inner) ?? "");
      return is !== undefined && is !== "module";
    }
    case "ConditionalExpression":
      return (
        handsBack(nodeAt(inner, "consequent"), locals) ||
        handsBack(nodeAt(inner, "alternate"), locals)
      );
    case "LogicalExpression":
      return (
        handsBack(nodeAt(inner, "left"), locals) ||
        handsBack(nodeAt(inner, "right"), locals)
      );
    case "CallExpression":
      // `mount(App, …)` draws it, and hands back what it drew.
      return (
        !DRAWS.has(calleeName(inner)) &&
        handsBack(listAt(inner, "arguments")[0] ?? null, locals)
      );
    default:
      return false;
  }
}

/** Every tag of `code`, each with the nodes down to it. */
export function tagsOf(code: Code): Node[][] {
  const out: Node[][] = [];
  for (const path of pathsOf(code)) {
    const { type } = path.at(-1) as Node;
    if (
      type === "RegularElement" ||
      type === "SvelteElement" ||
      isComponentTag({ end: 0, start: 0, type })
    ) {
      out.push(path.slice());
    }
  }
  return out;
}

/** Every node of `code` a name may stand in, as the nodes down to it: one list, which the next node changes. A type holds none. */
function* pathsOf(code: Code): Generator<readonly Node[]> {
  const path: Node[] = [];
  function* below(node: Node): Generator<readonly Node[]> {
    path.push(node);
    yield path;
    for (const child of childrenOf(node)) {
      if (!child.type.startsWith("TS") || TYPED_VALUES.has(child.type)) {
        yield* below(child);
      }
    }
    path.pop();
  }
  for (const root of [
    ...code.programs,
    ...(code.fragment ? [code.fragment] : []),
  ]) {
    yield* below(root);
  }
}

/** Every node of `code` of type `type`. */
function nodesOfType(code: Code, type: string): Node[] {
  const out: Node[] = [];
  for (const path of pathsOf(code)) {
    const node = path.at(-1);
    if (node?.type === type) {
      out.push(node);
    }
  }
  return out;
}

/** Each file's variable declarations, found once a parse. */
const declared = new WeakMap<Code, Node[]>();
const declaratorsOf = (code: Code): Node[] => {
  const had = declared.get(code) ?? nodesOfType(code, "VariableDeclarator");
  declared.set(code, had);
  return had;
};

/** The names of `code` that are the component or may be: its own, its imports', and each declared as one of those (`const Comp = asChild ? Slot : Button`). */
const localsOf = Effect.fnUntraced(function* (code: Code, known: Known) {
  const locals = yield* importsOf(code, known);
  for (const one of known.bound) {
    const [file, name = ""] = one.split("\0");
    if (file === code.file) {
      locals.set(name, "component");
    }
  }
  for (let grew = true; grew;) {
    grew = false;
    for (const one of declaratorsOf(code)) {
      const name = nameOf(nodeAt(one, "id"));
      if (name && !locals.has(name) && handsBack(nodeAt(one, "init"), locals)) {
        locals.set(name, "untold");
        grew = true;
      }
    }
  }
  return locals;
});

/** The names of a statement's variable declarations. */
const declaredBy = (statement: Node): string[] =>
  listAt(nodeAt(statement, "declaration") ?? statement, "declarations").map(
    (one) => nameOf(nodeAt(one, "id")) ?? ""
  );

/** A name an `export { … }` hands on: what it is there, and what it is exported as. */
const specifiersOf = (statement: Node): { from: string; name: string }[] =>
  listAt(statement, "specifiers").map((one) => {
    const local = nodeAt(one, "local");
    const named = nodeAt(one, "exported");
    return {
      from: nameOf(local) ?? String(local?.value),
      name: nameOf(named) ?? String(named?.value),
    };
  });

/** The names one `export { … }` of `code` gives the component, added to what is known of it. */
const handedOn = Effect.fnUntraced(function* (
  code: Code,
  statement: Node,
  locals: ReadonlyMap<string, Local>,
  known: Known
) {
  const source = nodeAt(statement, "source")?.value;
  for (const { from, name } of specifiersOf(statement)) {
    const may =
      typeof source === "string"
        ? mayBe(known, { name: from, source })
        : locals.has(from);
    if (may && isOurs(known, yield* exported(code, name))) {
      if (name === "default") {
        known.files.add(code.file);
      } else {
        known.names.add(name);
      }
    }
  }
});

/** The names an `export` of `code` gives the component there, added to what is known of it. */
const exportsOf = Effect.fnUntraced(function* (code: Code, known: Known) {
  const locals = yield* localsOf(code, known);
  const statements = statementsOf(code);
  for (const name of statements.flatMap(declaredBy)) {
    if (locals.get(name) === "untold") {
      known.bound.add(`${code.file}\0${name}`);
    }
  }
  for (const statement of statements) {
    if (
      statement.type === "ExportDefaultDeclaration" &&
      handsBack(nodeAt(statement, "declaration"), locals)
    ) {
      known.bound.add(`${code.file}\0default`);
      known.files.add(code.file);
    }
    if (statement.type === "ExportNamedDeclaration") {
      for (const name of declaredBy(statement)) {
        if (locals.has(name)) {
          known.names.add(name);
        }
      }
      yield* handedOn(code, statement, locals, known);
    }
  }
});

/** The files whose text names a component. */
const naming = (root: string, known: Known): string[] => {
  const said = mentions(known);
  return sourceFiles(root).filter((file) => {
    try {
      return file === known.of.file || said.test(textOfFile(file));
    } catch {
      return false;
    }
  });
};

/** What a tag draws by, null for what can't be told: one a Vue file names with no import is the project's component file registered by that name, where one is. */
export const componentsAt = Effect.fnUntraced(function* (
  code: Code,
  path: Node[]
) {
  const drawn = yield* drawnAt({ code, path });
  const tag = path.at(-1) as Node;
  if (!(drawn.includes(null) && VUE_FILE.test(code.file))) {
    return drawn;
  }
  const { root } = yield* TuneProject;
  const [own, ...more] = sourceFiles(root).filter(
    (file) => VUE_FILE.test(file) && autoImports(file, tagNameOf(code, tag))
  );
  return own && more.length === 0 ? [{ file: own, fn: null }] : drawn;
});

/** Whether `code` reads what it imports as `name` anywhere but where it hands it on (`export { name }`). */
export function readsImport(code: Code, name: string): boolean {
  const locals = new Map<string, Local>(
    importedIn(code)
      .filter((one) => one.name === name)
      .map(({ local }) => [local, "component"])
  );
  for (const path of pathsOf(code)) {
    const node = path.at(-1) as Node;
    if (
      node.type === "Identifier" &&
      locals.has(nameOf(node) ?? "") &&
      !(
        path.some(({ type }) => type.startsWith("Import")) ||
        path.at(-2)?.type === "ExportSpecifier"
      )
    ) {
      return true;
    }
  }
  return false;
}

/** How much is known of a component: whether another pass over the files may find more. */
const sizeOf = ({ bound, files, names }: Known): number =>
  bound.size + files.size + names.size;

/** Every name the project hands component `of` on under. */
const knownOf = Effect.fnUntraced(function* (of: Component, code: Code) {
  const project = yield* TuneProject;
  const own = of.fn ? namesOf(code, of.fn) : ["default"];
  const known: Known = {
    bound: new Set(own.map((name) => `${of.file}\0${name}`)),
    files: new Set(own.includes("default") ? [of.file] : []),
    names: new Set(own.filter((name) => name !== "default")),
    of,
  };
  for (let had = 0; had < sizeOf(known);) {
    had = sizeOf(known);
    for (const file of naming(project.root, known)) {
      const read = EXPORTS.test(textOfFile(file))
        ? yield* project.read(file).pipe(Effect.orElseSucceed(() => null))
        : null;
      if (read) {
        yield* exportsOf(read, known);
      }
    }
  }
  return known;
});

/** Whether member `member` of the module `code` imports whole as `local` is the component; null where it can't be followed. */
const memberIs = Effect.fnUntraced(function* (
  code: Code,
  local: string,
  member: string,
  known: Known
) {
  const from = importedIn(code).find((one) => one.local === local);
  const found = yield* imported(from?.source ?? "", "*", code.file);
  return isOurs(
    known,
    found.kind === "module" ? yield* exported(found.code, member) : found
  );
});

/** Whether the name at the end of `path` hands on a whole module that holds the component (`<Dynamic kit={Sidebar}>`, `Sidebar[name]`): which of its members is drawn there isn't told. */
const handsModule = Effect.fnUntraced(function* (
  code: Code,
  path: readonly Node[],
  locals: ReadonlyMap<string, Local>,
  known: Known
) {
  const node = path.at(-1) as Node;
  const parent = path.at(-2);
  const local = nameOf(node) ?? "";
  if (
    node.type !== "Identifier" ||
    locals.get(local) !== "module" ||
    (parent?.type === "MemberExpression" && !parent.computed) ||
    path.some(
      ({ type }) => type.startsWith("Import") || type === "ExportSpecifier"
    )
  ) {
    return false;
  }
  for (const name of known.names) {
    if (yield* memberIs(code, local, name, known)) {
      return true;
    }
  }
  return false;
});

/** Whether a tag's name may be the component's in a file, and whether it is surely meant as it. */
const tagIs = Effect.fnUntraced(function* (
  code: Code,
  tag: Node,
  locals: ReadonlyMap<string, Local>,
  known: Known
) {
  const written =
    typeof tag.resolves === "string" ? tag.resolves : tagNameOf(code, tag);
  const [head = "", ...rest] = written.split(".");
  const is = locals.get(head);
  if (is === "module") {
    const [member] = rest;
    if (!(member && known.names.has(member))) {
      return null;
    }
    return asLocal(yield* memberIs(code, head, member, known));
  }
  if (is) {
    return is;
  }
  return VUE_FILE.test(known.of.file) &&
    tag.type === "Component" &&
    autoImports(known.of.file, tagNameOf(code, tag))
    ? "component"
    : null;
});

/** Whether the name at the end of `path` is no use of the component's value: what declares or hands on the name, whose own uses are read. */
function onlyNames(
  path: readonly Node[],
  locals: ReadonlyMap<string, Local>
): boolean {
  const node = path.at(-1) as Node;
  const parent = path.at(-2);
  if (path.some(({ type }) => type.startsWith("Import"))) {
    return true;
  }
  const declarator = path.findLast(({ type }) => type === "VariableDeclarator");
  if (declarator && handsBack(nodeAt(declarator, "init"), locals)) {
    return true;
  }
  if (!parent) {
    return false;
  }
  switch (parent.type) {
    case "ExportSpecifier":
    case "ExportDefaultDeclaration":
    case "FunctionDeclaration":
    case "FunctionExpression":
      return true;
    case "VariableDeclarator":
      // `const Button = forwardRef(…)`.
      return nodeAt(parent, "id") === node;
    case "MemberExpression":
    case "Property":
      // `Button.displayName`, and a key of that name.
      return (
        (parent.type === "MemberExpression" &&
          nodeAt(parent, "object") === node) ||
        (!(parent.computed || parent.shorthand) &&
          nodeAt(parent, parent.type === "Property" ? "key" : "property") ===
            node)
      );
    default:
      return false;
  }
}

/** Whether a component named in an options object only registers it for the template (Vue's `components: { Button }`). */
const registers = (path: readonly Node[]): boolean =>
  path.some(
    (node) =>
      node.type === "Property" && nameOf(nodeAt(node, "key")) === "components"
  );

/** A component handed on as a value at the end of `path`: the call it makes there, the place where what calls it isn't told, or null where it is none. */
function valueUse(
  code: Code,
  path: readonly Node[]
): ComponentCall | Untold | null {
  const node = path.at(-1) as Node;
  const parent = path.at(-2) as Node;
  const at = path.findLastIndex(
    (one) => one.type === "SvelteComponent" || isComponentTag(one)
  );
  const tag = path[at];
  const attribute = path.find(
    (one) => attributeName(one) === "is" && one.type.includes("Attribute")
  );
  const drawn = tag ? nodeAt(tag, "expression") : null;
  if (tag && ((drawn && path.includes(drawn)) || attribute)) {
    // `<svelte:component this={Button}>`, `<component :is="Button">`.
    return { code, given: null, path: path.slice(0, at + 1) };
  }
  if (registers(path)) {
    return null;
  }
  if (parent.type === "CallExpression") {
    const [first, ...rest] = listAt(parent, "arguments");
    // `mount(App, { props })`, `h(Button, { class })`.
    if (
      first === node &&
      DRAWS.has(calleeName(parent)) &&
      rest.every((one) => bare(one)?.type !== "Identifier")
    ) {
      return { code, given: rest, path: path.slice(0, -1) };
    }
  }
  if (
    STORY_FILE.test(code.file) &&
    parent.type === "Property" &&
    nameOf(nodeAt(parent, "key")) === "component"
  ) {
    return {
      code,
      given: nodesOfType(code, "ObjectExpression"),
      path: path.slice(0, -2),
    };
  }
  return placeIn(code, node.start);
}

/** Whether the node at the end of `path` names the component as a value: by its name, or as a module's member (`Sidebar.MenuButton`). */
function namesValue(
  path: readonly Node[],
  locals: ReadonlyMap<string, Local>,
  known: Known
): boolean {
  const node = path.at(-1) as Node;
  if (node.type === "MemberExpression") {
    return (
      locals.get(nameOf(nodeAt(node, "object")) ?? "") === "module" &&
      known.names.has(nameOf(nodeAt(node, "property")) ?? "")
    );
  }
  const is =
    node.type === "Identifier" ? locals.get(nameOf(node) ?? "") : undefined;
  return is !== undefined && is !== "module" && !onlyNames(path, locals);
}

/** What the tag at the end of `path` is of the component: a call of it, a place that isn't told, or null for another's. */
const tagUse = Effect.fnUntraced(function* (
  code: Code,
  path: readonly Node[],
  locals: ReadonlyMap<string, Local>,
  known: Known
): Effect.fn.Return<ComponentCall | Untold | null, never, TuneProject> {
  const tag = path.at(-1) as Node;
  const is = yield* tagIs(code, tag, locals, known);
  if (!is) {
    return null;
  }
  const call = { code, given: null, path: path.slice() };
  if (is === "component") {
    return call;
  }
  const called = yield* calledAt(call);
  if (called.length === 0) {
    return placeIn(code, tag.start);
  }
  const { file, fn } = known.of;
  return called.some((one) => one.fn === fn && one.file === file) ? call : null;
});

/** The uses of the component in one file. */
const usesIn = Effect.fnUntraced(function* (code: Code, known: Known) {
  const out: ComponentUses = { calls: [], untold: [] };
  const locals = yield* localsOf(code, known);
  for (const path of pathsOf(code)) {
    let use: ComponentCall | Untold | null = null;
    if (isComponentTag(path.at(-1) as Node)) {
      use = yield* tagUse(code, path, locals, known);
    } else if (namesValue(path, locals, known)) {
      use = valueUse(code, path);
    } else if (yield* handsModule(code, path, locals, known)) {
      use = placeIn(code, path.at(-1)?.start ?? 0);
    }
    if (use && "path" in use) {
      out.calls.push(use);
    } else if (use) {
      out.untold.push(use);
    }
  }
  return out;
});

/** Every use of component `of` in the project ({@link ComponentUses}). */
export const usesOfComponent = Effect.fn("usesOfComponent")(function* (
  of: Component
) {
  const project = yield* TuneProject;
  const key = [project.root, of.file, of.fn?.start ?? ""].join("\0");
  const had = kept.get(key);
  if (had) {
    return had;
  }
  const out: ComponentUses = { calls: [], untold: [] };
  const code = yield* project
    .read(of.file)
    .pipe(Effect.orElseSucceed(() => null));
  const known = code ? yield* knownOf(of, code) : null;
  if (code && of.fn && known?.bound.size === 0) {
    // A function no name of its file's top level holds: what calls it isn't told.
    out.untold.push(placeIn(code, of.fn.start));
  } else if (known) {
    for (const file of naming(project.root, known)) {
      const read = yield* project
        .read(file)
        .pipe(Effect.orElseSucceed(() => null));
      if (read) {
        const { calls, untold } = yield* usesIn(read, known);
        out.calls.push(...calls);
        out.untold.push(...untold);
      } else {
        out.untold.push({ file, line: null });
      }
    }
  }
  kept.set(key, out);
  return out;
});
