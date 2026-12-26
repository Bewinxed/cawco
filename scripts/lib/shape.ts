/**
 * A file's shape: for each name it exports, what of its text that name's type
 * can follow from. A name with the same text in two versions of a file, over
 * names its imports keep, gives every importer the same type, so a change is
 * judged only where a type it moved is read (lib/reach.ts).
 *
 * Of a name, that is the statement that exports it, and every other at the
 * file's top whose name it says, or one of those says, and so on. Of each,
 * its tokens (no comment, no space) but for the body of a function that says
 * what it returns: TypeScript types it by its signature, and the body reaches
 * nobody. A body whose return is inferred stays, as its type is read off it,
 * and a constructor's, which can type a property no one declared.
 *
 * What is written to a variable decides whether what was narrowed of it still
 * holds, at the top and inside any function. So a statement at the top that
 * declares nothing stays with what it names, and each name said is said again
 * where anything in the file writes to it.
 *
 * A component exports its props, what its scripts export, and, in Svelte 4's
 * syntax or by a snippet its module exports, some of its markup: one with any
 * of that is one name, its whole text. So is a file TypeScript reads types
 * from that holds no TypeScript (JSON, JavaScript with its JSDoc).
 */
import ts from "typescript";
import { keptByText } from "./kept-by-text";
import { parsedScripts } from "./parse-source";

/** Every name of a module at once: a namespace, an `import()`, a file kept whole. */
export const EVERY = "*";

/** What stands before a name a file declares for every other, imported or not (`declare global`, a module's interface added to), among the names it exports: then the word a file says to read it, {@link EVERY} for one with none. */
export const AMBIENT = "declare ";

/** What one exported name's type follows from. */
interface NameShape {
  /** Its own statements' tokens. */
  text: string;
  /** The names it reads of each module, by the specifier that names it. */
  uses: Record<string, string[]>;
}

/** What a file exports, and what it reads of others. */
export interface Shape {
  /** Every name it reads of each module, wherever it reads it. */
  imports: Record<string, string[]>;
  names: Record<string, NameShape>;
  /** The modules whose every name it exports on (`export * from`). */
  stars: string[];
}

