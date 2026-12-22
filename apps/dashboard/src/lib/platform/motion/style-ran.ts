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

/** The last asking of each set of classes on an element, by the classes ({@link plays}). */
const playing = new WeakMap<Element, Map<string, symbol>>();

/**
 * `classes` stand on `element` for as long as what the stylesheet runs on
 * them does (`animate-fade-in`), then go. Asked for again while they run,
 * they start over, and the last asking takes them off.
 */
export async function plays(element: Element, classes: string): Promise<void> {
  const names = classes.split(" ");
  const asked = playing.get(element) ?? new Map<string, symbol>();
  playing.set(element, asked);
  if (asked.has(classes)) {
    element.classList.remove(...names);
    // Its style taken without them, they are new to it.
    getComputedStyle(element).getPropertyValue("animation-name");
  }
  const mine = Symbol(classes);
  asked.set(classes, mine);
  element.classList.add(...names);
  await styleRan(element);
  if (asked.get(classes) === mine) {
    asked.delete(classes);
    element.classList.remove(...names);
  }
}
