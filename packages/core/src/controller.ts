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
 * Where a session nests, what stops with it, whose account it runs on and
 * what it may do follow its parent and its work item alone, never this.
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
