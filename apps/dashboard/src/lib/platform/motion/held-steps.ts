/**
 * A stepped loop (a dot-matrix strip: each frame held between a keyframe
 * where it starts and one where the next starts, so what it draws changes
 * only there) told so as its own progress: its effect eases on a `linear()` that holds flat
 * across each keyframe's span and jumps at the next, so the strip it draws
 * is the same at every instant, and the engine restyles it only when its
 * frame changes.
 *
 * Chromium restyles a running animation's element (and, since a strip draws
 * its squares on its `::before` and `::after`, both of those) in every frame
 * whose rendering samples the animation at a new progress, on the compositor
 * or not: "bool changed = iteration != last_iteration_ || fraction !=
 * last_fraction_" (keyframe_effect_model.cc, `Sample`), then
 * `InvalidateEffectTargetStyle()` when changed (keyframe_effect.cc,
 * `ApplyEffects`). The fraction is the effect's eased progress. A sweep of
 * the pointer down the sidebar renders every frame, so every live mark there
 * restyled in every one of them (the owner's trace at 240Hz, 2026-12-12: 92
 * elements a frame, 1.8ms of style), though each mark steps a few times a
 * second. Held flat, 14 marks restyled 76 times in a second of rendered
 * frames, from 854, with no animation kept off the compositor, and each
 * strip drew the same transform at every one of 4000 sampled times through
 * its loop.
 *
 * A stylesheet can't say it: `animation-timing-function` eases from one
 * keyframe to the next, and no property eases the animation as a whole (its
 * effect's easing reads `linear` in Chromium, WebKit and Firefox, whatever
 * the sheet says).
 *
 * Only the effect's easing is set: an easing set by script outlives the
 * animation's own CSS for that one property alone, so its delay (in-step's
 * `--loop-at`), duration and play state stay with CSS (Web Animations'
 * `updateTiming`; Chromium's `UpdateSpecifiedTiming` keeps each other
 * property from style). A loop whose keyframes ease any other way moves
 * between them, and is left as it is.
 */

import { engineHere } from "../engine.js";

/** How far apart two keyframes may stand and still be one step between frames, as a share of the loop (dot-matrix.ts `HOLD`, with room). */
const STEP = 0.000_01;

/** A keyframe's values, its offset and easing aside: what it draws. */
const valuesOf = (frame: ComputedKeyframe): string =>
  JSON.stringify(
    Object.entries(frame).filter(
      ([name]) =>
        !["offset", "computedOffset", "easing", "composite"].includes(name)
    )
  );

/** Each stepped loop's held easing, by its keyframes' name; null for one that moves between them. */
const held = new Map<string, string | null>();

/**
 * The easing that holds `keyframes` flat across each frame's span: a
 * stepped loop's keyframes come in pairs, a frame where it starts and the
 * same frame where the next one starts (less dot-matrix.ts's `HOLD`), the
 * move between them shorter than any screen's frame. The middle of each
 * frame's span draws that frame; progress 1 at the end, the last
 * keyframe's value, where a loop that plays once stands when it has
 * finished. A loop that moves between its keyframes is none of this.
 */
function heldEasing(keyframes: ComputedKeyframe[]): string | null {
  /** Each frame's span: where it starts, and where the next one does. */
  const spans: { from: number; to: number }[] = [];
  let i = 0;
  while (i < keyframes.length - 1) {
    const first = keyframes[i];
    let last = i;
    while (
      last + 1 < keyframes.length &&
      valuesOf(keyframes[last + 1]) === valuesOf(first)
    ) {
      last += 1;
    }
    const next = keyframes[last + 1];
    if (!next) {
      // A loop that plays once holds its last frame to its end.
      spans.push({ from: first.computedOffset, to: 1 });
      break;
    }
    // The frame's hold ends where the next one starts, or it moves between.
    if (
      last === i ||
      next.computedOffset - keyframes[last].computedOffset > STEP
    ) {
      return null;
    }
    spans.push({ from: first.computedOffset, to: next.computedOffset });
    i = last + 1;
  }
  if (spans.length === 0) {
    return null;
  }
  const points = spans.flatMap(({ from, to }) => {
    const middle = (from + to) / 2;
    return [`${middle} ${from * 100}%`, `${middle} ${to * 100}%`];
  });
  points.push("1 100%");
  return `linear(${points.join(", ")})`;
}

/**
 * WebKit runs no animation eased on a `linear()` on its compositor: held so,
 * every mark was styled in every frame, at rest too (the phone's board, 15
 * marks: 5.4s of CPU in 20s, iOS 27.2 Simulator). Its loops are left
 * linear there, which it runs on the compositor and styles in no frame.
 */
const easesOnCompositor = (): boolean => engineHere() !== "webkit";

/**
 * The write that holds `loop` between its steps, or nothing for a loop that
 * moves between its keyframes or has an easing of its own already. Read
 * where the page's style is the frame's own (a ResizeObserver delivery):
 * the keyframes' read restyles nothing there.
 */
export function holdBetweenSteps(loop: CSSAnimation): (() => void) | null {
  const { effect } = loop;
  if (!(effect instanceof KeyframeEffect && easesOnCompositor())) {
    return null;
  }
  const name = loop.animationName;
  let easing = held.get(name);
  if (easing === undefined) {
    easing = heldEasing(effect.getKeyframes());
    held.set(name, easing);
  }
  if (easing === null || effect.getTiming().easing !== "linear") {
    return null;
  }
  const hold = easing;
  return () => {
    try {
      // CSS can't: its timing function eases between two keyframes, never the whole animation.
      effect.updateTiming({ easing: hold });
    } catch {
      // An engine without `linear()` easing keeps the loop as CSS made it.
    }
  };
}
