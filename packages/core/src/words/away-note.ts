/**
 * The note a session leaves the person while they are away (core
 * away-note.ts): the card over its composer, and the tool that writes it.
 */

import { AWAY_NOTE_TOOL } from "../away-note";

export const awayNoteWords = {
  /** The card's title. */
  title: "While you were away",
  /** Its small form's and its bar's name: behind a question on the composer's stack, and folded in the pill. */
  show: "Show the note from while you were away",
  /** Folds it to its bar on the pill. */
  minimize: "Minimize the note",
  /** The grip on its top edge on the composer's stack, read out. */
  resizeCard: "Resize the note",
  /** A Close on a note the session no longer keeps. */
  gone: "This note is no longer kept.",
  /** The tool, what it is and when to use it (hub delegation-tools.ts). */
  tool: {
    description:
      "The note over this chat's composer that the person reads when they come back. It stands until they close it, and each call replaces it whole. Use it while your presence line says they are away and something changed for them: work that landed, an answer or a decision that waits on them, a change they must know before they act.",
    note: "Markdown, a few short lines in plain words, each CawCo thing by its cawco: link (drawn as a chip): what landed, what waits on them, what changed for them. It is the whole card, so write it current, as they should read it now, carrying over what still counts from a note of yours they have not closed. An empty string takes the note down.",
    set: "Set: the person reads it over this chat's composer when they come back.",
    cleared: "Taken down: no note waits for them.",
    notAway: `Refused: the person is not away, so ${AWAY_NOTE_TOOL} keeps nothing. What they need goes in this turn's closing words.`,
  },
};
