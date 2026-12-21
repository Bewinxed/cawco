/**
 * Connect existing folder: another folder of a project's, named by hand on
 * a machine on its details card (`POST /api/projects/:id/places`).
 * Nothing in the folder moves; the project starts counting it.
 *
 * Before anything runs, the hub says what it will do
 * ({@link createProjectConnect} `preview`), read from the folder's machine
 * as Locate folder reads it (project-locate.ts): a folder whose codebase
 * another project already links would make the two one project
 * (project-merge.ts). That is asked first, naming both and the one that
 * stays (the owner, 2026-11-18: "Ask, naming both"): the preview names the
 * other project (`joins`), and the folder is connected only when it comes
 * back as the person's yes; otherwise it is refused, nothing changed. Its
 * machine away, nothing can be read: the folder is connected, and its
 * codebase is read at the machine's next register, linked only when no
 * other project has it (machine-commands.ts `learnCheckout`).
 *
 * The project's Caw connects one the person tells it to through the same
 * path (`planAsked`, `connectAsked`; project-settings.ts `add_place`; the
 * owner's pick, ask_9daa1b1f), refused where the person's own act would go
 * on without a read or needs their yes: its machine away, and a codebase
 * another project has.
 */

import { isFleetProject } from "@cawco/core/fleet-project";
import type { MachinePath } from "@cawco/core/machine-path";
import type { FindPlan } from "@cawco/core/project-folders";
import { shellQuote } from "@cawco/core/shell-quote";
import { stepWords } from "@cawco/core/words/project-details";
import { foldWords } from "@cawco/core/words/project-locate";
import { projectSettingsWords } from "@cawco/core/words/project-settings";
import { workPlaceWords } from "@cawco/core/words/work-place";
import { ElysiaStatus, problem } from "elysia";
import type { ClosureContext } from "./closure-context";
import type { ProjectRow } from "./db/projects";
import type { createMachineCommands } from "./machine-commands";
import { olderOf } from "./project-locate";
import { mergeSameRemote } from "./project-merge";
import { placeAddedOf } from "./project-out";
import { scratchPlaceRefusal } from "./project-place-scratch";
import { placesChanged } from "./project-placements";
import { readCheckout } from "./projects";

export type ProjectConnectContext = Pick<
  ClosureContext,
  | "askedMachinePath"
  | "db"
  | "machineName"
  | "merging"
  | "online"
  | "projectOut"
  | "runOnMachine"
> &
  Pick<ReturnType<typeof createMachineCommands>, "learnCheckout">;

/** What connecting the folder would do. */
interface Plan {
  joins: ProjectRow | null;
  lines: string[];
  path: MachinePath;
  project: ProjectRow;
  remote: string | null;
}

