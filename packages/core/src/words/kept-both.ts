/**
 * What CawCo says when two sides changed one binary file and both copies
 * were kept (core kept-both.ts). Each copy is named after whoever made it:
 * the person, a CawCo session, or anyone else by their name. Placeholders
 * until the project's copy pass decides them (tsk-587 D9).
 */
import { type FileToucher, repositoryFileHref } from "../file-history";

/** Who made a copy, as the task's lines name them. */
const madeBy = (by: FileToucher): string => {
  switch (by.kind) {
    case "person":
      return "your change";
    case "session":
      return `the change from [${by.title ?? `session ${by.instanceId.slice(0, 8)}`}](${by.url})`;
    case "other":
      return `${by.name}'s change`;
  }
};

export const keptBothWords = {
  /**
   * What the copy that stood at the path before the incoming change is
   * named by, after the file's own name, by who made it:
   * `report (your copy).docx`, `report (copy from session 0c4b0888).docx`,
   * `report (copy by Dana Reyes).docx`. Written into a shell script, so none
   * holds a quote, `$`, `%`, backslash or backtick beyond the name it is
   * given (core kept-both.ts checks).
   */
  copySuffix: {
    person: "your copy",
    /** `session` is the first characters of the session's id. */
    session: (session: string) => `copy from session ${session}`,
    /** `name` is the commit author's name, cut to letters, digits, spaces and `._-`. */
    other: (name: string) => `copy by ${name}`,
  },
  /** Needs you's second line for such a task. */
  needsWant: "Both copies are kept: pick which goes on",
  /** A task that asks the person which copy goes on. */
  taskTitle: (name: string) => `Pick which copy of ${name} goes on`,
  /** The task's description: both copies with who made each, and the commit that kept them. */
  taskDescription: (kept: {
    commit: string;
    copy: string;
    copyBy: FileToucher;
    path: string;
    pathBy: FileToucher;
    projectId: string;
  }) => {
    const opens = (path: string) =>
      `[\`${path}\`](${repositoryFileHref(kept.projectId, path)})`;
    return [
      `Two sides changed \`${kept.path}\`. Both copies are kept:`,
      "",
      `- ${opens(kept.path)}: ${madeBy(kept.pathBy)}.`,
      `- ${opens(kept.copy)}: ${madeBy(kept.copyBy)}, which stood there before it.`,
      "",
      `They were kept in commit ${kept.commit}. Open the first to keep both or put the other in its place.`,
    ].join("\n");
  },
};
