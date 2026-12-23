import type { ArrivingAsk } from "@cawco/core/frames";
import type { InstanceRow } from "@cawco/core/protocol";

/**
 * `actor`'s call to `toolName` as an ask parked for the person: its
 * `permission_request` frame, with `fields` naming what kind of ask it is.
 */
export const parkedToolAsk = (
  actor: Pick<InstanceRow, "harness" | "id" | "machineId">,
  requestId: string,
  toolName: string,
  input: Record<string, unknown>,
  fields: Record<string, unknown>
): ArrivingAsk => ({
  verb: "frames",
  machineId: actor.machineId,
  instanceId: actor.id,
  requestId,
  payload: {
    kind: "permission_request",
    instanceId: actor.id,
    requestId,
    harness: actor.harness,
    requestKind: "tool",
    toolName,
    input,
    ...fields,
  },
});
