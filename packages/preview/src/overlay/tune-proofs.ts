/**
 * Proof 4's first half, "it wins" (Tune plan v3 §2 proof 4, §3.2 g): the
 * written declaration, standing where the write will put it, wins the
 * cascade on the element. It is read from the probe sheet and never drawn.
 *
 * Every write the host plans stands in one of three places, told by the
 * preview rule it sends:
 * - in the winner's place (`in-place`; `after`, with or without `replaces`
 *   or `band`): true by the read, as a rule of the winner's rank at or just
 *   after it wins wherever the winner wins; a band counts only where it
 *   covers the element now;
 * - at the end of the utilities block (`utilities`): a plain one-class
 *   rule is read from the slot; a rule of the winner's own shape is true by
 *   the read, as above; any other shape is not proven;
 * - the style attribute (`inline`): true unless an `!important` rule sets
 *   the value on that element.
 */

import { isA } from "@cawco/core/realm";
import type { TunePreviewRule } from "@cawco/core/stage-tune";
import type { Entry } from "./tune-cascade";
import type { Link, Read, Setter } from "./tune-cascade-read";

/** Why a write is not proven to win: what beats it (`beaten`), a band that misses the element now, a rule of a shape the slot can't stand for, or no utilities to stand in. */
export type Win =
  | { wins: true }
  | {
      by: string;
      code: "beaten" | "band" | "shape" | "no-utilities";
      wins: false;
    };

