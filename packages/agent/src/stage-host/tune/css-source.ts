/**
 * A declaration written in a project's stylesheet, found by the rule the
 * page's cascade named (click-to-tune-mechanics.md §2, "a file's rule by
 * parsing the file its sheet names"): the sheet's file (a `.css` file, and
 * every file it imports by a relative path, which its build inlines; or a
 * Svelte, Vue or Astro component's style block) parsed with the project's
 * own PostCSS, the rule matched by its selector, the rules it is nested in
 * and its property, its group rules telling apart two that match alike. A
 * framework's scoping (Svelte's `.svelte-1rfc7py`, Vue's `[data-v-7a7a37b1]`,
 * Astro's `[data-astro-cid-…]`) is the page's alone; `:global(…)`,
 * `:deep(…)` and `:slotted(…)` the file's alone.
 */

import { existsSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  sameCondition,
  sameConditions,
  sameSelector,
  wholeSelector,
} from "@cawco/core/css-compare";
import { parse as postcssParse } from "postcss";
import { shorthandsOf } from "./tailwind";
import { sourceText } from "./text";

/** What Tune uses of a PostCSS node. */
interface CssNode {
  important?: boolean;
  name?: string;
  nodes?: CssNode[];
  params?: string;
  parent?: CssNode;
  prop?: string;
  raws: { between?: string; value?: { raw: string } };
  selector?: string;
  source?: { end?: { offset: number }; start?: { offset: number } };
  type: string;
  value?: string;
}

/** The project's PostCSS `parse`. */
export type CssParse = (text: string, options: { from: string }) => CssNode;

/**
 * The project's own PostCSS: its own install, else the one its Vite
 * depends on (Vite parses every stylesheet with it), else, for a project
 * with neither (a page with no build, its stylesheets the browser's alone
 * to parse), CawCo's own.
 */
export async function projectPostcss(root: string): Promise<CssParse> {
  const froms = [join(root, "package.json")];
  try {
    froms.push(
      realpathSync(
        createRequire(join(root, "package.json")).resolve("vite/package.json")
      )
    );
  } catch {
    // No Vite: the project's own alone.
  }
  for (const from of froms) {
    try {
      const { href } = pathToFileURL(createRequire(from).resolve("postcss"));
      const module = (await import(href)) as {
        default?: { parse?: CssParse };
        parse?: CssParse;
      };
      const parse = module.parse ?? module.default?.parse;
      if (parse) {
        return parse;
      }
    } catch {
      // Not resolvable from here: the next.
    }
  }
  return postcssParse as unknown as CssParse;
}

/** A declaration found: where its value is, and what stands round it. */
export interface Found {
  /** Whether the file sets the rule apart from the rule before or after it by a blank line, as a rule written beside it is. */
  apart: boolean;
  /** The group rules round it, outermost first, as written (`@media (width >= 900px)`). */
  conditions: string[];
  /** The whole declaration's span. */
  declaration: { end: number; start: number };
  file: string;
  /** The indent the rule's own line starts with, for a rule written beside it. */
  indent: string;
  /** One level of indent in, as the file writes it: its declaration's line past the rule's (`  `, a tab). */
  inner: string;
  /**
   * Where a group rule goes in inside the block it stands in, for a
   * declaration that stands in no style rule's own block (an `@utility`'s
   * body, a group rule nested in a rule): after the plain declarations that
   * follow it, so each nested rule after it still comes later. `closed`
   * whether the one before that place ends in its `;`. Null where its block
   * is a style rule's: a rule of its own goes beside that one.
   */
  nests: { at: number; closed: boolean } | null;
  property: string;
  /** The span of the block it stands in, and the selector of its style rule as written (an `@utility`'s prelude where it stands in none). */
  rule: { end: number; selector: string; start: number };
  /** The file's text. */
  text: string;
  /** Its value's span in the file, `!important` left out. */
  value: { end: number; start: number; text: string };
}

