/** Whose processes a machine's word on its custody says are there. */

import { traitsOf } from "@cawco/core/harness/traits";
import type { InstanceRow, SessionCustody } from "@cawco/core/protocol";

/**
 * The sessions whose process sessiond holds alive on a machine, attached to
 * its daemon or not; none when its custody could not be read.
 */
export const heldProcesses = (custody: SessionCustody | undefined): string[] =>
  custody?.state === "available" ? custody.instances : [];

/** Whether `row`'s process outlived its machine's agent, as `custody` reads it: a child sessiond keeps, or a conversation in the one server that keeps every session it holds. */
export const outlivedAgent = (
  custody: SessionCustody | undefined,
  row: Pick<InstanceRow, "harness" | "id" | "sessionId">
): boolean =>
  custody?.state === "available" &&
  (custody.instances.includes(row.id) ||
    (custody.opencode &&
      traitsOf(row.harness).custody === "server" &&
      row.sessionId !== null));
