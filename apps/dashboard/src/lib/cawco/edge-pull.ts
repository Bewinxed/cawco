/**
 * A finger from the screen's left edge pulls the sidebar out (Shell): one
 * that lands within the edge's 16px and travels inward past 24px opens it.
 * Read off the page itself, with nothing laid over it, so a tap or a scroll
 * that starts at the edge is the page's. A mouse is no finger, and goes by.
 *
 * A touch on the composer's dock, or beside the composer in the few pixels
 * between it and the edge, is the composer's: its send, its chips row and its
 * field stand within the edge's reach.
 */
import type { Attachment } from "svelte/attachments";
import { sideDrag } from "#lib/platform/motion/side-drag.js";

/** How far in from the edge a finger lands for its drag to be a pull. */
const REACH = 16;
/** How far a pull travels inward before it opens. */
const OPENS = 24;

/** Whether a touch is on a composer's dock, or level with the composer. */
const onComposer = (node: HTMLElement, touch: Touch): boolean =>
  (touch.target instanceof Element &&
    touch.target.closest("[data-composer-dock]") !== null) ||
  [...node.querySelectorAll('[data-slot="composer"]')].some((composer) => {
    const { top, height } = composer.getBoundingClientRect();
    return height > 0 && touch.clientY >= top;
  });

export function edgePull(onpull: () => void): Attachment<HTMLElement> {
  return (node) => {
    /** This touch has opened it: the rest of its travel opens nothing more. */
    let pulled = false;
    return sideDrag(
      node,
      {
        land(touch) {
          pulled = false;
          return (
            touch.clientX - node.getBoundingClientRect().left < REACH &&
            !onComposer(node, touch)
          );
        },
        takes: (inward) => inward > 0,
        move(inward) {
          if (!pulled && inward > OPENS) {
            pulled = true;
            onpull();
          }
        },
        release: () => undefined,
      },
      { first: true }
    );
  };
}
