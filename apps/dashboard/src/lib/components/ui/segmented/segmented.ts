import { detach } from "@cawco/core/detach";
import { frameObserver } from "#lib/platform/frame-observer.js";
import { Carried } from "#lib/platform/motion/carried.js";
import { loopInStep } from "#lib/platform/motion/in-step.svelte.js";
import { Release } from "#lib/platform/motion/spring.js";
import { tv } from "#lib/utils.js";

/**
 * The segmented control's one recipe: a capsule track sunk one step below
 * the surface it stands in (theme.css `recess`, as every well is) holding
 * a lens over the picked segment on the surface's own ground (theme.css
 * `lift` at `--lift-offset: 0`: ring, rim and tight shadow, level with the
 * surface round the control), and the segments, every corner concentric
 * with the track (the owner's pin 100 and his recessed/base pick of
 * 2026-11-30; the decision page's "Segmented on the shared segment"). The
 * track says its corner and inset as `rounded-pill p-inside`, and the lens
 * and the segments take the corner tailwind-super-corners leaves inside it
 * (`sc-concentric`, the owner's "use this for all", 2026-11-24); `--pad` is
 * its inset, `--item` a segment's height and `--radius` its corner, which the
 * parts read. It stands on a surface's ground: in a bar's glass a segmented
 * control is BarSegments (ui/bar-glass), the glass its list and each segment
 * a bar item. The single ToggleGroup and the kit's Tabs draw it from the
 * slots below; the fluid Tabs' segmented track (fluid-tabs/TabsList) takes
 * {@link SEGMENTED_TRACK} and reads the same properties. A segment's hover
 * is `ui-2` over the recessed ground, painted
 * by the kit's segments and, through the track's `--ghost` that the kit
 * ghost (components/ui/highlight) reads, by the fluid track's ghost.
 */
export const SEGMENTED_TRACK =
  "rounded-pill recess p-inside [--ghost:var(--color-ui-2)] [--item:var(--spacing-control-sm)] [--pad:var(--spacing-inside)] [--radius:var(--radius-pill)]";

/**
 * The kit's segmented parts: the track (its recipe above), the lens that
 * {@link segmentedLens} places over the picked segment, and the segments:
 * label weight at line-height 1, muted until picked, each a mark box at the
 * segment's height (design.css `mark-box`), so its words stand centred on
 * their capitals with the same room at their sides, and always above the
 * lens (the lens comes first in the track, each segment is positioned
 * after it). An unpicked segment under a resting pointer takes
 * the track's hover fill and presses with the tint (`press-tint`); the
 * picked one presses by swelling its lens (`data-pressed`, a little past
 * the track, where motion is welcome) and can be dragged across. A group
 * whose answer the hub still owes (`data-pending`) breathes its lens. The
 * lens stands at the track's physical top-left corner, as the offsets it is
 * placed by are measured from it (right to left included).
 */
export const segmentedVariants = tv({
  slots: {
    group: `group/segmented relative inline-flex items-center gap-inside ${SEGMENTED_TRACK}`,
    lens: "sc-concentric pointer-events-none absolute top-0 left-0 lift opacity-0 loops group-data-pending/segmented:breathe motion-safe:transition-[scale] motion-safe:duration-(--duration-base) motion-safe:ease-spring motion-safe:data-pressed:scale-[1.08_1.24]",
    segment:
      "sc-concentric relative mark-box inline-flex h-control-sm items-center justify-center font-sans text-base leading-none font-medium whitespace-nowrap text-tx-2 [--press-fill:var(--color-ui-3)] mark-h-(--item) transition-control not-data-[state=active]:not-data-[state=on]:press-tint hover:not-data-[state=active]:not-data-[state=on]:not-aria-expanded:bg-ui-2 data-[state=active]:touch-pan-y data-[state=active]:text-tx data-[state=on]:touch-pan-y data-[state=on]:text-tx",
  },
  variants: {
    /**
     * A segment carrying a mark and a count beside its words (the
     * repository picker's owner chips). Its side room and the room beside
     * its mark are the mark box's, as every segment's are; the look adds
     * nothing and goes with the app pass that drops it from its callers.
     */
    compact: {
      true: { segment: "" },
    },
  },
});

/** A box in the track's offset space. */
interface Box {
  h: number;
  w: number;
  x: number;
  y: number;
}

/** How far a press on the picked segment travels before it is a drag, px. */
const DRAG_SLOP = 3;

/** The keys that press a focused segment. */
const PRESS_KEYS = new Set([" ", "Enter"]);

