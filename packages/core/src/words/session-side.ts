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
  changedFiles: "Files changed",
  /** How many files changed, over the tree. */
  filesChanged: (count: number) =>
    count === 1 ? "1 file changed" : `${count} files changed`,
  /** The branch the changes are counted against. */
  against: (ref: string) => `against ${ref}`,
  /** A file's state where it is not simply changed. */
  fileAdded: "new file",
  fileDeleted: "deleted",
  /** The changed files' index, by their folders. */
  index: "Changed files",
  /** No file differs from the base. */
  noneChanged: (ref: string) => `No files changed against ${ref}`,
  /** A file whose lines git doesn't count. */
  binary: "binary",
  binaryFile: "This file is binary: it has no lines to compare.",
  reading: "Reading the file…",
  /** Expand's way back (Split `backLabel`). */
  backToConversation: "Back to conversation",
};
