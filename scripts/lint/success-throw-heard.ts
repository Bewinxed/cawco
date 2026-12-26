/**
 * A failure handler that is told the error hears a throw of the success
 * handler before it too: `read.then(take).catch(say)`, never
 * `read.then(take, say)`. The second leaves a throw inside `take` to the
 * page's uncaught errors alone: what `say` would have put right (a read
 * marked as asked, a "reading" that never ends) stands as it was. A body of
 * the wrong shape taken for a list threw so in fleet-commands.svelte.ts
 * (2026-12-26).
 *
 * Only a `.then` whose promise nobody holds further (a statement of its
 * own), and only a failure handler written there with a parameter for the
 * error: one that ignores it (`() => undefined`, an animation cancelled)
 * would swallow the throw, which the page's error reporter now hears.
 *
 * golar.config.ts runs it over the dashboard's source;
 * scripts/lint/fixtures/success-throw.ts holds what it must report and what
 * it must let stand.
 */
import { defineRule } from "golar/unstable";
import {
  isArrowFunction,
  isCallExpression,
  isExpressionStatement,
  isFunctionExpression,
  isPropertyAccessExpression,
  type Node,
  type SourceFile,
} from "golar/unstable-tsgo";

const MESSAGE =
  "A throw in this success handler never reaches the failure handler beside it: write .then(success).catch(failure).";

/** Whether `node` is a function written in place that takes what it is called with. */
const takesTheError = (node: Node | undefined): boolean =>
  node !== undefined &&
  (isArrowFunction(node) || isFunctionExpression(node)) &&
  node.parameters.length > 0;

export const successThrowHeard = defineRule({
  name: "house/success-throw-heard",
  setup(context) {
    const file: SourceFile = context.sourceFile;
    const visit = (node: Node): void => {
      if (
        isCallExpression(node) &&
        isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === "then" &&
        takesTheError(node.arguments[1]) &&
        isExpressionStatement(node.parent)
      ) {
        context.report({
          message: MESSAGE,
          range: { begin: node.expression.name.getStart(file), end: node.end },
        });
      }
      node.forEachChild(visit);
    };
    file.forEachChild(visit);
  },
});
