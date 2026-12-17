/**
 * Jev placement (Projects spec §5.9): each judgment the table names, as one
 * question to Jev in the row's kind over bounded inputs, and the row's
 * "Jev off" rule beside it.
 *
 * - **On or off.** Jev is on while it has a route (jev.ts `jevAccess`): the
 *   TypeSafe key the hub holds, or the OpenRouter key Settings connects
 *   (OAuth), the same route the meaning rules and suggestions use. Off, each
 *   row's own rule decides, as the table writes it; nothing here calls any
 *   other model.
 * - **One line per call.** Every Jev call logs `[jev] <row> project=<id>
 *   route=<typesafe|openrouter> cost=$<usd>` (or `cost not known`); every Jev-off decision logs `[jev off]
 *   <row> project=<id>: <who decided, and what>`, so a log says who decided.
 * - **Jev failing falls to the off rule** (§2): a Jev that is down, slow or
 *   out of credits never blocks an action. The call throws {@link JevFailed}
 *   with Jev's own words; the caller runs that row's off rule, the same path
 *   Jev off takes, and {@link offLine} given the failure logs `[jev failed]
 *   <row> project=<id>: <Jev's error>; off rule decided: <what>`.
 * - **Bounded inputs**, as meaning.ts bounds its slices: every text is cut
 *   to a stated length and every list to a stated count before it is sent.
 */

import {
  fitItems,
  JEV_WINDOW_TOKENS,
  promptBudgetChars,
} from "@cawco/core/prompt-budget";
import { unhandled } from "@cawco/core/unhandled";
import type { WorkNeed } from "@cawco/core/work-place";
import type {
  Experimental_DecisionQuestion,
  Experimental_DecisionState,
} from "ai";
import { Schema } from "effect";
import { askJev, type JevAccess, jevCost, jevUnanswered } from "./jev";
import type { JevResult } from "./jev-types";
import { MEANING_THRESHOLD } from "./meaning";

/** The table's rows, by the words a log line uses. */
const ROWS = {
  triage: "Triage",
  phone: "Phone requests",
  needs: "What work needs",
} as const;
export type PlacementRow = keyof typeof ROWS;

/** A placement question is asked inside a hub action, so it is asked briefly. Our own call. */
const PLACEMENT_TIMEOUT_MS = 20_000;

/**
 * Jev was on and did not answer: the caller's off rule decides instead,
 * logged by {@link offLine} with this as its failure. Promise callers
 * outside this module catch it by `instanceof`.
 */
export class JevFailed extends Schema.TaggedError<JevFailed>()("JevFailed", {
  message: Schema.String,
  /** What the call failed with, when it failed rather than ran out of time. */
  cause: Schema.optional(Schema.Unknown),
}) {}

