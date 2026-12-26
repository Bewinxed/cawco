/**
 * The pictures and files a comment on a task carries, as its entry in the
 * task's file holds them (hub task-file.ts `## Comments`): a list after its
 * words, a line each, with the file's name, what it is and its size, linked
 * to the hub's stored copy (`/api/files/<sha256>`, which is kept for good).
 * Read with no hub, or by a build from before them, the entry says what was
 * attached; read by the hub and the dashboard, each line is the attachment
 * again ({@link commentParts}).
 */

import type { CommentAttachment } from "./comments/attachment";
import { markdownLink } from "./references";

const KIND_WORDS: Record<CommentAttachment["kind"], string> = {
  image: "picture",
  text: "text",
  file: "file",
};
const KINDS = new Map<string, CommentAttachment["kind"]>([
  ["picture", "image"],
  ["text", "text"],
  ["file", "file"],
]);

/** What an attachment is, after its name: its kind, a picture's pixels, its media type and its size. */
const factsOf = (one: CommentAttachment): string =>
  [
    KIND_WORDS[one.kind],
    ...(one.width && one.height ? [`${one.width} × ${one.height}`] : []),
    one.mediaType.replace(/[\s,()]+/gu, " ").trim(),
    `${one.size} bytes`,
  ].join(", ");

const LINE =
  /^- Attached: \[(?<name>(?:\\.|[^\\\]])+)\]\((?<ref>\/api\/files\/[0-9a-f]{64})\) \((?<kind>picture|text|file)(?:, (?<width>\d+) × (?<height>\d+))?, (?<mediaType>[^,()]+), (?<size>\d+) bytes\)$/u;
/** A backslash a link's label escapes markdown with (core references.ts `markdownLink`). */
const ESCAPED = /\\(.)/gu;

const attachmentIn = (line: string): CommentAttachment | null => {
  const said = LINE.exec(line.trimEnd())?.groups;
  const kind = KINDS.get(said?.kind ?? "");
  if (!(said && kind)) {
    return null;
  }
  return {
    kind,
    mediaType: said.mediaType ?? "",
    name: (said.name ?? "").replace(ESCAPED, "$1"),
    ref: said.ref ?? "",
    size: Number(said.size),
    ...(said.width && said.height
      ? { width: Number(said.width), height: Number(said.height) }
      : {}),
  };
};

/** Every attachment `text`'s lines name, a whole task file's too. */
export const attachedIn = (text: string): CommentAttachment[] =>
  text.split("\n").flatMap((line) => attachmentIn(line) ?? []);

/** A comment's entry: its words, then a line for each thing it carries. */
export const commentEntry = (
  words: string,
  attachments: readonly CommentAttachment[] = []
): string =>
  [
    words.trim(),
    attachments
      .map(
        (one) =>
          `- Attached: ${markdownLink(one.name, one.ref)} (${factsOf(one)})`
      )
      .join("\n"),
  ]
    .filter(Boolean)
    .join("\n\n");

/** A comment's entry read back: its words, and what it carries, the lines that end it. */
export const commentParts = (
  entry: string
): { attachments: CommentAttachment[]; words: string } => {
  const lines = entry.trimEnd().split("\n");
  const attachments: CommentAttachment[] = [];
  for (let line = lines.at(-1); line !== undefined; line = lines.at(-1)) {
    const one = attachmentIn(line);
    if (!one) {
      break;
    }
    attachments.unshift(one);
    lines.pop();
  }
  return { attachments, words: lines.join("\n").trim() };
};

/** An entry on one line, for a place that holds no more: its words, then the name of each thing it carries. */
export const entryLine = (entry: string): string => {
  const { attachments, words } = commentParts(entry);
  return [
    words.replace(/\s*\n\s*/gu, " "),
    ...attachments.map((one) => one.name),
  ]
    .filter(Boolean)
    .join(", ");
};

/** What a session's reading of a comment says it carries, a line each, with the path `folder_read` takes it by (hub task-attached.ts). */
export const attachedPaths = (
  attachments: readonly CommentAttachment[]
): string[] =>
  attachments.map(
    (one) =>
      `- Attached: ${one.name} (${factsOf(one)}), folder_read({ path: "${one.ref}" })`
  );

/** A comment's entry where the hub's stored files can't be reached (its issue on GitHub): each file by its name and what it is, linked to nothing. */
export const commentAbroad = (entry: string): string => {
  const { attachments, words } = commentParts(entry);
  return [
    words,
    attachments
      .map((one) => `- Attached: ${one.name} (${factsOf(one)})`)
      .join("\n"),
  ]
    .filter(Boolean)
    .join("\n\n");
};
