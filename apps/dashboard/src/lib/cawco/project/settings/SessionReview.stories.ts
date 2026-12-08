/**
 * Session review, read alone: whether it runs on a schedule, what its runs
 * run as, and when.
 */

import SessionReview from "./SessionReview.svelte";
import { inSettingsCard } from "./section-frame";
import { shellFrame } from "./shell-seed";
import { stageArgs } from "./stage-args";

export default {
  ...shellFrame,
  decorators: [inSettingsCard("review")],
  title: "Session review",
  component: SessionReview,
  args: stageArgs("At rest"),
};

/** Reviewing Lantern web every Monday at 09:00, on Caw's harness and its default model. */
export const OnWeekly = {};

/** Off, as every project starts: a review asked of Caw still runs on what it shows. */
export const Off = { args: stageArgs("Session review off") };
