/** A fit leaves a twelfth of the canvas clear on each side, so the canvas is this many times the graph. */
export const FIT_ROOM = 12 / 10;

/** How every fit of a graph canvas frames it: the first, a refit, the tool. */
// @limit measured: a fit never draws a graph past its natural size, 100%
export const FIT = {
  padding: `${100 / 12}%`,
  maxZoom: 1,
} as const;

/**
 * How every graph canvas moves (a project's Canvas, the whole set): how far
 * it zooms, and a two-finger scroll or a wheel pans it pixel for pixel (Svelte
 * Flow's own speed is half the fingers' travel), Shift turning a wheel
 * sideways. Ctrl- or ⌘-wheel zooms round the pointer, and a trackpad's pinch
 * is FlowPinch's.
 */
// @limit external: Svelte Flow's own default maxZoom (https://svelteflow.dev/api-reference/svelte-flow)
export const MOVES = {
  minZoom: 0.15,
  maxZoom: 2,
  panOnScroll: true,
  panOnScrollSpeed: 1,
} as const;

/** The house's fit with room kept clear at the top and foot, px (what floats over the canvas there). */
export const fitPadding = (insets: { top: number; bottom: number }) => ({
  x: FIT.padding,
  top: `${insets.top}px` as const,
  bottom: `${insets.bottom}px` as const,
});
