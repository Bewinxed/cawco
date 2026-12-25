/**
 * Product code loads nothing from a mock files' folder (`.cawco/ui-mocks`,
 * core ui-mocks.ts): what stands there is a states file or a helper only
 * states files use, git keeps none of it, and a build made from the
 * project's git alone would not find it. A part both need is the product's:
 * it stands in the product's source, and the story imports it from there.
 *
 * It reads every way a module names a file: an import or a re-export, an
 * `import()` or a `require()`, a type's `import("…")`, `import.meta.glob`
 * and `new URL(…)`. A mock file's own imports are its own
 * (golar.config.ts hands it every file the switch check reads).
 * scripts/lint/fixtures/mock-import.ts holds what it must report and what it
 * must let stand.
 */
import { defineRule } from "golar/unstable";
import {
  isArrayLiteralExpression,
  isCallExpression,
  isExportDeclaration,
  isExternalModuleReference,
  isIdentifier,
  isImportDeclaration,
  isLiteralTypeNode,
  isNewExpression,
  isNoSubstitutionTemplateLiteral,
  isPropertyAccessExpression,
  isStringLiteral,
  type Node,
  type SourceFile,
  SyntaxKind,
} from "golar/unstable-tsgo";
import { UI_MOCKS_DIR } from "../../packages/core/src/ui-mocks.ts";
import { isMockFile } from "../lib/ui-mocks.ts";

const MESSAGE = `Product code loads nothing from ${UI_MOCKS_DIR}: git keeps none of it, so a build has no such file. Move what both need into the product's source, and import it from there in the states file too.`;

/** Whether `call` loads what its arguments name: `import()`, `require()`, `import.meta.glob()`, `new URL()`. */
const loads = (call: Node): boolean => {
  if (isNewExpression(call)) {
    return isIdentifier(call.expression) && call.expression.text === "URL";
  }
  if (!isCallExpression(call)) {
    return false;
  }
  const named = call.expression;
  return (
    named.kind === SyntaxKind.ImportKeyword ||
    (isIdentifier(named) && named.text === "require") ||
    (isPropertyAccessExpression(named) && named.name.text === "glob")
  );
};

/** Whether the string `node` names a module or a file its own loads. */
const namesFile = (node: Node): boolean => {
  const { parent } = node;
  return (
    isImportDeclaration(parent) ||
    isExportDeclaration(parent) ||
    isExternalModuleReference(parent) ||
    isLiteralTypeNode(parent) ||
    loads(isArrayLiteralExpression(parent) ? parent.parent : parent)
  );
};

export const noMockImport = defineRule({
  name: "house/no-mock-import",
  setup(context) {
    const file: SourceFile = context.sourceFile;
    if (isMockFile(file.fileName)) {
      return;
    }
    const visit = (node: Node): void => {
      if (
        (isStringLiteral(node) || isNoSubstitutionTemplateLiteral(node)) &&
        isMockFile(node.text) &&
        namesFile(node)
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
