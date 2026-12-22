/**
 * The motion vocabulary for JavaScript-driven motion (Svelte transitions and
 * `element.animate()`), which the stylesheet's tokens cannot reach: the same
 * three curves as app.css, as functions of t, and the one reduced-motion
 * query every piece of JS motion reads.
 *
 * Motion is opt-in, as in the stylesheet: it runs where the reader has not
 * asked for less (`prefers-reduced-motion: no-preference`). Svelte 5 runs
 * `in:`/`out:` through the Web Animations API, which CSS media rules never
 * reach, so each transition asks `motionOk` itself; without it a transition
 * keeps its opacity and drops its travel.
 */
import { MediaQuery } from "svelte/reactivity";
import type {
  DurationToken,
  EaseToken,
  NumberToken,
} from "#lib/tokens/token-names.js";
import { pxOf } from "../css-px";
import { msOf } from "./time";

export const motionOk = new MediaQuery(
  "(prefers-reduced-motion: no-preference)"
);

/** A CSS `cubic-bezier(x1, y1, x2, y2)` as a function of progress. */
function bezier(
  x1: number,
  y1: number,
  x2: number,
  y2: number
): (t: number) => number {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sampleX = (s: number) => ((ax * s + bx) * s + cx) * s;
  const sampleY = (s: number) => ((ay * s + by) * s + cy) * s;
  const slopeX = (s: number) => (3 * ax * s + 2 * bx) * s + cx;
  /** The curve parameter whose x is `x`: Newton, then bisection. */
  const solve = (x: number) => {
    let s = x;
    for (let i = 0; i < 8; i += 1) {
      const error = sampleX(s) - x;
      if (Math.abs(error) < 1e-6) {
        return s;
      }
      const slope = slopeX(s);
      if (Math.abs(slope) < 1e-6) {
        break;
      }
      s -= error / slope;
    }
    let lo = 0;
    let hi = 1;
    s = x;
    while (hi - lo > 1e-6) {
      if (sampleX(s) < x) {
        lo = s;
      } else {
        hi = s;
      }
      s = (lo + hi) / 2;
    }
    return s;
  };
  return (t: number) => {
    if (t <= 0) {
      return 0;
    }
    return t >= 1 ? 1 : sampleY(solve(t));
  };
}

/** `--ease-out`: entrances and exits. */
export const easeOut = bezier(0.23, 1, 0.32, 1);
/** `--ease-in-out`: movement on screen. */
export const easeInOut = bezier(0.77, 0, 0.175, 1);
/** `--ease-drawer`: popovers, drawers, pages. */
export const easeDrawer = bezier(0.32, 0.72, 0, 1);
/**
 * CSS's own accelerating curve (its keyword for `cubic-bezier(0.42, 0, 1,
 * 1)`): what a press sends off the screen. It sets out from rest and
 * gathers speed, so it crosses the screen's edge at its fastest and every
 * frame of its time is seen. On `--ease-drawer` a sheet sent off over
 * `--duration-base` covered 85% of its way in the first 60ms and crept the
 * rest as a sliver at the edge: closed in three frames (27.2 Simulator,
 * 2026-12-18).
 */
export const easeIn = bezier(0.42, 0, 1, 1);

/** Any token script reads off the root, by the name the theme gives it. */
type RootToken = DurationToken | EaseToken | NumberToken;
/**
 * A motion token as the stylesheet defines it (app.css), so JS motion and
 * CSS motion stand on one scale: `--dur-*` as milliseconds, `--ease-*` as
 * the easing string `element.animate()` takes.
 *
 * Read off the root once, all of them in one pass, and again only after the
 * root's class changes — the theme is a class on it (theme.svelte.ts). Read
 * where each was used, every call restyled the whole page in the middle of
 * whatever task asked: a tab switch asked several times. The root is the
 * document's, or the element the house's tokens stand on where they stand
 * on no document root ({@link tokensOn}: an HTML page's dials).
 */
