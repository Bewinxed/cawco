/**
 * A pinch that zooms as far as the fingers spread: a trackpad's, which a
 * browser says as a wheel (`wheelPinch`), and two fingers on the glass
 * (`pinch`).
 */
import { on } from "svelte/events";
import { browser } from "$app/env";
import { Release } from "./spring";

/** Ctrl is down, as this page heard its key. */
let ctrl = false;
if (browser) {
  const key = (event: KeyboardEvent) => {
    if (event.key === "Control") {
      ctrl = event.type === "keydown";
    }
  };
  on(window, "keydown", key, { capture: true });
  on(window, "keyup", key, { capture: true });
  on(window, "blur", () => {
    ctrl = false;
  });
}

/**
 * A single event this large is a mouse wheel's notch (100 or 120), whose
 * Ctrl went down where this page could not hear it (inside a frame): no
 * fingers spread by two thirds between two events.
 */
const NOTCH = 50;

/**
 * How far a trackpad's fingers spread with this wheel event, as a factor, or
 * null when it is a wheel. A browser says a pinch as a Ctrl-wheel with no
 * Ctrl down, its `deltaY` -100 × ln(scale) (Chromium's
 * touchpad_pinch_event_queue.cc).
 */
export function wheelPinch(event: WheelEvent): number | null {
  return event.ctrlKey &&
    !event.metaKey &&
    !ctrl &&
    event.deltaMode === WheelEvent.DOM_DELTA_PIXEL &&
    Math.abs(event.deltaY) < NOTCH
    ? Math.exp(-event.deltaY / 100)
    : null;
}

/** A pinch's two fingers leave the glass this near each other, ms: what the second does meanwhile is the lift, and throws nothing. */
export const PAIR_LIFT = 100;

/** What two fingers do to something that lies along x. */
export interface Pinch {
  /** The last finger let go of it, moving it at `speed` px/ms along x. */
  lift: (speed: number) => void;
  /** The fingers spread by `by` since the last step, and their middle, or the one finger left, went from `from` to `to`, client px. */
  move: (by: number, from: number, to: number) => void;
}

/** One finger on the element: where it landed and where it is, client px. */
interface Finger {
  startX: number;
  startY: number;
  x: number;
  y: number;
}

/** How far a finger goes before it is doing something: short of the 10px iOS scrolls at (motion/scrub). */
const SLOP = 6;

/**
 * Two fingers on an element whose own parts take one: `{@attach pinch({ move,
 * lift })}`. The second finger makes a pinch while the first has gone
 * nowhere yet: the first is taken from whatever held it, which puts its value
 * back as at any cancel (motion/scrub). Once the first is scrubbing or
 * dragging, what it holds stays its own and a second finger does nothing.
 *
 * The pinch starts from where the fingers stand once they have spread or
 * gone sideways by the slop, so nothing jumps; two that go up or down
 * together first are the page's scroll. The finger left as the other lifts
 * moves it on from there, and throws it; two lifted together throw nothing.
 */
export function pinch({ lift, move }: Pinch) {
  return (node: HTMLElement) => {
    // Up and down stay the browser's; its own zoom of the page does not start here.
    node.style.touchAction = "pan-y";

    const fingers = new Map<number, Finger>();
    /** The two fingers are down and have not gone to a scroll. */
    let paired = false;
    /** A pair had these fingers: none of them is anything else's until the last lifts. */
    let freed = false;
    /** When the pinch left one finger moving it on alone; null otherwise. */
    let alone: number | null = null;
    /** Where the pair stood at the last step; `going` once past the slop. */
    let last = { spread: 1, x: 0, y: 0 };
    let going = false;
    const hand = new Release();

    const stand = () => {
      const [a, b] = [...fingers.values()];
      return {
        spread: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
      };
    };

    const down = (event: PointerEvent) => {
      if (event.pointerType !== "touch") {
        return;
      }
      const { clientX: x, clientY: y, pointerId } = event;
      const [first] = fingers.values();
      if (!first) {
        freed = false;
        alone = null;
        fingers.set(pointerId, { startX: x, startY: y, x, y });
        return;
      }
      event.stopPropagation();
      const still =
        Math.hypot(first.x - first.startX, first.y - first.startY) < SLOP;
      if (fingers.size > 1 || !(still || freed)) {
        return;
      }
      fingers.set(pointerId, { startX: x, startY: y, x, y });
      paired = true;
      going = false;
      alone = null;
      last = stand();
      for (const id of fingers.keys()) {
        node.setPointerCapture(id);
      }
    };

    /** The finger a pinch left, gone from `from` to where it is. */
    const goOn = (from: number, { x }: Finger, time: number) => {
      if (alone !== null) {
        move(1, from, x);
        hand.push(x, time);
      }
    };

    /** The two fingers, one of them moved. */
    const together = () => {
      const now = stand();
      if (going) {
        move(now.spread / last.spread, last.x, now.x);
        last = now;
        return;
      }
      const across = Math.max(
        Math.abs(now.spread - last.spread),
        Math.abs(now.x - last.x)
      );
      if (across >= SLOP) {
        going = true;
        last = now;
      } else if (Math.abs(now.y - last.y) >= SLOP) {
        paired = false;
        freed = true;
      }
    };

    const step = (event: PointerEvent) => {
      const finger = fingers.get(event.pointerId);
      if (!finger) {
        return;
      }
      const from = finger.x;
      finger.x = event.clientX;
      finger.y = event.clientY;
      if (paired || freed) {
        event.stopPropagation();
      }
      if (paired) {
        together();
      } else {
        goOn(from, finger, event.timeStamp);
      }
    };

    const up = (event: PointerEvent) => {
      if (!fingers.delete(event.pointerId)) {
        return;
      }
      const now = event.timeStamp;
      if (paired) {
        paired = false;
        freed = true;
        hand.clear();
        alone = going ? now : null;
      } else if (alone !== null) {
        const threw = event.type === "pointerup" && now - alone > PAIR_LIFT;
        alone = null;
        going = false;
        lift(threw ? hand.velocity(now) : 0);
      }
    };

    /** The browser's scroll is held off while the fingers zoom or move it on. */
    const hold = (event: TouchEvent) => {
      if (going && event.cancelable) {
        event.preventDefault();
      }
    };

    // On the way down, ahead of the parts that take one finger.
    const offs = [
      on(node, "pointerdown", down, { capture: true }),
      on(node, "pointermove", step, { capture: true }),
      on(node, "pointerup", up, { capture: true }),
      on(node, "pointercancel", up, { capture: true }),
      // WebKit honours a listener that holds a scroll only where it stood before the finger landed.
      on(node, "touchmove", hold, { passive: false }),
    ];
    return () => {
      for (const off of offs) {
        off();
      }
    };
  };
}
