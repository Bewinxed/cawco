/**
 * The harness a project's Caw runs on, beside the mode it starts in (caw.ts
 * `modeInEffect`): the one the project was given, always, signed out or not;
 * with none chosen, one that can run on the machine it would start on. That
 * is Claude Code where it is signed in, else the first signed in there in
 * CawCo's own order ({@link HARNESSES}, Claude Code first), else the first
 * that needs no sign-in to run (OpenCode's free models), else Claude Code,
 * whose start is then refused by name.
 *
 * A start that names no model never runs on a model of no CawCo account
 * (start-models.ts), so a harness taken for what it runs without one is
 * taken with that model, named.
 */
import { HARNESSES, type HarnessKind } from "@cawco/core/harness/kinds";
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
  /** The model `harness` runs on `machineId` with no account of CawCo's, as its machine lists it; undefined when it needs one. */
  readonly unaccounted: (
    machineId: string,
    harness: HarnessKind
  ) => string | undefined;
}

/** What a project's Caw runs on, on `machineId` where the caller holds it. */
export const createCawRunsOn =
  ({ machineOf, signedIn, unaccounted }: CawRunsOnDeps) =>
  (project: ProjectRow, machineId = machineOf(project)): CawRunsOn => {
    if (project.cawHarness) {
      return {
        chosen: true,
        harness: project.cawHarness,
        model: project.cawModel,
      };
    }
    const [claude] = HARNESSES;
    const unchosen = (harness: HarnessKind, model: string | null) => ({
      chosen: false,
      harness,
      model,
    });
    if (machineId === undefined) {
      return unchosen(claude, null);
    }
    const signed = HARNESSES.find((harness) => signedIn(machineId, harness));
    if (signed) {
      return unchosen(signed, null);
    }
    for (const harness of HARNESSES) {
      const model = unaccounted(machineId, harness);
      if (model) {
        return unchosen(harness, model);
      }
    }
    return unchosen(claude, null);
  };

export type CawRunsOnOf = ReturnType<typeof createCawRunsOn>;
