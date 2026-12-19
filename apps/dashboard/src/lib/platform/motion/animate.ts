/**
 * The app's one way to run a Web Animation: `element.animate()`, let go of
 * once it is done.
 *
 * WebKit keeps every Animation `element.animate()` made that nobody
 * cancelled, finished or not, and its element with it, for the page's life:
 * a removed element too, and a fill-forwards run that a later one replaced
 * (iOS 27.3 Simulator, Mobile Safari, WebContent footprint after a
 * low-memory notification, 10,000 runs: +86 MB on body, +106 MB on elements
 * removed once their run ended, +83 MB replaced fill-forwards runs; each
 * cancelled once it ended, +1 MB, every run collected). A sidebar switch on
 * a phone made five of them, a hover glide one per row.
 *
 * {@link animate} hands back the Animation `element.animate()` makes, for
 * its caller to await, retarget or cancel as before, and cancels it once
 * it is done with: in the task after it finishes, so every handler of the
 * finish (its `finished` promise, its `onfinish`, a listener) has run
 * first, and only if it still stands finished then (a caller that played
 * it again keeps it).
 *
 * - A run whose fill holds nothing at its end (none, auto, backwards)
 *   draws nothing once finished, so cancelling it changes nothing on the
 *   screen.
 * - A run that holds its end (fill forwards or both) has its end written
 *   into its element's own style (`commitStyles()`) before it is cancelled,
 *   so nothing jumps, and the end written there stands as the fill would
 *   have: until its caller cancels the run (the end written goes, and the
 *   element is its stylesheet's again), or a later run of this helper on
 *   the same property that holds its own end finishes (as the browser
 *   removes a filling run another replaces). A caller that commits the
 *   run's styles itself keeps what is written.
 * - A run the browser replaces before it was let go (its `remove` event)
 *   draws nothing any more, and is cancelled.
 *
 * Let go, a run still reads as one finished and left alone would (its
 * play state, its current and start times, its settled `finished`), until
 * its caller plays or cancels it, so what reads a run after its end finds
 * it at its end. A run that never finishes on its own (endless, or paused
 * under a finger) is its caller's to cancel. A caller that moves a run
 * after its end (retargets its keyframes, scrubs it under a finger) makes
 * it with {@link animateKept}, and cancels it itself.
 */

/** What `element.animate()` takes. */
type Frames = Keyframe[] | PropertyIndexedKeyframes | null;
type Timing = number | KeyframeAnimationOptions;

/** A run's end, written into its element's style as it was let go. */
interface Written {
  /** The run that wrote it. */
  by: object;
  /** The value written, as the element's style reads it back. */
  value: string;
}

/** What each element's style holds of the runs let go on it, by property. */
const written = new WeakMap<Element, Map<string, Written>>();

/** A keyframe's members that are no property. */
const NOT_PROPERTIES = new Set([
  "offset",
  "computedOffset",
  "easing",
  "composite",
]);

