/**
 * What a question to the person is asked with, by any tool that asks one:
 * `ask` itself, and `comment_reply`'s `question` for a reply on a pin that
 * needs the person's choice. One shape, so every harness learns from every
 * tool that a question holds its options and whether work waits on it.
 */

import { type QuestionInput, UserQuestionShape } from "@cawco/core/asks";
import { z } from "zod";
import { normaliseTaskRef } from "./task-file";

/** An option's `recommended` as every tool that asks takes it, described for the agent. */
export const QUESTION_OPTION_RECOMMENDED = z
  .boolean()
  .optional()
  .describe(
    "true on the one option you recommend, and its label and description never say so."
  );

/** One option as a tool takes it: its `recommended` described for the agent. */
const OPTION = UserQuestionShape.shape.options.element.extend({
  recommended: QUESTION_OPTION_RECOMMENDED,
});

/**
 * One question as a tool takes it: the house shape, its `context` and its
 * options' `recommended` described for the agent, since the person answers
 * from the card alone.
 */
const QUESTION = UserQuestionShape.extend({
  options: z.array(OPTION),
  context: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe(
      "Markdown drawn in the question's card above it: everything the person needs to answer it, such as what you found, the figures, links, and what each option means in practice. A long one scrolls over the options, so what decides the answer comes first."
    ),
});

/** A question's fields as values, each read the same by every tool that takes one. */
const FIELDS = {
  questions: z.array(QUESTION).min(1),
  blocks: z.boolean(),
  waiting: z.string().trim().min(1).optional(),
  meanwhile: z.string().trim().min(1).optional(),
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
  questions: FIELDS.questions.describe(
    "Related questions asked as one, answered one at a time in a row: each a question, its context, a short header, and its options (label, description, recommended); multiSelect when several may be picked. The card shows one question at a time with its own context, and holds all the person needs to answer it: the background in `context`, what each choice does in its option's description."
  ),
  blocks: FIELDS.blocks.describe(
    "true when going the wrong way would waste work, so it waits on the answer; false when you go ahead meanwhile, saying with what in `meanwhile`."
  ),
  waiting: FIELDS.waiting.describe(
    'With blocks: what is paused until they answer, e.g. "Deleting the /v1 routes and the API docs".'
  ),
  meanwhile: FIELDS.meanwhile.describe(
    'Without blocks: what you go ahead with meanwhile, your assumption, e.g. "Going ahead with 90 days, then 410".'
  ),
  task: FIELDS.task.describe(
    "The task it is about, by id or link; default your own."
  ),
};

/** A question as one object, for a tool whose own description says it takes `ask`'s fields. */
export const QUESTION_SHAPE = z.object(FIELDS);

/**
 * Why a question can't be asked as given, in words the agent reads; nothing
 * is asked. Undefined when it may be.
 */
export const questionRefusal = (asked: QuestionInput): string | undefined => {
  const twice = asked.questions.find(
    (question) =>
      question.options.filter((option) => option.recommended).length > 1
  );
  if (twice) {
    return `“${twice.question}” recommends more than one option: set \`recommended: true\` on the one you recommend; nothing was asked.`;
  }
  if (asked.blocks && !asked.waiting) {
    return "A question that blocks work names what is paused in `waiting`; nothing was asked.";
  }
  if (!(asked.blocks || asked.meanwhile)) {
    return "A question work goes on past says what you go ahead with in `meanwhile`; nothing was asked.";
  }
};
