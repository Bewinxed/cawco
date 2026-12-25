/**
 * Two fingers on something that zooms both ways under them, and scrolls to
 * one (a file in its viewer): `{@attach spread({ start, move, end })}`. How
 * far they have spread since they landed and where their middle has gone go
 * to `move`; the finger left as the other lifts moves it on. The page's own
 * zoom never starts, so what stands round it holds still.
 *
 * One finger is never read: its scroll, its tap and its pull are whoever's
 * they were. The second landing takes both fingers from whatever had the
 * first, which puts back what it held as at any cancel, and from every
 * reader of a pair or of a drag above (side-drag `speakFor`): the deck's two
 * fingers, a tab's swipe, a sheet's pull. Where the first has already
 * started a scroll the browser no longer asks, and the pair is no one's.
 */
import type { Attachment } from "svelte/attachments";
import { on } from "svelte/events";
import type { Point } from "./scrub";
import { speakFor } from "./side-drag";

export interface Spread {
  /** The last finger lifted. */
  end: () => void;
  /** The fingers stand `by` times as far apart as they landed, their middle (or the one left) at `at`, `dx` and `dy` px from where it was last. */
  move: (by: number, at: Point, dx: number, dy: number) => void;
  /** Two fingers landed, the first on `target`: false leaves them alone. */
  start: (target: Element) => boolean;
}

/** How far the fingers go apart or together before that is a zoom: short of it, two fingers only move it. */
const SLOP = 6;

/** Where the fingers' middle is, and how far apart they stand; 0 for one. */
const standOf = (touches: Touch[]) => {
  const [a, b = a] = touches;
  return {
    at: { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 },
    apart: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
  };
};

export const spread =
  ({ end, move, start }: Spread): Attachment<HTMLElement> =>
  (node) => {
    /** Every finger down on the element, by its pointer: what a pair takes it from. */
    const down = new Map<number, EventTarget>();
    /** The pair's touches still down, by their identifiers; none while there is no pair. */
    let fingers: number[] = [];
    /** What the fingers have spread by, up to the last finger's lift. */
    let by = 1;
    /** How far apart they stood where the zoom began, and by what it stood then. */
    let from = { apart: 0, by: 1 };
    let zooming = false;
    let last: Point = { x: 0, y: 0 };
    /** The pair's landing places, heard for themselves: one taken out of the page under its finger tells nothing above it. */
    let heard: (() => void)[] = [];
    let read: TouchEvent | null = null;

    const mine = (event: TouchEvent) =>
      [...event.touches].filter(({ identifier }) =>
        fingers.includes(identifier)
      );

    /** Counts from where the fingers stand now. */
    const settle = (touches: Touch[]) => {
      const { apart, at } = standOf(touches);
      last = at;
      from = { apart, by };
      zooming = false;
    };

    /** The two fingers stand `apart` px from each other: once past the slop, what they have spread by follows. */
    const spreadTo = (apart: number) => {
      if (!zooming && Math.abs(apart - from.apart) >= SLOP) {
        zooming = true;
        from = { apart, by };
      }
      if (zooming) {
        by = from.by * (Math.max(1, apart) / Math.max(1, from.apart));
      }
    };

    const moved = (event: TouchEvent) => {
      if (fingers.length === 0 || read === event) {
        return;
      }
      read = event;
      if (event.cancelable) {
        event.preventDefault();
      }
      const touches = mine(event);
      if (touches.length === 0) {
        return;
      }
      const { apart, at } = standOf(touches);
      if (touches.length > 1) {
        spreadTo(apart);
      }
      move(by, at, at.x - last.x, at.y - last.y);
      last = at;
    };

    const lifted = (event: TouchEvent) => {
      if (fingers.length === 0) {
        return;
      }
      const touches = mine(event);
      if (touches.length === fingers.length) {
        return;
      }
      fingers = touches.map(({ identifier }) => identifier);
      if (touches.length > 0) {
        settle(touches);
        return;
      }
      for (const off of heard) {
        off();
      }
      heard = [];
      end();
    };

    /** Takes each finger from whatever read its pointer. */
    const cancelPointers = () => {
      for (const [pointerId, target] of down) {
        target.dispatchEvent(
          new PointerEvent("pointercancel", {
            bubbles: true,
            pointerId,
            pointerType: "touch",
          })
        );
      }
    };

    const landed = (event: TouchEvent) => {
      const touches = [...event.touches];
      if (fingers.length > 0) {
        // Another beside the pair is nobody's; one beside the finger a pair left makes it a pair again.
        event.preventDefault();
        speakFor(event);
        if (fingers.length === 1 && touches.length === 2) {
          fingers = touches.map(({ identifier }) => identifier);
          settle(touches);
        }
        return;
      }
      const [first] = touches;
      if (
        touches.length !== 2 ||
        !event.cancelable ||
        !touches.every(
          ({ target }) => target instanceof Node && node.contains(target)
        ) ||
        !(first.target instanceof Element && start(first.target))
      ) {
        return;
      }
      event.preventDefault();
      speakFor(event);
      cancelPointers();
      fingers = touches.map(({ identifier }) => identifier);
      by = 1;
      settle(touches);
      heard = [...new Set(touches.map(({ target }) => target))].flatMap(
        (target) => [
          on(target as HTMLElement, "touchmove", moved, { passive: false }),
          on(target as HTMLElement, "touchend", lifted),
          on(target as HTMLElement, "touchcancel", lifted),
        ]
      );
    };

    /** While a pair is down its pointers are nobody else's. */
    const pointer = (event: PointerEvent) => {
      if (event.pointerType !== "touch" || !event.isTrusted) {
        return;
      }
      if (event.type === "pointerdown" && event.target) {
        down.set(event.pointerId, event.target);
      } else if (event.type !== "pointermove") {
        down.delete(event.pointerId);
      }
      if (fingers.length > 0) {
        event.stopPropagation();
      }
    };

    // On the way down, ahead of what the fingers landed on; WebKit honours a
    // listener that holds a scroll only where it stood before they landed.
    const ahead = { capture: true, passive: false };
    const offs = [
      on(node, "touchstart", landed, ahead),
      on(node, "touchmove", moved, ahead),
      on(node, "touchend", lifted, { capture: true }),
      on(node, "touchcancel", lifted, { capture: true }),
      on(node, "pointerdown", pointer, { capture: true }),
      on(node, "pointermove", pointer, { capture: true }),
      on(node, "pointerup", pointer, { capture: true }),
      on(node, "pointercancel", pointer, { capture: true }),
    ];
    return () => {
      for (const off of [...offs, ...heard]) {
        off();
      }
    };
  };
