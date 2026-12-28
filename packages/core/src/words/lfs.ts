/**
 * Large files, to a delegate and on the dashboard, in Needs you (home/NeedsCard.svelte): an
 * LFS server a checkout named that the project never declared. The app
 * draws it not, so these are not written into it (scripts/words-swift.ts).
 */
export const lfsWords = {
  refusedTitle: "Large files left as pointers",
  /** Its line: the server, and where to declare it; of a repository only a session named, which gets nothing the project declared, where to start instead. */
  refusedLine: (endpoint: string, isForeign: boolean) =>
    isForeign
      ? `A repository that a session brought in keeps its large files at ${endpoint}, so nothing was fetched from there. If the work needs them, start it from your own checkout of that repository.`
      : `A repository's .lfsconfig keeps its large files at ${endpoint}, a server this project is not set to use, so nothing was fetched from there. If the files belong there, set it as the Custom server under Git LFS in the project's settings.`,
  /** A delegate's, of a workspace cut from a repository that only a session named, whose `.lfsconfig` names a public server. */
  elsewhere: (endpoint: string) =>
    `This repository keeps its large files at ${endpoint}, and they are pointers in your folder. Run \`git lfs pull\` for those you need: it works if that server is open to everyone.`,
  /** The same, where a pull of its own reaches no server that has them. */
  notGiven: (count: number) =>
    `${count} large ${count === 1 ? "file of this repository is a pointer" : "files of this repository are pointers"} in your folder: read without a login, ${count === 1 ? "it" : "they"} did not come. If you need ${count === 1 ? "it" : "them"}, say in your report that the work has to start from the person's own checkout of the repository.`,
  /** A delegate's, on a machine without git-lfs. */
  notInstalled:
    "The large files of this repository are pointers in your folder: Git LFS is not installed on this machine. If you need them, say so in your report.",
  dismiss: "Dismiss",
  dismissing: "Dismissing…",
};
