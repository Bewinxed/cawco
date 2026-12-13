/**
 * The mark of a request a session's changes go to (the pane's Changes):
 * from its state and its checks.
 */
import type { SessionPull } from "@cawco/core/session-pulls";
import type { GlyphStatus } from "#lib/components/ui/live-dot/glyph.js";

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
