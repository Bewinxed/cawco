/**
 * What this build writes only so the release before it can read a row back.
 *
 * A rolled-back update puts the older build on the database copy made before
 * it, and that build then takes over the rows the trial wrote
 * (undone-trial.ts), each checked against its own schema: a row it can't
 * read stays out, and what a person or a session did is lost with it. So a
 * column whose shape lost something the last release requires is still
 * written with it, and read here without it (stored-json.ts `storedJsonKept`).
 *
 * `bun run stored-shapes:check` (scripts/stored-compat.ts) decides both ends:
 * it fails when the last release can't read what a column writes, and when it
 * reads the column without what is kept here, which is when the entry goes.
 */

import { CARD_QUESTION, optionLine, recommendedOf } from "@cawco/core/ask-card";
import { ASK_KEPT, type AskKept } from "@cawco/core/asks";
import {
  OPENED_VIA,
  type OwnedVia,
  TAKEN_OVER,
} from "@cawco/core/session-items";
import {
  AccountMoveSchema,
  AttemptResultSchema,
} from "@cawco/core/stored-shapes";
import { z } from "zod";
import type { StoredKeep } from "../stored-json";
import type { AccountMoveBodySchema, MoveAskerSchema } from "./stored-shapes";

/**
 * An attempt's result names what it made: 0.1.19 (2026-12-26) requires the
 * list, which is `work_items.made` now. The first release after 0.1.19 reads
 * a result without it, and the one after that may stop writing it.
 */
export const RESULT_KEEP: StoredKeep<typeof AttemptResultSchema> = {
  schema: AttemptResultSchema.unwrap().extend({
    artifacts: z.array(z.never()),
  }),
  write: (result) => ({ ...result, artifacts: [] }),
};

const LINES: readonly z.ZodObject[] = AccountMoveSchema.unwrap().options;
const requiredKeys = (line: z.ZodObject): number =>
  Object.values(line.shape).filter(
    (key) => !z.safeParse(key, undefined).success
  ).length;
/** A line's union with `preparedAtPct` on its `continued` kind, the one that says who wrote its summary. */
const withPrepared = (options: readonly z.ZodObject[]) =>
  z.union(
    options.map((option) =>
      "writtenOn" in option.shape
        ? option.extend({ preparedAtPct: z.null() })
        : option
    )
  );
const prepared = <Line extends object>(line: Line) =>
  "writtenOn" in line ? { ...line, preparedAtPct: null } : line;

/**
 * A `continued` line's `preparedAtPct`: 0.1.19 (2026-12-26) requires it, null
 * on every line. The first release after 0.1.19 reads a line without it, and
 * the one after that may stop writing it.
 */
export const LINE_KEEP: StoredKeep<typeof AccountMoveSchema> = {
  schema: withPrepared(LINES),
  write: prepared,
};
export const LINE_BODY_KEEP: StoredKeep<typeof AccountMoveBodySchema> = {
  schema: withPrepared(
    // Most required keys first, as a line of fewer would take, and strip, another's.
    LINES.map((line) => line.omit({ kind: true })).toSorted(
      (a, b) => requiredKeys(b) - requiredKeys(a)
    )
  ),
  write: prepared,
};
export const MOVE_ASKER_KEEP: StoredKeep<typeof MoveAskerSchema> = {
  schema: z.object({
    line: z.string(),
    move: LINE_KEEP.schema,
    stopped: z.union([z.literal(false), z.enum(["limit", "signin"])]),
    to: z.string(),
  }),
  write: (asker) => ({ ...asker, move: prepared(asker.move) }),
};

const KEPT_QUESTION = CARD_QUESTION.extend({
  header: z.string(),
  options: z.array(
    CARD_QUESTION.shape.options.element.extend({ description: z.string() })
  ),
});

/**
 * A question as 0.1.19 (2026-12-26) draws it: it requires a `header`, drawn
 * only where the question has no words of its own, so an empty one draws
 * nothing; and each option's `description`, the line under its label, which
 * is what happens next here, with the badge on the one recommended. The
 * first release after 0.1.19 reads a question without them, and the one
 * after that may stop writing them.
 */
const keptQuestion = (
  question: z.output<typeof CARD_QUESTION>
): z.output<typeof KEPT_QUESTION> => {
  const recommended = recommendedOf(question)?.option;
  return {
    ...question,
    header: question.header ?? "",
    options: question.options.map((option) => ({
      ...option,
      description:
        option.description ?? (option.next ? optionLine(option) : ""),
      ...(option.label === recommended ? { recommended: true } : {}),
    })),
  };
};
export const ASK_KEEP: StoredKeep<typeof ASK_KEPT> = {
  schema: ASK_KEPT.extend({
    asked: z.union(
      ASK_KEPT.shape.asked.options.map((option) =>
        "questions" in option.shape
          ? option.extend({ questions: z.array(KEPT_QUESTION).min(1) })
          : option
      )
    ),
  }),
  write: (kept: AskKept) =>
    "questions" in kept.asked
      ? {
          ...kept,
          asked: {
            ...kept.asked,
            questions: kept.asked.questions.map(keptQuestion),
          },
        }
      : kept,
};

/**
 * How a session came to own an item (`session_pulls.via`): 0.1.24
 * (2026-12-27) reads only the ways one is opened, and a row it can't read is
 * left out by a rollback, with the session's hold on the item. So one it
 * took over is written as `git_post`, CawCo's own forge tool, which that
 * build follows and tells its session of as of any it opened, and
 * `taken_over` beside it says what it is. The first release after 0.1.24
 * reads `taken_over` in `via`: then this keep goes, a migration writes `via`
 * from `taken_over`, and that column goes.
 */
export const VIA_KEEP: StoredKeep<z.ZodType<OwnedVia>> = {
  schema: z.enum(OPENED_VIA),
  write: (via) => (via === TAKEN_OVER ? "git_post" : via),
};
