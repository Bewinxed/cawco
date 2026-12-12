// house/no-dev-hooks: the running product never polices itself or
// instruments itself for a checker. A rule that needs holding is a type, a
// lint rule, or a check in `bun run check`, never code the page runs.
//
// In feature code (the dashboard's source and core's, its tooling left
// out: scripts/lint/design/feature-code.mjs), this reports:
//
// - a branch on the development build: `import.meta.env.DEV` (and its
//   inverse, `import.meta.env.PROD`), and SvelteKit's `dev`
//   (`$app/environment`, `$app/env`) or esm-env's `DEV`;
// - a write to a page global under `__` (`window.__x = …`,
//   `globalThis.__x ??= …`, `window.__x[key] += 1`, `delete window.__x`,
//   `Reflect.set(window, "__x", …)`, `Object.assign(window, …)`): a handle
//   or a counter left for a probe or a console;
// - `devNote` and `devDebug`, the old handles on the client's stores.
//
// What stays though it reads as one of these is named in ALLOWED, each
// with why. No suppression comment lets one through.

/**
 * What may stand, by the file (from the repository's root) and the
 * finding's own text, each with why.
 */
const ALLOWED = [
  {
    file: "apps/dashboard/src/lib/cawco/home/choices.svelte.ts",
    text: "dev",
    why: "The owner's open design choice, read from `?choice=` under `vite dev` alone so he can switch variants while he judges them; a build runs the recommended one. The switch goes with the losing variants once he picks.",
  },
];

const DEV_MODULES = new Set(["$app/environment", "$app/env", "esm-env"]);
const DEV_NAMES = new Set(["dev", "DEV"]);
const HOOKS = new Set(["devNote", "devDebug"]);
const GLOBALS = new Set(["window", "globalThis", "self"]);

const MESSAGE_DEV =
  "A branch on the development build: the product runs one path in every build. A rule it held is a type, a lint rule or a check in `bun run check`; a test's stand-in lives in its fixture (scripts/lint/design/dev-hooks.mjs).";
const MESSAGE_GLOBAL =
  "A write to a page global under `__`: a handle or a counter left for a probe or a console. Read what the product draws, or hand a fixture its seam (scripts/lint/design/dev-hooks.mjs).";
const MESSAGE_HOOK =
  "devNote and devDebug are gone: the product keeps no notes for a probe (scripts/lint/design/dev-hooks.mjs).";

/** Every node under `node`, with its parent. */
function walk(node, visit, parent = null) {
  if (Array.isArray(node)) {
    for (const child of node) {
      walk(child, visit, parent);
    }
    return;
  }
  if (!node || typeof node !== "object" || typeof node.type !== "string") {
    return;
  }
  visit(node, parent);
  for (const [key, value] of Object.entries(node)) {
    if (
      key !== "metadata" &&
      key !== "loc" &&
      value &&
      typeof value === "object"
    ) {
      walk(value, visit, node);
    }
  }
}

const unwrap = (node) => {
  let at = node;
  while (
    at &&
    (at.type === "ParenthesizedExpression" ||
      at.type === "TSAsExpression" ||
      at.type === "TSNonNullExpression" ||
      at.type === "ChainExpression")
  ) {
    at = at.expression;
  }
  return at;
};

/** A member's property by name: `a.b`'s `b`, `a["b"]`'s `b`; null for a computed one. */
function propertyName(member) {
  if (!member.computed) {
    return member.property.name;
  }
  return member.property.type === "Literal"
    ? String(member.property.value)
    : null;
}

/** `import.meta.env.<name>`. */
function isMetaEnv(node, names) {
  return (
    node.type === "MemberExpression" &&
    names.has(propertyName(node)) &&
    node.object.type === "MemberExpression" &&
    propertyName(node.object) === "env" &&
    node.object.object.type === "MetaProperty"
  );
}

