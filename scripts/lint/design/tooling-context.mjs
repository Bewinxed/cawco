// house/no-tooling-context: the product reads what it reads through its
// own path, and no context lets a story swap a stand-in in under it. A
// context the product provides only so a states file's tooling can set it
// (the hub seam's `provideHub`, which only a story's decorator called) is
// such a door: the product carries it, and only tooling ever opens it.
//
// In feature code (feature-code.mjs), this reports a provider the module
// exports when every module that imports it is tooling:
//
// - a function that sets a context: its body calls Svelte's `setContext`,
//   or the setter of a `createContext` the module makes;
// - a `createContext` setter exported itself (`export const [get, set] =
//   createContext()`);
// - a context's key exported, when the modules that pass it to
//   `setContext` are all tooling.
//
// An import is followed through a feature module that re-exports it (a
// barrel); a namespace import, or an `import()` of the module, counts as
// importing every name. A provider no module imports is left to the
// unused-export check. A component that sets a context as it mounts is no
// door: its context is its own children's.
//
// The rule reads every file that could import the module, so it holds
// across files. Under `bun run check`, Golar lints the files the change
// reaches: a change that takes a provider's last feature importer away
// reports at the provider once its own file is linted (`bun run check
// --all` lints every file).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mockFilesOf } from "../../lib/ui-mocks.ts";
import { isFeatureCode } from "./feature-code.mjs";
import { modelOf, walk } from "./model.mjs";

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../.."
);
/** The planted mistakes, from the repository's root: each read as its name alone says it is (feature-code.mjs). */
const CONTEXT_FIXTURES = "scripts/lint/fixtures/dev-hooks/";
/** Where a module's importers live, from the repository's root. */
const SEARCHED = ["apps/dashboard/src", "scripts/lint/fixtures/dev-hooks"];
const SOURCE = /\.(?:ts|svelte)$/u;
const SCRIPT_EXTENSION = /\.(?:ts|js)$/u;

const MESSAGE =
  "A context only tooling provides: product code reads it, and only a states file's fixture, bench or frame sets it, which makes it a door for a stand-in. Give the story its state where the product takes it (the hub fixture's network, a store's own writer) and take the provider out (scripts/lint/design/tooling-context.mjs).";

/** Whether `file` (from the root) is tooling; a planted file is read by its name alone. */
const isToolingFile = (file) =>
  !isFeatureCode(
    file.startsWith(CONTEXT_FIXTURES)
      ? file.slice(CONTEXT_FIXTURES.length)
      : file
  );

/** Whether `file` (from the root) is a module this rule reads: feature code, or a planted one read as its name says. */
export const readsContexts = (file) =>
  (file.startsWith(CONTEXT_FIXTURES) || isFeatureCode(file)) &&
  !isToolingFile(file);

/* ------------------------------------------------------------ the files */

let listed = null;
const texts = new Map();

/** The source files under `dir` (from the root), into `out`. */
function listInto(dir, out) {
  for (const entry of fs.readdirSync(path.join(ROOT, dir), {
    withFileTypes: true,
  })) {
    const at = `${dir}/${entry.name}`;
    if (entry.isDirectory() && entry.name !== "node_modules") {
      listInto(at, out);
    } else if (entry.isFile() && SOURCE.test(entry.name)) {
      out.push(at);
    }
  }
  return out;
}

/** Every source file under {@link SEARCHED} and every mock file, from the root, listed once a run. */
const sources = () => {
  listed ??= [
    ...SEARCHED.flatMap((dir) => listInto(dir, [])),
    ...mockFilesOf(["apps/dashboard/src/**/*"]).filter((file) =>
      SOURCE.test(file)
    ),
  ];
  return listed;
};

const textOf = (file) => {
  if (!texts.has(file)) {
    texts.set(file, fs.readFileSync(path.join(ROOT, file), "utf8"));
  }
  return texts.get(file);
};

const modelAt = (file) => modelOf(path.join(ROOT, file));

/** A module's key: its path without `.ts` or `.js`, as an import names it. */
const keyOf = (file) => file.replace(SCRIPT_EXTENSION, "");

/** The module key an import specifier written in `file` names, or null for a package. */
function moduleOf(file, specifier) {
  if (specifier.startsWith("#lib/") || specifier.startsWith("$lib/")) {
    return keyOf(`apps/dashboard/src/lib/${specifier.slice(5)}`);
  }
  if (specifier.startsWith(".")) {
    return keyOf(path.posix.join(path.posix.dirname(file), specifier));
  }
  return null;
}

