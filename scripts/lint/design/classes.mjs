// Where a file writes classes, and which classes it writes there: the class
// sites every design rule reads (apps/dashboard's former
// eslint-plugin-house.mjs reader, and @shadcn/lint's class sites, on Svelte's
// own AST).
//
// A site is one place that hands an element its classes: a `class` (or any
// `*class*`) attribute, a `class:x` directive, or a class helper call in a
// script (`cn`, `clsx`, …, and the `tv`/`cva` recipes) that no markup class
// site holds. Each class read there is an entry with its place in the file
// and the branches it is on: two entries whose `tags` give one axis
// different values never stand together (the two sides of a ternary, two
// values of one recipe variant, two recipe slots). What a site holds that
// cannot be read as classes (a value from a call, a `let`, a prop, an import)
// is `unresolved`.
//
// A site on a component names it when the component is the design system's:
// imported from `#lib/components/` (@shadcn/lint's `componentImports`
// setting this dashboard gave it), or a component of the dashboard's own that
// hands its `class` prop to one of those (a wrapper).
import fs from "node:fs";
import path from "node:path";
import { mockFilesOf } from "../../lib/ui-mocks.ts";
import {
  bindingAt,
  eachNode,
  isFile,
  modelOf,
  parentOf,
  parseScript,
  readText,
  SRC_LIB,
} from "./model.mjs";
import { knows, parses, splitVariants, themeClasses } from "./tailwind.mjs";

const MERGERS = new Set([
  "cn",
  "cx",
  "clsx",
  "twMerge",
  "twJoin",
  "classNames",
]);
const RECIPES = new Set(["tv", "cva"]);
const WRAPPERS = new Set([
  "TSAsExpression",
  "TSNonNullExpression",
  "TSSatisfiesExpression",
  "TSTypeAssertion",
  "ParenthesizedExpression",
  "ChainExpression",
]);
const WORD = /\S+/gu;
const LEADING_SPACE = /^\s/u;
const TRAILING_SPACE = /\s$/u;
const LEADING_WORD = /^\S+/u;
const TRAILING_WORD = /\S+$/u;
const CLASS_ATTRIBUTE = /class/iu;
const KIT_IMPORT = /^#lib\/components\//u;

export function calleeName(call) {
  return call.callee?.type === "Identifier" ? call.callee.name : null;
}

export function unwrap(node) {
  let n = node;
  while (n && WRAPPERS.has(n.type)) {
    n = n.expression;
  }
  return n;
}

export function keyOf(property) {
  if (property.computed) {
    return property.key?.type === "Literal" ? String(property.key.value) : null;
  }
  return property.key?.type === "Identifier"
    ? property.key.name
    : String(property.key?.value ?? "");
}

function memberKey(node) {
  if (!node.computed) {
    return node.property.name;
  }
  return node.property.type === "Literal" ? String(node.property.value) : null;
}

const blank = (word) => " ".repeat(word.length);

/* -------------------------------------------------- other modules' values */

