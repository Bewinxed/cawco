/**
 * The person's writing on a task (PRD §5.3, tsk-141, tsk-310): a comment, a
 * to-do or a task they add at the board or the phone is input, no @ needed.
 * Each task's pieces are gathered until {@link QUIET_MS} passes with nothing
 * new, then go as one trigger on the task (triggers.ts). While no session can
 * take them (Caw asleep, no machine online) they go at once: the project
 * holds them, says so on the task, and gathers them itself for the session
 * that will read them. The trigger's hearers, in order: the task's running
 * attempt hears it, else the session already on the task, else a fresh one
 * that folds them into the task and answers under it (the
 * project-task-input skill). Never the project's Caw conversation.
 *
 * - Only a change whose actor carries `words` (tasks.ts `YOU_WRITING`, set by
 *   the person's routes alone) is gathered: what an agent, Caw or the hub
 *   writes wakes nothing, so a session's own edits and answers never loop.
 * - The project's `hearsTasks` and `attemptsHearComments` switches are the
 *   router's to read as the trigger goes.
 * - Each piece is the database's (`task_input`) from before the write that
 *   puts it on its task (tasks.ts `placeTask`) until the step that records
 *   who has it (trigger-event.ts `taken`), so a hub that ends anywhere
 *   between tells it once it is back ({@link createTaskInput}'s `resume`).
 *   A comment the brief of a session started on the task says is let go of
 *   as that brief is recorded (dispatch.ts `startBriefed`, `startRun`), and
 *   nothing goes while such a start is under way ({@link TaskTurns}).
 *   What waits in memory is the quiet spell alone. Their approval of a task
 *   is kept the same way, and goes its own ({@link TaskInputDeps.approved}).
 */

import { makeKeyedLock } from "@cawco/core/keyed-lock";
import { taskLink } from "@cawco/core/references";
import { unhandled } from "@cawco/core/unhandled";
import { ElysiaStatus } from "elysia";
import type { TaskInputDb, TaskInputRow } from "./db/task-input";
import type { HubLifetimeShape, HubTimer } from "./lifetime";
import type { TaskEvent, Tasks, TaskView } from "./tasks";
import type { TriggerEvent } from "./trigger-event";
import type { Routed } from "./triggers";

/** How long a task's pieces wait for the next before they go together, ms. */
const QUIET_MS = 10_000;

/** The task `event` says the person wrote on; undefined when they wrote on none. */
const writtenOn = (event: TaskEvent): string | undefined => {
  if (event.kind === "created") {
    return event.actor.words ? event.id : undefined;
  }
  return event.kind === "changed" &&
    (event.comment?.actor.words || event.todos?.actor.words)
    ? event.id
    : undefined;
};

/** The pieces that are writing, which go together; an approval goes by itself. */
const WRITING = ["comment", "task", "todo"] as const;

/** Whether piece `one` is on its task as the task reads now: a comment by the moment it was written with, its own on that task. */
const stands = (one: TaskInputRow, task: TaskView): boolean => {
  switch (one.kind) {
    case "approval":
      return task.stage === one.movedTo;
    case "comment":
      return task.comments.some((each) => each.at === one.at.getTime());
    case "todo":
      return task.todos.some((each) => each.text === one.text);
    case "task":
      return task.title === one.text;
    default:
      return unhandled("task writing", one.kind);
  }
};

/** One task's gathered pieces as one trigger on it: what the person wrote, verbatim, and what they added. */
const inputEvent = (
  projectId: string,
  task: { id: string; title: string },
  written: readonly TaskInputRow[]
): TriggerEvent => {
  const link = taskLink(projectId, task.id, task.title);
  const comments = written.flatMap((one) =>
    one.kind === "comment" ? [one.text] : []
  );
  const todos = written.flatMap((one) =>
    one.kind === "todo" ? [one.text] : []
  );
  const added = written.some((one) => one.kind === "task");
  const acts = [
    ...(added ? [`They added the task ${link} at the board.`] : []),
    ...(todos.length > 0
      ? [
          `They added ${todos.length === 1 ? "a to-do" : `${todos.length} to-dos`} to ${task.id}:\n${todos.map((text) => `- ${text}`).join("\n")}`,
        ]
      : []),
  ];
  let what = `The person added to-dos to ${link}.`;
  if (comments.length > 0) {
    what =
      comments.length === 1
        ? `The person commented on ${link}.`
        : `The person commented ${comments.length} times on ${link}, in order.`;
  } else if (added) {
    what = `The person added ${link}.`;
  }
  return {
    kind: "task-input",
    thing: { kind: "task", id: task.id, name: link },
    what,
    delta: [...comments, ...acts].join("\n\n"),
    personSaid: [...comments, ...todos.map((text) => `- ${text}`)],
    ...(comments.length > 0
      ? {
          comments: written.flatMap((one) =>
            one.kind === "comment" ? [one.at.getTime()] : []
          ),
        }
      : {}),
    who: "you",
  };
};

const keyOf = (projectId: string, taskId: string): string =>
  `${projectId}\0${taskId}`;

