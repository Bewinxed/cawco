/**
 * Each open conversation's draft, for the page's life: a pane let go while
 * its tab stays (PaneHost `lastKept`) and built again takes the draft it
 * had, its words, files and notes as they stood, with nothing to read back.
 * Let go of with its tab (PaneHost). In the browser alone: a server draws
 * many readers' pages.
 */
import { ComposerDraft } from "../transcript/composer-draft.svelte";

export const keptDrafts = new Map<string, ComposerDraft>();

/** `id`'s draft, made the first time its pane asks. */
export function keptDraft(id: string): ComposerDraft {
  let draft = keptDrafts.get(id);
  if (!draft) {
    draft = new ComposerDraft();
    keptDrafts.set(id, draft);
  }
  return draft;
}