/** Whether `named` (a module key an import names) is the module `key`, a folder naming its index. */
const names = (named, key) => named === key || `${named}/index` === key;

const rootsOf = (model) =>
  model.kind === "svelte"
    ? [model.ast.module, model.ast.instance].filter(Boolean)
    : [model.ast];

/** Every node of a model's scripts, with its parent. */
const eachNode = (model, visit) => {
  for (const root of rootsOf(model)) {
    walk(root, visit);
  }
};

/* ---------------------------------------------------------- the imports */

const nameOf = (id) => id.name ?? id.value;

/** Whether an import or re-export node takes every name of its module: a namespace, an `import()`, an `export *`. */
const takesAll = (node) =>
  node.type === "ImportExpression" ||
  node.type === "ExportAllDeclaration" ||
  (node.specifiers ?? []).some((s) => s.type === "ImportNamespaceSpecifier");

/** The local names an import node takes `name` as. */
const localsOf = (node, name) =>
  (node.specifiers ?? [])
    .filter((s) => s.type === "ImportSpecifier" && nameOf(s.imported) === name)
    .map((s) => s.local.name);

/** The names a re-export node gives `name` as. */
function reexportsOf(node, name) {
  if (node.type === "ExportAllDeclaration") {
    return [node.exported ? nameOf(node.exported) : name];
  }
  return (node.specifiers ?? [])
    .filter((s) => s.type === "ExportSpecifier" && nameOf(s.local) === name)
    .map((s) => nameOf(s.exported));
}

/**
 * How `file` imports module `key`: the local names it takes `name` as, and
 * whether it takes every name (a namespace, an `import()`); the names it
 * re-exports `name` as.
 */
function importOf(file, key, name) {
  const nodes = [];
  eachNode(modelAt(file), (node) => {
    const source = node.source?.value;
    const named = typeof source === "string" ? moduleOf(file, source) : null;
    if (named && names(named, key)) {
      nodes.push(node);
    }
  });
  return {
    all: nodes.some(takesAll),
    locals: nodes.flatMap((node) => localsOf(node, name)),
    reexports: nodes.flatMap((node) => reexportsOf(node, name)),
  };
}

/** The text a file that names module `key` holds: its file's name, or its folder's for an index. */
const mentionOf = (key) =>
  path.posix.basename(key.endsWith("/index") ? path.posix.dirname(key) : key);

/**
 * The modules that import `name` from `key` (a module key), through any
 * feature module that re-exports it: each with the local names it took.
 */
function importersOf(key, name, seen = new Set()) {
  const tag = `${key}#${name}`;
  if (seen.has(tag)) {
    return [];
  }
  seen.add(tag);
  const mention = mentionOf(key);
  const out = [];
  for (const file of sources()) {
    if (keyOf(file) === key || !textOf(file).includes(mention)) {
      continue;
    }
    const found = importOf(file, key, name);
    if (found.all || found.locals.length > 0) {
      out.push({ file, all: found.all, locals: found.locals });
    }
    if (!isToolingFile(file)) {
      for (const as of found.reexports) {
        out.push(...importersOf(keyOf(file), as, seen));
      }
    }
  }
  return out;
}

/* ------------------------------------------------------- the providers */

/** The local names a model imports from "svelte" as `setContext` and `createContext`. */
function svelteNames(model) {
  const set = new Set();
  const create = new Set();
  eachNode(model, (node) => {
    if (node.type !== "ImportDeclaration" || node.source.value !== "svelte") {
      return;
    }
    for (const spec of node.specifiers) {
      const imported = spec.imported?.name;
      if (imported === "setContext") {
        set.add(spec.local.name);
      } else if (imported === "createContext") {
        create.add(spec.local.name);
      }
    }
  });
  return { set, create };
}

/** Whether `node` calls a function named in `callees`. */
const calls = (node, callees) =>
  node?.type === "CallExpression" &&
  node.callee.type === "Identifier" &&
  callees.has(node.callee.name);

/** Whether `node` calls one of `setters`, anywhere under it. */
function callsAny(node, setters) {
  let found = false;
  walk(node, (inner) => {
    found ||= calls(inner, setters);
  });
  return found;
}

/** The setter a `const [get, set] = createContext()` binds, or null. */
function tupleSetterOf(node, create) {
  if (
    node.type !== "VariableDeclarator" ||
    node.id.type !== "ArrayPattern" ||
    !calls(node.init, create)
  ) {
    return null;
  }
  const [, setter] = node.id.elements;
  return setter?.type === "Identifier" ? setter : null;
}

