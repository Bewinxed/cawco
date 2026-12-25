// house/question-words: a question's words are never put out as they were
// written. An agent may name a thing in them by its `cawco:` link
// (`[Retry plan](cawco:artifact/<id>)`), and drawn bare the brackets and the
// address stand on the card as text nobody can press.
//
// Where the question is large enough to press, <AskedWords text={…} />
// (src/lib/cawco/AskedWords.svelte) draws each link as its chip. On one line,
// and in a name read out, `plainReferences(…)` (core reference-faces.ts)
// leaves its plain name.
//
// What the rule reads, in a Svelte file's markup: `{…}` in the text, or in an
// attribute read as text (`aria-label`, `alt`, `title`), that gives a
// `question` property as it is, through a `??`, `||` or `? :` too. A words
// module's own `question` (`words.question`) is the product's.
import { eachNode, parentOf } from "./model.mjs";

const READ_AS_TEXT = new Set(["alt", "aria-label", "title"]);
const WORDS_MODULE = /words$/iu;

const MESSAGE =
  "A question's words as written: a link in them shows its brackets and address. Draw them with <AskedWords text={…} />, or on one line and in a name with plainReferences(…) (core reference-faces.ts).";

/** The expressions `node` may give: itself, or each side of a choice between them. */
const given = (node) => {
  switch (node?.type) {
    case "LogicalExpression":
      return [...given(node.left), ...given(node.right)];
    case "ConditionalExpression":
      return [...given(node.consequent), ...given(node.alternate)];
    case "ChainExpression":
    case "TSNonNullExpression":
      return given(node.expression);
    default:
      return node ? [node] : [];
  }
};

/** Whether `node` is a question's words: a `question` property of what is no words module. */
const isQuestion = (node) =>
  node.type === "MemberExpression" &&
  !node.computed &&
  node.property.name === "question" &&
  !(node.object.type === "Identifier" && WORDS_MODULE.test(node.object.name));

/** Whether the tag `node` puts out text: it stands in the markup, or in an attribute read as text. */
const readAsText = (model, node) => {
  const parent = parentOf(model, node);
  return parent?.type === "Attribute"
    ? READ_AS_TEXT.has(parent.name)
    : parent?.type === "Fragment";
};

export function questionWords(model) {
  const findings = [];
  eachNode(model, (node) => {
    if (node.type !== "ExpressionTag" || !readAsText(model, node)) {
      return;
    }
    for (const one of given(node.expression).filter(isQuestion)) {
      findings.push({ start: one.start, end: one.end, message: MESSAGE });
    }
  });
  return findings;
}
