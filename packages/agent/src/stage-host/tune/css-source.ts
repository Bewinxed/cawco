/**
 * A declaration written in a project's stylesheet, found by the rule the
 * page's cascade named (click-to-tune-mechanics.md §2, "a file's rule by
 * parsing the file its sheet names"): the sheet's file (a `.css` file, and
 * every file it imports by a relative path, which its build inlines; or a
 * Svelte component's style block) parsed with the project's own PostCSS,
 * the rule matched by its selector, the rules it is nested in and its
 * property, its group rules telling apart two that match alike. Svelte's
 * scoping class (`.svelte-1rfc7py`) is the page's alone; `:global(…)` the
 * file's alone.
 */

import { existsSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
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
 * depends on (Vite parses every stylesheet with it). Null where neither
 * resolves.
 */
export async function projectPostcss(root: string): Promise<CssParse | null> {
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
  return null;
}

/** A declaration found: where its value is, and what stands round it. */
export interface Found {
  /** The group rules round it, outermost first, as written (`@media (width >= 900px)`). */
  conditions: string[];
  /** The whole declaration's span. */
  declaration: { end: number; start: number };
  file: string;
  /** The indent the rule's own line starts with, for a rule written beside it. */
  indent: string;
  property: string;
  /** The rule's span, and its selector as written. */
  rule: { end: number; selector: string; start: number };
  /** The file's text. */
  text: string;
  /** Its value's span in the file, `!important` left out. */
  value: { end: number; start: number; text: string };
}

const HASH = /\.svelte-[\da-z]+/gu;
const WHERE_HASH = /:where\(\.svelte-[\da-z]+\)/gu;
const GLOBAL = /:global\(((?:[^()]|\([^()]*\))*)\)/gu;
const SPACE = /\s+/gu;
const COMBINATOR_SPACE = /\s*([>+~,])\s*/gu;
const RELATIVE_IMPORT = /@import\s+(?:url\()?\s*["'](\.{1,2}\/[^"']+)["']/gu;
const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//gu;
const FRAME_CONTAINER = /^@container\s+cawco-width\s+/u;
const LEADING_SPACE = /^[ \t]*/u;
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

/** A group rule as both sides compare it: a frame's container query is the media query it stands for. */
const sameCondition = (condition: string): string =>
  condition.replace(FRAME_CONTAINER, "@media ").replace(SPACE, " ").trim();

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
    } else if (child.type === "atrule") {
      const prelude = `@${child.name ?? ""}${child.params ? ` ${child.params}` : ""}`;
      collectDecls(child, rules, [...groups, prelude], byKey);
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
export function declarationIn(
  parse: CssParse,
  file: string,
  fileText: string,
  text: string,
  offset: number,
  asked: Asked
): Found | null {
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
  const pick = (matching.length > 0 ? matching : found).at(-1);
  if (!pick) {
    return null;
  }
  const decl = pick.node;
  const start = (decl.source?.start?.offset ?? 0) + offset;
  const valueStart =
    start + (decl.prop?.length ?? 0) + (decl.raws.between?.length ?? 0);
  const valueText = decl.raws.value?.raw ?? decl.value ?? "";
  const rule = decl.parent;
  const ruleStart = (rule?.source?.start?.offset ?? 0) + offset;
  const ruleEnd = (rule?.source?.end?.offset ?? 0) + offset + 1;
  const lineStart = fileText.lastIndexOf("\n", ruleStart - 1) + 1;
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
      selector: rule?.selector ?? asked.selector,
    },
    conditions: pick.conditions,
    indent:
      fileText.slice(lineStart, ruleStart).match(LEADING_SPACE)?.[0] ?? "",
  };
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