/** A local function a declaration binds, as its name and the function, or null. */
function functionNamed(node) {
  if (node.type === "FunctionDeclaration" && node.id) {
    return [node.id.name, node];
  }
  const init = node.type === "VariableDeclarator" ? node.init : null;
  return node.id?.type === "Identifier" &&
    (init?.type === "ArrowFunctionExpression" ||
      init?.type === "FunctionExpression")
    ? [node.id.name, init]
    : null;
}

/**
 * What a model holds of contexts: its local functions, the setters of its
 * own `createContext`s, and the names it passes to `setContext` or
 * `getContext` as a key.
 */
function contextsOf(model, { set, create }) {
  const functions = new Map();
  const tupleSetters = new Set();
  const keys = new Set();
  const keyed = new Set([...set, "getContext"]);
  eachNode(model, (node) => {
    const fn = functionNamed(node);
    if (fn) {
      functions.set(...fn);
    }
    const setter = tupleSetterOf(node, create);
    if (setter) {
      tupleSetters.add(setter.name);
    }
    if (calls(node, keyed) && node.arguments[0]?.type === "Identifier") {
      keys.add(node.arguments[0].name);
    }
  });
  return { functions, tupleSetters, keys };
}

/** The names a variable declarator binds: its identifier, or an array pattern's. */
const declaratorNames = (d) => {
  if (d.id.type === "ArrayPattern") {
    return d.id.elements.filter((e) => e?.type === "Identifier");
  }
  return d.id.type === "Identifier" ? [d.id] : [];
};

/** The names an exported declaration binds, each its node. */
function declaredNames(declaration) {
  if (declaration?.type === "FunctionDeclaration") {
    return declaration.id ? [declaration.id] : [];
  }
  return declaration?.type === "VariableDeclaration"
    ? declaration.declarations.flatMap(declaratorNames)
    : [];
}

/** Each name a model exports of its own: the local, the exported name, and where. */
function exportsOf(model) {
  const out = [];
  eachNode(model, (node) => {
    if (node.type !== "ExportNamedDeclaration" || node.source) {
      return;
    }
    for (const id of declaredNames(node.declaration)) {
      out.push({ local: id.name, name: id.name, at: id });
    }
    for (const spec of node.specifiers ?? []) {
      out.push({
        local: spec.local.name,
        name: nameOf(spec.exported),
        at: spec,
      });
    }
  });
  return out;
}

/**
 * What `model` exports that provides a context: each by its exported name
 * and its local one, where to report it, and whether it is a key (its
 * importers set it) or a setter (they call it).
 */
function providersOf(model) {
  const svelte = svelteNames(model);
  if (svelte.set.size === 0 && svelte.create.size === 0) {
    return [];
  }
  const { functions, tupleSetters, keys } = contextsOf(model, svelte);
  const setters = new Set([...svelte.set, ...tupleSetters]);
  const sets = (local) =>
    tupleSetters.has(local) ||
    (functions.has(local) && callsAny(functions.get(local).body, setters));
  return exportsOf(model).flatMap((one) => {
    if (sets(one.local)) {
      return [{ ...one, key: false }];
    }
    return keys.has(one.local) ? [{ ...one, key: true }] : [];
  });
}

/** Whether `file` passes one of `locals` to `setContext` as its key. */
function setsKey(file, locals) {
  const model = modelAt(file);
  const { set } = svelteNames(model);
  let found = false;
  eachNode(model, (node) => {
    found ||=
      calls(node, set) &&
      node.arguments[0]?.type === "Identifier" &&
      locals.includes(node.arguments[0].name);
  });
  return found;
}

/** The modules that provide `one` (an export of `file`): its setter's callers, or those that set its key; the module itself where it does. */
function providersFrom(file, one) {
  const own = one.key
    ? setsKey(file, [one.local])
    : callsAny(modelAt(file).ast, new Set([one.local]));
  if (own) {
    return [{ file, all: false, locals: [one.local] }];
  }
  const importers = importersOf(keyOf(file), one.name);
  return one.key
    ? importers.filter((im) => im.all || setsKey(im.file, im.locals))
    : importers;
}

export function toolingContexts(model, { file }) {
  return providersOf(model).flatMap((one) => {
    const providers = providersFrom(file, one);
    return providers.length > 0 &&
      providers.every((im) => isToolingFile(im.file))
      ? [{ start: one.at.start, end: one.at.end, message: MESSAGE }]
      : [];
  });
}
