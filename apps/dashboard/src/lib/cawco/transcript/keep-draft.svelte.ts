/**
 * A draft across a reload and across tabs: read back once its key is known,
 * then written as it changes, at most every 250ms, and at once when the page
 * is put away, a reload this tab does itself is about to run
 * (`keepsDrafts`), or the key goes. A session's pane keeps its
 * conversation's draft under the session's id; New session keeps its first
 * prompt under one of its own.
 *
 * Each tab keeps its own (kept-drafts.ts). Where it has none, the draft a
 * gone tab left there is in the field at once, never waiting to hear from
 * the other tabs; should its tab be open after all, slow to say so or back
 * from a reload, the words go back to it, unless they were changed here.
 *
 * Nothing is written until the read has landed: the empty draft a surface
 * starts with must not replace the stored one. Words typed while the read
 * was in flight are the newer ones, and stand.
 *
 * Call while a component initialises: the keeping lives as long as it does.
 */

import { detach } from "@cawco/core/detach";
import { untrack } from "svelte";
import { giveDraftBack, openDraft, saveDraft } from "../draft-store";
import { keepsDrafts } from "../reload.svelte";
import { onHere, onTaken } from "../tabs";
import type { ComposerDraft, DraftContent } from "./composer-draft.svelte";

const EMPTY: DraftContent = {
  text: "",
  images: [],
  texts: [],
  files: [],
  canvas: null,
};

export function keepDraft(
  draft: ComposerDraft,
  key: () => string | null,
  {
    offers = () => true,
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
  /** The key the draft is read and written under; null while there is none. */
  let kept = $state<string | null>(null);
  /** The tab the draft was taken from, and the draft as it came: the same still, it goes back when that tab turns up. */
  let taken: { as: string; from?: string } | null = null;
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

  /** The words under `id` are another tab's after all: they leave the field as they came, `end` ending this tab's copy. Changed here since, they stay. */
  function letGo(id: string, end: () => Promise<void>): void {
    const same = taken && JSON.stringify(draft.keep) === taken.as;
    taken = null;
    if (!same || (kept && kept !== id)) {
      return;
    }
    draft.fill({ ...EMPTY });
    clearTimeout(timer);
    timer = undefined;
    unwritten = null;
    detach(end(), "letGo");
  }

  /** Another tab may have taken them first. */
  async function letGoUnless(mine: Promise<boolean>, id: string) {
    if (!(await mine)) {
      letGo(id, () => saveDraft(id, EMPTY));
    }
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
        openDraft(id, () => live && offers() && !draft.hasContent, was()).then(
          (opened) => {
            if (!live) {
              return;
            }
            taken = null;
            if (opened && !draft.hasContent) {
              draft.fill(opened.content);
              const { from } = opened;
              taken = { as: JSON.stringify(draft.keep), from };
              detach(letGoUnless(opened.mine, id), "letGoUnless");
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
        "openDraft"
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
    const offHere = onHere((tab) => {
      const id = kept;
      if (id && taken?.from === tab) {
        letGo(id, () => giveDraftBack(id));
      }
    });
    const offTaken = onTaken(() => {
      unwritten = draft.keep;
      detach(write(), "write");
    });
    return () => {
      offHere();
      offTaken();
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
        detach(saveDraft(kept, EMPTY), "saveDraft");
      }
    },
  };
}
