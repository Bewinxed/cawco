/**
 * What a conversation's own pane says (tsk-710): the pane beside a
 * conversation that holds what its session has besides its conversation:
 * its preview, its changes and where they go, what it made, its plan and
 * its delegates, and a task stood beside it.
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
  session: "Session",
  task: "Task",
  /** The Session tab's views. */
  made: "Files",
  plan: "Plan",
  delegates: "Delegates",
  /** Where the changes go. */
  pulls: "Pull requests",
  files: "Files changed",
  /** How many files changed, over the tree. */
  filesChanged: (count: number) =>
    count === 1 ? "1 file changed" : `${count} files changed`,
  /** The branch the changes are counted against. */
  against: (ref: string) => `against ${ref}`,
  /** A file whose lines git doesn't count. */
  binary: "binary",
  binaryFile: "This file is binary: it has no lines to compare.",
  reading: "Reading the file…",
  backToChanges: "Back to the changes",
  /** Expand's way back (Split `backLabel`). */
  backToConversation: "Back to conversation",
};
