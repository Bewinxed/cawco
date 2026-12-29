/**
 * An element's inline style in two layers (Tune plan v3 §3.5a): what the
 * page declares on it, and what Tune lays over that with `!important` (a
 * drawing, a declaration tried for a read). The page's is kept whole, as the
 * text it was and each write since, and never a name at a time: declarations
 * write over one another under many names (`font` resets
 * `font-variant-numeric`, `margin` covers `margin-left`, a part set apart
 * leaves the rest of a `var()` shorthand with no text the style says), so
 * what one replaced can't be told by its own name. Every change of what is
 * laid starts from the page's own, and with nothing laid the element has
 * that back.
 */

import { FLOWS } from "@cawco/core/flow";
import { styleOf } from "@cawco/core/realm";
import { logicalNamesOf, shorthandsOf } from "./tune-cascade-names";

/** What a style declares under a name: no value where it has none there. */
interface Said {
  name: string;
  priority: string;
  value: string;
}

/** What stands on an element. */
interface Laid {
  /** Whether the page gave it a `style` attribute. */
  attributed: boolean;
  /** Whether the page has written over what is laid since it was. */
  broken: boolean;
  /** What Tune lays over the page's, in its order. */
  over: ReadonlyMap<string, string>;
  /** What the page's own style read as Tune first laid something. */
  page: string;
  /** What the page has written since then, in its order. */
  since: Said[];
  /** The style as it stood when last looked at: what tells a write of the page's. */
  text: string;
}

const laid = new WeakMap<Element, Laid>();

/** An element's inline style, where it has one. */
export const inlineOf = (el: Element): CSSStyleDeclaration | undefined =>
  (el as HTMLElement).style as CSSStyleDeclaration | undefined;

/** Whether a declaration named `name` sets `longhand`: itself, a shorthand of it, or a logical name that is it in some flow (or that name's shorthand). */
const setsLonghand = (name: string, longhand: string): boolean =>
  name === longhand ||
  shorthandsOf(longhand).includes(name) ||
  FLOWS.some((flow) =>
    logicalNamesOf(longhand, flow).some(
      (one) => one === name || shorthandsOf(one).includes(name)
    )
  );

/** Each declaration's name with every longhand it writes, as the browser expands it (`font` resets `font-variant-numeric`, which it can't name), asked once. */
const partsKept = new Map<string, ReadonlySet<string>>();
const partsOf = (name: string): ReadonlySet<string> => {
  let parts = partsKept.get(name);
  if (!parts) {
    const { style } = document.createElement("div");
    style.setProperty(name, "initial");
    parts = new Set([name, ...style]);
    partsKept.set(name, parts);
  }
  return parts;
};

/** Whether a declaration named `name` writes `longhand`, by its own name, as a shorthand that covers it, or by a logical name of it. */
export const writes = (name: string, longhand: string): boolean =>
  setsLonghand(name, longhand) || partsOf(name).has(longhand);

/** A name of an engine's own, as its script name says it. */
const PREFIXED = /^(?:webkit|moz)-/u;
let shorthandsKept: readonly string[] | undefined;
/** Every shorthand the browser has, widest first, asked once. */
const shorthands = (): readonly string[] => {
  if (!shorthandsKept) {
    const { style } = document.createElement("div");
    // Chromium has them on the block itself, WebKit and Firefox on what it is made from.
    const keys = [
      ...Object.keys(style),
      ...Object.getOwnPropertyNames(Object.getPrototypeOf(style)),
    ];
    const names = new Set(
      keys.map((key) => {
        const dashed = key.replace(/[A-Z]/gu, (one) => `-${one.toLowerCase()}`);
        return PREFIXED.test(dashed) ? `-${dashed}` : dashed;
      })
    );
    shorthandsKept = [...names]
      .filter((name) => partsOf(name).size > 2)
      .sort((a, b) => partsOf(b).size - partsOf(a).size);
  }
  return shorthandsKept;
};

/**
 * What `style` declares for one item of its list. A part of a `var()`
 * shorthand reads as nothing by its own name: it is said under the
 * shorthand while that stands whole, and by no text at all once another
 * part is set apart.
 */
const saidOf = (style: CSSStyleDeclaration, item: string): Said => {
  const priority = style.getPropertyPriority(item);
  const value = style.getPropertyValue(item);
  if (value !== "") {
    return { name: item, priority, value };
  }
  if (item.startsWith("--")) {
    // Declared empty: a space is what sets it so again.
    return { name: item, priority, value: " " };
  }
  const name =
    shorthands().find(
      (one) => partsOf(one).has(item) && style.getPropertyValue(one) !== ""
    ) ?? item;
  return { name, priority, value: style.getPropertyValue(name) };
};

/** What `style` declares, by each item of its list. */
const saidIn = (style: CSSStyleDeclaration): Map<string, Said> =>
  new Map([...style].map((item) => [item, saidOf(style, item)]));

/** A block of `el`'s document that stands nowhere, to declare in: values read there as they do on the element. */
const blockFor = (el: Element): CSSStyleDeclaration =>
  el.ownerDocument.createElementNS("http://www.w3.org/1999/xhtml", "div").style;

