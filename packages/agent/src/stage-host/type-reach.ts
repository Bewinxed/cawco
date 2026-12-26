/**
 * What a component's props type stands on, read before TypeScript is given
 * any of it (docgen.ts `svelteDoc`). A program loads every module an import
 * names, whatever is taken from it: the props of a card that mounts a
 * conversation built one of 3,600 files, 12 CPU-seconds and 0.9 GB, to say
 * seven names and their types. The type itself names a handful of
 * declarations, each of which names a few more.
 *
 * So those are followed, by name: from what is asked of a module to the
 * declarations that make it, to the names these say in turn, to the modules
 * those are imported from ({@link typeReach}). Every other import is blanked
 * in the text the program parses ({@link withoutUnread}), and what it brought
 * is never loaded.
 *
 * It follows more than a type needs where it can't tell, and never less: a
 * name counts wherever it stands, shadowed or not; what is inferred (a
 * variable or a function with no type written) is followed through its code;
 * a module taken whole is read whole; and a package's types, whose own files
 * name one another in ways of their own, are left to the program.
 */
import { sep } from "node:path";
import type TS from "typescript";
import type { Ts } from "./compiler";

/** A name a declaration says, and the member of it that is taken, where one is (`tokens.Color`). */
interface Said {
  member?: string;
  name: string;
}

/** Where a local name of a module comes from: another module's export `name`, `*` the module itself. */
interface Imported {
  from: TS.ImportDeclaration;
  name: string;
}

/** How each name of a module is made. */
interface Module {
  /** Each `export * from`. */
  everything: TS.ExportDeclaration[];
  /** Each exported name that is another of the module's, or of another module's (`from`). */
  exported: Map<string, { from?: TS.ExportDeclaration; name: string }>;
  imported: Map<string, Imported>;
  /** Each declaration of a name at the module's top, or, in a component's, in its render function. */
  made: Map<string, TS.Node[]>;
}

/** Each module a type stands on, by its name in the program, with the imports and re-exports of it that are followed. */
export type TypeReach = ReadonlyMap<string, ReadonlySet<TS.Node>>;

const DECLARATIONS = /\.d\.[cm]?ts$/u;
const isPackage = (file: string): boolean =>
  file.includes(`${sep}node_modules${sep}`) || DECLARATIONS.test(file);

/** The parts of `node` its type may turn on: of what has its type written, that type and never its code; of a member, never its name. */
function partsOf(ts: Ts, node: TS.Node): readonly (TS.Node | undefined)[] {
  if (ts.isFunctionLike(node)) {
    const isInferred = !(node.type || ts.isConstructorDeclaration(node));
    return [
      ...(node.typeParameters ?? []),
      ...node.parameters,
      node.type,
      isInferred && "body" in node ? node.body : undefined,
    ];
  }
  if (
    ts.isVariableDeclaration(node) ||
    ts.isParameter(node) ||
    ts.isPropertyDeclaration(node)
  ) {
    // Its own name only where it takes others apart, whose defaults are code.
    const taken = ts.isIdentifier(node.name) ? undefined : node.name;
    return [taken, node.type ?? node.initializer];
  }
  if (ts.isPropertySignature(node)) {
    return [node.type];
  }
  if (ts.isPropertyAssignment(node)) {
    return [node.initializer];
  }
  const all: TS.Node[] = [];
  node.forEachChild((one) => {
    all.push(one);
  });
  return all;
}

/** The first name of `name`, a type's or a namespace's with its members. */
function firstName(
  ts: Ts,
  name: TS.EntityName | undefined
): string | undefined {
  let first = name;
  while (first && ts.isQualifiedName(first)) {
    first = first.left;
  }
  return first?.text;
}

/** Every name `node` says that its type may turn on, handed to `say`, and each module it names in place (`import("…").Name`) to `take`. */
function namesIn(
  ts: Ts,
  node: TS.Node,
  say: (said: Said) => void,
  take: (specifier: string, name: string) => void
): void {
  const visit = (at: TS.Node | undefined): void => {
    if (!at) {
      return;
    }
    if (ts.isIdentifier(at)) {
      say({ name: at.text });
      return;
    }
    if (ts.isPropertyAccessExpression(at) || ts.isQualifiedName(at)) {
      const [left, right] = ts.isQualifiedName(at)
        ? [at.left, at.right]
        : [at.expression, at.name];
      if (ts.isIdentifier(left)) {
        say({ name: left.text, member: right.text });
      } else {
        visit(left);
      }
      return;
    }
    if (ts.isImportTypeNode(at)) {
      const { argument, qualifier, typeArguments } = at;
      if (
        ts.isLiteralTypeNode(argument) &&
        ts.isStringLiteral(argument.literal)
      ) {
        take(argument.literal.text, firstName(ts, qualifier) ?? "*");
      }
      typeArguments?.forEach(visit);
      return;
    }
    partsOf(ts, at).forEach(visit);
  };
  visit(node);
}

