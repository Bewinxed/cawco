/**
 * Two fingers move between groups on the phone.
 *
 * A phone draws one group, so a split made at the desk was unreachable from
 * it. This is the way through: two fingers dragged up bring the next group
 * in from below, dragged down bring the previous one from above, in tree
 * order and without wrapping. The cards ride the fingers 1:1 and settle on
 * a spring, so the deck reads as a physical stack rather than a transition.
 *
 * Two fingers, never one. One finger already belongs to the transcript's
 * scroll and to the tab swipe in `gesture.svelte.ts`, and both must go on
 * working exactly as they do. Only a touch count of exactly two is ever
 * looked at here, and not one whose first finger already has hold of the
 * tab swipe (`swipeHeld`): a second landing beside that one is nobody's.
 *
 * CSS owns rest, this file owns motion. The stylesheet parks every card by
 * its distance from the focus; nothing here is rendered by a template per
 * frame. While the fingers hold the stack the handlers write a translate
 * straight onto the three cards in view, and at release the settle — a
 * spring with no randomness in it — is integrated once and handed to the
 * compositor as keyframes, so it plays at the display's rate whatever the
 * main thread is doing. When it lands the inline transforms are cleared and
 * the stylesheet's parking places take over again.
 */
import { flushSync } from "svelte";
import { banded, unbanded } from "#lib/platform/motion/carried.js";
import { spokenFor } from "#lib/platform/motion/side-drag.js";
import {
  goesOn,
  integrate,
  spring as play,
  Release,
  type Sample,
} from "#lib/platform/motion/spring.js";
import { catchSettle, gatherParked, type Parked } from "./parked";
import { swipeHeld, swipingBy } from "./swiping.svelte";
import { type LeafNode, workspace } from "./workspace.svelte";

/** Travel before the pair is taken to mean anything. */
const SLOP = 8;
/** Beyond this much horizontal travel it is something else, whatever the vertical is. */
const SLOPE = 0.7;
/** Breathing room between stacked cards, in px. */
const GAP = 8;
/** How far a slow release must have come, as a fraction of the height. */
const COMMIT = 0.35;
/** A flick: short but fast still counts, in px/ms. Sonner's. */
const FLICK = 0.11;
/**
 * The last stretch of the spring, as a fraction of the height. Inside it and
 * slowing, the card sets down while it is still moving, so the scale-up and
 * the corners squaring off read as part of the landing, not a second event
 * that fires after it has stopped.
 */
const LAND = 0.06;

type Phase = "idle" | "armed" | "claimed";
/** A card in view: its element and its distance from the focus. */
type Card = Parked;

/**
 * The deck's lift, as the page draws it: on from the claim until the cards
 * set down. Written on each card's lift box and on the dots, never on the
 * deck itself, so the turn restyles the boxes that change and nothing under
 * them: read off the deck through descendant selectors
 * (`group-data-lifted/deck:`), it asked every element of every group under
 * it to be matched again. The lift box's corner turns as a plain
 * `border-radius` (design.css `corner-lift`), never a `rounded-*`:
 * tailwind-super-corners' `rounded-*` also sets its inherited `--sc-*`
 * corner variables, and the turn of those restyled every element of both
 * groups, 40–50ms of style on the lift frame in WebKit (52ms measured
 * toggling it on two cards of 10,800 elements) and 150–310ms in Chromium
 * at 4x. One deck stands on a page (the root grid's).
 */
export const deckLift = $state({ on: false });

/**
 * The focused group as the deck last stood still (`focus`): what the
 * outgoing card's `inert` follows (PaneGrid), turned once a two-finger move
 * has set the deck down and the page is idle, so the move does not write it
 * in the frames it moves in. And the group the deck was last set down on
 * (`landed`): the card landed on takes input from the moment it is set
 * down, a tap on it never lost. Turned at the release, a card's `inert`, an
 * inherited style, restyled a whole group under the moving cards, 15ms of
 * style a card in WebKit, in the 45ms release frame. Each null before the
 * root grid first says it (PaneGrid falls back to the focused group).
 */
export const deckRest = $state<{
  focus: string | null;
  landed: string | null;
}>({ focus: null, landed: null });

