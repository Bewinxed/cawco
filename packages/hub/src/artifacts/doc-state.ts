/**
 * What an artifact's doc says of the person's choices and their last Send,
 * read from the doc alone: below the writer of its log (docs.ts) and what
 * reads its facts (facts.ts) both.
 */
import type { ChoiceEntry } from "@cawco/core/choices";
import { docMeta } from "@cawco/core/doc-meta";
import { TUNED_MAP, tunedEntryOf } from "@cawco/core/tuned";
import type { Doc } from "yjs";

/**
 * An artifact's choices as everything reads them: its doc's `state`, and a
 * component's tuned timing (the doc's `tuned` map, core tuned.ts) as the one
 * `tuned` entry, so it goes with a Send as a pick does (a value he is
 * trying out, never an answer by itself: core `answersIn`).
 */
export const stateOf = (doc: Doc): Record<string, ChoiceEntry> => {
  const state = Object.fromEntries(doc.getMap<ChoiceEntry>("state").entries());
  const tuned = tunedEntryOf(doc.getMap(TUNED_MAP).toJSON());
  return tuned ? { ...state, tuned } : state;
};

export const metaOf = (doc: Doc) => {
  const meta = docMeta(doc);
  const sentAt = meta.get("sentAt") ?? null;
  return {
    pageHash: meta.get("pageHash") ?? null,
    sentAt,
    ...(sentAt === null
      ? {}
      : {
          sentBy: meta.get("sentBy") ?? ("person" as const),
        }),
  };
};
