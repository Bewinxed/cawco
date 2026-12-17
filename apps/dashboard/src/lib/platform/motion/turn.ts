/**
 * A list turned from one view to another, each item one continuous move from
 * where it stood to where it lands (the owner's pin 46, 2026-12-17: "you are
 * instantly swapping to cards then animating, don't cheat"): the platform's
 * own view transition (with classes: Chromium 125, Firefox 144, Safari 18.2,
 * by MDN's compatibility data), which pictures the old view before the change and
 * carries every named part from its old box to its new one, place and size
 * together, the two pictures crossing as it goes. A slide made by hand
 * (motion/rows `reflow`) starts from the new view moved back to the old
 * place, so its first frame already shows what it is turning into.
 *
 * - `data-turn-item` marks an item, the same element in both views, and
 *   `data-turn="<part>"` its parts: what a part is in one view becomes what
 *   it is in the other (a row's mark its card's picture). The parts are
 *   styled by their names (design.css, `turn-<part>`).
 * - `data-turn-box` marks a box beside the list that moves whole as the
 *   list changes size. It is painted over the items, on a ground of its own,
 *   so one that travels past the list's edge goes under it.
 *
 * Only what the list's scroller shows, before or after, is named, so a list
 * of hundreds turns at the cost of a screen. The rest of the page is not
 * taken (the root has no name meanwhile) and stays live. With less motion the
 * view changes at once.
 */
import { flushSync } from "svelte";
import { motionOk } from "./curves.svelte";
import { handOver } from "./rows.svelte";

const numbers = new WeakMap<Element, number>();
let last = 0;
/** Counts the turns begun: a later one takes over an earlier one's names. */
let turns = 0;
/** An element's own number, the same for the page's life. */
const numberOf = (element: Element): number => {
  let own = numbers.get(element);
  if (own === undefined) {
    last += 1;
    own = last;
    numbers.set(element, own);
  }
  return own;
};

const nameAs = (element: HTMLElement, name: string, part: string) => {
  element.style.setProperty("view-transition-name", name);
  element.style.setProperty("view-transition-class", `turn turn-${part}`);
};

/**
 * Changes `list`'s view by `change`, inside `root`, which holds the list, its
 * scroller and the boxes beside it.
 */
export function turnList(
  root: HTMLElement,
  list: HTMLElement,
  scroller: HTMLElement,
  change: () => void
): void {
  // What slides its own rows here stands down: the transition carries them.
  const apply = () => {
    for (const box of [root, list]) {
      handOver(box);
    }
    flushSync(change);
  };
  if (!motionOk.current) {
    apply();
    return;
  }
  const items = () => [
    ...list.querySelectorAll<HTMLElement>("[data-turn-item]"),
  ];
  const inSight = () => {
    const { top, bottom } = scroller.getBoundingClientRect();
    return items().filter((item) => {
      const box = item.getBoundingClientRect();
      return box.bottom > top && box.top < bottom;
    });
  };
  const named = new Set<HTMLElement>();
  const taken = new Set<HTMLElement>(inSight());
  const name = () => {
    for (const item of taken) {
      for (const part of item.querySelectorAll<HTMLElement>("[data-turn]")) {
        const { turn } = part.dataset;
        if (turn) {
          nameAs(part, `turn-${numberOf(item)}-${turn}`, turn);
          named.add(part);
        }
      }
    }
    for (const box of root.querySelectorAll<HTMLElement>("[data-turn-box]")) {
      if (!box.contains(list)) {
        nameAs(box, `turn-box-${numberOf(box)}`, "box");
        named.add(box);
      }
    }
  };
  const page = document.documentElement;
  page.style.setProperty("view-transition-name", "none");
  turns += 1;
  const mine = turns;
  name();
  const turn = document.startViewTransition(() => {
    apply();
    for (const item of inSight()) {
      taken.add(item);
    }
    name();
  });
  const clear = () => {
    // A turn begun meanwhile holds the names now, its own and these.
    if (mine !== turns) {
      return;
    }
    page.style.removeProperty("view-transition-name");
    for (const part of named) {
      part.style.removeProperty("view-transition-name");
      part.style.removeProperty("view-transition-class");
    }
  };
  turn.finished.then(clear, clear);
}
