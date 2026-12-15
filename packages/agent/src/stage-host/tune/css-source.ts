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

import { existsSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parse as postcssParse } from "postcss";
import { shorthandsOf } from "./tailwind";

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

/** A framework's scoping in a served selector: Svelte's class, Vue's `[data-v-…]` (and a slotted one's `-s`), Astro's `[data-astro-cid-…]` or its class strategy's `.astro-…`. */
const HASH =
  /\.svelte-[\da-z]+|\[data-v-[\da-f]+(?:-s)?\]|\[data-astro-cid-[\da-z]+\]|\.astro-[\da-z]+/gu;
const WHERE_HASH =
  /:where\((?:\.svelte-[\da-z]+|\[data-astro-cid-[\da-z]+\]|\.astro-[\da-z]+)\)/gu;
/** A pseudo-class a component's style block writes round a selector its scoping passes over: Svelte's and Astro's `:global()`, Vue's `:deep()`, `:slotted()` and `:global()`. */
const GLOBAL = /:(?:global|deep|slotted)\(((?:[^()]|\([^()]*\))*)\)/gu;
const SPACE = /\s+/gu;
const COMBINATOR_SPACE = /\s*([>+~,])\s*/gu;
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
const ONE_SPACE = /\s/u;

/** A selector as both sides compare it: Svelte's scoping class gone, `:global()` unwrapped, white space one space. */
const sameSelector = (selector: string): string =>
  selector
    .replace(WHERE_HASH, "")
    .replace(HASH, "")
    .replace(GLOBAL, "$1")
    .replace(COMBINATOR_SPACE, "$1")
    .replace(SPACE, " ")
    .trim();

const RANGE = /\(\s*(width|height)\s*(>=|<=|<|>)\s*([^)]+?)\s*\)/gu;
const RANGE_AS: Record<string, (feature: string, value: string) => string> = {
  ">=": (feature, value) => `(min-${feature}: ${value})`,
  "<=": (feature, value) => `(max-${feature}: ${value})`,
  "<": (feature, value) => `not all and (min-${feature}: ${value})`,
  ">": (feature, value) => `not all and (max-${feature}: ${value})`,
};

/**
 * A group rule as both sides compare it: white space one space, and a
 * media range written as the min/max features a page's pipeline lowers it
 * to (Next's Lightning CSS serves Tailwind's `@media (width >= 48rem)` as
 * `@media (min-width: 48rem)`, and `(width < 48rem)` as `not all and
 * (min-width: 48rem)`).
 */
export const sameCondition = (condition: string): string =>
  condition
    .replace(SPACE, " ")
    .trim()
    .replace(
      RANGE,
      (_, feature: string, operator: string, value: string) =>
        RANGE_AS[operator]?.(feature, value) ?? _
    );

interface IndexedSheet {
  byKey: Map<string, { conditions: string[]; node: CssNode }[]>;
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
  const text = readFileSync(entry, "utf8").replace(BLOCK_COMMENT, "");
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

function recordDecl(
  byKey: Map<string, { conditions: string[]; node: CssNode }[]>,
  rules: string[],
  groups: string[],
  node: CssNode
): void {
  if (!node.prop) {
    return;
  }
  const lookup = `${rules.join("\0")}\0${node.prop}`;
  let list = byKey.get(lookup);
  if (!list) {
    list = [];
    byKey.set(lookup, list);
  }
  list.push({ node, conditions: groups.map(sameCondition) });
}

/** A group rule as written: `@layer theme`, `@media (width >= 900px)`. */
const preludeOf = (node: CssNode): string =>
  `@${node.name ?? ""}${node.params ? ` ${node.params}` : ""}`;

function collectDecls(
  node: CssNode,
  rules: string[],
  groups: string[],
  byKey: Map<string, { conditions: string[]; node: CssNode }[]>
): void {
  for (const child of node.nodes ?? []) {
    if (child.type === "rule" && child.selector !== undefined) {
      collectDecls(
        child,
        [...rules, sameSelector(child.selector)],
        groups,
        byKey
      );
    } else if (child.type === "atrule" && child.name === "apply") {
      // An `@apply` stands in its rule as its classes' declarations do: read by its name, its classes in its params.
      recordDecl(byKey, rules, groups, { ...child, prop: APPLY } as CssNode);
    } else if (child.type === "atrule") {
      collectDecls(child, rules, [...groups, preludeOf(child)], byKey);
    } else if (child.type === "decl") {
      recordDecl(byKey, rules, groups, child);
    }
  }
}

function indexSheet(
  parse: CssParse,
  file: string,
  text: string,
  offset: number
): Map<string, { conditions: string[]; node: CssNode }[]> {
  const key = `${file}\0${offset}`;
  const cached = indexedSheets.get(key);
  if (cached?.text === text) {
    return cached.byKey;
  }
  const byKey = new Map<string, { conditions: string[]; node: CssNode }[]>();
  collectDecls(parse(text, { from: file }), [], [], byKey);
  indexedSheets.set(key, { text, byKey });
  return byKey;
}

/** Pre-parses and indexes a stylesheet and its relative imports ahead of the first trace. */
export function warmCssSheet(parse: CssParse, entry: string): void {
  for (const one of sheetOrder(entry)) {
    try {
      const text = readFileSync(one, "utf8");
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
  const chain = [...asked.nested, asked.selector].map(sameSelector);
  const conditions = asked.conditions
    .filter((one) => !one.startsWith("@layer") || one.includes(" "))
    .map(sameCondition);
  const prefix = `${chain.join("\0")}\0`;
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
  const chain = [...asked.nested, asked.selector].map(sameSelector);
  const conditions = asked.conditions
    .filter((one) => !one.startsWith("@layer") || one.includes(" "))
    .map(sameCondition);
  return (byKey.get(`${chain.join("\0")}\0${APPLY}`) ?? [])
    .filter((one) =>
      conditions.every((condition) => one.conditions.includes(condition))
    )
    .map((one) => ({
      file,
      at: (one.node.source?.start?.offset ?? 0) + offset,
      classes: (one.node.params ?? "").split(SPACE).filter(Boolean),
    }));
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
  const rule = decl.parent;
  const ruleStart = (rule?.source?.start?.offset ?? 0) + offset;
  const ruleEnd = endOf(fileText, (rule?.source?.end?.offset ?? 0) + offset);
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
      start: ruleStart,
      end: Math.min(ruleEnd, fileText.length),
      selector: selectorAt(rule) ?? asked.selector,
    },
    nests: nestsAt(fileText, offset, decl),
    conditions,
    ...layoutOf(fileText, { start: ruleStart, end: ruleEnd }, start),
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
