/**
 * A declaration as the longhands it sets, on the page: by their physical
 * names, each with its share of the value, and what a style's text gives
 * one of them. The browser splits a shorthand itself, but one with a
 * `var()` in it, whose longhands it names with no value.
 */

import { topLevel } from "@cawco/core/css-compare";
import type { Flow } from "@cawco/core/flow";
import { isLonghand, physicalOf, writtenName } from "./tune-cascade-names";

const longhandsKept = new Map<string, string[]>();
/** The physical longhands a declaration sets in `flow`: itself, its side, or each one a shorthand covers. */
export function longhandsOfName(
  name: string,
  value: string,
  flow: Flow
): string[] {
  const key = `${flow}\u0000${name}\u0000${value}`;
  let found = longhandsKept.get(key);
  if (!found) {
    const { style } = document.createElement("div");
    style.setProperty(name, value);
    found = [
      ...new Set([...style].map((item) => physicalOf(item, flow) ?? item)),
    ].filter(isLonghand);
    longhandsKept.set(key, found);
  }
  return found;
}

/** The shorthands whose longhands each take a value of one kind, by place (`padding: 1px 2px` is top and bottom 1px): one with a `var()` the browser leaves unsplit is split by those places. */
const BOX_SHORTHANDS = new Set([
  "border-color",
  "border-radius",
  "border-style",
  "border-width",
  "gap",
  "inset",
  "margin",
  "margin-block",
  "margin-inline",
  "padding",
  "padding-block",
  "padding-inline",
  "border-block-color",
  "border-block-width",
  "border-inline-color",
  "border-inline-width",
]);

/**
 * A declaration's longhands as the page's own CSSOM names them, each with
 * its value: a box's `var()` by its place, as CSS gives them (the second to
 * the right side, else the first's). Null where they can't be said apart (a
 * `var()` in a shorthand that isn't a box's, a radius's `/`), or it sets
 * none.
 */
function itemsIn(name: string, value: string): [string, string][] | null {
  const { style } = document.createElement("div");
  style.setProperty(name, value);
  const items = [...style];
  if (items.length === 0) {
    return null;
  }
  const said = items.map((item): [string, string] => [
    item,
    style.getPropertyValue(item),
  ]);
  if (said.every(([, text]) => text)) {
    return said;
  }
  const parts = topLevel(value, " ");
  if (!BOX_SHORTHANDS.has(name) || parts.includes("/") || parts.length > 4) {
    return null;
  }
  const [first = "", second = first, third = first, fourth = second] = parts;
  const placed =
    items.length === 4 ? [first, second, third, fourth] : [first, second];
  return items.map((item, at) => [item, placed[at] ?? first]);
}

/** {@link itemsIn} by their physical names in `flow`, those Tune reads. */
const longhandValues = (
  name: string,
  value: string,
  flow: Flow
): [string, string][] | null =>
  itemsIn(name, value)?.flatMap(([item, said]): [string, string][] => {
    const longhand = physicalOf(item, flow) ?? item;
    return isLonghand(longhand) ? [[longhand, said]] : [];
  }) ?? null;

/** A step's declarations as they are drawn where the write leaves `left` as it stands: one that sets none of them whole, one that sets only those gone, one that sets some of them split into the rest; null where one can't be split. */
export function declarationsLeaving(
  declarations: readonly [string, string][],
  left: ReadonlySet<string>,
  flow: Flow
): [string, string][] | null {
  const out: [string, string][] = [];
  for (const [name, value] of declarations) {
    const longhands = longhandsOfName(name, value, flow);
    const kept = longhands.filter((longhand) => !left.has(longhand));
    if (kept.length === longhands.length) {
      out.push([name, value]);
    } else if (kept.length > 0) {
      const split = longhandValues(name, value, flow);
      if (!split) {
        return null;
      }
      out.push(...split.filter(([longhand]) => !left.has(longhand)));
    }
  }
  return out;
}

/** The parts of a shorthand whose longhands can't be told apart (`font: var(--size)/1.5 Inter`). */
const partsOf = (value: string): string[] =>
  topLevel(value, " ").flatMap((part) => [part, ...part.split("/")]);

/** Whether `style`'s own text gives longhand `item` the value `said`: in its own declaration, or as its share of the shorthand that sets it; where its share can't be told, as one of the shorthand's parts. */
function givesItem(
  style: CSSStyleDeclaration,
  item: string,
  said: string
): boolean {
  const own = style.getPropertyValue(item);
  const name = own ? item : writtenName(style, item);
  if (name === item) {
    return own === said;
  }
  const text = style.getPropertyValue(name);
  const items = itemsIn(name, text);
  return items
    ? items.some(([one, value]) => one === item && value === said)
    : partsOf(text).includes(said);
}

/** Whether `style` declares `value` for `name`, whatever else its declaration of it sets: a step goes into one part of a shorthand, whose other parts another change of the keep may write or take away. Never a value the browser can't read. */
export function declares(
  style: CSSStyleDeclaration,
  name: string,
  value: string
): boolean {
  const { style: scratch } = document.createElement("div");
  scratch.setProperty(name, value);
  const text = scratch.getPropertyValue(name);
  return (
    text !== "" &&
    (style.getPropertyValue(name) === text ||
      (itemsIn(name, value)?.every(([item, said]) =>
        givesItem(style, item, said)
      ) ??
        false))
  );
}
