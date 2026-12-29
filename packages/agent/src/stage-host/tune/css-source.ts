/**
 * A declaration written in a project's stylesheet, found by the rule the
 * page's cascade named (click-to-tune-mechanics.md §2, "a file's rule by
 * parsing the file its sheet names"): the sheet's file (a `.css` file, and
 * every file it imports by a relative path, which its build inlines; or a
 * Svelte, Vue or Astro component's style block) parsed with the project's
 * own PostCSS, the rule matched by its selector and the rules it is nested
 * in, its group rules telling apart two that match alike, and in the rule
 * the declaration that gives the longhand, whatever it is named. A
 * framework's scoping (Svelte's `.svelte-1rfc7py`, Vue's `[data-v-7a7a37b1]`,
 * Astro's `[data-astro-cid-…]`) is the page's alone; `:global(…)`,
 * `:deep(…)` and `:slotted(…)` the file's alone.
 */

import { existsSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  COLOR_MIX_POLYFILL,
  sameCondition,
  sameConditions,
  sameSelector,
  wholeSelector,
} from "@cawco/core/css-compare";
import type { Flow } from "@cawco/core/flow";
import { parse as postcssParse } from "postcss";
import { givesLonghand, propertyName } from "./shorthand";
import { sourceText } from "./text";

/** What Tune uses of a PostCSS node. */
export interface CssNode {
  important?: boolean;
  name?: string;
  nodes?: CssNode[];
  params?: string;
  parent?: CssNode;
  prop?: string;
  raws: {
    afterName?: string;
    between?: string;
    params?: { raw: string };
    selector?: { raw: string };
    value?: { raw: string };
  };
  selector?: string;
  source?: { end?: { offset: number }; start?: { offset: number } };
  type: string;
  value?: string;
}

/** The project's PostCSS `parse`, each declaration named as CSS compares it ({@link propertyName}). */
export type CssParse = (text: string, options: { from: string }) => CssNode;

/** `parse` with every property's name in lower case, as every lookup of a declaration names it: `PADDING: 8PX` is a rule's padding. */
const lowerNamed =
  (parse: CssParse): CssParse =>
  (text, options) => {
    const visit = (node: CssNode): void => {
      if (node.type === "decl" && node.prop) {
        node.prop = propertyName(node.prop);
      }
      node.nodes?.forEach(visit);
    };
    const root = parse(text, options);
    visit(root);
    return root;
  };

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
        return lowerNamed(parse);
      }
    } catch {
      // Not resolvable from here: the next.
    }
  }
  return lowerNamed(postcssParse as unknown as CssParse);
}

/** A declaration found: where its value is, and what stands round it. */
export interface Found {
  /** Whether the file sets the rule apart from the rule before or after it by a blank line, as a rule written beside it is. */
  apart: boolean;
  /** Its style rules' selectors, outermost first, as compared; those in an `@utility`'s body alone. */
  chain: string[];
  /** The group rules round it, outermost first, as compared, an `@utility`'s own prelude the first of what stands in one. */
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
  /** What else its block writes, in order: every other declaration, and each `@apply`. */
  others: Written[];
  property: string;
  /** The span of the block it stands in, and the selector of its style rule as written (an `@utility`'s prelude where it stands in none). */
  rule: { end: number; selector: string; start: number };
  /** The file's text. */
  text: string;
  /** Its value's span in the file, `!important` left out. */
  value: { end: number; start: number; text: string };
}

/** A declaration as a block writes it: its name and value, and where. An `@apply`'s name is `@apply`, its value the classes it lists. */
export interface Written {
  name: string;
  start: number;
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
export const endOf = (text: string, at: number): number =>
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
  /** Every declaration and `@apply` in the file's order, by the selector its rule's nesting makes (core css-compare.ts `wholeSelector`): a page's build may take the nesting out, or put some in. */
  byRule: Map<string, Indexed[]>;
  text: string;
}

/** Cached `@import` order per CSS entry; cleared whenever any stylesheet changes. */
const sheetOrders = new Map<string, string[]>();
/** Cached PostCSS declaration indexes, of each parse by `file\0offset`, verified against `text`. */
const indexedSheets = new WeakMap<CssParse, Map<string, IndexedSheet>>();

/** Clears cached sheet import orders when CSS changes. */
export const forgetCss = (): void => sheetOrders.clear();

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

/** The name an `@apply` is indexed by among a rule's declarations. */
export const APPLY = "@apply";

