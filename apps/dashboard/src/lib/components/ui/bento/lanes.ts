/**
 * A bento's lanes as the layout engine counts them, and the polyfill where
 * the browser has no CSS Grid Lanes of its own (`grid-lanes-polyfill`,
 * `apply`: it lays the items out by absolute positions from the box's
 * computed template and gap, and follows the box's and its items' sizes
 * itself). The box carries `data-pairs` while it holds two lanes or more,
 * so an item marked `data-wide` spans two (design.css `bento`): with one
 * lane, a span of two would make a track past the box's edge.
 *
 * The count is the engine's own, never a width divided here: natively, the
 * resolved `grid-template-columns`, one length a track; polyfilled, the
 * lanes its last layout laid. Natively it is read inside the size
 * delivery, on the layout the frame has just done; polyfilled, the layout
 * is the polyfill's, run in the answer and again once `data-pairs` turns,
 * since a span changes no item's size for its own observer to hear.
 */
import { apply, supportsGridLanes } from "grid-lanes-polyfill";
import type { Attachment } from "svelte/attachments";
import { frameObserver } from "#lib/platform/frame-observer.js";

export const bentoLanes: Attachment<HTMLElement> = (box) => {
  const layout = supportsGridLanes() ? null : apply(box);
  /** The box's width at the last count: the lanes follow nothing else. */
  let counted = -1;
  let width = 0;
  let tracks = 1;
  const watch = frameObserver(
    () => {
      if (width === counted) {
        return;
      }
      counted = width;
      if (layout) {
        layout.refresh();
      }
      const pairs = (layout ? layout.lanes.length : tracks) > 1;
      if (box.hasAttribute("data-pairs") !== pairs) {
        box.toggleAttribute("data-pairs", pairs);
        layout?.refresh();
      }
    },
    {
      read: () => {
        width = box.clientWidth;
        if (!layout) {
          tracks = getComputedStyle(box)
            .gridTemplateColumns.split(" ")
            .filter(Boolean).length;
        }
      },
    }
  );
  watch.observe(box);
  return () => {
    watch.disconnect();
    layout?.destroy();
    box.removeAttribute("data-pairs");
  };
};
