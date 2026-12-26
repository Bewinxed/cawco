/** The person's hand on this page, told to the page holding it. */

import { mouseMoves } from "@cawco/core/mouse-moves";
import {
  PAGE_POINTED_MESSAGE,
  PAGE_TOUCHED_MESSAGE,
  PERSONS_INPUT,
  personsInput,
} from "@cawco/core/preview/routes";

/** How often the parent is told the person's hand is on the page, at most: its beat reads the last, to the second. Our call. */
const TOUCHED_EVERY_MS = 5000;
let touchedAt = Number.NEGATIVE_INFINITY;
/**
 * The person's hand is on this page, or an embed in it (embeds.ts), said to
 * the parent: the first at once, then one in {@link TOUCHED_EVERY_MS}. To any
 * parent and carrying nothing, as an embed's `cawco:embedded` is, because a
 * decision page never says an embed in it hello (host-origin.ts). Each parent
 * hears only its own frame: the dashboard's `heardInput`, a decision page's
 * overlay {@link embeds}.
 */
export function tellTouched(): void {
  const now = performance.now();
  if (window.parent !== window && now - touchedAt >= TOUCHED_EVERY_MS) {
    touchedAt = now;
    window.parent.postMessage({ type: PAGE_TOUCHED_MESSAGE }, "*");
  }
}
/** `view`'s page heard for the person's hand on it. */
export const hearTouches = (view: Window): void => {
  const touched = (event: Event) => {
    if (personsInput(event)) {
      tellTouched();
    }
  };
  for (const kind of PERSONS_INPUT) {
    view.addEventListener(kind, touched, { capture: true, passive: true });
  }
};

const pointed = mouseMoves(() => {
  if (window.parent !== window && !document.hasFocus()) {
    window.parent.postMessage({ type: PAGE_POINTED_MESSAGE }, "*");
  }
});
/**
 * `view`'s page heard for the person's mouse moving over it, told to the
 * parent while the focus is elsewhere: a dashboard's pane takes the keys by
 * it (dashboard lent-keys.ts), and hears no move of its frame's itself.
 */
export const hearMouse = (view: Window): void =>
  view.addEventListener("pointermove", pointed, {
    capture: true,
    passive: true,
  });
