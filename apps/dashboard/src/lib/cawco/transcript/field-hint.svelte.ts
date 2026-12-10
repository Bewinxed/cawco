/**
 * The composer field's hint: in full wherever the field's own width holds it
 * on one line, else its first part. Both are drawn by the field (MentionField
 * `data-placeholder`, `data-placeholder-full`) and the field's own width picks
 * one, by a container query (design.css `hint-fit`): the server's first paint
 * draws the hint the field will keep, and nothing is measured. It is the
 * field's width, not the viewport's: a narrow pane on a wide screen is narrow.
 */
import { transcriptWords } from "@cawco/core/words/transcript";

/** What the hint reads of the composer's props. */
export interface FieldHintParts {
  /** What the field is called, read out, where its placeholder is not its name. */
  label: () => string | undefined;
  /** One string where it fits every field, or its `full` words and the `short` first part. */
  placeholder: () => string | { full: string; short: string } | undefined;
}

/** The hint's trailing ellipsis, which its name drops. */
const TRAILING_ELLIPSIS = /…$/u;

export class FieldHint {
  readonly #parts: FieldHintParts;
  /** The field's hint in full, drawn where the field holds it on one line (design.css `hint-fit`). */
  readonly full = $derived.by(() => {
    const placeholder = this.#parts.placeholder();
    return typeof placeholder === "string"
      ? placeholder
      : (placeholder?.full ?? transcriptWords.composerPlaceholder.full);
  });
  /** Its first part, which fits any field. */
  readonly short = $derived.by(() => {
    const placeholder = this.#parts.placeholder();
    return typeof placeholder === "string"
      ? placeholder
      : (placeholder?.short ?? transcriptWords.composerPlaceholder.short);
  });
  /**
   * What the field is called, read out: its host's name for it, else its
   * hint without the trailing ellipsis where the host gave one, else
   * "Message".
   */
  readonly label = $derived.by(() => {
    const named = this.#parts.label();
    if (named !== undefined) {
      return named;
    }
    return this.#parts.placeholder() === undefined
      ? transcriptWords.composerLabel
      : this.short.replace(TRAILING_ELLIPSIS, "");
  });

  constructor(parts: FieldHintParts) {
    this.#parts = parts;
  }
}