/** A keyframe's property by its CSS name: `clipPath`, `clip-path`. */
const cssName = (key: string): string => {
  if (key.startsWith("--")) {
    return key;
  }
  if (key === "cssFloat") {
    return "float";
  }
  if (key === "cssOffset") {
    return "offset";
  }
  return key.replace(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`);
};

/** The properties `effect` moves, by their CSS names. */
const propertiesOf = (effect: KeyframeEffect): string[] => {
  const names = new Set<string>();
  for (const frame of effect.getKeyframes()) {
    for (const key of Object.keys(frame)) {
      if (!NOT_PROPERTIES.has(key)) {
        names.add(cssName(key));
      }
    }
  }
  return [...names];
};

/** The run's fill holds its end once it finishes. */
const holdsEnd = (animation: Animation): boolean => {
  const fill = animation.effect?.getTiming().fill;
  return fill === "forwards" || fill === "both";
};

/**
 * What `element`'s style holds of earlier runs goes where `keep` says not:
 * each value written by a run `gone` says, or on a property `gone` names,
 * that the style still reads as written.
 */
function unwrite(
  element: Element,
  gone: (property: string, write: Written) => boolean
): void {
  const writes = written.get(element);
  if (!(writes && element instanceof HTMLElement)) {
    return;
  }
  for (const [property, write] of writes) {
    if (!gone(property, write)) {
      continue;
    }
    if (element.style.getPropertyValue(property) === write.value) {
      element.style.removeProperty(property);
    }
    writes.delete(property);
  }
}

/** What a run reads natively, past what {@link readsLanded} says. */
function native<
  K extends "playState" | "finished" | "currentTime" | "startTime",
>(animation: Animation, key: K): Animation[K] {
  return Reflect.get(Animation.prototype, key, animation) as Animation[K];
}

/**
 * `animation` reads as `landed()` says while it says anything: finished,
 * at the time it was let go at, its `finished` settled; natively else.
 */
function readsLanded(
  animation: Animation,
  landed: () => {
    finished: Promise<Animation>;
    currentTime: CSSNumberish | null;
    startTime: CSSNumberish | null;
  } | null
): void {
  Object.defineProperties(animation, {
    playState: {
      configurable: true,
      get: () => (landed() ? "finished" : native(animation, "playState")),
    },
    finished: {
      configurable: true,
      get: () => landed()?.finished ?? native(animation, "finished"),
    },
    currentTime: {
      configurable: true,
      get: () => {
        const at = landed();
        return at ? at.currentTime : native(animation, "currentTime");
      },
      set: (value: CSSNumberish | null) =>
        Reflect.set(Animation.prototype, "currentTime", value, animation),
    },
    startTime: {
      configurable: true,
      get: () => {
        const at = landed();
        return at ? at.startTime : native(animation, "startTime");
      },
      set: (value: CSSNumberish | null) =>
        Reflect.set(Animation.prototype, "startTime", value, animation),
    },
  });
}

/**
 * A finished run's end written into `element`'s style, where its fill holds
 * one, as `run`'s: false when it cannot be (the element is in a
 * `display: none` subtree, where nothing can be read to write), and the run
 * goes on holding its end as it is.
 */
function writeEnd(
  animation: Animation,
  element: Element,
  properties: string[],
  run: object
): boolean {
  if (!(holdsEnd(animation) && element.isConnected)) {
    return true;
  }
  try {
    Animation.prototype.commitStyles.call(animation);
  } catch {
    return false;
  }
  if (element instanceof HTMLElement) {
    const writes = written.get(element) ?? new Map<string, Written>();
    written.set(element, writes);
    for (const property of properties) {
      writes.set(property, {
        value: element.style.getPropertyValue(property),
        by: run,
      });
    }
  }
  return true;
}

/** Lets go of `animation` (the module's comment): cancelled once done, its end written where it holds one. */
function letGo(animation: Animation): void {
  const effect =
    animation.effect instanceof KeyframeEffect ? animation.effect : null;
  const element = effect?.target ?? null;
  if (!(effect && element)) {
    animation.addEventListener("finish", () => {
      setTimeout(() => {
        if (animation.playState === "finished") {
          animation.cancel();
        }
      });
    });
    return;
  }
  const run = {};
  const properties = propertiesOf(effect);
  const cancel = () => Animation.prototype.cancel.call(animation);
  /** How it stood as it was let go: what it reads as until it is played or cancelled. */
  let landed: {
    finished: Promise<Animation>;
    currentTime: CSSNumberish | null;
    startTime: CSSNumberish | null;
  } | null = null;
  /** Let go, and not played again since. */
  const stands = () =>
    landed !== null && native(animation, "playState") === "idle";
  readsLanded(animation, () => (stands() ? landed : null));

  // A run that holds its end, finished, stands over what earlier runs let
  // go of on its properties, as the browser removes a filling run it
  // replaces: what they wrote goes, under it, so a caller that then
  // cancels it finds the stylesheet. Before the caller's own handlers.
  animation.finished.then(
    () => {
      if (holdsEnd(animation)) {
        unwrite(
          element,
          (property, write) => write.by !== run && properties.includes(property)
        );
      }
    },
    () => undefined
  );
  animation.addEventListener("finish", () => {
    setTimeout(() => {
      if (animation.playState !== "finished") {
        return;
      }
      if (!writeEnd(animation, element, properties, run)) {
        return;
      }
      landed = {
        finished: animation.finished,
        currentTime: animation.currentTime,
        startTime: animation.startTime,
      };
      cancel();
    });
  });
  animation.addEventListener("remove", cancel, { once: true });
  // Cancelled by its caller once let go: its fill would have gone, and the
  // end written in its place goes with it.
  animation.cancel = () => {
    landed = null;
    unwrite(element, (_, write) => write.by === run);
    cancel();
  };
  // Committed by its caller once let go: the end written is the caller's.
  animation.commitStyles = () => {
    if (stands() && holdsEnd(animation)) {
      written.get(element)?.forEach((write, property, writes) => {
        if (write.by === run) {
          writes.delete(property);
        }
      });
      return;
    }
    Animation.prototype.commitStyles.call(animation);
  };
}

/**
 * `element.animate(keyframes, options)`, let go of once it is done (the
 * module's comment). A missing element runs nothing, as
 * `element?.animate()` would.
 */
export function animate(
  element: Element,
  keyframes: Frames,
  options?: Timing
): Animation;
export function animate(
  element: Element | null | undefined,
  keyframes: Frames,
  options?: Timing
): Animation | undefined;
export function animate(
  element: Element | null | undefined,
  keyframes: Frames,
  options?: Timing
): Animation | undefined {
  if (!element) {
    return;
  }
  const animation = element.animate(keyframes, options);
  letGo(animation);
  return animation;
}

/**
 * `element.animate(keyframes, options)` kept as it is once it finishes: a
 * run its caller reads or moves again after its end (a finger scrubbing it,
 * a run retargeted or replayed once it has landed), and cancels itself.
 * Whatever it leaves uncancelled stays in WebKit's memory for the page's
 * life.
 */
export function animateKept(
  element: Element,
  keyframes: Frames,
  options?: Timing
): Animation;
export function animateKept(
  element: Element | null | undefined,
  keyframes: Frames,
  options?: Timing
): Animation | undefined;
export function animateKept(
  element: Element | null | undefined,
  keyframes: Frames,
  options?: Timing
): Animation | undefined {
  return element?.animate(keyframes, options);
}
