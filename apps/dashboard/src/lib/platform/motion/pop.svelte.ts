/**
 * A floating surface an `{#if}` removes leaves the way the kit's surfaces
 * do (the kit's `floatingSurface` closed): back toward what it stands on,
 * shrinking to the pop scale as it fades, at the exit tier. It comes in by
 * the stylesheet's own `@starting-style`, on `data-state="open"`.
 *
 * `side` is the side of its anchor it stands on, as its `data-side` says,
 * and it goes back toward the anchor as the kit's `--kit-rise` does: one hung
 * under its field (`bottom`, the default) goes back up into it, one standing
 * over its row (`top`, the delegate tray's shelf) back down, one beside its
 * anchor (`right`, `left`: a comment's card beside its pill) back across.
 */
import { turns } from "../arrives";

export type PopSide = "bottom" | "top" | "right" | "left";

/** The unit step toward the anchor, x then y, for each side it stands on. */
const TOWARD: Record<PopSide, [number, number]> = {
  bottom: [0, -1],
  top: [0, 1],
  right: [-1, 0],
  left: [1, 0],
};

export const popOut = (
  node: HTMLElement,
  { side = "bottom" }: { side?: PopSide } = {}
) => {
  const [x, y] = TOWARD[side];
  return turns(node, {
    over: "--duration-fast",
    scale: "var(--pop-scale)",
    translate: `calc(${x} * var(--spacing-items)) calc(${y} * var(--spacing-items))`,
  });
};
