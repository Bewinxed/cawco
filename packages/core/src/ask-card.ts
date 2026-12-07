/**
 * The ask card: one shape for every question CawCo puts to the person (an
 * `ask`, a pin reply's question, a Pick in a reply) and, in its own
 * program's words, a decision page's card. Each surface draws its parts in
 * one order (tsk-676): where it comes from and how long it waited (CawCo's
 * own), what waits on it, what changed since he left, the question, the
 * thing itself, the recommendation, the options, and a reply of his own.
 *
 * The agent writes only what CawCo can't know: {@link CardWaits}, `since`,
 * and each {@link CardQuestion}. The record is read wide: a row stored
 * before this shape, or a harness's own question, reads through
 * {@link optionNext} and {@link waitsOf}, never by its old names.
 */
import { z } from "zod";
import { isRecord } from "./is-record";
import type { UserQuestion } from "./session-messages";

/**
 * The thing a question or an option is judged on, kept with the ask: a
 * picture or a clip by its file (an absolute path on the asker's machine,
 * or a path in its project's folder), a design's frame by its artifact, a
 * small Mermaid diagram, or text read verbatim (a command, a diff).
 */
export const SHOWN = z.union([
  z.object({ image: z.string(), alt: z.string() }),
  z.object({ video: z.string(), alt: z.string() }),
  z.object({ artifact: z.string(), frame: z.string().optional() }),
  z.object({ diagram: z.string() }),
  z.object({ code: z.string() }),
]);
export type Shown = z.infer<typeof SHOWN>;

/** Whether `shown` is a picture of how something looks: a still, a clip or a design's frame. */
const isPicture = (shown: Shown | undefined): boolean =>
  shown !== undefined &&
  ("image" in shown || "video" in shown || "artifact" in shown);

/** One answer of a question, as stored. */
const CARD_OPTION = z.object({
  /** The action it takes, in a few words: what he picks and the answer the asker reads. */
  label: z.string(),
  /** What happens next if he picks it, in one sentence, its downside in it where the options differ. */
  next: z.string().optional(),
  /** Picking it can't be undone, or reaches beyond his machines: the card marks it. */
  irreversible: z.boolean().optional(),
  /** This option drawn: a look question's picture, a flow's diagram. */
  shows: SHOWN.optional(),
  /** A harness's own question's line, and a row stored before 2026-12-07's: read as {@link optionNext}. */
  description: z.string().optional(),
});

/** Which option the asker recommends, the one reason, and the doubt that would change it. */
const RECOMMEND = z.object({
  option: z.string(),
  why: z.string(),
  doubt: z.string().optional(),
});

/** One question of an ask, as stored. */
export const CARD_QUESTION = z.object({
  /** The choice and what raised it, in one sentence: the card's headline. */
  question: z.string(),
  multiSelect: z.boolean(),
  options: z.array(CARD_OPTION),
  /** What sort of choice it is ({@link QUESTION_KINDS}); absent on a harness's own question and an older row. */
  kind: z.string().optional(),
  /** What every option is judged against, drawn once above them. */
  shows: SHOWN.optional(),
  recommend: RECOMMEND.optional(),
  /** A harness's own question's short name (Claude Code's tab); CawCo's questions carry none. */
  header: z.string().optional(),
});
export type CardQuestion = z.infer<typeof CARD_QUESTION>;

/**
 * What waits on the answer: what is stopped until it, and what goes on
 * meanwhile. A question with `stopped` blocks work, and stands above those
 * without (Needs you's order).
 */
export const CARD_WAITS = z.object({
  stopped: z.string().optional(),
  goesOn: z.string().optional(),
});
export type CardWaits = z.infer<typeof CARD_WAITS>;

/**
 * What sort of choice a question is: a Who decides kind (core decides.ts),
 * a fact only the person knows, or a go-ahead. A `look` question shows
 * every option as a picture ({@link lookRefusal}).
 */
export const QUESTION_KINDS = [
  "look",
  "behaviour",
  "scope",
  "approach",
  "rules",
  "tools",
  "fact",
  "go-ahead",
] as const;

