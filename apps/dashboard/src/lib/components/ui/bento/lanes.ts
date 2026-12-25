/**
 * A bento's lanes as the layout engine counts them, and the polyfill where
 * the browser has no CSS Grid Lanes of its own (`grid-lanes-polyfill`'s
 * `GridLanesLayout`: it lays the items out by absolute positions from the
 * box's computed template and gap). The box carries `data-pairs` while it
 * holds two lanes or more, so an item marked `data-wide` spans two
 * (design.css `bento`): with one lane, a span of two would make a track
 * past the box's edge.
 *
 * The count is the engine's own, never a width divided here: natively, the
 * resolved `grid-template-columns`, one length a track, read inside the
 * size delivery on the layout the frame has just done; polyfilled, the
 * lanes its last layout laid.
 *
 * Polyfilled, the lanes are laid out when something they stand on changed,
 * and in one frame. The polyfill's own observers (grid-lanes-polyfill.js
 * `setupObservers`, its lines 521-579) lay out 16ms after any report, in a
 * timer of its own (line 526), and hear the box's own height, which each of
 * its layouts writes (line 533, then 664-669), so every layout asked for
 * another; a bento in a bento's item laid out a timer after the inner one.
 * An answered card leaving Home re-laid the lanes over four timers and
 * dropped frames between them. Here its layout is asked for by the
 * dashboard's one size observer (frameObserver) and a child list's change,
 * in the next frame's callbacks: when the box's width moved, when an item's
 * height differs from the one the last layout placed it at, or when items
 * came or went. A layout lays out every bento the box stands in after it,
 * innermost first, so nested lanes settle in that one frame; what that
 * layout resized reports again at the sizes it placed, and asks nothing.
 */
import { GridLanesLayout, supportsGridLanes } from "grid-lanes-polyfill";
import type { Attachment } from "svelte/attachments";
import { frameObserver } from "#lib/platform/frame-observer.js";

/** The polyfill's layout with no observers of its own: laid out when asked (`refresh`). */
class AskedLanes extends GridLanesLayout {
  override setupObservers(): void {
    // Its layouts are asked for by the bento (`bentoLanes`).
  }
}

/** A polyfilled bento: its layout, and where its last layout left the box and its items. */
interface Laid {
  box: HTMLElement;
  layout: AskedLanes;
  /** Each item's height as the last layout placed it. */
  tall: WeakMap<Element, number>;
  width: number;
}

const laidOf = new WeakMap<Element, Laid>();

/** One bento laid out, `data-pairs` with it, and where it left the box and its items kept. */
const lay = (laid: Laid) => {
  laid.box.style.gridTemplateColumns = "";
  laid.layout.refresh();
  // A lane's least width past a narrower box: one lane, the box's own width.
  if (
    laid.layout.lanes.length === 1 &&
    laid.layout.lanes[0] > laid.box.clientWidth
  ) {
    laid.box.style.gridTemplateColumns = "100%";
    laid.layout.refresh();
  }
  const pairs = laid.layout.lanes.length > 1;
  if (laid.box.hasAttribute("data-pairs") !== pairs) {
    laid.box.toggleAttribute("data-pairs", pairs);
    laid.layout.refresh();
  }
  laid.width = laid.box.clientWidth;
  for (const item of laid.box.children) {
    if (item instanceof HTMLElement) {
      laid.tall.set(item, item.offsetHeight);
    }
  }
};

/** `box` laid out, then every bento it stands in, innermost first. */
const layOut = (box: HTMLElement) => {
  for (let at: HTMLElement | null = box; at; at = at.parentElement) {
    const laid = laidOf.get(at);
    if (laid) {
      lay(laid);
    }
  }
};

/** Natively: `data-pairs` from the tracks the engine laid, as the box's width changes. */
const native: Attachment<HTMLElement> = (box) => {
  let counted = -1;
  let width = 0;
  let tracks = 1;
  const watch = frameObserver(
    () => {
      if (width === counted) {
        return;
      }
      counted = width;
      box.toggleAttribute("data-pairs", tracks > 1);
    },
    {
      read: () => {
        width = box.clientWidth;
        tracks = getComputedStyle(box)
          .gridTemplateColumns.split(" ")
          .filter(Boolean).length;
      },
    }
  );
  watch.observe(box);
  return () => {
    watch.disconnect();
    box.removeAttribute("data-pairs");
  };
};

/** Polyfilled: laid out as it mounts, and again, in one frame, as what it stands on changes. */
const polyfilled: Attachment<HTMLElement> = (box) => {
  const laid: Laid = {
    box,
    layout: new AskedLanes(box),
    tall: new WeakMap(),
    width: -1,
  };
  laidOf.set(box, laid);
  lay(laid);
  let stale = false;
  const watch = frameObserver(
    () => {
      if (stale) {
        stale = false;
        layOut(box);
      }
    },
    {
      read: (entries) => {
        for (const { target } of entries) {
          if (target === box) {
            stale ||= box.clientWidth !== laid.width;
          } else if (target instanceof HTMLElement) {
            stale ||= target.offsetHeight !== laid.tall.get(target);
          }
        }
      },
    }
  );
  watch.observe(box);
  watch.observeChildren(box);
  const items = new MutationObserver(() => {
    stale = true;
    watch.request();
  });
  items.observe(box, { childList: true });
  return () => {
    items.disconnect();
    watch.disconnect();
    laidOf.delete(box);
    laid.layout.destroy();
    box.style.gridTemplateColumns = "";
    box.removeAttribute("data-pairs");
  };
};

export const bentoLanes: Attachment<HTMLElement> = (box) =>
  supportsGridLanes() ? native(box) : polyfilled(box);
