/**
 * A source file's syntax as TypeScript reads it, a Svelte component's
 * `<script>` blocks and its markup's expressions included: what the checks
 * that read code's shape parse (import-graph.ts, escape-hatch-ratchet.ts,
 * stale-references-check.ts).
 */
import { parse } from "svelte/compiler";
import ts from "typescript";

const SCRIPT = /<script\b[^>]*>([\s\S]*?)<\/script>/gu;
const SVELTE = /\.svelte$/u;

/** A Svelte node of the markup's own, one whose fields can hold an expression. */
const MARKUP_NODE =
  /^(?:Root|Fragment|Text|Comment|Component|Svelte\w+|\w+Tag|\w+Block|\w+Element|\w*Attribute|\w+Directive)$/u;

interface Spanned {
  end: number;
  start: number;
  type: string;
}

const isSpanned = (value: unknown): value is Spanned =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as { type?: unknown }).type === "string" &&
  typeof (value as { start?: unknown }).start === "number";

/** Each expression or declaration in `node` of a component's markup, never descending into one. */
const markupExpressions = (node: unknown, out: Spanned[]): void => {
  if (Array.isArray(node)) {
    for (const item of node) {
      markupExpressions(item, out);
    }
    return;
  }
  if (typeof node !== "object" || node === null) {
    return;
  }
  if (isSpanned(node) && !MARKUP_NODE.test(node.type)) {
    out.push(node);
    return;
  }
  for (const value of Object.values(node)) {
    markupExpressions(value, out);
  }
};

/**
 * A file's source as TypeScript reads it: a component's `<script>` blocks and
 * each expression of its markup in place, everything else blanked, so a line
 * number is the file's own. Each markup expression is wrapped in parentheses
 * on the delimiter or space that holds its place (a `{const …}` declaration
 * with semicolons), so they read as a statement each. Without `markup`, the
 * `<script>` blocks alone.
 */
const scriptOf = (file: string, text: string, markup: boolean): string => {
  if (!SVELTE.test(file)) {
    return text;
  }
  const out = text.replace(/[^\n]/gu, " ").split("");
  const keep = (from: number, to: number): void => {
    for (let at = from; at < to; at += 1) {
      out[at] = text[at] as string;
    }
  };
  for (const match of text.matchAll(SCRIPT)) {
    const body = match[1] ?? "";
    const at = (match.index ?? 0) + match[0].indexOf(body);
    keep(at, at + body.length);
  }
  if (!markup) {
    return out.join("");
  }
  const expressions: Spanned[] = [];
  markupExpressions(
    (parse(text, { filename: file, modern: true }) as { fragment: unknown })
      .fragment,
    expressions
  );
  for (const { start, end, type } of expressions) {
    keep(start, end);
    out[start - 1] = type === "VariableDeclaration" ? ";" : "(";
    out[end] = type === "VariableDeclaration" ? ";" : ")";
  }
  return out.join("");
};

const treeOf = (file: string, text: string): ts.SourceFile =>
  ts.createSourceFile(
    SVELTE.test(file) ? `${file}.ts` : file,
    text,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );

/** A file's syntax tree, a component's scripts and its markup's expressions in place. */
export const parsed = (file: string, text: string): ts.SourceFile =>
  treeOf(file, scriptOf(file, text, true));

/** {@link parsed} without a component's markup, whose own parse costs more than the rest: for what only a script can hold, a declaration. */
export const parsedScripts = (file: string, text: string): ts.SourceFile =>
  treeOf(file, scriptOf(file, text, false));
