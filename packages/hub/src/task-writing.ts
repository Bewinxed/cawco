/**
 * What the person writes on a task, piece by piece: a comment, a to-do they
 * add, the task itself. The pieces wait on the task (db `task_input`), then
 * go as one trigger or are held as one on the project (`held_triggers`), and
 * the brief of a session started on the task says some of them
 * ({@link BriefSays}).
 */
import { attachedLines } from "@cawco/core/comments/deliver";
import { commentParts } from "@cawco/core/task-comment-files";
import { CarriedFiles } from "./carried-files";
import type { TaskPiece } from "./db/stored-types";
import type { Carried } from "./trigger-event";

/** Whether the brief of a session started on a task says `piece`: that session is told it there, and nowhere again. */
export type BriefSays = (piece: TaskPiece) => boolean;

/** The person's comment `entry` as a message says it: their words, then a line for each thing it carries, which `files` takes along. */
export const commentSaid = (entry: string, files: CarriedFiles): string => {
  const { attachments, words } = commentParts(entry);
  files.add(attachments);
  return [words, ...attachedLines(attachments, files.rides)]
    .filter(Boolean)
    .join("\n");
};

/** What the person wrote of comments `entries`: their words, and nothing of one that is files alone. */
export const wordsOf = (entries: readonly string[]): string[] =>
  entries.map((entry) => commentParts(entry).words).filter(Boolean);

/** `pieces`, in order, as a trigger on the task named `link` says them: what happened, the words verbatim, which of those are the person's, and the pictures and files that came with them. */
export const writingOf = (
  link: string,
  pieces: readonly TaskPiece[]
): { carried?: Carried; delta: string; personSaid: string[]; what: string } => {
  const said = (kind: TaskPiece["kind"]): string[] =>
    pieces.flatMap((one) => (one.kind === kind ? [one.text] : []));
  const comments = said("comment");
  const files = new CarriedFiles();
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
  const delta = [
    ...comments.map((entry) => commentSaid(entry, files)),
    ...acts,
  ].join("\n\n");
  return {
    what,
    delta,
    personSaid: [...wordsOf(comments), ...todos],
    ...(files.carried ? { carried: files.carried } : {}),
  };
};
