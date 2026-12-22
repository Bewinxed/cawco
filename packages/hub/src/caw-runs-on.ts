/**
 * The harness a project's Caw runs on, beside the mode it starts in (caw.ts
 * `modeInEffect`): the one the project was given, always, signed out or not;
 * with none chosen, one that can run on the machine it would start on. That
 * is Claude Code where it is signed in, else the first signed in there in
 * CawCo's own order ({@link HARNESSES}, Claude Code first), else Claude Code,
 * whose start is then refused by name.
 *
 * With nobody signed in, OpenCode's free models could run it, and are never
 * taken by themselves: they send the person's words and code to OpenCode's
 * service, which may use them to improve models, so they are offered beside
 * the refusal ({@link createCawFreeWay}) and run once the person says so.
 */
import { HARNESSES, type HarnessKind } from "@cawco/core/harness/kinds";
import type { CawFreeWay } from "@cawco/core/project-conversation";
import type { ProjectRow } from "./db/projects";

/** What Caw runs on. */
export interface CawRunsOn {
  /** The project was given its harness; else it is the one that can run. */
  chosen: boolean;
  harness: HarnessKind;
  /** Null: the harness's own default. */
  model: string | null;
}

export interface CawRunsOnDeps {
  /** The machine a start of the project's Caw would go to now; undefined while none is online. */
  readonly machineOf: (project: ProjectRow) => string | undefined;
  /** Whether an account a start of `harness` runs on is signed in on `machineId`, where it is installed (account-signin.ts `signedInHarness`). */
  readonly signedIn: (machineId: string, harness: HarnessKind) => boolean;
}

/** What a project's Caw runs on, on `machineId` where the caller holds it. */
export const createCawRunsOn =
  ({ machineOf, signedIn }: CawRunsOnDeps) =>
  (project: ProjectRow, machineId = machineOf(project)): CawRunsOn => {
    if (project.cawHarness) {
      return {
        chosen: true,
        harness: project.cawHarness,
        model: project.cawModel,
      };
    }
    const signed =
      machineId === undefined
        ? undefined
        : HARNESSES.find((harness) => signedIn(machineId, harness));
    return { chosen: false, harness: signed ?? HARNESSES[0], model: null };
  };

export type CawRunsOnOf = ReturnType<typeof createCawRunsOn>;

/** The free model OpenCode offers on a machine where nobody is signed in to anything, for the person to choose; null: somebody is, or it lists none. */
export const createCawFreeWay =
  ({
    freeModel,
    signedIn,
  }: Pick<CawRunsOnDeps, "signedIn"> & {
    /** The first model OpenCode runs on `machineId` with no sign-in, as it lists them; undefined when it runs none so. */
    readonly freeModel: (machineId: string) => string | undefined;
  }) =>
  (machineId: string): CawFreeWay | null => {
    if (HARNESSES.some((harness) => signedIn(machineId, harness))) {
      return null;
    }
    const model = freeModel(machineId);
    return model ? { harness: "opencode", model } : null;
  };