/** What happens next if `option` is picked: its own sentence, or the line an older row or a harness kept. */
export const optionNext = (option: {
  next?: string;
  description?: string;
}): string | undefined =>
  (option.next ?? option.description)?.trim() || undefined;

/**
 * What waits on a question: its own `waits`, or what a row stored before
 * 2026-12-07 said in `waiting` (what was paused) or `meanwhile` (what went
 * ahead).
 */
export const waitsOf = (asked: {
  blocks?: boolean;
  meanwhile?: string;
  waiting?: string;
  waits?: CardWaits;
}): CardWaits => {
  if (asked.waits) {
    return asked.waits;
  }
  const waiting = asked.waiting?.trim();
  const meanwhile = asked.meanwhile?.trim();
  return {
    ...(waiting ? { stopped: `${waiting} is paused until you answer.` } : {}),
    ...(meanwhile ? { goesOn: meanwhile } : {}),
  };
};

/** Whether what waits on a question stops work. */
export const stops = (waits: CardWaits): boolean => !!waits.stopped?.trim();

/**
 * Why a look question can't be asked: two options or more, each with a
 * picture in `shows`, naming the ones without and how to give one.
 */
const lookRefusal = (question: CardQuestion): string | undefined => {
  if (question.kind !== "look") {
    return;
  }
  if (question.options.length < 2) {
    return `"${question.question}" is a look question with fewer than two options: give each look you'd have him compare as an option with its picture, or put one design to judge on the design graph. Nothing was asked.`;
  }
  const bare = question.options.filter((option) => !isPicture(option.shows));
  if (bare.length === 0) {
    return;
  }
  return `"${question.question}" is about how something looks, so each option shows it: give \`shows\` to ${bare.map((option) => `"${option.label}"`).join(", ")} as a still { image, alt }, a clip { video, alt } for motion or timing, or a design's frame { artifact, frame }. Nothing was asked.`;
};

/**
 * Why a question can't be asked as given, in a sentence its agent reads and
 * fixes in one retry; undefined when it may be. A look question shows each
 * option as a picture; a recommendation names one of its options.
 */
export const cardQuestionRefusal = (
  question: CardQuestion
): string | undefined => {
  const labels = question.options.map((option) => option.label);
  const { recommend } = question;
  if (recommend && !labels.includes(recommend.option)) {
    return `"${question.question}" recommends "${recommend.option}", which is none of its options' labels (${labels.map((one) => `"${one}"`).join(", ")}): name one exactly. Nothing was asked.`;
  }
  return lookRefusal(question);
};

/**
 * A question as a harness's own question tool reads it, and the shipped
 * app's card (wire `UserQuestion`): each option's line its {@link optionNext}.
 */
export const harnessQuestion = (question: CardQuestion): UserQuestion => ({
  header: question.header ?? "",
  multiSelect: question.multiSelect,
  question: question.question,
  options: question.options.map((option) => ({
    label: option.label,
    description: optionNext(option) ?? "",
  })),
});

/** An ask's card as a parked question's input holds it: its questions, what waits on it, and what changed since he left. */
export interface CardRead {
  questions: CardQuestion[];
  since?: string;
  waits: CardWaits;
}

const CARD_QUESTIONS = z.array(CARD_QUESTION).min(1);

/** A string field of `input`, trimmed; undefined for anything else or an empty one. */
const textIn = (input: Record<string, unknown>, key: string) => {
  const value = input[key];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
};

/**
 * The card a parked question's input holds (the hub's question, pending.ts
 * `askEnvelope`, or a harness's own question): null for an input with no
 * questions a card reads.
 */
export const askCardOf = (input: Record<string, unknown>): CardRead | null => {
  const questions = CARD_QUESTIONS.safeParse(input.questions);
  if (!questions.success) {
    return null;
  }
  const waits = CARD_WAITS.safeParse(input.waits);
  const since = textIn(input, "since");
  return {
    questions: questions.data,
    waits: waitsOf({
      ...(waits.success && isRecord(input.waits) ? { waits: waits.data } : {}),
      waiting: textIn(input, "waiting"),
      meanwhile: textIn(input, "meanwhile"),
    }),
    ...(since ? { since } : {}),
  };
};
