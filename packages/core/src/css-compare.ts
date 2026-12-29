/**
 * A stylesheet's rule as its file writes it and as the page serves it, put
 * in one form to tell whether the two are one: the stage host finds the
 * rule the page names in a file (agent stage-host/tune/css-source.ts), and
 * the page finds the rules the host names among its own (preview
 * overlay/tune-taken.ts).
 */

/** A framework's scoping in a served selector: Svelte's class, Vue's `[data-v-…]` (and a slotted one's `-s`), Astro's `[data-astro-cid-…]` or its class strategy's `.astro-…`. */
const HASH =
  /\.svelte-[\da-z]+|\[data-v-[\da-f]+(?:-s)?\]|\[data-astro-cid-[\da-z]+\]|\.astro-[\da-z]+/gu;
const WHERE_HASH =
  /:where\((?:\.svelte-[\da-z]+|\[data-astro-cid-[\da-z]+\]|\.astro-[\da-z]+)\)/gu;
/** A pseudo-class a component's style block writes round a selector its scoping passes over: Svelte's and Astro's `:global()`, Vue's `:deep()`, `:slotted()` and `:global()`. */
const GLOBAL = /:(?:global|deep|slotted)\(((?:[^()]|\([^()]*\))*)\)/gu;
const SPACE = /\s+/gu;
const COMBINATOR_SPACE = /\s*([>+~,])\s*/gu;
const PAREN_SPACE = /\(\s+|\s+\)/gu;
const IMPLIED_UNIVERSAL = /(^|[\s>+~(,])\*(?=[[.:#])/gu;
/** An attribute selector's quoted value that is an identifier: CSSOM always quotes it, a stylesheet may not. */
const QUOTED_VALUE = /\[([^\]=~|^$*]+[~|^$*]?=)(["'])([-\w]+)\2\]/gu;
/** A pseudo-element written with one colon, as CSS 2 has it: CSSOM writes two. */
const ONE_COLON = /(^|[^:]):(before|after|first-line|first-letter)\b/gu;

/** A selector as both sides compare it: a framework's scoping gone, `:global()` unwrapped, white space one space, none inside parentheses or round combinators, an implied `*` left out, an identifier value unquoted. */
export const sameSelector = (selector: string): string =>
  selector
    .replace(WHERE_HASH, "")
    .replace(HASH, "")
    .replace(GLOBAL, "$1")
    .replace(SPACE, " ")
    .replace(COMBINATOR_SPACE, "$1")
    .replace(PAREN_SPACE, (match) => match.trim())
    .replace(IMPLIED_UNIVERSAL, "$1")
    .replace(QUOTED_VALUE, "[$1$3]")
    .replace(ONE_COLON, "$1::$2")
    .trim();

/** A selector that stands for a list where it is nested in. */
const asOne = (selector: string): string =>
  selector.includes(",") ? `:is(${selector})` : selector;

/**
 * The selector nested rules make together, outermost first, as CSS nesting
 * resolves it (`.card`, `&:hover` → `.card:hover`): two files' nestings of
 * one selector, or a build's that takes the nesting out, come to the same.
 */
export const wholeSelector = (chain: readonly string[]): string => {
  const [top = "", ...nested] = chain.map(sameSelector);
  return nested.reduce(
    (parent, one) =>
      (one.includes("&") ? one : `& ${one}`).replaceAll("&", asOne(parent)),
    top
  );
};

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

/**
 * The group rule Tailwind's build wraps a `color-mix()` value in, after a
 * fallback (its polyfill, tailwindcss `lib.mjs`): the page has it, no file
 * and no class's print (`candidatesToCss`) ever does.
 */
export const COLOR_MIX_POLYFILL =
  "@supports (color: color-mix(in lab, red, red))";

/** A rule's group rules that both sides have: a layer's own block left out, which a build may take off. */
export const sameConditions = (conditions: readonly string[]): string[] =>
  conditions
    .filter((one) => !one.startsWith("@layer") || one.includes(" "))
    .map(sameCondition);

/** `text` split at `by` (a space or a comma) where no parenthesis is open: `rgb(0 0 0 / 0.25) 0px 1px` is three. */
export function topLevel(text: string, by: " " | ","): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let at = 0; at < text.length; at += 1) {
    const c = text[at];
    if (c === "(") {
      depth += 1;
    } else if (c === ")") {
      depth -= 1;
    } else if (
      depth === 0 &&
      (by === " " ? c === " " || c === "\t" : c === by)
    ) {
      out.push(text.slice(from, at));
      from = at + 1;
    }
  }
  out.push(text.slice(from));
  return out.map((one) => one.trim()).filter(Boolean);
}

const VAR_OPEN = /^var\(\s*(--[^\s,()]+)\s*[,)]/iu;

/** The custom property a value is, where it is one `var()` and nothing else, whatever its fallback (`var(--a, calc(1px))`); null for any other: `var(--a, 4px) var(--b)` is two values. */
export function varOf(value: string): string | null {
  const text = value.trim();
  const name = VAR_OPEN.exec(text)?.[1];
  if (name === undefined) {
    return null;
  }
  let depth = 0;
  for (let at = 0; at < text.length; at += 1) {
    if (text[at] === "(") {
      depth += 1;
    } else if (text[at] === ")") {
      depth -= 1;
      if (depth === 0) {
        return at === text.length - 1 ? name : null;
      }
    }
  }
  return null;
}
