/**
 * One finger's sideways drag on a page that scrolls up and down: whose the
 * touch is, how far it has gone, and how fast it was let go. A row drawn
 * off its list (cawco/home/swipe-archive) and the screen's edge pulled
 * inward (cawco/edge-pull) both read their touch here, and draw what they
 * like with its travel.
 *
 * The finger's first few pixels decide whose drag it is, once. Mostly up or
 * down, it is the page's scroll. Mostly sideways and a way `takes` allows,
 * it is this drag's for the rest of the touch: each move's default is
 * prevented, so nothing under it starts to scroll on its vertical drift
 * (WebKit on iOS scrolls a `pan-y` box by any vertical travel, and cancels
 * the touch's pointer as it does); a long press under it ends; and the lift
 * sends no click. That is why it reads touch events, not pointer events:
 * only a `touchmove` that is not passive can keep the scroll from starting,
 * and WebKit honours it only where a listener stood before the finger
 * landed, so it is added with the node and never at the touch's start.
 *
 * Until it is this drag's, the touch is the page's whole: a tap opens what
 * is under it, a scroll scrolls it. A second finger before then leaves the
 * pair to whoever reads pairs; after, it changes nothing.
 */
import { Release } from "./spring";

/**
 * How far a finger moves before its drag is read as this one's or the
 * page's. Short of the 10px iOS scrolls at, so its scroll never starts.
 */
const SLOP = 6;

export interface SideDrag {
  /** A finger landed: false leaves the touch alone. A settle it stops is stopped here. */
  land: (touch: Touch) => boolean;
  /** It lifted, scrolled or was cancelled without ever being this drag's. */
  leave?: () => void;
  /** It is at `travel` px from where it landed, right of it above 0. */
  move: (travel: number) => void;
  /** It was let go, at `velocity` px/ms, right above 0; not `lifted`, the browser cancelled it. */
  release: (lifted: boolean, velocity: number) => void;
  /** It is this drag's from now on: called once, before its first `move`. */
  take?: () => void;
  /** Whether a drag that set out `travel` px sideways is this one's. */
  takes: (travel: number) => boolean;
}

/** The landings something has taken first (`first`, `speakFor`), which every other sideways drag leaves alone. */
const spoken = new WeakSet<Event>();

/** Takes a touch that landed, on its way down to what is under it, before any sideways drag there reads it. */
export const speakFor = (landing: TouchEvent): void => {
  spoken.add(landing);
};

/** Whether a touch that landed is already a screen edge's or a moving sheet's, so a sideways drag of it is not the page's. */
export const spokenFor = (landing: TouchEvent): boolean => spoken.has(landing);

/** The touch `finger` names in `list`, if it is there. */
const touchOf = (list: TouchList, finger: number | null): Touch | undefined =>
  [...list].find((touch) => touch.identifier === finger);

/**
 * Reads `drag` on `node`; returns what stops it. `first`: heard on the way
 * down to what is under the finger, and a landing it reads is its own
 * before any sideways drag inside `node` (`spokenFor`).
 */
export function sideDrag(
  node: HTMLElement,
  drag: SideDrag,
  { first = false }: { first?: boolean } = {}
): () => void {
  /** The touch being read, by its identifier; null while none is. */
  let finger: number | null = null;
  /** It is this drag's. */
  let taken = false;
  let x0 = 0;
  let y0 = 0;
  const hand = new Release();

  /** The touch is over, or not this drag's: nothing is read until the next lands. */
  const drop = (lifted: boolean, velocity: number) => {
    const was = taken;
    finger = null;
    taken = false;
    if (was) {
      drag.release(lifted, velocity);
    } else {
      drag.leave?.();
    }
  };

  const start = (event: TouchEvent) => {
    if (finger !== null) {
      // Still down, and another lands beside it.
      if (
        touchOf(event.touches, finger) &&
        !touchOf(event.changedTouches, finger)
      ) {
        if (!taken) {
          drop(false, 0);
        }
        return;
      }
      // Gone, its end never heard: it went to an element no longer here.
      drop(false, 0);
    }
    const [touch] = event.changedTouches;
    if (event.touches.length > 1 || spokenFor(event) || !drag.land(touch)) {
      return;
    }
    if (first) {
      speakFor(event);
    }
    finger = touch.identifier;
    x0 = touch.clientX;
    y0 = touch.clientY;
    hand.clear();
    hand.push(x0, event.timeStamp);
  };

  const move = (event: TouchEvent) => {
    const touch = touchOf(event.changedTouches, finger);
    if (!touch) {
      return;
    }
    const x = touch.clientX - x0;
    if (!taken) {
      const y = touch.clientY - y0;
      if (Math.abs(x) < SLOP && Math.abs(y) < SLOP) {
        return;
      }
      if (Math.abs(x) <= Math.abs(y) || !drag.takes(x)) {
        drop(false, 0);
        return;
      }
      taken = true;
      // What the browser says as it takes a touch for a scroll: the press
      // is over, so one held toward a menu (bits-ui's long press, its own
      // slop 10px) no longer opens it.
      touch.target.dispatchEvent(
        new PointerEvent("pointercancel", {
          bubbles: true,
          pointerType: "touch",
        })
      );
      drag.take?.();
    }
    if (event.cancelable) {
      event.preventDefault();
    }
    hand.push(touch.clientX, event.timeStamp);
    drag.move(x);
  };

  const end = (event: TouchEvent) => {
    if (!touchOf(event.changedTouches, finger)) {
      return;
    }
    const lifted = event.type === "touchend";
    if (taken && lifted && event.cancelable) {
      // The lift is no tap on what the finger started on.
      event.preventDefault();
    }
    drop(lifted, hand.velocity(event.timeStamp));
  };

  // Where WebKit's styles carry listener kinds, the document hears these
  // four, passive or not as here, from before the page is styled
  // (app.html), so adding them to `node` restyles nothing under it; no
  // other engine styles them. The `touchmove` not passive makes `node`'s
  // whole box one the browser asks before a pan may start there: a finger
  // is heard only by what it lands on and that thing's ancestors, so the
  // listener stands on an ancestor of all the page a drag may start on.
  const heard = { capture: first };
  node.addEventListener("touchstart", start, { ...heard, passive: true });
  node.addEventListener("touchmove", move, { ...heard, passive: false });
  node.addEventListener("touchend", end, { ...heard, passive: false });
  node.addEventListener("touchcancel", end, { ...heard, passive: true });
  return () => {
    node.removeEventListener("touchstart", start, heard);
    node.removeEventListener("touchmove", move, heard);
    node.removeEventListener("touchend", end, heard);
    node.removeEventListener("touchcancel", end, heard);
  };
}
