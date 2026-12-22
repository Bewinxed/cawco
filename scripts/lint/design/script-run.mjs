// house/script-run-names-limit: motion on the dashboard is CSS on the
// component's own state. A script runs an animation (`el.animate()`) only
// where a stylesheet can't, and the line above the call says what stops it:
//
//   // CSS can't: it flies between two boxes read off the page.
//   const run = el.animate(frames, timing);
//
// Svelte's own transitions are script too: a `css` function an `in:`, `out:`
// or `transition:` answers is played as one keyframe for every sixtieth of
// a second, and so is each of `svelte/transition` and `svelte/animate`. The
// directive says when; the look is the stylesheet's (platform/arrives
// `turns`, the kit's `Unfold`). One left names its limit the same way, above
// its `css` or its import.
//
// What has stopped one: an end read off the page (a box, a height from
// where another run has it), keyframes worked out for every frame, a start
// or a clock taken from another run, a hand's speed. A fade, a state's own
// look, a wait or a row of steps is the stylesheet's (`plays`, motion/
// style-ran, puts its class on for as long as it runs).
//
// A run holds nothing once it has finished: `fill` is never "forwards" or
// "both". The place it ends at is written on the element, or drawn from its
// state, under the run. And its call site cancels it when it finishes:
// WebKit keeps every finished Animation nobody cancelled, and its element
// with it, for the page's life (iOS 27.3 Simulator: 10,000 runs, +86 MB;
// each cancelled once it ended, +1 MB). `fill: "backwards"` stands: it
// holds the first frame through a delay, and nothing after.
import { eachNode } from "./model.mjs";

const LIMIT = /^\s*\/\/ CSS can't: \S/u;
const HOLDS = new Set(["forwards", "both"]);

const UNNAMED =
  "A script runs an animation only where a stylesheet can't: say what stops CSS on the line above, `// CSS can't: <why>`, or move it to the component's state (scripts/lint/design/script-run.mjs).";
const PLAYED =
  "Svelte plays this as script keyframes, one for every sixtieth of a second. Let the stylesheet move it (platform/arrives `turns`, `fades`, `appear`; the kit's `Unfold` for a fold), or say what stops CSS on the line above, `// CSS can't: <why>` (scripts/lint/design/script-run.mjs).";
const HELD =
  'A run holds nothing once it has finished: write where it ends on the element, or draw it from its state, and leave `fill` out ("backwards" for a delay). WebKit keeps a finished run nobody cancels for the page\'s life (scripts/lint/design/script-run.mjs).';

/** The name `node` is called or keyed by, as written. */
const nameOf = (node, computed) => {
  if (!computed && node.type === "Identifier") {
    return node.name;
  }
  return node.type === "Literal" ? node.value : null;
};

/** `el.animate(…)`, `el?.animate(…)`. */
const animates = (node) =>
  node.type === "CallExpression" &&
  node.callee.type === "MemberExpression" &&
  nameOf(node.callee.property, node.callee.computed) === "animate";

/** The values an expression may come to, through a condition or a cast. */
const valuesOf = (node) => {
  switch (node.type) {
    case "ConditionalExpression":
      return [node.consequent, node.alternate].flatMap(valuesOf);
    case "LogicalExpression":
      return [node.left, node.right].flatMap(valuesOf);
    case "TSAsExpression":
    case "TSSatisfiesExpression":
      return valuesOf(node.expression);
    default:
      return node.type === "Literal" ? [node.value] : [];
  }
};

/** `fill: "forwards"`, `fill: "both"`, one side of a condition too. */
const holds = (node) =>
  node.type === "Property" &&
  nameOf(node.key, node.computed) === "fill" &&
  valuesOf(node.value).some((value) => HOLDS.has(value));

/** `css` handed to Svelte: a function beside the `duration` it plays over. */
const playsCss = (node, parent) =>
  node.type === "Property" &&
  nameOf(node.key, node.computed) === "css" &&
  parent?.type === "ObjectExpression" &&
  parent.properties.some(
    (one) =>
      one.type === "Property" && nameOf(one.key, one.computed) === "duration"
  );

const PLAYERS = new Set(["svelte/transition", "svelte/animate"]);
/** A value imported from Svelte's own transitions; its types run nothing. */
const importsPlayer = (node) =>
  node.type === "ImportDeclaration" &&
  PLAYERS.has(node.source.value) &&
  node.importKind !== "type" &&
  node.specifiers.some((one) => one.importKind !== "type");

/** The line of `text` above the one `at` stands on. */
const lineAbove = (text, at) => {
  const line = text.lastIndexOf("\n", at - 1);
  return line < 0 ? "" : text.slice(text.lastIndexOf("\n", line - 1) + 1, line);
};

export function scriptRuns(model) {
  const findings = [];
  eachNode(model, (node, parent) => {
    const named = () => LIMIT.test(lineAbove(model.text, node.start));
    if (animates(node) && !named()) {
      findings.push({ start: node.start, end: node.end, message: UNNAMED });
    } else if ((playsCss(node, parent) || importsPlayer(node)) && !named()) {
      findings.push({ start: node.start, end: node.end, message: PLAYED });
    } else if (holds(node)) {
      findings.push({ start: node.start, end: node.end, message: HELD });
    }
  });
  return findings;
}
