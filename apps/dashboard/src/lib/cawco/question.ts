import { answeredQuestionInput } from "@cawco/core/question";
import type {
  PermissionResult,
  UserAnswers,
} from "@cawco/core/session-messages";

/**
 * The reader's choices, back the way the tool reads them: its own input with
 * the answers folded in. Allowing without them runs the tool as unanswered.
 */
export function questionAnswer(
  input: Record<string, unknown>,
  answers: UserAnswers
): PermissionResult {
  return {
    behavior: "allow",
    updatedInput: answeredQuestionInput(input, answers),
  };
}

/**
 * How Claude Code's tool result opens for a call it did not run because it
 * was refused or withdrawn. A question the reader dismisses is recorded as
 * `dismissed`; one that ends with this and no outcome was withdrawn (the
 * turn interrupted while it waited).
 */
export const CLI_REJECTED =
  "The user doesn't want to proceed with this tool use.";

/**
 * A question standing open on the page: its options, or the answer field a
 * question with no options draws open in their place (Prompt.svelte).
 */
export const QUESTION_STANDING =
  '[data-slot="option-group"], [data-open-answer]';

/** A question stands open where the person can see it: one built on the composer for a tab not in front (ComposerStack) is not on the page yet. */
export const questionStands = (): boolean =>
  [...document.querySelectorAll(QUESTION_STANDING)].some(
    (one) => !one.closest("[data-composer-away]")
  );

/** The composer a question is answered in, in the person's own words (transcript/OwnAnswer): the field in it. */
export const OWN_FIELD = '[data-slot="own-answer"] [contenteditable="true"]';

/** The option that opens it, where a question has others: Other, standing as one of them. */
export const OWN_OPTION = '[data-own-option]:not([data-slot="own-answer"] *)';

/** Where a standing question takes the keys: its options' tab stop, or its open field. */
export const QUESTION_KEYS = `[data-slot="option-group"] [tabindex="0"], [data-open-answer] ${OWN_FIELD}`;
