import type { ReferenceStanding } from "@cawco/core/reference-faces";
import type { StageKind } from "@cawco/core/views";

export type StandingGlyph = Extract<
  ReferenceStanding,
  { as: "glyph" }
>["glyph"];

/** A task stage's kind as its status glyph: a task's chip and its finder row wear the same one. */
export const STAGE_GLYPH: Record<StageKind, StandingGlyph> = {
  todo: "queued",
  active: "working",
  waiting: "idle",
  you: "needs",
  done: "done",
  dropped: "idle",
};
