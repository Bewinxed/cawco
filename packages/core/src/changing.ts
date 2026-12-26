/**
 * A question to the person is his to answer only while what he would judge
 * stands still. While what it asks about is being changed it asks nothing of
 * him: out of the composer, the counts and the phone, and it comes back as
 * the change ends, saying what changed (hub changing.ts). It stands in its
 * conversation's list all the while, marked as being worked on, and opens
 * for him to answer as it is: an answer he gives meanwhile is taken as any.
 */

import type { ArtifactKind } from "./artifact-kinds";

/** An artifact as a question names it. */
interface ChangingArtifact {
  id: string;
  kind: ArtifactKind;
  title: string;
}

/** A comment of the person's being worked on. */
export interface ChangingComment {
  /** Its pin, `<artifact>/<number>` (core references.ts `pinReference`): its chip opens its thread. */
  pin: string;
  /** What they last wrote there. */
  words: string;
}

/** One question whose subject is being changed, as every screen reads it. */
export interface ChangingQuestion {
  /** The design, page or preview being changed; null for a question that waits on work with none. */
  artifact: ChangingArtifact | null;
  /** The session that asked. */
  askedBy: { id: string; title: string };
  /** When it left the list, ms epoch. */
  at: number;
  /** The session at work on it. */
  by: { id: string; title: string };
  /** The person's comments being worked on, the first first. */
  comments: ChangingComment[];
  /** The artifact that puts it to him, for an artifact's own question; null for a session's ask. */
  of: ChangingArtifact | null;
  /** An ask's id, or `<artifact id>#<key>` for an artifact's own question. */
  question: string;
  /** `working` while somebody is at work on what it waits for; `waiting` where nobody is: a time to come, another answer of the person's, a merge. */
  state: "waiting" | "working";
  /** What it waits on: a time, ms epoch, or a thing by its link; null for `by`'s own work. */
  until: number | string | null;
  /** The question as asked. */
  words: string;
}

/** An artifact's own question's id among those being changed: {@link ChangingQuestion.question}. */
export const artifactQuestion = (artifactId: string, key: string): string =>
  `${artifactId}#${key}`;

/** An artifact's own question's artifact and key, read back; null for an ask's id. */
export const artifactQuestionOf = (
  question: string
): { id: string; key: string } | null => {
  const at = question.indexOf("#");
  return at < 0
    ? null
    : { id: question.slice(0, at), key: question.slice(at + 1) };
};
