/**
 * What a conversation's own pane says (tsk-710): the pane beside a
 * conversation that holds what its session has besides its conversation:
 * its preview, its changes and where they go, its library, and a task stood
 * beside it.
 */
export const sessionSideWords = {
  /** The pane's switch, read out. */
  label: "This session",
  /** The toggle that opens or puts away the pane, on the bar. */
  hide: "Hide this session's pane",
  show: "Show this session's pane",
  /** Its tabs. */
  preview: "Preview",
  changes: "Changes",
  library: "Library",
  task: "Task",
  /** Where the changes go. */
  pulls: "Pull requests",
  /** The two faces of Changes where they take turns: the changed files' tree, and their diffs. */
  faces: "Files or diffs",
  files: "Files",
  diffs: "Diffs",
  /** The files' column beside the diffs, put away or back. */
  hideFiles: "Hide files",
  showFiles: "Show files",
  /** How many files changed; how many of them the filter leaves. */
  fileCount: (count: number) => (count === 1 ? "1 file" : `${count} files`),
  fileCountOf: (shown: number, all: number) => `${shown} of ${all} files`,
  viewedCount: (count: number) => `${count} viewed`,
  /** The branch the changes are counted against. */
  against: (ref: string) => `Against ${ref}`,
  /** The field that narrows the tree. */
  findFile: "Find a file",
  noneFound: "No file matches",
  /** The filter over the tree and the diffs. */
  filter: "Filter files",
  hideViewed: "Hide viewed",
  shows: "Show",
  fileTypes: "File type",
  noType: "No extension",
  noneLeft: "No files left to show",
  /** What happened to a file. */
  status: {
    added: "New",
    modified: "Changed",
    renamed: "Renamed",
    deleted: "Deleted",
  },
  /** A file whose lines nobody reads one by one. */
  binary: "Binary",
  lockfile: "Lockfile",
  generated: "Generated",
  viewed: "Viewed",
  /** Moving through the diffs, and what is done to the file they stand at. */
  nextChange: "Next change",
  previousChange: "Previous change",
  nextFile: "Next file",
  previousFile: "Previous file",
  markViewed: "Mark viewed",
  markNotViewed: "Mark not viewed",
  /** A file's lines past its last change, opened by a press. */
  moreLines: "More lines",
  foldAll: "Fold all",
  unfoldAll: "Unfold all",
  more: "More",
  /** The changed files' tree. */
  index: "Changed files",
  /** No file differs from the base. */
  noneChanged: (ref: string) => `No files changed against ${ref}`,
  reading: "Reading the changes…",
  /** The changes could not be read: what happened, over Try again. */
  unread: "The changes didn't load",
  gitFailed: (exitCode: number) =>
    `Git couldn't read them in the session's folder (exit ${exitCode}).`,
  tooLarge: "Too much changed to show here",
  tooLargeLine: (mb: number) =>
    `The whole change is over ${mb} MB. Review it with git in the session's folder.`,
  machineBehind: (machine: string) =>
    `${machine} runs an older CawCo, which can't send its changes. Update CawCo there.`,
  /** Expand's way back (Split `backLabel`). */
  backToConversation: "Back to conversation",
};
