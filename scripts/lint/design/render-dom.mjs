// house/no-render-dom-read: a server render has no document. A page's
// markup, its component scripts' top level, a `$derived`, a class field and
// a module's top level all run on the server as a page is rendered for a
// document request (a reload, a shared link), and a function that reads the
// page (the root's computed style, an element, `window`) throws there:
// `ReferenceError: document is not defined`, and the page is a 500. The
// project page's view swap read --duration-base in its markup
// (`ListSwap.leaveEnd()`, 1e4064081) and every reload of a project 500'd.
//
// A function that reads the page says so with `@browser` in its JSDoc
// (motion/curves.svelte.ts `dur`, list-swap.svelte.ts `ListSwap.enterAt`).
// The platform's own that a browser alone has are known here
// (`BROWSER_GLOBALS`: `cancelAnimationFrame`, `getComputedStyle`, a call on
// `document` or `window`, …). The rule reports a call of either, imported,
// the file's own or the platform's, made where a server render runs it. A
// call inside a function is left: it runs when called (an event handler, an
// effect, a transition, an attachment, a timer), except a `$derived.by`
// body, which runs at render, and an `onDestroy` teardown, which a server
// render runs as it ends, wherever the component made it (a class's
// constructor included): ScrollPin's `cancelAnimationFrame` there 500'd
// every conversation's page (d1803dedf3); a teardown only a browser needs
// is an effect's return, which a server render never runs. A directive a
// server render never runs (`on:`, `in:`/`out:`/`transition:`, `animate:`,
// `use:`, `{@attach}`) is left too, as is a call behind SvelteKit's
// `browser` or a `typeof` of a browser's global (`browser ? …`,
// `browser && …`, `if (browser)`, `{#if browser}`, `if (typeof document !==
// "undefined")`), any call in a route that renders on no server (`export
// const ssr = false` in its own or an enclosing folder's `+page.ts` or
// `+layout.ts`), and any call in a page of its own that no server renders
// (`NO_SERVER`).
import path from "node:path";
import { besideOf } from "../../lib/ui-mocks.ts";
import { moduleFile } from "./classes.mjs";
import {
  bindingAt,
  DASHBOARD,
  eachNode,
  isFile,
  modelOf,
  parentOf,
  readText,
} from "./model.mjs";

const BROWSER_TAG = /@browser\b/u;
const FUNCTIONS = new Set([
  "ArrowFunctionExpression",
  "FunctionExpression",
  "FunctionDeclaration",
]);
/**
 * The platform's functions a browser alone has, called by name, and the
 * objects a browser alone has, any call on which is one. Bound in the file
 * (a parameter, an import of the same name), the name is that binding's.
 */
const BROWSER_FUNCTIONS = new Set([
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "requestIdleCallback",
  "cancelIdleCallback",
  "getComputedStyle",
  "matchMedia",
]);
const BROWSER_OBJECTS = new Set([
  "document",
  "window",
  "location",
  "navigator",
  "localStorage",
  "sessionStorage",
]);
/** Markup a server render never runs. */
const BROWSER_ONLY = new Set([
  "OnDirective",
  "TransitionDirective",
  "AnimateDirective",
  "UseDirective",
  "AttachTag",
]);

/** Whether the JSDoc right before `start` in `text` carries `@browser`. */
function tagged(text, start) {
  const before = text.slice(0, start).trimEnd();
  if (!before.endsWith("*/")) {
    return false;
  }
  const open = before.lastIndexOf("/**");
  return open >= 0 && BROWSER_TAG.test(before.slice(open));
}

/** The names one top-level statement gives `@browser` functions, by `text`. */
function taggedNames(text, statement) {
  const declaration =
    statement.type === "ExportNamedDeclaration" && statement.declaration
      ? statement.declaration
      : statement;
  const doc = tagged(text, statement.start);
  switch (declaration.type) {
    case "FunctionDeclaration":
      return doc && declaration.id ? [declaration.id.name] : [];
    case "VariableDeclaration":
      return doc
        ? declaration.declarations
            .filter((d) => d.id.type === "Identifier")
            .map((d) => d.id.name)
        : [];
    case "ClassDeclaration":
      return declaration.id
        ? declaration.body.body
            .filter(
              (member) =>
                member.type === "MethodDefinition" &&
                member.static &&
                member.key.type === "Identifier" &&
                tagged(text, member.start)
            )
            .map((member) => `${declaration.id.name}.${member.key.name}`)
        : [];
    default:
      return [];
  }
}

const browserNames = new Map();
/**
 * The names a module's `@browser` functions are called by: an exported or
 * top-level function or const by its name, a class's static method as
 * `Class.method`.
 */
