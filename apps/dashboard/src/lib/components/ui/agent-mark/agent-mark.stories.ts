/**
 * The kit's AgentMark (Component Story Format 3, live components) in a
 * frame of its own (agent-mark-frame): every agent, and one without a mark
 * of its own, in each state, at the list's size and a row's. The meta's
 * args are every story's; a story's own args are what it changes.
 */
import AgentMarkFrame from "./agent-mark-frame.svelte";

export default {
  title: "Kit/Agent mark",
  component: AgentMarkFrame,
  args: { state: "idle" },
};

/** Nothing to do: one square blinks like a cursor every 2s. */
export const Idle = {};

/** At work: each agent's own motion. */
export const Working = { args: { state: "working" } };

/** Thinking: sparks wander the mark's own dots. */
export const Thinking = { args: { state: "thinking" } };

/** Waiting on the person: the mark waves over to an "!" and back. */
export const NeedsYou = { args: { state: "needs" } };

/** Finished: the mark waves over to a check and back once, then rests, breathing. */
export const Done = { args: { state: "done" } };

/** Failed: the mark waves over to a cross and back. */
export const Failed = { args: { state: "failed" } };

/** Its machine is away: the mark stands dimmed and still. */
export const Away = { args: { state: "away" } };