const TOKENS: readonly RootToken[] = [
  "--duration-fast",
  "--duration-base",
  "--duration-slow",
  "--duration-loop",
  "--ease-out",
  "--ease-in-out",
  "--ease-drawer",
  "--press-scale",
  "--spacing-inside",
  "--spacing-items",
  "--spacing-groups",
  "--text-sm",
  // Shared CSS/JS motion geometry declared on :root in design.css.
  "--echo-scale",
  "--deck-shrink",
  "--deck-step",
];
const tokens = new Map<string, string>();
/** The element the tokens are read off; null for the document's root. */
let tokenRoot: Element | null = null;
/** The root watched for a class change, once it is read. */
let watched: Element | null = null;

/**
 * The house's tokens read off `root` from now on, not the document's root:
 * an HTML page's dials, whose tokens stand on their own root in their
 * shadow root (decisions/host/dials.ts), the page's root holding none.
 */
export const tokensOn = (root: Element): void => {
  tokenRoot = root;
  tokens.clear();
};

/** Where the house's own layers stand over the page: its root in a shadow root ({@link tokensOn}), else the page's body. */
export const houseRoot = (): HTMLElement =>
  tokenRoot instanceof HTMLElement ? tokenRoot : document.body;

const rootToken = (name: RootToken): string => {
  const held = tokens.get(name);
  if (held !== undefined) {
    return held;
  }
  const root = tokenRoot ?? document.documentElement;
  if (watched !== root) {
    watched = root;
    new MutationObserver(() => tokens.clear()).observe(root, {
      attributes: true,
      attributeFilter: ["class"],
    });
  }
  const style = getComputedStyle(root);
  for (const token of tokens.size === 0 ? [...TOKENS, name] : [name]) {
    tokens.set(token, style.getPropertyValue(token).trim());
  }
  return style.getPropertyValue(name).trim();
};
/** A `--duration-*` token on the root, in ms. @browser */
export const dur = (name: DurationToken): number => msOf(rootToken(name));

/**
 * The delay of the `n`th of a run of things arriving in turn, as CSS for a
 * `--delay`: --duration-step apart, never later than --duration-settle however
 * many there are (a tree's rows are paced the same way, `glideSpeed`).
 */
export const staggered = (n: number): string =>
  `min(calc(var(--duration-fast) / 2 * ${n}), var(--duration-slow))`;
/** An `--ease-*` token on the root, as CSS. @browser */
export const ease = (name: EaseToken): string => rootToken(name);
/** A unitless or px token as its number (`--echo-scale`). @browser */
export const numberOf = (name: NumberToken): number => pxOf(rootToken(name));

const curves = new Map<string, (t: number) => number>();
const CUBIC_BEZIER = /cubic-bezier\(([^)]*)\)/u;
/**
 * A `--ease-*` token as a function of progress, for motion drawn frame by
 * frame (a computed outline): the stylesheet's own `cubic-bezier()`, its
 * overshoot kept (`--ease-drawer` runs past 1 and settles).
 *
 * @browser
 */
export const curveOf = (name: EaseToken): ((t: number) => number) =>
  easingOf(rootToken(name));

/**
 * An easing as `element.animate()` takes it (a `cubic-bezier()`, as the
 * house's curves all are: `CURVE.inOut`, an `--ease-*` token) as a function
 * of progress, anything else as linear: for keyframes sampled from several
 * motions summed (motion/edge-cut), which one easing cannot say.
 */
export const easingOf = (css: string): ((t: number) => number) => {
  const held = curves.get(css);
  if (held) {
    return held;
  }
  const [x1 = 0, y1 = 0, x2 = 1, y2 = 1] = (
    CUBIC_BEZIER.exec(css)?.[1] ?? "0, 0, 1, 1"
  )
    .split(",")
    .map(Number.parseFloat);
  const made = bezier(x1, y1, x2, y2);
  curves.set(css, made);
  return made;
};

/** The CSS strings of the same curves, for `element.animate()`. */
export const CURVE = {
  out: "cubic-bezier(0.23, 1, 0.32, 1)",
  inOut: "cubic-bezier(0.77, 0, 0.175, 1)",
  drawer: "cubic-bezier(0.32, 0.72, 0, 1)",
  glideOut: "cubic-bezier(0.3333, 0.6667, 0.6667, 1)",
} as const;

