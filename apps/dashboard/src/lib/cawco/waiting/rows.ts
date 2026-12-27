/**
 * The rows of what a session waits on the person for, in the order he
 * meets them: the asks its tree's turns are parked on (a permission, a
 * question, a sign-in: they hold the work still), then the questions its tree put to
 * him and he has not answered, its own first. Once he answers one it
 * leaves the list (the hub's answered state is the agent's, for
 * open_items). Last stand those whose subject is being worked on, each the
 * row it always was, its mark saying so. Each row is one question: a page of
 * four cards is four rows, each opening at its card.
 */

import type { ArtifactStop } from "@cawco/core/artifact-needs";
import {
  artifactQuestionOf,
  type ChangingQuestion,
} from "@cawco/core/changing";
import { questionsOf } from "@cawco/core/question";
import { plainReferences } from "@cawco/core/reference-faces";
import type {
  SessionQuestion,
  SessionQuestionKind,
} from "@cawco/core/session-questions";
import { askWords } from "@cawco/core/words/asks";
import { changingWords } from "@cawco/core/words/changing";
import { waitingWords } from "@cawco/core/words/waiting";
import type { PendingPermission } from "../stores/sessions.svelte";

/**
 * A parked ask's kind: a permission or the agent's own question, which the
 * composer grows into (a question folds to its bar on the tray row), or a
 * sign-in its card in the transcript asks for.
 */
type WaitingAskKind = "permission" | "question" | "connect";

/** The kind a row's glyph tells: a question's, or a parked ask's. */
export type WaitingKind = SessionQuestionKind | WaitingAskKind;

interface RowBase {
  /** The session under this one that asked it; null when it is this session's own. */
  from: { id: string; title: string } | null;
  key: string;
  /** The question as asked, the row's words. */
  words: string;
  /** What it asks about is being worked on, and it waits on him once that is done (core changing.ts); absent on one that waits on him now. */
  workedOn?: ChangingQuestion;
}

export type WaitingRow =
  | (RowBase & {
      kind: SessionQuestionKind;
      artifact: SessionQuestion["artifact"];
      stop: ArtifactStop;
    })
  | (RowBase & {
      kind: WaitingAskKind;
      /** The ask's request id: pressing the row brings the ask into view, in the composer or the transcript. */
      requestId: string;
    });

/** A parked ask as the row reads it. */
export interface WaitingAsk {
  from: RowBase["from"];
  kind: WaitingAskKind;
  requestId: string;
  summary: string;
}

/** Ask `request` as a row reads it, asked by `from`: null for the conversation's own. */
export const waitingAsk = (
  { connectAsk, input, presentation, requestId, toolName }: PendingPermission,
  from: WaitingAsk["from"]
): WaitingAsk => {
  if (connectAsk) {
    return {
      from,
      kind: "connect",
      requestId,
      summary: askWords.connect(connectAsk.server),
    };
  }
  const first = questionsOf(toolName, input)?.at(0);
  return {
    from,
    kind: first ? "question" : "permission",
    requestId,
    summary: first ? first.question || first.header : presentation.summary,
  };
};

/** Whether `row` is a parked ask, answered where it stands rather than in an artifact's panel. */
export const isAsk = (
  row: WaitingRow
): row is Extract<WaitingRow, { requestId: string }> => "requestId" in row;

/** What the rows are to him, as their list is titled: they need him, or, with none that does, they are being worked on, or wait where nobody works on any. */
export const waitingTitle = (rows: readonly WaitingRow[]): string => {
  const off = rows.flatMap((row) => row.workedOn ?? []);
  if (off.length === 0 || off.length < rows.length) {
    return waitingWords.title;
  }
  return changingWords.state(
    off.some((one) => one.state === "working") ? "working" : "waiting"
  );
};

/** Row `row`'s id on a composer that parks it (SessionPane `composerAsks`): an ask's own, a pick's by core `parkedId`. */
export const composerIdOfRow = (row: WaitingRow): string =>
  isAsk(row) ? row.requestId : `parked:${row.key}`;

/** `rows` as the composer's cards are walked, `order` their ids: what waits on him first, then what is worked on; one the composer parks no card of (a sign-in, a pick made in the panel) after those of its own part. */
export const inOrder = (
  rows: readonly WaitingRow[],
  order: readonly string[]
): WaitingRow[] => {
  const place = (row: WaitingRow): number => {
    const at = order.indexOf(composerIdOfRow(row));
    return at < 0 ? order.length : at;
  };
  return rows.toSorted(
    (a, b) => Number(!!a.workedOn) - Number(!!b.workedOn) || place(a) - place(b)
  );
};

/** Question `one`, being worked on, as conversation `here` lists it. */
const workedOnRow = (one: ChangingQuestion, here: string): WaitingRow => {
  const { askedBy, of, question, words } = one;
  const own = artifactQuestionOf(question);
  const base = {
    from: askedBy.id === here ? null : askedBy,
    words: plainReferences(words),
    workedOn: one,
  };
  if (!(own && of)) {
    return {
      ...base,
      key: `ask/${question}`,
      kind: "question",
      requestId: question,
    };
  }
  const card = own.key.startsWith("card:") ? own.key.slice(5) : null;
  return {
    ...base,
    artifact: of,
    key: `${own.id}/${own.key}`,
    kind: card === null ? "judge" : "card",
    stop: card === null ? { top: true } : { card },
  };
};

/** The rows of conversation `here`: its asks, then the questions still open, then those being worked on. One that has just left for work stands in the other lists until they are read again: it is one row, the worked-on one. */
export const waitingRows = (
  questions: readonly SessionQuestion[],
  asks: readonly WaitingAsk[],
  changing: readonly ChangingQuestion[] = [],
  here = ""
): WaitingRow[] => {
  const asked = (question: SessionQuestion): WaitingRow => ({
    key: `${question.artifact.id}/${question.key}`,
    kind: question.kind,
    words: plainReferences(question.words),
    from: question.session,
    artifact: question.artifact,
    stop: question.stop,
  });
  const workedOn = changing.map((one) => workedOnRow(one, here));
  const waiting = [
    ...asks.map((ask): WaitingRow => ({
      key: `ask/${ask.requestId}`,
      kind: ask.kind,
      words: plainReferences(ask.summary),
      from: ask.from,
      requestId: ask.requestId,
    })),
    ...questions.filter((one) => one.state === "open").map(asked),
  ];
  const off = new Set(workedOn.map((row) => row.key));
  return [...waiting.filter((row) => !off.has(row.key)), ...workedOn];
};