export function createDeck(
  getLeaves: () => LeafNode[],
  getFocusedId: () => string
) {
  /** The cards lift or set down; the page hears it too (swiping.svelte.ts). */
  const lift = (on: boolean) => {
    deckLift.on = on;
    swipingBy(owner, on);
  };
  const owner = {};
  let dragging = $state(false);

  // Not reactive: nothing here is rendered. The fingers write the transforms
  // themselves, straight onto the three cards in view, and writing state per
  // touchmove would schedule a render for values no template reads. The
  // height is measured once, on the claim frame.
  let root: HTMLElement | null = null;
  let offset = 0;
  let height = 0;
  let phase: Phase = "idle";
  let startX = 0;
  let startY = 0;
  /** Where the fingers had the focused card as they landed: mid-settle, not 0. */
  let base = 0;
  /** Where the focused card was drawn under the fingers, for the speed they let go at. */
  const hand = new Release();
  /** The cards in view, gathered at claim and again after a focus flip. */
  let cards: Card[] = [];
  /** The settle in flight: its path, the animations playing it, the set-down timer. */
  let path: Sample[] = [];
  let animations: Animation[] = [];
  let landing: ReturnType<typeof setTimeout> | null = null;

  const reduced = () =>
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const midpoint = (touches: TouchList) => ({
    x: (touches[0].clientX + touches[1].clientX) / 2,
    y: (touches[0].clientY + touches[1].clientY) / 2,
  });

  /** The cards the stylesheet parks a card away or in place, by their current deltas. */
  const gather = (): Card[] => gatherParked(root, "[data-deck-card]");

  /** A card's parking place, in px: the stylesheet's calc, evaluated. */
  const rest = (delta: number) => delta * (height + GAP);

  const paint = (x: number) => {
    for (const { el, delta } of cards) {
      el.style.transform = `translate3d(0, ${rest(delta) + x}px, 0)`;
    }
  };

  const clear = () => {
    for (const { el } of cards) {
      el.style.transform = "";
    }
  };

  const stopSettle = () => {
    for (const animation of animations) {
      animation.cancel();
    }
    animations = [];
    if (landing !== null) {
      clearTimeout(landing);
    }
    landing = null;
  };

  /** The cards are at rest: hand them back to the stylesheet. */
  const land = () => {
    stopSettle();
    clear();
    offset = 0;
    lift(false);
  };

  /** The neighbours of the focused group: above, itself, below. */
  const neighbours = () => {
    const leaves = getLeaves();
    const index = leaves.findIndex((leaf) => leaf.id === getFocusedId());
    return {
      above: index > 0 ? leaves[index - 1] : null,
      below: index >= 0 && index < leaves.length - 1 ? leaves[index + 1] : null,
    };
  };

  /** How far the focused card goes each way: freely toward a group, nowhere past the last one. */
  const reach = (): [number, number] => {
    const { above, below } = neighbours();
    return [
      below ? Number.NEGATIVE_INFINITY : 0,
      above ? Number.POSITIVE_INFINITY : 0,
    ];
  };

  /** Where the focused card is drawn with the fingers `dy` from where they landed: 1:1 between groups, a band past the last. */
  const drawnAt = (dy: number) => banded(base + dy, reach(), height);

  /**
   * The settle, played by the compositor. The path is integrated here and
   * once, then each card in view gets it as keyframes offset by its parking
   * place, linear between points so the curve is the spring's own. The
   * set-down is timed off the same path: the first point inside the last
   * stretch and slowing.
   */
  function spring(velocity: number) {
    stopSettle();
    path = integrate(offset, velocity);
    animations = play(
      path,
      cards.map(({ el, delta }) => ({
        el,
        frame: (x) => ({
          transform: `translate3d(0, ${rest(delta) + x}px, 0)`,
        }),
      }))
    );
    const focused = animations[cards.findIndex((card) => card.delta === 0)];
    if (!focused) {
      land();
      return;
    }
    // The last keyframe is the parking place itself, so handing back to the
    // stylesheet in one task — cancel, then clear — paints no frame that
    // differs from the one the compositor is already holding.
    const mine = animations;
    focused.finished.then(
      () => {
        if (animations === mine) {
          land();
        }
      },
      () => {
        /* cancelled mid-settle — a newer spring() or stopSettle() already took over */
      }
    );

    const touchdown =
      path.find(
        (sample, i) =>
          i > 0 &&
          Math.abs(sample.x) < height * LAND &&
          Math.abs(sample.v) < Math.abs(path[i - 1].v)
        // biome-ignore lint/style/useAtIndex: integrate() always returns at least one point; .at(-1) would widen this fallback to undefined
      ) ?? path[path.length - 1];
    landing = setTimeout(() => {
      lift(false);
      landing = null;
    }, touchdown.t * 1000);
  }

  const caught = catchSettle({
    animations: () => animations,
    items: () => cards,
    land,
    path: () => path,
    spring,
    stand: (x) => {
      offset = x;
      paint(offset);
    },
    stop: stopSettle,
  });

  /** The fingers let go at `now`: on to the group they were uncovering, or back. */
  function release(now: number) {
    const velocity = hand.velocity(now);
    const { above, below } = neighbours();
    const up = offset < 0;
    const target = up ? below : above;

    dragging = false;
    if (
      target &&
      goesOn(Math.abs(offset) / height, up ? -velocity : velocity, {
        commit: COMMIT,
        flick: FLICK,
      })
    ) {
      // Focus first, then compensate in the same synchronous step: every
      // card's parking place is derived from the focused index, so the flip
      // moves the outgoing card's base by a whole card and the correction
      // leaves the picture exactly where the finger left it. The flush puts
      // the new deltas on the cards before they are gathered again; the old
      // set is cleared first so the card that left the view drops its
      // inline transform with it.
      workspace.focus(target.id);
      flushSync();
      clear();
      cards = gather();
      offset += up ? height + GAP : -(height + GAP);
      paint(offset);
    }

    if (reduced()) {
      land();
      return;
    }
    spring(velocity * 1000);
  }

  return {
    get dragging() {
      return dragging;
    },

    /**
     * Attaches the listeners. `touchmove` alone is not passive: the pair's
     * moves are the deck's from its first (the one WebKit waits on before
     * any scroller under the fingers may start), and a scroller a first
     * finger set going is held still by `data-pair` (design.css). The
     * landing is passive, so a tap on the grid waits on nothing; the grid's
     * `touch-action` already leaves a pinch nowhere to go. A single finger
     * is never prevented; it belongs to the transcripts and the strip.
     */
    action(node: HTMLElement) {
      root = node;

      const onStart = (event: TouchEvent) => {
        // A pair something under it has taken (a file zoomed in its viewer) is not the deck's.
        if (event.touches.length !== 2 || spokenFor(event)) {
          // A third finger ends the drag rather than joining it: the pair
          // that was being tracked is gone, and the midpoint would jump.
          if (phase === "claimed") {
            release(event.timeStamp);
          } else if (phase === "armed") {
            caught.resume();
          }
          phase = "idle";
          return;
        }
        // Every scroller under the pair stands still while the deck reads
        // it (design.css `data-pair`): one a first finger set going before
        // the second landed (the strip, a transcript) goes on under a
        // prevented touch, and took the pair's move from the deck.
        node.toggleAttribute("data-pair", true);
        if (phase === "claimed" || swipeHeld()) {
          return;
        }
        const mid = midpoint(event.touches);
        startX = mid.x;
        startY = mid.y;
        phase = "armed";
        caught.hold();
        base = unbanded(offset, reach());
        hand.clear();
        hand.push(offset, event.timeStamp);
      };

      // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: the two-finger swipe/settle touchmove handler — one state machine, not split in this pass
      const onMove = (event: TouchEvent) => {
        // One finger is never the deck's: it moves the strip and the
        // transcripts, natively, and its moves are left alone.
        if (phase === "idle") {
          return;
        }
        if (event.touches.length !== 2) {
          if (phase === "armed") {
            caught.resume();
            phase = "idle";
          }
          return;
        }
        const mid = midpoint(event.touches);
        const dx = mid.x - startX;
        const dy = mid.y - startY;

        if (phase === "armed") {
          // The pair's first moves are the deck's too, until it claims or
          // lets go of them: no scroller starts on them.
          event.preventDefault();
          if (Math.abs(dy) <= SLOP || Math.abs(dy) <= Math.abs(dx) * SLOPE) {
            return;
          }
          // Taking hold mid-settle picks the card up where the pair stopped
          // it; the settle is dropped, not rewound.
          caught.drop();
          height = node.clientHeight;
          cards = gather();
          lift(true);
          dragging = true;
          phase = "claimed";
        }

        event.preventDefault();
        event.stopPropagation();

        offset = drawnAt(dy);
        paint(offset);
        hand.push(offset, event.timeStamp);
      };

      const onEnd = (event: TouchEvent) => {
        if (event.touches.length < 2) {
          node.removeAttribute("data-pair");
        }
        if (phase === "claimed") {
          release(event.timeStamp);
        } else if (phase === "armed") {
          caught.resume();
        }
        phase = "idle";
      };

      node.addEventListener("touchstart", onStart, { passive: true });
      node.addEventListener("touchmove", onMove, { passive: false });
      // At the window: a lift whose element left the page still ends the pair.
      const heard = { capture: true, passive: true };
      window.addEventListener("touchend", onEnd, heard);
      window.addEventListener("touchcancel", onEnd, heard);

      return {
        destroy() {
          stopSettle();
          swipingBy(owner, false);
          root = null;
          node.removeEventListener("touchstart", onStart);
          node.removeEventListener("touchmove", onMove);
          window.removeEventListener("touchend", onEnd, heard);
          window.removeEventListener("touchcancel", onEnd, heard);
          node.removeAttribute("data-pair");
        },
      };
    },
  };
}
