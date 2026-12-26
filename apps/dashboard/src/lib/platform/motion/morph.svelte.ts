/**
 * A container whose content changes size tweens to the new size instead of
 * jumping: when the content inside it changes (a popover's list arrives, an
 * error line appears, a card switches what it shows), the container is held
 * at the size it is drawn at and animated to its new natural size on the
 * Web Animations API, over --duration-base on --ease-drawer. Attach to the container:
 * `{@attach morph()}`.
 *
 * The tween starts before the frame is laid out, never from a
 * ResizeObserver callback. A change to the content is heard by a
 * MutationObserver (nodes in or out, text, a class or `hidden`/`open`/
 * `data-state` turning anywhere inside), whose callback is a microtask
 * after the script that made it, so the new natural size is read and the
 * tween's first frame set before layout (a state kept on an attribute of
 * its own is heard when its caller names it, `on`): the container is laid out at the
 * size it was drawn at, and nothing around it ever sees the new size first.
 * Started from a ResizeObserver callback instead, after layout had already
 * reported the new size to every observer, the tween's first frame resized
 * the container back inside that delivery. Whatever watches an ancestor (a
 * floating layer's box, a morph around this one) was then resized at a depth the delivery had already passed,
 * and the browser reported a ResizeObserver loop.
 *
 * What a child placed out of the flow by its own style does (contents
 * fading out as others come in, lifted out where they stood) is no change
 * to the natural size: its going, and anything inside it, starts no tween
 * and retargets none in flight. Nor is what is put in or taken out in place
 * of what stood there at its size (`data-in-place`, on what is put in or
 * on the element changed; torph's `torph-in-place` on a MorphText whose
 * plain text came back at the size its morph's box was held at): measured
 * there, the page was laid out again for nothing. A MorphText's swap is
 * measured where it starts, the box taking the larger of its two sides, and
 * where its text comes back at another size.
 *
 * The one ResizeObserver here watches the container itself and only reads:
 * the size it was laid out at, the size a tween starts from. A size change
 * nothing in the content made (the column narrows and text rewraps, an
 * image or a font arrives, a child's own transition) is laid out as it
 * comes: the container follows it frame by frame, with no tween of its own.
 *
 * For the tween's length the children hold their natural size (design.css
 * `data-morph-held`, over whatever their owner writes: no flex
 * shrink, their block size, and with `width` their inline size), so the
 * container clips them instead of squashing a scrolling list inside it, and
 * a child sized by the container (`height: 100%`, a Command list's root, a
 * card's contents stretched across it) does not follow the tween. Laid out
 * at the box's width frame by frame, a card's incoming rows rewrapped at
 * every width it passed through, each row and its ✕ changing height until
 * the box landed (owner: "the rows jump to half height then back"). Which
 * side a child held wider than the box overflows on is the site's own.
 *
 * Every container changed in one turn of the event loop is measured
 * together: the sizes drawn now, then (tweens in flight cancelled, their
 * children let go) the natural sizes, then the tweens written. That is two
 * layouts for any number of them.
 *
 * A fold the stylesheet runs inside it (ui/collapsible `Fold`, `Unfold`) is
 * followed frame by frame: its run is the one motion, and the box, laid out
 * round it, starts no tween for it. Only the fold's run is followed: the
 * box read with each such fold where it set out from must stand at the size
 * it is drawn at. A change of its own beside the fold (a surface gliding to
 * a sibling's content while that content's row opens) tweens to where both
 * land, on the box's own clock. Followed, it had jumped to the sibling's
 * size on the first frame.
 *
 * A `refold` inside it, or a fold that starts on its own, is a height change
 * no mutation announces: while a refold runs the container starts no tween
 * of its own and follows it frame by frame, and either starting cancels the
 * tween in flight, so the two never fight over the box's height.
 */

import { atRunsEnd, foldRunsIn, hearCssFolds } from "./css-folds";
import { CURVE, dur, motionOk } from "./curves.svelte";
import { folding, foldStarts } from "./fold.svelte";
import { keyed } from "./keyed.svelte";
import type { ReflowClock } from "./rows.svelte";
import { movesNothing, outOfFlowIn, sizingChanges } from "./sizing";

export interface Size {
  h: number;
  w: number;
}

/** A container's natural size and its children's sizes in it. */
interface Natural {
  children: { child: HTMLElement; blockSize: number; inlineSize: number }[];
  /**
   * While a fold runs inside: its size with every such fold where it set out
   * from, the size the folds' runs alone leave it at.
   */
  set?: Size;
  size: Size;
}

