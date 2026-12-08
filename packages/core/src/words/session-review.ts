/**
 * What a project's session review says (hub routines.ts, target `review`;
 * the project-review skill): its routine, its setting in Project details,
 * and the brief each run reads.
 */

export const sessionReviewWords = {
  /** Its routine's name, on Routines and as each run's session is named. */
  name: "Session review",
  /** Its routine's task, as its description reads. */
  said: "Reads the sessions you wrote in since the last review, with the project's rules and decisions, and puts rule changes and findings to you on one decision page. Nothing changes until you send it.",

  /** The switch: its scheduled runs on or off; a review you ask Caw for runs either way. */
  on: "Review on a schedule",
  /** Under the switch: what a review brings, and that it waits on the person. */
  onLine: "Nothing changes until you send it",
  model: "Model",
  effort: "Effort",
  /** The effort a run sends when none is chosen: the harness's own. */
  effortDefault: "Default",
  /** A change the hub refused: under its control, with Retry change. */
  refused: "Couldn't save this setting",

  /** Refused: a project not set up has no rules to review. */
  notSetUp: (project: string) =>
    `${project} is not set up yet: set it up first, and a review has its rules to read.`,
  /** A run of the hub's own routine is the hub's: its target stays. */
  targetStays:
    "The session review routine is the hub's: its target stays review.",

  /** A scheduled run with nothing new: skipped, and no model asked. */
  quiet: "No session you wrote in since the last review.",

  /** The brief a run reads after the skill's prompt: the window, then its sessions. */
  brief: {
    since: (at: string | null) =>
      at === null
        ? "This is the project's first review: read from its first session."
        : `The last review ran ${at}: read what came after it.`,
    sessions: (count: number) =>
      count === 0
        ? "The person wrote in no session since then; they asked for this review, so read the rules and decisions alone."
        : `The person wrote in ${count} ${count === 1 ? "session" : "sessions"} since then, newest first:`,
    session: (link: string, at: string) => `- ${link}, last written ${at}`,
  },
};
