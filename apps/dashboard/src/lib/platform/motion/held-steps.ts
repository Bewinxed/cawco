/**
 * A stepped loop (a dot-matrix strip: every keyframe but the last eases
 * `steps(1, end)`, so what it draws changes only at its keyframes) told so
 * as its own progress: its effect eases on a `linear()` that holds flat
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
 * Only the effect's easing is set: an easing set by script outlives the
 * animation's own CSS for that one property alone, so its delay (in-step's
 * `--loop-at`), duration and play state stay with CSS (Web Animations'
 * `updateTiming`; Chromium's `UpdateSpecifiedTiming` keeps each other
 * property from style). A loop whose keyframes ease any other way moves
 * between them, and is left as it is.
 */

/** A keyframe's easing that holds its value until the next keyframe. */
const HOLDS = /^(?:step-end|steps\(1(?:, (?:jump-)?end)?\))$/u;

/** Each stepped loop's held easing, by its keyframes' name; null for one that moves between them. */
const held = new Map<string, string | null>();

/**
 * The easing that holds `keyframes` flat across each one's span: the middle
 * of the span, which the keyframes' own step-end easing draws as the span's
 * value, and progress 1 at the end, the last keyframe's value, where a loop
 * that plays once stands when it has finished.
 */
function heldEasing(keyframes: ComputedKeyframe[]): string | null {
  if (
    keyframes.length < 2 ||
    !keyframes.slice(0, -1).every((frame) => HOLDS.test(frame.easing ?? ""))
  ) {
    return null;
  }
  const points: string[] = [];
  for (const [i, frame] of keyframes.slice(0, -1).entries()) {
    const from = frame.computedOffset;
    const to = keyframes[i + 1].computedOffset;
    if (to > from) {
      const middle = (from + to) / 2;
      points.push(`${middle} ${from * 100}%`, `${middle} ${to * 100}%`);
    }
  }
  points.push("1 100%");
  return `linear(${points.join(", ")})`;
}

/**
 * The write that holds `loop` between its steps, or nothing for a loop that
 * moves between its keyframes or has an easing of its own already. Read
 * where the page's style is the frame's own (a ResizeObserver delivery):
 * the keyframes' read restyles nothing there.
 */
export function holdBetweenSteps(loop: CSSAnimation): (() => void) | null {
  const { effect } = loop;
  if (!(effect instanceof KeyframeEffect)) {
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
      effect.updateTiming({ easing: hold });
    } catch {
      // An engine without `linear()` easing keeps the loop as CSS made it.
    }
  };
}
