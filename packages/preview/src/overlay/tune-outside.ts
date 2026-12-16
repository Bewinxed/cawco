/**
 * Where a value is computed as an element would compute it, with no node
 * put in the element. A node appended to it changes which of its children
 * is last, so a page with one `:last-child` or `:has()` rule restyles the
 * whole child before it, on the append and again on the removal: 45 to
 * 90 ms in WebKit for a rail's 1,400 elements, paid by every append. So
 * measure nodes stand in a closed shadow root of Tune's own (tune-cascade.ts
 * `outside`), which no page rule reaches and whose changes restyle nothing
 * else, in a box that has what the element hands its values: its custom
 * properties, its font, its colour, its zoom, and the size containers round
 * it.
 */

import { styleOf } from "@cawco/core/realm";
import { flatParent } from "./tune-cascade-read";

const BOX_STYLE =
  "position:absolute!important;inset-block-start:0!important;inset-inline-start:0!important;inline-size:0!important;block-size:0!important;overflow:hidden!important;visibility:hidden!important;pointer-events:none!important;contain:strict!important;transition:none!important;animation:none!important";

/** What an element hands a value besides its custom properties: what `em`, `ex`, `ch` and `lh` are of, what `currentcolor` and `light-dark()` give, and which side a logical name is. */
const HANDED = [
  "color",
  "color-scheme",
  "direction",
  "font-family",
  "font-feature-settings",
  "font-optical-sizing",
  "font-size",
  "font-size-adjust",
  "font-stretch",
  "font-style",
  "font-variation-settings",
  "font-weight",
  "line-height",
  "text-orientation",
  "writing-mode",
] as const;

/** A custom property a value reads, and whether the value says what stands for one not set. */
const READ = /var\(\s*(--[\w-]+)\s*(,?)/gu;
/** A length of a size container's (`2cqi`). */
const OF_CONTAINER = /\dcq(?:[whib]|min|max)\b/iu;
/** A `container-type` whose inline size is queried, and one whose block size is too. */
const SIZED = /size/u;
const SIZED_BOTH = /(?:^|\s)size/u;

/**
 * The custom properties `values` read, as `style` has them. The browser
 * says "" of one set to nothing (Tailwind's `--tw-ring-inset`) as of one
 * not set: it is taken as not set where a value says what stands for it
 * then, else as nothing.
 */
function customsIn(
  style: CSSStyleDeclaration,
  values: readonly string[]
): Map<string, string> {
  const spared = new Map<string, boolean>();
  for (const value of values) {
    for (const [, name = "", spare] of value.matchAll(READ)) {
      spared.set(name, Boolean(spare) || spared.get(name) === true);
    }
  }
  return new Map(
    [...spared].map(([name, spare]) => [
      name,
      style.getPropertyValue(name) || (spare ? "initial" : " "),
    ])
  );
}

/** An element's own box inside its padding, px. */
function contentBox(el: Element): { block: number; inline: number } {
  const style = styleOf(el);
  const px = (name: string) =>
    Number.parseFloat(style.getPropertyValue(name)) || 0;
  return {
    block: el.clientHeight - px("padding-top") - px("padding-bottom"),
    inline: el.clientWidth - px("padding-left") - px("padding-right"),
  };
}

/** The box as a size container as large as those round `el`: the nearest, and for heights the nearest that has one. */
function contain(box: HTMLElement, el: Element): void {
  const round: Element[] = [];
  for (let at = flatParent(el); at; at = flatParent(at)) {
    round.push(at);
  }
  const typed = (types: RegExp) =>
    round.find((at) => types.test(styleOf(at).containerType));
  const wide = typed(SIZED);
  const tall = typed(SIZED_BOTH);
  if (wide) {
    box.style.setProperty("width", `${contentBox(wide).inline}px`, "important");
    if (tall) {
      const { block } = contentBox(tall);
      box.style.setProperty("height", `${block}px`, "important");
    }
    box.style.setProperty("container-type", tall ? "size" : "inline-size");
  }
}

/** The zoom `el` is drawn at: its own and each one's it stands in, below the document's root, whose the box has too. */
function zoomOf(el: Element): number {
  let zoom = 1;
  const root = el.ownerDocument.documentElement;
  for (let at: Element | null = el; at && at !== root; at = flatParent(at)) {
    zoom *= Number.parseFloat(styleOf(at).getPropertyValue("zoom")) || 1;
  }
  return zoom;
}

/** A hidden box standing in `outside` in which `values` compute as they do on `el`: the measure nodes are appended to it, and it is removed once they are read. */
export function boxLike(
  el: Element,
  outside: ShadowRoot,
  values: readonly string[]
): HTMLElement {
  const box = el.ownerDocument.createElement("cawco-tune-measure");
  box.style.cssText = BOX_STYLE;
  const style = styleOf(el);
  for (const name of HANDED) {
    box.style.setProperty(name, style.getPropertyValue(name), "important");
  }
  const customs = customsIn(style, values);
  for (const [name, value] of customs) {
    box.style.setProperty(name, value);
  }
  const zoom = zoomOf(el);
  if (zoom !== 1) {
    box.style.setProperty("zoom", String(zoom));
  }
  if ([...values, ...customs.values()].some((one) => OF_CONTAINER.test(one))) {
    contain(box, el);
  }
  outside.append(box);
  return box;
}
