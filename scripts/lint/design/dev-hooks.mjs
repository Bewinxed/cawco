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
// - a property put on the page's global (`window.x = …`, `globalThis.x
//   ??= …`, `delete window.x`, `Reflect.set(window, "x", …)`,
//   `Object.assign(window, …)`), or a write into one held under `__`
//   (`window.__x[key] += 1`): a handle or a counter left for a probe or a
//   console;
// - `devNote` and `devDebug`, the old handles on the client's stores.
//
// What stays though it reads as one of these is named in ALLOWED, each
// with why. No suppression comment lets one through.

/**
 * What may stand, by the file (from the repository's root) and the
 * finding's own text, each with why.
 */
import path from "node:path";
import { isMockFile } from "../../lib/ui-mocks.ts";
import { isTooling } from "./feature-code.mjs";

const ALLOWED = [
  {
    file: "apps/dashboard/src/lib/cawco/home/choices.svelte.ts",
    text: "dev",
    why: "The owner's open design choice, read from `?choice=` under `vite dev` alone so he can switch variants while he judges them; a build runs the recommended one. The switch goes with the losing variants once he picks.",
  },
  {
    file: "apps/dashboard/src/lib/cawco/decisions/host/dials.ts",
    text: "window.cawcoDials",
    why: "A decision page's dials API: the page's own script calls `cawcoDials(name, config)`, the calls made before the host loads held in `cawcoDialsHeld` (the decision page's contract).",
  },
  {
    file: "apps/dashboard/src/lib/cawco/transcript/first-measure.ts",
    text: "window.cawcoFirstMeasure",
    why: "The first paint's measure of each composer's stack, taken before the page's code exists, handed to the page as it hydrates the server's composer (first-measured.ts `takeFirstStack`): the only way from a script the server's page runs to the app that loads after it.",
  },
  {
    file: "apps/dashboard/src/lib/cawco/preview/tab-ahead.ts",
    text: "window.cawcoTabAhead",
    why: "The socket, the address and the page's frame an artifact's own tab starts from its HTML, before the page's code exists, handed to the pane as it starts: the only way from a script the server's page runs to the app that loads after it.",
  },
  {
    file: "apps/dashboard/src/lib/platform/frame-observer.ts",
    text: "window.ResizeObserver",
    why: "The window's own ResizeObserver made the shared observer's, so every observer the page or a library makes is batched in one.",
  },
];

const DEV_MODULES = new Set(["$app/environment", "$app/env", "esm-env"]);
const DEV_NAMES = new Set(["dev", "DEV"]);
const HOOKS = new Set(["devNote", "devDebug"]);
const GLOBALS = new Set(["window", "globalThis", "self"]);

const MESSAGE_DEV =
  "A branch on the development build: the product runs one path in every build. A rule it held is a type, a lint rule or a check in `bun run check`; a test's stand-in lives in its fixture (scripts/lint/design/dev-hooks.mjs).";
const MESSAGE_GLOBAL =
  "A property put on the page's global: a handle or a counter left for a probe or a console. Read what the product draws, or hand a fixture its seam; a global the product itself needs is named in ALLOWED with why (scripts/lint/design/dev-hooks.mjs).";
const MESSAGE_TOOLING =
  "Feature code imports a states file's tooling (a fixture, a bench, a story's frame or seed): the product carries no stand-in for its stories. Hand the story what it needs from its own fixture (scripts/lint/design/feature-code.mjs, dev-hooks.mjs).";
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

/**
 * Whether a write's target is a property put on the page's global itself
 * (`window.x = …`), or something held in one under `__`
 * (`window.__x[key] = …`). A write through a property the platform holds
 * (`window.location.href = …`), and an event handler slot
 * (`self.onmessage = …`), are the platform's, and stand.
 */
function intoPageGlobal(target) {
  const at = unwrap(target);
  if (at?.type !== "MemberExpression") {
    return false;
  }
  if (isGlobal(at.object)) {
    // An event handler slot (`self.onmessage`, `window.onerror`) is the
    // platform's own.
    return !EVENT_SLOT.test(propertyName(at) ?? "");
  }
  for (let inner = unwrap(at.object); inner?.type === "MemberExpression";) {
    if (
      isGlobal(inner.object) &&
      (propertyName(inner) ?? "").startsWith("__")
    ) {
      return true;
    }
    inner = unwrap(inner.object);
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
const EVENT_SLOT = /^on[a-z]+$/u;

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

/** Whether `node` puts a property on the page's global, or writes into one under `__`. */
const writesPageGlobal = (node) =>
  (node.type === "AssignmentExpression" && intoPageGlobal(node.left)) ||
  (node.type === "UpdateExpression" && intoPageGlobal(node.argument)) ||
  (node.type === "UnaryExpression" &&
    node.operator === "delete" &&
    intoPageGlobal(node.argument));

/** Whether `node` puts a property on the page's global through `Reflect.set`, `Object.defineProperty` or `Object.assign`. */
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
    key !== undefined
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

/** The repository path an import specifier names, where it names one in the repository. */
function importedPath(file, specifier) {
  if (specifier.startsWith(".")) {
    return path.posix.normalize(
      path.posix.join(path.posix.dirname(file), specifier)
    );
  }
  if (specifier.startsWith("#lib/") || specifier.startsWith("$lib/")) {
    return `apps/dashboard/src/lib/${specifier.slice(5)}`;
  }
  return null;
}

/** Each module specifier `node` imports or re-exports from. */
function specifierOf(node) {
  if (
    (node.type === "ImportDeclaration" ||
      node.type === "ExportNamedDeclaration" ||
      node.type === "ExportAllDeclaration" ||
      node.type === "ImportExpression") &&
    node.source?.type === "Literal" &&
    typeof node.source.value === "string"
  ) {
    return node.source;
  }
  return null;
}

/** The planted mistakes' folder, from the repository's root: a file in it is tooling or not by its name alone. */
const PLANTED = "scripts/lint/fixtures/dev-hooks/";
const plantedAs = (file) =>
  file.startsWith(PLANTED) ? file.slice(PLANTED.length) : file;

export function devHooks(model, { file }) {
  const findings = [];
  const add = (node, message) => {
    const text = model.text.slice(node.start, node.end);
    if (
      !ALLOWED.some((one) => one.file === file && text.startsWith(one.text))
    ) {
      findings.push({ start: node.start, end: node.end, message });
    }
  };
  const devNames = devImportsOf(model, add);
  for (const root of rootsOf(model)) {
    walk(root, (node, parent) => {
      const source = specifierOf(node);
      const target = source && importedPath(file, source.value);
      // A mock file's import is house/no-mock-import's to refuse.
      if (target && !isMockFile(target) && isTooling(plantedAs(target))) {
        add(source, MESSAGE_TOOLING);
      }
      const message = findingOf(node, parent, devNames);
      if (message) {
        add(node, message);
      }
    });
  }
  return findings;
}
