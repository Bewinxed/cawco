/**
 * The address tray's motion, on the house's tokens and curves (DESIGN.md,
 * Motion grammar). The advisor proposed two new tray tokens (270ms on
 * [0.26, 1, 0.5, 1]); the brief takes the nearest house pair instead:
 * --duration-slow on the drawer curve for the height between states (morph), and
 * the One Object Rule's own --duration-slow flight for the open.
 *
 * - `arrive`: a state's content coming in: opacity, from --press-scale,
 *   out of the skeleton reveal's 2px cross-blur, over --duration-slow on
 *   ease-out; with less motion a fade over --duration-base.
 * - `depart`: the content it replaces: lifted out of the flow where it
 *   stands (so it never pushes what arrives) and faded over --duration-base.
 * - `cawLeave`: Caw's leaving drawing (the mascot's Leaving contract): out
 *   of the flow where it stands, fading to --press-scale over --duration-base.
 * - `openFrom` / `closeTo`: the source (the Needs you row, Settings' Set up)
 *   becoming the tray and the tray going back into it.
 */
import type { TransitionConfig } from "svelte/transition";
import {
  CURVE,
  dur,
  easeOut,
  lifting,
  motionOk,
  numberOf,
  pinned,
} from "#lib/platform/motion/curves.svelte.js";

export function arrive(_node: Element): TransitionConfig {
  if (!motionOk.current) {
    return {
      duration: dur("--duration-base"),
      easing: easeOut,
      css: (t) => `opacity: ${t}`,
    };
  }
  const scale = numberOf("--press-scale");
  return {
    duration: dur("--duration-slow"),
    easing: easeOut,
    css: (t) =>
      `opacity: ${t}; scale: ${scale + (1 - scale) * t}; filter: blur(calc(var(--skeleton-reveal-blur) * ${(1 - t).toFixed(3)}))`,
  };
}

export function depart(node: HTMLElement): TransitionConfig {
  if (!node.checkVisibility()) {
    return { duration: 0 };
  }
  return lifting(node, pinned(node), {
    duration: dur("--duration-base"),
    easing: easeOut,
    css: (t: number) => `opacity: ${t}`,
  });
}

export function cawLeave(node: HTMLElement): TransitionConfig {
  if (!(node.checkVisibility() && motionOk.current)) {
    return { duration: 0 };
  }
  const scale = numberOf("--press-scale");
  return lifting(node, pinned(node), {
    duration: dur("--duration-base"),
    easing: easeOut,
    css: (t: number) => `opacity: ${t}; scale: ${scale + (1 - scale) * t}`,
  });
}

/** Where the tray opens from, in the page: a row in the flow, or a button it floats over. */
export interface Source {
  /** `row`: the tray takes the row's place in the flow; `float`: it floats over the button. */
  kind: "row" | "float";
  rect: DOMRect;
}

/** Room the tray stands over its box (Caw's, over its top edge): it opens and closes with the box. */
const RISE = "[data-tray-rise]";

/**
 * The source's box opening into the tray (The One Object Rule): a row's
 * height grows to the tray's in the flow, so what is under it slides down
 * with it; a button's box opens by a clip to the tray floating over it.
 * The words fade in as the box grows, by the stylesheet (`tray-words`), told
 * so on the tray (`data-words`). With less motion the tray fades in whole.
 */
export function openFrom(tray: HTMLElement, source: Source | null): void {
  if (!(source && motionOk.current)) {
    tray.dataset.opens = "whole";
    return;
  }
  tray.dataset.words = "in";
  const flight = { duration: dur("--duration-slow"), easing: CURVE.drawer };
  const box = tray.getBoundingClientRect();
  if (source.kind === "row") {
    // CSS can't: it opens from the row's height to its own, both read off the page.
    const opens = tray.animate(
      [
        { height: `${source.rect.height}px`, overflow: "clip" },
        { height: `${box.height}px`, overflow: "clip" },
      ],
      flight
    );
    opens.onfinish = () => opens.cancel();
    // Caw's room over the box opens with it, so the box starts where the row stood.
    for (const room of tray.querySelectorAll<HTMLElement>(RISE)) {
      // CSS can't: it opens with the tray, as one box, between heights read off the page.
      const rises = room.animate(
        [{ height: "0px" }, { height: `${room.offsetHeight}px` }],
        flight
      );
      rises.onfinish = () => rises.cancel();
    }
  } else {
    const radius = getComputedStyle(tray).getPropertyValue("--radius-sm");
    const top = source.rect.top - box.top;
    const left = source.rect.left - box.left;
    const right = box.right - source.rect.right;
    const bottom = box.bottom - source.rect.bottom;
    // CSS can't: it opens out of the button's box, read off the page.
    const opens = tray.animate(
      [
        {
          clipPath: `inset(${top}px ${right}px ${bottom}px ${left}px round ${radius})`,
        },
        { clipPath: "inset(0 round 0)" },
      ],
      flight
    );
    opens.onfinish = () => opens.cancel();
  }
}

/**
 * The tray going back into its source, faster than it came (The Fast Exit
 * Rule); then `done`. It is written where it goes, under the run, and stands
 * there until it leaves the page.
 */
export function closeTo(
  tray: HTMLElement,
  source: Source | null,
  done: () => void
): void {
  if (!(source && motionOk.current && tray.checkVisibility())) {
    done();
    return;
  }
  const leave = { duration: dur("--duration-base"), easing: CURVE.drawer };
  const box = tray.getBoundingClientRect();
  tray.dataset.words = tray.dataset.words ? "in-out" : "out";
  if (source.kind === "row") {
    for (const room of tray.querySelectorAll<HTMLElement>(RISE)) {
      const { offsetHeight } = room;
      room.style.height = "0px";
      // CSS can't: it closes with the tray, as one box, between heights read off the page.
      const sinks = room.animate(
        [{ height: `${offsetHeight}px` }, { height: "0px" }],
        leave
      );
      sinks.onfinish = () => sinks.cancel();
    }
  }
  const [from, to] =
    source.kind === "row"
      ? [
          { height: `${box.height}px`, overflow: "clip" },
          { height: `${source.rect.height}px`, overflow: "clip" },
        ]
      : [
          { clipPath: "inset(0 round 0)" },
          {
            clipPath: `inset(${source.rect.top - box.top}px ${box.right - source.rect.right}px ${box.bottom - source.rect.bottom}px ${source.rect.left - box.left}px round ${getComputedStyle(tray).getPropertyValue("--radius-sm")})`,
          },
        ];
  Object.assign(tray.style, to);
  // CSS can't: it goes back into its source's box, read off the page.
  const run = tray.animate([from, to], leave);
  run.onfinish = () => run.cancel();
  run.finished.then(done, done);
}