function collectDecls(
  node: CssNode,
  chain: string[],
  groups: string[],
  byRule: IndexedSheet["byRule"]
): void {
  const whole = wholeSelector(chain);
  const conditions = groups.map(sameCondition);
  const record = (one: CssNode) => {
    const had = byRule.get(whole);
    const entry = { chain, conditions, node: one };
    if (had) {
      had.push(entry);
    } else {
      byRule.set(whole, [entry]);
    }
  };
  for (const child of node.nodes ?? []) {
    if (child.type === "rule" && child.selector !== undefined) {
      collectDecls(
        child,
        [...chain, sameSelector(child.selector)],
        groups,
        byRule
      );
    } else if (child.type === "atrule" && child.name === "apply") {
      // An `@apply` stands in its rule as its classes' declarations do: read by its name, its classes in its params.
      record({ ...child, prop: APPLY } as CssNode);
    } else if (child.type === "atrule") {
      collectDecls(child, chain, [...groups, preludeOf(child)], byRule);
    } else if (child.type === "decl" && child.prop) {
      record(child);
    }
  }
}

function indexSheet(
  parse: CssParse,
  file: string,
  text: string,
  offset: number
): IndexedSheet["byRule"] {
  const key = `${file}\0${offset}`;
  const sheets = indexedSheets.get(parse) ?? new Map<string, IndexedSheet>();
  indexedSheets.set(parse, sheets);
  const cached = sheets.get(key);
  if (cached?.text === text) {
    return cached.byRule;
  }
  const byRule: IndexedSheet["byRule"] = new Map();
  collectDecls(parse(text, { from: file }), [], [], byRule);
  sheets.set(key, { text, byRule });
  return byRule;
}

/** Every declaration of a stylesheet named `property`, or every `@apply`. */
const namedIn = (byRule: IndexedSheet["byRule"], property: string): Indexed[] =>
  [...byRule.values()].flatMap((list) =>
    list.filter(({ node }) => node.prop === property)
  );

/** Every declaration of `property` in a stylesheet (`file`, its text `text`): its rule's selectors, outermost first, and its group rules, each as compared, with its value as written. */
export const declarationsOf = (
  parse: CssParse,
  file: string,
  text: string,
  property: string
): { chain: string[]; conditions: string[]; value: string }[] =>
  namedIn(indexSheet(parse, file, text, 0), property).map(
    ({ chain, conditions, node }) => ({
      chain,
      conditions,
      value: node.value ?? "",
    })
  );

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

/**
 * What the page's cascade named: a rule's selector, the selectors it is
 * nested in, its group rules; and the longhand it gives, or the custom
 * property. Never the name the page read it under: a browser lists a rule's
 * declarations by longhand, and names them by the widest shorthand they make
 * up, so four sides written apart read as one `padding`.
 */
export interface Asked {
  conditions: string[];
  /** The flow of the element it is asked for, by which a logical name gives the longhand. */
  flow: Flow;
  longhand: string;
  nested: string[];
  selector: string;
}

/**
 * The declaration that gives `asked`'s longhand in `text` (file `file`,
 * parsed by `parse`; `offset` where the text stands in the file, for a style
 * block). Two rules that match by selector are told apart by their group
 * rules; the last of those that still tie wins, as the cascade has it.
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

const LAYER = /^@layer\b/u;

/** How the group rules one is `written` under fit those the page `named`: 0 the same, 1 where each has one the other hasn't (its build wrote it otherwise, a `@custom-media`'s name), 2 where only one has (an import's own condition, which no file it imports says; the value of another width). */
function fitOf(written: readonly string[], named: readonly string[]): number {
  const lacks = named.some((one) => !written.includes(one));
  const adds = written.some((one) => !named.includes(one));
  if (lacks === adds) {
    return lacks ? 1 : 0;
  }
  return 2;
}

/** Of `list`, those `by` puts lowest. */
function lowest(
  list: readonly Indexed[],
  by: (one: Indexed) => number
): Indexed[] {
  const least = Math.min(...list.map(by));
  return list.filter((one) => by(one) === least);
}

/** Of a rule's declarations, those whose group rules fit the page's best ({@link fitOf}): its widths and states first, its layers among those that tie. */
function underGroups(list: readonly Indexed[], asked: Asked): Indexed[] {
  const named = sameConditions(asked.conditions).filter(
    (one) => one !== COLOR_MIX_POLYFILL
  );
  const isLayer = (one: string) => LAYER.test(one);
  const isGroup = (one: string) => !LAYER.test(one);
  const fitting = lowest(list, ({ conditions }) =>
    fitOf(conditions.filter(isGroup), named.filter(isGroup))
  );
  return lowest(fitting, ({ conditions }) =>
    fitOf(conditions.filter(isLayer), named.filter(isLayer))
  );
}

