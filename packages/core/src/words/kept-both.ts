/**
 * What CawCo says when the person and an agent both changed one binary file
 * and both copies were kept (core kept-both.ts). Placeholders until the
 * project's copy pass decides them (tsk-587 D9).
 */
export const keptBothWords = {
  /**
   * What the copy that stood at the path before the incoming change is named
   * by, after the file's own name: `report (your copy).docx`. Written into a
   * shell script, so it holds no quote, `$`, `%`, backslash or backtick.
   */
  copySuffix: "your copy",
  /** Needs you's second line for such a task. */
  needsWant: "Both copies are kept: pick which goes on",
  /** A task that asks the person which copy goes on. */
  taskTitle: (name: string) => `Pick which copy of ${name} goes on`,
  /** The task's description: both copies, the commit that kept them, and the session whose change it was. */
  taskDescription: (kept: {
    commit: string;
    copy: string;
    path: string;
    session: string;
  }) =>
    [
      `You and an agent both changed \`${kept.path}\`. Both copies are kept:`,
      "",
      `- \`${kept.path}\`: the agent's change, from ${kept.session}.`,
      `- \`${kept.copy}\`: the copy that stood there before it.`,
      "",
      `They were kept in commit ${kept.commit}. Delete the one that should not go on, or keep both.`,
    ].join("\n"),
};
