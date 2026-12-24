import type { InstanceRow } from "./protocol";
import { isHubParent } from "./triggers";

/** What says who directs a session: its row's own three fields. */
export type ControlledRow = Pick<
  InstanceRow,
  "controlledBy" | "parentInstanceId" | "workItemId"
>;

/**
 * THE ONE SESSION THAT DIRECTS `row`: it hears its results, steers it and
 * answers what it asks. A delegate's (a session with a work item) is the
 * session its job reports to, its parent; any other session's is the one
 * that took charge of it (`controlledBy`), whoever started it. Null: the
 * person directs it, or, for a run the hub started ({@link isHubParent}),
 * the hub does.
 *
 * The rails nest a session under it (project-membership.ts `railParentOf`),
 * and that alone: what stops or is archived with it, whose account it runs on, its folder
 * and what it may do follow its parent and its work item, never this.
 */
export const controllerOf = ({
  controlledBy,
  parentInstanceId,
  workItemId,
}: ControlledRow): string | null => {
  if (!workItemId) {
    return controlledBy ?? null;
  }
  return parentInstanceId && !isHubParent(parentInstanceId)
    ? parentInstanceId
    : null;
};

/**
 * The session whose conversation holds what `row` asks the person: the one
 * that started it, up to the one the person talks to. None for a run the
 * hub started, and none once another session than that one took charge of
 * it: it is a conversation of its own then, its asks in it.
 */
export const asksThroughOf = ({
  controlledBy,
  parentInstanceId,
  workItemId,
}: ControlledRow): string | null => {
  if (!parentInstanceId || isHubParent(parentInstanceId)) {
    return null;
  }
  return !workItemId && controlledBy && controlledBy !== parentInstanceId
    ? null
    : parentInstanceId;
};
