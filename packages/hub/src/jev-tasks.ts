/**
 * Jev placement (§5.9) on a project's tasks: the rows that act on the board.
 *
 * - **Duplicates are the filer's**, as its title is: the session that files
 *   a task looks for one it repeats before it files (task_create's
 *   description), and task_create refuses an exact repeat (task-tools.ts
 *   `repeatOf`). No model is asked (owner, 2026-12-07: "the agent who
 *   starts the session should just look if it duplicates something else").
 * - **Triage** (choice), as a task is filed while Jev is on: its `triage`
 *   field. Off: a session triages when asked (the triage skill).
 * - **Jev failing** takes each row's off rule, as Jev off does
 *   (jev-placement.ts `orOff`): nothing waits on Jev.
 * - **Not a routine.** A task that starts on its own (§5.5) is filed
 *   untriaged: it is no one-off work, and only its trigger starts it.
 * - **Phone requests** (choice + fill): a sentence from the phone about the
 *   project. Jev on: Jev picks the action and fills it (the task, the
 *   stage). Off: the project's conversation reads the sentence. The push's own buttons are
 *   not this and always work.
 */

import { taskLink } from "@cawco/core/references";
import { Effect } from "effect";
import { Elysia, ElysiaStatus, problem, t } from "elysia";
import type { Caw } from "./caw";
import type { DbShape } from "./db";
import type { Dispatcher } from "./dispatch";
import { type JevAccess, jevAccess } from "./jev";
import {
  head,
  type JevFailed,
  jevPhone,
  jevTriage,
  offLine,
  orOff,
  type PhoneAction,
  TRIAGE_FIELD,
} from "./jev-placement";
import type { HubLifetimeShape } from "./lifetime";
import {
  hubActor,
  type TaskEvent,
  type Tasks,
  type TaskView,
  YOU_ACTOR,
  YOU_WRITING,
} from "./tasks";

export interface JevTasksDeps {
  readonly caw: Pick<Caw, "tell">;
  readonly db: Pick<
    DbShape,
    | "getInstancesByIds"
    | "getJevSettings"
    | "getOpenRouterConnection"
    | "project"
    | "projectAttempts"
    | "workItemTexts"
  >;
  readonly dispatcher: Pick<Dispatcher, "retryFor" | "startFor">;
  /** The hub's lifetime: what runs after a task is filed is named work on it. */
  readonly lifetime: Pick<HubLifetimeShape, "fork">;
  readonly tasks: Tasks;
}

const words = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** What the hub did for a phone request. */
export interface PhoneDone {
  action: PhoneAction | "conversation";
  decidedBy: "jev" | "conversation";
  stage?: string;
  task?: string;
  text: string;
}