function browserNamesOf(model) {
  const known = browserNames.get(model.file);
  if (known) {
    return known;
  }
  const body =
    model.kind === "svelte"
      ? [
          ...(model.ast.module?.content.body ?? []),
          ...(model.ast.instance?.content.body ?? []),
        ]
      : model.ast.body;
  const names = new Set(
    body.flatMap((statement) => taggedNames(model.text, statement))
  );
  browserNames.set(model.file, names);
  return names;
}

/** The name a call is made by and the member it calls on it: `dur(…)`, `ListSwap.enterAt(…)`. */
function calleeParts(callee) {
  if (callee.type === "Identifier") {
    return { head: callee, member: null };
  }
  if (
    callee.type === "MemberExpression" &&
    !callee.computed &&
    callee.object.type === "Identifier" &&
    callee.property.type === "Identifier"
  ) {
    return { head: callee.object, member: callee.property.name };
  }
  return null;
}

/** The module's `@browser` names and the head's name in it, or null. */
function namesFor(model, head) {
  const binding = bindingAt(model, head.name, head.start);
  if (binding?.kind === "import") {
    const file = moduleFile(binding.source, model.file);
    if (!file || binding.imported === "*" || binding.imported === "default") {
      return null;
    }
    return { names: browserNamesOf(modelOf(file)), name: binding.imported };
  }
  // The file's own top level.
  if (binding?.start === 0 && binding.end === model.text.length) {
    return { names: browserNamesOf(model), name: head.name };
  }
  return null;
}

/** The platform's name a call calls when only a browser has it, or null. */
function browserGlobal(model, { head, member }) {
  if (bindingAt(model, head.name, head.start)) {
    return null;
  }
  if (member === null) {
    return BROWSER_FUNCTIONS.has(head.name) ? head.name : null;
  }
  return BROWSER_OBJECTS.has(head.name) ? `${head.name}.${member}` : null;
}

/** The `@browser` or browser-only platform name a call calls, as its module names it, or null. */
function calledName(model, callee) {
  const parts = calleeParts(callee);
  if (!parts) {
    return null;
  }
  const platform = browserGlobal(model, parts);
  if (platform) {
    return platform;
  }
  const found = namesFor(model, parts.head);
  if (!found) {
    return null;
  }
  const full = parts.member ? `${found.name}.${parts.member}` : found.name;
  return found.names.has(full) ? full : null;
}

/**
 * The pages of their own that only a browser runs, from the repository's
 * root (a folder ends in `/`), each with why.
 */
const NO_SERVER = [
  {
    at: "apps/dashboard/src/lib/cawco/decisions/host/host.ts",
    why: "The decision host's entry: its own document mounts Host in the browser (knip.ts names it an entry), and no server renders it.",
  },
  {
    at: "apps/dashboard/src/lib/cawco/address/preview/flow/",
    why: "The word-address flow's design preview: a static page with no SvelteKit around it (scripts/address-preview.vite.ts), mounted in the browser by its main.ts.",
  },
];
const REPOSITORY = path.join(DASHBOARD, "../..");
/** Whether `file` is a page's of its own that no server renders. */
const onNoServer = (file) => {
  const at = besideOf(path.relative(REPOSITORY, file));
  return NO_SERVER.some((entry) =>
    entry.at.endsWith("/") ? at.startsWith(entry.at) : at === entry.at
  );
};

const ROUTES = path.join(DASHBOARD, "src/routes");
const NO_SSR = /^export const ssr = false;/mu;
const clientRoutes = new Map();
/** Whether `file` is a route's own and its route renders on no server. */
function inClientRoute(file) {
  let dir = path.dirname(file);
  while (dir.startsWith(ROUTES)) {
    if (!clientRoutes.has(dir)) {
      clientRoutes.set(
        dir,
        ["+page.ts", "+layout.ts"].some((name) => {
          const at = path.join(dir, name);
          return isFile(at) && NO_SSR.test(readText(at));
        })
      );
    }
    if (clientRoutes.get(dir)) {
      return true;
    }
    dir = path.dirname(dir);
  }
  return false;
}

const APP_ENV = /^\$app\/env(?:ironment)?$/u;
/** Whether `test` is SvelteKit's `browser`, as the file imports it. */
const isBrowser = (model, test) =>
  test?.type === "Identifier" &&
  test.name === "browser" &&
  APP_ENV.test(bindingAt(model, test.name, test.start)?.source ?? "");

/** `typeof <a browser's own global>`: `typeof document`, `typeof requestAnimationFrame`. */
const typeofBrowserGlobal = (model, node) =>
  node?.type === "UnaryExpression" &&
  node.operator === "typeof" &&
  node.argument.type === "Identifier" &&
  (BROWSER_OBJECTS.has(node.argument.name) ||
    BROWSER_FUNCTIONS.has(node.argument.name)) &&
  !bindingAt(model, node.argument.name, node.argument.start);

const isUndefinedText = (node) =>
  node?.type === "Literal" && node.value === "undefined";

