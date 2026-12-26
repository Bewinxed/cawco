/**
 * Whether the person's hand moves a mouse, told apart from a pointer that
 * only rests: the dashboard's pane over its own page and the preview overlay
 * in the page's frame (whose moves the dashboard never hears) read it alike.
 */

/** How far a mouse goes before it has moved, px: past what a brushed one jumps. Our call. */
const MOVED_PX = 16;
/** A mouse still this long has come to rest: its next move is measured afresh, ms. Our call. */
const REST_MS = 500;

/**
 * A `pointermove` listener that tells `moved` each {@link MOVED_PX} a mouse
 * goes with no button down, there and back counted out. Measured by the
 * hand's own movement, which a page that scrolls or a panel that opens under
 * a resting mouse has none of; the first move after a rest only starts it,
 * since a browser may count that one from wherever its frame last had the
 * mouse. A finger and a pen are never told.
 */
export function mouseMoves(moved: () => void): (event: PointerEvent) => void {
  let gone = { x: 0, y: 0 };
  let last = Number.NEGATIVE_INFINITY;
  return (event) => {
    const { buttons, isTrusted, movementX, movementY, pointerType } = event;
    if (!isTrusted || pointerType !== "mouse" || buttons !== 0) {
      last = Number.NEGATIVE_INFINITY;
      return;
    }
    if (movementX === 0 && movementY === 0) {
      return;
    }
    const rested = event.timeStamp - last > REST_MS;
    last = event.timeStamp;
    gone = rested
      ? { x: 0, y: 0 }
      : { x: gone.x + movementX, y: gone.y + movementY };
    if (Math.hypot(gone.x, gone.y) >= MOVED_PX) {
      gone = { x: 0, y: 0 };
      moved();
    }
  };
}