/** Whether a write's target is a page global under `__`, or something held in one. */
function intoPageGlobal(target) {
  let at = unwrap(target);
  while (at?.type === "MemberExpression") {
    const object = unwrap(at.object);
    if (
      object.type === "Identifier" &&
      GLOBALS.has(object.name) &&
      (propertyName(at) ?? "").startsWith("__")
    ) {
      return true;
    }
    at = object;
  }
  return false;
}

/** Whether `node` is `window`, `globalThis` or `self`. */
const isGlobal = (node) =>
  unwrap(node)?.type === "Identifier" && GLOBALS.has(unwrap(node).name);

/** The program roots of a model: a `.svelte` file's two scripts and its markup, or a `.ts` file's program. */
const rootsOf = (model) =>
  model.kind === "svelte"
    ? [model.ast.module, model.ast.instance, model.ast.fragment]
    : [model.ast];

/** The local names `dev` (SvelteKit's, esm-env's `DEV`) is imported under, each import reported. */
function devImportsOf(model, add) {
  const names = new Set();
  for (const root of rootsOf(model)) {
    walk(root, (node) => {
      if (
        node.type !== "ImportDeclaration" ||
        !DEV_MODULES.has(node.source.value)
      ) {
        return;
      }
      for (const s of node.specifiers) {
        if (
          s.type === "ImportSpecifier" &&
          DEV_NAMES.has(s.imported.name ?? s.imported.value)
        ) {
          names.add(s.local.name);
          add(s, MESSAGE_DEV);
        }
      }
    });
  }
  return names;
}

const DEV_ENV = new Set(["DEV", "PROD"]);

/** Whether `node` reads a name imported as `dev`, not as a member's property or the import itself. */
const readsDev = (node, parent, names) =>
  node.type === "Identifier" &&
  names.has(node.name) &&
  parent?.type !== "ImportSpecifier" &&
  !(
    parent?.type === "MemberExpression" &&
    parent.property === node &&
    !parent.computed
  );

/** Whether `node` writes a page global under `__`. */
const writesPageGlobal = (node) =>
  (node.type === "AssignmentExpression" && intoPageGlobal(node.left)) ||
  (node.type === "UpdateExpression" && intoPageGlobal(node.argument)) ||
  (node.type === "UnaryExpression" &&
    node.operator === "delete" &&
    intoPageGlobal(node.argument));

/** Whether `node` sets a page global under `__` through `Reflect.set`, `Object.defineProperty` or `Object.assign`. */
function setsPageGlobal(node) {
  if (node.type !== "CallExpression") {
    return false;
  }
  const callee = unwrap(node.callee);
  const [target, key] = node.arguments;
  const object = callee?.type === "MemberExpression" && unwrap(callee.object);
  const named =
    object?.type === "Identifier"
      ? `${object.name}.${propertyName(callee)}`
      : "";
  if (named === "Object.assign") {
    return isGlobal(target);
  }
  return (
    (named === "Reflect.set" || named === "Object.defineProperty") &&
    isGlobal(target) &&
    key?.type === "Literal" &&
    String(key.value).startsWith("__")
  );
}

/** What of `node` the rule reports, if anything. */
function findingOf(node, parent, devNames) {
  if (isMetaEnv(node, DEV_ENV) || readsDev(node, parent, devNames)) {
    return MESSAGE_DEV;
  }
  if (node.type === "Identifier" && HOOKS.has(node.name)) {
    return MESSAGE_HOOK;
  }
  if (writesPageGlobal(node) || setsPageGlobal(node)) {
    return MESSAGE_GLOBAL;
  }
  return null;
}

export function devHooks(model, { file }) {
  const findings = [];
  const add = (node, message) => {
    const text = model.text.slice(node.start, node.end);
    if (!ALLOWED.some((one) => one.file === file && one.text === text)) {
      findings.push({ start: node.start, end: node.end, message });
    }
  };
  const devNames = devImportsOf(model, add);
  for (const root of rootsOf(model)) {
    walk(root, (node, parent) => {
      const message = findingOf(node, parent, devNames);
      if (message) {
        add(node, message);
      }
    });
  }
  return findings;
}
