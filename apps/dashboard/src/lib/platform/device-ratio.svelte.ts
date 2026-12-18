/**
 * The window's device pixel ratio, followed: for Caw, whose files take one
 * device pixel as their `pixel` (assets/mascot/README.md, Contract), so his
 * dark rim is one whole device pixel wide at whatever size he is drawn, and
 * for `--dpx`, which the dot-matrix grids stand on (`keepDevicePixel`). A
 * zoom changes the ratio with the viewport's size; a move to another display
 * changes it alone, and the resolution query that matched the old ratio says
 * so once.
 *
 * Followed only while an effect reads it (svelte/reactivity
 * `createSubscriber`, as `MediaQuery` is): importing this module starts no
 * listener, and the last reader gone removes them. Every page that draws
 * Caw or a dot matrix (the app, a decision page's host, a canvas frame)
 * reads its own ratio with no start of its own.
 */
import { on } from "svelte/events";
import { createSubscriber } from "svelte/reactivity";

/** Listens while read in an effect: a resize, and the resolution query that matched the ratio no longer matching. */
const subscribe = createSubscriber((update) => {
  let offQuery = (): void => undefined;
  const follow = (): void => {
    offQuery = on(
      matchMedia(`(resolution: ${devicePixelRatio}dppx)`),
      "change",
      () => {
        offQuery();
        follow();
        update();
      }
    );
  };
  follow();
  const offResize = on(window, "resize", update);
  return () => {
    offQuery();
    offResize();
  };
});

export const deviceRatio = {
  /** Read inside an effect, it is read again when the ratio changes. 1 on the server. */
  get current(): number {
    if (typeof window === "undefined") {
      return 1;
    }
    subscribe();
    return devicePixelRatio;
  },
};

/** The ratios design.css gives `--dpx` for, by its `:root` resolution queries (app.html's first-paint script names them too). */
const IN_CSS = new Set([1, 1.25, 1.5, 2, 3]);

/** `--dpx` true at `ratio`: design.css's own where its queries name the ratio, else the root's. */
function writeDevicePixel(ratio: number): void {
  const { style } = document.documentElement;
  if (IN_CSS.has(ratio)) {
    style.removeProperty("--dpx");
  } else {
    style.setProperty("--dpx", `calc(1px / ${ratio})`);
  }
}

// Written as the module loads, ahead of any mark's first style, in every
// page that draws one (a decision page's host, a canvas frame; the app's
// own first paint is app.html's): a loop running on Chromium's compositor
// keeps the lengths it started with when `--dpx` changes under it at the
// same zoom, and drew its frames off its squares. A zoom or a move to
// another screen changes the page's zoom too, and Chromium takes every
// transform loop's lengths again then (css_animations.cc,
// `transform_zoom_changed`).
if (typeof document !== "undefined") {
  writeDevicePixel(devicePixelRatio);
}

/** Those keeping `--dpx` true, and how the last to go stops it. */
let keepers = 0;
let stopKeeping: (() => void) | null = null;

/**
 * Keeps `--dpx`, one device pixel as a CSS length (design.css), true at any
 * ratio while its caller is mounted. A media query can't name a ratio it
 * wasn't written for, and a desk at 1.6x or a page zoomed to 110% is none of
 * the stylesheet's five: there the root carries its own. Everything drawn on
 * whole device pixels (the dot-matrix grids, tokens/dot-matrix.css) calls
 * it, so each page that draws one (the app, a decision page's host, a
 * canvas frame) follows its own ratio; the root's one effect follows it for
 * all of them, and goes with the last.
 */
export function keepDevicePixel(): void {
  $effect(() => {
    keepers += 1;
    if (keepers === 1) {
      stopKeeping = $effect.root(() => {
        $effect(() => {
          writeDevicePixel(deviceRatio.current);
        });
      });
    }
    return () => {
      keepers -= 1;
      if (keepers === 0) {
        stopKeeping?.();
        stopKeeping = null;
      }
    };
  });
}

/** A length as the screen draws it on whole device pixels, one at the least: CSS's `round(<px>, var(--dpx))`. */
export const wholePixels = (px: number): number =>
  Math.max(1, Math.round(px * deviceRatio.current)) / deviceRatio.current;
