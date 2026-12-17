/**
 * The scrollers a finger lands on inside something it can drag, and whether
 * each has room the way it goes: what the tab swipe (gesture.svelte.ts) and
 * drag-to-dismiss (drag.svelte.ts) leave a touch to.
 */

type Axis = "x" | "y";

/**
 * What between `target` and `fence` scrolls along `axis`, asked when the
 * finger lands. Content longer than its box is true of anything merely
 * clipping its overflow, including the transcript column, so the computed
 * style is what separates "this scrolls" from "this is cut off".
 */
export function scrollersUnder(
  target: Element,
  fence: HTMLElement,
  axis: Axis
): HTMLElement[] {
  const found: HTMLElement[] = [];
  let node = target instanceof HTMLElement ? target : target.parentElement;
  while (node && node !== fence) {
    const { overflowX, overflowY } = getComputedStyle(node);
    const overflow = axis === "x" ? overflowX : overflowY;
    const past =
      axis === "x"
        ? node.scrollWidth - node.clientWidth
        : node.scrollHeight - node.clientHeight;
    if ((overflow === "auto" || overflow === "scroll") && past > 4) {
      found.push(node);
    }
    node = node.parentElement;
  }
  return found;
}

/** Whether a scroller has room left the way the finger is going along `axis`: `travel` above 0 is right, or down. */
export function roomToward(
  el: HTMLElement,
  axis: Axis,
  travel: number
): boolean {
  const at = axis === "x" ? el.scrollLeft : el.scrollTop;
  const end =
    axis === "x"
      ? el.scrollWidth - el.clientWidth
      : el.scrollHeight - el.clientHeight;
  return travel > 0 ? at > 0.5 : at < end - 0.5;
}
