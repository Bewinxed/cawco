/**
 * The project's Tailwind, as Tune asks it (click-to-tune-mechanics.md §2):
 * its design system loaded from the stylesheet the page's utility rule came
 * from, with the project's own install (the way Tailwind's own tools load a
 * project: prettier-plugin-tailwindcss, the language server): v4's
 * `@tailwindcss/node`, or a v3 project's config through its own
 * `tailwindcss` (tailwind-v3.ts), picked by the major it has installed.
 * It answers what Tailwind knows: which property a class sets and from
 * which token, the class that sets a property from another token with the
 * same variants, the breakpoints, and the order Tailwind writes classes in.
 * Which declaration wins on an element is never asked of it: the page's
 * cascade answers that.
 */

import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { varOf } from "@cawco/core/css-compare";
import type { Flow } from "@cawco/core/flow";
import { isColorProperty, type TuneProperty } from "@cawco/core/stage-tune";
import { baseOf } from "@cawco/core/tailwind-class";
import { type CssNode, parse } from "css-tree/dist/csstree.esm";
import { givesLonghand } from "./shorthand";
import type {
  Candidate,
  DesignSystem,
  Tokens,
  Written,
} from "./tailwind-system";
import { isTailwind3, loadTailwind3 } from "./tailwind-v3";
import { sourceText } from "./text";

export type { Written } from "./tailwind-system";

/** Per-design-system caches so repeated candidate parses and CSS compilations stay O(1) across clicks. */
interface TailwindCache {
  breakpointsSet: Set<string>;
  css: Map<string, string | null>;
  /** Whether one class is written after another, by `next\0before`. */
  order: Map<string, boolean>;
  parsed: Map<string, readonly Candidate[]>;
  /** The values a class's CSS registers its own variables with, by class. */
  registered: Map<string, ReadonlyMap<string, string>>;
  step: Map<string, string | null>;
  /** A theme token's value, by token; null for one the theme doesn't declare. */
  themeValue: Map<string, string | null>;
  /** The tokens a class's declaration reads, by `class\0property\0value`. */
  tokens: Map<string, Tokens>;
  written: Map<string, Written[] | null>;
}

const caches = new WeakMap<DesignSystem, TailwindCache>();

function cacheOf(tw: Tailwind): TailwindCache {
  let kept = caches.get(tw.system);
  if (!kept) {
    kept = {
      breakpointsSet: new Set(tw.breakpoints.map((one) => one.name)),
      css: new Map(),
      order: new Map(),
      parsed: new Map(),
      registered: new Map(),
      step: new Map(),
      themeValue: new Map(),
      tokens: new Map(),
      written: new Map(),
    };
    caches.set(tw.system, kept);
  }
  return kept;
}

const parseCandidate = (
  tw: Tailwind,
  candidate: string
): readonly Candidate[] => {
  const { parsed } = cacheOf(tw);
  let had = parsed.get(candidate);
  if (!had) {
    had = tw.system.parseCandidate(candidate);
    parsed.set(candidate, had);
  }
  return had;
};

/** The theme tokens declaration `written` of class `candidate` reads, cached per design system: one is loaded for each version of its stylesheet ({@link forgetTailwind}), so an answer never outlives the theme it was read from. */
function tokensOf(tw: Tailwind, candidate: string, written: Written): Tokens {
  const { tokens } = cacheOf(tw);
  const key = `${candidate}\0${written.property}\0${written.value}`;
  let had = tokens.get(key);
  if (!had) {
    had = tw.system.tokensOf(candidate, written);
    tokens.set(key, had);
  }
  return had;
}

/** The CSS Tailwind writes for one class, cached per design system; null when Tailwind makes none. */
const cssOf = (tw: Tailwind, candidate: string): string | null => {
  const { css } = cacheOf(tw);
  if (css.has(candidate)) {
    return css.get(candidate) ?? null;
  }
  const [out] = tw.system.candidatesToCss([candidate]);
  const value = out ?? null;
  css.set(candidate, value);
  return value;
};

/** Pre-compiles any uncached candidates in one batch call to Tailwind and returns each candidate's CSS. */
export function cssOfMany(
  tw: Tailwind,
  candidates: readonly string[]
): Map<string, string | null> {
  const { css } = cacheOf(tw);
  const missing: string[] = [];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (!(css.has(candidate) || seen.has(candidate))) {
      seen.add(candidate);
      missing.push(candidate);
    }
  }
  if (missing.length > 0) {
    const compiled = tw.system.candidatesToCss(missing);
    for (const [index, candidate] of missing.entries()) {
      css.set(candidate, compiled[index] ?? null);
    }
  }
  const out = new Map<string, string | null>();
  for (const candidate of candidates) {
    out.set(candidate, css.get(candidate) ?? null);
  }
  return out;
}

/** What Tune uses of Tailwind v4's design system (`tailwindcss` `DesignSystem`). */
interface V4System {
  candidatesToCss: (classes: string[]) => (string | null)[];
  getClassList: () => [string, unknown][];
  getClassOrder: (classes: string[]) => [string, bigint | null][];
  parseCandidate: (candidate: string) => readonly Candidate[];
  theme: {
    /** The keys its utilities read in each namespace: those of one that begins alike left out. */
    keysInNamespaces: (namespaces: string[]) => string[];
    /** Every key that begins with the namespace's name ({@link namespaceOf}). */
    namespace: (namespace: string) => Map<string | null, string>;
    /** The project's `prefix(tw)`: what each class is written after (`tw:p-4`), and each theme variable of the page's is named with (`--tw-spacing`); its class list and its namespaces are named without it. */
    prefix: string | null;
  };
}

/** The custom property the page has for a theme key: under a prefix, named with it. */
const tokenOfKey = ({ theme }: V4System, key: string): string =>
  theme.prefix ? key.replace(DASHES, `--${theme.prefix}-`) : key;

/** The theme key a custom property of the page's stands for; null for one of another name than the prefix gives them. */
function keyOfToken({ theme }: V4System, token: string): string | null {
  const lead = theme.prefix ? `--${theme.prefix}-` : "--";
  return token.startsWith(lead) ? `--${token.slice(lead.length)}` : null;
}

/** What each of its classes is written after: its prefix as a class names it (`tw:`), or nothing. */
const wholePrefix = ({ theme }: V4System): string =>
  theme.prefix ? `${theme.prefix}:` : "";

/** A class's utility alone, its variants taken off, as its system parses it: after the prefix each class is written after. */
const utilityAlone = (whole: string, candidate: string): string =>
  `${whole}${baseOf(candidate).base}`;

const namespaces = new WeakMap<
  V4System,
  Map<string, Map<string | null, string>>
>();

/**
 * Theme namespace `namespace` as Tailwind's utilities read it. Its own
 * `namespace` holds every key that begins with the name, those of another
 * one among them (`--text-shadow-sm` as `--text`'s `shadow-sm`), which
 * `keysInNamespaces` leaves out; a nested key (`--text-sm--line-height`)
 * and the namespace's own default stay.
 */
