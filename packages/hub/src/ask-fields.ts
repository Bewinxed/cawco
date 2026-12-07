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
import type { QuestionInput } from "@cawco/core/asks";
import { z } from "zod";

/** The most questions one ask carries, answered one at a time in a row. */
// @limit asked: cawco:decision/4a2d30bd-1d73-4788-b9f1-1834866eeb2f/rows
const QUESTIONS_MAX = 4;

/** A task's handle, as a project numbers its tasks. */
const TASK_HANDLE = /^tsk-\d+$/u;

const words = z.string().trim().min(1);

/** What shows a question or an option, each kind of thing as it is kept. */
const SHOWN_FIELD = SHOWN.describe(
  "What he judges, verbatim: { image, alt } a still, { video, alt } a clip for timing or motion (a file's absolute path on your machine, or a path in the project's folder), { artifact, frame } a design on the design graph at one story, { diagram } a small Mermaid diagram of a flow, { code } a command or a diff exactly as it runs or applies."
);

const OPTION = z.object({
  label: words.describe(
    'The action, in a few words: "Hold them", "Resend them". The answer you read is this label.'
  ),
  next: words.describe(
    'What happens next if he picks it, in one sentence, its downside in it where the options differ: "Finishes today; a customer may be charged twice." What every option shares goes in `since` once.'
  ),
  irreversible: z
    .boolean()
    .optional()
    .describe(
      "true when picking it can't be undone or reaches people beyond his machines: the card marks it. Left out otherwise."
    ),
  shows: SHOWN_FIELD.optional().describe(
    "This option drawn: required on every option of a look question, a still, a clip or a design's frame; a flow's diagram; left out when words alone tell the options apart."
  ),
});

const QUESTION = z.object({
  question: words.describe(
    'The choice and what raised it, in one sentence: the card\'s headline. "What should happen to the 41 invoices stuck half-sent?"'
  ),
  kind: z
    .enum(QUESTION_KINDS)
    .describe(
      'What sort of choice it is. "look" when it is how something looks, moves or sounds: every option then carries `shows`. "fact" for what only he knows, "go-ahead" for a yes to go on; else behaviour, scope, approach, rules or tools, as Who decides names them.'
    ),
  options: z
    .array(OPTION)
    .max(9)
    .describe(
      "The answers, each an action and what happens next; none when he answers in his own words. He can always reply otherwise."
    ),
  multiSelect: z
    .boolean()
    .optional()
    .describe("true when several options may be picked."),
  shows: SHOWN_FIELD.optional().describe(
    "What every option is judged against, drawn once above them: the exact command an approval runs, the diff, a table of the 41 invoices as { code }."
  ),
  recommend: z
    .object({
      option: words.describe("The recommended option's label, exactly."),
      why: words.describe("The one reason, never naming the option again."),
      doubt: words
        .optional()
        .describe(
          'What you are unsure of that would change it: "I couldn\'t confirm the provider deduplicates."'
        ),
    })
    .optional()
    .describe("Your recommendation, when you have one."),
});

/** A question's fields as values, each read the same by every tool that takes one. */
const FIELDS = {
  questions: z.array(QUESTION).min(1).max(QUESTIONS_MAX),
  waits: z.object({
    stopped: words.optional(),
    goesOn: words.optional(),
  }),
  since: words,
  task: z.string().regex(TASK_HANDLE).optional(),
};

/** The fields of a question to the person as `ask` takes them, each described. */
export const QUESTION_FIELDS = {
  waits: FIELDS.waits.describe(
    'What waits on the answer, a sentence each: `stopped`, what your work holds until it ("The migration to the new queue is stopped."), `goesOn`, what you carry on with and what you assume meanwhile ("Tests keep running on the old queue."). One or both: a question with `stopped` stands above those without.'
  ),
  since: FIELDS.since.describe(
    'One or two sentences, written now while it is fresh: what he asked for, and only what has changed or surprised you since. "You asked for no double charges. Since then 41 invoices turned up stuck half-sent." The card already shows the project, its task, the session and how long it has waited.'
  ),
  questions: FIELDS.questions.describe(
    "Related questions asked as one card, answered one at a time in a row."
  ),
  task: FIELDS.task.describe("The task it is about; default your own."),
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
export const questionRefusal = (asked: QuestionInput): string | undefined => {
  if (!(asked.waits?.stopped || asked.waits?.goesOn)) {
    return "A question says what waits on its answer in `waits`: `stopped`, what your work holds until it, `goesOn`, what you carry on with, or both. Nothing was asked.";
  }
  for (const question of asked.questions) {
    const refused = cardQuestionRefusal(question);
    if (refused) {
      return refused;
    }
  }
};
