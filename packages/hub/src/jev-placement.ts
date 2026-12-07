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
import type { ProjectStarter, StarterPlace } from "@cawco/core/starters";
import { unhandled } from "@cawco/core/unhandled";
import type {
  Experimental_DecisionQuestion,
  Experimental_DecisionState,
} from "ai";
import { Schema } from "effect";
import { askJev, type JevAccess, jevCost, jevUnanswered } from "./jev";
import type { JevResult } from "./jev-types";
import {
  PLACE_QUESTION,
  reasonRefusal,
  refsOf,
  STARTER_BOUNDS,
  STARTER_RECENT_DAYS,
  type StarterInputs,
  subjectsOf,
} from "./starter-asks";

/** The table's rows, by the words a log line uses. */
const ROWS = {
  triage: "Triage",
  phone: "Phone requests",
  // Asked in project-starters.ts: what a project's board and Caw's panel offer.
  starters: "Starters",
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

// --- Starters (choice ×N) ---------------------------------------------------------

/**
 * A chosen ask at or above this probability is offered. Our own call: the
 * likelier half, as pi-prompt-suggester's "Confidence gate low-quality
 * guesses" asks; fewer starters, or none, is a correct answer.
 */
const STARTER_THRESHOLD = 0.5;

const NONE =
  "Nothing about it is worth offering now: it is fine as it is, or another starter covers it.";

/** What one starters call came to: each place's set in Jev's order, how many answers the grounding gate dropped, and the reasons the reason gate refused. */
export interface JevStarters {
  /** Answers about something not in the inputs, or naming a source not in them: never offered. */
  dropped: number;
  /** Chosen asks whose reason breaks starter-asks.ts `reasonRefusal`'s rules, each with its refusal: never offered. */
  refused: { reason: string; why: string }[];
  starters: Record<StarterPlace, ProjectStarter[]>;
}

/**
 * Starters with Jev on, every place in one call: one choice per thing in
 * the project (starter-asks.ts `subjectsOf`) over the asks that fit it now
 * and `none`. Kept, per place: a chosen ask at or above
 * {@link STARTER_THRESHOLD}, every source in the inputs, its reason one
 * plain sentence (`reasonRefusal`); the likeliest first, at most six. Jev
 * steers by `shown`, the starters offered before and what the person did
 * with each.
 */
export async function jevStarters(
  access: JevAccess,
  projectId: string,
  inputs: StarterInputs
): Promise<JevStarters> {
  const subjects = subjectsOf(inputs);
  const none = (): JevStarters => ({
    dropped: 0,
    refused: [],
    starters: { board: [], routines: [], decisions: [] },
  });
  if (subjects.size === 0) {
    return none();
  }
  const state = {
    project: { name: inputs.name, template: inputs.template },
    agents_md: inputs.agents,
    knowledge: inputs.knowledge,
    tasks: Object.fromEntries(
      inputs.tasks.map((task) => [
        task.id,
        {
          title: task.title,
          stage: task.stage,
          days_in_stage: task.days,
          waits_on_you: task.waitsOnYou,
          ...(task.failed === null ? {} : { last_attempt_failed: task.failed }),
          ...(task.blocked ? { blocked: true } : {}),
        },
      ])
    ),
    repository: {
      branch: inputs.branch,
      commits: inputs.commits,
      has_design_system: inputs.hasDesign,
    },
    failures: inputs.failures,
    recent_kinds: Object.fromEntries(
      inputs.recentKinds.map((kind) => [
        kind.name,
        { filed: kind.count, days: STARTER_RECENT_DAYS, tasks: kind.tasks },
      ])
    ),
    unrouted: inputs.unrouted,
    drafts: inputs.drafts,
    routines: inputs.routines.map((routine) => routine.name),
    shown: inputs.shown,
  };
  const questions = Object.fromEntries(
    [...subjects].map(([id, { place, subject }]) => [
      id,
      {
        type: "choice" as const,
        instructions: {
          about: subject.at,
          place,
          question: `${PLACE_QUESTION[place](subject.at)} \`shown\` holds starters offered before in each place and what the person did with each: one ignored before is less likely wanted, one picked shows what they reach for.`,
        },
        criteria: {
          ...Object.fromEntries(
            Object.entries(subject.asks).map(([name, ask]) => [name, ask.about])
          ),
          none: NONE,
        },
      },
    ])
  );
  const result = await askRow("starters", projectId, access, state, questions);
  const refs = refsOf(inputs);
  let dropped = 0;
  const refused: JevStarters["refused"] = [];
  const kept: { p: number; place: StarterPlace; starter: ProjectStarter }[] =
    [];
  for (const [id, answer] of Object.entries(result.answers)) {
    const asked = subjects.get(id);
    if (!asked) {
      dropped += 1;
      continue;
    }
    const ask = asked.subject.asks[answer.choice];
    const p = answer.probabilities?.[answer.choice] ?? 0;
    if (!ask || p < STARTER_THRESHOLD) {
      continue;
    }
    if (
      !ask.sources.every((source) => refs.has(`${source.kind}:${source.ref}`))
    ) {
      dropped += 1;
      continue;
    }
    const why = reasonRefusal(ask.reason);
    if (why !== null) {
      refused.push({ reason: ask.reason, why });
      continue;
    }
    kept.push({
      p,
      place: asked.place,
      starter: {
        text: ask.text,
        glyph: ask.glyph,
        reason: ask.reason,
        sources: ask.sources,
      },
    });
  }
  /** One place's kept starters: the likeliest first, each text once, at most six. */
  const setOf = (place: StarterPlace): ProjectStarter[] => {
    const texts = new Set<string>();
    return kept
      .filter((each) => each.place === place)
      .sort((a, b) => b.p - a.p)
      .map((each) => each.starter)
      .filter((starter) => {
        if (texts.has(starter.text)) {
          return false;
        }
        texts.add(starter.text);
        return true;
      })
      .slice(0, STARTER_BOUNDS.starters);
  };
  return {
    dropped,
    refused,
    starters: {
      board: setOf("board"),
      routines: setOf("routines"),
      decisions: setOf("decisions"),
    } satisfies Record<StarterPlace, ProjectStarter[]>,
  };
}

/** Starters with Jev off, or failing: none anywhere, and the line says so. */
export const startersOff = (projectId: string, failed?: JevFailed): void =>
  offLine("starters", projectId, "none offered", failed);
