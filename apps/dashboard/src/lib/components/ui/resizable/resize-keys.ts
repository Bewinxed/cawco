/**
 * The length a key takes what a separator sizes to (WAI-ARIA, window
 * splitter): an arrow along its axis steps it by `items`, by `sections` with
 * Shift (theme.css), and Home and End take it to its ends. The divider
 * between two columns (resize-grip) and a card's handle (card-handle).
 */

/** A step of the arrows: `items`, and `sections` with Shift. */
const STEP = 8;
const STEP_BIG = 32;

export interface Sized {
  /** The axis the length runs along: `x` a width, `y` a height. */
  axis: "x" | "y";
  max: number;
  min: number;
  /** The length it stands at, px. */
  value: number;
}

/** A length held to its ends, on whole px. */
export const held = (px: number, { max, min }: Sized): number =>
  Math.round(Math.min(max, Math.max(min, px)));

/** Where `event` takes the length; none for any other key. */
export function keyed(event: KeyboardEvent, sized: Sized): number | null {
  const { axis, max, min, value } = sized;
  const step = event.shiftKey ? STEP_BIG : STEP;
  const keys: Record<string, number> = {
    [axis === "x" ? "ArrowRight" : "ArrowUp"]: value + step,
    [axis === "x" ? "ArrowLeft" : "ArrowDown"]: value - step,
    Home: min,
    End: max,
  };
  const to = keys[event.key];
  return to === undefined ? null : held(to, sized);
}