const SPACE = /\s+/gu;
const RELATIVE_IMPORT = /@import\s+(?:url\()?\s*["'](\.{1,2}\/[^"']+)["']/gu;
const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//gu;
const LEADING_SPACE = /^[ \t]*/u;
/** A blank line before a rule's own line, or after its closing brace. */
const BLANK_BEFORE = /\n[ \t]*\n$/u;
const BLANK_AFTER = /^[ \t]*\n[ \t]*\n/u;
/** The indent a level in where the rule's block is on one line and shows none. */
const DEFAULT_INNER = "  ";

/** How `text` lays out the rule at `rule`, whose declaration starts at `declaration`: its line's indent, one level in, and whether a blank line sets it apart ({@link Found}). */
function layoutOf(
  text: string,
  rule: { end: number; start: number },
  declaration: number
): Pick<Found, "apart" | "indent" | "inner"> {
  const lineStart = text.lastIndexOf("\n", rule.start - 1) + 1;
  const indent =
    text.slice(lineStart, rule.start).match(LEADING_SPACE)?.[0] ?? "";
  const declLine = text.lastIndexOf("\n", declaration - 1) + 1;
  const declIndent =
    text.slice(declLine, declaration).match(LEADING_SPACE)?.[0] ?? "";
  const inner =
    declLine > lineStart && declIndent.startsWith(indent)
      ? declIndent.slice(indent.length)
      : "";
  return {
    indent,
    inner: inner || DEFAULT_INNER,
    apart:
      BLANK_BEFORE.test(text.slice(0, lineStart)) ||
      BLANK_AFTER.test(text.slice(rule.end)),
  };
}

/**
 * Where a rule's block ends in `text`, past its closing brace: PostCSS's
 * `end.offset` is past it in 8.5 and at it before, so the brace is found
 * either side of the offset given.
 */
const endOf = (text: string, at: number): number =>
  text[at - 1] === "}" ? at : Math.min(at + 1, text.length);
/** The span in `text` of the block `node` stands in, its head and braces with it; `offset`, where the sheet it was parsed from starts there. */
export const blockRound = (
  text: string,
  { parent }: CssNode,
  offset = 0
): { end: number; start: number } => ({
  start: (parent?.source?.start?.offset ?? 0) + offset,
  end: endOf(text, (parent?.source?.end?.offset ?? 0) + offset),
});
const ONE_SPACE = /\s/u;

/** A declaration where a stylesheet writes it: its rule's selectors, outermost first, and its group rules, as compared. */
interface Indexed {
  chain: string[];
  conditions: string[];
  node: CssNode;
}

interface IndexedSheet {
  /** By the selector its rule's nesting makes (core css-compare.ts `wholeSelector`) and its name: a page's build may take the nesting out, or put some in. */
  byKey: Map<string, Indexed[]>;
  text: string;
}

/** Cached `@import` order per CSS entry; cleared whenever any stylesheet changes. */
const sheetOrders = new Map<string, string[]>();
/** Cached PostCSS declaration indexes keyed by `file\0offset`, verified against `text`. */
const indexedSheets = new Map<string, IndexedSheet>();

/** Clears cached sheet import orders and PostCSS AST indexes when CSS changes. */
export function forgetCss(file?: string): void {
  sheetOrders.clear();
  if (!file) {
    indexedSheets.clear();
    return;
  }
  const prefix = `${file}\0`;
  for (const key of indexedSheets.keys()) {
    if (key.startsWith(prefix)) {
      indexedSheets.delete(key);
    }
  }
}

function computeSheetOrder(entry: string, seen: Set<string>): string[] {
  if (seen.has(entry) || !existsSync(entry)) {
    return [];
  }
  seen.add(entry);
  const text = sourceText(entry).replace(BLOCK_COMMENT, "");
  const imports = [...text.matchAll(RELATIVE_IMPORT)].flatMap(([, path]) =>
    path ? computeSheetOrder(resolve(dirname(entry), path), seen) : []
  );
  return [...imports, entry];
}

/** A stylesheet and every file it imports by a relative path, in the order its build inlines them: each import's whole before the importer's own rules. */
export function sheetOrder(entry: string): string[] {
  let cached = sheetOrders.get(entry);
  if (!cached) {
    cached = computeSheetOrder(entry, new Set());
    sheetOrders.set(entry, cached);
  }
  return cached;
}

/** A group rule as written: `@layer theme`, `@media (width >= 900px)`. */
const preludeOf = (node: CssNode): string =>
  `@${node.name ?? ""}${node.params ? ` ${node.params}` : ""}`;

function collectDecls(
  node: CssNode,
  chain: string[],
  groups: string[],
  byKey: IndexedSheet["byKey"]
): void {
  const whole = wholeSelector(chain);
  const conditions = groups.map(sameCondition);
  const record = (name: string, one: CssNode) => {
    const key = `${whole}\0${name}`;
    byKey.set(key, [
      ...(byKey.get(key) ?? []),
      { chain, conditions, node: one },
    ]);
  };
  for (const child of node.nodes ?? []) {
    if (child.type === "rule" && child.selector !== undefined) {
      collectDecls(
        child,
        [...chain, sameSelector(child.selector)],
        groups,
        byKey
      );
    } else if (child.type === "atrule" && child.name === "apply") {
      // An `@apply` stands in its rule as its classes' declarations do: read by its name, its classes in its params.
      record(APPLY, { ...child, prop: APPLY } as CssNode);
    } else if (child.type === "atrule") {
      collectDecls(child, chain, [...groups, preludeOf(child)], byKey);
    } else if (child.type === "decl" && child.prop) {
      record(child.prop, child);
    }
  }
}

function indexSheet(
  parse: CssParse,
  file: string,
  text: string,
  offset: number
): IndexedSheet["byKey"] {
  const key = `${file}\0${offset}`;
  const cached = indexedSheets.get(key);
  if (cached?.text === text) {
    return cached.byKey;
  }
  const byKey: IndexedSheet["byKey"] = new Map();
  collectDecls(parse(text, { from: file }), [], [], byKey);
  indexedSheets.set(key, { text, byKey });
  return byKey;
}

/** Every declaration of `property` in a stylesheet (`file`, its text `text`): its rule's selectors, outermost first, and its group rules, each as compared, with its value as written. */
export function declarationsOf(
  parse: CssParse,
  file: string,
  text: string,
  property: string
): { chain: string[]; conditions: string[]; value: string }[] {
  const name = `\0${property}`;
  return [...indexSheet(parse, file, text, 0)].flatMap(([key, list]) =>
    key.endsWith(name)
      ? list.map(({ chain, conditions, node }) => ({
          chain,
          conditions,
          value: node.value ?? "",
        }))
      : []
  );
}

/** Pre-parses and indexes a stylesheet and its relative imports ahead of the first trace. */
export function warmCssSheet(parse: CssParse, entry: string): void {
  for (const one of sheetOrder(entry)) {
    try {
      const text = sourceText(one);
      indexSheet(parse, one, text, 0);
    } catch {
      // Unreadable file: skipped during warm-up.
    }
  }
}

/** What the page's cascade named: a rule's selector, the selectors it is nested in, its group rules, the declaration's name. */
export interface Asked {
  conditions: string[];
  nested: string[];
  property: string;
  selector: string;
}

/**
 * The declaration `asked` names in `text` (file `file`, parsed by `parse`;
 * `offset` where the text stands in the file, for a style block). Two
 * that match by selector and name are told apart by their group rules; the
 * last of those that still tie wins, as the cascade has it.
 */
export const declarationIn = (
  parse: CssParse,
  file: string,
  fileText: string,
  text: string,
  offset: number,
  asked: Asked
): Found | null =>
  declarationsIn(parse, file, fileText, text, offset, asked).at(-1) ?? null;

/** Every declaration `asked` names in `text` that its group rules don't tell apart, in the file's order ({@link declarationIn}). */
export function declarationsIn(
  parse: CssParse,
  file: string,
  fileText: string,
  text: string,
  offset: number,
  asked: Asked
): Found[] {
  const byKey = indexSheet(parse, file, text, offset);
  const whole = wholeSelector([...asked.nested, asked.selector]);
  const conditions = sameConditions(asked.conditions);
  const prefix = `${whole}\0`;
  let found = byKey.get(`${prefix}${asked.property}`) ?? [];
  if (found.length === 0) {
    for (const shorthand of shorthandsOf(asked.property)) {
      const hit = byKey.get(`${prefix}${shorthand}`);
      if (hit && hit.length > 0) {
        found = [...found, ...hit];
      }
    }
  }
  const matching = found.filter((one) =>
    conditions.every((condition) => one.conditions.includes(condition))
  );
  return (matching.length > 0 ? matching : found).map((pick) =>
    foundAt(file, fileText, offset, pick.node, pick.conditions, asked)
  );
}

/** The name an `@apply` is indexed by among a rule's declarations. */
const APPLY = "@apply";

/** An `@apply` in a rule the page named: its file, where it stands, and the classes it lists. */
export interface Applied {
  at: number;
  classes: string[];
  file: string;
}

/**
 * Each `@apply` in the rule `asked` names (its selector, nesting and group
 * rules) in `text`: a rule may set the value by a class it applies
 * (`body { @apply text-tx; }`), which no declaration of the property
 * names.
 */
export function appliedIn(
  parse: CssParse,
  file: string,
  text: string,
  offset: number,
  asked: Asked
): Applied[] {
  const byKey = indexSheet(parse, file, text, offset);
  const whole = wholeSelector([...asked.nested, asked.selector]);
  const conditions = sameConditions(asked.conditions);
  const found = byKey.get(`${whole}\0${APPLY}`) ?? [];
  // A class it lists brings its own group rules (`@apply md:card`), which the rule as written has none of.
  const matching = found.filter((one) =>
    conditions.every((condition) => one.conditions.includes(condition))
  );
  return (matching.length > 0 ? matching : found).map((one) => ({
    file,
    at: (one.node.source?.start?.offset ?? 0) + offset,
    classes: classesOf(one.node),
  }));
}

/** An `@apply` where a stylesheet writes it. */
export interface Applying {
  /** The names its block declares after it. */
  after: string[];
  /** What its block declares before it. */
  before: [property: string, value: string][];
  /** Every class its block applies, by this one or another. */
  beside: string[];
  /** Its rule's selectors, outermost first, as compared. */
  chain: string[];
  classes: string[];
  /** Its group rules, as compared. */
  conditions: string[];
}

const classesOf = (node: CssNode): string[] =>
  (node.params ?? "").split(SPACE).filter((one) => one && one !== "!important");

/** Every `@apply` of `text` ({@link Applying}), an `@utility`'s body under its group rule (`@utility card`). */
export function applyingIn(
  parse: CssParse,
  file: string,
  text: string,
  offset: number
): Applying[] {
  return [...indexSheet(parse, file, text, offset)].flatMap(([key, list]) =>
    key.endsWith(`\0${APPLY}`)
      ? list.map(({ chain, conditions, node }) => ({
          ...roundOf(node),
          chain,
          classes: classesOf(node),
          conditions,
        }))
      : []
  );
}

/** What an `@apply`'s block holds beside it. */
function roundOf(node: CssNode): Pick<Applying, "after" | "before" | "beside"> {
  const at = node.source?.start?.offset ?? 0;
  const block = node.parent?.nodes ?? [];
  const isAfter = (one: CssNode) => (one.source?.start?.offset ?? 0) > at;
  return {
    after: block.flatMap((one) => (one.prop && isAfter(one) ? [one.prop] : [])),
    before: block.flatMap((one): [string, string][] =>
      one.prop && !isAfter(one) ? [[one.prop, one.value ?? ""]] : []
    ),
    beside: block.flatMap((one) =>
      one.type === "atrule" && one.name === "apply" ? classesOf(one) : []
    ),
  };
}

const IMPORTANT = /^\s*!\s*important/iu;
const SEMI = /^\s*;/u;

/** Where a declaration's text ends in `text`, its `!important` and its `;` with it, and whether it has the `;`: read off the text, as PostCSS's `end.offset` is past it in 8.5 and at it before. */
function declarationEnd(
  text: string,
  offset: number,
  decl: CssNode
): { at: number; closed: boolean } {
  const value = decl.raws.value?.raw ?? decl.value ?? "";
  let at =
    (decl.source?.start?.offset ?? 0) +
    offset +
    (decl.prop?.length ?? 0) +
    (decl.raws.between?.length ?? 0) +
    value.length;
  at += text.slice(at).match(IMPORTANT)?.[0].length ?? 0;
  const semi = text.slice(at).match(SEMI)?.[0].length;
  return semi === undefined
    ? { at, closed: false }
    : { at: at + semi, closed: true };
}

/** Where a group rule goes in beside `decl` in a block that is no style rule's ({@link Found}'s `nests`). */
function nestsAt(text: string, offset: number, decl: CssNode): Found["nests"] {
  if (decl.parent?.type !== "atrule") {
    return null;
  }
  const beside = decl.parent.nodes ?? [];
  let last = decl;
  for (const one of beside.slice(beside.indexOf(decl) + 1)) {
    if (one.type !== "decl") {
      break;
    }
    last = one;
  }
  return declarationEnd(text, offset, last);
}

/** The selector of the style rule a block stands in, or, in none, its group rule's own prelude (`@utility control`). */
function selectorAt(block: CssNode | undefined): string | undefined {
  for (let at = block; at; at = at.parent) {
    if (at.type === "rule" && at.selector !== undefined) {
      return at.selector;
    }
  }
  return block?.type === "atrule"
    ? `@${block.name ?? ""} ${block.params ?? ""}`.trim()
    : undefined;
}

/**
 * Declaration `decl` of file `file` (parsed from its text at `offset`, a
 * style block's) as found: its spans in the file, its rule's, its group
 * rules (`conditions`, as compared) and its layout; `asked` names its
 * property and selector where the node has none.
 */
export function foundAt(
  file: string,
  fileText: string,
  offset: number,
  decl: CssNode,
  conditions: string[],
  asked: { property: string; selector: string } = {
    property: "",
    selector: "",
  }
): Found {
  const start = (decl.source?.start?.offset ?? 0) + offset;
  const valueStart =
    start + (decl.prop?.length ?? 0) + (decl.raws.between?.length ?? 0);
  const valueText = decl.raws.value?.raw ?? decl.value ?? "";
  const rule = blockRound(fileText, decl, offset);
  return {
    file,
    text: fileText,
    property: decl.prop ?? asked.property,
    value: {
      start: valueStart,
      end: valueStart + valueText.length,
      text: valueText,
    },
    declaration: {
      start,
      end: valueStart + valueText.length,
    },
    rule: {
      ...rule,
      selector: selectorAt(decl.parent) ?? asked.selector,
    },
    nests: nestsAt(fileText, offset, decl),
    conditions,
    ...layoutOf(fileText, rule, start),
  };
}

/** The group rules a declaration on the root may stand in: a cascade layer, Tailwind's theme. */
const ROOT_GROUPS = new Set(["layer", "theme"]);

/** Where a declaration on the root stands: the group rules round it, as written, and its rule's selector (`:root, :host`; empty in `@theme`). */
interface RootPlace {
  conditions: string[];
  selector: string;
}

const isRootRule = (node: CssNode): boolean =>
  node.type === "rule" &&
  (node.selector ?? "").split(",").some((one) => one.trim() === ":root");

/** The last declaration of `property` `child` holds or is that stands on the root ({@link lastOnRoot}). */
function onRootIn(
  child: CssNode,
  property: string,
  groups: string[],
  rule: string | null
): RootPlace | null {
  if (child.type === "atrule" && ROOT_GROUPS.has(child.name ?? "")) {
    const inside = child.name === "theme" ? "" : rule;
    return lastOnRoot(child, property, [...groups, preludeOf(child)], inside);
  }
  if (rule === null) {
    return isRootRule(child)
      ? lastOnRoot(child, property, groups, child.selector ?? "")
      : null;
  }
  return child.type === "decl" && child.prop === property
    ? { conditions: groups, selector: rule }
    : null;
}

/** The last declaration of `property` under `node` that stands on the root, in no group rule but a layer; `rule` the root rule or `@theme` it is in, null outside one. */
function lastOnRoot(
  node: CssNode,
  property: string,
  groups: string[],
  rule: string | null
): RootPlace | null {
  let last: RootPlace | null = null;
  for (const child of node.nodes ?? []) {
    last = onRootIn(child, property, groups, rule) ?? last;
  }
  return last;
}

/**
 * The declaration of custom property `property` a stylesheet (`file`, its
 * text `text`) gives the whole page: on `:root` or in Tailwind's `@theme`,
 * in no group rule but a layer, the last of them as the cascade has it.
 * Null where it declares none there.
 */
export function rootDeclaration(
  parse: CssParse,
  file: string,
  text: string,
  property: string
): Found | null {
  const at = lastOnRoot(parse(text, { from: file }), property, [], null);
  return at
    ? declarationIn(parse, file, text, text, 0, { ...at, nested: [], property })
    : null;
}

/**
 * A value split at its top level (spaces outside parentheses), each part
 * with its offset in the value: `var(--space-2) 12px` is two.
 */
export function valueParts(value: string): { at: number; text: string }[] {
  const parts: { at: number; text: string }[] = [];
  let depth = 0;
  let from = -1;
  for (let at = 0; at <= value.length; at += 1) {
    const c = value[at];
    if (c === "(") {
      depth += 1;
    } else if (c === ")") {
      depth -= 1;
    }
    const space = c === undefined || (depth === 0 && ONE_SPACE.test(c));
    if (space && from !== -1) {
      parts.push({ at: from, text: value.slice(from, at) });
      from = -1;
    } else if (!space && from === -1) {
      from = at;
    }
  }
  return parts;
}

/**
 * Which part of a 1-to-4-value box shorthand (`padding`, `margin`,
 * `border-radius` without its slash) gives each side: CSS's own rule, the
 * missing ones copied from their opposites.
 */
export const BOX_SIDES = {
  top: [0, 0, 0, 0],
  right: [0, 1, 1, 1],
  bottom: [0, 0, 2, 2],
  left: [0, 1, 1, 3],
  "top-left": [0, 0, 0, 0],
  "top-right": [0, 1, 1, 1],
  "bottom-right": [0, 0, 2, 2],
  "bottom-left": [0, 1, 1, 3],
  row: [0, 0, 0, 0],
  column: [0, 1, 1, 1],
} as const;
