/**
 * Which way the person scrolls a drawing, for the panel's tools over its
 * foot (core stage-graph.ts {@link scrollTurns}): they step aside as they
 * scroll down, and come back on the way up or at a tap.
 *
 * A drawing scrolls by itself too: a transcript opens at its end, a list
 * brings its chosen row into view, a reload puts the page back where it
 * was. No event says whose a scroll is, so it is the person's when a wheel,
 * a finger's move or a key came right before it, and for as long as its
 * scroll events follow on from one another (a flick's run after the finger
 * has gone). The drawing's own never sends the tools away: told as the
 * person's, it left a screen that opens scrolled with no tools over it, on
 * a load nobody had touched.
 *
 * At the end of the page that holds the drawing the tools stand in the room
 * under it (the overlay's `cawco:foot-room`), clear of all of it, so they
 * come back there however he scrolled to it.
 */
import { scrollTurns } from "@cawco/core/stage-graph";

/** What the person scrolls with. */
const SCROLLS_WITH = ["wheel", "touchmove", "keydown"] as const;
/** The longest wait between a hand's move and its scroll, or between two events of one scroll, ms. Our call: several frames of a busy page, and well under a person's next act. */
const FOLLOWS_WITHIN = 300;
/** How far a finger may stray between coming down and lifting and still have tapped, px: Android's touch slop, 8 dp, and a little. */
const TAP_WITHIN = 10;

export interface PersonScroll {
  /** Hears the person's hands on `page`, a document the drawing stands in. */
  hear: (page: Document) => void;
  /** Scroller `at` moved: the page holding the drawing, or one of the drawing's own. */
  scrolled: (at: Element) => void;
}

/** Calls `turned` as the person's scroll turns down, and as a scroll up or a tap turns it back. */
export function personScroll(turned: (down: boolean) => void): PersonScroll {
  const turns = scrollTurns(turned);
  let moved = Number.NEGATIVE_INFINITY;
  const hand = (event: Event) => {
    // A story's play presses with events of its own.
    if (event.isTrusted) {
      moved = performance.now();
    }
  };
  // A finger that pans ends in `pointercancel`, but not one on a part that keeps its moves (a drag handle): one that lifts where it came down has tapped.
  let downAt = { x: 0, y: 0 };
  const pressed = ({ clientX, clientY }: PointerEvent) => {
    downAt = { x: clientX, y: clientY };
  };
  const tapped = (event: PointerEvent) => {
    const strayed = Math.hypot(
      event.clientX - downAt.x,
      event.clientY - downAt.y
    );
    if (event.isTrusted && strayed < TAP_WITHIN) {
      turns.back();
    }
  };
  return {
    hear: (page) => {
      const passive = { capture: true, passive: true };
      for (const type of SCROLLS_WITH) {
        page.addEventListener(type, hand, passive);
      }
      page.addEventListener("pointerdown", pressed, passive);
      page.addEventListener("pointerup", tapped, passive);
    },
    scrolled: (at) => {
      const now = performance.now();
      const person = now - moved < FOLLOWS_WITHIN;
      if (person) {
        moved = now;
      }
      turns.scrolled(at.scrollTop, person, at);
      const page = document.scrollingElement ?? document.documentElement;
      if (
        page.scrollTop > 0 &&
        page.scrollTop + page.clientHeight >= page.scrollHeight - 1
      ) {
        turns.back();
      }
    },
  };
}
