// house/click-stop-follows-link: a click stopped short of the document is
// one SvelteKit's router never hears. The router takes a link's click on the
// document (@sveltejs/kit client.js, `container.addEventListener('click', …)`
// on `document.documentElement`), so a link pressed under a listener that
// stops the click is left to the browser: a whole page load. Every link in a
// sheet, a dialog or a drawer loaded the page so (ui/top-layer.ts
// `ownPresses`, Simulator report ca7f0ed1).
//
// A listener a file adds for clicks (`addEventListener` or svelte/events'
// `on`, its event named as a string, a `const` holding one, or an item of a
// `const` list it maps over) that stops one (`stopPropagation`,
// `stopImmediatePropagation`) also says what becomes of it: it prevents its
// default (the press is meant to do nothing, a drag's or a swipe's end) or
// hands its link to the router (top-layer.ts `followInApp`). A control's own
// `onclick` in markup is its control's, and stands.
import { bindingAt, eachNode } from "./model.mjs";

const MESSAGE =
  "A click this listener stops never reaches SvelteKit's router, which hears links on the document: a link pressed under it loads the whole page. Prevent its default where the press is meant to do nothing, or hand its link on (ui/top-layer.ts `followInApp`) (scripts/lint/design/click-stop.mjs).";

const FUNCTIONS = new Set([
  "ArrowFunctionExpression",
  "FunctionExpression",
  "FunctionDeclaration",
]);
const STOPS = new Set(["stopPropagation", "stopImmediatePropagation"]);
const SAYS = new Set(["preventDefault", "followInApp"]);

const unwrap = (node) => {
  let at = node;
  while (
    at &&
    (at.type === "TSAsExpression" ||
      at.type === "TSSatisfiesExpression" ||
      at.type === "TSNonNullExpression" ||
      at.type === "ParenthesizedExpression")
  ) {
    at = at.expression;
  }
  return at;
};

/** The name a call calls: `f()`'s `f`, `a.b()`'s `b`. */
const calleeName = (call) => {
  const callee = unwrap(call.callee);
  if (callee?.type === "Identifier") {
    return callee.name;
  }
  if (callee?.type === "MemberExpression" && !callee.computed) {
    return callee.property.name;
  }
  return null;
};

/** The strings a list's `const` names. */
function listStrings(model, node) {
  const at = unwrap(node);
  if (at?.type === "ArrayExpression") {
    return at.elements.flatMap((one) =>
      one?.type === "Literal" && typeof one.value === "string"
        ? [one.value]
        : []
    );
  }
  if (at?.type === "Identifier") {
    const binding = bindingAt(model, at.name, at.start);
    return binding?.init ? listStrings(model, binding.init) : [];
  }
  return [];
}

/** Whether an event named by `node` takes clicks: "click" itself, a `const` holding it, or a `.map` item of a list holding it. */
function takesClicks(model, node) {
  const at = unwrap(node);
  if (at?.type === "Literal") {
    return at.value === "click";
  }
  if (at?.type !== "Identifier") {
    return false;
  }
  const binding = bindingAt(model, at.name, at.start);
  if (binding?.init) {
    return takesClicks(model, binding.init);
  }
  const owner = binding?.param?.owner;
  const mapped = owner && model.parents.get(owner);
  if (
    mapped?.type === "CallExpression" &&
    calleeName(mapped) === "map" &&
    mapped.callee.type === "MemberExpression"
  ) {
    return listStrings(model, mapped.callee.object).includes("click");
  }
  return false;
}

/** The function a handler names: written in place, or a binding the file gives it. */
function handlerOf(model, node) {
  const at = unwrap(node);
  if (FUNCTIONS.has(at?.type)) {
    return at;
  }
  if (at?.type === "Identifier") {
    const binding = bindingAt(model, at.name, at.start);
    const fn = binding?.fn ?? unwrap(binding?.init);
    return FUNCTIONS.has(fn?.type) ? fn : null;
  }
  return null;
}

/** The calls under `node`, by the name each calls. */
function callsUnder(node) {
  const found = [];
  const visit = (at) => {
    if (Array.isArray(at)) {
      for (const one of at) {
        visit(one);
      }
      return;
    }
    if (!at || typeof at !== "object" || typeof at.type !== "string") {
      return;
    }
    if (at.type === "CallExpression") {
      found.push({ name: calleeName(at), node: at });
    }
    for (const [key, value] of Object.entries(at)) {
      if (key !== "metadata" && key !== "loc" && value) {
        visit(value);
      }
    }
  };
  visit(node.body);
  return found;
}

/** The click listeners a file adds that stop a click and say nothing of its link. */
export function clickStops(model) {
  const findings = [];
  const seen = new Set();
  eachNode(model, (node) => {
    if (node.type !== "CallExpression") {
      return;
    }
    const name = calleeName(node);
    let type;
    let handler;
    if (name === "addEventListener") {
      [type, handler] = node.arguments;
    } else if (name === "on" && unwrap(node.callee).type === "Identifier") {
      [, type, handler] = node.arguments;
    } else {
      return;
    }
    if (!(type && handler && takesClicks(model, type))) {
      return;
    }
    const fn = handlerOf(model, handler);
    if (!fn || seen.has(fn)) {
      return;
    }
    seen.add(fn);
    const calls = callsUnder(fn);
    if (calls.some((call) => SAYS.has(call.name))) {
      return;
    }
    for (const call of calls) {
      if (STOPS.has(call.name)) {
        findings.push({
          start: call.node.start,
          end: call.node.end,
          message: MESSAGE,
        });
      }
    }
  });
  return findings;
}
