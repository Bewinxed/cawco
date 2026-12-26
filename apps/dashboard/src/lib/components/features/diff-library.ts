/**
 * What draws a diff: the library's renderer on the house's setup of it
 * (diff-theme.svelte.ts), loaded where a diff is first drawn (LateModule). A
 * conversation draws one only when an edit's card is open, and the renderer
 * (its highlighter, its HTML writer) was about 100 of the modules a session
 * page ran before its first frame. The library's parser comes by its own files
 * (`@pierre/diffs/parse-file`, `/parse-patch`: vite.config.ts), so a change
 * is read, and its room kept (DiffRuler), before this is in.
 */
export const diffLibrary = () =>
  Promise.all([import("@pierre/diffs"), import("./diff-theme.svelte")]).then(
    ([diffs, theme]) => ({
      houseDiff: theme.houseDiff,
      isHighlighterLoaded: diffs.isHighlighterLoaded,
    })
  );

export type DiffLibrary = Awaited<ReturnType<typeof diffLibrary>>;