const boxOf = (one: HTMLElement): Box => ({
  x: one.offsetLeft,
  y: one.offsetTop,
  w: one.offsetWidth,
  h: one.offsetHeight,
});

/** Of `places`, the one whose centre is nearest `centre`. */
const nearest = (places: HTMLElement[], centre: number) => {
  let best: HTMLElement | undefined;
  let gap = Number.POSITIVE_INFINITY;
  for (const one of places) {
    const off = Math.abs(one.offsetLeft + one.offsetWidth / 2 - centre);
    if (off < gap) {
      best = one;
      gap = off;
    }
  }
  return best;
};

/**
 * Lays the lens of a segmented group (the single ToggleGroup, the kit's
 * Tabs) over its picked segment and lets a press carry it to another.
 *
 * - A pick springs the lens there (motion/carried): its move is its
 *   `translate`, on the compositor, and its width, when the segments'
 *   differ, a spring of its own. A change caught mid-way goes on from where
 *   the lens is on screen, at its speed. With less motion it stands on the
 *   pick at once.
 * - A press on the picked segment swells the lens (`data-pressed`, the
 *   recipe's scale) and holds it where it is drawn, still on its way there
 *   or not; dragging it carries the lens with the pointer along its row,
 *   held to the track, and the release picks the segment nearest
 *   the lens's centre, as a tap on it would (its `click`, so the group's
 *   own handlers run), the lens springing there at the hand's speed. The
 *   pointer is captured by the pressed segment, and the click the release
 *   sends it is swallowed.
 * - A tap on any other segment picks it at once. The picked one stays
 *   picked under a tap or its keys (Space, Enter), where a single bits-ui
 *   toggle group would clear its value and leave the track with no lens.
 *   The arrow keys stay the group's own.
 *
 * `picked` finds the picked segment, `segments` every segment a drag may
 * land on. `flips`: the group is one button that a press anywhere flips
 * (ui/segment-switch), so a tap on the picked segment reaches it as any
 * other does; only the click a drag's release sends is swallowed.
 */