const words = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** `text` cut to its first `max` characters, marked when cut. */
export const head = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max)}…` : text;

/**
 * One Jev call for one or more rows asked together (one call, one price:
 * questions over one state are evaluated in parallel), logged as one line.
 */
async function askRow<
  const Questions extends Readonly<
    Record<string, Experimental_DecisionQuestion>
  >,
>(
  rows: PlacementRow | PlacementRow[],
  projectId: string | null,
  access: JevAccess,
  state: Experimental_DecisionState,
  questions: Questions
): Promise<JevResult<Questions>> {
  const named = (Array.isArray(rows) ? rows : [rows])
    .map((row) => ROWS[row])
    .join(" + ");
  const asking = await askJev(access, state, questions, {
    timeoutMs: PLACEMENT_TIMEOUT_MS,
  }).catch((error: unknown) => {
    // The caller's off rule logs it, with what it decided (offLine).
    throw new JevFailed({
      message: `Jev did not answer (${named} on ${access.route}): ${words(error)}`,
      cause: error,
    });
  });
  switch (asking.kind) {
    case "answered":
      console.log(
        `[jev] ${named} project=${projectId ?? "none"} route=${access.route} questions=${Object.keys(questions).length} cost=${jevCost(asking.value.usage)}`
      );
      return asking.value;
    case "unanswered":
      // Not answered is not a decision: the caller's off rule makes it.
      throw new JevFailed({
        message: `${jevUnanswered(asking.after)} (${named} on ${access.route})`,
      });
    default:
      unhandled("read", asking);
  }
}

/**
 * A Jev-off decision, logged as one line naming who decided: `[jev off]`
 * with Jev off, `[jev failed]` with Jev's words when Jev was on and
 * `failed` is what it threw.
 */
export const offLine = (
  row: PlacementRow,
  projectId: string | null,
  said: string,
  failed?: JevFailed
): void => {
  const at = `${ROWS[row]} project=${projectId ?? "none"}`;
  if (failed) {
    console.warn(
      `[jev failed] ${at}: ${failed.message}; off rule decided: ${said}`
    );
    return;
  }
  console.log(`[jev off] ${at}: ${said}`);
};

/**
 * `ask`'s answer while Jev answers; when it throws {@link JevFailed}, the
 * row's off rule, handed the failure for its {@link offLine}. Anything
 * else it throws is thrown on.
 */
export const orOff = async <A, B>(
  ask: () => Promise<A>,
  off: (failed: JevFailed) => B | Promise<B>
): Promise<A | B> => {
  try {
    return await ask();
  } catch (error) {
    if (error instanceof JevFailed) {
      return await off(error);
    }
    throw error;
  }
};

/** The option a choice answer names, typed to its criteria's keys. */
const picked = <Option extends string>(answer: { choice: Option }) =>
  answer.choice;

/** What Jev reads in one call, in characters: its window less what it writes. */
const JEV_BUDGET_CHARS = promptBudgetChars(JEV_WINDOW_TOKENS);

// --- Triage (choice) ------------------------------------------------------------

/** The field a task's triage is kept in. */
export const TRIAGE_FIELD = "triage";

/** Triage's states (§5.4's `triage` skill), as Jev's criteria. */
const TRIAGE = {
  "needs-info":
    "It cannot be worked on until someone says more about what is wanted.",
  "ready-for-agent":
    "An agent can do it from what the task says: the work and its end are clear.",
  "ready-for-human":
    "It needs a person: a decision, an account, a judgment of taste, or a public action.",
  "wont-do":
    "It should not be done: out of scope, already done, or not worth it.",
} as const;
export type TriageState = keyof typeof TRIAGE;

/** Triage with Jev on: one choice over the four states, about one task. */
export async function jevTriage(
  access: JevAccess,
  projectId: string,
  task: { acceptance: string; description: string; id: string; title: string }
): Promise<TriageState> {
  const result = await askRow(
    "triage",
    projectId,
    access,
    {
      task: {
        id: task.id,
        title: head(task.title, 200),
        description: head(task.description, 3000),
        acceptance: head(task.acceptance, 1500),
      },
    },
    {
      triage: {
        type: "choice",
        instructions: "Which triage state is `task` in?",
        criteria: TRIAGE,
      },
    }
  );
  return picked(result.answers.triage);
}

// --- Phone requests (choice + fill) ------------------------------------------------

/** What a sentence from the phone can be: the action, and what it fills. */
const PHONE_ACTIONS = {
  start: "Start work on the task: an agent should begin it now.",
  retry: "Try the task again: its last attempt failed or was stopped.",
  move: "Move the task to another stage (done, review, dropped, back to do).",
  comment:
    "A note on the task for whoever works on it: guidance, a correction, an answer.",
  caw: "Anything else: a question, or a request for the project's conversation.",
} as const;
export type PhoneAction = keyof typeof PHONE_ACTIONS;

/**
 * Phone requests with Jev on: the action (choice) and what it fills (the
 * stage it moves to; the task, when the push named none), in one call.
 */
export async function jevPhone(
  access: JevAccess,
  projectId: string,
  text: string,
  options: {
    stages: { kind: string; name: string }[];
    /** Set when the push named the task. */
    task?: { id: string; stage: string; title: string };
    tasks: { id: string; stage: string; title: string }[];
  }
): Promise<{ action: PhoneAction; stage?: string; task?: string }> {
  const tasks = fitItems(
    options.tasks,
    JEV_BUDGET_CHARS,
    (task) => task.id.length + head(task.title, 200).length + task.stage.length
  );
  if (tasks.length < options.tasks.length) {
    console.log(
      `[jev] phone request: offered ${tasks.length} of ${options.tasks.length} open tasks: the rest did not fit its window`
    );
  }
  const result = await askRow(
    "phone",
    projectId,
    access,
    {
      request: head(text, 2000),
      ...(options.task ? { task: options.task } : {}),
    },
    {
      action: {
        type: "choice",
        instructions: options.task
          ? "What does `request` ask for, about `task`?"
          : "What does `request` ask for?",
        criteria: PHONE_ACTIONS,
      },
      ...(options.stages.length > 0
        ? {
            stage: {
              type: "choice" as const,
              instructions: "If `request` moves a task, to which stage?",
              criteria: Object.fromEntries(
                options.stages.map((stage) => [
                  stage.name,
                  `${stage.name} (a ${stage.kind} stage)`,
                ])
              ),
            },
          }
        : {}),
      ...(!options.task && tasks.length > 0
        ? {
            task: {
              type: "choice" as const,
              instructions: "Which task is `request` about?",
              criteria: Object.fromEntries(
                tasks.map((task) => [
                  task.id,
                  `${head(task.title, 200)} (in ${task.stage})`,
                ])
              ),
            },
          }
        : {}),
    }
  );
  const { answers } = result;
  return {
    action: answers.action.choice,
    // Each asked only when it has options: absent from the answers otherwise.
    ...(answers.stage?.type === "choice"
      ? { stage: answers.stage.choice }
      : {}),
    ...(answers.task?.type === "choice" ? { task: answers.task.choice } : {}),
  };
}

// --- What work needs of its machine (yes/no ×N) ------------------------------------

/** Each need as Jev is asked it, about `work`: what only a machine that has it can do. */
const NEEDS: Record<WorkNeed, string> = {
  apple:
    "Can `work` be done only on a Mac: building, running or testing an iOS or macOS app, Xcode, a Simulator, or Safari itself? A mention of Apple or of a phone is not enough.",
  linux:
    "Can `work` be done only on Linux: systemd, a Linux package, a Linux-only tool? A mention of a server is not enough.",
  containers:
    "Does doing `work` mean running containers (Docker, Podman, Compose)?",
  browser:
    "Does doing `work` mean driving a web browser: opening pages, filling forms, checking a site as it draws?",
  office:
    "Does doing `work` mean making or changing an Office document (Word, Excel, PowerPoint)?",
  "signed-in":
    "Does doing `work` mean using a website as the person, signed in to their account there?",
  power:
    "Is `work` heavy on the machine: long builds, video or 3D rendering, training or running a model locally, large data?",
};

/**
 * Which of `asked` the work needs: one yes or no each, in one call, yes at
 * {@link MEANING_THRESHOLD}. Jev is never asked which folder or machine: the
 * hub holds each need against what the machines report (work-place.ts).
 */
export async function jevNeeds(
  access: JevAccess,
  projectId: string,
  work: { text: string; title: string },
  asked: readonly WorkNeed[]
): Promise<WorkNeed[]> {
  const questions: Record<string, { type: "boolean"; instructions: string }> =
    Object.fromEntries(
      asked.map((need) => [
        need,
        { type: "boolean" as const, instructions: NEEDS[need] },
      ])
    );
  const result = await askRow(
    "needs",
    projectId,
    access,
    {
      work: {
        title: head(work.title, 200),
        text: head(work.text, JEV_BUDGET_CHARS),
      },
    },
    questions
  );
  return asked.filter(
    (need) => result.answers[need].probability >= MEANING_THRESHOLD
  );
}