const LIB_ALIAS = /^[#$]lib\//u;
const SCRIPT_MODULE = /\.(?:ts|js)$/u;
const JS_EXTENSION = /\.js$/u;
const SVELTE_FILE = /\.svelte$/u;

/** The `.ts`/`.js` module a specifier names, in this repo, or null. */
export function moduleFile(specifier, from) {
  let base = null;
  if (LIB_ALIAS.test(specifier)) {
    base = path.join(SRC_LIB, specifier.slice(5));
  } else if (specifier === "#lib" || specifier === "$lib") {
    base = path.join(SRC_LIB, "index");
  } else if (specifier.startsWith(".")) {
    base = path.resolve(path.dirname(from), specifier);
  }
  if (!base) {
    return null;
  }
  const stem = base.replace(JS_EXTENSION, "");
  const found = [`${stem}.ts`, `${stem}.js`, `${base}/index.ts`].find(isFile);
  return found && SCRIPT_MODULE.test(found) ? found : null;
}

/** The `.svelte` file a specifier names, in this repo, or null. */
export function svelteFile(specifier, from) {
  if (!SVELTE_FILE.test(specifier)) {
    return null;
  }
  const file = LIB_ALIAS.test(specifier)
    ? path.join(SRC_LIB, specifier.slice(5))
    : path.resolve(path.dirname(from), specifier);
  return isFile(file) ? file : null;
}

const moduleExports = new Map();
/** A module's `export const name = …` initialisers, by name. */
function exportedConsts(file) {
  if (!moduleExports.has(file)) {
    const consts = new Map();
    for (const statement of parseScript(readText(file)).body) {
      const declaration =
        statement.type === "ExportNamedDeclaration"
          ? statement.declaration
          : null;
      if (
        declaration?.type === "VariableDeclaration" &&
        declaration.kind === "const"
      ) {
        for (const d of declaration.declarations) {
          if (d.id.type === "Identifier" && d.init) {
            consts.set(d.id.name, d.init);
          }
        }
      }
    }
    moduleExports.set(file, consts);
  }
  return moduleExports.get(file);
}

/* ------------------------------------------------------- flows of values */

/** A read's result before anything is read. */
const emptyRead = () => ({
  entries: [],
  unresolved: [],
  props: new Set(),
  foreign: [],
});

const FUNCTIONS = new Set([
  "ArrowFunctionExpression",
  "FunctionExpression",
  "FunctionDeclaration",
]);
/** Array and string methods whose result holds the classes they are called on. */
const LIST_METHODS = new Set(["join", "filter", "trim", "concat", "toString"]);
/** A key worked out where it is read: any of a map's values. */
const DYNAMIC = "*";
const NESTED = new Set([...FUNCTIONS, "ClassBody"]);

/** The function a binding names in its file: a declaration, or a `const` of a function. */
function functionOf(binding) {
  if (binding?.fn) {
    return binding.fn;
  }
  const init = binding?.kind === "const" ? unwrap(binding.init) : null;
  return FUNCTIONS.has(init?.type) ? init : null;
}

/** What a function returns: its body when it is an expression, else each `return`'s value. */
function returnsOf(fn) {
  if (fn.body?.type !== "BlockStatement") {
    return fn.body ? [fn.body] : [];
  }
  const values = [];
  const walk = (node) => {
    if (!node || typeof node !== "object") {
      return;
    }
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (typeof node.type !== "string" || NESTED.has(node.type)) {
      return;
    }
    if (node.type === "ReturnStatement" && node.argument) {
      values.push(node.argument);
    }
    for (const [k, value] of Object.entries(node)) {
      if (k !== "loc" && value && typeof value === "object") {
        walk(value);
      }
    }
  };
  walk(fn.body.body);
  return values;
}

/** Every call in a file, once. */
function callsIn(model) {
  if (!model.calls) {
    model.calls = [];
    eachNode(model, (node) => {
      if (node.type === "CallExpression") {
        model.calls.push(node);
      }
    });
  }
  return model.calls;
}

/**
 * The calls in a file that hand a function or a snippet its arguments: each
 * call of its name there (a snippet's `{@render}`), or null when it has no
 * name to be called by (a function handed straight to another).
 */
function callsOf(model, owner) {
  let name = null;
  if (owner.type === "SnippetBlock") {
    name = owner.expression;
  } else if (owner.type === "FunctionDeclaration") {
    name = owner.id;
  } else {
    const parent = parentOf(model, owner);
    name =
      parent?.type === "VariableDeclarator" && parent.init === owner
        ? parent.id
        : null;
  }
  if (name?.type !== "Identifier") {
    return null;
  }
  const own = bindingAt(model, name.name, name.start);
  return callsIn(model).filter((call) => {
    const callee = unwrap(call.callee);
    return (
      callee?.type === "Identifier" &&
      callee.name === name.name &&
      bindingAt(model, callee.name, callee.start) === own
    );
  });
}

/**
 * An argument's value at the keys a parameter's destructuring takes it by:
 * undefined when the object leaves a key out (its default stands), null
 * when the argument is no object to read.
 */
function picked(argument, keys) {
  let value = argument;
  for (const key of keys) {
    const object = unwrap(value);
    if (object?.type !== "ObjectExpression") {
      return null;
    }
    const property = object.properties.findLast(
      (p) => p.type === "Property" && keyOf(p) === key
    );
    if (!property) {
      return object.properties.some((p) => p.type !== "Property")
        ? null
        : undefined;
    }
    ({ value } = property);
  }
  return value;
}

/**
 * The prop a binding takes from its component's `$props()`, by the prop's
 * name, with the default it falls back to; null for any other binding.
 */
function propOf(binding, name) {
  const d = binding?.declarator;
  const init = unwrap(d?.init);
  if (
    d?.id.type !== "ObjectPattern" ||
    init?.type !== "CallExpression" ||
    calleeName(init) !== "$props"
  ) {
    return null;
  }
  for (const p of d.id.properties) {
    if (p.type === "RestElement") {
      continue;
    }
    const assigned = p.value?.type === "AssignmentPattern";
    const value = assigned ? p.value.left : p.value;
    if (value?.type === "Identifier" && value.name === name) {
      const key = keyOf(p);
      return key ? { key, fallback: assigned ? p.value.right : null } : null;
    }
  }
  return null;
}

/* ------------------------------------------------------------- the reader */

/**
 * The classes a recipe's own call is handed (`chipVariants({ variant,
 * class: "…" })`): they stand on the element as written.
 */
function handedClasses(call) {
  const [looks] = call.arguments;
  if (looks?.type !== "ObjectExpression") {
    return [];
  }
  return looks.properties
    .filter(
      (property) =>
        property.type === "Property" &&
        CLASS_ATTRIBUTE.test(keyOf(property) ?? "")
    )
    .map((property) => property.value);
}

/**
 * Reads the class strings an expression can produce in `model`. `follow`
 * also reads another module's `export const` a named import is bound to;
 * without it such a value is unresolved. Returns the entries, and the nodes
 * that could not be read as classes.
 */
export function readerFor(model, { follow = true } = {}) {
  const axes = new WeakMap();
  let next = 0;
  const axis = (node) => {
    if (!axes.has(node)) {
      next += 1;
      axes.set(node, `b${next}`);
    }
    return axes.get(node);
  };

  const words = (text, start, tags, out) => {
    for (const m of text.matchAll(WORD)) {
      const from = start + m.index;
      out.entries.push({
        name: m[0],
        start: from,
        end: from + m[0].length,
        tags,
      });
    }
  };

  /** What a name is bound to here: a `const`'s value or another module's `export const`. */
  const resolve = (identifier, seen, local) => {
    const binding = bindingAt(local, identifier.name, identifier.start);
    if (!binding || seen.has(binding)) {
      return null;
    }
    if (binding.kind === "const" && binding.init) {
      return { init: binding.init, binding, model: local, foreign: false };
    }
    if (binding.kind === "import" && follow && local === model) {
      const file = moduleFile(binding.source, local.file);
      const init = file ? exportedConsts(file).get(binding.imported) : null;
      return init ? { init, binding, model: null, foreign: true } : null;
    }
    return null;
  };

  /**
   * A module's export this file reads as classes (`noteForeign`): `key` is
   * the property read by name, DYNAMIC for any of them, null for the whole.
   */
  const noteForeign = (binding, key, out) => {
    const file =
      moduleFile(binding.source, model.file) ??
      svelteFile(binding.source, model.file);
    if (file) {
      out.foreign.push({ file, name: binding.imported, key });
    }
  };

  /**
   * A parameter's value: what each call of its function or `{@render}` of
   * its snippet in this file hands it (each a value of its own), and the
   * default it falls back to.
   */
  const visitParam = (binding, tags, out, seen, local) => {
    const { owner, index, path: keys, fallback } = binding.param;
    const followed = new Set([...seen, binding]);
    if (fallback) {
      visit(fallback, tags, out, followed, local);
    }
    const calls = callsOf(local, owner);
    if (calls === null || keys === null) {
      out.unresolved.push(owner);
      return;
    }
    for (const [i, call] of calls.entries()) {
      const argument = call.arguments[index];
      const value =
        argument?.type === "SpreadElement" ? null : picked(argument, keys);
      if (value === null) {
        out.unresolved.push(argument);
      } else if (value !== undefined) {
        const when = { ...tags, [axis(owner)]: String(i) };
        visit(value, when, out, followed, local);
      }
    }
  };

  /** What a function returns, each a value of its own. */
  const visitReturns = (fn, tags, out, seen, local, at) => {
    if (!FUNCTIONS.has(fn?.type)) {
      out.unresolved.push(at);
      return;
    }
    for (const [i, value] of returnsOf(fn).entries()) {
      visit(value, { ...tags, [axis(fn)]: String(i) }, out, seen, local);
    }
  };

  /** Another module's classes, standing where this file names them (`at`). */
  const visitForeign = (values, tags, out, seen, at) => {
    const inner = emptyRead();
    for (const value of values) {
      visit(value, tags, inner, seen, null);
    }
    for (const entry of inner.entries) {
      out.entries.push({ ...entry, start: at.start, end: at.end });
    }
    if (inner.unresolved.length > 0) {
      out.unresolved.push(at);
    }
  };

  /** A template's own words: a word glued to a value is part of a class, and unresolved. */
  const templateWords = (node, tags, out) => {
    for (const [i, quasi] of node.quasis.entries()) {
      let text = quasi.value.cooked ?? "";
      if (i > 0 && !LEADING_SPACE.test(text) && LEADING_WORD.test(text)) {
        text = text.replace(LEADING_WORD, blank);
        out.unresolved.push(node.expressions[i - 1]);
      }
      const last = i === node.expressions.length;
      if (!(last || TRAILING_SPACE.test(text)) && TRAILING_WORD.test(text)) {
        text = text.replace(TRAILING_WORD, blank);
        out.unresolved.push(node.expressions[i]);
      }
      words(text, quasi.start, tags, out);
    }
  };

  /** The values a call stands for, when it is a known way of passing classes on; null otherwise. */
  const visitKnownCall = (node, tags, out, seen, local) => {
    const name = calleeName(node);
    if (MERGERS.has(name)) {
      for (const argument of node.arguments) {
        visit(argument, tags, out, seen, local);
      }
      return true;
    }
    if (RECIPES.has(name)) {
      visitRecipe(node, name, tags, out, seen, local);
      return true;
    }
    if (name === "$derived") {
      visit(node.arguments[0], tags, out, seen, local);
      return true;
    }
    return false;
  };

  /** A method's call on classes: `$derived.by(fn)` (what it returns), a list joined, filtered or trimmed. */
  const visitMethodCall = (node, tags, out, seen, local) => {
    const callee = unwrap(node.callee);
    const method =
      callee?.type === "MemberExpression" ? memberKey(callee) : null;
    if (method === "by" && unwrap(callee.object)?.name === "$derived") {
      let fn = unwrap(node.arguments[0]);
      if (fn?.type === "Identifier" && local) {
        fn = functionOf(bindingAt(local, fn.name, fn.start));
      }
      visitReturns(fn, tags, out, seen, local, node);
      return true;
    }
    if (!LIST_METHODS.has(method)) {
      return false;
    }
    visit(callee.object, tags, out, seen, local);
    if (method === "concat") {
      for (const argument of node.arguments) {
        visit(argument, tags, out, seen, local);
      }
    }
    return true;
  };

  /** A name bound here that hands its value on: a parameter, or a component's prop. */
  const visitBound = (node, binding, tags, out, seen, local) => {
    if (binding.param) {
      visitParam(binding, tags, out, seen, local);
      return true;
    }
    const prop = propOf(binding, node.name);
    if (!prop) {
      return false;
    }
    // Its value is the caller's (a site there, `propSites`); what it falls
    // back to is written here.
    out.props.add(prop.key);
    if (prop.fallback) {
      visit(prop.fallback, tags, out, new Set([...seen, binding]), local);
    }
    if (!CLASS_ATTRIBUTE.test(prop.key)) {
      out.unresolved.push(node);
    }
    return true;
  };

  /** A member of an import read as classes, noted for the module (`noteForeign`). */
  const noteMember = (object, key, out, local) => {
    const binding =
      object?.type === "Identifier" && local === model
        ? bindingAt(local, object.name, object.start)
        : null;
    if (binding?.kind === "import") {
      noteForeign(binding, key ?? DYNAMIC, out);
    }
  };

  /** A map's values for a key: the one it reads by name, or any of them for a key worked out. */
  /**
   * The values a member read can take from what it reads: an object's
   * properties, or a list's elements (`INK[level]`, each element a value of
   * its own, keyed by its place).
   */
  const mapValues = (init, key) => {
    if (init.type === "ArrayExpression") {
      const elements = init.elements.flatMap((value, i) =>
        value && value.type !== "SpreadElement"
          ? [{ key: { type: "Literal", value: i }, computed: true, value }]
          : []
      );
      return key === null
        ? elements
        : elements.filter((p) => keyOf(p) === key).slice(-1);
    }
    return key === null
      ? init.properties.filter((p) => p.type === "Property")
      : init.properties
          .filter((p) => p.type === "Property" && keyOf(p) === key)
          .slice(-1);
  };

  /** The object a member is read from: a `const`'s, another module's, or one written in place. */
  const objectOf = (object, seen, local) => {
    if (object?.type === "ObjectExpression") {
      return { init: object, binding: null, model: local, foreign: false };
    }
    return object?.type === "Identifier" && local
      ? resolve(object, seen, local)
      : null;
  };

  const visitors = {
    Literal(node, tags, out) {
      if (typeof node.value === "string") {
        words(node.value, node.start + 1, tags, out);
      } else if (node.value !== null && typeof node.value !== "boolean") {
        out.unresolved.push(node);
      }
    },
    TemplateLiteral(node, tags, out, seen, local) {
      templateWords(node, tags, out);
      for (const [i, expression] of node.expressions.entries()) {
        const before = node.quasis[i].value.cooked ?? "";
        const after = node.quasis[i + 1]?.value.cooked ?? "";
        // A value glued to a word is part of a class (`templateWords`).
        const glued =
          (before !== "" && !TRAILING_SPACE.test(before)) ||
          (after !== "" && !LEADING_SPACE.test(after));
        if (!glued) {
          visit(expression, tags, out, seen, local);
        }
      }
    },
    ConditionalExpression(node, tags, out, seen, local) {
      visit(
        node.consequent,
        { ...tags, [axis(node)]: "then" },
        out,
        seen,
        local
      );
      visit(
        node.alternate,
        { ...tags, [axis(node)]: "else" },
        out,
        seen,
        local
      );
    },
    LogicalExpression(node, tags, out, seen, local) {
      if (node.operator === "&&") {
        visit(node.right, tags, out, seen, local);
        return;
      }
      visit(node.left, { ...tags, [axis(node)]: "left" }, out, seen, local);
      visit(node.right, { ...tags, [axis(node)]: "right" }, out, seen, local);
    },
    ArrayExpression(node, tags, out, seen, local) {
      for (const element of node.elements) {
        if (element?.type === "SpreadElement") {
          visit(element.argument, tags, out, seen, local);
        } else {
          visit(element, tags, out, seen, local);
        }
      }
    },
    ObjectExpression(node, tags, out) {
      for (const property of node.properties) {
        const key = property.type === "Property" ? keyOf(property) : null;
        if (key) {
          const quoted = property.key.type === "Literal" ? 1 : 0;
          words(key, property.key.start + quoted, tags, out);
        } else {
          out.unresolved.push(property);
        }
      }
    },
    CallExpression(node, tags, out, seen, local) {
      if (
        visitKnownCall(node, tags, out, seen, local) ||
        visitMethodCall(node, tags, out, seen, local)
      ) {
        return;
      }
      // A function of this file's: what it returns.
      const name = calleeName(node);
      const binding = name && local ? bindingAt(local, name, node.start) : null;
      const fn = functionOf(binding);
      if (fn && !seen.has(binding)) {
        visitReturns(fn, tags, out, new Set([...seen, binding]), local, node);
        return;
      }
      out.unresolved.push(node);
      for (const value of handedClasses(node)) {
        visit(value, tags, out, seen, local);
      }
    },
    Identifier(node, tags, out, seen, local) {
      if (node.name === "undefined") {
        return;
      }
      // A node read from another module has no bindings here.
      const binding = local ? bindingAt(local, node.name, node.start) : null;
      if (binding?.kind === "import" && local === model) {
        noteForeign(binding, null, out);
      }
      if (
        binding &&
        !seen.has(binding) &&
        visitBound(node, binding, tags, out, seen, local)
      ) {
        return;
      }
      const found = local ? resolve(node, seen, local) : null;
      if (!found) {
        out.unresolved.push(node);
        return;
      }
      const followed = new Set([...seen, found.binding]);
      if (found.foreign) {
        visitForeign([found.init], tags, out, followed, node);
      } else {
        visit(found.init, tags, out, followed, found.model);
      }
    },
    MemberExpression(node, tags, out, seen, local) {
      const object = unwrap(node.object);
      const key = memberKey(node);
      noteMember(object, key, out, local);
      const found = objectOf(object, seen, local);
      const init = unwrap(found?.init);
      // A key read by name takes its own value; a key worked out (a map
      // read by what it is keyed on, `TONES[kind]`) takes any of them, each
      // a value of its own.
      const values =
        init?.type === "ObjectExpression" || init?.type === "ArrayExpression"
          ? mapValues(init, key)
          : [];
      const wanted =
        key === null
          ? (init?.properties?.length ?? init?.elements?.length ?? 1)
          : 1;
      if (values.length < wanted) {
        out.unresolved.push(node);
      }
      if (values.length === 0) {
        return;
      }
      const followed = found.binding ? new Set([...seen, found.binding]) : seen;
      if (found.foreign) {
        const read = values.map((p) => p.value);
        visitForeign(read, tags, out, followed, node);
        return;
      }
      for (const property of values) {
        const when =
          key === null ? { ...tags, [axis(node)]: keyOf(property) } : tags;
        visit(property.value, when, out, followed, found.model);
      }
    },
  };

  const visit = (raw, tags, out, seen, local) => {
    const node = unwrap(raw);
    if (!node) {
      return;
    }
    const visitor = visitors[node.type];
    if (visitor) {
      visitor(node, tags, out, seen, local);
    } else if (local) {
      out.unresolved.push(node);
    }
  };

  const slotted = (value, tags, out, seen, slots, local) => {
    const v = unwrap(value);
    if (!(slots && v?.type === "ObjectExpression")) {
      visit(value, { ...tags, slot: "base" }, out, seen, local);
      return;
    }
    for (const property of v.properties) {
      if (property.type === "Property") {
        visit(
          property.value,
          { ...tags, slot: keyOf(property) },
          out,
          seen,
          local
        );
      }
    }
  };

  const visitVariants = (variants, tags, out, seen, slots, local) => {
    for (const group of variants?.properties ?? []) {
      const values = group.type === "Property" ? unwrap(group.value) : null;
      for (const value of values?.properties ?? []) {
        if (value.type === "Property") {
          const when = { ...tags, [`v:${keyOf(group)}`]: keyOf(value) };
          slotted(value.value, when, out, seen, slots, local);
        }
      }
    }
  };

  const compoundOf = (entry, tags) => {
    const when = { ...tags };
    let classValue = null;
    for (const property of entry.properties) {
      const key = property.type === "Property" ? keyOf(property) : null;
      const value = key ? unwrap(property.value) : null;
      if (key === "class" || key === "className") {
        classValue = property.value;
      } else if (value?.type === "Literal") {
        when[`v:${key}`] = String(value.value);
      }
    }
    return { when, classValue };
  };

  const visitCompounds = (compoundVariants, tags, out, seen, slots, local) => {
    for (const entry of compoundVariants?.elements ?? []) {
      if (entry?.type === "ObjectExpression") {
        const { when, classValue } = compoundOf(entry, tags);
        slotted(classValue, when, out, seen, slots, local);
      }
    }
  };

  const visitRecipe = (node, name, tags, out, seen, local) => {
    const config = unwrap(node.arguments[name === "tv" ? 0 : 1]);
    if (name === "cva") {
      visit(node.arguments[0], { ...tags, slot: "base" }, out, seen, local);
    }
    if (config?.type !== "ObjectExpression") {
      return;
    }
    const props = new Map(
      config.properties
        .filter((p) => p.type === "Property")
        .map((p) => [keyOf(p), unwrap(p.value)])
    );
    const slots = props.get("slots")?.type === "ObjectExpression";
    visit(props.get("base"), { ...tags, slot: "base" }, out, seen, local);
    if (slots) {
      slotted(props.get("slots"), tags, out, seen, true, local);
    }
    visitVariants(props.get("variants"), tags, out, seen, slots, local);
    visitCompounds(
      props.get("compoundVariants"),
      tags,
      out,
      seen,
      slots,
      local
    );
  };

  return (node) => {
    const out = emptyRead();
    visit(node, {}, out, new Set(), model);
    return out;
  };
}

/* -------------------------------------------------------------- markup */

const TAGS = new Set([
  "RegularElement",
  "SvelteElement",
  "Component",
  "SvelteComponent",
  "SvelteSelf",
  "SlotElement",
  "TitleElement",
  "SvelteFragment",
  "SvelteBoundary",
]);
export const isTag = (node) => TAGS.has(node?.type);

/** Folds one read into another. */
function merge(into, read) {
  into.entries.push(...read.entries);
  into.unresolved.push(...read.unresolved);
  for (const prop of read.props ?? []) {
    into.props.add(prop);
  }
  into.foreign.push(...(read.foreign ?? []));
  return into;
}

/** An attribute's text part's words; a word glued to a value beside it is part of a class, unresolved. */
function textWords(part, before, after, out) {
  let text = part.raw;
  if (before?.type === "ExpressionTag" && LEADING_WORD.test(text)) {
    text = text.replace(LEADING_WORD, blank);
    out.unresolved.push(before.expression);
  }
  if (after?.type === "ExpressionTag" && TRAILING_WORD.test(text)) {
    text = text.replace(TRAILING_WORD, blank);
    out.unresolved.push(after.expression);
  }
  for (const m of text.matchAll(WORD)) {
    const from = part.start + m.index;
    out.entries.push({
      name: m[0],
      start: from,
      end: from + m[0].length,
      tags: {},
    });
  }
}

/** Whether an attribute's value part is glued to what stands beside it. */
const gluedPart = (before, after) =>
  (before?.type === "Text" && TRAILING_WORD.test(before.raw)) ||
  (after?.type === "Text" && LEADING_WORD.test(after.raw)) ||
  before?.type === "ExpressionTag" ||
  after?.type === "ExpressionTag";

/** A markup attribute value as the reader reads it: its text and expressions. */
function readAttributeValue(value, read) {
  const out = emptyRead();
  if (value === true || !value) {
    return out;
  }
  const parts = Array.isArray(value) ? value : [value];
  for (const [i, part] of parts.entries()) {
    const before = parts[i - 1];
    const after = parts[i + 1];
    if (part.type === "Text") {
      textWords(part, before, after, out);
    } else if (part.type === "ExpressionTag" && gluedPart(before, after)) {
      // A value glued to a word is part of a class, never one of its own.
      if (!out.unresolved.includes(part.expression)) {
        out.unresolved.push(part.expression);
      }
    } else if (part.type === "ExpressionTag") {
      merge(out, read(part.expression));
    }
  }
  return out;
}

/** The tag name, `Table.Cell` for a member. */
const tagName = (tag) => tag?.name ?? "";

/** A file's imports, by local name. */
const IMPORT_KINDS = { default: "default", "*": "namespace" };

function importsOf(model) {
  if (!model.imports) {
    model.imports = new Map();
    for (const b of model.bindings) {
      if (b.kind === "import") {
        model.imports.set(b.name, {
          source: b.source,
          kind: IMPORT_KINDS[b.imported] ?? "named",
          imported: b.imported,
        });
      }
    }
  }
  return model.imports;
}

const barrels = new Map();
/** The components one `export { … } from "…"` names, into `found`. */
function reExports(statement, file, found) {
  const source = statement.source.value;
  const component = svelteFile(source, file);
  const module = component ? null : moduleFile(source, file);
  for (const specifier of statement.specifiers) {
    const local = specifier.local.name ?? specifier.local.value;
    const exported = specifier.exported.name ?? specifier.exported.value;
    const target =
      component && local === "default"
        ? component
        : module && barrelComponents(module).get(local);
    if (target) {
      found.set(exported, target);
    }
  }
}

/** A barrel's components by exported name (`export { default as X } from "./x.svelte"`). */
function barrelComponents(file) {
  if (!barrels.has(file)) {
    const found = new Map();
    barrels.set(file, found);
    for (const statement of parseScript(readText(file)).body) {
      if (statement.type === "ExportNamedDeclaration" && statement.source) {
        reExports(statement, file, found);
      }
    }
  }
  return barrels.get(file);
}

/** The component file a tag name (`Button`, `Table.Cell`) stands for. */
function componentFile(name, imports, from) {
  const [first, member] = name.split(".");
  const binding = imports.get(first);
  if (!binding) {
    return null;
  }
  if (binding.kind === "default" && !member) {
    return svelteFile(binding.source, from);
  }
  const barrel = moduleFile(binding.source, from);
  if (!barrel) {
    return null;
  }
  const exported = binding.kind === "namespace" ? member : binding.imported;
  return (binding.kind === "namespace") === Boolean(member)
    ? (barrelComponents(barrel).get(exported) ?? null)
    : null;
}

const PROPS_BINDING = /let\s*\{([\s\S]*?)\}\s*(?::[^=]*)?=\s*\$props\(\)/u;
const CLASS_PROP = /\bclass\s*:\s*(\w+)/u;

const wrappers = new Map();
/**
 * Whether a component file hands its `class` prop to a design-system
 * component, itself or through another of the dashboard's: what makes a
 * tag of it a design-system component's for @shadcn/lint ("Only recognized
 * components and their forwarding wrappers are checked").
 */
function wrapsKit(file, depth = 0) {
  if (wrappers.has(file)) {
    return wrappers.get(file);
  }
  wrappers.set(file, false);
  const text = readText(file);
  const binding = text.match(PROPS_BINDING)?.[1].match(CLASS_PROP)?.[1];
  let wraps = false;
  if (binding && depth < 4) {
    const model = modelOf(file);
    const imports = importsOf(model);
    const uses = new RegExp(`\\b${binding.replace("$", "\\$")}\\b`, "u");
    eachNode(model, (node) => {
      if (wraps || node.type !== "Component") {
        return;
      }
      const attribute = node.attributes.find(
        (a) => a.type === "Attribute" && a.name === "class"
      );
      if (!(
        attribute && uses.test(text.slice(attribute.start, attribute.end))
      )) {
        return;
      }
      const [first] = tagName(node).split(".");
      const source = imports.get(first)?.source ?? "";
      const inner = componentFile(tagName(node), imports, file);
      wraps =
        KIT_IMPORT.test(source) || Boolean(inner && wrapsKit(inner, depth + 1));
    });
  }
  wrappers.set(file, wraps);
  return wraps;
}

/** The design-system component a tag is, or null: `{ name, file }`. */
function kitComponent(model, tag) {
  if (tag?.type !== "Component") {
    return null;
  }
  const imports = importsOf(model);
  const [first] = tagName(tag).split(".");
  const source = imports.get(first)?.source;
  if (!source) {
    return null;
  }
  const file = componentFile(tagName(tag), imports, model.file);
  if (KIT_IMPORT.test(source)) {
    return { name: tagName(tag), file, wrapper: false };
  }
  return file && wrapsKit(file)
    ? { name: tagName(tag), file, wrapper: true }
    : null;
}

/** The class lists of a tag: `class` with every `class:x` (one element), and each other `*class*` on its own. */
export function tagSites(tag, read) {
  const own = {
    tag,
    attribute: "class",
    entries: [],
    unresolved: [],
    props: new Set(),
    foreign: [],
    nodes: [],
  };
  const sites = [own];
  for (const attribute of tag.attributes ?? []) {
    if (attribute.type === "ClassDirective") {
      const start = attribute.start + "class:".length;
      own.entries.push({
        name: attribute.name,
        start,
        end: start + attribute.name.length,
        tags: {},
        directive: true,
      });
    } else if (
      attribute.type === "Attribute" &&
      CLASS_ATTRIBUTE.test(attribute.name)
    ) {
      const value = readAttributeValue(attribute.value, read);
      if (attribute.name === "class") {
        merge(own, value);
        own.nodes.push(attribute);
      } else {
        sites.push({
          tag,
          attribute: attribute.name,
          ...value,
          nodes: [attribute],
        });
      }
    }
  }
  return sites;
}

const isClassCall = (node) =>
  node?.type === "CallExpression" &&
  (MERGERS.has(calleeName(node)) || RECIPES.has(calleeName(node)));

/** Whether a node stands inside a class helper call or a class attribute. */
function insideClassSite(model, node) {
  for (let n = parentOf(model, node); n; n = parentOf(model, n)) {
    if (isClassCall(n)) {
      return true;
    }
    if (n.type === "Attribute" && CLASS_ATTRIBUTE.test(n.name)) {
      return true;
    }
  }
  return false;
}

/** A component's props whose values stand as classes in it (`out.props`), by file. */
const classProps = new Map();
/**
 * The props of a component of this repo whose value it lays on an element
 * as classes, itself or through a component it renders: a caller's value
 * for one is a class site in the caller (`propSites`). Its `class` and any
 * `*class*` prop are its tag sites already.
 */
function classPropsOf(file) {
  if (!classProps.has(file)) {
    classProps.set(file, new Set());
    const found = new Set();
    for (const site of baseSites(modelOf(file), { follow: false })) {
      for (const prop of site.props ?? []) {
        if (!CLASS_ATTRIBUTE.test(prop)) {
          found.add(prop);
        }
      }
    }
    classProps.set(file, found);
  }
  return classProps.get(file);
}

/** A tag's props that its component lays on an element as classes, each a site. */
function propSites(model, tag, read) {
  if (tag.type !== "Component") {
    return [];
  }
  const file = componentFile(tagName(tag), importsOf(model), model.file);
  const props = file ? classPropsOf(file) : null;
  if (!props?.size) {
    return [];
  }
  return (tag.attributes ?? [])
    .filter((a) => a.type === "Attribute" && props.has(a.name))
    .map((attribute) => ({
      tag,
      attribute: attribute.name,
      component: null,
      nodes: [attribute],
      ...readAttributeValue(attribute.value, read),
    }));
}

const CLASS_LIST = new Set(["add", "remove", "replace"]);
/** The keys an element's or a component's classes go by in an object. */
const CLASS_KEY = new Set(["class", "className"]);

/** `el.className = v`. */
const classNameSink = (node) =>
  node.type === "AssignmentExpression" &&
  node.left.type === "MemberExpression" &&
  memberKey(node.left) === "className"
    ? { attribute: "className", values: [node.right] }
    : null;

/** `el.classList.add(…)`, `remove`, `replace`, a toggle's first argument, and `el.setAttribute("class", v)`. */
function callSink(node) {
  const callee = node.type === "CallExpression" ? unwrap(node.callee) : null;
  const method = callee?.type === "MemberExpression" ? memberKey(callee) : null;
  if (!method) {
    return null;
  }
  const on = unwrap(callee.object);
  if (on?.type === "MemberExpression" && memberKey(on) === "classList") {
    if (CLASS_LIST.has(method)) {
      return { attribute: "classList", values: node.arguments };
    }
    return method === "toggle"
      ? { attribute: "classList", values: node.arguments.slice(0, 1) }
      : null;
  }
  const [name, value] = node.arguments;
  return method === "setAttribute" && name?.value === "class" && value
    ? { attribute: "class", values: [value] }
    : null;
}

/** An object's `class` or `className`. */
const keySink = (model, node) =>
  node.type === "Property" &&
  parentOf(model, node)?.type === "ObjectExpression" &&
  CLASS_KEY.has(keyOf(node))
    ? { attribute: keyOf(node), values: [node.value] }
    : null;

/**
 * The values a script lays on an element as classes outside markup and the
 * class helpers: `el.className = v`, `el.classList.add(…)` (a toggle's
 * first argument), `el.setAttribute("class", v)`, and an object's `class`
 * or `className`, the props a component is mounted with or an element
 * assigned.
 */
const sinkOf = (model, node) =>
  classNameSink(node) ?? callSink(node) ?? keySink(model, node);

const HTML_CLASS = /\bclass=(["'])([^"']*)\1/gu;
const PLACEHOLDER = "${";
/** The calls whose first argument is a pattern to find, never text written. */
const SEARCHES = new Set([
  "replace",
  "replaceAll",
  "includes",
  "indexOf",
  "startsWith",
  "endsWith",
  "split",
  "match",
]);

/** Whether a string is what a search looks for (`html.replace('class="x"', …)`'s first argument). */
function searched(model, node) {
  const call = parentOf(model, node);
  const callee = call?.type === "CallExpression" ? unwrap(call.callee) : null;
  return (
    callee?.type === "MemberExpression" &&
    SEARCHES.has(memberKey(callee)) &&
    call.arguments[0] === node
  );
}

/** The words of `[from, to)` that stand in a string's own text (`parts`), never in a value set in it. */
function wordsBetween(model, parts, from, to, out) {
  for (const part of parts) {
    const start = Math.max(from, part.start);
    const end = Math.min(to, part.end);
    if (start >= end) {
      continue;
    }
    for (const w of model.text.slice(start, end).matchAll(WORD)) {
      if (!w[0].includes(PLACEHOLDER)) {
        out.entries.push({
          name: w[0],
          start: start + w.index,
          end: start + w.index + w[0].length,
          tags: {},
        });
      }
    }
  }
}

/** A string's parts that are its own text: a template's quasis, or the string itself. */
function textParts(node) {
  if (node.type === "TemplateLiteral") {
    return node.quasis;
  }
  return node.type === "Literal" && typeof node.value === "string"
    ? [node]
    : [];
}

/**
 * The `class="…"` attributes an HTML string writes (a lightbox slide's
 * markup, a served root's box), its words and the values set in it.
 */
function htmlClasses(model, node, read) {
  const parts = textParts(node);
  if (parts.length === 0 || searched(model, node)) {
    return null;
  }
  const raw = model.text.slice(node.start, node.end);
  const out = emptyRead();
  for (const m of raw.matchAll(HTML_CLASS)) {
    const from = node.start + m.index + m[0].indexOf(m[1]) + 1;
    const to = from + m[2].length;
    wordsBetween(model, parts, from, to, out);
    for (const expression of node.expressions ?? []) {
      if (expression.start >= from && expression.end <= to) {
        merge(out, read(expression));
      }
    }
  }
  return out.entries.length + out.unresolved.length > 0 ? out : null;
}

/** Whether a node stands inside the value of a class sink (`sinkOf`). */
function insideSink(model, node) {
  for (let n = parentOf(model, node); n; n = parentOf(model, n)) {
    if (sinkOf(model, n)) {
      return true;
    }
  }
  return false;
}

/** A site's fields beside what it read. */
const scriptSite = (attribute, node, read) => ({
  tag: null,
  attribute,
  component: null,
  nodes: [node],
  ...read,
});

/** The site a script node is, outside markup: a class helper call, a sink's values, an HTML string's `class`. */
function scriptSiteOf(model, node, read) {
  if (isClassCall(node)) {
    return insideClassSite(model, node)
      ? null
      : { own: true, site: scriptSite(null, node, read(node)) };
  }
  const sink = sinkOf(model, node);
  if (sink) {
    if (insideClassSite(model, node) || insideSink(model, node)) {
      return null;
    }
    const out = emptyRead();
    for (const value of sink.values) {
      merge(out, read(value.type === "SpreadElement" ? value.argument : value));
    }
    return { own: false, site: scriptSite(sink.attribute, node, out) };
  }
  if (insideClassSite(model, node)) {
    return null;
  }
  const html = htmlClasses(model, node, read);
  return html ? { own: false, site: scriptSite("class", node, html) } : null;
}

const baseCache = new WeakMap();
/**
 * A file's own class sites: each tag's class lists and the props its
 * components lay on an element as classes, each class helper call no other
 * site holds, each value a script lays on an element as classes, each HTML
 * string's `class`, and each class list no flow reaches (`looseSites`).
 */
function baseSites(model, options = {}) {
  const key = options.follow === false ? "strict" : "followed";
  const cached = baseCache.get(model)?.[key];
  if (cached) {
    return cached;
  }
  baseCache.set(model, { ...baseCache.get(model), [key]: [] });
  const read = readerFor(model, options);
  const sites = [];
  const sinks = [];
  eachNode(model, (node) => {
    if (isTag(node)) {
      const component = kitComponent(model, node);
      for (const site of tagSites(node, read)) {
        sites.push({ ...site, component });
      }
      sites.push(...propSites(model, node, read));
      return;
    }
    const found = scriptSiteOf(model, node, read);
    if (found) {
      (found.own ? sites : sinks).push(found.site);
    }
  });
  // A value a sink reads that a site above already holds is that site's.
  const held = new Set(sites.flatMap(entryKeys));
  for (const sink of sinks) {
    sink.entries = sink.entries.filter((e) => !held.has(entryKey(e)));
    sites.push(sink);
  }
  sites.push(...looseSites(model, sites));
  baseCache.get(model)[key] = sites;
  return sites;
}

const entryKey = (entry) => `${entry.start}:${entry.name}`;
const entryKeys = (site) => site.entries.map(entryKey);

/* -------------------------------------------- class lists by their words */

const MODIFIER = /\/[\w.%]+$/u;
const JOINED = /[-:/[]/u;
const SPACES = /\s/u;
/** A word a class list holds: one Tailwind parses, or a class the project's CSS declares. */
const classWord = (word) =>
  parses(word) ||
  themeClasses.has(splitVariants(word).base.replace(MODIFIER, ""));
/** A word only a class is: drawn by Tailwind, and joined (`bg-ui`, `hover:x`, `w-1/2`), never a bare word a sentence or a key could be. */
const surelyClass = (word) => JOINED.test(word) && knows(word);

const OUTSIDE = new Set([
  "ImportDeclaration",
  "ExportNamedDeclaration",
  "ExportAllDeclaration",
  "ImportExpression",
]);
/** Whether a node stands in a type, an import or export's source, or as a key. */
function outsideValues(model, node) {
  const parent = parentOf(model, node);
  if (
    (parent?.type === "Property" && parent.key === node) ||
    OUTSIDE.has(parent?.type)
  ) {
    return true;
  }
  for (let n = parent; n; n = parentOf(model, n)) {
    if (n.type.startsWith("TS") && !WRAPPERS.has(n.type)) {
      return true;
    }
  }
  return false;
}

/** A string that is one class only (`bg-ui`). */
function oneClass(node) {
  const text = typeof node?.value === "string" ? node.value.trim() : "";
  return text !== "" && !SPACES.test(text) && surelyClass(text);
}

/**
 * Whether a lone word stands in a map of classes: an object whose words are
 * each one class (`{ size: "bg-label-cyan", … }`, a look's `{ mark: null,
 * state: "text-tx-2" }`). A lone word anywhere else, or beside words that
 * are none, is as likely a name, an id or a key (`id: "p-3"`, a pin's).
 */
function inClassMap(model, node) {
  const property = parentOf(model, node);
  const object =
    property?.type === "Property" ? parentOf(model, property) : null;
  if (object?.type !== "ObjectExpression" || property.value !== node) {
    return false;
  }
  return object.properties
    .map((p) => (p.type === "Property" ? unwrap(p.value) : null))
    .filter((v) => v?.type === "Literal" && typeof v.value === "string")
    .every(oneClass);
}

/** One part of a string, its words in their places; null when escapes moved them. */
function partWords(node, part, i) {
  const literal = part.type === "Literal";
  const from = literal ? part.start + 1 : part.start;
  let text = literal ? part.value : (part.value.cooked ?? "");
  if (text.length !== part.end - from - (literal ? 1 : 0)) {
    return null;
  }
  // A word glued to a value set in the template is part of a class.
  if (i > 0 && !LEADING_SPACE.test(text)) {
    text = text.replace(LEADING_WORD, blank);
  }
  if (i >= 0 && i < node.expressions.length && !TRAILING_SPACE.test(text)) {
    text = text.replace(TRAILING_WORD, blank);
  }
  return [...text.matchAll(WORD)].map((m) => ({
    name: m[0],
    start: from + m.index,
    end: from + m.index + m[0].length,
    tags: {},
  }));
}

/** A string's words in their places: a template's own text, or the string's. */
function stringWords(node) {
  const parts = textParts(node);
  const words = [];
  for (const [i, part] of parts.entries()) {
    const found = partWords(node, part, node.type === "Literal" ? -1 : i);
    if (!found) {
      return [];
    }
    words.push(...found);
  }
  return words;
}

/** Whether a string's words are a class list (`looseSites`). */
const classList = (model, node, words) =>
  words.length > 0 &&
  words.every((w) => classWord(w.name)) &&
  words.some((w) => surelyClass(w.name)) &&
  (words.length > 1 || inClassMap(model, node));

/**
 * The class lists a script writes that no flow above reaches (a map handed
 * on inside an object, a part list a helper called through an object lays
 * on a node, a look a descriptor carries to a component): every string
 * whose words are all classes, one of them surely a class (`surelyClass`),
 * and two or more of them or a map's value (`inClassMap`). A sentence fails
 * the first, a lone key or name the second and third. Markup's own text is
 * words, never classes.
 */
function looseSites(model, sites) {
  const held = new Set(
    sites.flatMap((site) => site.entries.map((e) => e.start))
  );
  const loose = [];
  eachNode(model, (node) => {
    if (textParts(node).length === 0 || outsideValues(model, node)) {
      return;
    }
    const words = stringWords(node);
    if (
      words.some((w) => held.has(w.start)) ||
      !classList(model, node, words)
    ) {
      return;
    }
    loose.push({
      ...scriptSite(null, node, emptyRead()),
      loose: true,
      entries: words,
    });
  });
  return loose;
}

/* ---------------------------------------------------- exports read as classes */

const SPECIFIER = /\bfrom\s*["']([^"']+)["']/gu;
let sourceFiles;
/** Every script and component of the dashboard's source, its mock files' among them. */
function dashboardSources() {
  if (!sourceFiles) {
    sourceFiles = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(file);
        } else if (
          SOURCE_FILE.test(entry.name) &&
          !entry.name.endsWith(".d.ts")
        ) {
          sourceFiles.push(file);
        }
      }
    };
    walk(path.join(SRC_LIB, ".."));
    walk(FIXTURES);
    sourceFiles.push(
      ...mockFilesOf(["apps/dashboard/src/**/*"])
        .filter((file) => SOURCE_FILE.test(file) && !file.endsWith(".d.ts"))
        .map((file) => path.join(SRC_LIB, "../../../..", file))
    );
  }
  return sourceFiles;
}
const SOURCE_FILE = /\.(?:svelte|ts|js)$/u;
/** The design rules' planted mistakes, whose files import each other as the source's do. */
const FIXTURES = path.join(SRC_LIB, "../../../../scripts/lint/fixtures/design");

let importers;
/** The files that import `file` (by a path or `#lib`/`$lib`), read off their text once. */
function importersOf(file) {
  if (!importers) {
    importers = new Map();
    for (const other of dashboardSources()) {
      for (const m of readText(other).matchAll(SPECIFIER)) {
        const target = moduleFile(m[1], other) ?? svelteFile(m[1], other);
        if (target && target !== other) {
          importers.set(target, [...(importers.get(target) ?? []), other]);
        }
      }
    }
  }
  return [...new Set(importers.get(file) ?? [])];
}

/** The `export const`s a module's own script declares: a `.ts` module's, or a component's `<script module>`. */
function exportedDeclarators(model) {
  const body =
    model.kind === "ts"
      ? model.ast.body
      : (model.ast.module?.content?.body ?? []);
  return body
    .filter(
      (statement) =>
        statement.type === "ExportNamedDeclaration" &&
        statement.declaration?.type === "VariableDeclaration"
    )
    .flatMap((statement) => statement.declaration.declarations)
    .filter((d) => d.id.type === "Identifier" && d.init);
}

/** What other files read of a module as classes: each export's name, with the keys it is read by. */
function readsOf(file) {
  const reads = new Map();
  for (const importer of importersOf(file)) {
    for (const site of baseSites(modelOf(importer), { follow: false })) {
      for (const f of site.foreign ?? []) {
        if (f.file === file) {
          reads.set(f.name, [...(reads.get(f.name) ?? []), f.key]);
        }
      }
    }
  }
  return reads;
}

/** The values of an export the keys read: a map's properties by name or all of them, else the whole. */
function readValues(init, keys) {
  const object = unwrap(init);
  if (object.type !== "ObjectExpression" || keys.includes(null)) {
    return [init];
  }
  return object.properties
    .filter(
      (p) =>
        p.type === "Property" &&
        (keys.includes(DYNAMIC) || keys.includes(keyOf(p)))
    )
    .map((p) => p.value);
}

const exportCache = new Map();
/**
 * The sites in a module of the values it exports that other files read as
 * classes (`noteForeign`): an exported `const` a class site elsewhere names,
 * the property it reads by name, or every value of a map it reads by a key
 * worked out. Each stands here, where it is written, so a rule holds it to
 * this file's place (feature code or the kit), as a class written here.
 */
function exportSites(model, options) {
  const cacheKey = `${model.file}:${options.follow === false}`;
  if (exportCache.has(cacheKey)) {
    return exportCache.get(cacheKey);
  }
  exportCache.set(cacheKey, []);
  const declarators = exportedDeclarators(model);
  const reads = declarators.length > 0 ? readsOf(model.file) : new Map();
  const read = readerFor(model, options);
  const sites = declarators
    .filter((d) => reads.has(d.id.name))
    .flatMap((d) => readValues(d.init, reads.get(d.id.name)))
    .map((value) => scriptSite(null, value, read(value)));
  exportCache.set(cacheKey, sites);
  return sites;
}

/**
 * Every class site of the file: its own (`baseSites`), and the values it
 * exports that other files read as classes (`exportSites`). A site on a
 * design-system component carries `component`.
 */
export function sitesOf(model, options = {}) {
  const key = options.follow === false ? "sitesStrict" : "sites";
  if (model[key]) {
    return model[key];
  }
  const own = baseSites(model, options);
  const held = new Set(
    own.flatMap((site) => site.entries.map((e) => `${e.start}:${e.name}`))
  );
  const exported = exportSites(model, options).map((site) => ({
    ...site,
    entries: site.entries.filter((e) => !held.has(`${e.start}:${e.name}`)),
  }));
  model[key] = [...own, ...exported];
  return model[key];
}
