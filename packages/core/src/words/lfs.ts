/**
 * Large files, to a delegate and on the dashboard, in Needs you (home/NeedsCard.svelte): an
 * LFS server a checkout named that the project never declared. The app
 * draws it not, so these are not written into it (scripts/words-swift.ts).
 */
export const lfsWords = {
  refusedTitle: "Large files left as pointers",
  /** Its line: the server, and where to declare it. */
  refusedLine: (endpoint: string) =>
    `A repository's .lfsconfig keeps its large files at ${endpoint}, a server this project is not set to use, so nothing was fetched from there. If the files belong there, set it as the Custom server under Git LFS in the project's settings.`,
  /** A delegate's, of a workspace cut from a repository that only a session named. */
  pointers:
    "The large files of this repository are pointers in your folder. Run `git lfs pull` for those you need.",
  dismiss: "Dismiss",
  dismissing: "Dismissing…",
};
