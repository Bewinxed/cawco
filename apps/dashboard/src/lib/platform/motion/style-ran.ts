/**
 * The end of what a stylesheet started: resolves once every transition and
 * keyframe animation the last write set going on `element` has run or been
 * cut short, and in the next frame where the write set none going. Called
 * once the write is on the page (`tick()`).
 *
 * Read off the runs, never off `animationend`: an element that is not
 * drawn, or leaves the page part way, never says it, and what waited on it
 * waited for good. They are asked for in the next frame's callbacks, since
 * the ask brings the page's style up to date, which that frame does anyway.
 * A loop has no end and is not waited on.
 */
export async function styleRan(element: Element): Promise<void> {
  await new Promise(requestAnimationFrame);
  await Promise.allSettled(
    element
      .getAnimations()
      .filter((run) =>
        Number.isFinite(Number(run.effect?.getComputedTiming().endTime))
      )
      .map((run) => run.finished)
  );
}
