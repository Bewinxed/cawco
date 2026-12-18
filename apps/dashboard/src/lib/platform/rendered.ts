import { frameObserver } from "#lib/platform/frame-observer.js";

/**
 * Whether an element is rendered at all, and the moment that changes.
 *
 * Content an ancestor skips (`content-visibility: hidden`: the home board
 * put away under a conversation) has no layout to read, and reading one
 * lays it out. `checkVisibility()` says so: it is false when "the element is
 * not being rendered because the element or an ancestor element sets the
 * content-visibility property to hidden"
 * (https://developer.mozilla.org/en-US/docs/Web/API/Element/checkVisibility).
 * The platform's event for skipped content, `contentvisibilityautostatechange`,
 * fires only for `content-visibility: auto`, and is heard for every ancestor
 * that skips the element or draws it again; a skipped subtree fires no
 * ResizeObserver; an IntersectionObserver reports it as not intersecting and
 * reports it again the frame it is rendered (measured in WebKit and
 * Chromium). Not intersecting, the element counts as skipped only when
 * `checkVisibility()` agrees: one merely scrolled out of view is still laid
 * out.
 *
 * The element is taken as rendered until an observer says otherwise, and
 * nothing is read as it mounts: `checkVisibility()` there styled and laid out
 * the page between the writes of the flush that mounted it (a turn's Working
 * tab arriving in the rail, its list read so five times in one frame). Its
 * first answer comes from the observers. A ResizeObserver reports a box a
 * frame has laid out at a size (`first`), inside that frame; the
 * IntersectionObserver's first entry comes in a task after it painted. Not
 * intersecting, that first entry is rendered when the frame laid the box out
 * (it was reported) and skipped when it did not: a box an ancestor skips, or
 * one with no box at all, is laid out at no size and reported by no
 * ResizeObserver, and `checkVisibility()` is false for both. A later report
 * says it is rendered at a size, or not at all (none: `display: none`). Only a later edge, not intersecting,
 * asks `checkVisibility()`: rendered and scrolled out of view, or skipped
 * since, which no ResizeObserver tells apart.
 * `checkVisibility()` is read on a frame's own layout, inside the size
 * observer's delivery, and never in a task: a resize is read with its
 * report and turned in the next frame, and an edge out of view asks the next
 * frame's delivery (`readNext`). Asked in the observer's task, after the
 * frame had painted, it laid out whatever a task before it had written: the
 * click's own `pointerout` restyling the button it left, as a question
 * card's highlight frame crossed its scroller's clip (7ms of style and 2.6ms
 * of layout at 4x CPU). Until that read, an edge out of view after the
 * first is not rendered: a box an ancestor has just skipped is measured by
 * no one meanwhile (WebKit reports one under `content-visibility: hidden`
 * at its old size, so its entry cannot say so), and one merely out of view
 * is rendered again there, unseen either way. An entry with no box (none
 * of its size: skipped, or `display: none`) needs no read.
 *
 * `change` hears each edge: the first only when it is not rendered.
 *
 * Laid out but unseen (`visibility: hidden`: the phone's sidebar resting in
 * its closed sheet, styled and laid out so an open only slides it in) counts
 * as not rendered too: nothing in it is seen, so nothing animates its rows or
 * ticks its clocks. Such a box is laid out, so its ResizeObserver reports it;
 * its first entry, not intersecting, asks `checkVisibility()` as well, in a
 * task after the frame painted, where the page's style is already done.
 *
 * `seen: false` is for a caller that needs the box's layout and not its
 * being seen (highlight, which places its pill from the rows' boxes): laid
 * out and unseen, the box counts as rendered, so what it measures stands
 * ready the frame the box is first seen. Read only as the box is seen, the
 * pill of the phone's resting sidebar was placed in a task after the open's
 * first frame had painted, and the sheet slid in for its first frames with
 * no selection on its row.
 */
