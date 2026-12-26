/**
 * What the person wrote on an artifact's questions, as its Send tells the
 * session beside "read them": each note, or answer in their own words, they
 * changed since the session last had the page, word for word, with the
 * pictures and files on it, which go along. Their picks the session reads
 * itself (`artifact_read`).
 */
import type { ChoiceEntry } from "@cawco/core/choices";
import { wroteLine, wroteLinesOf } from "@cawco/core/words/comment-lines";
import { commentParts } from "@cawco/core/words-with-files";
import { CarriedFiles } from "../carried-files";
import type { Carried, TriggerEvent } from "../trigger-event";

export interface NotesSaid {
  carried?: Carried;
  /** One section a question; "" when they wrote on none. */
  text: string;
}

/** The notes of `state` under `keys`, a question named by `asked`. */
export const notesSaid = (
  state: Readonly<Record<string, ChoiceEntry>>,
  keys: Iterable<string>,
  asked: (key: string) => string
): NotesSaid => {
  const files = new CarriedFiles();
  const text = [...new Set(keys)]
    .flatMap((key) => {
      const note = state[key]?.note?.trim();
      if (!note) {
        return [];
      }
      const { attachments, words } = commentParts(note);
      return [
        `## On ${asked(key)}\n${files.said(words ? wroteLine(words) : "", attachments)}`,
      ];
    })
    .join("\n\n");
  const { carried } = files;
  return { text, ...(carried ? { carried } : {}) };
};

/** `notes` after `lead`, what the hub says of the page, as a trigger on it says them. */
export const notesDelta = (
  lead: string,
  { carried, text }: NotesSaid
): Pick<TriggerEvent, "carried" | "delta" | "personSaid"> => ({
  ...(carried ? { carried } : {}),
  delta: [lead, text].filter(Boolean).join("\n\n"),
  personSaid: wroteLinesOf(text),
});
