/**
 * Where each item of a bar's glass stands (BarGlass): leading, middle,
 * trailing, or the only one, written on the item as `data-glass-at`, so its
 * corners follow (design.css `glass-at`). An item is the outermost
 * control or control group the glass holds: a BarItem (a BarSegments'
 * segment among them, its glass the list), a kit Button, Toggle or menu
 * trigger. What opens from the glass in
 * its markup (a card, a menu, a dialog) is no item of it. Only the items
 * drawn are counted: a wrapper's `hidden`, a breakpoint's `display: none`
 * and an item an `{#if}` took away all move the ends.
 *
 * The places are written as the glass mounts and as its markup changes, each
 * item taken for drawn until its size report says it is not (a box
 * `display: none` takes away reports no size); a report that moves an end (an
 * item a breakpoint hides or shows) is written in the next frame's callbacks.
 * Never in the delivery that brought it: a glass's only item takes the
 * glass's pad into its own box, so the mark resizes the glass and the item,
 * and on a glass mounted by what a delivery wrote (a phone's pane toggle)
 * both stood at a depth that frame had already delivered: held back, the
 * page reported "ResizeObserver loop completed with undelivered
 * notifications" on loading a conversation. Nothing is read off the page:
 * read as it mounted, `checkVisibility` laid the page out in the task that
 * mounted it (the design board's mount: 66ms at 1x, 573ms at 4x).
 */
import { deliveringNow, frameObserver } from "#lib/platform/frame-observer.js";

const PART =
  '[data-bar-item], button, a[href], [role="button"], [role="tablist"], [role="radiogroup"], [role="group"]';
const OPENED =
  '[data-kit-layer], [role="menu"], [role="listbox"], [role="dialog"], [data-popover]';

type GlassAt = "leading" | "middle" | "trailing" | "only";

/** The items of `glass`, in their order, each the outermost part between it and the glass, none inside what opens from it. */
function partsOf(glass: HTMLElement): HTMLElement[] {
  return [...glass.querySelectorAll<HTMLElement>(PART)].filter((el) => {
    for (let up = el.parentElement; up && up !== glass; up = up.parentElement) {
      if (up.matches(PART) || up.matches(OPENED)) {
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
  /** The items whose last report had no size: not drawn. */
  const away = new WeakSet<Element>();
  const place = () => {
    // Marked: its own marks stand, where the server's page stood its lone
    // child by the CSS (design.css `glass-row`).
    if (glass.dataset.placed === undefined) {
      glass.dataset.placed = "";
    }
    const drawn = parts.filter((el) => !away.has(el));
    for (const el of parts) {
      const index = drawn.indexOf(el);
      if (index < 0) {
        el.removeAttribute("data-glass-at");
        continue;
      }
      const at = placeOf(index, drawn.length);
      if (el.dataset.glassAt !== at) {
        el.dataset.glassAt = at;
      }
    }
  };
  const sizes = frameObserver(place, {
    read: (entries) => {
      for (const { target, borderBoxSize } of entries) {
        const [box] = borderBoxSize;
        if (box && (box.inlineSize > 0 || box.blockSize > 0)) {
          away.delete(target);
        } else {
          away.add(target);
        }
      }
    },
  });
  /** The glass's items as its markup holds them now, each observed. */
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
  // One put in or taken out moves the ends to its neighbours. In a frame
  // whose delivery has come, theirs are boxes it may have delivered.
  const changes = new MutationObserver(() => {
    collect();
    if (deliveringNow()) {
      sizes.request();
    } else {
      place();
    }
  });
  changes.observe(glass, { subtree: true, childList: true });
  collect();
  place();
  return () => {
    changes.disconnect();
    sizes.disconnect();
    glass.removeAttribute("data-placed");
    for (const el of parts) {
      el.removeAttribute("data-glass-at");
    }
  };
}
