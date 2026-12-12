/**
 * What a session's children say of themselves where they are listed (the
 * pane's Delegates, and the request its Changes go to): a delegate's live
 * mark and the few words it says only while it waits or stopped, and a pull
 * request's mark from its state and its checks.
 */
import type { SessionPull } from "@cawco/core/session-pulls";
import type { GlyphStatus } from "#lib/components/ui/live-dot/glyph.js";
import { stopWords } from "../accounts/switch.svelte";
import { boardStore } from "../stores/board.svelte";
import type { TrayChild } from "../stores/delegates.svelte";

/** How long something ran, from `from` to `to` (ms): "<1m", "12m", "1h 5m". */
export function span(from: number, to: number): string {
  const minutes = Math.floor((to - from) / 60_000);
  if (minutes < 1) {
    return "<1m";
  }
  return minutes < 60
    ? `${minutes}m`
    : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

/**
 * What a delegate's mark cell shows: its harness's live mark playing what
 * it does, or in its place the check once it is done or the stop once it
 * was cancelled.
 */
export type ChildMarkSlot = "working" | "failed" | "done" | "cancelled";
export function childMarkOf(state: TrayChild["state"]): ChildMarkSlot {
  switch (state) {
    case "starting":
    case "running":
      return "working";
    case "failed":
      return "failed";
    case "done":
      return "done";
    case "cancelled":
      return "cancelled";
    default:
      return state satisfies never;
  }
}

/**
 * What a delegate says after its title, only where its mark can't: what it
 * waits on (a queue, a landing's check, its machine's pause, its account's
 * limit), or why it failed. Null while it simply runs or once it is done:
 * its mark says those.
 */
export function childNote(child: TrayChild, now: number): string | null {
  if (child.queued) {
    return child.queued.short;
  }
  if (child.checkQueue) {
    return `${child.checkQueue.short}, ${span(child.checkQueue.since, now)}`;
  }
  if (child.machinePaused) {
    return child.machinePaused;
  }
  if (child.stalled) {
    const row = boardStore.instanceIndex.byId.get(child.instanceId);
    return (row && stopWords(row)) ?? child.stalled;
  }
  return child.state === "failed" ? child.error || null : null;
}

/**
 * A request's mark: the status glyph of its checks while it is open
 * (running, failed, passed, or none run), a draft's empty seat, a merged
 * one's check and a closed one's in quiet ink, a read not made yet
 * loading, a failed read a cross.
 */
export function pullMark(pull: SessionPull): {
  status: GlyphStatus;
  tone?: "muted" | "success" | "danger";
} {
  switch (pull.state) {
    case null:
      return pull.problem === null
        ? { status: "loading", tone: "muted" }
        : { status: "failed" };
    case "draft":
      return { status: "away" };
    case "merged":
      return { status: "done" };
    case "closed":
      return { status: "done", tone: "muted" };
    case "open":
      break;
    default:
      return pull.state satisfies never;
  }
  switch (pull.checks) {
    case "pending":
      return { status: "working" };
    case "red":
      return { status: "failed" };
    case "green":
      return { status: "done" };
    case null:
      return { status: "idle" };
    default:
      return pull.checks satisfies never;
  }
}
