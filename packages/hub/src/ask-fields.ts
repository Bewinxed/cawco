/**
 * What a question to the person is asked with, by any tool that asks one:
 * `ask` itself, and `comment_reply`'s `question` for a reply on a pin that
 * needs the person's choice. One shape, the ask card's (core ask-card.ts),
 * so every harness learns from every tool what a question carries: what
 * waits on it, what changed since he left, and each question's kind,
 * picture, recommendation and options. Where it comes from and how long it
 * has waited are CawCo's, never asked of the agent.
 */

import {
  type CardQuestion,
  cardQuestionRefusal,
  QUESTION_KINDS,
  SHOWN,
  stops,
} from "@cawco/core/ask-card";
import type { AskedQuestion, QuestionInput } from "@cawco/core/asks";
import { z } from "zod";
import { normaliseTaskRef } from "./task-file";

const words = z.string().trim().min(1);

/** A question's recommendation, as every tool that asks takes it. */
export const QUESTION_RECOMMEND = z
  .object({
    option: words.describe("The option's label, exactly."),
    why: words.describe(
      "The one reason. The card shows it after the option's label, so it never names the option again."
    ),
    doubt: words
      .optional()
      .describe(
        'What you are unsure of that would change it: "I couldn\'t confirm the provider deduplicates."'
      ),
  })
  .optional()
  .describe(
    "Your recommendation. The option's own words never say it is recommended."
  );

const OPTION = z.object({
  label: words.describe(
    'The action, in a few words: "Hold them". It is the answer you read.'
  ),
  next: words.describe(
    'What happens next if they pick it, in one sentence, its downside in it where the options differ: "Finishes today; a customer may be charged twice."'
  ),
  irreversible: z
    .boolean()
    .optional()
    .describe(
      "true when picking it can't be undone, or reaches people beyond their machines: the card says so."
    ),
  shows: SHOWN.optional().describe(
    "This option drawn, in the same forms: every option of a look question has an image, a video or an artifact; a flow's, its diagram."
  ),
});

const QUESTION = z.object({
  question: words.describe(
    'The choice and what raised it, in one sentence, the card\'s headline: "What should happen to the 41 invoices stuck half-sent?"'
  ),
  kind: z
    .enum(QUESTION_KINDS)
    .describe(
      'What sort of choice it is. "look" is how something looks, moves or sounds, and is judged by seeing it, so every option carries `shows`; "fact" is what only they know; "go-ahead" is a yes to go on; the rest are the kinds the decision rules route.'
    ),
  shows: SHOWN.optional().describe(
    "What every option is judged against, shown once above them: a still { image, alt }, a clip { video, alt } for timing or motion (each a file's absolute path on your machine, or a path in the project's folder), a design { artifact, frame } at one story, a small Mermaid { diagram }, or { code }, a command or a diff exactly as it runs or applies."
  ),
  recommend: QUESTION_RECOMMEND,
  options: z
    .array(OPTION)
    .describe(
      "Each an action and what happens next; none when they answer in their own words, which they always can."
    ),
  multiSelect: z
    .boolean()
    .optional()
    .describe("true when several may be picked."),
});

/** A question's fields as values, each read the same by every tool that takes one. */
const FIELDS = {
  waits: z.object({
    stopped: words.optional(),
    goesOn: words.optional(),
  }),
  since: words,
  questions: z.array(QUESTION).min(1),
  task: z
    .string()
    .transform((written, ctx) => {
      const task = normaliseTaskRef(written);
      if (task === undefined) {
        ctx.addIssue({
          code: "custom",
          message: `“${written}” is no task: name it by its id, like tsk-12, or its link.`,
        });
        return z.NEVER;
      }
      return task;
    })
    .optional(),
};

/** The fields of a question to the person as `ask` takes them, each described. */
export const QUESTION_FIELDS = {
  waits: FIELDS.waits.describe(
    'What waits on the answer, a sentence each, one or both: `stopped`, what your work holds until it ("The migration to the new queue is stopped."), and `goesOn`, what you carry on with and what you assume meanwhile ("Tests keep running on the old queue."). Name something stopped only when going the wrong way would waste work.'
  ),
  since: FIELDS.since.describe(
    'What brings them back to it, in markdown: what they asked for, then only what you found or what changed since that the answer turns on, with its figures and links. One or two sentences do for most: "You asked for no double charges. Since then 41 invoices turned up stuck half-sent."'
  ),
  questions: FIELDS.questions.describe(
    "Related questions asked as one card, answered one at a time in a row."
  ),
  task: FIELDS.task.describe(
    "The task it is about, by id or link; default your own."
  ),
};

/** A question as one object, for a tool whose own description says it takes `ask`'s fields. */
export const QUESTION_SHAPE = z.object(FIELDS);

/** The fields as given to `ask` or `comment_reply`'s `question`. */
export type QuestionFields = z.infer<typeof QUESTION_SHAPE>;

/** A given question as the card keeps it (core ask-card.ts `CardQuestion`). */
const cardQuestion = (given: z.infer<typeof QUESTION>): CardQuestion => ({
  question: given.question,
  kind: given.kind,
  multiSelect: given.multiSelect ?? false,
  options: given.options.map((option) => ({
    label: option.label,
    next: option.next,
    ...(option.irreversible ? { irreversible: true } : {}),
    ...(option.shows ? { shows: option.shows } : {}),
  })),
  ...(given.shows ? { shows: given.shows } : {}),
  ...(given.recommend ? { recommend: given.recommend } : {}),
});

/** The fields given, as the question the hub asks (core asks.ts `QuestionInput`). */
export const questionInput = (given: QuestionFields): QuestionInput => ({
  questions: given.questions.map(cardQuestion),
  blocks: stops(given.waits),
  waits: given.waits,
  since: given.since,
  ...(given.task ? { task: given.task } : {}),
});

/**
 * Why a question can't be asked as given, in words the agent reads and
 * fixes in one retry; nothing is asked. Undefined when it may be.
 */
export const questionRefusal = (
  asked: Pick<AskedQuestion, "on" | "questions" | "waits">
): string | undefined => {
  if (!(asked.waits?.stopped || asked.waits?.goesOn)) {
    return "A question says what waits on its answer in `waits`: `stopped`, what your work holds until it, `goesOn`, what you carry on with, or both. Nothing was asked.";
  }
  for (const question of asked.questions) {
    const refused = cardQuestionRefusal(question, !!asked.on);
    if (refused) {
      return refused;
    }
  }
};
