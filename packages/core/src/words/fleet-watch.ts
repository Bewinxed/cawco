/** What the fleet watch says of a stalled session and what it did. */

import {
  FLEET_WATCH_LIMITS,
  type FleetWatchSignal,
  type TriageDecision,
} from "../fleet-watch";

/** The words for an open signal; `detail` is the tool's name (repeat), the file (flip), or the error's or failure's first words. */
export const signalLine = (kind: FleetWatchSignal, detail?: string): string => {
  switch (kind) {
    case "repeat":
      return `Same ${detail ?? "tool"} call, same result, ${FLEET_WATCH_LIMITS.sameCall} times in a row`;
    case "error":
      return detail
        ? `Same error ${FLEET_WATCH_LIMITS.sameError} times: “${detail}”`
        : `Same error ${FLEET_WATCH_LIMITS.sameError} times`;
    case "flip":
      return `${detail ?? "A file"} changed back and forth`;
    case "failure":
      return detail
        ? `Its turn failed the same way again: “${detail}”`
        : "Its turn failed the same way again";
    case "semantic":
      return "Jev sees a loop";
    case "stall":
      break;
  }
  return `No output for ${FLEET_WATCH_LIMITS.stallMinutes} min in a running turn`;
};

/** What a decision did, as the tail of a fleet-watch line: "steered it", "told you". */
export const decisionWords = (decision: TriageDecision): string => {
  switch (decision) {
    case "steer":
      return "steered it";
    case "interrupt":
      return "interrupted it";
    case "stop":
      return "stopped it";
    case "tell":
      return "told you";
    case "leave":
      break;
  }
  return "left it";
};

/** What a triage run did, as the tail of a fleet-watch line. */
export const triageWords = {
  /** The router started it, or told the one already on the session. */
  started: "triage started",
  /** It decided after the session moved on: nothing was done. */
  movedOn: "It moved on before triage decided",
} as const;
