import type { DelegateType } from "@cawco/core/delegate-types";
import { hub } from "#lib/platform/hub.js";
import { couldNotOrAway, hubData } from "#lib/platform/hub-read.js";

/**
 * The dashboard's side of delegate types: fetch wrappers in the shape
 * `rules.ts` established — a refusal from the hub is an Elysia bare string,
 * so `said` unwraps it and every call throws a whole sentence the caller can
 * print.
 *
 * Validation lives in `@cawco/core`'s `delegateTypeProblem`, reused here
 * rather than re-derived, so the form's refusals agree with the hub's own.
 */

export type { DelegateType } from "@cawco/core/delegate-types";

/**
 * A type a project's `delegates/` folder holds (hub project-delegate-types.ts):
 * the file it was read from, and whether it replaces a fleet type of its name.
 */
export type ProjectDelegateType = DelegateType & {
  path: string;
  shadows?: boolean;
  source: "project";
};

/** A file under `delegates/` that did not make a type, or a field one ignored. */
interface TypeFileProblem {
  path: string;
  problem: string;
}

/** One project's own types, under the project they apply in, with its files that made none. */
export interface ProjectTypes {
  problems: TypeFileProblem[];
  project: { id: string; name: string };
  types: ProjectDelegateType[];
}

/**
 * Create and edit are the same route on the hub — `PUT` upserts by name. Its
 * body is the fields the route takes: the name rides the path, and `role`
 * is a project type file's alone (core `DelegateType`). Every other field is
 * named here: one the type has and this leaves out, or the route doesn't
 * take, fails the type check, so none is lost on a save.
 */
export const saveDelegateType = (draft: DelegateType) =>
  hubData(
    hub.api["delegate-types"]({ name: draft.name }).put({
      description: draft.description,
      harness: draft.harness,
      model: draft.model,
      effort: draft.effort,
      skills: draft.skills,
      denyTools: draft.denyTools,
      mayStart: draft.mayStart,
      account: draft.account,
      connections: draft.connections,
      freshContext: draft.freshContext,
      startingSet: draft.startingSet,
      useInstead: draft.useInstead,
    } satisfies Record<Exclude<keyof DelegateType, "name" | "role">, unknown>),
    couldNotOrAway(`save ${draft.name || "the delegate type"}`)
  );

/** Deletes a type, into the hub's trash for its Undo (config/undo.ts). */
export const removeDelegateType = (name: string) =>
  hubData(
    hub.api["delegate-types"]({ name }).delete(),
    couldNotOrAway(`delete ${name}`)
  );

/** A blank draft, on the defaults that make the common case one field of typing. */
export const blankDelegateType = (): DelegateType => ({
  name: "",
  description: "",
  harness: "claude",
  model: "",
});
