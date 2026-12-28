import type { Addressed } from "@cawco/core/agent-frame";
import type { MachineEnvelope } from "@cawco/core/envelopes";

/**
 * A machine's message as the loop's watch names it (core loop-watch.ts
 * `doing`), and the minute line tallies it: its verb, and a frame's kind
 * (a session's frame by its message's type), so the line says which kind
 * of frame holds the loop, not only whose. `envelope` is `addressed` once
 * read; none for one that did not read.
 */
export const machineWork = (
  addressed: Addressed,
  envelope?: MachineEnvelope
): string => {
  const from = `from machine ${addressed.machineId}`;
  if (envelope?.verb !== "frames") {
    return `${addressed.verb} ${from}`;
  }
  const { payload } = envelope;
  return payload.kind === "frame"
    ? `frames (${payload.kind}: ${payload.message.type}) ${from}`
    : `frames (${payload.kind}) ${from}`;
};