export function segmentedLens(
  group: HTMLElement,
  lens: HTMLElement,
  {
    picked,
    segments,
    flips = false,
  }: { picked: string; segments: string; flips?: boolean }
): () => void {
  let last: Box | undefined;
  /** Along the row, and the lens's width; on whole pixels at rest, so its ring and rim never blur across a pixel's edge. */
  const along = new Carried(lens, (x) => ({
    translate: `${x}px ${last?.y ?? 0}px`,
  }));
  const width = new Carried(lens, (w) => ({ width: `${w}px` }));

  /** The drag under way: the press's start, where the lens was drawn then and the speed it had. */
  let drag:
    | {
        pointer: number;
        segment: HTMLElement;
        startX: number;
        from: number;
        v: number;
        ends: readonly [number, number];
        hand: Release;
        moved: boolean;
      }
    | undefined;
  /** The click a drag's release sends the pressed segment, swallowed. */
  let swallow = false;

  /** Springs the lens onto `box`. */
  const go = (box: Box, v?: number, within?: readonly [number, number]) => {
    last = box;
    lens.style.height = `${box.h}px`;
    detach(along.settle(box.x, { v, within }), "lens");
    detach(width.settle(box.w), "lens");
  };

  /**
   * Where the lens goes, read on the layout a delivery has just done: the
   * picked segment's box.
   * Answered by its write, so no read here lays the page out.
   */
  const place = (animate: boolean): (() => void) | undefined => {
    const on = group.querySelector<HTMLElement>(picked);
    if (!on) {
      return () => {
        lens.style.opacity = "0";
        last = undefined;
      };
    }
    const next = boxOf(on);
    // A resize while it glides (the group taking a new segment's width)
    // turns the glide toward the new place, never cutting it to the end.
    const moving = along.moving || width.moving;
    const moved =
      last !== undefined &&
      (last.x !== next.x ||
        last.y !== next.y ||
        (moving && (last.w !== next.w || last.h !== next.h)));
    if (moving && !moved) {
      return;
    }
    const springs = last !== undefined && moved && (animate || moving);
    return () => {
      lens.style.opacity = "1";
      if (springs) {
        go(next);
        return;
      }
      last = next;
      lens.style.height = `${next.h}px`;
      along.stand(next.x);
      width.stand(next.w);
    };
  };

  /** A pick turned: the lens springs to it, read in the next delivery. */
  let gliding = false;

  /** Every segment on the row at `y`, a drag's landing places. */
  const row = (y: number) =>
    [...group.querySelectorAll<HTMLElement>(segments)].filter(
      (one) => one.offsetTop === y && one.offsetWidth > 0
    );

  /** The picked segment an event reached, if it reached that one. */
  const pickedAt = (event: Event) => {
    const segment =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>(segments)
        : null;
    return segment && group.contains(segment) && segment.matches(picked)
      ? segment
      : undefined;
  };

  const press = (event: PointerEvent) => {
    const segment = pickedAt(event);
    if (event.button !== 0 || drag || !segment) {
      return;
    }
    const box = boxOf(segment);
    const places = row(box.y);
    const { x, v } = along.at();
    along.stand(x);
    drag = {
      pointer: event.pointerId,
      segment,
      startX: event.clientX,
      from: x,
      v,
      ends: [
        Math.min(...places.map((one) => one.offsetLeft)),
        Math.max(
          ...places.map((one) => one.offsetLeft + one.offsetWidth - box.w)
        ),
      ],
      hand: new Release(),
      moved: false,
    };
    segment.setPointerCapture(event.pointerId);
    lens.dataset.pressed = "";
  };

  const follow = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.pointer) {
      return;
    }
    const dx = event.clientX - drag.startX;
    if (!drag.moved && Math.abs(dx) < DRAG_SLOP) {
      return;
    }
    drag.moved = true;
    const [min, max] = drag.ends;
    const x = Math.round(Math.min(max, Math.max(min, drag.from + dx)));
    along.stand(x);
    drag.hand.push(x, event.timeStamp);
  };

  const release = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.pointer) {
      return;
    }
    const held = drag;
    drag = undefined;
    delete lens.dataset.pressed;
    if (held.segment.hasPointerCapture(held.pointer)) {
      held.segment.releasePointerCapture(held.pointer);
    }
    if (!held.moved) {
      // Caught on its way and let go unmoved, it goes on.
      if (last) {
        go(last, held.v);
      }
      placeSoon();
      return;
    }
    const lifted = event.type === "pointerup";
    const landing =
      (lifted &&
        nearest(
          row(held.segment.offsetTop),
          along.at().x + held.segment.offsetWidth / 2
        )) ||
      held.segment;
    go(
      boxOf(landing),
      lifted ? held.hand.velocity(event.timeStamp) : 0,
      held.ends
    );
    if (landing !== held.segment) {
      landing.click();
      landing.focus({ preventScroll: true });
    }
    // Where the pick stands is the last word: one refused takes the lens back.
    placeSoon();
    if (event.type === "pointerup") {
      swallow = true;
      setTimeout(() => {
        swallow = false;
      });
    }
  };

  const hush = (event: MouseEvent) => {
    if (swallow || (!flips && pickedAt(event))) {
      swallow = false;
      event.stopPropagation();
      event.preventDefault();
    }
  };

  const keep = (event: KeyboardEvent) => {
    if (PRESS_KEYS.has(event.key) && pickedAt(event)) {
      event.stopPropagation();
      event.preventDefault();
    }
  };

  // Every place is read inside a delivery, on the layout the frame has just
  // done (frameObserver): its first, as the group mounts, a resize, and a
  // pick asked for (`placeSoon`). Read as it mounted, each group laid the
  // page out between the writes of the mount's flush.
  const sizes = frameObserver(null, {
    inside: () => {
      const animate = gliding;
      gliding = false;
      return drag ? undefined : place(animate);
    },
  });
  const placeSoon = () => {
    gliding = true;
    if (!sizes.readInFrame()) {
      sizes.readNext();
    }
  };
  // The pick turning, or the segments put in another order (the owner
  // strip's pick from "+N" taking a place on its line): the lens follows
  // the picked one to wherever it now stands. A drag holds it meanwhile.
  const changes = new MutationObserver(() => {
    if (!drag) {
      placeSoon();
    }
  });
  changes.observe(group, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["data-state"],
  });
  sizes.observe(group);
  group.addEventListener("pointerdown", press);
  group.addEventListener("pointermove", follow);
  group.addEventListener("pointerup", release);
  group.addEventListener("pointercancel", release);
  group.addEventListener("click", hush, { capture: true });
  group.addEventListener("keydown", keep, { capture: true });
  // The lens's pending breath, which starts when the group turns pending,
  // stands in step with every other live mark.
  const unstep = loopInStep(lens);
  return () => {
    unstep();
    changes.disconnect();
    sizes.disconnect();
    group.removeEventListener("pointerdown", press);
    group.removeEventListener("pointermove", follow);
    group.removeEventListener("pointerup", release);
    group.removeEventListener("pointercancel", release);
    group.removeEventListener("click", hush, { capture: true });
    group.removeEventListener("keydown", keep, { capture: true });
  };
}
