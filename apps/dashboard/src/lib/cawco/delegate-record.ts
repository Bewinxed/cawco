import type {
  DelegateAnswerer,
  DelegateEvent,
  DelegateSummary,
  SettledDelegateAsk,
} from "@cawco/core/protocol";
import type { DelegateAskEvent, DelegateReportEvent } from "./types";

/**
 * What a delegate's card draws of its traffic with its parent: the hub's
 * summary as read when the card came on screen, with every event pushed
 * since folded on top.
 */
export interface DelegateRecord {
  /** How many asks it routed to the parent, answered or not. */
  asks: number;
  /** Its asks still waiting on an answer, oldest first. */
  pending: DelegateAskEvent[];
  /** Its newest report, or null before its first. */
  report: DelegateReportEvent | null;
  /** How many turns it reported. */
  reports: number;
  /** How each of its asks that waits no more ended. */
  settled: SettledDelegateAsk[];
}

/** `ask` as it ended, kept with how and who answered it; null for one with no request to know it by. */
export const settledAsk = (
  ask: Pick<DelegateEvent, "requestId" | "requestKind">,
  status: SettledDelegateAsk["status"],
  by?: DelegateAnswerer
): SettledDelegateAsk | null =>
  ask.requestId
    ? { by, requestId: ask.requestId, requestKind: ask.requestKind, status }
    : null;

/** The ask `event` says is over, and how: one it answers, of those `pending`, or one withdrawn; null when it settles none. */
const settledBy = (
  event: DelegateEvent,
  pending: readonly DelegateAskEvent[]
): SettledDelegateAsk | null => {
  if (event.kind === "answer") {
    const asked = pending.find((ask) => ask.requestId === event.requestId);
    return settledAsk(
      asked ?? event,
      event.payload.behavior === "deny" ? "denied" : "answered",
      event.payload.by
    );
  }
  return event.status && event.status !== "pending"
    ? settledAsk(event, event.status)
    : null;
};

/**
 * The read summary (none yet: nothing read) and the pushed events, in id
 * order. A pushed event at or below the summary's `through` is already
 * counted in it; one above came after it, so it adds to the counts, files a
 * report as the newest, parks an ask, or settles the ask its answer names.
 */
export function delegateRecord(
  read: DelegateSummary | undefined,
  heard: readonly DelegateEvent[]
): DelegateRecord {
  const through = read?.through ?? 0;
  let report = read?.report ?? null;
  let reports = read?.reports ?? 0;
  let asks = read?.asks ?? 0;
  let pending = read?.pending ?? [];
  const settled = [...(read?.settled ?? [])];
  for (const event of heard) {
    if (event.id <= through) {
      continue;
    }
    if (event.kind === "report") {
      // The hub's word about its workspace is no report of its own.
      if (event.payload.notice) {
        continue;
      }
      reports += 1;
      report = event;
      continue;
    }
    if (event.kind === "ask") {
      asks += 1;
      pending = [...pending, event];
    }
    const over = settledBy(event, pending);
    if (over) {
      settled.push(over);
      pending = pending.filter((ask) => ask.requestId !== over.requestId);
    }
  }
  return { report, reports, asks, pending, settled };
}