/**
 * One task's turn: what the person wrote on it going to a session, or a
 * session starting on it (dispatch.ts), one at a time. A start's brief is
 * written from the task well before it is recorded, so a comment sent
 * between the two would be told twice.
 */
export interface TaskTurns {
  readonly run: <A>(
    projectId: string,
    taskId: string,
    work: () => Promise<A>
  ) => Promise<A>;
}

export const makeTaskTurns = (): TaskTurns => {
  const turns = makeKeyedLock<string>();
  return {
    run: (projectId, taskId, work) => turns.run(keyOf(projectId, taskId), work),
  };
};

export interface TaskInputDeps {
  /** The person's approval kept for a task goes on (task-approval.ts `tell`). */
  readonly approved: (projectId: string, taskId: string) => void;
  /** Whether no session can take a trigger now, so the router would hold it (triggers.ts `barred`). */
  readonly barred: (projectId: string, event: TriggerEvent) => Promise<boolean>;
  readonly db: Pick<TaskInputDb, "all" | "landed" | "letGo" | "owedOn">;
  readonly lifetime: Pick<HubLifetimeShape, "after" | "cancel">;
  /** The quiet spell; {@link QUIET_MS} unless a test shortens it. */
  readonly quietMs?: number;
  /** A trigger on the task, to the router (triggers.ts `route`): who has it. */
  readonly route: (projectId: string, event: TriggerEvent) => Promise<Routed>;
  readonly tasks: Pick<Tasks, "get">;
  readonly turns: TaskTurns;
}

export const createTaskInput = ({
  approved,
  barred,
  db,
  lifetime,
  quietMs = QUIET_MS,
  route,
  tasks,
  turns,
}: TaskInputDeps) => {
  /** Each task's quiet spell under way, by project and task. */
  const quiet = new Map<string, HubTimer>();

  /**
   * What is owed on one task, a trigger on it; let go of as someone has it,
   * or once the task is gone. `whileBarred`: only when no session can take it
   * now, so the task says at once that it waits.
   */
  const send = async (
    projectId: string,
    taskId: string,
    whileBarred = false
  ): Promise<void> => {
    const owed = db.owedOn(projectId, taskId, WRITING);
    if (owed.length === 0) {
      return;
    }
    const letGo = () => db.letGo(owed.map((one) => one.id));
    const nowhere = (why: string) => {
      letGo();
      console.warn(
        `[tasks] what you wrote on ${taskId} in ${projectId} went nowhere: ${why}`
      );
    };
    const task = await tasks.get(projectId, taskId);
    if (task instanceof ElysiaStatus && task.response.code === "task-missing") {
      nowhere(task.response.detail);
      return;
    }
    // A task that can't be read now is named by its id alone.
    const title = task instanceof ElysiaStatus ? taskId : task.title;
    const event = inputEvent(projectId, { id: taskId, title }, owed);
    if (whileBarred && !(await barred(projectId, event))) {
      return;
    }
    const routed = await route(projectId, { ...event, taken: letGo });
    if (routed.to === "lost" || routed.to === "kept") {
      nowhere(routed.why);
    }
  };

  /** {@link send} in its task's turn, so pieces written meanwhile go after, alone; its failure logged: what it was to send is still owed. */
  const sendNext = (
    projectId: string,
    taskId: string,
    whileBarred = false
  ): void => {
    turns
      .run(projectId, taskId, () => send(projectId, taskId, whileBarred))
      .catch((error: unknown) =>
        console.warn(
          `[tasks] what you wrote on ${taskId} in ${projectId} is still owed: ${error instanceof Error ? error.message : String(error)}`
        )
      );
  };

  /** What is owed on one task goes once nothing new is written on it for the quiet spell. */
  const sendOnceQuiet = (projectId: string, taskId: string): void => {
    const key = keyOf(projectId, taskId);
    lifetime.cancel(quiet.get(key));
    quiet.set(
      key,
      lifetime.after("task input sent", quietMs, () => {
        quiet.delete(key);
        sendNext(projectId, taskId);
      })
    );
  };

  /** A piece kept as the hub ended before it knew the write went through: owed when its task has it, else let go. */
  const settle = async (one: TaskInputRow): Promise<void> => {
    const task = await tasks.get(one.projectId, one.taskId);
    if (!(task instanceof ElysiaStatus) && stands(one, task)) {
      db.landed([one.id]);
    } else if (
      !(task instanceof ElysiaStatus) ||
      task.response.code === "task-missing"
    ) {
      db.letGo([one.id]);
    }
  };

  return {
    /** Gathers the person's writing an event says of; its task's pieces go once it falls quiet, or at once while no session can take them. */
    taskChanged: (event: TaskEvent): void => {
      const taskId = writtenOn(event);
      if (taskId !== undefined) {
        sendOnceQuiet(event.projectId, taskId);
        sendNext(event.projectId, taskId, true);
      }
    },
    /** What a hub before this one kept and told nobody, told as the rest is. */
    resume: async (): Promise<void> => {
      for (const one of db.all()) {
        if (!one.landed) {
          await settle(one);
        }
        if (one.kind === "approval") {
          approved(one.projectId, one.taskId);
        } else {
          sendOnceQuiet(one.projectId, one.taskId);
        }
      }
    },
  };
};
