/**
 * A member's Record, the last row of its settings, on his real fleet: each
 * member's figures as the hub answered them, Caw's line for Cawco-Dev, and
 * the record still reading or failed. Light and dark are the canvas's.
 */
import SetupFixture from "./preview/SetupFixture.svelte";

export default {
  title: "Decision rules/A member's record",
  component: SetupFixture,
};

/** Design reviewer's record: decided, its last, taken back, waiting and its month, each a link. */
export const Figures = {
  args: { open: "design-reviewer" },
  parameters: { viewport: 1440 },
};

/** The Advisor's record before its first answer: nothing decided yet, and what its runs spent. */
export const NothingYet = {
  args: { open: "advisor" },
  parameters: { viewport: 1440 },
};

/** Common practice's record: three decided, all three taken back. */
export const TakenBack = {
  args: { open: "practice" },
  parameters: { viewport: 1440 },
};

/** Caw's record on Cawco-Dev: his month, his threads and his newest turn. */
export const CawRecord = {
  args: { open: "caw" },
  parameters: { viewport: 1440 },
};

/** Design reviewer's record still reading. */
export const Reading = {
  args: { open: "design-reviewer", record: "reading" },
  parameters: { viewport: 1440 },
};

/** Design reviewer's record didn't load: the hub's words and Try again. */
export const Failed = {
  args: { open: "design-reviewer", record: "failed" },
  parameters: { viewport: 1440 },
};
