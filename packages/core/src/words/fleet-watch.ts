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

/** What a rung of the ladder did, as the tail of a fleet-watch line. */
export const rungWords = {
  /** Rung 1: the session itself was told. */
  self: "told it",
  /** Rung 2: its steward, by name, was told. */
  steward: (name: string): string => `told ${name}`,
  /** Rung 3: the person was told. */
  person: "told you",
} as const;

/** Settings' words for fleet watch: how it steps in, and when each signal opens. */
export const watchWords = {
  note: "Reads every session's stream for a loop or a stall. It tells the session first, then its lead, then you.",
  limits: (limits: typeof FLEET_WATCH_LIMITS, jev: boolean): string[] => [
    `Same call, same result ${limits.sameCall} times in a row`,
    `Same error ${limits.sameError} times in ${limits.errorTurns} turns`,
    `Same change to a file ${limits.sameCall} times`,
    `No output for ${limits.stallMinutes} min in a running turn`,
    jev
      ? `After ${limits.quietTurns} working turns with no progress, Jev judges whether it loops.`
      : "Jev is off: the signals above still work.",
  ],
} as const;

/** What fleet watch says of a cause, as the tail of a line or a wake's words. */
export const causeWords = {
  /** Its task was filed. */
  filed: "filed as a task",
  /** Its task was done before this session started: moved back. */
  regressed: "its cause came back, so its task was reopened",
  /** An unclear or impossible brief went back to its writer. */
  brief: "its brief went back to whoever wrote it",
  /** Why a cause's overseer run was woken, after the session's link. */
  woke: {
    second: "is the second session on a cause not yet diagnosed",
    steward: "kept on after it was told",
    person: "kept on after its steward was told",
    regression: "hit a cause that came back after its fix",
  },
} as const;
