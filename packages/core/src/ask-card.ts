/**
 * The ask card: one shape for every question CawCo puts to the person (an
 * `ask`, a pin reply's question, a Pick in a reply) and, in its own
 * program's words, a decision page's card. Each surface draws its parts in
 * one order (tsk-676): where it comes from and how long it waited (CawCo's
 * own), what waits on it, what changed since they left, the question, the
 * thing itself, the recommendation, the options, and a reply of their own.
 *
 * The agent writes only what CawCo can't know: {@link CardWaits}, `since`,
 * and each {@link CardQuestion}. The record is read wide: a row stored
 * before this shape, or a harness's own question, reads through
 * {@link optionNext}, {@link recommendedOf}, {@link sinceOf} and
 * {@link waitsOf}, never by its old names.
 */
import { z } from "zod";
import type { UserQuestion } from "./session-messages";
import { decisionsWords } from "./words/decisions";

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

/** Whether a link in a question's words is to a clip it shows: a still is a picture there, never a link (hub parked-question.ts `shownMarkdown`). */
export const isAskClip = (href: string): boolean => ASK_SHOWN.test(href);
const ASK_SHOWN = /^\/api\/asks\/[^/]+\/shown\?/u;

/** Whether `shown` is a picture of how something looks: a still, a clip or a design's frame. */
const isPicture = (shown: Shown | undefined): boolean =>
  shown !== undefined &&
  ("image" in shown || "video" in shown || "artifact" in shown);

/** One answer of a question, as stored. */
const CARD_OPTION = z.object({
  /** The action it takes, in a few words: what they pick and the answer the asker reads. */
  label: z.string(),
  /** What happens next if they pick it, in one sentence, its downside in it where the options differ. */
  next: z.string().optional(),
  /** Picking it can't be undone, or reaches beyond their machines: the card marks it. */
  irreversible: z.boolean().optional(),
  /** This option drawn: a look question's picture, a flow's diagram. */
  shows: SHOWN.optional(),
  /** An older row's line, and a harness's own question's: read as {@link optionNext}. */
  description: z.string().optional(),
  /** An older row's mark of the option its asker recommended, its reason unsaid: read as {@link recommendedOf}. */
  recommended: z.boolean().optional(),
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
  /** Its short name: the element an `artifact_ask` stands on, a harness's own form's field; any other question carries none. */
  header: z.string().optional(),
  /** An older row's background, in markdown: read as {@link sinceOf}. */
  context: z.string().optional(),
});
export type CardQuestion = z.infer<typeof CARD_QUESTION>;

/**
 * What waits on the answer: what is stopped until it, and what goes on
 * meanwhile. A question with `stopped` blocks work.
 */
export const CARD_WAITS = z.object({
  stopped: z.string().optional(),
  goesOn: z.string().optional(),
});
export type CardWaits = z.infer<typeof CARD_WAITS>;

/**
 * What sort of choice a question is: a decision rules kind (core decides.ts),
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

/** The stop a sentence ends with. */
const STOP = /[.]$/u;

/** What happens next if `option` is picked: its own sentence, or the line an older row or a harness gave it. */
export const optionNext = (option: {
  next?: string;
  description?: string;
}): string | undefined =>
  (option.next ?? option.description)?.trim() || undefined;

/** The option `question`'s asker recommends, with its reason and doubt; an older row marked the option alone. */
export const recommendedOf = (
  question: Pick<CardQuestion, "options" | "recommend">
): { doubt?: string; option: string; why?: string } | undefined => {
  if (question.recommend) {
    return question.recommend;
  }
  const marked = question.options.find((option) => option.recommended);
  return marked && { option: marked.label };
};

/** What changed since the person left: an ask's own `since`, or the background an older row's questions each carried, in their order. */
export const sinceOf = (asked: {
  questions: readonly Pick<CardQuestion, "context">[];
  since?: string;
}): string | undefined =>
  asked.since?.trim() ||
  asked.questions
    .map((question) => question.context?.trim() ?? "")
    .filter(Boolean)
    .join("\n\n") ||
  undefined;

/**
 * What waits on a question: its own `waits`, or what an older row said in
 * `waiting` (what was paused) or `meanwhile` (what went ahead).
 */
export const waitsOf = (asked: {
  meanwhile?: string;
  waiting?: string;
  waits?: CardWaits;
}): CardWaits => {
  if (asked.waits) {
    return asked.waits;
  }
  const waiting = asked.waiting?.trim().replace(STOP, "");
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
    return `"${question.question}" is a look question with fewer than two options: give each look you'd have them compare as an option with its picture, or put one design to judge on the design graph. Nothing was asked.`;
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
 * option as a picture, unless it stands `onScreen`, drawn on the element it
 * asks about (element-asks.ts); a recommendation names one of its options.
 */
export const cardQuestionRefusal = (
  question: CardQuestion,
  onScreen = false
): string | undefined => {
  const labels = question.options.map((option) => option.label);
  const { recommend } = question;
  if (recommend && !labels.includes(recommend.option)) {
    return `"${question.question}" recommends "${recommend.option}", which is none of its options' labels (${labels.map((one) => `"${one}"`).join(", ")}): name one exactly. Nothing was asked.`;
  }
  return onScreen ? undefined : lookRefusal(question);
};

/**
 * An option's line where only one stands: what happens next, and that it
 * can't be undone. That sentence is the product's, isolated (FSI … PDI, a
 * `bdi` in plain text) so that after a right-to-left writer's words its stop
 * stays with it and theirs keeps its own end.
 */
export const optionLine = (option: {
  description?: string;
  irreversible?: boolean;
  next?: string;
}): string =>
  [
    optionNext(option),
    option.irreversible
      ? `\u2068${decisionsWords.irreversible}.\u2069`
      : undefined,
  ]
    .filter(Boolean)
    .join(" ");

/**
 * A question as a harness's own question tool reads it, and as the
 * dashboard's composer card does (`UserQuestion`): each
 * option's line its {@link optionLine}, the recommended one marked, and
 * `context`, what is read before the question.
 */
export const harnessQuestion = (
  question: CardQuestion,
  context?: string
): UserQuestion => {
  const recommended = recommendedOf(question)?.option;
  return {
    header: question.header ?? "",
    multiSelect: question.multiSelect,
    question: question.question,
    options: question.options.map((option) => ({
      label: option.label,
      description: optionLine(option),
      ...(option.label === recommended ? { recommended: true } : {}),
    })),
    ...(context ? { context } : {}),
  };
};

/** An ask's card as a parked question's input holds it: its questions, what waits on it, and what changed since they left. */
interface CardRead {
  questions: CardQuestion[];
  since?: string;
  waits: CardWaits;
}

const CARD_QUESTIONS = z.array(CARD_QUESTION).min(1);

/**
 * The card a parked question's input holds: the hub's own question (hub
 * pending.ts `askEnvelope`, which reads an older row's waits and background
 * into `waits` and `since`), or a harness's form, which says neither. Null
 * for an input with no questions a card reads.
 */
export const askCardOf = (input: Record<string, unknown>): CardRead | null => {
  const questions = CARD_QUESTIONS.safeParse(input.questions);
  if (!questions.success) {
    return null;
  }
  const waits = CARD_WAITS.safeParse(input.waits);
  const since = z.string().trim().min(1).safeParse(input.since);
  return {
    questions: questions.data,
    waits: waits.success ? waits.data : {},
    ...(since.success ? { since: since.data } : {}),
  };
};
