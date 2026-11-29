/**
 * The kit's LiveDot (Component Story Format 3, live components) in a frame
 * of its own (live-dot-frame): each status's dot-matrix glyph at 12, 16 and
 * 24px, the 12px glyph in a row beside its words, and the corner tracer
 * round an avatar. The meta's args are every story's; a story's own args
 * are what it changes.
 */
import LiveDotFrame from "./live-dot-frame.svelte";

export default {
  title: "Kit/Live dot",
  component: LiveDotFrame,
  args: { view: "sizes" },
};

/** A session at work: gears turning against each other. */
export const Working = { args: { status: "working" } };

/** Thinking: a cluster wandering the grid. */
export const Thinking = { args: { status: "thinking" } };

/** Loading: a comet that surges and brakes round the rim. */
export const Loading = { args: { status: "loading" } };

/** A connection being made: two hands meeting in the middle. */
export const Connecting = { args: { status: "connecting" } };

/** Waiting on the person: an exclamation and its dot. */
export const NeedsYou = { args: { status: "needs" } };

/** Queued: a line filling at the foot. */
export const Queued = { args: { status: "queued" } };

/** Done: a check drawn once. */
export const Done = { args: { status: "done" } };

/** Failed: a cross drawn once. */
export const Failed = { args: { status: "failed" } };

/** The 12px glyph beside a row's words. */
export const InARow = {
  args: {
    view: "row",
    status: "working",
    words: "Running checks on obelisk-of-light",
  },
};

/** The corner tracer, outside an 18px mark beside a name and a 32px face. */
export const Corners = { args: { view: "tracers" } };
