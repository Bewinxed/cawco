/** A length already in px, or none. */
const PX = /^-?(?:\d+\.?\d*|\.\d+)(?:px)?$/u;
/** Lengths worked out so far, by their text: one written in px, rem and math alone comes out the same each time. */
const worked = new Map<string, number>();
/** Units a text's length may move by after it was worked out. */
const MOVES = /[\d.](?:[sld]?v(?:w|h|b|i|min|max)|cq\w+|%)|env\(/u;

/**
 * Length custom property `name` of `node`, px. The browser gives a
 * registered one (`@property`) in px; in a shadow root none is registered
 * (a decision page's cards, decisions/host/house-root.svelte.ts), and its
 * text comes as it is written, each `var()` in it filled in: that text is
 * worked out on a box of its own.
 *
 * @browser
 */
export function lengthOf(node: Element, name: string): number {
  return pxOf(getComputedStyle(node).getPropertyValue(name).trim());
}

/** Length text `text`, no `var()` left in it, in px ({@link lengthOf}); 0 for none. */
export function pxOf(text: string): number {
  if (text === "" || PX.test(text)) {
    return Number.parseFloat(text) || 0;
  }
  const had = worked.get(text);
  if (had !== undefined) {
    return had;
  }
  const box = document.createElement("div");
  box.style.cssText = `all: initial; position: fixed; visibility: hidden; inline-size: ${text}`;
  document.documentElement.append(box);
  const px = Number.parseFloat(getComputedStyle(box).width) || 0;
  box.remove();
  if (!MOVES.test(text)) {
    worked.set(text, px);
  }
  return px;
}
