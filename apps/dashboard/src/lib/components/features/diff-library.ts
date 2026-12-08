/**
 * The diff library and the house's setup of it (diff-theme.svelte.ts),
 * loaded where a diff is first drawn. A conversation draws a diff only when
 * an edit's card is open, and the library's renderer (its highlighter, its
 * HTML writer) was about 100 of the modules a session page ran before its
 * first frame. The views that draw a diff await it at the top of their
 * script, so the server draws one that stands open, and the page keeps the
 * server's while it loads. A call's patch is parsed here too (FileDiffs),
 * so nothing outside a drawn diff imports the library.
 */
export const diffLibrary = () =>
  Promise.all([import("@pierre/diffs"), import("./diff-theme.svelte")]).then(
    ([diffs, theme]) => ({
      houseDiff: theme.houseDiff,
      isHighlighterLoaded: diffs.isHighlighterLoaded,
      parseDiffFromFile: diffs.parseDiffFromFile,
      parsePatchFiles: diffs.parsePatchFiles,
    })
  );
