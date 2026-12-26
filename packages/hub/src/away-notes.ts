/**
 * THE NOTE OVER THE COMPOSER ON THE PERSON'S RETURN (core away-note.ts; the
 * owner, 2026-12-18, ask_cb38fdba): a session that talks with the person
 * (roles.ts `talksWithPerson`) writes them one note while they are away
 * (`set_away_note`, delegation-tools.ts), each call replacing it. The card
 * over its composer draws that note and nothing else: the hub adds no
 * record of its own to it, and a session that wrote none draws no card.
 *
 * It stands until the person closes it or its session writes a newer one.
 * Writing to the session and going away again leave it standing: neither
 * says it was read.
 */

import type { AwayNote } from "@cawco/core/away-note";
import type { InstanceRow } from "@cawco/core/protocol";
import { awayNoteWords } from "@cawco/core/words/away-note";
import { problem } from "elysia";
import type { DbShape } from "./db";
import type { AwayStretch } from "./db/presence";

export interface AwayNotesDeps {
  readonly db: Pick<DbShape, "awayNotes">;
  /** The person's last away stretch (notifications.ts `lastStretch`). */
  readonly stretch: () => AwayStretch;
  /** Tells every screen the note standing over session `instanceId`'s composer; null once none does. */
  readonly tell: (instanceId: string, note: AwayNote | null) => void;
}

export const createAwayNotes = ({ db, stretch, tell }: AwayNotesDeps) => {
  /** Lets session `instanceId`'s note go, only while it is the one written at `at` when named, and tells every screen. */
  const drop = (instanceId: string, at?: Date): void => {
    if (db.awayNotes.drop(instanceId, at)) {
      tell(instanceId, null);
    }
  };

  return {
    /**
     * Session `row` writes its note (`set_away_note`), replacing the one it
     * wrote before; an empty one takes it down. Refused while the person is
     * not away: what they need then is the turn's closing words.
     */
    write(row: InstanceRow, note: string): string {
      const { awaySince, backAt } = stretch();
      if (!awaySince || backAt) {
        throw new Error(awayNoteWords.tool.notAway);
      }
      const words = note.trim();
      if (!words) {
        drop(row.id);
        return awayNoteWords.tool.cleared;
      }
      tell(row.id, db.awayNotes.write(row.id, words, awaySince, new Date()));
      return awayNoteWords.tool.set;
    },
    /**
     * The person put session `instanceId`'s card away as it stood when its
     * note was written at `at`: a note written since stands.
     */
    putAway(instanceId: string, at: number) {
      const standing = db.awayNotes.on(instanceId);
      if (!standing) {
        return problem(404, {
          code: "away-note-gone",
          detail: awayNoteWords.gone,
        });
      }
      drop(instanceId, new Date(at));
      return { putAway: standing.at === at };
    },
    /** The note standing over session `instanceId`'s composer, or null (its page's server load). */
    on(instanceId: string): AwayNote | null {
      return db.awayNotes.on(instanceId);
    },
    /** Every note standing over a session's composer (the dashboard's greeting). */
    standing(): AwayNote[] {
      return db.awayNotes.all();
    },
  };
};

export type AwayNotes = ReturnType<typeof createAwayNotes>;