const TYPESCRIPT = /\.[cm]?tsx?$/u;
const SVELTE = /\.svelte$/u;
/** What makes a component's markup part of its type: a slot, an event forwarded or dispatched, a name its module exports from the markup. */
const TYPED_BY_MARKUP =
  /<slot\b|\bon:[a-z]|\bexport\s*\{|createEventDispatcher/u;
const SCRIPT_TAG = /<script\b[^>]*>/gu;
/** `/// <reference …>`: a comment to the scanner, a type's source to the checker. */
const DIRECTIVE = /^\/\/\/.*$/gmu;
/** What a component's props, and Svelte 4's types of them, are named by. */
const PROPS = /^\$(?:props|\$)/u;

/** The body of `node` that no other file's types follow from, if it has one. */
const hiddenBody = (node: ts.Node): ts.Node | undefined =>
  (ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isGetAccessorDeclaration(node)) &&
  node.type
    ? node.body
    : undefined;

/** Every name in `node`, into `names`. */
const namesIn = (node: ts.Node, names: Set<string>): void => {
  if (ts.isIdentifier(node)) {
    names.add(node.text);
  }
  ts.forEachChild(node, (child) => namesIn(child, names));
};

/** What `node` writes to, when it is a write: the names on its left. */
const target = (node: ts.Node): ts.Node | undefined => {
  if (ts.isBinaryExpression(node)) {
    const { kind } = node.operatorToken;
    return kind >= ts.SyntaxKind.FirstAssignment &&
      kind <= ts.SyntaxKind.LastAssignment
      ? node.left
      : undefined;
  }
  if (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) {
    return ts.isIdentifier(node.operand) ? node.operand : undefined;
  }
  return (ts.isForOfStatement(node) || ts.isForInStatement(node)) &&
    !ts.isVariableDeclarationList(node.initializer)
    ? node.initializer
    : undefined;
};

/** The names anything in `node` writes to, into `names`. */
const writtenIn = (node: ts.Node, names: Set<string>): void => {
  const to = target(node);
  if (to) {
    namesIn(to, names);
  }
  ts.forEachChild(node, (child) => writtenIn(child, names));
};

/** A name an import binds: the module, and which of its names (`*` for all of them). */
interface Binding {
  from: string;
  name: string;
}

/** One statement at a file's top that is no import. */
interface Statement {
  /** The names it declares; none for one that only runs. */
  declares: string[];
  /** The names it exports. */
  exports: string[];
  /** The modules it names whole (`import("x")`, in a type or a call). */
  modules: string[];
  /** The names it says, its hidden bodies' left out. */
  says: Set<string>;
  tokens: string[];
}

const has = (node: ts.Node, kind: ts.SyntaxKind): boolean =>
  ts.canHaveModifiers(node) &&
  (ts.getModifiers(node) ?? []).some((one) => one.kind === kind);

const declaredBy = (node: ts.Node): string[] => {
  const names = new Set<string>();
  if (ts.isVariableStatement(node)) {
    for (const { name } of node.declarationList.declarations) {
      namesIn(name, names);
    }
  } else if ("name" in node && node.name) {
    namesIn(node.name as ts.Node, names);
  }
  return [...names];
};

/** Whether `node` declares for files that do not import this one: `declare global`, `declare module "x"`. */
const isAmbient = (node: ts.Statement): node is ts.ModuleDeclaration =>
  ts.isModuleDeclaration(node) &&
  (ts.isStringLiteral(node.name) || node.name.text === "global");

const statementOf = (node: ts.Node, source: ts.SourceFile): Statement => {
  const says = new Set<string>();
  const tokens: string[] = [];
  const modules: string[] = [];
  const visit = (at: ts.Node): void => {
    if (ts.isJSDoc(at)) {
      return;
    }
    if (ts.isIdentifier(at)) {
      says.add(at.text);
    } else if (ts.isStringLiteral(at) && isModuleName(at)) {
      modules.push(at.text);
    }
    const children = at.getChildren(source);
    if (children.length === 0) {
      tokens.push(at.getText(source));
      return;
    }
    const hidden = hiddenBody(at);
    for (const child of children) {
      if (child === hidden) {
        tokens.push("{…}");
      } else {
        visit(child);
      }
    }
  };
  visit(node);
  const declares = declaredBy(node);
  let exports: string[] = [];
  if (ts.isExportAssignment(node) || has(node, ts.SyntaxKind.DefaultKeyword)) {
    exports = ["default"];
  } else if (has(node, ts.SyntaxKind.ExportKeyword)) {
    exports = declares;
  }
  return { declares, exports, modules, says, tokens };
};

/** Whether `literal` names a module where it stands: `import("x")`, as a type or a call. */
const isModuleName = (literal: ts.StringLiteral): boolean =>
  (ts.isLiteralTypeNode(literal.parent) &&
    ts.isImportTypeNode(literal.parent.parent)) ||
  (ts.isCallExpression(literal.parent) &&
    literal.parent.expression.kind === ts.SyntaxKind.ImportKeyword);

/** The words a file says to read what `node`, in an ambient declaration, declares: its name, or what a computed one is written with. */
const wordsOf = (node: ts.Node): string[] => {
  const words = new Set<string>();
  if (ts.isVariableStatement(node)) {
    return declaredBy(node);
  }
  const name = "name" in node ? (node.name as ts.Node | undefined) : undefined;
  if (name && ts.isStringLiteral(name)) {
    return [name.text];
  }
  if (name) {
    namesIn(name, words);
  }
  return [...words];
};

/** Each thing an ambient declaration gives every file, by the words that read it: an interface's members, a namespace's, and any other declaration whole. */
const globalsOf = (node: ts.ModuleDeclaration): [string, ts.Node][] => {
  // A module declared whole, in a file that is no module itself.
  if (
    ts.isStringLiteral(node.name) &&
    !ts.isExternalModule(node.getSourceFile())
  ) {
    return [[EVERY, node]];
  }
  const statements =
    node.body && ts.isModuleBlock(node.body) ? node.body.statements : [];
  return statements.flatMap((one): [string, ts.Node][] => {
    if (ts.isModuleDeclaration(one)) {
      return globalsOf(one);
    }
    const parts = ts.isInterfaceDeclaration(one) ? one.members : [one];
    return parts.flatMap((part) => {
      // A call, an index: read by the name of what holds it.
      const own = wordsOf(part);
      return (own.length > 0 ? own : wordsOf(one)).map(
        (word): [string, ts.Node] => [word, part]
      );
    });
  });
};

/** What `node`, an import, binds, by the name it is said by here. */
const bindingsOf = (node: ts.ImportDeclaration): [string, Binding][] => {
  const from = (node.moduleSpecifier as ts.StringLiteral).text;
  const clause = node.importClause;
  const named = clause?.namedBindings;
  return [
    ...(clause?.name
      ? [[clause.name.text, { from, name: "default" }] as [string, Binding]]
      : []),
    ...(named && ts.isNamespaceImport(named)
      ? [[named.name.text, { from, name: EVERY }] as [string, Binding]]
      : []),
    ...(named && ts.isNamedImports(named)
      ? named.elements.map(({ name, propertyName }): [string, Binding] => [
          name.text,
          { from, name: (propertyName ?? name).text },
        ])
      : []),
  ];
};

const add = (uses: Record<string, string[]>, { from, name }: Binding): void => {
  const names = uses[from] ?? [];
  uses[from] = names.includes(name) ? names : [...names, name];
};

/** What several statements type together. */
const joined = (parts: readonly NameShape[]): NameShape => {
  const uses: NameShape["uses"] = {};
  for (const [from, used] of parts.flatMap((part) =>
    Object.entries(part.uses)
  )) {
    for (const name of used) {
      add(uses, { from, name });
    }
  }
  return { text: parts.map(({ text }) => text).join("\n"), uses };
};

/** The shape of a file read whole: every name at once, over all it imports. */
const wholeShape = (text: string, imports: Shape["imports"]): Shape => ({
  imports,
  names: { [EVERY]: { text, uses: imports } },
  stars: [],
});

/** A file's top level, read once. */
interface Top {
  bindings: Map<string, Binding>;
  imports: Shape["imports"];
  /** `export { a as b }`: the name said here for each name exported. */
  listed: [string, string][];
  names: Shape["names"];
  stars: string[];
  statements: Statement[];
}

/** What `node`, an export of names said here or in another module, gives, into `top`. */
const readExport = (node: ts.ExportDeclaration, top: Top): void => {
  const from =
    node.moduleSpecifier && (node.moduleSpecifier as ts.StringLiteral).text;
  const clause = node.exportClause;
  if (from !== undefined) {
    add(top.imports, { from, name: EVERY });
  }
  if (!clause) {
    top.stars.push(from ?? "");
    return;
  }
  if (ts.isNamespaceExport(clause)) {
    const uses = { [from ?? ""]: [EVERY] };
    top.names[clause.name.text] = { text: "* as", uses };
    return;
  }
  for (const { name, propertyName } of clause.elements) {
    const own = (propertyName ?? name).text;
    if (from === undefined) {
      top.listed.push([name.text, own]);
    } else {
      top.names[name.text] = { text: own, uses: { [from]: [own] } };
    }
  }
};

/** A module named whole where a file calls it or types by it, in a body or a component's markup too. */
const LOADED = /\bimport\s*\(\s*["']([^"'\n]+)["']/gu;

const readTop = (source: ts.SourceFile, text: string): Top => {
  const top: Top = {
    bindings: new Map(),
    imports: {},
    listed: [],
    names: {},
    stars: [],
    statements: [],
  };
  for (const node of source.statements) {
    if (ts.isImportDeclaration(node)) {
      for (const [name, binding] of bindingsOf(node)) {
        top.bindings.set(name, binding);
        add(top.imports, binding);
      }
    } else if (ts.isExportDeclaration(node)) {
      readExport(node, top);
    } else {
      top.statements.push(statementOf(node, source));
    }
  }
  for (const [, from] of text.matchAll(LOADED)) {
    add(top.imports, { from: from as string, name: EVERY });
  }
  return top;
};

/** What a type follows from: the statements kept, and every name one of them says. */
interface Followed {
  kept: Set<Statement>;
  said: Set<string>;
}

/** Follows a type from the statement that gives it, or a name said for it, through `statements`: to each that declares, or changes, a name one of them says. */
const followerIn = (
  statements: readonly Statement[]
): ((root: Statement | string) => Followed) => {
  const declaring = new Map<string, Statement[]>();
  for (const one of statements) {
    for (const name of one.declares) {
      declaring.set(name, [...(declaring.get(name) ?? []), one]);
    }
  }
  const running = statements.filter(({ declares }) => declares.length === 0);
  const about = (name: string): Statement[] => [
    ...(declaring.get(name) ?? []),
    ...running.filter(({ says }) => says.has(name)),
  ];
  return (root) => {
    const kept = new Set<Statement>();
    const said = new Set<string>();
    const say = (word: string): void => {
      if (!said.has(word)) {
        said.add(word);
        for (const more of about(word)) {
          kept.add(more);
        }
      }
    };
    if (typeof root === "string") {
      say(root);
    } else {
      kept.add(root);
    }
    // A set hands on what is added to it as it is walked.
    for (const one of kept) {
      for (const word of [...one.declares, ...one.says]) {
        say(word);
      }
    }
    return { kept, said };
  };
};

/** Makes the shape of a name of `top`'s, from the statement that gives it or the name said for it there. */
const shaperOf = (
  { bindings, statements }: Top,
  written: ReadonlySet<string>
): ((name: string, root: Statement | string) => NameShape) => {
  const follow = followerIn(statements);
  return (name, root) => {
    const { kept, said } = follow(root);
    const bound = [...said].flatMap((word): [string, Binding][] => {
      const binding = bindings.get(word);
      return binding ? [[word, binding]] : [];
    });
    const uses: NameShape["uses"] = {};
    for (const [, binding] of bound) {
      add(uses, binding);
    }
    for (const from of [...kept].flatMap(({ modules }) => modules)) {
      add(uses, { from, name: EVERY });
    }
    return {
      text: [
        name,
        ...(typeof root === "string" ? [root] : root.tokens),
        // In their order: a statement's place decides what it narrows.
        ...statements
          .filter((one) => one !== root && kept.has(one))
          .flatMap(({ tokens }) => tokens),
        ...[...written].filter((word) => said.has(word)).sort(),
        ...bound
          .map(([word, binding]) => `${word}=${binding.from}#${binding.name}`)
          .sort(),
      ].join("\n"),
      uses,
    };
  };
};

/** Adds `more` to what `names` has of `name`. */
const give = (names: Shape["names"], name: string, more: NameShape): void => {
  names[name] = Object.hasOwn(names, name)
    ? joined([names[name] as NameShape, more])
    : more;
};

const readShape = (file: string, text: string): Shape => {
  const component = SVELTE.test(file);
  if (!(component || TYPESCRIPT.test(file))) {
    return wholeShape(text, {});
  }
  const source = parsedScripts(file, text);
  const top = readTop(source, text);
  const { imports, listed, names, stars, statements } = top;
  if (component && TYPED_BY_MARKUP.test(text)) {
    return wholeShape(text, imports);
  }
  const written = new Set<string>();
  writtenIn(source, written);
  const shapeOfName = shaperOf(top, written);
  for (const one of statements) {
    for (const name of one.exports) {
      give(names, name, shapeOfName(name, one));
    }
    // The component itself: its props, and what its instance exports.
    if (
      component &&
      (one.exports.length > 0 || [...one.says].some((name) => PROPS.test(name)))
    ) {
      give(names, "default", shapeOfName("default", one));
    }
  }
  for (const [name, own] of listed) {
    names[name] = shapeOfName(name, own);
  }
  for (const [word, node] of source.statements
    .filter(isAmbient)
    .flatMap(globalsOf)) {
    const name = `${AMBIENT}${word}`;
    give(names, name, shapeOfName(name, statementOf(node, source)));
  }
  // A script's own settings (its language, a referenced type) are every name's.
  const settings = text.match(component ? SCRIPT_TAG : DIRECTIVE) ?? [];
  for (const shape of Object.values(names)) {
    shape.text = [...settings, shape.text].join("\n");
  }
  return { imports, names, stars };
};

/** The shape of `file` as `text` has it. */
export const shapeOf = keptByText(
  "shapes",
  ["shape.ts", "parse-source.ts"],
  readShape
);
