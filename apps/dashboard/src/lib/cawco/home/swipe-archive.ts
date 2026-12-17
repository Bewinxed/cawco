/**
 * A finger drawing a row to the left takes it off the list: the row follows
 * the finger, uncovering "Archive" behind it (`--swipe`, the distance), and a
 * release past a third of the row commits; short of it, the row slides back.
 * Only a finger: a pointer has the Archive button and the menu.
 *
 * The finger's first few pixels decide whose drag it is, once. Mostly up or
 * down, it is the list's scroll, and the row lets it go. Mostly sideways, it
 * is the row's for the rest of the touch: each move's default is prevented,
 * so the list under it cannot start scrolling on the drag's vertical drift
 * and cancel the swipe halfway (WebKit on iOS scrolls a `pan-y` box by any
 * vertical travel, and cancels the touch's pointer as it does). That is why
 * it reads touch events, not pointer events: only a `touchmove` that is not
 * passive can keep the scroll from starting, and WebKit honours it only
 * where a listener stood before the finger landed, so it is added with the
 * row and never at the touch's start. The host keeps `touch-action: pan-y`,
 * so a sideways drag is never the browser's own pan, and the long-press that
 * opens the menu is left alone.
 *
 * A sheet that leaves under a sideways drag leaves a touch on the row alone:
 * the row says so as vaul's drawers read it (`data-vaul-no-drag`, honoured by
 * motion/drag.svelte.ts too), so the two never take one drag between them.
 * `onswiping` hears the swipe start and end, so the host draws what the
 * finger uncovers only while there is a swipe to uncover it.
 */
import type { Attachment } from "svelte/attachments";

/** How far a finger moves before its drag is read as a swipe or a scroll. */
const SLOP = 6;

export function swipeToArchive(
  onarchive: () => void,
  onswiping: (swiping: boolean) => void
): Attachment<HTMLElement> {
  return (node) => {
    /** The touch being read, by its identifier; null while none is. */
    let finger: number | null = null;
    let x0 = 0;
    let y0 = 0;
    /** Its axis, once decided: the row's swipe, or the list's scroll. */
    let owner: "row" | "list" | null = null;
    let dx = 0;

    const tracked = (list: TouchList) => {
      for (const touch of list) {
        if (touch.identifier === finger) {
          return touch;
        }
      }
      return null;
    };

    const reset = () => {
      if (owner === "row") {
        onswiping(false);
      }
      finger = null;
      owner = null;
      dx = 0;
      node.removeAttribute("data-swiping");
      node.style.removeProperty("--swipe");
    };
    /** A committed swipe's tap must not open the row it just archived. */
    const swallowClick = () =>
      node.addEventListener(
        "click",
        (event) => {
          event.preventDefault();
          event.stopPropagation();
        },
        { capture: true, once: true }
      );

    const start = (event: TouchEvent) => {
      if (finger !== null) {
        return;
      }
      const [touch] = event.changedTouches;
      finger = touch.identifier;
      x0 = touch.clientX;
      y0 = touch.clientY;
    };
    const move = (event: TouchEvent) => {
      const touch = tracked(event.changedTouches);
      if (!touch || owner === "list") {
        return;
      }
      const x = touch.clientX - x0;
      const y = touch.clientY - y0;
      if (owner === null) {
        if (Math.abs(x) < SLOP && Math.abs(y) < SLOP) {
          return;
        }
        // Mostly sideways and toward the archive: the row's. Anything else
        // is the list's, for the rest of this touch.
        if (Math.abs(x) <= Math.abs(y) || x > 0) {
          owner = "list";
          return;
        }
        owner = "row";
        onswiping(true);
        node.setAttribute("data-swiping", "");
      }
      if (event.cancelable) {
        event.preventDefault();
      }
      dx = Math.min(0, x);
      node.style.setProperty("--swipe", `${-dx}px`);
    };
    const end = (event: TouchEvent) => {
      if (!tracked(event.changedTouches)) {
        return;
      }
      const swiped = owner === "row" && event.type === "touchend";
      if (swiped) {
        swallowClick();
      }
      if (swiped && -dx > node.offsetWidth / 3) {
        // It leaves from where the finger left it: the list's reflow takes
        // its copy from here, so it is not drawn back first.
        finger = null;
        owner = null;
        onarchive();
        return;
      }
      reset();
    };

    node.setAttribute("data-vaul-no-drag", "");
    node.addEventListener("touchstart", start, { passive: true });
    node.addEventListener("touchmove", move, { passive: false });
    node.addEventListener("touchend", end);
    node.addEventListener("touchcancel", end);
    return () => {
      node.removeAttribute("data-vaul-no-drag");
      node.removeEventListener("touchstart", start);
      node.removeEventListener("touchmove", move);
      node.removeEventListener("touchend", end);
      node.removeEventListener("touchcancel", end);
    };
  };
}
