/**
 * Values as an element settles at them: a running transition of one is
 * sought to its end, every value read, and put back where it stood in the
 * same task, so nothing of it shows or fires. A pick lands while a hover's
 * colour eases in, and a drawing's glide eases a step in: what either reads
 * mid-way is a value of no state of the page. A keyframe's own value can't
 * stand for the end: a transition to `currentcolor` keeps a colour of no
 * element's (Chromium gives black).
 */

import { isA } from "@cawco/core/realm";

/** The running transitions of `longhands` on `el`. */
export const transitionsOf = (
  el: Element,
  longhands: ReadonlySet<string>
): Animation[] =>
  el
    .getAnimations()
    .filter(
      (one) =>
        isA(one, "CSSTransition") &&
        longhands.has(one.transitionProperty) &&
        one.playState === "running"
    );

/** `take`'s answer with each of `sought` at its end. */
export function atTheirEnd<T>(sought: readonly Animation[], take: () => T): T {
  if (sought.length === 0) {
    return take();
  }
  const was = sought.map((one) => one.currentTime);
  try {
    for (const one of sought) {
      one.currentTime = Number(one.effect?.getComputedTiming().endTime ?? 0);
    }
    return take();
  } finally {
    for (const [at, one] of sought.entries()) {
      one.currentTime = was[at] ?? null;
    }
  }
}