/** Declares on `style` what the page does, all else gone from it. */
const givePage = (style: CSSStyleDeclaration, { page, since }: Laid) => {
  style.cssText = page;
  for (const { name, priority, value } of since) {
    style.setProperty(name, value, priority);
  }
};

/** Keeps a write of the page's, in place of those it covers whole. */
const keepWrite = (on: Laid, write: Said): void => {
  const parts = partsOf(write.name);
  on.since = [
    ...on.since.filter((one) =>
      [...partsOf(one.name)].some((part) => !parts.has(part))
    ),
    write,
  ];
};

/** What stands on `el`, nothing laid on it yet. */
const bare = (el: Element, style: CSSStyleDeclaration): Laid => {
  const on: Laid = {
    attributed: el.hasAttribute("style"),
    broken: false,
    over: new Map(),
    page: el.getAttribute("style") ?? "",
    since: [],
    text: style.cssText,
  };
  if (style.length === 0) {
    on.page = "";
    return on;
  }
  // The attribute says as it was written what the style may have no text for (a `var()` shorthand, then a part of it); a policy may have kept it from the style.
  const block = blockFor(el);
  block.cssText = on.page;
  if (block.cssText !== on.text) {
    on.page = on.text;
    block.cssText = on.text;
  }
  const kept = new Set(block);
  for (const item of style) {
    if (!kept.has(item)) {
      // No text says it any more: what it comes to is kept.
      keepWrite(on, {
        name: item,
        priority: style.getPropertyPriority(item),
        value: styleOf(el).getPropertyValue(item),
      });
    }
  }
  return on;
};

/** Whether an item is declared as it was: one that is a part of a `var()` shorthand and has no text now is that shorthand's still. */
const sameSaid = (
  item: string,
  was: Said | undefined,
  is: Said | undefined
): boolean => {
  if (!(was && is)) {
    return was === is;
  }
  if (was.priority !== is.priority) {
    return false;
  }
  return is.value === ""
    ? was.value === "" || was.name !== item
    : was.name === is.name && was.value === is.value;
};

/** Takes in what the page has written on `el`'s style since it was last looked at, over what is laid or beside it. */
const takeIn = (el: Element, style: CSSStyleDeclaration, on: Laid): void => {
  if (style.cssText === on.text) {
    return;
  }
  const page = blockFor(el);
  givePage(page, on);
  const ours = blockFor(el);
  for (const [name, value] of on.over) {
    ours.setProperty(name, value, "important");
  }
  const stands = saidIn(style);
  const ofOurs = saidIn(ours);
  const stood = new Map([...saidIn(page), ...ofOurs]);
  for (const item of new Set([...stands.keys(), ...stood.keys()])) {
    const was = stood.get(item);
    const is = stands.get(item);
    if (sameSaid(item, was, is)) {
      continue;
    }
    if (
      ofOurs.has(item) ||
      (is?.priority &&
        [...on.over.keys()].some((one) => setsLonghand(one, item)))
    ) {
      on.broken = true;
    }
    keepWrite(on, {
      name: is?.name ?? item,
      priority: is?.priority ?? "",
      value:
        is?.value === ""
          ? styleOf(el).getPropertyValue(item)
          : (is?.value ?? ""),
    });
  }
  on.attributed = el.hasAttribute("style");
  on.text = style.cssText;
};

/** What Tune lays on `el` now, by name: undefined where it lays nothing. */
export const laidOn = (el: Element): ReadonlyMap<string, string> | undefined =>
  laid.get(el)?.over;

/**
 * Lays `over` on `el`, inline and important, in place of all Tune laid there
 * before: what goes or changes gives the page's own back first.
 */
export const lay = (el: Element, over: ReadonlyMap<string, string>): void => {
  const style = inlineOf(el);
  if (!style) {
    return;
  }
  const on = laid.get(el) ?? bare(el, style);
  laid.set(el, on);
  takeIn(el, style, on);
  if (
    on.broken ||
    [...on.over].some(([name, value]) => over.get(name) !== value)
  ) {
    givePage(style, on);
  }
  for (const [name, value] of over) {
    style.setProperty(name, value, "important");
  }
  on.broken = false;
  on.over = over;
  on.text = style.cssText;
};

/** Takes all Tune laid off `el`: its style is the page's own again. */
export const letGo = (el: Element): void => {
  const on = laid.get(el);
  if (!on) {
    return;
  }
  lay(el, new Map());
  laid.delete(el);
  // Read before it goes: until then Chromium and WebKit have none to take away, and make an empty one of the style when next asked.
  if (!on.attributed && el.getAttribute("style") === "") {
    el.removeAttribute("style");
  }
};

/** Whether the page has written over what is laid on `el`. */
export const writtenOver = (el: Element): boolean => {
  const style = inlineOf(el);
  const on = laid.get(el);
  if (!(style && on)) {
    return false;
  }
  takeIn(el, style, on);
  return on.broken;
};

/** `el`'s inline style as the page declares it: its own where nothing is laid on it. */
export const pageStyleOf = (el: Element): CSSStyleDeclaration | undefined => {
  const style = inlineOf(el);
  const on = laid.get(el);
  if (!(style && on)) {
    return style;
  }
  takeIn(el, style, on);
  const page = blockFor(el);
  givePage(page, on);
  return page;
};
