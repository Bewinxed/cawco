/**
 * Where a project's work runs (Projects spec §5.1): the person says which
 * folders, and CawCo picks one of them for each piece of work (hub
 * work-place.ts). What the work may need of a machine, why a folder was
 * picked, and why none fits: what a work item, a held start and the
 * question in Needs you each keep.
 */

/**
 * What a piece of work can need of the machine it runs on, each a fact the
 * hub reads of a machine: a need that must be met rules a machine out, a
 * preference (`signed-in`, `power`) only ranks the ones that fit.
 */
export const WORK_NEEDS = [
  "apple",
  "linux",
  "containers",
  "browser",
  "office",
  "signed-in",
  "power",
] as const;
export type WorkNeed = (typeof WORK_NEEDS)[number];

/** The needs that only rank: the hub can't prove a machine without one couldn't do the work. */
const PREFERRED: ReadonlySet<WorkNeed> = new Set(["signed-in", "power"]);

/** Whether a machine without `need` can't take the work. */
export const mustMeet = (need: WorkNeed): boolean => !PREFERRED.has(need);

/**
 * What decided the folder a piece of work runs in:
 *
 * - `named`: its task's or its project's `runs_on`, or the machine or
 *   folder its starter named;
 * - `need`: what the work needs, as the model read it ({@link WorkNeed});
 * - `only`: the one folder that could take it;
 * - `account`: the folder whose machine has the project's account signed in;
 * - `near`: the folder the session that started it works in;
 * - `main`: the project's main folder;
 * - `first`: none of these, the first folder added.
 */
export const PLACE_REASONS = [
  "named",
  "need",
  "only",
  "account",
  "near",
  "main",
  "first",
] as const;
export type PlaceReason = (typeof PLACE_REASONS)[number];

/** Why a folder was picked, as a work item keeps it. */
export interface PlaceWhy {
  /** The need that decided; null for every other reason. */
  need: WorkNeed | null;
  reason: PlaceReason;
}

/** Where a piece of work runs and why, as its task and its run show it. */
export interface PickedPlace extends PlaceWhy {
  machineId: string;
  path: string;
}

/**
 * Why no folder of a project can take a piece of work:
 *
 * - `none`: the project has no folder, so the person is asked for one;
 * - `unfit`: it has, on no machine `runs_on` names or the work needs;
 * - `away`: one fits, on a machine that is offline or paused;
 * - `gone`: one fits, and its folder is no longer on its machine.
 */
export const PLACE_HOLDS = ["none", "unfit", "away", "gone"] as const;
export type PlaceHold = (typeof PLACE_HOLDS)[number];

/** Work that waits for a folder: why, and what it asked of its machine. */
export interface HeldForPlace {
  /** The machines whose folder fits, while they are away or it is gone: the ones to bring back. */
  machines: string[];
  need: WorkNeed | null;
  runsOn: string | null;
  why: PlaceHold;
}

/** A piece of work the place question holds, as the question names it. */
export interface PlaceWaiting {
  /** Its task; null for what waits on the project whole. */
  taskId: string | null;
  title: string;
}

/**
 * What a new folder of a project is made from: the hub's copy or its outside
 * remote's (by its link, `github.com/owner/repo`), a copy of a folder on a machine that is online, or
 * nothing, for a project with no files yet.
 */
export type NewFolderFrom =
  | { kind: "hub" }
  | { kind: "outside"; link: string }
  | { kind: "machine"; machineId: string }
  | { kind: "empty" };