/** A `--space-*` token in px. */
const space = (name: NumberToken) => pxOf(rootToken(name));

/**
 * The speed (px a ms) to glide `distance` px past `stops` evenly spaced
 * stops at: --duration-step between one stop and the next, and never longer
 * than --duration-settle for the whole way, its two ends included, however many
 * stops there are. With no stops to space (a block opening on its own), the
 * whole way takes --duration-panel, as a panel's does. `least`: the slowest it
 * may go and still take no longer than --duration-settle.
 *
 * @browser
 */
export function glideSpeed(
  distance: number,
  stops: number
): { least: number; speed: number } {
  const end = space("--spacing-inside");
  const least = (distance + end) / dur("--duration-slow");
  const own =
    stops > 0
      ? distance / stops / (dur("--duration-fast") / 2)
      : (distance + end) / dur("--duration-slow");
  return { least, speed: Math.max(own, least) };
}

/**
 * A glide: a distance travelled at one steady speed (px a ms), linear from
 * its first frame, so it starts at its speed, and falling evenly to rest over
 * the last 4px (quadratic ease-out). A tree's line runs its length this
 * way, so the rows it reaches are revealed at even times, and the room it
 * opens and the rows under it travel the same way at the same speed, so they
 * keep step with it. A distance too short for the fall is all fall.
 *
 * @browser
 */
export function glide(distance: number, speed: number) {
  const outOf = Math.min(distance, space("--spacing-inside"));
  const steady = (distance - outOf) / speed;
  const fall = (2 * outOf) / speed;
  const duration = steady + fall;
  /** How far along it is at `t` ms. */
  const covered = (t: number): number => {
    if (t <= 0) {
      return 0;
    }
    if (t < steady) {
      return speed * t;
    }
    if (t < duration) {
      const left = duration - t;
      return distance - (speed / (2 * fall)) * left * left;
    }
    return distance;
  };
  /** When it is `d` along. */
  const reached = (d: number): number => {
    if (d <= 0) {
      return 0;
    }
    if (d >= distance) {
      return duration;
    }
    if (d <= distance - outOf) {
      return d / speed;
    }
    return duration - Math.sqrt((2 * fall * (distance - d)) / speed);
  };
  /**
   * The same glide as keyframes, from `from` to `to`: a steady stretch and a
   * falling one, each on its own curve, so it runs off the main thread like
   * any other animation.
   */
  const frames = (from: Keyframe, to: Keyframe): Keyframe[] =>
    duration <= 0 || distance <= 0
      ? [from, to]
      : [
          { ...from, offset: 0, easing: "linear" },
          {
            ...between(from, to, (distance - outOf) / distance),
            offset: steady / duration,
            easing: CURVE.glideOut,
          },
          { ...to, offset: 1 },
        ];
  return { covered, duration, frames, reached };
}

const NUMBER = /-?\d*\.?\d+(?:e[-+]?\d+)?/giu;
const TIMING_KEYS = new Set([
  "offset",
  "easing",
  "composite",
  "computedOffset",
]);

/**
 * A keyframe `p` of the way from `from` to `to`: every number in each of
 * `from`'s values moved that far towards its counterpart in `to` (the two
 * are written alike: `12px` and `40px`, `inset(… 30px …)` and
 * `inset(… 0px …)`).
 */
function between(from: Keyframe, to: Keyframe, p: number): Keyframe {
  const mixed: Keyframe = {};
  for (const [key, value] of Object.entries(from)) {
    if (TIMING_KEYS.has(key) || value === undefined || value === null) {
      continue;
    }
    const target = String(to[key] ?? value).match(NUMBER) ?? [];
    let i = 0;
    mixed[key] = String(value).replace(NUMBER, (number) => {
      const a = Number(number);
      const b = Number(target[i] ?? number);
      i += 1;
      return String(Number((a + (b - a) * p).toFixed(3)));
    });
  }
  return mixed;
}
