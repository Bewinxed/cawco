import { track } from "#lib/platform/track.js";

/**
 * How long after a question or a pick comes up a press on it is still the
 * last one's second tap. Ours: a system's double tap is 300 to 500 ms, and
 * no one reads a question in less.
 */
const SECOND_TAP_MS = 400;

/**
 * A press that lands as a card's question comes up was aimed at what stood
 * there before: the second tap of a double tap on the last one's option, or
 * a tap on the page as the card rose under it. It answers nothing. A key's
 * own click has no `detail` and is always meant: 1, 2, Enter.
 *
 * `up`: it is up, on screen, its controls taking presses. `which`: what it
 * asks now, each asked anew. Hands back the card's own click, captured. Call
 * it in the card's script.
 */
export function straySecondTap(
  up: () => boolean,
  which: () => unknown
): (event: MouseEvent) => void {
  let cameUpAt = 0;
  // Each compared by what it says: a list read again hands the same card anew.
  const isUp = $derived(up());
  const asked = $derived(which());
  $effect(() => {
    track(asked);
    if (isUp) {
      cameUpAt = performance.now();
    }
  });
  return (event) => {
    // Walking the run answers nothing, and is pressed as fast as he reads.
    const walks =
      event.target instanceof Element && event.target.closest("[data-walks]");
    if (
      !walks &&
      event.detail > 0 &&
      performance.now() - cameUpAt < SECOND_TAP_MS
    ) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
}
