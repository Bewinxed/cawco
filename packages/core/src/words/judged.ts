/**
 * What the hub says on a task when a landed attempt's acceptance lines are
 * settled on its own statement of them (hub dispatch.ts `acceptanceOf`),
 * what its brief keeps of the comments, and how the task then shows that
 * attempt (hub tasks.ts `endedHowOf`).
 */
export const judgedWords = {
  /** A brief's comments, cut to the newest: how many older ones it leaves out. */
  olderComments: (count: number): string =>
    `${count} older ${count === 1 ? "comment is" : "comments are"} in the task file.`,
  /** The comment on the task when its attempt stated acceptance lines unmet: one `- ` line each, with its evidence. */
  statedUnmet: (attempt: string, lines: string): string =>
    `Unmet criteria reported in ${attempt}:\n\n${lines}`,
  /** How an attempt that stated acceptance lines unmet ended, beside it on the task. */
  unmetHow: "Unmet acceptance criteria",
} as const;
