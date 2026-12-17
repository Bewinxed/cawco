/**
 * What a session's Changes is built on, Pierre's file tree
 * (`@pierre/trees`) and diff list (`@pierre/diffs`, its CodeView on the
 * house theme, features/diff-theme.svelte.ts), loaded as Changes is first
 * shown: no other page runs them before its first frame.
 */
import { sessionSideWords } from "@cawco/core/words/session-side";

export const changesLibrary = () =>
  Promise.all([
    import("@pierre/trees"),
    import("@pierre/diffs"),
    import("#lib/components/features/diff-theme.svelte.js"),
  ]).then(([trees, diffs, theme]) => {
    // The list's own sentence for lines a patch doesn't count is a guess
    // ("More unchanged context may be available").
    diffs.i18n.set({
      messages: { unknownUnmodifiedLines: sessionSideWords.moreLines },
    });
    return {
      FileTree: trees.FileTree,
      /** The slot of a file's head in its element. */
      headSlot: diffs.CUSTOM_HEADER_SLOT_ID,
      houseReview: theme.houseReview,
      prepareFileTreeInput: trees.prepareFileTreeInput,
      processFile: diffs.processFile,
    };
  });

export type ChangesLibrary = Awaited<ReturnType<typeof changesLibrary>>;
