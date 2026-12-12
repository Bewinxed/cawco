/**
 * What the session's own pane says (shaping, tsk-710): the pane beside a
 * conversation that holds what the session has besides its conversation,
 * its preview, the files it changed, its plan, its delegates, its pull
 * requests and its artifacts.
 */
export const sessionSideWords = {
  /** The pane, read out. */
  label: "This session",
  hide: "Hide this session's panel",
  show: "Show this session's panel",
  back: "Back",
  preview: "Preview",
  /** The tab beside the preview's: everything else the session holds. */
  session: "Session",
  changes: "Changes",
  plan: "Plan",
  delegates: "Delegates",
  pulls: "Pull requests",
  artifacts: "Artifacts",
  /** A kind with nothing in it yet, on one line in its own place. */
  noPreview: "Nothing to preview yet",
  noChanges: "No files changed yet",
  noPlan: "No plan yet",
  noDelegates: "No delegates started",
  noPulls: "No pull request opened",
  noArtifacts: "No artifacts made",
  openInTab: "Open in a new tab",
  /** A pull request's checks. */
  checksPassed: (passed: number, all: number) =>
    `${passed} of ${all} checks passed`,
  checkRunning: "Running",
  checkPassed: "Passed",
  checkFailed: "Failed",
  /** More rows than a card shows. */
  more: (count: number) => `${count} more`,
};
