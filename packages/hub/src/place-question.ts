/**
 * The place question (Projects spec §5.1): where a project's work runs,
 * asked of the person while some of that work has no folder that can take it.
 *
 * - **Its answer is a folder**: one they connect, make or copy on a machine
 *   they name (project-connect.ts, project-new-folder.ts), or one that
 *   exists which they tell the project's Caw to add (project-settings.ts
 *   `add_place`). It is no decision card and no session's `ask`,
 *   so no member in Decision rules, no parent and no session settles it.
 * - **Nothing keeps it**: it is read from the work that waits each time Needs
 *   you is ({@link open}), held against the folders as they stand now, so it
 *   goes by itself once a folder can take the work or the work is gone. What
 *   waits: a task's start (`queued_task_starts`, why `place`), a routine's
 *   run (`task_runs.place_held`), a delegate (work-items.ts `heldForPlace`),
 *   and what happened on the project's things (`held_triggers`).
 * - **One per project**, naming everything that waits and the reason that
 *   needs the person most.
 * - **A need is the model's reading**, so the person has a way past it:
 *   Run on <machine> anyway ({@link anyway}) names that machine in each
 *   waiting task's `runs_on`, which asks no model.
 */
import { isFleetProject } from "@cawco/core/fleet-project";
import type { WaitingOffer } from "@cawco/core/project-conversation";
import type { HeldForPlace, PlaceHold } from "@cawco/core/work-place";
import { ElysiaStatus, problem } from "elysia";
import type { DbShape } from "./db";
import type { ProjectRow } from "./db/projects";
import { HELD_REPORT } from "./db/triggers";
import { type Tasks, YOU_ACTOR } from "./tasks";
import type { WorkItems } from "./work-items";
import type { WorkPlaces } from "./work-place";

export interface PlaceQuestionDeps {
  readonly db: Pick<
    DbShape,
    | "listProjects"
    | "machineFactsOf"
    | "project"
    | "queuedTaskStarts"
    | "routines"
    | "taskHeads"
    | "triggers"
  >;
  /** A project's folders moved, or what it asks of them: everything that waits for one is looked at again (server.ts). */
  readonly placesMoved: (projectId: string) => void;
  readonly tasks: Pick<Tasks, "update">;
  readonly workItems: () => Pick<WorkItems, "heldForPlace" | "runAnyway">;
  readonly workPlaces: Pick<WorkPlaces, "fitting" | "now" | "stillHeld">;
}

/** One piece of work that waits, and what holds it now. */
interface Waiting {
  at: number;
  held: HeldForPlace;
  taskId: string | null;
  title: string;
}

/** Which hold the question says when several stand: the one only the person can end first. */
const URGENCY: Record<PlaceHold, number> = {
  none: 0,
  gone: 1,
  unfit: 2,
  away: 3,
};

export const createPlaceQuestion = ({
  db,
  placesMoved,
  tasks,
  workItems,
  workPlaces,
}: PlaceQuestionDeps) => {
  /** Everything of `project` that waits for a folder now, oldest first. */
  const waitingIn = (project: ProjectRow): Waiting[] => {
    const still = (
      one: { at: Date; taskId: string | null; title: string },
      asked: Pick<HeldForPlace, "need" | "runsOn">
    ): Waiting[] => {
      const held = workPlaces.stillHeld(project, asked);
      return held
        ? [{ at: one.at.getTime(), held, taskId: one.taskId, title: one.title }]
        : [];
    };
    const titles = new Map(
      db.taskHeads(project.id).map((task) => [task.id, task.title] as const)
    );
    const starts = db
      .queuedTaskStarts(project.id)
      .filter((queued) => queued.why === "place")
      .flatMap((queued) =>
        still(
          {
            at: queued.queuedAt,
            taskId: queued.taskId,
            title: titles.get(queued.taskId) ?? queued.taskId,
          },
          { need: queued.placeNeed, runsOn: queued.placeRunsOn }
        )
      );
    const runs = db.routines.placeHeldRuns(project.id).flatMap((run) => {
      const routine = db.routines.get(run.triggerId);
      return routine
        ? still(
            {
              at: run.startedAt,
              taskId: routine.taskId,
              title: routine.name,
            },
            { need: run.placeNeed, runsOn: run.placeRunsOn }
          )
        : [];
    });
    const delegates = workItems()
      .heldForPlace()
      .filter((one) => one.projectId === project.id)
      .flatMap((one) =>
        still({ at: one.at, taskId: null, title: one.title }, one.held)
      );
    const heard = project.eventsOn
      ? db.triggers
          .heldOn(project.id)
          // A report held for Caw waits on him, not on a folder.
          .filter((one) => one.kind !== HELD_REPORT)
          .flatMap((one) =>
            still(
              { at: one.at, taskId: null, title: labelOf(one.thingName) },
              { need: null, runsOn: null }
            )
          )
      : [];
    return [...starts, ...runs, ...delegates, ...heard].sort(
      (a, b) => a.at - b.at
    );
  };

  return {
    /** The question of each project whose work waits, as Needs you lists it. */
    open(): WaitingOffer[] {
      return db.listProjects().flatMap((project): WaitingOffer[] => {
        if (isFleetProject(project.id)) {
          return [];
        }
        const waiting = waitingIn(project);
        const [first] = waiting;
        if (!first) {
          return [];
        }
        const [{ held }] = [...waiting].sort(
          (a, b) => URGENCY[a.held.why] - URGENCY[b.held.why]
        );
        const here = held.need && !held.runsOn ? workPlaces.now(project) : null;
        return [
          {
            kind: "place",
            anyway: here?.kind === "folder" ? here.machineId : null,
            fits: workPlaces.fitting(project, held),
            held,
            offeredAt: first.at,
            projectId: project.id,
            waiting: waiting.map(({ taskId, title }) => ({ taskId, title })),
          },
        ];
      });
    },

    /**
     * Run on `machineId` anyway: the work a need holds goes to the project's
     * folder there, the machine named as each task's `runs_on`, so what the
     * model read no longer rules on it.
     */
    async anyway(projectId: string, machineId: string) {
      const project = db.project(projectId);
      const machine = db.machineFactsOf(machineId);
      const place =
        project && machine
          ? workPlaces.now(project, { runsOn: machineId })
          : undefined;
      if (!(project && machine && place?.kind === "folder")) {
        return problem(409, {
          code: "place-anyway-no-folder",
          detail: "The project has no folder on that machine that can run now.",
        });
      }
      const held = waitingIn(project).filter(
        (one) => one.held.need !== null && one.held.runsOn === null
      );
      for (const { taskId } of held) {
        const named = taskId
          ? await tasks.update(
              projectId,
              taskId,
              { runsOn: machine.hostname },
              YOU_ACTOR
            )
          : undefined;
        if (named instanceof ElysiaStatus) {
          return named;
        }
      }
      workItems().runAnyway(projectId, place);
      placesMoved(projectId);
      return { ok: true as const };
    },
  };
};

/** A thing's name with its links' labels alone, as a line of text. */
const LINK = /\[([^\]]*)\]\([^)]*\)/gu;
const labelOf = (name: string): string => name.replace(LINK, "$1");

export type PlaceQuestion = ReturnType<typeof createPlaceQuestion>;
