/**
 * What a session is doing, on one scale: its word, what its harness's mark
 * plays and its tone. A tab's mark (SessionStatus) and the phone tab's rim
 * (PaneTabs) both read it, so the two never disagree. Reads reactive
 * state: call it inside a `$derived` or a template.
 */
import type { AgentMarkState } from "#lib/components/ui/agent-mark/index.js";
import { STOPPED_LABEL, STOPPING_LABEL } from "../activity";
import { liveMarkState } from "../find/find-rows";
import {
  type NamedSession,
  sessionAnswer,
  sessionHarness,
} from "../session-names.svelte";
import { cawOf, STALLED_LABEL } from "../session-status";
import { asksStore } from "../stores/asks.svelte";
import { boardStore, isFailed, isStale } from "../stores/board.svelte";

export type StatusTone = "working" | "attention" | "failed" | "quiet";

/** Each status's rim ink, on the rail's scale: a pane tab's rim (PaneTabs) and a comment pin's. */
export const RIM_INK: Record<StatusTone, string> = {
  working: "var(--color-live)",
  attention: "var(--color-needs)",
  failed: "var(--color-danger)",
  quiet: "var(--color-tx-2)",
};
/**
 * Each status's rim strength unchosen (`rest`) and chosen (`full`), read
 * under `pane-tab-rims`: an idle tab wears none unchosen, every other
 * status the subtle strength; chosen, idle wears the muted ink's own.
 */
export const RIM_STRENGTH: Record<StatusTone, { full: string; rest: string }> =
  {
    working: { rest: "var(--rim-subtle)", full: "var(--rim-chosen)" },
    attention: { rest: "var(--rim-subtle)", full: "var(--rim-chosen)" },
    failed: { rest: "var(--rim-subtle)", full: "var(--rim-chosen)" },
    quiet: { rest: "0", full: "var(--rim-idle)" },
  };

export interface SessionStatusOf {
  /** Its harness, whose mark it wears ("caw" for a project's conversation); null: the neutral mark. */
  agent: string | null;
  label: string;
  /** What its mark plays; none while it is on its way (stopping): the spinner, as StopTray's. */
  mark: AgentMarkState | null;
  tone: StatusTone;
}

type Status = Omit<SessionStatusOf, "agent">;

/** A session the hub's names answered for, on the session's scale (session-names.svelte.ts). */
const ANSWERED: Record<NamedSession["state"], Omit<Status, "mark">> = {
  working: { label: "Working", tone: "working" },
  "needs-you": { label: "Needs you", tone: "attention" },
  idle: { label: "Idle", tone: "quiet" },
  sleeping: { label: "Sleeping", tone: "quiet" },
  ended: { label: STOPPED_LABEL, tone: "quiet" },
  unknown: { label: "Unreachable", tone: "quiet" },
};

/**
 * The status the rail's glyph and the phone tab's rim show. Not
 * `../session-status`'s `sessionStatus`, which is a row's mark status.
 */
export function sessionStatusOf(sessionId: string): SessionStatusOf {
  const caw = cawOf(sessionId);
  return {
    agent: caw ? "caw" : sessionHarness(sessionId),
    ...statusOf(sessionId),
  };
}

function statusOf(sessionId: string): Status {
  const row = boardStore.instanceIndex.byId.get(sessionId);
  if (row && isFailed(row)) {
    return { label: "Failed", mark: "failed", tone: "failed" };
  }
  if (row?.stalled) {
    return { label: STALLED_LABEL, mark: "failed", tone: "failed" };
  }
  if (row && isStale(row)) {
    return { label: "Unreachable", mark: "away", tone: "quiet" };
  }
  // Something of its conversation waits on you: a top at rest still holds
  // what its delegates put to you (core `shownNeedingYou`).
  const activity = asksStore.activityOf(sessionId);
  if (activity === "blocked") {
    return { label: "Needs you", mark: "needs", tone: "attention" };
  }
  if (row?.status === "sleeping") {
    return { label: "Sleeping", mark: "idle", tone: "quiet" };
  }
  // Its end is asked and its machine has not confirmed the process gone: in
  // flight, as StopTray says it, until the hub files it stopped.
  if (row?.status === "stopping") {
    return { label: STOPPING_LABEL, mark: null, tone: "quiet" };
  }
  if (row?.status === "stopped") {
    return { label: STOPPED_LABEL, mark: "done", tone: "quiet" };
  }
  if (activity === "working") {
    return { label: "Working", mark: "working", tone: "working" };
  }
  if (!row) {
    // A session the board does not hold (moved more than a day ago): in the
    // state the hub's names have it in; one the hub never started is stored.
    const answer = sessionAnswer(sessionId);
    return answer
      ? { ...ANSWERED[answer.state], mark: liveMarkState(answer.state) }
      : { label: "Stored", mark: "idle", tone: "quiet" };
  }
  return { label: "Idle", mark: "idle", tone: "quiet" };
}