/** The names `name`, a binding, gives. */
const boundIn = (ts: Ts, name: TS.BindingName): string[] =>
  ts.isIdentifier(name)
    ? [name.text]
    : name.elements.flatMap((one) =>
        ts.isOmittedExpression(one) ? [] : boundIn(ts, one.name)
      );

const isDefault = (ts: Ts, node: TS.Node): boolean =>
  ts.canHaveModifiers(node) &&
  (ts.getModifiers(node) ?? []).some(
    (one) => one.kind === ts.SyntaxKind.DefaultKeyword
  );

/** What import `node` brings into `read`. */
function readImport(ts: Ts, node: TS.ImportDeclaration, read: Module): void {
  const { importClause: clause } = node;
  if (clause?.name) {
    read.imported.set(clause.name.text, { from: node, name: "default" });
  }
  const bindings = clause?.namedBindings;
  if (bindings && ts.isNamespaceImport(bindings)) {
    read.imported.set(bindings.name.text, { from: node, name: "*" });
  } else if (bindings) {
    for (const one of bindings.elements) {
      const { text: name } = one.propertyName ?? one.name;
      read.imported.set(one.name.text, { from: node, name });
    }
  }
}

/** What export list `node` gives out of `read`. */
function readExport(ts: Ts, node: TS.ExportDeclaration, read: Module): void {
  const { exportClause: clause } = node;
  const from = node.moduleSpecifier ? { from: node } : {};
  if (!clause) {
    read.everything.push(node);
  } else if (ts.isNamespaceExport(clause)) {
    read.exported.set(clause.name.text, { ...from, name: "*" });
  } else {
    for (const one of clause.elements) {
      const { text: name } = one.propertyName ?? one.name;
      read.exported.set(one.name.text, { ...from, name });
    }
  }
}

/** Each name statement `node` declares, with what makes it. */
function declaredBy(ts: Ts, node: TS.Statement): [name: string, by: TS.Node][] {
  if (ts.isExportAssignment(node)) {
    return [["default", node.expression]];
  }
  if (ts.isVariableStatement(node)) {
    return node.declarationList.declarations.flatMap((one) =>
      boundIn(ts, one.name).map((name): [string, TS.Node] => [name, one])
    );
  }
  if (
    ts.isFunctionDeclaration(node) ||
    ts.isClassDeclaration(node) ||
    ts.isInterfaceDeclaration(node) ||
    ts.isTypeAliasDeclaration(node) ||
    ts.isEnumDeclaration(node) ||
    ts.isModuleDeclaration(node)
  ) {
    return [
      ...(node.name ? [node.name.text] : []),
      ...(isDefault(ts, node) ? ["default"] : []),
    ].map((name) => [name, node]);
  }
  return [];
}

/** Module `source` read by its names; `render` is what svelte2tsx calls the function a component's script and markup stand in. */
function moduleOf(ts: Ts, source: TS.SourceFile, render: string): Module {
  const read: Module = {
    everything: [],
    exported: new Map(),
    imported: new Map(),
    made: new Map(),
  };
  const make = (name: string, node: TS.Node) => {
    read.made.set(name, [...(read.made.get(name) ?? []), node]);
  };
  const statement = (node: TS.Statement): void => {
    if (ts.isImportDeclaration(node)) {
      readImport(ts, node, read);
      return;
    }
    if (ts.isExportDeclaration(node)) {
      readExport(ts, node, read);
      return;
    }
    if (ts.isFunctionDeclaration(node) && node.name?.text === render) {
      // A component's: what its script declares stands beside the module's own, and what it answers is its type.
      const { body, typeParameters } = node;
      body?.statements.forEach(statement);
      const answers = body?.statements.find((one) => ts.isReturnStatement(one));
      for (const one of [answers ?? node, ...(typeParameters ?? [])]) {
        make(render, one);
      }
      return;
    }
    for (const [name, by] of declaredBy(ts, node)) {
      make(name, by);
    }
  };
  source.statements.forEach(statement);
  return read;
}

