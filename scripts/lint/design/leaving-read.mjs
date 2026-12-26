// house/leaving-read: what Svelte reads of a block while or after it leaves,
// from state the block's going has already taken.
//
// A leaving block's effects stop and its deriveds answer from their last
// read, so most of what it draws is safe. Two reads are made again, against
// state as it stands then, and throw where the value they go through is the
// one that went:
//
// - a transition's own parameters, read as the outro starts, the `{#if}`
//   around them already false (`{#if note}` with
//   `out:fly={{ x: note.x }}`);
// - a `bind:this` through a snippet's argument, read again as the element is
//   taken down to know where its null goes, and with it all the snippet was
//   handed: a question that had gone took the whole composer down with it.
//
// Both measured on svelte 5.63.0 with `experimental.async`, as the dashboard
// compiles. A listener or a timer that reads gone state throws too, and is
// not read here: which of them can run while their block leaves is not in
// the source.
import { bindingAt, eachNode, parentOf } from "./model.mjs";

const COMPARED = new Set(["===", "!==", "==", "!="]);

const isNothing = (node) =>
  (node.type === "Literal" && node.value === null) ||
  (node.type === "Identifier" && node.name === "undefined");

/** A path as written, its optional links read as plain ones. */
const pathOf = (model, node) =>
  model.text.slice(node.start, node.end).replaceAll("?.", ".");

/** The paths `test` holds only while they are there, into `out`. */
function presentIn(model, test, out) {
  if (test.type === "LogicalExpression" && test.operator === "&&") {
    presentIn(model, test.left, out);
    presentIn(model, test.right, out);
  } else if (test.type === "ChainExpression") {
    // `a?.b`: `a` may be gone, and what hangs off it with it.
    let at = test.expression;
    while (at.type === "MemberExpression" && !at.optional) {
      at = at.object;
    }
    if (at.type === "MemberExpression") {
      out.push(pathOf(model, at.object));
    }
  } else if (test.type === "BinaryExpression" && COMPARED.has(test.operator)) {
    if (isNothing(test.right)) {
      out.push(pathOf(model, test.left));
    } else if (test.left.type === "ChainExpression") {
      presentIn(model, test.left, out);
    }
  } else if (test.type === "Identifier" || test.type === "MemberExpression") {
    out.push(pathOf(model, test));
  }
  return out;
}

/** Every node of the expression `node`, itself among them. */
function* within(node) {
  if (Array.isArray(node)) {
    for (const child of node) {
      yield* within(child);
    }
    return;
  }
  if (!node || typeof node !== "object" || typeof node.type !== "string") {
    return;
  }
  yield node;
  for (const [key, value] of Object.entries(node)) {
    if (key !== "metadata" && value && typeof value === "object") {
      yield* within(value);
    }
  }
}

/** The paths the `{#if}` blocks around `node` hold it under. */
function heldOver(model, node) {
  const paths = [];
  let child = node;
  let at = parentOf(model, node);
  while (at) {
    if (at.type === "IfBlock" && child === at.consequent) {
      presentIn(model, at.test, paths);
    }
    child = at;
    at = parentOf(model, at);
  }
  return paths;
}

/** A transition directive's reads through what its `{#if}` holds it under. */
function paramReads(model, node) {
  if (node.type !== "TransitionDirective" || !(node.outro && node.expression)) {
    return [];
  }
  const held = heldOver(model, node);
  return [...within(node.expression)]
    .filter(
      (read) =>
        read.type === "MemberExpression" &&
        held.includes(pathOf(model, read.object))
    )
    .map((read) => ({
      start: read.start,
      end: read.end,
      message: `A transition's parameters are read as its outro starts, when the \`{#if}\` around it is already false, so \`${model.text.slice(read.start, read.end)}\` is read through what has gone. Keep the value while the block stands (a \`let\` the derived writes only while there is one), or pass the transition a value that outlives it.`,
    }));
}

/** A `bind:this` that goes through a snippet's argument. */
function boundThroughArgument(model, node) {
  const through =
    node.type === "BindDirective" &&
    node.name === "this" &&
    [...within(node.expression)].some(
      (read) =>
        read.type === "Identifier" &&
        bindingAt(model, read.name, read.start)?.param?.owner.type ===
          "SnippetBlock"
    );
  return through
    ? [
        {
          start: node.start,
          end: node.end,
          message:
            "Svelte reads this again as it takes the element down, to know where its null goes, and with it all the snippet was handed, from state the block's going has taken. Hold the element with an attachment (`{@attach}`) that keeps the node and lets it go.",
        },
      ]
    : [];
}

/** The findings of house/leaving-read in a file. */
export function leavingReads(model) {
  const findings = [];
  eachNode(model, (node) => {
    findings.push(
      ...paramReads(model, node),
      ...boundThroughArgument(model, node)
    );
  });
  return findings;
}
