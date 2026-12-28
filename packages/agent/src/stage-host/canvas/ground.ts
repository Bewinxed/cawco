/**
 * A drawing's ground: the colour it stands on as drawn, which the stage's
 * page paints round it (the room under the panel's head, the gutter, the
 * scroll edge effect's fade), so no band of another colour frames it.
 */
import { childElements } from "@cawco/core/realm";

/** A legacy comma colour's alpha: `rgba(0, 0, 0, 0)`. */
const LEGACY_ALPHA = /^(?:rgba|hsla)\((?:[^,]+,){3}\s*([\d.]+)\s*\)$/u;

/** How opaque a computed colour is: 0 see-through, 1 opaque. */
export function alphaOf(color: string): number {
  if (color === "transparent") {
    return 0;
  }
  const slash = color.lastIndexOf("/");
  if (slash >= 0) {
    return Number.parseFloat(color.slice(slash + 1));
  }
  return Number.parseFloat(color.match(LEGACY_ALPHA)?.[1] ?? "1");
}

/** Whether a computed colour is see-through. */
export const seeThrough = (color: string): boolean => alphaOf(color) === 0;

/** `el`'s background colour as computed in its scheme; null when it paints none. */
export function paintedBy(el: Element): string | null {
  const view = el.ownerDocument.defaultView;
  const color = view?.getComputedStyle(el).backgroundColor ?? "";
  return color && !seeThrough(color) ? color : null;
}

/** Elements that draw nothing a ground could come from. */
const UNDRAWN = new Set([
  "SCRIPT",
  "STYLE",
  "LINK",
  "META",
  "TEMPLATE",
  "NOSCRIPT",
]);

/**
 * A page's ground as drawn in its scheme: its root's background, else its
 * body's, else that of its outermost element painting one that spans the
 * body's width (an app's full-bleed wrapper; a card standing in the page is
 * no ground). Null when the page paints none: it stands on whatever is
 * behind it.
 */
export function groundOfPage(doc: Document): string | null {
  const { body, documentElement: root } = doc;
  const own = paintedBy(root) ?? (body ? paintedBy(body) : null);
  if (own || !body) {
    return own;
  }
  // Within a px: clientWidth is rounded, a box's width is not.
  const across = body.clientWidth;
  let level = [...childElements(body)];
  // Breadth first, so the outermost wrapper speaks before what it holds.
  while (level.length > 0) {
    const next: Element[] = [];
    for (const el of level) {
      if (UNDRAWN.has(el.nodeName)) {
        continue;
      }
      const spans = el.getBoundingClientRect().width >= across - 1;
      const painted = spans ? paintedBy(el) : null;
      if (painted) {
        return painted;
      }
      if (spans) {
        next.push(...childElements(el));
      }
    }
    level = next;
  }
  return null;
}
