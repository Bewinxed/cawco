/**
 * A task's wait that can no longer settle on its own, told to the person
 * once: a pull request closed unmerged, or an Actions run gone red
 * (task-waits.ts `GITHUB_FLAG`). The task reads blocked on the board either
 * way; this is the one time it reaches the person, as a condition stopped
 * unmet does (routines.ts `stopCheck`): a comment on the task as the hub,
 * which wakes no one, and a push that opens the task. Never a line in the
 * project's Caw chat.
 *
 * - **When.** A second after any change to a project's tasks (tasks.ts
 *   `listen`), which every move of a pull request or run waited on is
 *   (tasks.ts `waitsMoved` says it as `changed`), and a task written to
 *   wait on one already red is too. A project none of whose tasks waits on
 *   GitHub, and that keeps none told, is not read.
 * - **Once.** Each wait told is kept (db task-wait-flags.ts), one per task
 *   and target, so a later look, a hub restart among them, tells nobody
 *   again. Only a task's own waits are told: a part inheriting its whole's
 *   wait is the whole's notice.
 * - **Again.** A kept wait goes once it reads open, merged, running or
 *   green (a pull request reopened, a run run again), so its next flag is
 *   news and is told; it also goes once its task is done or dropped, or no
 *   longer waits on it. A wait not read yet since the hub started
 *   (`checking`) keeps its row: it is told nothing again when the read
 *   comes back as it was.
 */

import { detach } from "@cawco/core/detach";
import { isOneOf } from "@cawco/core/one-of";
import type { WaitState } from "@cawco/core/task-views";
import { CLOSED_STAGE_KINDS } from "@cawco/core/views";
import { waitTarget } from "@cawco/core/wait-targets";
import { taskLinkWords } from "@cawco/core/words/task-links";
import { ElysiaStatus } from "elysia";
import type { TaskWaitFlagsDb, TaskWaitKey } from "./db/task-wait-flags";
import type { HubLifetimeShape } from "./lifetime";
import { createProjectLooks } from "./project-looks";
import type { Push } from "./push";
import {
  byRank,
  hubActor,
  type TaskEvent,
  type Tasks,
  type TaskWords,
} from "./tasks";

/** A change's look waits this long, so a burst of changes looks once. */
const SETTLE_MS = 1000;

/** The kinds of wait told here: GitHub's. */
const GITHUB_KINDS: ReadonlySet<string> = new Set(["pr", "run"]);

export interface WaitFlagsDeps {
  /** The waits told, kept. */
  readonly kept: TaskWaitFlagsDb;
  readonly lifetime: HubLifetimeShape;
  readonly push: Pick<Push, "waitFlagged">;
  readonly tasks: Pick<
    Tasks,
    "comment" | "waitHandles" | "waitStates" | "waitersOf" | "words"
  >;
}

const keyOf = ({ taskId, target }: TaskWaitKey): string =>
  `${taskId}\0${target}`;

/** Whether a handle as a file keeps it is a wait on a pull request or run. */
const onGitHub = (handle: string): boolean => {
  const target = waitTarget(handle);
  return target !== undefined && GITHUB_KINDS.has(target.kind);
};

export const createWaitFlags = ({
  kept,
  lifetime,
  push,
  tasks,
}: WaitFlagsDeps) => {
  /** Tells the person once that `task`'s wait `wait` can no longer settle. */
  const tell = (projectId: string, task: TaskWords, wait: WaitState): void => {
    const kind = wait.kind === "pr" ? "pr" : "run";
    const title =
      kind === "pr"
        ? taskLinkWords.closedUnmergedNote(wait.label)
        : taskLinkWords.runFailedNote(wait.label);
    detach(
      tasks
        .comment(
          projectId,
          task.id,
          `**${title}**\n\n${taskLinkWords.blockedNoteBody(kind)}`,
          hubActor(`its wait on ${wait.target} is ${wait.state}`)
        )
        .then((said) => {
          if (said instanceof ElysiaStatus) {
            console.warn(
              `[wait flags] ${projectId} ${task.id}: not said on the task: ${said.response.detail}`
            );
          }
        }),
      "wait flags"
    );
    const key = { taskId: task.id, target: wait.target };
    push.waitFlagged({
      line: title,
      projectId,
      // Counted while it is still kept: a wait that reads well again before the burst goes out is not.
      still: () => kept.of(projectId).some((one) => keyOf(one) === keyOf(key)),
      target: wait.target,
      taskId: task.id,
      title: task.title,
    });
    console.info(
      `[wait flags] ${projectId} ${task.id}: ${wait.target} ${wait.state}, told`
    );
  };

  /** Whether `task` is done or dropped: its waits are told no more. */
  const closed = (task: TaskWords): boolean =>
    isOneOf(CLOSED_STAGE_KINDS, task.kind);

  /** Tells each of `task`'s own GitHub waits (`waits`) newly flagged, adding each that stays kept to `standing`. */
  const readTask = (
    projectId: string,
    task: TaskWords,
    waits: readonly WaitState[],
    standing: Set<string>
  ): void => {
    for (const wait of waits) {
      const key = { taskId: task.id, target: wait.target };
      // Not read yet since the hub started: what was told stays told.
      if (wait.flag || wait.state === "checking") {
        standing.add(keyOf(key));
      }
      if (wait.flag && kept.keep(projectId, key)) {
        tell(projectId, task, wait);
      }
    }
  };

  /** Tells each wait newly flagged, and lets go of each kept one that reads well again or is gone; the list's refusal. */
  const lookAt = async (projectId: string) => {
    const told = kept.of(projectId);
    const handles = tasks.waitHandles(projectId).filter(onGitHub);
    if (handles.length === 0 && told.length === 0) {
      return;
    }
    const waits = await tasks.waitStates(projectId, handles);
    if (waits instanceof ElysiaStatus) {
      return waits;
    }
    const waiting = handles.map((handle) => tasks.waitersOf(projectId, handle));
    const read = await tasks.words(projectId, waiting.flat());
    if (read instanceof ElysiaStatus) {
      return read;
    }
    /** The waits whose row stays: flagged, or not read yet. */
    const standing = new Set<string>();
    for (const task of [...read.values()]
      .flatMap((one) => (one instanceof ElysiaStatus ? [] : [one]))
      .filter((one) => !closed(one))
      .sort(byRank)) {
      readTask(
        projectId,
        task,
        waits.filter((_, at) => waiting[at].includes(task.id)),
        standing
      );
    }
    for (const one of told.filter((each) => !standing.has(keyOf(each)))) {
      kept.drop(projectId, one);
    }
  };

  const { soon } = createProjectLooks({
    lifetime,
    lookAt,
    name: "wait flags",
    settleMs: SETTLE_MS,
  });

  return {
    /** A project's tasks changed (tasks.ts `listen`), a wait's state among them: it is looked at again shortly. */
    taskChanged(event: TaskEvent): void {
      soon(event.projectId);
    },
  };
};
