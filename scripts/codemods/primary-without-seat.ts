// biome-ignore-all lint/performance/useTopLevelRegex: a codemod, run by hand, never on a hot path.
/**
 * `bun scripts/codemods/primary-without-seat.ts [--dry]`: the primary seat
 * goes (the decisions ledger, C5). A Button still draws the coral only
 * through a branded claim from `claimPrimary()`, but whether it draws is
 * decided where it is written, never looked up on a seat at runtime, and
 * one primary per surface is held by the lint rule `house/one-primary`.
 *
 * Over the dashboard's `.svelte` files:
 *
 *   <Button seat={primary}>          <Button primary={primary}>
 *   provideSeat();                   (gone, with its line)
 *   <PrimarySurface>…</PrimarySurface>   …
 *   import { provideSeat, PrimarySurface, … }   import { … }
 *
 * A claim that yielded (`claimPrimary({ yields: true })`) is listed, not
 * rewritten: each such site decides by hand which row, or which branch,
 * holds the claim. Safe to run twice.
 */
import {
  DASHBOARD,
  dashboardFiles,
  dry,
  Edits,
  lineAt,
  model as lint,
  modelOf,
  read,
} from "./lib/lint-sites";

const GONE = new Set(["provideSeat", "PrimarySurface"]);
/** The seat's own component in markup. */
const PRIMARY_SURFACE = /primary-surface\.svelte$/u;
/** The tags whose `seat` took a claim: the kit's Button, and the write popover's trigger that hands it on. */
const CLAIM_TAGS = new Set(["Button", "WriteTrigger"]);

/** What of Svelte's and ESTree's nodes this reads. */
interface Node {
  arguments?: Node[];
  callee?: Node;
  end: number;
  expression?: Node;
  fragment?: { nodes: Node[] };
  imported?: { name?: string; value?: string };
  importKind?: string;
  name?: string;
  source?: Node & { value: string };
  specifiers?: Node[];
  start: number;
  type: string;
  value?: unknown;
}

const edits = new Edits();
const byHand: string[] = [];
let renamed = 0;
let seats = 0;
let unwrapped = 0;

/** The edit that takes `[start, end)` out with the rest of its line, when nothing else stands on it. */
function dropLine(
  text: string,
  start: number,
  end: number
): { start: number; end: number; text: string } {
  const lineStart = text.lastIndexOf("\n", start - 1) + 1;
  const lineEnd = text.indexOf("\n", end);
  const before = text.slice(lineStart, start);
  const after = text.slice(end, lineEnd === -1 ? text.length : lineEnd);
  return before.trim() === "" && after.trim() === ""
    ? {
        start: lineStart,
        end: lineEnd === -1 ? text.length : lineEnd + 1,
        text: "",
      }
    : { start, end, text: "" };
}

/** A file being rewritten: its path, its text and its model. */
interface Site {
  file: string;
  model: unknown;
  text: string;
}

/** `seat={x}` and `{seat}` on a tag that takes a claim: the prop is `primary` now. Another tag's `seat` is its own (Caw's seat on SetupScene and CawEmptyBoard, a snippet). */
function renameSeat({ file, model, text }: Site, node: Node): boolean {
  if (!(
    node.type === "Attribute" &&
    node.name === "seat" &&
    CLAIM_TAGS.has((lint.parentOf(model, node) as Node | null)?.name ?? "")
  )) {
    return false;
  }
  const shorthand = text.slice(node.start, node.end) === "{seat}";
  edits.add(file, {
    start: node.start,
    end: shorthand ? node.end : node.start + "seat".length,
    text: shorthand ? "primary={seat}" : "primary",
  });
  renamed += 1;
  return true;
}

/** `provideSeat();`, with its line. */
function dropSeat({ file, text }: Site, node: Node): boolean {
  if (!(
    node.type === "ExpressionStatement" &&
    node.expression?.type === "CallExpression" &&
    node.expression.callee?.name === "provideSeat"
  )) {
    return false;
  }
  edits.add(file, dropLine(text, node.start, node.end));
  seats += 1;
  return true;
}

/** `<PrimarySurface>…</PrimarySurface>`: its children stay where it stood. */
function unwrapSurface({ file, text }: Site, node: Node): boolean {
  if (!(node.type === "Component" && node.name === "PrimarySurface")) {
    return false;
  }
  const first = node.fragment?.nodes.at(0);
  const last = node.fragment?.nodes.at(-1);
  if (first && last) {
    edits.add(file, { start: node.start, end: first.start, text: "" });
    edits.add(file, { start: last.end, end: node.end, text: "" });
  } else {
    edits.add(file, dropLine(text, node.start, node.end));
  }
  unwrapped += 1;
  return true;
}

/** Whether an import specifier names what is gone. */
const gone = (specifier: Node, from: string): boolean =>
  (specifier.type === "ImportSpecifier" &&
    GONE.has(specifier.imported?.name ?? specifier.imported?.value ?? "")) ||
  (specifier.type === "ImportDefaultSpecifier" && PRIMARY_SURFACE.test(from));

/** The import of what is gone: its names taken out, or the whole import with its line. */
function dropImports({ file, text }: Site, node: Node): boolean {
  const { source, specifiers } = node;
  if (!(node.type === "ImportDeclaration" && source && specifiers)) {
    return false;
  }
  const kept = specifiers.filter((one) => !gone(one, source.value));
  if (kept.length === specifiers.length) {
    return true;
  }
  if (kept.length === 0) {
    edits.add(file, dropLine(text, node.start, node.end));
    return true;
  }
  const typeOnly = node.importKind === "type" ? "type " : "";
  const names = kept.map((one) => text.slice(one.start, one.end)).join(", ");
  edits.add(file, {
    start: node.start,
    end: node.end,
    text: `import ${typeOnly}{ ${names} } from ${text.slice(source.start, source.end)};`,
  });
  return true;
}

/** A claim that yielded: which row or branch holds it is read by hand. */
function listYield({ file, text }: Site, node: Node): void {
  if (
    node.type === "CallExpression" &&
    node.callee?.name === "claimPrimary" &&
    (node.arguments?.length ?? 0) > 0
  ) {
    byHand.push(`${file}:${lineAt(text, node.start)}`);
  }
}

/** Whether a file holds anything this rewrites. */
const touches = (text: string): boolean =>
  ["seat=", "{seat}", "provideSeat", "PrimarySurface", "yields"].some((word) =>
    text.includes(word)
  );

for (const file of dashboardFiles()) {
  const text = file.endsWith(".svelte") ? read(file) : "";
  if (!touches(text)) {
    continue;
  }
  const site: Site = { file, model: modelOf(file), text };
  lint.eachNode(site.model, (node: Node) => {
    if (
      renameSeat(site, node) ||
      dropSeat(site, node) ||
      unwrapSurface(site, node) ||
      dropImports(site, node)
    ) {
      return;
    }
    listYield(site, node);
  });
}

console.log(
  `seat= renamed to primary=: ${renamed}\nprovideSeat() removed: ${seats}\n<PrimarySurface> unwrapped: ${unwrapped}`
);
console.log(`\nClaims that yielded, decided by hand (${byHand.length}):`);
for (const place of byHand) {
  console.log(`  ${place}`);
}
if (dry) {
  console.log(
    `\n--dry: ${edits.files.length} files would change under ${DASHBOARD}.`
  );
} else {
  console.log(`\n${edits.write()} files written.`);
}
