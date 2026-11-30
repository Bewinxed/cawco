/**
 * Where each item of a bar's glass stands (BarGlass): leading, middle,
 * trailing, or the only one, written on the item as `data-glass-at`, so its
 * corners follow (design.css `concentric-row`). An item is the outermost
 * control or control group the glass holds: a BarItem (a BarSegments'
 * segment among them, its glass the list), a kit Button, Toggle or menu
 * trigger. What hangs from the glass in
 * its markup (a card, a menu, a dialog) is no item of it. Only the items
 * drawn are counted: a wrapper's `hidden`, a breakpoint's `display: none`
 * and an item an `{#if}` took away all move the ends.
 *
 * Which items are drawn is read inside a ResizeObserver delivery
 * (frameObserver `inside`), on the layout the frame has just done, and the
 * places written there, in that frame's paint: at the glass's mount (each
 * item's first report), on any item's change of size (shown or hidden is
 * one), and, asked for, on every change of the glass's markup. Read as it
 * mounted, `checkVisibility` laid the page out in the task that mounted it
 * (the design board's mount: 66ms at 1x, 573ms at 4x).
 */
import { frameObserver } from "#lib/platform/frame-observer.js";

const PART =
  '[data-bar-item], button, a[href], [role="button"], [role="tablist"], [role="radiogroup"], [role="group"]';
const HUNG =
  '[data-hang], [role="menu"], [role="listbox"], [role="dialog"], [data-popover]';

type GlassAt = "leading" | "middle" | "trailing" | "only";

/** The items of `glass`, in their order, each the outermost part between it and the glass, none inside what hangs from it. */
function partsOf(glass: HTMLElement): HTMLElement[] {
  return [...glass.querySelectorAll<HTMLElement>(PART)].filter((el) => {
    for (let up = el.parentElement; up && up !== glass; up = up.parentElement) {
      if (up.matches(PART) || up.matches(HUNG)) {
        return false;
      }
    }
    return true;
  });
}

/** Each drawn item's place among `count`. */
function placeOf(index: number, count: number): GlassAt {
  if (count === 1) {
    return "only";
  }
  if (index === 0) {
    return "leading";
  }
  return index === count - 1 ? "trailing" : "middle";
}

/** Marks every item of `glass` with its place, and again on each change; the returned function stops it. */
export function placeItems(glass: HTMLElement): () => void {
  let parts: HTMLElement[] = [];
  const sizes = frameObserver(null, {
    inside: () => {
      const drawn = parts.filter((el) => el.checkVisibility());
      const places = parts.map((el): [HTMLElement, GlassAt | null] => [
        el,
        drawn.includes(el) ? placeOf(drawn.indexOf(el), drawn.length) : null,
      ]);
      return () => {
        for (const [el, at] of places) {
          if (at === null) {
            el.removeAttribute("data-glass-at");
          } else if (el.dataset.glassAt !== at) {
            el.dataset.glassAt = at;
          }
        }
      };
    },
  });
  /** The glass's items as its markup holds them now, each observed: an item put in reports in the next delivery. */
  const collect = () => {
    const now = partsOf(glass);
    for (const gone of parts.filter((el) => !now.includes(el))) {
      sizes.unobserve(gone);
      gone.removeAttribute("data-glass-at");
    }
    for (const added of now.filter((el) => !parts.includes(el))) {
      sizes.observe(added);
    }
    parts = now;
  };
  // A change of markup that resizes no item (one taken out, the ends moving
  // to its neighbours) is read in the delivery all the same.
  const changes = new MutationObserver(() => {
    collect();
    if (!sizes.readInFrame()) {
      sizes.readNext();
    }
  });
  changes.observe(glass, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["hidden", "class", "style"],
  });
  sizes.observe(glass);
  collect();
  return () => {
    changes.disconnect();
    sizes.disconnect();
    for (const el of parts) {
      el.removeAttribute("data-glass-at");
    }
  };
}
