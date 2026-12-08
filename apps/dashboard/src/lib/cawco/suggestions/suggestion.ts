import type { SuggestionGlyph } from "@cawco/core/project-suggestions";

/**
 * One thing to say to an agent: the sentence a press hands on, the glyph
 * for its kind of work, and why it is offered. A project's starters (hub
 * project-starters.ts) are this shape already.
 */
export interface Suggestion {
  /** Its kind of work, drawn as that kind's Solar duotone glyph; none draws none. */
  glyph?: SuggestionGlyph;
  /** Why it is offered, one plain sentence (at most 120 characters from the hub). */
  reason?: string;
  /** The sentence the person would say; a press hands it on, nothing is sent. At most 90 characters from the hub. */
  text: string;
}

/**
 * How the suggestions are drawn, each from a shipping product (the
 * suggestions preview, design-previews/suggestions):
 * - `list`: ruled rows, the glyph in the row's lead column and the
 *   sentence in body type, no surface of their own (Lightfield's "Some
 *   ideas", Plane AI's Suggestions);
 * - `rows`: raised rows, the sentence over its reason (Cofounder's next
 *   steps in its chat);
 * - `chips`: the kit's option chips, each as wide as its words, wrapping
 *   whole, a long one's words wrapping inside it with its glyph on their
 *   first line (Langdock's and AirOps' chips under the field, Relevance
 *   AI's under its own).
 * - `row`: the same chips on one line that scrolls sideways (the project
 *   page options' S2, docked on a composer): each chip at most four fifths
 *   of the row, a long sentence wrapping inside it, so the next chip
 *   always peeks past the edge, and the house edge fade (`kit-edge-fade`)
 *   on whichever edge has more to scroll to.
 */
const SUGGESTION_LOOKS = ["list", "rows", "chips", "row"] as const;
export type SuggestionLook = (typeof SUGGESTION_LOOKS)[number];

/**
 * Where the suggestions stand:
 * - `conversation`: under Caw in a conversation nothing has been said in, on the
 *   composer's column;
 * - `panel`: an empty panel's one action (The Empty Starts Work Rule), as
 *   wide as the starters' measure, its items words alone: the empty
 *   state's mark is the block's one glyph (DESIGN.md, Empty);
 * - `composer`: standing on the composer, where only the sentences are
 *   shown and every reason is left out.
 */
const SUGGESTION_PLACEMENTS = ["conversation", "panel", "composer"] as const;
export type SuggestionPlacement = (typeof SUGGESTION_PLACEMENTS)[number];

/** The piece each look draws in each placement, by its bones' name: a panel's items carry no glyph, a composer's no reason. */
export function suggestionPiece(
  look: SuggestionLook,
  placement: SuggestionPlacement
):
  | "find-suggestions-list"
  | "find-suggestions-list-panel"
  | "find-suggestions-rows"
  | `find-suggestions-rows-${Exclude<SuggestionPlacement, "conversation">}`
  | "find-suggestions-row"
  | "find-suggestions-chips" {
  if (look === "list") {
    return placement === "panel"
      ? "find-suggestions-list-panel"
      : "find-suggestions-list";
  }
  if (look === "rows") {
    return placement === "conversation"
      ? "find-suggestions-rows"
      : `find-suggestions-rows-${placement}`;
  }
  return look === "row" ? "find-suggestions-row" : "find-suggestions-chips";
}
