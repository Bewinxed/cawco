// house/no-separator-glyph: text a person reads never joins facts with a
// punctuation mark. A middle dot, a bullet, a dash, or a slash or pipe
// standing between spaces is a seam the design system draws instead: each
// fact its own element, set apart by the kit's `Facts`
// (src/lib/components/ui/facts) or a line of its own, in a quieter type and
// colour role where it is secondary (DESIGN.md, Words).
//
// What the rule reads as person-facing:
//
// - a `.svelte` file's markup: its text, its attributes' text (all but the
//   ones that hold code: `class`, `style`, an SVG's geometry, a URL), and the
//   strings and template text of the expressions in it;
// - every string and template text in a module of the product's words
//   (packages/core/src/words) and in the dashboard's own code, for the marks
//   that only ever mean a seam (`·`, `•`, `—` and their kin), and for a
//   dash, slash or pipe between spaces in the words and in markup;
// - a `.join(…)` whose separator is any of them.
//
// A comment is no string and is never read. A string the code only reads
// (an operand of a comparison, what a `split`, `includes`, `replace` or a
// `startsWith` looks for, a TypeScript literal type) is no text shown, and
// is left; so is a call to `console`, which a person never reads, the
// text of a `<code>`, `<pre>`, `<kbd>` or `<samp>` and a backticked code
// span in words, which show code as it is. What a tool printed, shown as
// it printed (a mock transcript's output), is a recording: a file of its
// own, imported with `?raw`, never a string of code.
//
// A mark that joins nothing stands: a masked secret's dots, a string that
// is a dash alone (a value not known), a list's bullet that opens a line
// before a space (after a line feed, or after the line's indent written as
// an interpolation: `${indent}• ${item}`), and a mark alone as a property's
// value, a glyph named in a table (`{ disc: "\u2022" }`), and a slash or pipe
// named as a key by what it is for (`Type / for commands`).
import { eachNode, parentOf } from "./model.mjs";

/** Marks that only ever mean a seam between two pieces. */
const SEAM = /[\u00B7\u2022\u2219\u22C5\u2027\u30FB\u2014]/u;
/**
 * A dash, slash or pipe standing alone between spaces: `a \u2013 b`, `a / b`.
 * A hyphen that starts a line is a list's bullet, and is left.
 */
