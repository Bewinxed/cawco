/**
 * A new folder of a project's, made on a machine the person names (the
 * place question's New folder, dashboard project/PlaceAsk.svelte; Projects
 * spec §5.1): a copy of the project's files, from the nearest place that has
 * them now.
 *
 * - **A folder of it on a machine that is online**: a move's copy (moves.ts
 *   `start`), its unsaved work included.
 * - **Else its saved code** (moves.ts `startSaved`): its outside remote, or
 *   the hub's repository. What was never pushed stays on the machine that is
 *   away, and the preview says so.
 * - **Nothing anywhere** (a project with no files yet): an empty folder.
 * - **Files only on a machine that is away**: refused, naming it. An empty
 *   folder there would be another project's start under this one's name.
 *
 * A folder that already holds something is never written into: the person
 * connects it instead (project-connect.ts).
 */
import { isFleetProject } from "@cawco/core/fleet-project";
import type { MoveJob } from "@cawco/core/move";
import type { NewFolderPlan } from "@cawco/core/project-folders";
import { shellQuote } from "@cawco/core/shell-quote";
import { workPlaceWords } from "@cawco/core/words/work-place";
import { ElysiaStatus, problem } from "elysia";
import type { ClosureContext } from "./closure-context";
import type { ProjectRow } from "./db/projects";
import type { createMoves } from "./moves";
import { scratchPlaceRefusal } from "./project-place-scratch";
import { placesChanged } from "./project-placements";

export interface NewFolderDeps extends Pick<
  ClosureContext,
  "askedMachinePath" | "db" | "machineName" | "online" | "runOnMachine"
> {
  readonly moves: Pick<
    ReturnType<typeof createMoves>,
    "estimate" | "folderAt" | "savedCopyOf" | "start" | "startSaved"
  >;
}

/** What a new folder came to: the copy under way, or (an empty one) made at once. */
export interface NewFolderMade {
  move: MoveJob | null;
}

