/**
 * A touch that a second finger joins is never a tap. A pinch or a
 * two-finger tap that lifts over a row, a link or a button activates
 * nothing, anywhere in the app.
 *
 * WebKit on iOS taps on the lift of a touch whose pinch nothing took.
 * Where the page may zoom, its pinch takes the pair and the tap fails;
 * where it may not, the tap goes out on the lift and clicks whatever the
 * fingers were over. A fleet row an archive swipe stands on is
 * `touch-action: pan-y` (design.css, `.session-row-item`
 * `data-archivable:touch-pan-y`), which refuses the pinch, so a pinch on
 * it opened the conversation; the deck's two-finger swipe refuses Safari
 * the second finger's `touchstart` the same way. Chromium sends no click
 * for a pair, so the rule is held here once for every engine and every
 * surface that refuses the pinch, rather than by each of them.
 *
 * Read on the document, ahead of every handler: a touch that ever had two
 * fingers down marks the gesture, and the first click that follows it is
 * stopped before anything under it hears it. The next finger to land
 * alone starts a new gesture and clears the mark. A key's click (`detail`
 * 0, as `element.click()` is too) and a mouse's or a pen's are never a
 * pair's, and pass.
 */

/** The gesture since the last finger landed alone had two fingers down at once. */
let paired = false;

/** A finger landed: alone, it starts a gesture; beside another, it marks it. */
export function heardTouch(event: TouchEvent): void {
  paired = event.touches.length > 1;
}

/** A click: the one a paired gesture lifts into is stopped, and the gesture with it. */
export function heardClick(event: MouseEvent): void {
  if (!paired || event.detail === 0) {
    return;
  }
  if (
    event instanceof PointerEvent &&
    event.pointerType !== "touch" &&
    event.pointerType !== ""
  ) {
    return;
  }
  paired = false;
  event.preventDefault();
  event.stopImmediatePropagation();
}