export function watchRendered(
  node: Element,
  change: (rendered: boolean) => void,
  { seen = true }: { seen?: boolean } = {}
): { stop: () => void } {
  /**
   * Not rendered also where an ancestor's `content-visibility: auto` skips
   * it, or, where it must be seen, where it is unseen (`visibility: hidden`).
   */
  const SKIPPED: CheckVisibilityOptions = {
    contentVisibilityAuto: true,
    visibilityProperty: seen,
  };
  let rendered = true;
  /** A frame has laid it out at a size since it was observed (a ResizeObserver report). */
  let laidOut = false;
  let first = true;
  const turn = (now: boolean) => {
    if (now !== rendered) {
      rendered = now;
      change(now);
    }
  };
  /** Whether its last report was of a box at a size (none: `display: none`, or nothing in it). */
  let sizedNow = false;
  /** Whether its last intersection entry had it in view. */
  let inView = false;
  /** A resize's reading, out of view: still laid out and seen there (`checkVisibility`), read with the report; null with no resize to answer. */
  let shownThere: boolean | null = null;
  /** An edge out of view, waiting on the next frame's delivery to be told apart: its first entry, or a later one; null with none. */
  let leaving: "first" | "later" | null = null;
  // A box laid out again at a size is rendered, unless it is out of view and
  // unseen there (a resting sheet's rows, resized as they change).
  const sized = frameObserver(
    () => {
      if (shownThere !== null) {
        const there = shownThere;
        shownThere = null;
        turn(sizedNow && (inView || there));
      }
    },
    {
      read: (entries) => {
        if (entries.length === 0) {
          return;
        }
        for (const entry of entries) {
          const [box] = entry.borderBoxSize;
          sizedNow = !!box && (box.inlineSize > 0 || box.blockSize > 0);
        }
        shownThere = inView || !sizedNow || node.checkVisibility(SKIPPED);
      },
      first: () => {
        laidOut = sizedNow;
        shownThere = null;
        return () => {
          if (laidOut) {
            turn(true);
          }
        };
      },
      inside: () => {
        const edge = leaving;
        if (edge === null) {
          return;
        }
        leaving = null;
        const there = node.checkVisibility(SKIPPED);
        // A later edge was turned not rendered at its entry: rendered again
        // here if it is laid out and seen out of view.
        return () => turn(edge === "first" ? laidOut && there : there);
      },
    }
  );
  sized.observe(node);
  const shown = new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    if (entry.isIntersecting) {
      first = false;
      leaving = null;
      turn(true);
      return;
    }
    const { height, width } = entry.boundingClientRect;
    const edge = first || leaving === "first" ? "first" : "later";
    first = false;
    // No box: nothing of it is rendered, and nothing to read.
    if (width === 0 && height === 0) {
      leaving = null;
      turn(false);
      return;
    }
    if (edge === "later") {
      turn(false);
    }
    leaving = edge;
    sized.readNext();
  });
  shown.observe(node);
  // An ancestor `content-visibility: auto` starts or stops skipping: an edge
  // no observer reports where the element stays out of view (the design
  // board's sections, skipped once each has been drawn), and before it
  // highlight read the rows of every skipped section it was told of,
  // laying each out again (90 forced layouts in the board's mount frame).
  const skips = (event: Event) => {
    if (
      "skipped" in event &&
      typeof event.skipped === "boolean" &&
      event.target instanceof Node &&
      event.target.contains(node)
    ) {
      turn(!event.skipped);
    }
  };
  document.addEventListener("contentvisibilityautostatechange", skips, true);
  return {
    stop: () => {
      shown.disconnect();
      sized.disconnect();
      document.removeEventListener(
        "contentvisibilityautostatechange",
        skips,
        true
      );
    },
  };
}

/**
 * Whether an element is on show, for a loop that draws into it (a Rive
 * figure, a wave): rendered (`watchRendered`: no ancestor skips it, nor
 * hides it) and in the viewport, where a box merely scrolled or parked out
 * of view is still laid out and so still "rendered". A loop drawing into a
 * box that is not on show draws for no one, every frame: the board's Caw
 * under a conversation (`content-visibility: hidden`) ran his Rive loop at
 * the display's rate the whole time a conversation was read.
 *
 * Taken as on show until an observer says otherwise; `change` hears each
 * edge, the first only when it is not.
 */
export function watchShown(
  node: Element,
  change: (shown: boolean) => void
): { stop: () => void } {
  let rendered = true;
  let inView = true;
  let shown = true;
  const turn = () => {
    const now = rendered && inView;
    if (now !== shown) {
      shown = now;
      change(now);
    }
  };
  const drawn = watchRendered(node, (on) => {
    rendered = on;
    turn();
  });
  const seen = new IntersectionObserver(([entry]) => {
    if (entry) {
      inView = entry.isIntersecting;
      turn();
    }
  });
  seen.observe(node);
  return {
    stop: () => {
      drawn.stop();
      seen.disconnect();
    },
  };
}
