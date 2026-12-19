/**
 * Values as an element settles at them. A pick lands while a hover's colour
 * or a press's tint eases, and a drawing's glide eases a step in: what
 * either reads mid-way is a value of no state of the page. A pick's read
 * waits until the chain's transitions and animations that end have ended
 * ({@link untilAtRest}). A value read while a drawing glides is sought to
 * its transition's end, read, and put back where it stood in the same task,
 * so nothing of it shows or fires ({@link atTheirEnd}). A keyframe's own
 * value can't stand for the end: a transition to `currentcolor` keeps a
 * colour of no element's (Chromium gives black).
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

/** Whether an animation is running toward an end: one that repeats forever, or stands paused, never gets there. */
const ending = (one: Animation): boolean =>
  one.playState === "running" &&
  Number.isFinite(
    Number(one.effect?.getComputedTiming().endTime ?? Number.POSITIVE_INFINITY)
  );

const ignore = (): void => undefined;

/**
 * Until every running transition and animation of `els` that has an end
 * has ended, each awaited by its own `finished`, however long: a pick reads
 * the element at rest, and one in the middle of a transition computes a
 * value of no state of the page, which WebKit restyles for Tune's marks at
 * many times its cost (a re-picked rail row while its press tint eases, 7
 * to 24 ms where its median is 0.45). One that repeats forever never ends
 * and isn't waited on: what it animates, a part reads as held by it (tune.ts
 * `blindOf`). Each time the chain is asked, `settled` has paid what is due
 * first: asking reads its style, and a transition's end leaves the page's
 * restyle due (a rail row's tint ending made the ask 15 ms in WebKit with
 * 400 rows more). The caller goes on in the task of the last ask. False
 * once `live` says no.
 */
export async function untilAtRest(
  els: readonly Element[],
  live: () => boolean,
  settled: () => Promise<void>
): Promise<boolean> {
  for (;;) {
    await settled();
    if (!live()) {
      return false;
    }
    const easing = els.flatMap((el) => el.getAnimations()).filter(ending);
    if (easing.length === 0) {
      return true;
    }
    // A transition the page replaces rejects its `finished`: the next turn finds the one that replaced it.
    await Promise.all(easing.map((one) => one.finished.then(ignore, ignore)));
  }
}
