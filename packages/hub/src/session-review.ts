/**
 * A project's session review (tsk-701; the owner's picks on decided page
 * `project-review`): a routine of the hub's own (routines.ts, target
 * `review`) that reads what the person wrote in the project's sessions
 * since the last review, with its rules, its skills' lessons, its decided
 * pages and its board, and puts proposed rule changes and findings to the
 * person on one decision page. Nothing changes until they send it.
 *
 * - **Off by default**, set in Project details (`PUT /api/projects/:id/review`)
 *   or by a session at the person's word (`project_settings`
 *   `set_session_review`): on or off, its schedule, and the harness, model
 *   and effort its runs take.
 * - **A scheduled run is gated by code** (routines.ts `fireReview`): with no
 *   session the person wrote in since the last review, it keeps no run and
 *   asks no model. A run asked for (Caw's `task_start` on its routine, Run
 *   now) runs whatever the count.
 * - **Each run is its own session**, a delegate under the routine, named
 *   for it and stoppable as any routine's run is; the page it drafts as it
 *   reads stays in Decisions whatever becomes of the run.
 * - **Send applies**: the run reads the picks, applies the rule changes the
 *   person kept as one commit (`memory_rule`'s `changes`), and writes the
 *   findings they kept as the project's suggestions (core
 *   project-suggestions.ts, `from: review`). Picks that keep nothing change
 *   nothing.
 */

import type { EffortLevel, HarnessKind } from "@cawco/core/harness/kinds";

/**
 * A review's schedule until the person picks one: Monday at 09:00, once a
 * week. Our own call: the owner's retro sessions ran about weekly.
 */
export const REVIEW_CRON = "0 9 * * 1";

/** A review run's prompt, before the code's read of its window. */
export const REVIEW_PROMPT =
  "You run this project's session review. Load the project-review skill and follow it: read the window below, draft the review's decision page as you read, end your turn when it is drafted, and apply what the person keeps when they send it.";

/** The project's session review as its setting reads it. */
export interface ReviewSetting {
  /** Its schedule, five values, in `zone`. */
  cron: string;
  effort: EffortLevel | null;
  /** Its runs' harness; null: the project's Caw's. */
  harness: HarnessKind | null;
  /** Its runs' model; null: the harness's own default. */
  model: string | null;
  /** Its scheduled runs go. */
  on: boolean;
  /** Its routine's task, once filed: what a review asked of Caw starts with (`task_start`). */
  taskId: string | null;
  zone: string;
}
