import { makeKeyedLock } from "@cawco/core/keyed-lock";

/** A task of a project, as one key. */
export const taskKey = (projectId: string, taskId: string): string =>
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
  /** `work` in the turn of every task of `taskIds` at once, taken in one order whoever asks, so two of these never wait on each other. */
  readonly runAll: <A>(
    projectId: string,
    taskIds: readonly string[],
    work: () => Promise<A>
  ) => Promise<A>;
}

export const makeTaskTurns = (): TaskTurns => {
  const turns = makeKeyedLock<string>();
  const run: TaskTurns["run"] = (projectId, taskId, work) =>
    turns.run(taskKey(projectId, taskId), work);
  return {
    run,
    runAll: (projectId, taskIds, work) =>
      [...new Set(taskIds)]
        .sort()
        .reduceRight(
          (inner, taskId) => () => run(projectId, taskId, inner),
          work
        )(),
  };
};
