/**
 * The kit's LiveDot (Component Story Format 3, live components) in a frame
 * of its own (live-dot-frame): each status's dot-matrix glyph at 12, 16 and
 * 19px, and the 12px glyph in a row beside its words. The meta's args are every story's; a story's own args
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

/** Thinking: sparks wandering the grid. */
export const Thinking = { args: { status: "thinking" } };

/** Loading: a comet round the rim, nothing inside it. */
export const Loading = { args: { status: "loading" } };

/** A connection being made: two hands meeting in the middle. */
export const Connecting = { args: { status: "connecting" } };

/** Waiting on the person: an "!" whose dot blinks. */
export const NeedsYou = { args: { status: "needs" } };

/** Queued: a line filling at the foot. */
export const Queued = { args: { status: "queued" } };

/** Done: a check written once. */
export const Done = { args: { status: "done" } };

/** Failed: a cross grown once from its middle. */
export const Failed = { args: { status: "failed" } };

/** The 12px glyph beside a row's words. */
export const InARow = {
  args: {
    view: "row",
    status: "working",
    words: "Running checks on studio-mac",
  },
};

/** A session row's four statuses, beside their sessions. */
const ROWS = [
  { status: "working", words: "Release notes on build-box" },
  { status: "needs", words: "Pairing a phone on studio-mac" },
  { status: "done", words: "Nightly checks on cloud-runner" },
  { status: "failed", words: "Migrations on build-box" },
];

/** The four statuses a session's row shows, beside their sessions, at 12px and at 19px. */
export const InRows = { args: { view: "rows", rows: ROWS } };

/** The four statuses in rows at 12px, as Sessions draws them today. */
export const InRows12 = { args: { view: "rows", rows: ROWS, sizes: ["dot"] } };

/** The four statuses in rows at 19px: a row mark's grid, 3px squares on a 4px step. */
export const InRows24 = { args: { view: "rows", rows: ROWS, sizes: ["lg"] } };
