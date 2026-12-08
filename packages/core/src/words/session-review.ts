/**
 * What a project's session review says (hub routines.ts, target `review`;
 * the project-review skill): its routine, its setting in Project details,
 * and the brief each run reads.
 */

export const sessionReviewWords = {
  /** Its routine's name, on Routines and as each run's session is named. */
  name: "Session review",
  /** Its routine's task, as its description reads. */
  said: "Reviews sessions you wrote in since the last run and proposes rule changes and suggestions on one decision page.",

  /** The switch: its scheduled runs on or off; a review you ask Caw for runs either way. */
  on: "Run on a schedule",
  model: "Model",
  effort: "Effort",
  /** The effort a run sends when none is chosen: the harness's own. */
  effortDefault: "Default",
  /** A change the hub refused: under its control, with Retry change. */
  refused: "Couldn't save this setting",

  /** Refused: a project not set up has no rules to review. */
  notSetUp: (project: string) => `${project} is not set up yet.`,
  /** A run of the hub's own routine is the hub's: its target stays. */
  targetStays: "Session review is built in; its target stays review.",

  /** A scheduled run with nothing new: skipped, and no model asked. */
  quiet: "No new sessions since the last review.",

  /** The brief a run reads after the skill's prompt: the window, then its sessions. */
  brief: {
    since: (at: string | null) =>
      at === null
        ? "First review: read from the first session."
        : `Last review ran ${at}: read sessions after it.`,
    sessions: (count: number) =>
      count === 0
        ? "No sessions since then; review the rules and decisions only."
        : `${count} ${count === 1 ? "session" : "sessions"} since then, newest first:`,
    session: (link: string, at: string) => `- ${link}, last written ${at}`,
  },
};