export const createJevTasks = ({
  caw,
  db,
  dispatcher,
  lifetime,
  tasks,
}: JevTasksDeps) => {
  const key = () => jevAccess(db);

  /** Triage with Jev on, for a task just filed: its `triage` field, written as the hub. */
  const triage = async (projectId: string, id: string) => {
    const jev = key();
    if (!jev) {
      return;
    }
    const task = await tasks.get(projectId, id);
    if (task instanceof ElysiaStatus) {
      return task;
    }
    if (task.kind === "done" || task.kind === "dropped") {
      return;
    }
    const state = await orOff(
      () => jevTriage(jev, projectId, task),
      (failed) => {
        offLine(
          "triage",
          projectId,
          `${id} stays untriaged; a session triages it when asked`,
          failed
        );
      }
    );
    if (state === undefined) {
      return;
    }
    const triaged = await tasks.update(
      projectId,
      id,
      { fields: { [TRIAGE_FIELD]: state } },
      hubActor(`Jev triaged it ${state}`)
    );
    if (triaged instanceof ElysiaStatus) {
      return triaged;
    }
    console.log(`[tasks] ${id} in ${projectId}: Jev triaged it ${state}`);
  };

  /** A task just filed, triaged; a routine not. */
  const judgeFiled = async (event: Extract<TaskEvent, { kind: "created" }>) => {
    const task = await tasks.get(event.projectId, event.id);
    if (task instanceof ElysiaStatus) {
      return task;
    }
    // A routine starts on its trigger and is no one-off work to triage
    // (§5.5): its runs never come from dispatch's frontier.
    if (task.routine) {
      return;
    }
    return await triage(event.projectId, event.id);
  };

  /** What runs after a change to a project's tasks: Triage on filing. */
  const taskChanged = (event: TaskEvent): void => {
    if (event.kind === "created") {
      const work = () => judgeFiled(event);
      const unjudged = (why: string) =>
        console.warn(
          `[tasks] ${event.id} in ${event.projectId} was filed; its triage was not judged: ${why}`
        );
      lifetime.fork(
        "task filed",
        Effect.tryPromise(() =>
          work().then(
            (answer) => {
              if (answer) {
                unjudged(answer.response.detail);
              }
            },
            (error: unknown) => unjudged(words(error))
          )
        )
      );
    }
  };

  /** The task a phone request is about, named or picked; refused when there is none. */
  const named = (picked: string | undefined, action: PhoneAction) =>
    picked
      ? picked
      : problem(409, {
          code: "phone-task-unnamed",
          detail: `Jev read the request as “${action}” but it names no task the project has.`,
        });

  /** Your sentence from the phone, to the project's conversation as your words. */
  const toLead = async (
    projectId: string,
    sentence: string,
    about: string | undefined
  ) => {
    const task = about ? await tasks.get(projectId, about) : undefined;
    if (task instanceof ElysiaStatus) {
      return task;
    }
    const woke = await caw.tell(projectId, {
      by: "you",
      kind: "person-request",
      trigger: `the person wrote from their phone${task ? `, about ${taskLink(projectId, task.id, task.title)}` : ""}`,
      words: sentence,
    });
    if (woke instanceof ElysiaStatus) {
      return woke;
    }
  };

  /** Jev's reading of a phone sentence, over the project's stages and open tasks. */
  const phoneByJev = async (
    jev: JevAccess,
    projectId: string,
    sentence: string,
    task: TaskView | undefined
  ) => {
    const [stages, list] = await Promise.all([
      tasks.stages(projectId),
      tasks.list(projectId),
    ]);
    if (stages instanceof ElysiaStatus) {
      return stages;
    }
    if (list instanceof ElysiaStatus) {
      return list;
    }
    const decided = await jevPhone(jev, projectId, sentence, {
      stages: stages.stages.map((stage) => ({
        name: stage.name,
        kind: stage.kind,
      })),
      ...(task
        ? { task: { id: task.id, title: task.title, stage: task.stage } }
        : {}),
      tasks: list.tasks
        .filter((each) => each.kind !== "done" && each.kind !== "dropped")
        .map((each) => ({ id: each.id, title: each.title, stage: each.stage })),
    });
    const about = task?.id ?? decided.task;
    console.log(
      `[phone] ${projectId}: Jev read “${head(sentence, 80)}” as ${decided.action}${about ? ` on ${about}` : ""}${decided.action === "move" ? ` to ${decided.stage}` : ""}`
    );
    return { ...decided, about };
  };

  /** An attempt started or retried for a phone request, as its answer. */
  const phoneStarted = (
    action: "retry" | "start",
    started: Awaited<ReturnType<Dispatcher["startFor"]>>
  ) => {
    if (started instanceof ElysiaStatus) {
      return started;
    }
    const done: PhoneDone = {
      decidedBy: "jev",
      action,
      task: started.task,
      text: started.text,
    };
    return done;
  };

  /** Each action Jev can read a phone sentence as, done as you. */
  const PHONE_DOES = {
    start: async (
      projectId: string,
      _sentence: string,
      about?: string,
      _stage?: string
    ) => {
      const ref = named(about, "start");
      return ref instanceof ElysiaStatus
        ? ref
        : phoneStarted(
            "start",
            await dispatcher.startFor(projectId, ref, undefined)
          );
    },
    retry: async (
      projectId: string,
      _sentence: string,
      about?: string,
      _stage?: string
    ) => {
      const ref = named(about, "retry");
      return ref instanceof ElysiaStatus
        ? ref
        : phoneStarted(
            "retry",
            await dispatcher.retryFor(projectId, ref, undefined)
          );
    },
    move: async (
      projectId: string,
      _sentence: string,
      about?: string,
      stage?: string
    ) => {
      if (!stage) {
        return problem(409, {
          code: "phone-no-stages",
          detail:
            "Jev read the request as a move, but the project has no stages.",
        });
      }
      const ref = named(about, "move");
      if (ref instanceof ElysiaStatus) {
        return ref;
      }
      const moved = await tasks.move(
        projectId,
        ref,
        stage,
        YOU_ACTOR,
        "asked from the phone"
      );
      if (moved instanceof ElysiaStatus) {
        return moved;
      }
      const done: PhoneDone = {
        decidedBy: "jev",
        action: "move",
        task: moved.id,
        stage: moved.stage,
        text: `${moved.id} is in ${moved.stage}.`,
      };
      return done;
    },
    comment: async (
      projectId: string,
      sentence: string,
      about?: string,
      _stage?: string
    ) => {
      const ref = named(about, "comment");
      if (ref instanceof ElysiaStatus) {
        return ref;
      }
      const commentedOn = await tasks.comment(
        projectId,
        ref,
        sentence,
        YOU_WRITING
      );
      if (commentedOn instanceof ElysiaStatus) {
        return commentedOn;
      }
      const done: PhoneDone = {
        decidedBy: "jev",
        action: "comment",
        task: commentedOn.id,
        text: `Noted on ${commentedOn.id}.`,
      };
      return done;
    },
    caw: async (
      projectId: string,
      sentence: string,
      about?: string,
      _stage?: string
    ) => {
      const told = await toLead(projectId, sentence, about);
      if (told) {
        return told;
      }
      const done: PhoneDone = {
        decidedBy: "jev",
        action: "caw",
        ...(about ? { task: about } : {}),
        text: "Caw reads it.",
      };
      return done;
    },
  };

  /**
   * A sentence from the phone about the project (Phone requests, choice +
   * fill). Jev on: Jev picks the action and fills it, and the hub does it as
   * you. Off: the project's conversation reads the sentence, as your words.
   */
  const phoneRequest = async (
    projectId: string,
    text: string,
    taskId: string | undefined
  ) => {
    const sentence = text.trim();
    if (!sentence) {
      return problem(400, {
        code: "phone-request-empty",
        detail: "A request needs words.",
      });
    }
    const task = taskId ? await tasks.get(projectId, taskId) : undefined;
    if (task instanceof ElysiaStatus) {
      return task;
    }
    /** Phone requests' off rule: the project's conversation reads the sentence. */
    const byLead = async (failed?: JevFailed) => {
      offLine(
        "phone",
        projectId,
        `the project's conversation reads the sentence${task ? ` about ${task.id}` : ""}`,
        failed
      );
      const told = await toLead(projectId, sentence, task?.id);
      if (told) {
        return told;
      }
      const done: PhoneDone = {
        decidedBy: "conversation",
        action: "conversation",
        text: "Caw reads it.",
      };
      return done;
    };
    const jev = key();
    if (!jev) {
      return await byLead();
    }
    const decided = await orOff(
      () => phoneByJev(jev, projectId, sentence, task),
      (failed) => ({ failed })
    );
    if ("failed" in decided) {
      return await byLead(decided.failed);
    }
    if (decided instanceof ElysiaStatus) {
      return decided;
    }
    return await PHONE_DOES[decided.action](
      projectId,
      sentence,
      decided.about,
      decided.stage
    );
  };

  return { taskChanged, phoneRequest };
};

export type JevTasks = ReturnType<typeof createJevTasks>;

/** The phone's request route: one sentence about a project, and optionally its task. */
export const phoneRequestRoutes = (jevTasks: JevTasks) =>
  new Elysia().post(
    "/api/projects/:id/requests",
    {
      body: t.Object({ text: t.String(), taskId: t.Optional(t.String()) }),
    },
    async ({ params, body, request, server }) => {
      // Starting an attempt, or Caw, can take a while.
      server?.timeout(request, 0);
      // What fails beyond a refusal is Jev's or Caw's, not the hub's.
      try {
        return await jevTasks.phoneRequest(params.id, body.text, body.taskId);
      } catch (error) {
        return problem(502, { code: "jev-folder", detail: words(error) });
      }
    }
  );