/** One attached container, as the shared measure sees it. */
interface Box {
  /** The size it is drawn at, or null before it was first laid out. */
  drawn: () => Size | null;
  /** Its natural size now, read with nothing holding it. */
  natural: () => Natural;
  /**
   * Lets go of the tween in flight and the children it held. `carry`: the
   * tween is only taken off the box, its clock running on, for the tween
   * that follows to put back where the box is still bound where it was.
   */
  stop: (carry?: boolean) => void;
  /** Tweens from `from` to its natural size, its children held at theirs. */
  tween: (from: Size, to: Natural) => void;
}

/** Containers whose content changed since the last measure. */
const changed = new Set<Box>();

/**
 * Reads every changed container's drawn size, then its natural size, then
 * writes the tweens: no write between two reads, so the two reads lay the
 * page out once each.
 *
 * A container not yet painted (one mounting, its children mounting after it,
 * or told something in its first frame's delivery) has no size to tween
 * from, so nothing of it is read: its content lands as laid out. Read, its
 * natural size laid the page out in the task that mounted it, for a tween
 * that was never written (the design board's mount: 235ms of one 2s frame).
 */
function measure() {
  const boxes = [...changed];
  changed.clear();
  const from = boxes.map((box) => box.drawn());
  const moving = boxes.filter((_, at) => from[at] !== null);
  for (const box of boxes) {
    box.stop(true);
  }
  const to = new Map(moving.map((box) => [box, box.natural()]));
  boxes.forEach((box, at) => {
    const start = from[at];
    const end = to.get(box);
    if (start && end) {
      box.tween(start, end);
    } else {
      box.stop();
    }
  });
}

/** Each attached container's way to put what moves in it on its tween (`clockAround`). */
const clocks = new WeakMap<Element, () => ReflowClock>();

/**
 * The clock a change of a list in a morphing container runs on (motion/rows
 * `reflow`'s `clock`), asked in the frame that lays the change out: the
 * container heard the same change as it was made and its tween waits for
 * this frame, so both set out here together, on one curve and one length.
 * None where the change lands: no container round `node` is attached (a
 * popover still coming in), a key's action, or less motion.
 */
export function clockAround(node: Element | null): ReflowClock | null {
  if (!motionOk.current || keyed.current) {
    return null;
  }
  for (let at = node; at; at = at.parentElement) {
    const clock = clocks.get(at);
    if (clock) {
      return clock();
    }
  }
  return null;
}

export interface Morph {
  /**
   * Getting shorter, what it holds stays as tall as it was until the box
   * lands, so its edge passes over what is leaving a list that scrolls in
   * it (the Comments card's Open and Resolved). Held at the new list's
   * height, that list cut the rows leaving it on the first frame, over a box
   * still standing tall.
   */
  keeps?: boolean;
  ms?: number;
  /**
   * The attributes inside it that carry a state its size follows (on it, or
   * anywhere within): heard as a class turning is. Each is named, never
   * every attribute: one that turns on every pointer move (a highlighted
   * row) would measure the page on each.
   */
  on?: readonly string[];
  /**
   * Placed by its parent: a floating layer's box (kit anchored.svelte.ts,
   * round a popover's content), which CSS stands on its anchor at its size.
   * The layer is held at the box's end size for the tween's length, so the
   * box is placed once, where it lands, and the placement's own glide runs
   * to that place. Measured as
   * the box passed through each size, a surface aligned by its end edge, or
   * shifted off the screen's edge, was placed again on every frame: its
   * glide was restarted each time, chasing a place that kept moving, and
   * went on moving after its size had landed. Told the size as the tween
   * starts, and null as the box is let go: its layer holds itself
   * (anchored.svelte.ts `holdLayerOf`).
   */
  placed?: (node: HTMLElement, size: Size | null) => void;
  width?: boolean;
}

