import { ANY_TYPE } from "@cawco/core/delegate-types";
import type { HarnessKind } from "@cawco/core/harness/kinds";
import type { InstanceRow } from "@cawco/core/protocol";
import {
  ROUTINE_PARENT,
  type VerifiedCheck,
  verifierParentId,
} from "@cawco/core/triggers";
import type { StageKind } from "@cawco/core/views";
import type { WorkItemRow } from "./db/project-work";

/**
 * Who an item is started for: the session that delegated it, or, for a
 * routine's run, the routine ({@link routineParent}). What starting an item
 * reads of its parent and no more: `startedIn` is the folder its work is cut
 * from by default, never a session's own folder, which goes with it. A routine or a design check runs on no
 * harness: its `harness` is null.
 */
export type Parent = Pick<
  InstanceRow,
  | "cwd"
  | "delegateType"
  | "id"
  | "launchDir"
  | "machineId"
  | "mayStart"
  | "model"
  | "projectId"
  | "sessionId"
  | "startedIn"
  | "title"
> & { harness: HarnessKind | null };

/** The parent id a routine's runs carry, on their item and their session's row. */
const routineParentId = (routineId: string): string =>
  `${ROUTINE_PARENT}${routineId}`;

/** Each check's name, as its verifier's parent is titled. */
const CHECK_TITLES: Record<VerifiedCheck, string> = {
  design: "Design check",
  acceptance: "Acceptance check",
};

/**
 * A check's verifier's parent: the builder's item, in its project, its
 * workspace cut from the builder's (so its clone holds the builder's
 * commits), under the check's name, nested in the rails under the
 * builder's session (core triggers.ts `standsUnderOf`).
 */
export const verifierParent = (
  check: VerifiedCheck,
  builder: {
    cwd: string;
    /** The builder's session, when one runs its item. */
    instanceId: string | undefined;
    itemId: string;
    machineId: string;
    projectId: string;
  }
): Parent => ({
  id: verifierParentId(check, builder.itemId, builder.instanceId),
  projectId: builder.projectId,
  machineId: builder.machineId,
  cwd: builder.cwd,
  title: CHECK_TITLES[check],
  launchDir: "unknown",
  harness: null,
  model: null,
  sessionId: null,
  delegateType: null,
  // The hub starts it: its own session is the leaf (its request's mayStart).
  mayStart: [ANY_TYPE],
});

/**
 * A routine as its run's parent: its project, and the machine and checkout
 * the run's workspace is cut from, under the routine's name.
 */
export const routineParent = (routine: {
  cwd: string;
  id: string;
  machineId: string;
  name: string;
  projectId: string | null;
}): Parent => ({
  id: routineParentId(routine.id),
  projectId: routine.projectId,
  machineId: routine.machineId,
  cwd: routine.cwd,
  title: routine.name,
  launchDir: "unknown",
  harness: null,
  model: null,
  sessionId: null,
  delegateType: null,
  mayStart: [ANY_TYPE],
});

/** The states that take messages; every other one is finished work. */
export const LIVE: ReadonlySet<WorkItemRow["state"]> = new Set([
  "starting",
  "running",
]);

/** Whether an item in `state` is live work: starting or running. */
export const isLive = (state: WorkItemRow["state"]): boolean => LIVE.has(state);

/**
 * Whether a task stands failed: its newest attempt failed, or was sent back
 * unmet (dispatch leaves the task to its starter, who retries it or moves
 * on), and the task is not closed (`kind`, its stage's). The next attempt
 * is its newest from the moment it starts, which clears it.
 */
export const attemptFailed = (
  last: { state: string; unmetAt: Date | null } | undefined,
  kind: StageKind | null
): boolean =>
  (last?.state === "failed" || !!last?.unmetAt) &&
  kind !== "done" &&
  kind !== "dropped";
