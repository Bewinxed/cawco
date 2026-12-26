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
        ? `Turn failed the same way: “${detail}”`
        : "Turn failed the same way";
    case "semantic":
      return "Jev flagged a loop";
    case "stall":
      break;
  }
  return `No output for ${FLEET_WATCH_LIMITS.stallMinutes} min`;
};

/** A call that runs long, to the session that steers the one it runs in: no alarm. */
export const longCallWords = {
  /** The call by what it runs, and for how long: `least` when only its silence is known, not its start. */
  line: (call: string, minutes: number, least: boolean): string =>
    `“${call}” has run for ${least ? "at least " : ""}${minutes} min`,
  body: (session: string, waiting: number): string =>
    `${session} is still in this call. It runs on, and nothing is wrong by that alone.${
      waiting > 0
        ? ` ${waiting === 1 ? "1 message to it waits" : `${waiting} messages to it wait`} for the call's end.`
        : ""
    } You are told once for each call; interrupt_delegate ends one that should be over.`,
} as const;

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
  movedOn: "Moved on before triage decided",
  /** The run's name, by the session it is on: what the router names it, and every line's link to it. */
  title: (session: string): string => `Fleet watch on ${session}`,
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
  /** The ✕ of a notice that stands until it is dealt with, for a screen reader. */
  dismissNotice: (title: string): string => `Dismiss the notice on ${title}`,
  note: "Watches every session for loops and stalls. Tells the session first, then its lead, then you.",
  limits: (limits: typeof FLEET_WATCH_LIMITS, jev: boolean): string[] => [
    `Same call, same result ${limits.sameCall} times in a row`,
    `Same error ${limits.sameError} times in ${limits.errorTurns} turns`,
    `Same change to a file ${limits.sameCall} times`,
    `No output for ${limits.stallMinutes} min with no command running`,
    ...(jev
      ? [
          `After ${limits.quietTurns} working turns with no progress, Jev checks for a loop`,
        ]
      : []),
  ],
} as const;

/** A cause's signal, as its name says it ({@link causeWords}`.name`). */
const CAUSE_SIGNALS: Record<Exclude<FleetWatchSignal, "repeat">, string> = {
  error: "Same error",
  flip: "File changed back and forth",
  failure: "Same failed turn",
  stall: "No output",
  semantic: "Loop",
};

/** A tool as a person reads its name: an MCP tool's own name past its server, its underscores spaces (`mcp__chrome-devtools__press_key` → "press key"). */
const toolLabel = (tool: string): string =>
  (tool.split("__").at(-1) ?? tool).replaceAll("_", " ");

/** What fleet watch says of a cause, as the tail of a line or a wake's words. */
export const causeWords = {
  /** Its task was filed. */
  filed: "filed as a task",
  /** Its task was done before this session started: moved back. */
  regressed: "reopened existing task",
  /** An unclear or impossible brief went back to its writer. */
  brief: "sent its brief back",
  /**
   * A cause as its run's brief and a task filed for it name it, by its
   * signal and its tool: never its fingerprint's key.
   */
  name: (signal: FleetWatchSignal, tool: string): string =>
    signal === "repeat"
      ? `Repeated ${toolLabel(tool)} calls`
      : `${CAUSE_SIGNALS[signal]} in ${toolLabel(tool)}`,
  /** Why a cause's overseer run was woken, after the session's link. */
  woke: {
    second: "is the second session on a cause not yet diagnosed",
    steward: "kept on after it was told",
    person: "kept on after its steward was told",
    regression: "hit a cause that came back after its fix",
  },
} as const;