/** Of a rule's `@apply`s, those under no group rule the page doesn't name; all of them where none is. A class one lists brings its own group rules (`@apply md:card`), which the rule as written has none of. */
function appliesUnder(list: readonly Indexed[], asked: Asked): Indexed[] {
  const named = sameConditions(asked.conditions);
  const under = list.filter(({ conditions }) =>
    conditions.every((one) => LAYER.test(one) || named.includes(one))
  );
  return under.length > 0 ? under : [...list];
}

/** The declarations and `@apply`s of each rule `asked` names. */
const ruleNamed = (
  byRule: IndexedSheet["byRule"],
  asked: Asked
): readonly Indexed[] =>
  byRule.get(wholeSelector([...asked.nested, asked.selector])) ?? [];

/** The one of a rule's declarations of a longhand that wins there: the last, an important one over any other. */
const winsIn = (list: readonly Indexed[]): Indexed | undefined =>
  list.findLast(({ node }) => node.important) ?? list.at(-1);

/** For each rule `asked` names in `text` that its group rules don't tell apart, the declaration that gives its longhand, in the file's order ({@link declarationIn}). */
export function declarationsIn(
  parse: CssParse,
  file: string,
  fileText: string,
  text: string,
  offset: number,
  asked: Asked
): Found[] {
  const rule = ruleNamed(indexSheet(parse, file, text, offset), asked);
  const gives = underGroups(
    rule.filter(({ node }) =>
      givesLonghand(node.prop ?? "", asked.longhand, asked.flow)
    ),
    asked
  );
  const blocks = new Set(gives.map(({ node }) => node.parent));
  return [...blocks].flatMap((block) => {
    const one = winsIn(gives.filter(({ node }) => node.parent === block));
    return one ? [foundAt(file, fileText, offset, one.node, one)] : [];
  });
}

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
  const rule = ruleNamed(indexSheet(parse, file, text, offset), asked);
  return appliesUnder(
    rule.filter(({ node }) => node.prop === APPLY),
    asked
  ).map((one) => ({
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
  return namedIn(indexSheet(parse, file, text, offset), APPLY).map(
    ({ chain, conditions, node }) => ({
      ...roundOf(node),
      chain,
      classes: classesOf(node),
      conditions,
    })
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

/** Where a declaration's text ends in `text`, its `!important` with it and its `;` left out. */
export function writtenEnd(
  text: string,
  offset: number,
  decl: CssNode
): number {
  const value = decl.raws.value?.raw ?? decl.value ?? "";
  const at =
    (decl.source?.start?.offset ?? 0) +
    offset +
    (decl.prop?.length ?? 0) +
    (decl.raws.between?.length ?? 0) +
    value.length;
  return at + (text.slice(at).match(IMPORTANT)?.[0].length ?? 0);
}

/** {@link writtenEnd} with the declaration's `;`, and whether it has one: read off the text, as PostCSS's `end.offset` is past it in 8.5 and at it before. */
function declarationEnd(
  text: string,
  offset: number,
  decl: CssNode
): { at: number; closed: boolean } {
  const at = writtenEnd(text, offset, decl);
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

/** Declaration or `@apply` `decl` as its block writes it, its text at `offset` in the file. */
const writtenAt = (decl: CssNode, offset: number): Written => {
  const start = (decl.source?.start?.offset ?? 0) + offset;
  const [name, between, text] =
    decl.type === "decl"
      ? [
          decl.prop ?? "",
          decl.raws.between ?? "",
          decl.raws.value?.raw ?? decl.value ?? "",
        ]
      : [APPLY, " ", decl.params ?? ""];
  const at = start + name.length + between.length;
  return { name, start, value: { start: at, end: at + text.length, text } };
};

/**
 * Declaration `decl` of file `file` (parsed from its text at `offset`, a
 * style block's) as found: its spans in the file, its rule's, the rules
 * round it (as compared) and its layout.
 */
export function foundAt(
  file: string,
  fileText: string,
  offset: number,
  decl: CssNode,
  { chain, conditions }: Pick<Found, "chain" | "conditions">
): Found {
  const { name, start, value } = writtenAt(decl, offset);
  const rule = blockRound(fileText, decl, offset);
  return {
    file,
    text: fileText,
    property: name,
    value,
    declaration: { start, end: value.end },
    others: (decl.parent?.nodes ?? []).flatMap((one) =>
      one !== decl &&
      (one.type === "decl" || (one.type === "atrule" && one.name === "apply"))
        ? [writtenAt(one, offset)]
        : []
    ),
    rule: { ...rule, selector: selectorAt(decl.parent) ?? "" },
    nests: nestsAt(fileText, offset, decl),
    chain,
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
    ? declarationIn(parse, file, text, text, 0, {
        ...at,
        // A custom property is no side's.
        flow: "lt",
        longhand: property,
        nested: [],
      })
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
