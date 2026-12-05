/**
 * The composer field's fold: its one-line height and line height, off its
 * stylesheet, the height its whole text takes (autosize reports it at each
 * fit), and whether it has the focus.
 *
 * A draft of more than one line folds to its first line while the field
 * is not being written in, and opens to its full height, growing upward
 * over the transcript, when the field takes focus. Folding and opening
 * run over --duration-base (autosize's `data-folding`, on the field while
 * that height change runs); a typed line grows over the field's own
 * --duration-fast. A press on the pill's own send or attach leaves the
 * focus in the field (`ctrls`): taken from it as the press went down, the
 * draft folded, the button moved from under the press, its up landed off
 * it, and nothing was sent.
 */

export interface FieldFoldParts {
  field: () => HTMLDivElement | null;
}

export class FieldFold {
  readonly #parts: FieldFoldParts;
  /** The field the one-line height and line height were read off, and them. */
  #read: { field: HTMLDivElement; floor: number; lineHeight: number } | null =
    null;
  natural = $state(0);
  focused = $state(false);
  /** How many lines the draft runs to at the field's width. */
  readonly lines = $derived(
    this.lineHeight > 0
      ? Math.max(
          1,
          Math.round(
            (this.natural - this.floor + this.lineHeight) / this.lineHeight
          )
        )
      : 1
  );
  // A field with no height reported yet folds nothing: its stylesheet is
  // read only once there is a height to weigh against it.
  readonly folds = (whole: number) =>
    !this.focused && whole > 0 && whole > this.floor + 0.5;
  readonly folded = $derived(this.folds(this.natural));

  constructor(parts: FieldFoldParts) {
    this.#parts = parts;
    // The focus the field has as it comes in, which no focus event will say:
    // given before the page woke, or by a caller on arrival.
    $effect(() => {
      const field = parts.field();
      if (field && document.activeElement === field) {
        this.focused = true;
      }
    });
  }

  /**
   * The field's one-line height and line height, off its stylesheet: read
   * the first time a fit or the wheel asks, once per field. Read as the
   * field mounted, it styled the page in the middle of the pane's
   * hydration, for a fold an empty or one-line draft never asks about.
   */
  #metrics(): { floor: number; lineHeight: number } {
    const field = this.#parts.field();
    if (!field) {
      return { floor: 0, lineHeight: 0 };
    }
    if (this.#read?.field !== field) {
      const style = getComputedStyle(field);
      this.#read = {
        field,
        floor: Number.parseFloat(style.minHeight),
        lineHeight: Number.parseFloat(style.lineHeight),
      };
    }
    return this.#read;
  }

  /** The field's one-line height, px. */
  get floor(): number {
    return this.#metrics().floor;
  }

  /** The field's line height, px. */
  get lineHeight(): number {
    return this.#metrics().lineHeight;
  }
}
