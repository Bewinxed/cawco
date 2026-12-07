/**
 * The part of `grid-lanes-polyfill` (1.1.1, no types of its own) the bento
 * reads: its source's exports, as `grid-lanes-polyfill.js` writes them.
 */
declare module "grid-lanes-polyfill" {
  export class GridLanesLayout {
    /** Lays `container` out at once and calls `setupObservers`. */
    constructor(container: HTMLElement, options?: { force?: boolean });
    /** Each lane's width, in pixels, as its last layout laid them. */
    readonly lanes: number[];
    /** Its observers let go of, and the box's and its items' inline styles cleared. */
    destroy(): void;
    /** Lays the items out again. */
    refresh(): void;
    /** Starts its own ResizeObserver and MutationObserver, which lay it out 16ms after a report. */
    setupObservers(): void;
  }
  /** Whether the browser lays out `display: grid-lanes` itself. */
  export function supportsGridLanes(): boolean;
  /** Lays `element` out and follows it; null where the browser has grid lanes, unless `force`. */
  export function apply(
    element: HTMLElement,
    options?: { force?: boolean }
  ): GridLanesLayout | null;
}