/** A selector that is one class (`.p-space-3`, `.desk\:p-4`): its class as written. */
const ONE_CLASS = /^\.((?:\\.|[^\s.:#[\]>+~,()\\])+)$/u;
const ESCAPE = /\\(.)/gu;
const SPACE_RUN = /\s+/gu;
/** Trailing `@property` blocks Tailwind appends to compiled utilities. */
const PROPERTY_AT_RULE = /@property\s+--[\w-]+\s*\{[^{}]*\}/gu;
/** Every class selector in a selector, as written. */
const CLASS_TOKEN =
  /\.((?:\\.|[A-Za-z_-]|\P{ASCII})(?:\\.|[^\s{}:.,>+~[\]()\\])*)/gu;

/** What sets a value, as a person reads it: a class by its name, any other selector as written. */
const shownSelector = (selector: string): string => {
  const one = selector.trim().match(ONE_CLASS)?.[1];
  return one
    ? one.replace(ESCAPE, "$1")
    : selector.replace(SPACE_RUN, " ").trim();
};

/** A setter as a person reads it: its rule's selector, or the element's style. */
export const shownSetter = (setter: Setter | null): string => {
  if (!setter) {
    return "";
  }
  if (setter.kind === "inline") {
    return "style";
  }
  return shownSelector(setter.declaration.entry.selector);
};

/** One declaring style rule of a step's CSS: what it stands in, its own selector, and whether it declares `!important`. */
interface StepRule {
  important: boolean;
  path: string[];
}

const preludeOf = (rule: CSSRule): string | null => {
  if (isA(rule, "CSSMediaRule")) {
    return `@media ${rule.media.mediaText}`;
  }
  if (isA(rule, "CSSSupportsRule")) {
    return `@supports ${rule.conditionText}`;
  }
  if (isA(rule, "CSSLayerBlockRule")) {
    return `@layer ${rule.name}`;
  }
  if (rule.constructor.name === "CSSContainerRule") {
    return `@container ${(rule as unknown as { conditionText: string }).conditionText}`;
  }
  return null;
};

/** The declaring rules of a step's CSS, parsed into a sheet that is never adopted; null where the engine reads a rule of a kind this can't place. */
function stepRulesOf(doc: Document, css: string): StepRule[] | null {
  const win = doc.defaultView;
  if (!win) {
    return null;
  }
  const sheet = new win.CSSStyleSheet();
  try {
    sheet.replaceSync(css.replace(PROPERTY_AT_RULE, ""));
  } catch {
    return null;
  }
  return rulesIn(sheet.cssRules, []);
}

/** Whether a block declares anything `!important`. */
const importantIn = (style: CSSStyleDeclaration): boolean =>
  [...style].some((name) => style.getPropertyPriority(name) === "important");

/** The declaring rules of a list, each with what it stands in; null where a rule is of a kind this can't place. */
function rulesIn(list: CSSRuleList, path: string[]): StepRule[] | null {
  const out: StepRule[] = [];
  for (const rule of Array.from(list)) {
    const found = ruleIn(rule, path);
    if (found === null) {
      return null;
    }
    out.push(...found);
  }
  return out;
}

/** One rule's declaring rules: a style rule's own and its nested ones, a nested declarations block, a group's. */
function ruleIn(rule: CSSRule, path: string[]): StepRule[] | null {
  if (isA(rule, "CSSStyleRule")) {
    const here = [...path, rule.selectorText];
    const inner = rulesIn(rule.cssRules, here);
    if (inner === null) {
      return null;
    }
    return rule.style.length > 0
      ? [{ path: here, important: importantIn(rule.style) }, ...inner]
      : inner;
  }
  if (rule.constructor.name === "CSSNestedDeclarations") {
    return [
      { path, important: importantIn((rule as CSSNestedDeclarations).style) },
    ];
  }
  const prelude = preludeOf(rule);
  return prelude === null || !("cssRules" in rule)
    ? null
    : rulesIn((rule as CSSGroupingRule).cssRules, [...path, prelude]);
}

const MEDIA = /^@media\s+(.+)$/su;
const SUPPORTS = /^@supports\s+(.+)$/su;

/** Whether a frame's condition holds in `view` now: a media query by `matchMedia`, a supports condition by `CSS.supports`; null for a frame that is no such condition. */
function conditionHolds(frame: string, view: Window | null): boolean | null {
  const media = MEDIA.exec(frame)?.[1];
  if (media) {
    return view ? view.matchMedia(media).matches : false;
  }
  const supports = SUPPORTS.exec(frame)?.[1];
  if (supports) {
    return CSS.supports(supports);
  }
  return null;
}

/** A path from the utilities layer in: the frames after `@layer utilities`, or the whole path where it stands in none. */
const fromUtilities = (path: string[]): string[] | null => {
  const at = path.indexOf("@layer utilities");
  return at < 0 ? null : path.slice(at + 1);
};

/** A path with each of `classes` in its selectors put as one placeholder: two rules of one shape but for their class compare equal. */
const shapeOf = (path: string[], classes: ReadonlySet<string>): string =>
  path
    .map((frame) =>
      frame.startsWith("@")
        ? frame
        : frame.replace(CLASS_TOKEN, (whole, name: string) =>
            classes.has(name.replace(ESCAPE, "$1")) ? ".\u0000" : whole
          )
    )
    .join("\u0001");

/** The classes a selector names, unescaped. */
const classesIn = (selector: string): string[] =>
  [...selector.matchAll(CLASS_TOKEN)].map((one) =>
    (one[1] ?? "").replace(ESCAPE, "$1")
  );

/**
 * Whether a write of `preview`'s step `step` wins `longhand` on `target`
 * (the element whose own rule, class or style it writes), from the read.
 * `winner` is the setter of the link the host writes at (its chain's
 * `link`), standing on `holder`; `covered` whether a band the write adds
 * covers the element now.
 */
export function itWins(input: {
  covered: boolean;
  longhand: string;
  preview: TunePreviewRule;
  read: Read;
  step: string;
  target: Element;
  winner: Setter | null;
}): Win {
  const { covered, longhand, preview, read, step, target } = input;
  if (preview.band && !covered) {
    return { wins: false, code: "band", by: "" };
  }
  if (preview.kind === "in-place" || preview.kind === "after") {
    return { wins: true };
  }
  if (preview.kind === "inline") {
    const own = read.owns.get(target)?.get(longhand) ?? null;
    return own?.kind === "rule" && own.declaration.important
      ? { wins: false, code: "beaten", by: shownSetter(own) }
      : { wins: true };
  }
  return utilityWins(input, preview.css[step], read.trials.get(target));
}

/** A step's class as its one declaring rule: its frames that place it in the cascade on `target` ({@link bareOf}), and whether it is important; null for CSS of any other shape. */
function stepRuleOf(
  css: string,
  target: Element
): { bare: string[] | null; important: boolean } | null {
  const rules = stepRulesOf(target.ownerDocument, css);
  const [rule] = rules ?? [];
  return rule && rules?.length === 1
    ? {
        bare: bareOf(fromUtilities(rule.path) ?? rule.path, target),
        important: rule.important,
      }
    : null;
}

/** Whether a rule stands in no state and no container: its one class alone. */
const isPlain = (bare: string[]): boolean =>
  bare.length === 1 && ONE_CLASS.test(bare[0] ?? "");

/** How a setter stands among the page's utilities: a class with no variant (`rounded-md`), which Tailwind prints before every one that has one; a class with one (`md:rounded-md`), whose place among those isn't the page's to tell; null for any other setter. */
export function utilityOf(setter: Setter | null): "plain" | "variant" | null {
  if (setter?.kind !== "rule") {
    return null;
  }
  const { entry } = setter.declaration;
  const inner = fromUtilities(
    entry.kind === "style" ? [...entry.path, entry.selector] : entry.path
  );
  if (!inner) {
    return null;
  }
  return isPlain(inner) ? "plain" : "variant";
}

/** Whether a step's class (`css`) applies now on every element that carries it, whatever its state: what the slot stands for. */
export const appliesPlain = (css: string, target: Element): boolean => {
  const bare = stepRuleOf(css, target)?.bare;
  return bare ? isPlain(bare) : false;
};

const AND = /\)\s+and\s+\(/u;
const CONTAINER = /^@container\s+(?:([\w-]+)\s+)?\((.+)\)$/su;
const WIDTH_TEST =
  /^\s*(min-width|max-width|width)\s*(?::|(>=|<=|>|<))\s*([\d.]+)(px|rem|em)?\s*$/u;

/** A length of a container query, px: `rem` and `em` against the root's font size (a container query's own `em` is its container's; ours: the root's, as Tailwind's breakpoints are). */
const pxOf = (
  doc: Document,
  amount: number,
  unit: string | undefined
): number =>
  unit === "rem" || unit === "em"
    ? amount *
      Number.parseFloat(
        doc.defaultView?.getComputedStyle(doc.documentElement).fontSize ?? "16"
      )
    : amount;

/** The content width of `el`'s nearest container named `name` (any query container where none is named), px; null where none stands above it. */
function containerWidth(el: Element, name: string | undefined): number | null {
  const view = el.ownerDocument.defaultView;
  for (let at = el.parentElement; at && view; at = at.parentElement) {
    const style = view.getComputedStyle(at);
    const type = style.getPropertyValue("container-type");
    const names = style.getPropertyValue("container-name").split(" ");
    if (type !== "normal" && type !== "" && (!name || names.includes(name))) {
      const box = at.getBoundingClientRect();
      const side = (one: string) =>
        Number.parseFloat(style.getPropertyValue(one)) || 0;
      return (
        box.width -
        side("padding-left") -
        side("padding-right") -
        side("border-left-width") -
        side("border-right-width")
      );
    }
  }
  return null;
}

/** Whether a container's width passes one width test. */
function widthHolds(
  width: number,
  feature: string,
  op: string | undefined,
  px: number
): boolean {
  if (feature === "min-width" || op === ">=") {
    return width >= px;
  }
  if (feature === "max-width" || op === "<=") {
    return width <= px;
  }
  return op === ">" ? width > px : width < px;
}

/** Whether a container frame (`@container card (width >= 250px)`) holds for `el`, one width test at a time; null for a test of another shape. */
function containerHolds(frame: string, el: Element): boolean | null {
  const [, name, tests] = frame.match(CONTAINER) ?? [];
  if (!tests) {
    return null;
  }
  const width = containerWidth(el, name);
  if (width === null) {
    return false;
  }
  for (const test of tests.split(AND)) {
    const [, feature, op, amount, unit] = test.match(WIDTH_TEST) ?? [];
    if (!(feature && amount)) {
      return null;
    }
    const px = pxOf(el.ownerDocument, Number.parseFloat(amount), unit);
    const holds = widthHolds(width, feature, op, px);
    if (!holds) {
      return false;
    }
  }
  return true;
}

/**
 * Whether a step's class (`css`) applies on `el` once it carries it: its
 * width and support conditions now, and each container query it stands in
 * against `el`'s own container; null where it stands in a state, under a
 * selector of more than its class, or in a query of another shape.
 */
export function appliesOn(css: string, el: Element): boolean | null {
  const bare = stepRuleOf(css, el)?.bare;
  if (bare === undefined) {
    return null;
  }
  if (bare === null) {
    return false;
  }
  let holds: boolean | null = true;
  for (const frame of bare) {
    if (frame.startsWith("@container")) {
      const one = containerHolds(frame, el);
      holds = one === false ? false : holds && one;
    } else if (!ONE_CLASS.test(frame)) {
      return null;
    }
  }
  return holds;
}

/** Whether a class `el` carries is what sets it: a rule whose selector names one. */
export const setByClass = (el: Element, setter: Setter | null): boolean =>
  setter?.kind === "rule" &&
  classesIn(setter.declaration.entry.whole).some((name) =>
    el.classList.contains(name)
  );

/** Whether `el` carries each class rule `entry` names that `as` carries: the rule then stands on it wherever its state holds. */
export const carriesAs = (el: Element, as: Element, entry: Entry): boolean =>
  classesIn(entry.whole).every(
    (name) => !as.classList.contains(name) || el.classList.contains(name)
  );

/** A class added at the end of the utilities (3.2 g): a plain one read from the slot, one of the winner's shape true by the read, any other shape not proven. */
function utilityWins(
  input: { longhand: string; target: Element; winner: Setter | null },
  css: string | undefined,
  trials: ReturnType<Read["trials"]["get"]>
): Win {
  const { longhand, target } = input;
  if (!(css && trials)) {
    return { wins: false, code: "no-utilities", by: "" };
  }
  const rule = stepRuleOf(css, target);
  if (!rule) {
    return { wins: false, code: "shape", by: "" };
  }
  const { bare } = rule;
  if (bare === null) {
    return { wins: false, code: "band", by: "" };
  }
  if (isPlain(bare)) {
    const trial = (rule.important ? trials.important : trials.normal).get(
      longhand
    );
    return trial === "slot"
      ? { wins: true }
      : { wins: false, code: "beaten", by: trial ? shownSetter(trial) : "" };
  }
  return winnersShape(input.winner, bare, target)
    ? { wins: true }
    : { wins: false, code: "shape", by: "" };
}

/** A step rule's frames from the utilities layer in, the media and supports conditions that hold now left out (they place nothing in the cascade); null where one fails now (the write misses this width). */
function bareOf(inner: string[], target: Element): string[] | null {
  const view = target.ownerDocument.defaultView;
  const bare: string[] = [];
  for (const frame of inner) {
    const held = conditionHolds(frame, view);
    if (held === false) {
      return null;
    }
    if (held === null) {
      bare.push(frame);
    }
  }
  return bare;
}

/** Whether a step rule (`bare`, its frames that place it in the cascade) has the winner's own shape: the same frames and selector but for the one class each names alone, the winner's on the element (true by the read, as in its place). */
function winnersShape(
  winner: Setter | null,
  bare: string[],
  target: Element
): boolean {
  if (winner?.kind !== "rule") {
    return false;
  }
  const { entry } = winner.declaration;
  const theirs = fromUtilities(
    entry.kind === "style" ? [...entry.path, entry.selector] : entry.path
  );
  const standing = theirs && bareOf(theirs, target);
  if (!standing) {
    return false;
  }
  const named = (frames: string[]) =>
    new Set(
      frames
        .filter((one) => !one.startsWith("@"))
        .flatMap((one) => classesIn(one))
    );
  const own = named(standing);
  const step = named(bare);
  const mine = new Set([...step].filter((one) => !own.has(one)));
  const held = new Set([...own].filter((one) => !step.has(one)));
  const [gone] = held;
  return (
    mine.size === 1 &&
    held.size === 1 &&
    gone !== undefined &&
    target.classList.contains(gone) &&
    shapeOf(standing, held) === shapeOf(bare, mine)
  );
}

/**
 * What an element falls back to once the declaration that sets a longhand
 * on it is gone (3.2 d, extended), from its runner-up: another declaration
 * on it (its own name and value text); the parent's value where one on it
 * says `inherit`; where nothing on it sets the longhand, the browser's own
 * sheet's value for it, which for an inheriting longhand the sheet doesn't
 * set is the parent's. Each is set inline with `!important` to be read or
 * drawn: `inherit` and `revert` say the last two exactly.
 */
export type Fallback =
  | { declaration: readonly [string, string]; from: string; kind: "rule" }
  | { declaration: readonly [string, string]; kind: "inherited" }
  | { declaration: readonly [string, string]; kind: "default" };

/** `el`'s fallback for `longhand` from its runner-up `next` (null: none read). */
export function fallbackOf(
  el: Element,
  longhand: string,
  next: Link | undefined,
  inherits: boolean
): Fallback | null {
  if (!next) {
    return null;
  }
  const { setter, holder } = next;
  if (setter && holder === el) {
    const declared =
      setter.kind === "rule" ? setter.declaration.declared : setter.declared;
    const value =
      setter.kind === "rule" ? setter.declaration.value : setter.value;
    return {
      kind: "rule",
      from: shownSetter(setter),
      declaration: [declared === "all" ? longhand : declared, value],
    };
  }
  // A declaration on the element that hands it up (`inherit`) stays; with nothing there, what it computes is the browser's own sheet's where that sets it (`small { font-size: smaller }`), else its parent's.
  if (next.handed) {
    return { kind: "inherited", declaration: [longhand, "inherit"] };
  }
  if (setter || inherits) {
    return { kind: "inherited", declaration: [longhand, "revert"] };
  }
  return { kind: "default", declaration: [longhand, "revert"] };
}
