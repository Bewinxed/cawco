/**
 * A scrub: a value set by where one pointer stands. A playhead, a number
 * across its field, a mark on a ruler, a curve's control point, the part of
 * a whole a small map shows. What is dragged off its place and let go to
 * settle is motion/drag and motion/side-drag; here nothing settles, the
 * value is where the hand left it.
 *
 *   {@attach scrub({ take: (event) => ({ move, lift, cancel }) })}
 *
 * `take` is asked at each press and answers with what that press holds, or
 * null to leave it to whatever else is under it. From there:
 *
 * - **One pointer.** The first one down holds it to its end; another that
 *   lands on the element meanwhile moves nothing and is heard by nothing
 *   inside it.
 * - **The grab's offset is kept** (`from`): a handle taken off its centre
 *   keeps that distance from the hand, so it never jumps to it. With no
 *   `from` the value comes to the pointer at once.
 * - **A lift and a cancel are two things.** `lift` keeps the value; `cancel`
 *   puts back the one the press found: the browser took the touch (a
 *   scroll, the system's own gesture), the capture was lost, or the element
 *   went away.
 * - **The page's scroll is kept** where the element stands in one
 *   (`scrolls`): up and down stay the browser's, and a finger's touch moves
 *   nothing until it has gone mostly sideways, so a scroll begun on the
 *   element changes nothing. Once sideways it is the scrub's to its end:
 *   each `touchmove` is prevented, since WebKit on iOS scrolls a `pan-y` box
 *   by any vertical travel (motion/side-drag). Without `scrolls` the element
 *   takes a touch whole.
 *
 * The element's `touch-action` is set here, by that choice. The click a
 * travelled scrub ends in is no press on the element, and is swallowed.
 */

/** A place on the screen, client px. */
export interface Point {
  x: number;
  y: number;
}

/** What one press holds. */
export interface Held {
  /** Put the value back as the press found it. */
  cancel: () => void;
  /** Where the thing held is drawn, its centre: the hand keeps its distance from it. */
  from?: Point;
  /** The hand let go: the value stands. */
  lift: () => void;
  /** The thing held belongs at `at`. */
  move: (at: Point, event: PointerEvent) => void;
  /** A press let go before it travelled is this instead, and a mouse moves nothing until it travels either. */
  press?: () => void;
}

export interface Scrub {
  /** The element stands in something that scrolls up and down under a finger. */
  scrolls?: boolean;
  /** What a press on the element, `node`, holds; null leaves it alone. */
  take: (event: PointerEvent, node: HTMLElement) => Held | null;
}

/** How far a mouse moves before its press is a drag, where a press is something of its own. */
const MOUSE_SLOP = 3;
/** The same for a finger; short of the 10px iOS scrolls at, so its scroll never starts (motion/side-drag). */
const TOUCH_SLOP = 6;

/** The middle of where `node` is drawn: a handle's `from`. */
export const centreOf = (node: Element): Point => {
  const box = node.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
};

/**
 * How far across `node` the place `x` (client px) stands, from its start:
 * 0 to 1 over its width, less `inset` px at each end.
 */
export const shareAcross = (x: number, node: Element, inset = 0): number => {
  const box = node.getBoundingClientRect();
  const share = (x - box.left - inset) / Math.max(1, box.width - 2 * inset);
  return getComputedStyle(node).direction === "rtl" ? 1 - share : share;
};

/** The press a scrub is reading. */
interface Press {
  held: Held;
  id: number;
  /** The hand's distance from what it holds. */
  off: Point;
  start: Point;
  /** It has moved the value by travelling, so its click is not a press. */
  travelled: boolean;
  /** Not yet known to be a scrub. */
  waits: boolean;
}

export function scrub({ scrolls = false, take }: Scrub) {
  return (node: HTMLElement) => {
    node.style.touchAction = scrolls ? "pan-y" : "none";

    let press: Press | null = null;
    /** A scrub that travelled just ended: its click is swallowed. */
    let spent = false;

    const follow = ({ held, off }: Press, event: PointerEvent) =>
      held.move({ x: event.clientX - off.x, y: event.clientY - off.y }, event);

    const down = (event: PointerEvent) => {
      if (press) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      spent = false;
      const held = event.button === 0 ? take(event, node) : null;
      if (!held) {
        return;
      }
      event.preventDefault();
      node.setPointerCapture(event.pointerId);
      const { clientX: x, clientY: y, pointerId: id } = event;
      const { from } = held;
      press = {
        held,
        id,
        off: from ? { x: x - from.x, y: y - from.y } : { x: 0, y: 0 },
        start: { x, y },
        travelled: false,
        waits:
          held.press !== undefined ||
          (scrolls && event.pointerType !== "mouse"),
      };
      if (!(press.waits || from)) {
        follow(press, event);
      }
    };

    /** Whether a waiting press is a scrub now; one that went up or down first is the page's scroll, and let go of. */
    const begins = (now: Press, event: PointerEvent): boolean => {
      const x = Math.abs(event.clientX - now.start.x);
      const y = Math.abs(event.clientY - now.start.y);
      if (event.pointerType === "mouse") {
        return x >= MOUSE_SLOP;
      }
      if (x < TOUCH_SLOP && y < TOUCH_SLOP) {
        return false;
      }
      if (scrolls && y >= x) {
        press = null;
        return false;
      }
      return true;
    };

    const move = (event: PointerEvent) => {
      if (event.pointerId !== press?.id) {
        return;
      }
      if (press.waits) {
        if (!begins(press, event)) {
          return;
        }
        press.waits = false;
      }
      press.travelled = true;
      follow(press, event);
    };

    const up = (event: PointerEvent) => {
      if (event.pointerId !== press?.id) {
        return;
      }
      const { held, travelled, waits } = press;
      const last = press;
      press = null;
      spent = travelled;
      if (waits && held.press) {
        held.press();
        return;
      }
      if (waits) {
        // A tap: the value comes to where it landed.
        follow(last, event);
      }
      held.lift();
    };

    const drop = () => {
      const last = press;
      press = null;
      if (last && !last.waits) {
        last.held.cancel();
      }
    };
    const lost = (event: PointerEvent) => {
      if (event.pointerId === press?.id && event.target === node) {
        drop();
      }
    };
    const cancelled = (event: PointerEvent) => {
      if (event.pointerId === press?.id) {
        drop();
      }
    };

    const click = (event: MouseEvent) => {
      if (spent) {
        spent = false;
        event.preventDefault();
        event.stopPropagation();
      }
    };

    const hold = (event: TouchEvent) => {
      if (press && !press.waits && event.cancelable) {
        event.preventDefault();
      }
    };

    // On the way down, ahead of whatever inside the element would take the press.
    node.addEventListener("pointerdown", down, { capture: true });
    node.addEventListener("pointermove", move);
    node.addEventListener("pointerup", up);
    node.addEventListener("pointercancel", cancelled);
    node.addEventListener("lostpointercapture", lost);
    node.addEventListener("click", click, { capture: true });
    if (scrolls) {
      // WebKit honours a listener that holds a scroll only where it stood before the finger landed.
      node.addEventListener("touchmove", hold, { passive: false });
    }
    return () => {
      node.removeEventListener("pointerdown", down, { capture: true });
      node.removeEventListener("pointermove", move);
      node.removeEventListener("pointerup", up);
      node.removeEventListener("pointercancel", cancelled);
      node.removeEventListener("lostpointercapture", lost);
      node.removeEventListener("click", click, { capture: true });
      node.removeEventListener("touchmove", hold);
      drop();
    };
  };
}