const SPACED = /[^\S\n][\u2012\u2013\u2015/|-]\s/u;
/** A masked secret's dots, which stand for its characters and join nothing. */
const MASK = /[\u2022\u25CF]{3,}/gu;
/** A code span in words (`curl … | bash`), which shows code as it is. */
const CODE_SPAN = /`[^`\n]*`/gu;
/** A string that is a dash alone: a value not known, which joins nothing. */
const LONE_DASH = /^[\u2013\u2014]$/u;
/** A string that is one seam's mark alone, which joins nothing by itself. */
const LONE_MARK = new RegExp(`^${SEAM.source}$`, "u");
/** A list's bullet after a line feed, before a space (`\n• first item`). */
const BULLET = /\n[^\S\n]*[\u2022\u2219][^\S\n]/gu;
/**
 * A list's bullet opening a template's piece flush, before a space: it
 * follows the line's indent (`${indent}• `). A seam stands between spaces
 * (`${a} • ${b}`).
 */
const BULLET_OPENING = /^[\u2022\u2219][^\S\n]/u;

/** Elements whose text shows code as it is. */
const VERBATIM = new Set(["code", "pre", "kbd", "samp", "script", "style"]);
/** Attributes whose text is code, a path or geometry, never words. */
const CODE_ATTRIBUTES = new Set([
  "class",
  "style",
  "d",
  "points",
  "viewBox",
  "transform",
  "href",
  "src",
  "srcset",
  "id",
  "for",
  "name",
  "type",
  "pattern",
  "accept",
]);
/** Methods whose first argument is looked for, not shown. */
const READERS = new Set([
  "split",
  "includes",
  "startsWith",
  "endsWith",
  "indexOf",
  "lastIndexOf",
  "replace",
  "replaceAll",
  "match",
  "matchAll",
  "search",
  "test",
  "has",
  "get",
  "delete",
]);
const COMPARISONS = new Set(["===", "!==", "==", "!="]);

const MESSAGE =
  "puts a punctuation mark between pieces of text. Make each fact its own element and let the design system set them apart: the kit's Facts (ui/facts) for quieter facts side by side, a line of its own for a clause, a Badge where the kit has one; or say it as a plain sentence.";

/** The string a literal or a template piece holds, or null. */
function textOf(node) {
  if (node.type === "Literal" && typeof node.value === "string") {
    return node.value;
  }
  if (node.type === "TemplateElement") {
    return node.value.cooked ?? node.value.raw;
  }
  return null;
}

/** The name a call's callee is called by: `join` for `parts.join(…)`. */
function calledName(call) {
  const { callee } = call;
  if (callee.type === "MemberExpression" && !callee.computed) {
    return callee.property.name ?? null;
  }
  return callee.type === "Identifier" ? callee.name : null;
}

/** Whether `call` is `console.<anything>(…)`. */
function isConsole(call) {
  const { callee } = call;
  return (
    callee.type === "MemberExpression" &&
    callee.object.type === "Identifier" &&
    callee.object.name === "console"
  );
}

/**
 * Whether the string at `node` is only read by the code: compared, looked
 * for, a key, a module's name, a type, or written to the console.
 */
function onlyRead(model, node) {
  let child = node.type === "TemplateElement" ? parentOf(model, node) : node;
  let parent = parentOf(model, child);
  if (!parent) {
    return false;
  }
  switch (parent.type) {
    case "BinaryExpression":
      if (COMPARISONS.has(parent.operator)) {
        return true;
      }
      break;
    case "ImportDeclaration":
    case "ExportNamedDeclaration":
    case "ExportAllDeclaration":
    case "ImportExpression":
    case "TSLiteralType":
    case "TSEnumMember":
    case "SwitchCase":
      return true;
    case "Property":
      if (parent.key === child && !parent.computed) {
        return true;
      }
      break;
    case "CallExpression":
      if (
        parent.arguments[0] === child &&
        READERS.has(calledName(parent) ?? "")
      ) {
        return true;
      }
      break;
    case "NewExpression":
      if (
        parent.callee.type === "Identifier" &&
        parent.callee.name === "RegExp"
      ) {
        return true;
      }
      break;
    default:
      break;
  }
  // A string anywhere in a console call's arguments.
  while (parent) {
    if (parent.type === "CallExpression" && isConsole(parent)) {
      return true;
    }
    child = parent;
    parent = parentOf(model, parent);
  }
  return false;
}

/** Whether `node` stands inside the markup's verbatim text or a code attribute. */
function inVerbatim(model, node) {
  let parent = parentOf(model, node);
  while (parent) {
    if (
      (parent.type === "RegularElement" || parent.type === "SvelteElement") &&
      VERBATIM.has(parent.name)
    ) {
      return true;
    }
    if (
      (parent.type === "Attribute" && CODE_ATTRIBUTES.has(parent.name)) ||
      parent.type === "StyleDirective"
    ) {
      return true;
    }
    parent = parentOf(model, parent);
  }
  return false;
}

/** Whether `node` is in a `.svelte` file's markup (not its scripts). */
function inMarkup(model, node) {
  if (model.kind !== "svelte") {
    return false;
  }
  const { fragment } = model.ast;
  return node.start >= fragment.start && node.end <= fragment.end;
}

/** Whether `node` is the separator a `.join(…)` puts between its parts. */
function joinSeparator(model, node) {
  const parent = parentOf(model, node);
  return (
    parent?.type === "CallExpression" &&
    parent.arguments[0] === node &&
    calledName(parent) === "join"
  );
}

/** Whether `text` holds a seam's mark, a masked secret's dots aside. */
const hasSeam = (text) => SEAM.test(text.replace(MASK, ""));
/**
 * Whether a template's piece opens a line: the line before it holds only an
 * interpolation (`${indent}• ${item}`), the piece before it empty or ending
 * in a line feed.
 */
function opensLine(model, node) {
  if (node.type !== "TemplateElement") {
    return false;
  }
  const { quasis } = parentOf(model, node);
  const at = quasis.indexOf(node);
  const before = at > 0 ? textOf(quasis[at - 1]) : null;
  return before !== null && (before === "" || before.endsWith("\n"));
}

/** What `node`'s text says past its list's bullets. */
function pastBullets(model, node, text) {
  const past = text.replace(BULLET, "\n");
  return opensLine(model, node) ? past.replace(BULLET_OPENING, "") : past;
}
/** A slash or pipe named as a key by what it is for (`Type / for commands`), which joins nothing. */
const KEY_NAMED = /(?<=\s)[/|](?=\sfor\s)/gu;
/** Whether `text` holds a spaced dash, slash or pipe outside its code spans and the keys it names. */
const hasSpaced = (text) =>
  SPACED.test(text.replace(CODE_SPAN, "").replace(KEY_NAMED, ""));

/** What a markup text says wrong, or null. */
function textFinding(model, node) {
  if (inVerbatim(model, node)) {
    return null;
  }
  return hasSeam(node.data) || hasSpaced(node.data) ? "This text" : null;
}

/** What a string or a template's piece says wrong, and where, or null. */
function stringFinding(model, node, words) {
  const text = textOf(node);
  if (text === null || inVerbatim(model, node) || onlyRead(model, node)) {
    return null;
  }
  const literal =
    node.type === "TemplateElement" ? parentOf(model, node) : node;
  if (joinSeparator(model, literal) && (hasSeam(text) || hasSpaced(text))) {
    return { at: literal, what: "This join" };
  }
  if (node.type === "Literal" && LONE_DASH.test(text)) {
    return null;
  }
  const holder = parentOf(model, node);
  if (
    LONE_MARK.test(text) &&
    holder?.type === "Property" &&
    holder.value === node
  ) {
    return null;
  }
  const spacedCounts = words || inMarkup(model, node);
  return hasSeam(pastBullets(model, node, text)) ||
    (spacedCounts && hasSpaced(text))
    ? { at: node, what: "This string" }
    : null;
}

/**
 * The findings in one file. `words` says the whole file is the product's
 * words (packages/core/src/words), where a spaced dash, slash or pipe is
 * read in every string as it is in markup.
 */
export function separatorGlyphs(model, { words = false } = {}) {
  const findings = [];
  const report = (node, what) =>
    findings.push({
      start: node.start,
      end: node.end,
      message: `${what} ${MESSAGE}`,
    });
  eachNode(model, (node) => {
    if (node.type === "Text") {
      const what = textFinding(model, node);
      if (what) {
        report(node, what);
      }
      return;
    }
    const found = stringFinding(model, node, words);
    if (found) {
      report(found.at, found.what);
    }
  });
  return findings;
}