/** What a `typeof` test says of where it runs (`browserWhen`): `typeof document !== "undefined"`. */
function typeofWhen(model, test) {
  const [kind, other] = typeofBrowserGlobal(model, test.left)
    ? [true, test.right]
    : [typeofBrowserGlobal(model, test.right), test.left];
  if (!(kind && isUndefinedText(other))) {
    return null;
  }
  if (test.operator === "!==" || test.operator === "!=") {
    return true;
  }
  return test.operator === "===" || test.operator === "==" ? false : null;
}

/**
 * What `a && b` and `a || b` say of where they run (`browserWhen`), from
 * what each side says. `a && b` fails wherever either fails: on a server
 * when either is a browser's alone, in a browser when either is a server's.
 * `a || b` fails only where both fail.
 */
function logicalWhen(operator, left, right) {
  if (operator === "&&") {
    if (left === true || right === true) {
      return true;
    }
    return left === false || right === false ? false : null;
  }
  return operator === "||" && left === right ? left : null;
}

/**
 * What `test` says of where it runs: true where it holds only in a browser
 * (`browser`, `typeof document !== "undefined"`, either beside another
 * test under `&&`), false where it holds only on a server (its negation),
 * null where it says neither.
 */
function browserWhen(model, test) {
  if (isBrowser(model, test)) {
    return true;
  }
  switch (test?.type) {
    case "UnaryExpression": {
      const inner =
        test.operator === "!" ? browserWhen(model, test.argument) : null;
      return inner === null ? null : !inner;
    }
    case "BinaryExpression":
      return typeofWhen(model, test);
    case "LogicalExpression":
      return logicalWhen(
        test.operator,
        browserWhen(model, test.left),
        browserWhen(model, test.right)
      );
    default:
      return null;
  }
}

/** Whether `parent` runs `child` only in a browser. */
function behindBrowser(model, parent, child) {
  switch (parent.type) {
    case "ConditionalExpression":
    case "IfStatement":
    case "IfBlock": {
      const when = browserWhen(model, parent.test);
      return (
        (when === true && parent.consequent === child) ||
        (when === false && parent.alternate === child)
      );
    }
    case "LogicalExpression": {
      const when = browserWhen(model, parent.left);
      return (
        parent.right === child &&
        ((parent.operator === "&&" && when === true) ||
          (parent.operator === "||" && when === false))
      );
    }
    default:
      return false;
  }
}

/** Whether `$derived.by` is what `call` calls. */
const isDerivedBy = (call) =>
  call?.type === "CallExpression" &&
  call.callee.type === "MemberExpression" &&
  call.callee.object.type === "Identifier" &&
  call.callee.object.name === "$derived" &&
  call.callee.property.name === "by";

/** Whether `call` is Svelte's `onDestroy` given `fn` as its teardown. */
function isTeardown(model, call, fn) {
  if (
    call?.type !== "CallExpression" ||
    call.arguments[0] !== fn ||
    call.callee.type !== "Identifier"
  ) {
    return false;
  }
  const binding = bindingAt(model, call.callee.name, call.callee.start);
  return (
    binding?.kind === "import" &&
    binding.source === "svelte" &&
    binding.imported === "onDestroy"
  );
}

/**
 * Whether a server render runs `node`, from what holds it: where it stands,
 * or as an `onDestroy` teardown (`teardown`).
 */
function rendersAt(model, node) {
  let child = node;
  let parent = parentOf(model, node);
  while (parent) {
    if (BROWSER_ONLY.has(parent.type) || behindBrowser(model, parent, child)) {
      return null;
    }
    if (FUNCTIONS.has(child.type) && isTeardown(model, parent, child)) {
      return "teardown";
    }
    if (FUNCTIONS.has(child.type) && !isDerivedBy(parent)) {
      return null;
    }
    child = parent;
    parent = parentOf(model, parent);
  }
  return FUNCTIONS.has(child.type) ? null : "render";
}

export function renderDomReads(model) {
  const findings = [];
  if (inClientRoute(model.file) || onNoServer(model.file)) {
    return findings;
  }
  eachNode(model, (node) => {
    if (node.type !== "CallExpression") {
      return;
    }
    const name = calledName(model, node.callee);
    const at = name && rendersAt(model, node);
    if (at === "render") {
      findings.push({
        start: node.start,
        end: node.end,
        message: `${name} is a browser's alone, and a server render runs this call, where there is no document: the page answers 500. Call it where only a browser runs it: in an event handler, an effect, a transition or an attachment.`,
      });
    } else if (at === "teardown") {
      findings.push({
        start: node.start,
        end: node.end,
        message: `${name} is a browser's alone, and onDestroy runs its teardown at the end of every server render too, where there is no document: the page answers 500. Tear down what only a browser made in an effect's return (\`$effect(() => () => …)\`), which a server render never runs.`,
      });
    }
  });
  return findings;
}
