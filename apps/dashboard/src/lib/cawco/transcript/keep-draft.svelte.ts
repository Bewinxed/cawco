/**
 * A draft kept while the component that calls this lives, in the box `key`
 * names, null while there is none (draft-keeping.ts): a session's pane keeps
 * its conversation's draft under the session's id, New session its first
 * prompt under one of its own. Call while a component initialises.
 */

import { untrack } from "svelte";
import { track } from "#lib/platform/track.js";
import { DraftKeeping } from "../draft-keeping";
import { composerDrafts } from "../draft-store";
import type { ComposerDraft, DraftContent } from "./composer-draft.svelte";

export function keepDraft(
  draft: ComposerDraft,
  key: () => string | null,
  {
    offers,
    was = () => null,
    words = () => "",
  }: {
    /** Whether a draft a gone tab left under the key is one for this surface as it opens. */
    offers?: () => boolean;
    /** The key this tab kept the draft under before `key`'s was one for every tab. */
    was?: () => string | null;
    /** The words the draft opens with where the store holds none (dropped for room, or no database). */
    words?: () => string;
  } = {}
): {
  /** The draft is done with (sent, or dismissed): its stored copy goes now. */
  discard: () => void;
} {
  let keeping: DraftKeeping<DraftContent> | null = null;

  $effect(() => {
    const box = key();
    if (!box) {
      return;
    }
    return untrack(() => {
      const mine = new DraftKeeping(composerDrafts, draft, box, {
        offers,
        was: was(),
      });
      keeping = mine;
      mine.opened.then(() => {
        if (keeping === mine && !draft.hasContent) {
          draft.text = words();
        }
      });
      return () => {
        mine.stop();
        keeping = null;
      };
    });
  });

  $effect(() => {
    // `keep` reads every stored piece, notes and attachments deeply, so any
    // change to them lands here and schedules a write.
    track(draft.keep, key());
    keeping?.changed();
  });

  return { discard: () => keeping?.end() };
}
