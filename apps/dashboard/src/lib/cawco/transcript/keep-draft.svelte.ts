/**
 * A draft across a reload: read back once its key is known, then written as
 * it changes, at most every 250ms, and at once when the page is put away, a
 * reload this tab does itself is about to run (`keepsDrafts`), or the key
 * goes. A session's pane keeps its conversation's draft under the session's
 * id; New session keeps its first prompt under this tab's own key.
 *
 * Nothing is written until the read has landed: the empty draft a surface
 * starts with must not replace the stored one. Words typed while the read
 * was in flight are the newer ones, and stand.
 *
 * Call while a component initialises: the keeping lives as long as it does.
 */

import { detach } from "@cawco/core/detach";
import { untrack } from "svelte";
import { loadDraft, saveDraft } from "../draft-store";
import { keepsDrafts } from "../reload.svelte";
import type { ComposerDraft, DraftContent } from "./composer-draft.svelte";

export function keepDraft(
  draft: ComposerDraft,
  key: () => string | null,
  /** The words the draft opens with where the store holds none (dropped for room, or no database). */
  words: () => string = () => ""
): {
  /** The draft is done with (sent, or dismissed): its stored copy goes now. */
  discard: () => void;
} {
  /** The key the draft is read and written under; null while there is none. */
  let kept = $state<string | null>(null);
  /** The draft as it should be stored, waiting for the next write. */
  let unwritten: DraftContent | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  /** Writes what is waiting; resolves once it is stored. */
  function write(): Promise<void> {
    clearTimeout(timer);
    timer = undefined;
    if (!(unwritten && kept)) {
      return Promise.resolve();
    }
    const next = unwritten;
    unwritten = null;
    return saveDraft(kept, next);
  }

  $effect(() => {
    const id = key();
    if (!id) {
      return;
    }
    let live = true;
    const orWords = () => {
      if (!draft.hasContent) {
        draft.text = words();
      }
    };
    untrack(() => {
      detach(
        loadDraft(id).then(
          (stored) => {
            if (!live) {
              return;
            }
            if (stored && !draft.hasContent) {
              draft.fill(stored);
            }
            orWords();
            kept = id;
          },
          () => {
            // No database: drafts do not start, so nothing is ever written.
            if (live) {
              orWords();
            }
          }
        ),
        "loadDraft"
      );
    });
    return () => {
      live = false;
      // The key goes: what waits to be written lands under it. Not the
      // draft read here: a teardown reads state as it stood before the
      // change that ended it, so a draft emptied in the same breath would
      // be written back whole (`discard` is how a surface lets one go).
      if (kept === id) {
        detach(write(), "write");
        kept = null;
      }
    };
  });

  $effect(() => {
    if (!kept) {
      return;
    }
    // `keep` reads every stored piece, notes and attachments deeply, so any
    // change to them lands here and schedules a write.
    unwritten = draft.keep;
    timer ??= setTimeout(write, 250);
  });

  $effect(() => {
    // The page put away, which a reload and a navigation away pass through
    // as well as iOS putting a Home Screen app in the background, where it
    // may close the app with no pagehide.
    const hidden = (): void => {
      if (document.hidden) {
        detach(write(), "write");
      }
    };
    document.addEventListener("visibilitychange", hidden);
    const release = keepsDrafts(write);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      release();
    };
  });

  return {
    discard: () => {
      clearTimeout(timer);
      timer = undefined;
      unwritten = null;
      if (kept) {
        detach(
          saveDraft(kept, {
            text: "",
            images: [],
            texts: [],
            files: [],
            canvas: null,
          }),
          "saveDraft"
        );
      }
    },
  };
}
