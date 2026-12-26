/**
 * THE NOTE OVER THE COMPOSER ON THE PERSON'S RETURN (the owner, 2026-12-18,
 * ask_cb38fdba, "Agent writes it all"): what a session that talks with the
 * person chose to tell them while they were away, in its own words, through
 * {@link AWAY_NOTE_TOOL} (hub away-notes.ts). The card over the session's
 * composer draws it whole and nothing else: the hub adds nothing to it, and
 * a session that wrote none draws no card.
 *
 * One note a session: each call replaces it. It stands until the person
 * closes it or the session writes a newer one. They can fold it to its bar
 * on the composer, and their message to the session folds it so (dashboard
 * minimized.svelte.ts).
 *
 * A module of its own: injected.ts, whose presence line names the tool,
 * loads while harness.ts does (as no-reply.ts).
 */

/** The CawCo tool a session writes the note with, while the person is away. */
export const AWAY_NOTE_TOOL = "set_away_note";

/** A session's note, as the hub serves it to the dashboard. */
export interface AwayNote {
  /** When it was last written, ms epoch on the hub's clock: what the card's Close names it by. */
  at: number;
  instanceId: string;
  /** Markdown, its `cawco:` links drawn as chips. */
  note: string;
  /** When the person went away, the stretch it was written in, ms epoch on the hub's clock. */
  since: number;
}
