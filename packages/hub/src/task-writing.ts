/**
 * What the person writes on a task, piece by piece: a comment, a to-do they
 * add, the task itself. The pieces wait on the task (db `task_input`), then
 * go as one trigger or are held as one on the project (`held_triggers`), and
 * the brief of a session started on the task says some of them
 * ({@link BriefSays}).
 */
import type { TaskPiece } from "./db/stored-types";

/** Whether the brief of a session started on a task says `piece`: that session is told it there, and nowhere again. */
export type BriefSays = (piece: TaskPiece) => boolean;

/** `pieces`, in order, as a trigger on the task named `link` says them: what happened, the words verbatim, and which of those are the person's. */
export const writingOf = (
  link: string,
  pieces: readonly TaskPiece[]
): { delta: string; personSaid: string[]; what: string } => {
  const said = (kind: TaskPiece["kind"]): string[] =>
    pieces.flatMap((one) => (one.kind === kind ? [one.text] : []));
  const comments = said("comment");
  const todos = said("todo").map((text) => `- ${text}`);
  const added = said("task").length > 0;
  const acts = [
    ...(added ? [`They added the task ${link} at the board.`] : []),
    ...(todos.length > 0
      ? [
          `They added ${todos.length === 1 ? "a to-do" : `${todos.length} to-dos`} to ${link}:\n${todos.join("\n")}`,
        ]
      : []),
  ];
  let what = `The person added to-dos to ${link}.`;
  if (comments.length > 0) {
    what =
      comments.length === 1
        ? `The person commented on ${link}.`
        : `The person commented ${comments.length} times on ${link}, in order.`;
  } else if (added) {
    what = `The person added ${link}.`;
  }
  return {
    what,
    delta: [...comments, ...acts].join("\n\n"),
    personSaid: [...comments, ...todos],
  };
};