export const createProjectNewFolder = (deps: NewFolderDeps) => {
  const { db, moves } = deps;

  /** The project and the folder asked for, on a machine that is online; or the refusal. */
  const asked = (projectId: string, machineId: string, raw: string) => {
    const project = db.project(projectId);
    if (!project) {
      return problem(404, {
        code: "place-project-unknown",
        detail: "No project with that id on this hub.",
      });
    }
    if (isFleetProject(projectId)) {
      return problem(409, {
        code: "place-fleet-kept",
        detail: workPlaceWords.fleet,
      });
    }
    if (!deps.online(machineId)) {
      return problem(409, {
        code: "place-machine-away",
        detail: workPlaceWords.machineAway(deps.machineName(machineId)),
      });
    }
    const path = deps.askedMachinePath(machineId, raw);
    if (path instanceof ElysiaStatus) {
      return path;
    }
    return (
      scratchPlaceRefusal(db.machineHome(machineId), path) ?? { project, path }
    );
  };

  /** What the folder is made from now: a folder of the project's that can be read, else its saved code. */
  const fromOf = async (project: ProjectRow) => {
    const live = project.places.find(
      (place) =>
        place.kind === "checkout" &&
        !place.missing &&
        deps.online(place.machineId)
    );
    return live
      ? {
          kind: "machine" as const,
          machineId: live.machineId,
          placeId: live.id,
        }
      : await moves.savedCopyOf(project);
  };

  /** The machines whose folders of the project can't be read now: what only they hold stays there. */
  const awayOf = (project: ProjectRow): string[] => [
    ...new Set(
      project.places.flatMap((place) =>
        place.kind === "checkout" && !deps.online(place.machineId)
          ? [deps.machineName(place.machineId)]
          : []
      )
    ),
  ];

  const onlyThere = (project: ProjectRow, machines: string[]) =>
    problem(409, {
      code: "place-files-away",
      detail: workPlaceWords.onlyThere(
        project.name,
        machines.map(deps.machineName)
      ),
    });

  /** What a copy of the project's folder `placeId` on `machineId` at `path` would do. */
  const previewCopy = async (
    project: ProjectRow,
    from: { kind: "machine"; machineId: string; placeId: string },
    target: { machineId: string; path: string }
  ) => {
    const estimate = await moves.estimate(project.id, target.machineId, {
      from: from.placeId,
      path: target.path,
    });
    if (estimate instanceof ElysiaStatus) {
      return estimate;
    }
    const taken = estimate.needed
      ? estimate.refused
      : workPlaceWords.somethingThere(
          estimate.display,
          deps.machineName(target.machineId)
        );
    if (taken) {
      return problem(409, { code: "place-folder-taken", detail: taken });
    }
    const copied: NewFolderPlan = {
      approved: estimate.ask?.key ?? null,
      forecast: {
        state: "ready",
        lines: [workPlaceWords.newFrom(from, project.name, deps.machineName)],
      },
    };
    return copied;
  };

  /** The refusal of a folder that already holds something; nothing when it is free. */
  const takenAt = async (machineId: string, path: string) => {
    const there = await moves.folderAt(machineId, path);
    return there.exists && !there.empty
      ? problem(409, {
          code: "place-folder-taken",
          detail: workPlaceWords.somethingThere(
            path,
            deps.machineName(machineId)
          ),
        })
      : undefined;
  };

  /** `POST /api/projects/:id/places/new/preview`: what making the folder would do, before anything runs. */
  const preview = async (projectId: string, machineId: string, raw: string) => {
    const found = asked(projectId, machineId, raw);
    if (found instanceof ElysiaStatus) {
      return found;
    }
    const { project, path } = found;
    const from = await fromOf(project);
    if (from.kind === "only-there") {
      return onlyThere(project, from.machines);
    }
    if (from.kind === "machine") {
      return await previewCopy(project, from, { machineId, path });
    }
    const taken = await takenAt(machineId, path);
    if (taken) {
      return taken;
    }
    const away = from.kind === "empty" ? [] : awayOf(project);
    const plan: NewFolderPlan = {
      approved: null,
      forecast: {
        state: "ready",
        lines: [
          workPlaceWords.newFrom(from, project.name, deps.machineName),
          ...(away.length > 0 ? [workPlaceWords.staysBehind(away)] : []),
        ],
      },
    };
    return plan;
  };

  /** An empty folder made, and the project's from then on. */
  const makeEmpty = async (
    project: ProjectRow,
    machineId: string,
    path: Exclude<ReturnType<typeof asked>, { "~status": true }>["path"]
  ) => {
    const taken = await takenAt(machineId, path);
    if (taken) {
      return taken;
    }
    const made = await deps.runOnMachine(
      machineId,
      "/",
      `mkdir -p ${shellQuote(path)}`
    );
    if (made.exitCode !== 0) {
      return problem(409, {
        code: "place-folder-unmade",
        detail: workPlaceWords.notMade(
          path,
          deps.machineName(machineId),
          made.stderr.trim() || `exit ${made.exitCode}`
        ),
      });
    }
    const { place, added } = db.addPlace({
      projectId: project.id,
      machineId,
      path,
      kind: "checkout",
    });
    db.setPlaceFolder(place.id, true);
    if (added) {
      placesChanged(machineId, project.id);
    }
    const answer: NewFolderMade = { move: null };
    return answer;
  };

  /** `POST /api/projects/:id/places/new`: the folder made, or its copy started; `approved` is the yes its preview asked for. */
  const make = async (
    projectId: string,
    machineId: string,
    raw: string,
    approved: string | undefined
  ) => {
    const found = asked(projectId, machineId, raw);
    if (found instanceof ElysiaStatus) {
      return found;
    }
    const { project, path } = found;
    const from = await fromOf(project);
    switch (from.kind) {
      case "only-there":
        return onlyThere(project, from.machines);
      case "empty":
        return await makeEmpty(project, machineId, path);
      case "machine": {
        const copy = await moves.start(projectId, {
          machineId,
          path,
          from: from.placeId,
          spawn: {},
          ...(approved ? { approved } : {}),
        });
        return copy instanceof ElysiaStatus ? copy : { move: copy };
      }
      case "hub":
      case "outside": {
        const copy = await moves.startSaved(project, from, { machineId, path });
        return copy instanceof ElysiaStatus ? copy : { move: copy };
      }
    }
  };

  return { make, preview };
};
