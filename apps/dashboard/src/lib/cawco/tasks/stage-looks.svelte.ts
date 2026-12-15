/**
 * Each project's stages as the hub reads its stages.md, asked once per
 * project and kept while the page is open, for what names a stage outside
 * the project's page (a return's recap telling a task's move): its look
 * there is the board's column mark (stage-look.ts `markOf`).
 */
import { taskReference } from "@cawco/core/references";
import type { Stage } from "@cawco/core/task-views";
import { SvelteMap } from "svelte/reactivity";
import { readStages } from "../project-tasks";

/** Each project's stages by its id; null where the hub refused them. */
const read = new SvelteMap<string, Stage[] | null>();
const asking = new Set<string>();

/** Project `projectId`'s stages: undefined while they are asked for, null where the hub refused them. */
function stagesOf(projectId: string): Stage[] | null | undefined {
  if (read.has(projectId)) {
    return read.get(projectId);
  }
  if (!asking.has(projectId)) {
    asking.add(projectId);
    readStages(projectId).then(
      (view) => read.set(projectId, view.stages),
      // An unreached hub is asked again on the next read.
      () => asking.delete(projectId)
    );
  }
}

/** Stage `name` of the project task reference `taskId` (`<project>/<task>`) names, as its project's stages.md has it; null until read, or where it has none by that name. */
export function stageOfTask(taskId: string, name: string): Stage | null {
  const at = taskReference(taskId);
  return (
    (at && stagesOf(at.project)?.find((stage) => stage.name === name)) ?? null
  );
}