function namespaceOf(
  system: V4System,
  namespace: string
): Map<string | null, string> {
  let read = namespaces.get(system);
  if (!read) {
    read = new Map();
    namespaces.set(system, read);
  }
  let keys = read.get(namespace);
  if (!keys) {
    const own = new Set(system.theme.keysInNamespaces([namespace]));
    keys = new Map(
      [...system.theme.namespace(namespace)].filter(
        ([key]) => key === null || key.includes("--") || own.has(key)
      )
    );
    read.set(namespace, keys);
  }
  return keys;
}

/** A design system loaded from one stylesheet, with what Tune reads of it once. */
export interface Tailwind {
  /** The project's breakpoints, px, narrowest first, each with its variant's name. */
  breakpoints: { name: string; px: number }[];
  /** The stylesheet it was loaded from, absolute. */
  entry: string;
  system: DesignSystem;
}

const DECLARATION = /([\w-]+)\s*:\s*([^;{}]+?)\s*(?:;|(?=\}))/gu;
/** One declaration of a printed rule as text, its trailing `;` and the space before it. */
const DECLARATION_TEXT = /\s*([\w-]+)\s*:\s*[^;{}]+?\s*(?:;|(?=\}))/gu;
const AT_RULE = /^\s*(@[^{]+?)\s*\{/u;
/** What ends a custom property's name in a `var()`. */
const VAR_NAME_END = /[\s,)]/u;
const VAR_IN = /var\(\s*(--[\w-]+)/gu;
const VALUE_PUNCTUATION = /\s*([(),/*+])\s*/gu;
const SPACE_RUNS = /\s+/gu;
const PX = /^(-?\d*\.?\d+)px$/u;
const REM = /^(-?\d*\.?\d+)rem$/u;
/** The root font size a `rem` breakpoint is read at: a media query's `rem` is the initial font size (Media Queries 4, "Relative lengths"). */
const ROOT_PX = 16;
const DASHES = /^--/u;
const BANG = /!$/u;
/** What an important class prints after its value (`px-1!`'s `var(--spacing) !important`): it is no part of what the class gives. */
const IMPORTANT = /\s*!important\s*$/iu;
/** A width variant's bound before its breakpoint: `max-desk`, `min-[900px]`. */
const WIDTH_BOUND = /^(?:max|min)-/u;

/** A block standing open in a walk over a print: a group rule's prelude, or a style rule's selector as it matches, its nesting resolved. */
type Block = { at: string } | { selector: string };

/**
 * Every declaration `css` (one class's rules, as `candidatesToCss` prints
 * them, or as the pipeline serves them) writes, each with the group rules it
 * stands in and the selector of its rule. Tailwind prints a class's rule
 * flat (`@media (width >= 900px) { .desk\:p-3 { … } }`), so a walk over
 * braces reads it whole; a rule nested in another (`&::before`, `& > *`) is
 * read as the selector it matches.
 */
function declarationsOf(css: string): Written[] {
  const out: Written[] = [];
  const stack: Block[] = [];
  /** The declarations of a run of a block's text, under the blocks standing now. */
  const take = (text: string) => {
    for (const [, property, value] of text.matchAll(DECLARATION)) {
      if (property && value) {
        out.push({
          conditions: conditionsOf(stack),
          property,
          selector: selectorOf(stack),
          value,
        });
      }
    }
  };
  let at = 0;
  for (;;) {
    const open = css.indexOf("{", at);
    const close = css.indexOf("}", at);
    if (close === -1 && open === -1) {
      return out;
    }
    if (open === -1 || (close !== -1 && close < open)) {
      take(`${css.slice(at, close)};`);
      stack.pop();
      at = close + 1;
      continue;
    }
    // Declarations before a nested rule stand in the block round it; the rest is the nested rule's prelude.
    const head = css.slice(at, open);
    const lastSemi = head.lastIndexOf(";");
    take(head.slice(0, lastSemi + 1));
    const prelude = head.slice(lastSemi + 1).trim();
    stack.push(
      AT_RULE.test(`${prelude}{`)
        ? { at: prelude }
        : { selector: nestedIn(prelude, selectorOf(stack)) }
    );
    at = open + 1;
  }
}

/** The selector of the innermost style rule standing; null where none does (an `@property`'s descriptors). */
const selectorOf = (stack: readonly Block[]): string | null => {
  for (let at = stack.length - 1; at >= 0; at -= 1) {
    const block = stack[at];
    if (block && "selector" in block) {
      return block.selector;
    }
  }
  return null;
};

/** A rule's selector as it matches where it is nested in a rule matching `parent` (CSS Nesting): each `&` its parent's elements, and a selector with none a descendant of them. */
function nestedIn(selector: string, parent: string | null): string {
  if (parent === null) {
    return selector;
  }
  const round = `:is(${parent})`;
  return selector.includes("&")
    ? selector.replaceAll("&", round)
    : topLevelList(selector)
        .map((one) => `${round} ${one}`)
        .join(", ");
}

/** The parts of a list (a selector's, an `@variant`'s), split at its top-level commas. */
export function topLevelList(list: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let at = 0; at < list.length; at += 1) {
    const char = list[at];
    if (char === "\\") {
      at += 1;
    } else if (char === "(" || char === "[") {
      depth += 1;
    } else if (char === ")" || char === "]") {
      depth -= 1;
    } else if (char === "," && depth === 0) {
      out.push(list.slice(from, at).trim());
      from = at + 1;
    }
  }
  out.push(list.slice(from).trim());
  return out;
}

/** A class name in a selector, as CSS escapes it: a code point by its hex digits (`\32 xl`), else the character after the backslash. */
export const CLASS_NAME =
  /\.((?:\\[\da-f]{1,6}[ \t\n]?|\\[^\n\da-f]|[\w-]|[\u0080-\u{10ffff}])+)/giu;
const ESCAPED = /\\(?:([\da-f]{1,6})[ \t\n]?|([^\n]))/giu;

/** A class name as written in a selector, its escapes read. */
export const unescaped = (name: string): string =>
  name.replace(ESCAPED, (_, hex: string | undefined, char: string) =>
    hex ? String.fromCodePoint(Number.parseInt(hex, 16)) : char
  );

/** Pseudo-classes whose argument stands in the compound they sit in: an element matching one of its selectors is that compound's. */
const SAME_ELEMENT = new Set([
  "is",
  "where",
  "matches",
  "-webkit-any",
  "-moz-any",
]);
/** Pseudo-elements written with one colon. */
const OLD_PSEUDO_ELEMENTS = new Set([
  "before",
  "after",
  "first-line",
  "first-letter",
]);

const listOf = (node: CssNode): CssNode[] =>
  "children" in node && node.children ? node.children.toArray() : [];

/** Whether complex selector `selector` (css-tree's) styles an element carrying class `name` itself: the class in its subject, the compound after its last combinator, or in an `:is()`'s or a `:where()`'s there, and no pseudo-element. */
function subjectHas(selector: CssNode, name: string): boolean {
  const nodes = listOf(selector);
  const last = nodes.findLastIndex((one) => one.type === "Combinator");
  const subject = nodes.slice(last + 1);
  if (
    subject.some(
      (one) =>
        one.type === "PseudoElementSelector" ||
        (one.type === "PseudoClassSelector" &&
          OLD_PSEUDO_ELEMENTS.has(one.name.toLowerCase()))
    )
  ) {
    return false;
  }
  return subject.some(
    (one) =>
      (one.type === "ClassSelector" && unescaped(one.name) === name) ||
      (one.type === "PseudoClassSelector" &&
        SAME_ELEMENT.has(one.name.toLowerCase()) &&
        listOf(one).some((list) =>
          listOf(list).some((each) => subjectHas(each, name))
        ))
  );
}

const targets = new Map<string, boolean>();

/**
 * Whether a rule of `selector` styles the element that carries class `name`
 * itself (one complex selector of its list does): a rule of the class's
 * `::before`, of a child (`> .tree-mark`) or of a sibling styles another
 * element, and none of its declarations is the class writing a property on
 * the element. A selector the parser can't read is none of it.
 */
function targetsElement(selector: string, name: string): boolean {
  const key = `${name}\u0000${selector}`;
  let hit = targets.get(key);
  if (hit === undefined) {
    try {
      hit = listOf(parse(selector, { context: "selectorList" })).some(
        (one) => one.type === "Selector" && subjectHas(one, name)
      );
    } catch {
      hit = false;
    }
    targets.set(key, hit);
  }
  return hit;
}

/** Of `written`, class `name`'s CSS, the declarations of a rule that styles the element itself ({@link targetsElement}): what the class writes on it, every reader of a class's declarations reads. */
const onElement = (written: readonly Written[], name: string): Written[] =>
  written.filter(
    (one) => one.selector !== null && targetsElement(one.selector, name)
  );

/** `selector` with each class token naming `name` put as `as`: `:scope`, which `Element.matches` takes for the element itself, or `&`, a nested rule's parent; null where none names it. */
export function classAs(
  selector: string,
  name: string,
  as: ":scope" | "&"
): string | null {
  let found = false;
  const out = selector.replace(CLASS_NAME, (whole, token: string) => {
    if (unescaped(token) !== name) {
      return whole;
    }
    found = true;
    return as;
  });
  return found ? out : null;
}

/** What class `name` writes on the element as the page serves its CSS (pipeline.ts), read as {@link writtenBy} reads Tailwind's print. */
export const writtenIn = (css: string, name: string): Written[] =>
  onElement(declarationsOf(css), name);

const conditionsOf = (stack: readonly Block[]): string[] =>
  stack.flatMap((one) => ("at" in one ? [one.at] : []));

/** A value as written, its importance, spacing and case set aside. */
export const valueKey = (value: string): string =>
  value
    .replace(IMPORTANT, "")
    .trim()
    .toLowerCase()
    .replace(VALUE_PUNCTUATION, "$1")
    .replace(SPACE_RUNS, " ");

/**
 * The token class `candidate` stands on where it serves declaration
 * `written` (one of `all`, the declarations of the property it prints):
 * the one its value is, else, where a plugin printed the property more than
 * once, the token another of them reads whose theme value the served one
 * is; null for none.
 */
export const servedToken = (
  tw: Tailwind,
  candidate: string,
  written: Written,
  all: readonly Written[]
): string | null => {
  const value = valueKey(written.value);
  return (
    tokensOf(tw, candidate, written).whole ??
    all
      .map((each) => tokensOf(tw, candidate, each).whole)
      .find(
        (read) =>
          read !== null && valueKey(themeValueOf(tw, read) ?? "") === value
      ) ??
    null
  );
};

/**
 * The declaration of a property a class serves where Tailwind prints the
 * property more than once for it (a plugin's rule and core's, merged in one
 * print in an order that need not be the page's): the one at `at`, the
 * place the page's served value has among them; its one, else its last.
 */
export const servedAt = (
  all: readonly Written[],
  at: number | null
): Written | undefined =>
  all.length > 1 && at !== null && at < all.length ? all[at] : all.at(-1);

/** The theme namespaces a class's value key can name a token in. */
const THEME_NAMESPACES = [
  "--color",
  "--radius",
  "--text",
  "--spacing",
  "--shadow",
  "--border-width",
  "--font-weight",
  "--leading",
  "--tracking",
] as const;

const MULTIPLE = /^calc\(var\((--[\w-]+)\)\s*\*\s*(\d+(?:\.\d+)?)\)$/u;
/** A multiple anywhere in a value (`space-y-4` reads `calc(calc(var(--spacing) * 4) * …)`), a negative class's too: `-mt-4`, which prints `calc(var(--spacing) * -4)`, reads step 4 as `-mx-gutter` reads its token. */
const MULTIPLES = /calc\(var\((--[\w-]+)\)\s*\*\s*-?(\d+(?:\.\d+)?)\)/gu;

/** A class that names step 0 or 1 of its namespace (`py-1`, `md:gap-x-0`), neither of which Tailwind prints as a multiple. */
const STEP_PLAIN = /-([01])(!?)$/u;
/** The multiple step 2 of a class prints, its spaces out (`calc(var(--spacing)*2)`, a negative class's `*-2`). */
const TWICE = /calc\(var\((--[\w-]+)\)\*-?2\)/u;
/** No length at all, as Tailwind prints one (`0px`, `space-y-0`'s `0`). */
const NOTHING = /^0(?:px)?$/u;

/**
 * The numbered step class `candidate`'s value stands on where its namespace
 * is one multiplier and nothing more (Tailwind v4's default `--spacing`;
 * scale.ts names the namespace's steps so): `p-4`'s
 * `calc(var(--spacing) * 4)` is `--spacing-4`, and `py-1`'s `var(--spacing)`,
 * Tailwind's print of `calc(var(--spacing) * 1)`, is `--spacing-1` where the
 * class's step 2 prints `calc(var(--spacing) * 2)`: the multiplier alone is
 * no step, and stands in the theme Tailwind built. So is `py-0`'s `0px`
 * `--spacing-0`. Null for any other value, or a namespace with named tokens
 * of its own.
 */
function multipliedToken(
  system: V4System,
  candidate: string,
  value: string
): string | null {
  const [, multiplier, times] = value.trim().match(MULTIPLE) ?? [];
  if (multiplier && times) {
    return stepOfMultiple(system, multiplier, times);
  }
  const plain = plainStep(system, candidate, value);
  return plain && stepOfMultiple(system, plain.multiplier, plain.times);
}

/** Step 0 or 1 of a class, whose value names no multiple: its number, and the multiplier the class's step 2 is twice of (a theme that names `--spacing-1` itself prints `py-1` as that token, which is no multiplier; `border-0`'s step 2 is `2px`, of none). Null for any other class or value. */
function plainStep(
  system: V4System,
  candidate: string,
  value: string
): { multiplier: string; times: string } | null {
  const [, times] = baseOf(candidate).base.match(STEP_PLAIN) ?? [];
  const alone = varOf(value);
  if (!(times === "0" ? NOTHING.test(value.trim()) : times && alone)) {
    return null;
  }
  const two = candidate.replace(STEP_PLAIN, "-2$2");
  const [css] = system.candidatesToCss([two]);
  const multiplier = (css ?? "").replace(SPACE_RUNS, "").match(TWICE)?.[1];
  return multiplier && times && (times === "0" || multiplier === alone)
    ? { multiplier, times }
    : null;
}

/** The numbered step `times` of the namespace `token` is the multiplier of; null where it is none. */
function stepOfMultiple(
  system: V4System,
  token: string,
  times: string
): string | null {
  const namespace = keyOfToken(system, token);
  const keys = namespace === null ? null : namespaceOf(system, namespace);
  return keys?.size === 1 && keys.has(null) ? `${token}-${times}` : null;
}

const STEP_OF = /^(--[\w-]+?)-(\d+(?:\.\d+)?)$/u;

/**
 * A numbered step of a one-multiplier namespace (`--spacing-5`), which the
 * page has no variable for: its namespace and number, by which Tailwind
 * names its class (`p-5`) and its value in an arbitrary one
 * (`--spacing(5)`). Null for any other token.
 */
function multipleOf(
  system: DesignSystem,
  token: string
): { namespace: string; times: string } | null {
  const [, multiplier, times] = token.match(STEP_OF) ?? [];
  const namespace = multiplier ? system.theme.keyOf(multiplier) : null;
  if (!(namespace && times && system.theme.declared)) {
    return null;
  }
  const keys = system.theme.namespace(namespace);
  return keys.size === 1 && keys.has(null) ? { namespace, times } : null;
}

/** The numbered steps a value reads anywhere in it, each a multiple of a one-multiplier namespace ({@link multipliedToken}). */
const multipliedWithin = (system: V4System, value: string): string[] =>
  [...value.matchAll(MULTIPLES)].flatMap(([, multiplier, times]) => {
    const step =
      multiplier && times ? stepOfMultiple(system, multiplier, times) : null;
    return step ? [step] : [];
  });

/**
 * The v4 theme token class `candidate` stands for where the theme is
 * `@theme inline` (shadcn's): Tailwind writes the token's value in its
 * place (`rounded-xl` prints `calc(var(--radius) * 1.4)`, `bg-muted`
 * `var(--muted)`), so the class's value is the theme value of the token
 * its key names. Null where no token's value is `value`.
 */
function inlinedToken(
  system: V4System,
  candidate: string,
  value: string
): string | null {
  const [parsed] = system.parseCandidate(
    utilityAlone(wholePrefix(system), candidate)
  );
  const key =
    parsed?.kind === "functional" &&
    typeof parsed.value === "object" &&
    parsed.value?.kind === "named"
      ? parsed.value.value
      : null;
  if (key === null) {
    return null;
  }
  const wanted = valueKey(value);
  const space = THEME_NAMESPACES.find((one) => {
    const declared = namespaceOf(system, one).get(key);
    return declared !== undefined && valueKey(declared) === wanted;
  });
  return space ? tokenOfKey(system, `${space}-${key}`) : null;
}

const THEME_READ = /var\((--[\w-]+)\)/gu;

const REGISTERED = /@property\s+(--[\w-]+)\s*\{([^{}]*)\}/gu;
const INITIAL_VALUE = /initial-value:\s*([^;}]+)/u;

/** The values class `candidate` registers its own variables with (`solid` for `border-2`'s `--tw-border-style`), in each `@property` its CSS brings. */
function registeredBy(
  tw: Tailwind,
  candidate: string
): ReadonlyMap<string, string> {
  const { registered } = cacheOf(tw);
  let had = registered.get(candidate);
  if (!had) {
    had = new Map(
      [...(cssOf(tw, candidate) ?? "").matchAll(REGISTERED)].flatMap(
        ([, name, body]): [string, string][] => {
          const value = body?.match(INITIAL_VALUE)?.[1]?.trim();
          return name && value ? [[name, value]] : [];
        }
      )
    );
    registered.set(candidate, had);
  }
  return had;
}

/**
 * CSS the page draws before its stylesheet has it, each variable it reads
 * given the value it will have there, for a page that doesn't have it yet:
 * Tailwind v4 writes a theme variable only once some class the build met
 * uses it, and a class's own variables (`candidate`'s) come with the
 * class. A step no class used yet draws its value, not nothing.
 */
export const withThemeValues = (
  tw: Tailwind,
  css: string,
  candidate: string | null = null,
  within: readonly string[] = []
): string =>
  css.replace(THEME_READ, (read, name: string) => {
    const value = within.includes(name)
      ? null
      : (themeValueOf(tw, name) ??
        (candidate === null
          ? null
          : (registeredBy(tw, candidate).get(name) ?? null)));
    return value === null
      ? read
      : `var(${name}, ${withThemeValues(tw, value, candidate, [...within, name])})`;
  });

/** A theme token's value as the project's theme declares it (`8px` for `--radius-sm`); null for a token the theme doesn't declare. */
export function themeValueOf(tw: Tailwind, token: string): string | null {
  const { themeValue } = cacheOf(tw);
  let had = themeValue.get(token);
  if (had === undefined) {
    had = readThemeValue(tw, token);
    themeValue.set(token, had);
  }
  return had;
}

function readThemeValue(tw: Tailwind, token: string): string | null {
  const key = tw.system.theme.keyOf(token) ?? "";
  // A namespace's own value, of no name in it: the multiplier every spacing class reads (`--spacing`).
  const own = tw.system.theme.namespace(key).get(null);
  if (own !== undefined) {
    return own;
  }
  const name = key.slice(2);
  for (let at = name.indexOf("-"); at > 0; at = name.indexOf("-", at + 1)) {
    const value = tw.system.theme
      .namespace(`--${name.slice(0, at)}`)
      .get(name.slice(at + 1));
    if (value !== undefined) {
      return value;
    }
  }
  return null;
}

/** A length as px, when it is written in px or rem; null otherwise. */
const pxOf = (value: string): number | null => {
  const px = value.trim().match(PX)?.[1];
  if (px !== undefined) {
    return Number(px);
  }
  const rem = value.trim().match(REM)?.[1];
  return rem === undefined ? null : Number(rem) * ROOT_PX;
};

/** What a class writes on the element, read off Tailwind's CSS for it: the declarations of each of its rules that styles the element itself ({@link targetsElement}); null for a class Tailwind does not make. */
export const writtenBy = (
  tw: Tailwind,
  candidate: string
): Written[] | null => {
  const { written } = cacheOf(tw);
  if (written.has(candidate)) {
    return written.get(candidate) ?? null;
  }
  const css = cssOf(tw, candidate);
  const out = css ? onElement(declarationsOf(css), candidate) : null;
  written.set(candidate, out);
  return out;
};

/** Every declaration a class prints, those of the elements it holds with its own (`space-y-4`'s, on each child); none for a class Tailwind does not make. */
export const printedBy = (tw: Tailwind, candidate: string): Written[] => {
  const css = cssOf(tw, candidate);
  return css ? declarationsOf(css) : [];
};

/** What a class writes in a rule that lists it in an `@apply`: its own rule's declarations. One under a state or a width is a rule of its own there too. */
export const writtenPlainly = (tw: Tailwind, candidate: string): Written[] =>
  (writtenBy(tw, candidate) ?? []).filter(
    ({ conditions, selector }) =>
      conditions.length === 0 &&
      selector !== null &&
      classAs(selector, candidate, ":scope") === ":scope"
  );

/** The packages a v4 project builds its stylesheet with, each of which depends on the rest of Tailwind. */
const BUILT_BY = ["vite", "postcss", "cli", "webpack"].map(
  (name) => `@tailwindcss/${name}/package.json`
);

/**
 * What `ask` finds of the project's Tailwind, from its toolchain root: the
 * project's own packages first, then those the one it builds with depends on
 * (a package manager that keeps each package's dependencies beside it, as
 * Bun's and pnpm's isolated installs do, links only what the project names).
 * Null where neither has it.
 */
function ofTailwind<T>(
  root: string,
  ask: (from: NodeJS.Require) => T
): T | null {
  const own = createRequire(join(root, "package.json"));
  const homes = [
    () => own,
    ...BUILT_BY.map(
      (manifest) => () => createRequire(realpathSync(own.resolve(manifest)))
    ),
  ];
  for (const home of homes) {
    try {
      return ask(home());
    } catch {
      // Not resolvable from here: the next.
    }
  }
  return null;
}

/** What Tailwind 4 scans a project's files with, as far as Tune asks it (`@tailwindcss/oxide` `Scanner`). */
interface Oxide {
  Scanner: new (options: object) => {
    getCandidatesWithPositions: (input: {
      content: string;
      extension: string;
    }) => { candidate: string }[];
  };
}

/** The scanner the project's build reads its files with; null where it has none. */
function scannerOf(root: string): DesignSystem["classesRead"] {
  const oxide = ofTailwind(root, (from) => from("@tailwindcss/oxide") as Oxide);
  if (!oxide) {
    return null;
  }
  const scanner = new oxide.Scanner({});
  return (content, extension) =>
    new Set(
      scanner
        .getCandidatesWithPositions({ content, extension })
        .map(({ candidate }) => candidate)
    );
}

/** The design systems loaded, by stylesheet: each read once until a stylesheet changes. */
const loaded = new Map<string, Promise<Tailwind | null>>();

/** Every loaded design system let go: a stylesheet or the theme changed. */
export const forgetTailwind = (): void => loaded.clear();

/**
 * The project's design system as stylesheet `entry` (absolute) declares
 * it; null where the project has no Tailwind or the stylesheet declares
 * none. A failed load is said, never kept.
 */
export function tailwindAt(
  root: string,
  entry: string
): Promise<Tailwind | null> {
  let had = loaded.get(entry);
  if (!had) {
    had = load(root, entry).catch((error: unknown) => {
      loaded.delete(entry);
      throw error;
    });
    loaded.set(entry, had);
  }
  return had;
}

type LoadDesignSystem = (
  css: string,
  options: { base: string }
) => Promise<V4System>;

/** Cached dynamic imports of `@tailwindcss/node` by resolved module path. */
const loaders = new Map<string, Promise<LoadDesignSystem | null>>();

function tailwindLoader(root: string): Promise<LoadDesignSystem | null> {
  const node = ofTailwind(root, (from) => from.resolve("@tailwindcss/node"));
  if (!node) {
    return Promise.resolve(null);
  }
  let had = loaders.get(node);
  if (!had) {
    had = import(pathToFileURL(node).href)
      .then(
        (module: { __unstable__loadDesignSystem?: LoadDesignSystem }) =>
          module.__unstable__loadDesignSystem ?? null
      )
      .catch((error: unknown) => {
        loaders.delete(node);
        throw error;
      });
    loaders.set(node, had);
  }
  return had;
}

/** Warms the project's `@tailwindcss/node` import ahead of the first trace. */
export const preloadTailwindModule = (root: string): Promise<void> =>
  tailwindLoader(root).then(
    () => undefined,
    () => undefined
  );

/**
 * The design system stylesheet `entry` loads, by the major of the
 * project's own `tailwindcss`: v3's context from its config
 * (tailwind-v3.ts), else v4's design system from `@tailwindcss/node`.
 */
async function load(root: string, entry: string): Promise<Tailwind | null> {
  if (isTailwind3(root)) {
    const v3 = loadTailwind3(root, entry);
    return v3 ? withBreakpoints(entry, v3.system) : null;
  }
  return await tailwindOf(root, entry, sourceText(entry));
}

/** The v4 design system stylesheet `entry` loads with `text` for its own; null where the project has none. */
export async function tailwindOf(
  root: string,
  entry: string,
  text: string
): Promise<Tailwind | null> {
  const loadDesignSystem = await tailwindLoader(root);
  return loadDesignSystem
    ? withBreakpoints(
        entry,
        fromV4(
          await loadDesignSystem(text, { base: dirname(entry) }),
          scannerOf(root)
        )
      )
    : null;
}

/** A design system with what Tune reads of it once: its breakpoints. */
function withBreakpoints(entry: string, system: DesignSystem): Tailwind {
  const breakpoints = [...system.theme.namespace("--breakpoint")]
    .flatMap(([name, value]) => {
      const px = name === null ? null : pxOf(value);
      return name === null || px === null ? [] : [{ name, px }];
    })
    .sort((a, b) => a.px - b.px);
  return { entry, system, breakpoints };
}

/** The `--shadow-*` token a v4 `shadow-<key>` class inlines its theme value from (v4 writes a shadow's value into `--tw-shadow`, never its `var()`); null for another class. */
function themeShadowOf(system: V4System, candidate: string): string | null {
  const [parsed] = system.parseCandidate(
    utilityAlone(wholePrefix(system), candidate)
  );
  const key =
    parsed?.kind === "functional" &&
    parsed.root === "shadow" &&
    typeof parsed.value === "object" &&
    parsed.value?.kind === "named"
      ? parsed.value.value
      : null;
  return key !== null && namespaceOf(system, "--shadow").has(key)
    ? tokenOfKey(system, `--shadow-${key}`)
    : null;
}

/** v4's design system as Tune asks it: its theme's tokens are the custom properties its values read. */
const fromV4 = (
  system: V4System,
  classesRead: DesignSystem["classesRead"]
): DesignSystem => ({
  candidatesToCss: (classes) => system.candidatesToCss(classes),
  classesRead,
  getClassList: () => system.getClassList().map(([name]) => name),
  getClassOrder: (classes) => system.getClassOrder(classes),
  parseCandidate: (candidate) => system.parseCandidate(candidate),
  prefix: {
    utility: "",
    whole: wholePrefix(system),
  },
  theme: {
    declared: true,
    keyOf: (token) => keyOfToken(system, token),
    namespace: (namespace) => namespaceOf(system, namespace),
    tokenOf: (key) => tokenOfKey(system, key),
  },
  tokensOf: (candidate, written) => {
    const value = written.value.replace(IMPORTANT, "");
    const within = [...value.matchAll(VAR_IN)].flatMap(([, token]) =>
      token ? [token] : []
    );
    const shadow =
      written.property === "box-shadow"
        ? themeShadowOf(system, candidate)
        : null;
    // An `@theme inline` class reads its token by value; a multiplier's (`p-4`'s `calc(var(--spacing) * 4)`, `py-1`'s minified `var(--spacing)`) stands on its numbered step: the step it stands on.
    const inlined =
      inlinedToken(system, candidate, value) ??
      multipliedToken(system, candidate, value);
    return {
      whole: inlined ?? varOf(value),
      within: [
        ...new Set([
          ...within,
          ...(shadow ? [shadow] : []),
          ...(inlined ? [inlined] : []),
          ...multipliedWithin(system, value),
        ]),
      ],
    };
  },
});

/** Before a utility's own name: its `!` and its sign; none of an arbitrary property's (`[--a:b]`). */
const UTILITY_SIGNS = /^!?-?(?=[^![-])/u;

/** The project's class for `utility` (`-mt-4`, `!px-4`, `[--a:b]`) under `variants` (`hover:`): with its prefix where its Tailwind reads it, before the variants (`tw:hover:px-4`) or in the utility's name (v3's `hover:tw-px-4`). */
export const classOf = (
  { system: { prefix } }: Tailwind,
  variants: string,
  utility: string
): string =>
  `${prefix.whole}${variants}${utility.replace(UTILITY_SIGNS, (signs) => `${signs}${prefix.utility}`)}`;

/** Class `made` of the project's under `variants` too, before those it has. */
export const underVariants = (
  { system: { prefix } }: Tailwind,
  variants: string,
  made: string
): string => `${prefix.whole}${variants}${made.slice(prefix.whole.length)}`;

/** The variants class `candidate` is written under (`md:hover:`), the project's prefix no variant. */
export const variantsBefore = (
  { system: { prefix } }: Tailwind,
  candidate: string
): string => baseOf(candidate).variants.slice(prefix.whole.length);

/** How the utility of class `candidate` parses, its variants set aside. */
const parsedUtility = (
  tw: Tailwind,
  candidate: string
): Candidate | undefined =>
  parseCandidate(tw, utilityAlone(tw.system.prefix.whole, candidate))[0];

/**
 * A class's variants but its widths, as written before its base
 * (`desk:aria-checked:text-tx` → `aria-checked:`): the states it applies
 * in, which a class that takes its place must apply in too. A width is a
 * breakpoint's variant, its `max-` and `min-` forms and an arbitrary one.
 */
export function stateVariantsOf(tw: Tailwind, candidate: string): string {
  const variants = variantsBefore(tw, candidate);
  const names = cacheOf(tw).breakpointsSet;
  const segments: string[] = [];
  let depth = 0;
  let from = 0;
  for (let at = 0; at < variants.length; at += 1) {
    const c = variants[at];
    if (c === "[" || c === "(") {
      depth += 1;
    } else if (c === "]" || c === ")") {
      depth -= 1;
    } else if (c === ":" && depth === 0) {
      segments.push(variants.slice(from, at));
      from = at + 1;
    }
  }
  const width = (one: string): boolean => {
    const bare = one.replace(WIDTH_BOUND, "");
    return names.has(bare) || (bare !== one && bare.startsWith("["));
  };
  return segments
    .filter((one) => !width(one))
    .map((one) => `${one}:`)
    .join("");
}

/** A class's variants: the breakpoints among them, by name, and every other as one key, which two classes share when they apply in the same states. */
export interface ClassVariants {
  /** The other variants (`hover`, `dark`), as one key; {@link PLAIN} for none. */
  rest: string;
  widths: string[];
}

/** The key of a class with no variant but its breakpoints: one Tune writes from a band (`md:{step}`). */
export const PLAIN = "[]";

/** A class's variants ({@link ClassVariants}); null for a class Tailwind does not make. */
export const variantsOf = (
  tw: Tailwind,
  candidate: string
): ClassVariants | null => {
  const [parsed] = parseCandidate(tw, candidate);
  if (!parsed) {
    return null;
  }
  const names = cacheOf(tw).breakpointsSet;
  const widths: string[] = [];
  const rest: string[] = [];
  for (const one of parsed.variants) {
    if (one.root && names.has(one.root)) {
      widths.push(one.root);
    } else {
      rest.push(JSON.stringify(one));
    }
  }
  return { widths, rest: JSON.stringify(rest.sort()) };
};

/** The root of a class whose utility takes a value (`space-y` of `md:space-y-4`), without the project's prefix; null for any other class. */
export const rootOfClass = (tw: Tailwind, candidate: string): string | null => {
  const parsed = parsedUtility(tw, candidate);
  return parsed?.kind === "functional" && parsed.root
    ? parsed.root.replace(tw.system.prefix.utility, "")
    : null;
};

/**
 * The class that writes `token` where `candidate` writes its own value:
 * the same utility with the token's key (`px-space-2` → `px-space-3`), the
 * same arbitrary property reading the token (`[--btn-gap:var(--a)]` →
 * `[--btn-gap:var(--b)]`), or, for a utility with no value (`type-label`),
 * the one of its family that gives the token (`type-body`), where each is a
 * step of that one thing ({@link givesAlone}). Its variants,
 * modifier and importance are the candidate's. Null where Tailwind makes no
 * such class: Tune writes only a class that reads the step.
 */
export function stepClass(
  tw: Tailwind,
  candidate: string,
  token: string,
  property: string,
  /** The flow of the element it goes on, for a longhand the class writes by a logical name. */
  flow: Flow,
  /** Whether a utility may read the token by an arbitrary value (`p-(--space-3)`) where no theme key names it: never for a type size, whose roles are classes of their own. */
  arbitrary = true
): string | null {
  const { step } = cacheOf(tw);
  const key = [candidate, token, property, flow, arbitrary].join("\0");
  if (step.has(key)) {
    return step.get(key) ?? null;
  }
  const computed = computeStepClass(
    tw,
    candidate,
    token,
    property,
    flow,
    arbitrary
  );
  step.set(key, computed);
  return computed;
}

function computeStepClass(
  tw: Tailwind,
  candidate: string,
  token: string,
  property: string,
  flow: Flow,
  arbitrary: boolean
): string | null {
  const { base, variants } = baseOf(candidate);
  const parsed = parsedUtility(tw, candidate);
  if (!parsed) {
    return null;
  }
  // Importance kept where the class writes it: before the utility (v3, and v4's old form) or after it.
  const lead = base.startsWith("!") ? "!" : "";
  const bang = parsed.important && !lead ? "!" : "";
  const wholeOf = (one: string): string => `${variants}${lead}${one}${bang}`;
  const made = (one: string): string | null => {
    const whole = wholeOf(one);
    return readsToken(tw, whole, token, property, flow) ? whole : null;
  };
  const multiple = multipleOf(tw.system, token);
  if (multiple) {
    return multipleClass(tw, parsed, multiple, wholeOf, base, {
      flow,
      property,
    });
  }
  if (parsed.kind === "arbitrary") {
    return made(`[${parsed.property}:var(${token})]`);
  }
  if (parsed.kind === "functional" && parsed.root) {
    const { root } = parsed;
    const modifier = modifierOf(base);
    const tries = keysOf(token).map((one) => `${root}-${one}${modifier}`);
    if (arbitrary) {
      tries.push(`${root}-(${token})${modifier}`);
    }
    cssOfMany(tw, tries.map(wholeOf));
    return tries.map(made).find((one) => one !== null) ?? null;
  }
  // A utility with no value: one of its family (the classes that share its name up to its last dash) that reads the token. A part's own look (`session-row-item`, its box, its corners and its colour) is no scale's step, whatever else is named like it.
  if (!givesAlone(tw, candidate, property, flow)) {
    return null;
  }
  const family = familyOf(parsed.root ?? base.replace(BANG, ""));
  const siblings = familyClasses(tw, family);
  cssOfMany(tw, siblings.map(wholeOf));
  // Nothing in its name is the step's, so it is the step's only by giving it: one that works the token into a value of its own (`kit-tree-row`'s indent) gives another at every step.
  return (
    siblings
      .map(made)
      .find(
        (one) =>
          one !== null &&
          givesToken(tw, one, token, property, flow) &&
          givesAlone(tw, one, property, flow)
      ) ?? null
  );
}

/** What a type role sets with its size (`type-label`): its face whole, and its tracking. */
const TYPE = /^(?:font(?:-.+)?|letter-spacing|line-height)$/u;

/** Whether class `candidate` gives `property` and nothing besides, its custom properties aside: a type role's size with the rest of its type is one. */
const givesAlone = (
  tw: Tailwind,
  candidate: string,
  property: string,
  flow: Flow
): boolean =>
  (writtenBy(tw, candidate) ?? []).every(
    ({ property: name }) =>
      name.startsWith("--") ||
      givesLonghand(name, property, flow) ||
      givesLonghand(property, name, flow) ||
      (TYPE.test(name) && TYPE.test(property))
  );

/**
 * The class of a one-multiplier namespace's step (which the page has no
 * variable for) in `parsed`'s shape, made whole by `wholeOf` (its variants
 * and importance): the class Tailwind numbers so (`p-1`, which it prints
 * `var(--spacing)`), or the arbitrary value Tailwind's own `--spacing(5)`;
 * null where it doesn't write `property`, or `parsed` is of neither shape.
 */
function multipleClass(
  tw: Tailwind,
  parsed: Candidate,
  multiple: { namespace: string; times: string },
  wholeOf: (one: string) => string,
  base: string,
  { flow, property }: { flow: Flow; property: string }
): string | null {
  let one: string | null = null;
  if (parsed.kind === "arbitrary") {
    one = `[${parsed.property}:${multiple.namespace}(${multiple.times})]`;
  } else if (parsed.kind === "functional" && parsed.root) {
    one = `${parsed.root}-${multiple.times}${modifierOf(base)}`;
  }
  if (one === null) {
    return null;
  }
  const whole = wholeOf(one);
  cssOfMany(tw, [whole]);
  return writesProperty(tw, whole, property, flow) ? whole : null;
}

/** A class's modifier as written (`/50`), or nothing. */
const modifierOf = (base: string): string => {
  const at = base.lastIndexOf("/");
  return at > 0 && !base.slice(at).includes("]") ? base.slice(at) : "";
};

/**
 * The keys a token could be named by under a namespace: `--spacing-space-3`
 * is `space-3` under `--spacing`, or `3` under `--spacing-space`; the
 * longest first, as Tailwind's namespaces are the shorter names.
 */
const keysOf = (token: string): string[] => {
  const parts = token.replace(DASHES, "").split("-");
  const keys: string[] = [];
  for (let at = 1; at < parts.length; at += 1) {
    keys.push(parts.slice(at).join("-"));
  }
  return keys;
};

/** A utility's family: its name up to its last dash (`type-label` → `type-`). */
const familyOf = (root: string): string => {
  const at = root.lastIndexOf("-");
  return at > 0 ? root.slice(0, at + 1) : root;
};

/** The family's classes, by Tailwind's own class list, kept once per design system. */
const families = new WeakMap<DesignSystem, Map<string, string[]>>();
function familyClasses(tw: Tailwind, family: string): string[] {
  let kept = families.get(tw.system);
  if (!kept) {
    kept = new Map();
    families.set(tw.system, kept);
  }
  let classes = kept.get(family);
  if (!classes) {
    classes = tw.system
      .getClassList()
      .filter((name) => name.startsWith(family));
    kept.set(family, classes);
  }
  return classes;
}

/** Whether class `candidate` writes `token` (its `var()`, or the theme value a v3 utility draws by the token's key) in a declaration that reaches `property`. */
const readsToken = (
  tw: Tailwind,
  candidate: string,
  token: string,
  property: string,
  flow: Flow
): boolean =>
  (writtenBy(tw, candidate) ?? []).some(
    (one) =>
      givesLonghand(one.property, property, flow) &&
      tokensOf(tw, candidate, one).within.includes(token)
  );

/** Whether `var(token)` stands in a value as it is, not worked into a function's (`calc(…)`, `color-mix(…)`): a whole value, or one of a shorthand's (`400 var(--text-sm) / 1rem`). A value that has no such `var()` names the token otherwise (a v3 theme's), and stands. */
function standsWhole(value: string, token: string): boolean {
  let depth = 0;
  let met = false;
  for (let at = 0; at < value.length; at += 1) {
    if (value.startsWith("var(", at)) {
      const [name = ""] = value
        .slice(at + 4)
        .trimStart()
        .split(VAR_NAME_END);
      if (name === token) {
        if (depth === 0) {
          return true;
        }
        met = true;
      }
    }
    if (value[at] === "(") {
      depth += 1;
    } else if (value[at] === ")") {
      depth -= 1;
    }
  }
  return !met;
}

/** Whether what class `candidate` writes for `property` is `token` itself ({@link standsWhole}). */
const givesToken = (
  tw: Tailwind,
  candidate: string,
  token: string,
  property: string,
  flow: Flow
): boolean =>
  (writtenBy(tw, candidate) ?? []).some(
    (one) =>
      givesLonghand(one.property, property, flow) &&
      tokensOf(tw, candidate, one).within.includes(token) &&
      standsWhole(one.value, token)
  );

/** Whether class `candidate` writes `property` (itself, a shorthand of it, or a logical name of it), whatever value. */
const writesProperty = (
  tw: Tailwind,
  candidate: string,
  property: string,
  flow: Flow
): boolean =>
  (writtenBy(tw, candidate) ?? []).some((one) =>
    givesLonghand(one.property, property, flow)
  );

/** Whether class `candidate` writes `token` in any declaration: the step a written class stands for. */
export const readsStep = (
  tw: Tailwind,
  candidate: string,
  token: string
): boolean =>
  (writtenBy(tw, candidate) ?? []).some((one) =>
    tokensOf(tw, candidate, one).within.includes(token)
  );

/**
 * The properties class `made` declares that another of `classes` (the
 * element's other classes once it is written) declares again where
 * Tailwind writes that class later and it applies at `width` in every
 * state: `bg-opacity-50`'s `--tw-bg-opacity` over `bg-brand-700`'s. The
 * write leaves standing only `made`'s other declarations.
 */
export function overridden(
  tw: Tailwind,
  made: string,
  classes: readonly string[],
  width: number
): Set<string> {
  const own = new Set((writtenBy(tw, made) ?? []).map((one) => one.property));
  const px = new Map(tw.breakpoints.map((one) => [one.name, one.px]));
  const out = new Set<string>();
  for (const other of classes) {
    const variants = other === made ? null : variantsOf(tw, other);
    const applies =
      variants?.rest === PLAIN &&
      variants.widths.every((name) => (px.get(name) ?? width + 1) <= width);
    if (applies && writtenAfter(tw, other, made)) {
      for (const one of writtenBy(tw, other) ?? []) {
        if (own.has(one.property)) {
          out.add(one.property);
        }
      }
    }
  }
  return out;
}

/** A class's print without its declarations of `properties`: the class as it stands where later classes set those. */
export const withoutDeclarations = (
  css: string,
  properties: ReadonlySet<string>
): string =>
  properties.size === 0
    ? css
    : css.replace(DECLARATION_TEXT, (whole, property: string) =>
        properties.has(property) ? "" : whole
      );

/**
 * `value` with each `var(--x, …)` whose `--x` is one of `own` (a class's
 * standing declarations, by name) put in its place: what the class gives
 * on its own, the variables it leaves to the element (one a later class
 * sets) still read where it is measured.
 */
export function ownVariablesIn(
  value: string,
  own: ReadonlyMap<string, string>
): string {
  let out = "";
  let at = 0;
  for (let open = value.indexOf("var(", at); open !== -1;) {
    let depth = 0;
    let close = open + 3;
    for (; close < value.length; close += 1) {
      if (value[close] === "(") {
        depth += 1;
      } else if (value[close] === ")") {
        depth -= 1;
        if (depth === 0) {
          break;
        }
      }
    }
    const name =
      value
        .slice(open + 4, close)
        .split(",")[0]
        ?.trim() ?? "";
    const set = own.get(name);
    out += value.slice(at, open) + (set ?? value.slice(open, close + 1));
    at = close + 1;
    open = value.indexOf("var(", at);
  }
  return out + value.slice(at);
}

/** The colour a class is tried with. */
export const COLOUR_SAMPLE = "#123456";

/** A value of `property` a class can be tried with: what one typed by hand stands for. */
export const sampleOf = (property: TuneProperty): string => {
  if (isColorProperty(property)) {
    return COLOUR_SAMPLE;
  }
  return property === "box-shadow" ? "0 1px 2px #123456" : "13px";
};

/**
 * Whether `next` stands after `before` in the stylesheet Tailwind writes
 * (its own class order): a class that is joined, not merged, beside
 * another of the same property wins only when it is written later. Both
 * are ranked in one ask: Tailwind ranks a list against itself (v4's and
 * v3's `getClassOrder` number the list's rules in sheet order from 0), so
 * ranks from two asks don't compare.
 */
export const writtenAfter = (
  tw: Tailwind,
  next: string,
  before: string
): boolean => {
  const { order } = cacheOf(tw);
  const key = `${next}\0${before}`;
  let after = order.get(key);
  if (after === undefined) {
    const ranks = new Map(tw.system.getClassOrder([next, before]));
    const a = ranks.get(next);
    const b = ranks.get(before);
    after =
      a !== null && a !== undefined && b !== null && b !== undefined && a > b;
    order.set(key, after);
  }
  return after;
};

/**
 * Class `candidate` with its utility's root swapped for `root`
 * (`p-space-2` → `pt-space-2`, `md:-m-2` → `md:-mt-2`), its variants,
 * value, modifier and `!` kept: the class a side that stays keeps when a
 * removal splits a shorthand. Null where Tailwind makes no such class, or
 * it gives any of `longhands` another value than `candidate` serves (`at`,
 * {@link servedAt}).
 */
export function rootSwapped(
  tw: Tailwind,
  candidate: string,
  root: string,
  { flow, longhands }: { flow: Flow; longhands: readonly string[] },
  at: number | null
): string | null {
  const { base } = baseOf(candidate);
  const parsed = parsedUtility(tw, candidate);
  const lead = base.startsWith("!") ? "!" : "";
  const bare = base.slice(lead.length);
  if (!(parsed?.root && bare.startsWith(parsed.root))) {
    return null;
  }
  const negative = parsed.root.startsWith("-") ? "-" : "";
  const made = classOf(
    tw,
    variantsBefore(tw, candidate),
    `${lead}${negative}${root}${bare.slice(parsed.root.length)}`
  );
  const was = writtenBy(tw, candidate) ?? [];
  const now = writtenBy(tw, made);
  if (!now) {
    return null;
  }
  const valueAt = (list: Written[], longhand: string): string | null =>
    servedAt(
      list.filter((one) => givesLonghand(one.property, longhand, flow)),
      at
    )?.value ?? null;
  return longhands.every((longhand) => {
    const value = valueAt(was, longhand);
    return value !== null && valueAt(now, longhand) === value;
  })
    ? made
    : null;
}
