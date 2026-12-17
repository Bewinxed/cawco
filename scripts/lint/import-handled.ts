/**
 * Every dynamic `import()` is awaited, returned, or given a `.catch`, so a
 * chunk that fails to load is heard. In WebKit an `import()` that rejects
 * with nobody holding it fires no `unhandledrejection` at all (Playwright
 * WebKit 2405: `import("/missing.js")` in a module script fires none, where
 * the same import awaited in an async function does), so the page's error
 * reporter (apps/dashboard/src/lib/platform/error-report.ts) never hears that
 * a part of the app failed to load, on a phone above all.
 *
 * Held means the promise reaches, through `.then(…)` and `.finally(…)` and
 * through `Promise.all`/`allSettled`/`race`/`any`, one of:
 * - an `await`;
 * - a `return`, or an arrow function's body: the caller holds it;
 * - a `.catch(…)`, or a `.then(…, onRejected)`.
 * Anything else (a statement of its own, a promise kept in a variable or a
 * field, one handed to a function that is not Promise's) is a finding.
 *
 * golar.config.ts runs it over the code a page runs (the dashboard's source,
 * core's and the preview overlay's); scripts/lint/fixtures/import-handled.ts
 * holds what it must report and what it must let stand.
 */
import { defineRule } from "golar/unstable";
import {
  isArrayLiteralExpression,
  isArrowFunction,
  isAsExpression,
  isAwaitExpression,
  isCallExpression,
  isIdentifier,
  isImportExpression,
  isNonNullExpression,
  isParenthesizedExpression,
  isPropertyAccessExpression,
  isReturnStatement,
  isSatisfiesExpression,
  type Node,
  type SourceFile,
} from "golar/unstable-tsgo";

const MESSAGE =
  "A dynamic import() nobody holds: await it, return it, or give it a .catch, so a chunk that fails to load reaches the error reporter (WebKit fires no unhandledrejection for it).";

/** Promise's combinators: a promise in their list is held as far as theirs is. */
const COMBINATORS = new Set(["all", "allSettled", "any", "race"]);

/** Whether `node` is a call of `Promise.<combinator>`. */
const isCombinator = (node: Node): boolean =>
  isCallExpression(node) &&
  isPropertyAccessExpression(node.expression) &&
  isIdentifier(node.expression.expression) &&
  node.expression.expression.text === "Promise" &&
  COMBINATORS.has(node.expression.name.text);

/** Whether the promise `node` stands for reaches an await, a return or a rejection handler. */
const held = (node: Node): boolean => {
  const { parent } = node;
  if (
    isParenthesizedExpression(parent) ||
    isAsExpression(parent) ||
    isSatisfiesExpression(parent) ||
    isNonNullExpression(parent)
  ) {
    return held(parent);
  }
  if (isAwaitExpression(parent) || isReturnStatement(parent)) {
    return true;
  }
  if (isArrowFunction(parent)) {
    return parent.body === node;
  }
  if (
    isPropertyAccessExpression(parent) &&
    parent.expression === node &&
    isCallExpression(parent.parent) &&
    parent.parent.expression === parent
  ) {
    const call = parent.parent;
    const method = parent.name.text;
    if (
      method === "catch" ||
      (method === "then" && call.arguments.length > 1)
    ) {
      return true;
    }
    return (method === "then" || method === "finally") && held(call);
  }
  if (isArrayLiteralExpression(parent) && isCombinator(parent.parent)) {
    return held(parent.parent);
  }
  return false;
};

export const importHandled = defineRule({
  name: "house/import-handled",
  setup(context) {
    const file: SourceFile = context.sourceFile;
    const visit = (node: Node): void => {
      if (
        isCallExpression(node) &&
        isImportExpression(node.expression) &&
        !held(node)
      ) {
        context.report({
          message: MESSAGE,
          range: { begin: node.getStart(file), end: node.end },
        });
      }
      node.forEachChild(visit);
    };
    file.forEachChild(visit);
  },
});
