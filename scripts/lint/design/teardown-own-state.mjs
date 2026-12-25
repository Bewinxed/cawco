import { bindingAt, eachNode, listedAs, parentOf } from "./model.mjs";

/** Files whose write still waits for its fix, from apps/dashboard, each with whose it is: the fix takes its line out. */
const WAITING = new Map([]);

const FUNCTIONS = new Set([
  "ArrowFunctionExpression",
  "FunctionExpression",
  "FunctionDeclaration",
]);
/** Wrappers an expression's value passes through unchanged. */
const SAME = new Set([
  "TSAsExpression",
  "TSNonNullExpression",
  "TSSatisfiesExpression",
  "ParenthesizedExpression",
]);

/** Whether `node` calls the rune `name`, or one of the `members` on it. */
function isRune(node, name, members) {
  if (node?.type !== "CallExpression") {
    return false;
  }
  const { callee } = node;
  if (callee.type === "Identifier") {
    return callee.name === name && members.includes("");
  }
  return (
    callee.type === "MemberExpression" &&
    callee.object.type === "Identifier" &&
    callee.object.name === name &&
    members.includes(callee.property.name)
  );
}
const isState = (node) => isRune(node, "$state", ["", "raw"]);

/** Whether `call` calls `name` as `svelte` exports it. */
function callsSvelte(model, call, name) {
  if (
    call?.type !== "CallExpression" ||
    call.callee.type !== "Identifier" ||
    call.callee.name !== name
  ) {
    return false;
  }
  const binding = bindingAt(model, name, call.callee.start);
  return binding?.kind === "import" && binding.source === "svelte";
}

/** Whether `fn` is a teardown: `onDestroy`'s, or what a function returns to be called with nothing. */
function isTeardown(model, fn) {
  const parent = parentOf(model, fn);
  if (callsSvelte(model, parent, "onDestroy")) {
    return true;
  }
  return (
    fn.params.length === 0 &&
    (parent?.type === "ReturnStatement" ||
      (parent?.type === "ArrowFunctionExpression" && parent.body === fn))
  );
}

/** Whether `node` runs as a teardown runs: in its body, or in an `untrack` it calls there. */
function inTeardown(model, node) {
  let at = parentOf(model, node);
  while (at) {
    if (FUNCTIONS.has(at.type)) {
      if (isTeardown(model, at)) {
        return true;
      }
      if (!callsSvelte(model, parentOf(model, at), "untrack")) {
        return false;
      }
    }
    at = parentOf(model, at);
  }
  return false;
}

/** The class `node` stands in. */
function classOf(model, node) {
  let at = parentOf(model, node);
  while (at && at.type !== "ClassBody") {
    at = parentOf(model, at);
  }
  return at;
}

const fieldName = (key) =>
  key.type === "PrivateIdentifier" || key.type === "PrivateName"
    ? `#${key.name ?? key.id?.name}`
    : key.name;

/** The state `node` reads or writes: its variable's binding, or its class field; null when it is none of the file's. */
function stateOf(model, node) {
  let at = node;
  for (;;) {
    if (SAME.has(at.type)) {
      at = at.expression;
    } else if (at.type === "Identifier") {
      const binding = bindingAt(model, at.name, at.start);
      return isState(binding?.init) ? binding : null;
    } else if (at.type !== "MemberExpression") {
      return null;
    } else if (at.object.type === "ThisExpression") {
      if (at.computed) {
        return null;
      }
      const name = fieldName(at.property);
      return (
        classOf(model, at)?.body.find(
          (member) =>
            member.type === "PropertyDefinition" &&
            isState(member.value) &&
            fieldName(member.key) === name
        ) ?? null
      );
    } else {
      at = at.object;
    }
  }
}

/** Whether `node` reads `state` as the teardown sees it. */
function reads(model, node, state) {
  if (Array.isArray(node)) {
    return node.some((child) => reads(model, child, state));
  }
  if (!node || typeof node !== "object" || typeof node.type !== "string") {
    return false;
  }
  if (isRune(node, "$state", ["eager"])) {
    return false;
  }
  if (
    (node.type === "Identifier" || node.type === "MemberExpression") &&
    stateOf(model, node) === state
  ) {
    return true;
  }
  return Object.entries(node).some(
    ([key, value]) =>
      key !== "metadata" &&
      !(key === "property" && !node.computed) &&
      !(key === "key" && !node.computed) &&
      value &&
      typeof value === "object" &&
      reads(model, value, state)
  );
}

/** The findings of house/teardown-own-state in a file. */
export function teardownOwnState(model) {
  const findings = [];
  if (WAITING.has(listedAs(model.file))) {
    return findings;
  }
  eachNode(model, (node) => {
    const target =
      node.type === "AssignmentExpression" ? node.left : node.argument;
    if (
      node.type !== "AssignmentExpression" &&
      node.type !== "UpdateExpression"
    ) {
      return;
    }
    const state = stateOf(model, target);
    if (!(state && inTeardown(model, node))) {
      return;
    }
    if (
      node.type === "UpdateExpression" ||
      node.operator !== "=" ||
      reads(model, node.right, state)
    ) {
      const name = model.text.slice(target.start, target.end);
      findings.push({
        start: node.start,
        end: node.end,
        message: `A teardown reads \`${name}\` as it stood before the change that tears it down, so this writes away what joined since. Keep an entry for each holder in a SvelteSet or a SvelteMap (svelte/reactivity) and \`delete\` it here; a count is its \`size\`.`,
      });
    }
  });
  return findings;
}
