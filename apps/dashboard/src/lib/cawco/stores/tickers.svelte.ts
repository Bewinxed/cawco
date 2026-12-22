/**
 * Counts that move each time the hub says a project's tasks, decision pages
 * or blocks changed, for the views that read them again when they move; and
 * each project's suggestions as the hub last told them while this page stood.
 */
import type { ProjectSuggestions } from "@cawco/core/project-suggestions";
import type { FrameOf } from "../hub/frames";

const tickersState = $state<{
  /**
   * How many times each project's tasks have changed since this page
   * connected, by project id (`tasks.changed` frames): what shows its tasks
   * reads them again when it moves.
   */
  tasksChanged: Record<string, number>;

  /**
   * How many `tasks.changed` frames have named each task, by
   * `projectId/taskId`, and how many named none, by project id: an open
   * task reads itself again when either moves (`taskChangedOf`).
   */
  taskChanged: Record<string, number>;
  tasksChangedUnnamed: Record<string, number>;

  /**
   * How many times each project's decision pages have changed since this
   * page connected (`decisions.changed` frames): the Decisions tab reads them
   * again when it moves.
   */
  decisionsChanged: Record<string, number>;

  /**
   * How many times each project's arrangement of blocks has changed since
   * this page connected (`blocks.changed` frames): its pages read it again
   * when it moves.
   */
  blocksChanged: Record<string, number>;

  /**
   * Each project's suggestions as the hub last told them while this page
   * was connected (`suggestions.changed` frames), by project id: newer than
   * the set its stages read carried.
   */
  suggestions: Record<string, ProjectSuggestions>;

  /** How many `projects.changed` frames this page has heard ({@link tickersStore.projectsTold}). */
  projectsTold: number;
}>({
  tasksChanged: {},
  taskChanged: {},
  tasksChangedUnnamed: {},
  decisionsChanged: {},
  blocksChanged: {},
  suggestions: {},
  projectsTold: 0,
});

export function takeProjectsChanged(): void {
  tickersState.projectsTold += 1;
}

export function takeTasksChanged(frame: FrameOf<"tasks.changed">): void {
  tickersState.tasksChanged[frame.projectId] =
    (tickersState.tasksChanged[frame.projectId] ?? 0) + 1;
  if (frame.taskId) {
    const named = `${frame.projectId}/${frame.taskId}`;
    tickersState.taskChanged[named] =
      (tickersState.taskChanged[named] ?? 0) + 1;
  } else {
    tickersState.tasksChangedUnnamed[frame.projectId] =
      (tickersState.tasksChangedUnnamed[frame.projectId] ?? 0) + 1;
  }
}

export function takeDecisionsChanged(
  frame: FrameOf<"decisions.changed">
): void {
  tickersState.decisionsChanged[frame.projectId] =
    (tickersState.decisionsChanged[frame.projectId] ?? 0) + 1;
}

export function takeBlocksChanged(frame: FrameOf<"blocks.changed">): void {
  tickersState.blocksChanged[frame.projectId] =
    (tickersState.blocksChanged[frame.projectId] ?? 0) + 1;
}

/**
 * A set heard before the socket went may have been replaced while it was
 * away: the stages each page reads again on a connection carry the newer.
 */
export function forgetSuggestions(): void {
  tickersState.suggestions = {};
}

export function takeSuggestions(frame: FrameOf<"suggestions.changed">): void {
  tickersState.suggestions[frame.projectId] = frame.suggestions;
}

/** The counts that move as a project's tasks, decisions and blocks change, and its suggestions. */
export const tickersStore = {
  /**
   * A count that moves each time the hub says the projects changed, whether
   * or not a row of theirs did: what a project's Caw is doing (a start begun
   * or refused) is in his view, not in the row.
   */
  get projectsTold(): number {
    return tickersState.projectsTold;
  },
  /** A count that moves each time the project's tasks change (`tasks.changed`). */
  tasksChangedOf: (projectId: string): number =>
    tickersState.tasksChanged[projectId] ?? 0,
  /** A count that moves each time a `tasks.changed` frame names the task, or names none of the project's. */
  taskChangedOf: (projectId: string, taskId: string): number =>
    (tickersState.taskChanged[`${projectId}/${taskId}`] ?? 0) +
    (tickersState.tasksChangedUnnamed[projectId] ?? 0),
  /** A count that moves each time the project's decision pages change (`decisions.changed`). */
  decisionsChangedOf: (projectId: string): number =>
    tickersState.decisionsChanged[projectId] ?? 0,
  /** A count that moves each time the project's arrangement of blocks changes (`blocks.changed`). */
  blocksChangedOf: (projectId: string): number =>
    tickersState.blocksChanged[projectId] ?? 0,
  /**
   * The project's suggestions: the set the hub last told while this page
   * was connected, else `read`, the set its stages read carried.
   */
  suggestionsOf: (
    projectId: string,
    read: ProjectSuggestions | undefined
  ): ProjectSuggestions | undefined =>
    tickersState.suggestions[projectId] ?? read,
};