export const createProjectConnect = (ctx: ProjectConnectContext) => {
  /** The project and the folder asked for, or the refusal. */
  const asked = (projectId: string, machineId: string, raw: string) => {
    const project = ctx.db.project(projectId);
    if (!project) {
      return problem(404, {
        code: "place-project-unknown",
        detail: "No project with that id on this hub.",
      });
    }
    if (!ctx.db.machineKnown(machineId)) {
      return problem(404, {
        code: "place-machine-unknown",
        detail: "No machine with that id on this hub.",
      });
    }
    if (isFleetProject(projectId)) {
      return problem(409, {
        code: "place-fleet-kept",
        detail: workPlaceWords.fleet,
      });
    }
    const path = ctx.askedMachinePath(machineId, raw);
    if (path instanceof ElysiaStatus) {
      return path;
    }
    const scratch = scratchPlaceRefusal(ctx.db.machineHome(machineId), path);
    return scratch ?? { project, path };
  };

  /** What connecting `raw` on `machineId` to `projectId` would do, read from that machine; the refusal. */
  const plan = async (projectId: string, machineId: string, raw: string) => {
    const found = asked(projectId, machineId, raw);
    if (found instanceof ElysiaStatus) {
      return found;
    }
    const { project, path } = found;
    const lines = stepWords.connectLines(path, ctx.machineName(machineId));
    if (!ctx.online(machineId)) {
      const unread: Plan = { joins: null, lines, path, project, remote: null };
      return unread;
    }
    const there = await ctx.runOnMachine(
      machineId,
      "/",
      `test -d ${shellQuote(path)}`
    );
    if (there.exitCode !== 0) {
      return problem(409, {
        code: "place-nothing-there",
        detail: workPlaceWords.nothingThere(path, ctx.machineName(machineId)),
      });
    }
    const { remote } = await readCheckout(ctx.runOnMachine, machineId, path);
    const owner = remote ? ctx.db.projectByRemote(remote) : undefined;
    const joins = owner && owner.id !== project.id ? owner : null;
    if (joins) {
      const kept = olderOf(project, joins);
      const goes = kept.id === project.id ? joins : project;
      lines.push(foldWords.line(joins.name, kept.name, goes.name));
    }
    const read: Plan = { joins, lines, path, project, remote };
    return read;
  };

  /** What Caw's connecting the folder would do, as {@link plan} reads it; refused while its machine is away, or when another project has its codebase. */
  const planAsked = async (
    projectId: string,
    machineId: string,
    raw: string
  ) => {
    if (!ctx.online(machineId)) {
      return problem(409, {
        code: "place-machine-away",
        detail: workPlaceWords.machineAway(ctx.machineName(machineId)),
      });
    }
    const planned = await plan(projectId, machineId, raw);
    if (planned instanceof ElysiaStatus || !planned.joins) {
      return planned;
    }
    return problem(409, {
      code: "place-fold-persons",
      detail: projectSettingsWords.placeJoins(planned.path, planned.joins.name),
    });
  };

  /** `POST /api/projects/:id/places/preview`: what connecting the folder would do. */
  const preview = async (projectId: string, machineId: string, raw: string) => {
    const planned = await plan(projectId, machineId, raw);
    if (planned instanceof ElysiaStatus) {
      return planned;
    }
    const answer: FindPlan = {
      forecast: { state: "ready", lines: planned.lines },
      joins: planned.joins
        ? { id: planned.joins.id, name: planned.joins.name }
        : null,
      tell: "",
    };
    return answer;
  };

  /** A planned folder connected, and its project made one with the plan's `joins` when it names one: the project as it is now. */
  const file = async (machineId: string, planned: Plan) => {
    const { joins, path, project, remote } = planned;
    const { place, added } = ctx.db.addPlace({
      projectId: project.id,
      machineId,
      path,
      kind: "checkout",
    });
    if (added) {
      placesChanged(machineId, project.id);
    }
    // A plain folder stays one: a workspace is a private copy of any folder
    // (agent layer.ts), a move makes it a repository with the person's yes
    // (moves.ts `askFor`), and a publish as it reads it (repo-publish.ts).
    // Its repository, a project's second among them, is linked by its origin.
    await ctx.learnCheckout(place);
    if (joins && remote && ctx.db.addProjectLink(project.id, remote)) {
      // The person said yes, naming both: the two become one.
      await mergeSameRemote(ctx.merging, remote);
    }
    const now =
      ctx.db.project(project.id) ??
      (joins ? ctx.db.project(joins.id) : undefined) ??
      project;
    return placeAddedOf(ctx.projectOut(now), place, added);
  };

  /**
   * `POST /api/projects/:id/places`: the folder connected; `joins` is the
   * person's yes to the project the preview named as already having its
   * codebase, and the two become one. The project as it is now (the one it
   * joined, once folded into it), or the refusal.
   */
  const connect = async (
    projectId: string,
    machineId: string,
    raw: string,
    joins: string | undefined
  ) => {
    const planned = await plan(projectId, machineId, raw);
    if (planned instanceof ElysiaStatus) {
      return planned;
    }
    if (planned.joins && joins !== planned.joins.id) {
      return problem(409, {
        code: "place-fold-unasked",
        detail: foldWords.unasked(
          planned.joins.name,
          olderOf(planned.project, planned.joins).name,
          "connect"
        ),
      });
    }
    return await file(machineId, planned);
  };

  /** The folder the person told Caw to add, connected as {@link connect} does, or {@link planAsked}'s refusal. */
  const connectAsked = async (
    projectId: string,
    machineId: string,
    raw: string
  ) => {
    const planned = await planAsked(projectId, machineId, raw);
    return planned instanceof ElysiaStatus
      ? planned
      : await file(machineId, planned);
  };

  return { connect, connectAsked, planAsked, preview };
};