export function morph({
  keeps = false,
  width = false,
  ms,
  on = [],
  placed,
}: Morph = {}) {
  return (node: HTMLElement) => {
    /**
     * The size it was last laid out at, from the ResizeObserver: unknown
     * until its first delivery, which comes after the frame's layout. Read
     * when it was attached, it laid the page out in the middle of whatever
     * task mounted it — every diff a scrolling transcript mounted paid a
     * forced layout.
     */
    let laid: Size | null = null;
    /**
     * The frame after the first it was laid out in, which has it painted: a
     * change before then is part of how it first stands, with no size on the
     * screen to tween from. Told its header's height in that first frame's
     * delivery, every dialog opened 30px short and grew over its first 200ms.
     */
    let painted = false;
    let painting = 0;
    let running: Animation | undefined;
    /** Where the tween in flight brings the box. */
    let bound: Size | undefined;
    /** The tween taken off the box (`stop(true)`), and where it was bringing it. */
    let lifted: { animation: Animation; to: Size } | undefined;
    /** Gives the children of the tween in flight back their own sizes. */
    let release: (() => void) | undefined;

    /**
     * Its laid-out size, to the subpixel: its border box as laid out, a
     * transform on it (a popover's entrance scale) left out. A tween that
     * ended on a whole pixel let the box settle to its fraction a frame
     * after it landed (a popover's 150px tween, then 149.56px).
     */
    const sizeNow = (): Size => {
      const style = getComputedStyle(node);
      const w = Number.parseFloat(style.width);
      const h = Number.parseFloat(style.height);
      // An inline box has no used width to read; the house sizes borders in.
      return Number.isNaN(w) ||
        Number.isNaN(h) ||
        style.boxSizing !== "border-box"
        ? { w: node.offsetWidth, h: node.offsetHeight }
        : { w, h };
    };

    const pace = () => ({
      duration: ms ?? dur("--duration-base"),
      easing: CURVE.drawer,
    });
    /** The tween itself. */
    const play = (frames: Keyframe[]): Animation =>
      // CSS can't: it runs between two sizes read off the page, and Firefox and Safari animate none to `auto`.
      node.animate(frames, pace());
    clocks.set(node, () => {
      const start = Number(document.timeline.currentTime);
      if (running?.startTime === null) {
        running.startTime = start;
      }
      return { ...pace(), start };
    });

    /**
     * A `refold` is moving something inside: the box follows it frame by
     * frame, and starts no tween of its own to fight it.
     */
    const foldsInside = () => {
      for (const el of folding) {
        if (el !== node && node.contains(el)) {
          return true;
        }
      }
      return false;
    };
    /** A fold starting inside cancels the tween in flight. */
    const foldStarted = (el: HTMLElement) => {
      if (el !== node && node.contains(el)) {
        box.stop();
      }
    };
    /** The stylesheet's runs the tween in flight was measured past: it lands where they do. */
    const past = new WeakSet<CSSTransition>();
    const cssFoldStarted = (el: HTMLElement, runs: CSSTransition[]) => {
      if (!runs.every((run) => past.has(run))) {
        foldStarted(el);
      }
    };

    /**
     * The tween taken off the box (`stop(true)`), put back on it where the
     * box is still bound where that tween was bringing it; else cancelled.
     * A change that leaves the box's size where it was heading (a long list
     * mounting its rows a slice a frame under its fold) carries the tween
     * on, its clock never stopped. Started again from where the box was
     * drawn, each frame's tween was stopped before it had drawn a frame, and
     * the location popover's glide stood still until the rows stopped
     * coming; started again on the stopped one's time, it lost the frame its
     * start was still being resolved on.
     */
    const takeLifted = (to: Size): Animation | undefined => {
      const taken = lifted;
      lifted = undefined;
      const effect = taken?.animation.effect;
      if (
        taken &&
        effect instanceof KeyframeEffect &&
        Math.abs(taken.to.h - to.h) <= 0.5 &&
        !(width && Math.abs(taken.to.w - to.w) > 0.5)
      ) {
        effect.target = node;
        return taken.animation;
      }
      taken?.animation.cancel();
      return undefined;
    };

    /**
     * A new tween, let go with the holds made for it once it ends. One
     * cancelled by the next has been let go by `stop`; one put back
     * (`takeLifted`) lets go of the holds made with it.
     */
    const begin = (animation: Animation): Animation => {
      const done = () => {
        if (running === animation) {
          running = undefined;
          bound = undefined;
          release?.();
          release = undefined;
        }
      };
      animation.finished.then(() => {
        done();
        animation.cancel();
      }, done);
      return animation;
    };

    /** How far its edge moves: down, or across too (`width`). */
    const moves = (from: Size, to: Size) =>
      Math.max(Math.abs(to.h - from.h), width ? Math.abs(to.w - from.w) : 0);

    /** The change lands at once, with no tween: nothing to move, or no tween wanted now. */
    const lands = (from: Size, to: Size, set: Size | undefined): boolean => {
      const moved =
        Math.abs(to.h - from.h) > 0.5 ||
        (width && Math.abs(to.w - from.w) > 0.5);
      return (
        !(moved && motionOk.current) ||
        keyed.current ||
        from.h === 0 ||
        to.h === 0 ||
        foldsInside() ||
        Boolean(set && moves(from, set) <= 0.5)
      );
    };

    const box: Box = {
      // In flight, where the tween has it right now; else where layout last
      // put it, since the content has already changed under it.
      drawn: () => {
        if (running) {
          return sizeNow();
        }
        return painted ? laid : null;
      },
      natural: () => {
        const folds = foldRunsIn(node);
        for (const run of folds) {
          past.add(run);
        }
        const set = folds.length > 0 ? atRunsEnd(folds, 0, sizeNow) : undefined;
        const value = atRunsEnd(folds, 1, () => ({
          size: sizeNow(),
          // In the flow only: one placed out of it (a surface laid under the
          // contents, contents leaving as others come in) is not squashed by
          // the box, and held at a size it was not given it no longer
          // follows the box.
          children: [...node.children]
            .filter(
              (child): child is HTMLElement =>
                child instanceof HTMLElement &&
                getComputedStyle(child).position !== "absolute"
            )
            .map((child) => {
              const rect = child.getBoundingClientRect();
              return { child, blockSize: rect.height, inlineSize: rect.width };
            }),
        }));
        return { ...value, set };
      },
      stop: (carry = false) => {
        lifted?.animation.cancel();
        lifted = undefined;
        const effect = running?.effect;
        if (carry && running && bound && effect instanceof KeyframeEffect) {
          // Off the box for the natural size to be read, its clock untouched.
          effect.target = null;
          lifted = { animation: running, to: bound };
        } else {
          running?.cancel();
        }
        running = undefined;
        bound = undefined;
        release?.();
        release = undefined;
      },
      tween: (from, { size: to, children, set }) => {
        const carried = takeLifted(to);
        if (lands(from, to, set)) {
          carried?.cancel();
          return;
        }
        // Held at exactly these sizes, past any cap of its own: a cap that
        // changed with the content (a tall surface's room giving way to the
        // form's cap) cut the tween's first frame to the new cap.
        const frames: Keyframe[] = [
          {
            height: `${from.h}px`,
            minHeight: "0px",
            maxHeight: "none",
            overflow: "hidden",
          },
          {
            height: `${to.h}px`,
            minHeight: "0px",
            maxHeight: "none",
            overflow: "hidden",
          },
        ];
        if (width) {
          Object.assign(frames[0], {
            width: `${from.w}px`,
            minWidth: "0px",
            maxWidth: "none",
          });
          Object.assign(frames[1], {
            width: `${to.w}px`,
            minWidth: "0px",
            maxWidth: "none",
          });
        }
        const over = keeps ? Math.max(0, from.h - to.h) : 0;
        for (const { child, blockSize, inlineSize } of children) {
          child.dataset.morphHeld = width ? "both" : "";
          child.style.setProperty("--morph-block", `${blockSize + over}px`);
          child.style.setProperty("--morph-inline", `${inlineSize}px`);
        }
        // Its layer's box held at the end size, so the box inside it is free
        // to pass through every size.
        placed?.(node, to);
        running = carried ?? begin(play(frames));
        bound = to;
        release = () => {
          for (const { child } of children) {
            delete child.dataset.morphHeld;
            child.style.removeProperty("--morph-block");
            child.style.removeProperty("--morph-inline");
          }
          placed?.(node, null);
        };
      },
    };

    // Reads only: what it was laid out at, for the next tween to start from.
    // biome-ignore lint/style/noRestrictedGlobals: reads only: the size it was laid out at, for the next tween to start from
    const laidOut = new ResizeObserver(([entry]) => {
      const [border] = entry.borderBoxSize;
      laid = { w: border.inlineSize, h: border.blockSize };
      painting ||= requestAnimationFrame(() => {
        painted = true;
      });
    });
    laidOut.observe(node, { box: "border-box" });

    /**
     * In, or is, a child its own style placed out of the flow (contents
     * leaving as others come in), or one its site marks so
     * (`outOfFlowIn`): nothing there sizes the box.
     */
    const outOfFlow = (start: Node | null): boolean => {
      for (let at = start; at && at !== node; at = at.parentNode) {
        if (at instanceof HTMLElement && at.style.position === "absolute") {
          return true;
        }
      }
      return outOfFlowIn(start, node);
    };
    const inPlace = (one: Node) =>
      one instanceof HTMLElement &&
      (one.dataset.inPlace !== undefined || one.hasAttribute("torph-in-place"));
    const blank = (one: Node) =>
      one.nodeType === Node.COMMENT_NODE ||
      (one.nodeType === Node.TEXT_NODE && !one.textContent?.trim()) ||
      inPlace(one);
    /** A change that can move the box's natural size. */
    const sizes = (record: MutationRecord) =>
      !(
        movesNothing(record) ||
        outOfFlow(record.target) ||
        inPlace(record.target)
      ) &&
      (record.type !== "childList" ||
        ![...record.addedNodes, ...record.removedNodes].every(
          (one) => blank(one) || outOfFlow(one)
        ));
    const content = new MutationObserver((records) => {
      if (!records.some(sizes)) {
        return;
      }
      if (changed.size === 0) {
        queueMicrotask(measure);
      }
      changed.add(box);
    });
    content.observe(node, sizingChanges(on));
    foldStarts.add(foldStarted);
    const unhear = hearCssFolds({ ran: cssFoldStarted });
    return () => {
      clocks.delete(node);
      foldStarts.delete(foldStarted);
      unhear();
      box.stop();
      changed.delete(box);
      cancelAnimationFrame(painting);
      laidOut.disconnect();
      content.disconnect();
    };
  };
}