/** The imports and re-exports each module is followed through. */
type Followed = Map<string, Set<TS.Node>>;
/** Asks the module `specifier` names from `from` for `name`; `*` for all of it. */
type Ask = (specifier: string, from: string, name: string) => void;

/** Follows what each of `names` of module `at` is made of: the names its declarations say, and, through `ask`, the modules those come from. */
function follow(
  ts: Ts,
  [at, module]: [string, Module],
  names: Iterable<string>,
  followed: Followed,
  ask: Ask
): void {
  const follows = followed.get(at) ?? new Set<TS.Node>();
  followed.set(at, follows);
  const through = (
    node: TS.ExportDeclaration | TS.ImportDeclaration,
    name: string
  ) => {
    follows.add(node);
    const { moduleSpecifier } = node;
    if (moduleSpecifier && ts.isStringLiteral(moduleSpecifier)) {
      ask(moduleSpecifier.text, at, name);
    }
  };
  const seen = new Set<string>();
  const local = ({ member, name }: Said): void => {
    const imported = module.imported.get(name);
    if (imported) {
      const isWhole = imported.name === "*";
      through(imported.from, isWhole ? (member ?? "*") : imported.name);
    }
    if (seen.has(name)) {
      return;
    }
    seen.add(name);
    for (const node of module.made.get(name) ?? []) {
      namesIn(ts, node, local, (specifier, taken) => ask(specifier, at, taken));
    }
  };
  for (const name of names) {
    const exported = module.exported.get(name);
    if (exported?.from) {
      through(exported.from, exported.name);
    } else if (exported || module.made.has(name) || module.imported.has(name)) {
      local({ name: exported?.name ?? name });
    } else {
      for (const one of module.everything) {
        through(one, name);
      }
    }
  }
}

/**
 * Every module of the project's the type of what `file` exports (`names`)
 * stands on. `parse` gives a module's source by its name in the program,
 * undefined for one that is no script of ours to follow; `resolve` names the
 * module an import of one is.
 */
export function typeReach(
  ts: Ts,
  file: string,
  names: string[],
  render: string,
  {
    parse,
    resolve,
  }: {
    parse: (file: string) => TS.SourceFile | undefined;
    resolve: (specifier: string, from: string) => string | undefined;
  }
): TypeReach {
  const modules = new Map<string, Module | null>();
  const followed: Followed = new Map();
  /** What each module was asked for so far. */
  const asked = new Map<string, Set<string>>();
  const queue: { at: string; name: string }[] = names.map((name) => ({
    at: file,
    name,
  }));
  const ask: Ask = (specifier, from, name) => {
    const at = resolve(specifier, from);
    if (at && !isPackage(at)) {
      queue.push({ at, name });
    }
  };
  // A queue is walked past what is added to it on the way.
  for (const { at, name } of queue) {
    const before = asked.get(at) ?? new Set<string>();
    if (before.has(name) || before.has("*")) {
      continue;
    }
    asked.set(at, before.add(name));
    const source = modules.has(at) ? undefined : parse(at);
    const module =
      modules.get(at) ?? (source ? moduleOf(ts, source, render) : null);
    modules.set(at, module);
    if (!module) {
      continue;
    }
    const wanted =
      name === "*"
        ? [...module.made.keys(), ...module.exported.keys()]
        : [name];
    follow(ts, [at, module], wanted, followed, ask);
    if (name === "*") {
      // All of it is all it gives on, too: a name none of its own is asks each of them.
      follow(ts, [at, module], ["*"], followed, ask);
    }
  }
  return followed;
}

/** Module `source`'s text with every import and re-export blanked that {@link typeReach} doesn't follow; each place in it stays. */
export function withoutUnread(
  ts: Ts,
  source: TS.SourceFile,
  followed: ReadonlySet<TS.Node>
): string {
  let { text } = source;
  for (const node of source.statements) {
    const brings =
      ts.isImportDeclaration(node) ||
      (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined);
    if (brings && !followed.has(node)) {
      const from = node.getStart(source);
      text = `${text.slice(0, from)}${" ".repeat(node.end - from)}${text.slice(node.end)}`;
    }
  }
  return text;
}
