/**
 * How a step of a plan stands now: the one rule, which the plan's card and
 * the overview both read. A step is done when its record says so (plan.ts
 * `planGroups`, the count on the plan's button). An open one stands by what
 * is known to be so, never by the session's "in progress" alone: a question
 * open with the person, an agent on it, or the plan's own session at work with
 * this the one step it can be on ({@link stepInHand}). Begun with nobody known
 * to be at work on it, it stands still.
 */
import type { PlanStep, PlanStepStatus } from "./plan";
import type { WorkItemState } from "./work-items";

/** The ways a step stands, in the order the person reads them: what waits on them, what failed, what is worked on, what stands still, what waits on something else, what is ahead, what is done. */
export const STANDINGS = [
  "needs",
  "failed",
  "moving",
  "still",
  "held",
  "ahead",
  "done",
] as const;
export type Standing = (typeof STANDINGS)[number];

/** How a session on a step stands. */
export type SessionStanding = Extract<
  Standing,
  "failed" | "moving" | "needs" | "still"
>;

/** The one of `standings` the person reads first; `none` where there is none. */
const firstStanding = <S extends Standing>(
  standings: readonly S[],
  none: S
): S =>
  STANDINGS.flatMap((one) => standings.filter((at) => at === one)).at(0) ??
  none;

/** What is known of a step now. */
export interface StepNow {
  /** A question on it is open with the person. */
  asks: boolean;
  /** The plan's own session is at work on it. */
  inHand: boolean;
  /** How each session on it stands ({@link sessionsOn}). */
  sessions: readonly SessionStanding[];
  status: PlanStepStatus;
  /** It waits on something that is not the person. */
  waits: boolean;
}

export const stepStanding = ({
  asks,
  inHand,
  sessions,
  status,
  waits,
}: StepNow): Standing => {
  if (status === "completed") {
    return "done";
  }
  if (asks) {
    return "needs";
  }
  const [none, begun]: Standing[] = waits
    ? ["held", "held"]
    : ["ahead", "still"];
  return firstStanding(
    [...sessions, ...(inHand ? ["moving" as const] : [])],
    status === "in_progress" ? begun : none
  );
};

/** How a step stands with what is under it: an open one by whichever of them the person reads first. */
export const standingOver = (
  own: Standing,
  under: readonly Standing[]
): Standing =>
  own === "done"
    ? own
    : firstStanding([own, ...under.filter((one) => one !== "done")], own);

/**
 * The step the plan's own session is at work on, where its plan says so: the
 * only one in progress that waits on nothing, has none in progress under it
 * and is with nobody else (`given`). With several, nothing says which, and
 * none is claimed.
 */
export const stepInHand = (
  steps: readonly Pick<PlanStep, "depth" | "id" | "status" | "waitsOn">[],
  given: (step: string) => boolean
): string | undefined => {
  const begun = steps.filter((step, at) => {
    if (step.status !== "in_progress") {
      return false;
    }
    const end = steps.findIndex((one, n) => n > at && one.depth <= step.depth);
    return !steps
      .slice(at + 1, end === -1 ? undefined : end)
      .some((one) => one.status === "in_progress");
  });
  const own = begun.filter(
    (step) => step.waitsOn === undefined && !given(step.id)
  );
  return own.length === 1 ? own[0].id : undefined;
};

/** A session given a step, as its work item or its task's attempt says. */
interface GivenSession {
  endedAt: number | null;
  startedAt: number;
  state: WorkItemState;
}

/** Those of the sessions given a step that are on it now: each live one, else the last, where that failed or was stopped. */
export const sessionsOn = <S extends GivenSession>(
  given: readonly S[]
): S[] => {
  const live = given.filter((one) => one.endedAt === null);
  if (live.length > 0) {
    return live;
  }
  const last = given.toSorted((a, b) => a.startedAt - b.startedAt).at(-1);
  return last && last.state !== "done" ? [last] : [];
};
