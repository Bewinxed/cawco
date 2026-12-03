/**
 * One measure: the block is one reading measure wide at the room's top-start, its figure centred over that measure, the words on its start edge.
 * The kit's empties (ui/empty) in their real rooms inside the app's
 * shell (placement-live): a project's Decisions tab, a Configure page with
 * other sections, and Find in a conversation. The room is a dial.
 */
import PlacementLive from "./placement-live.svelte";

export default {
  title: "Empty placement/Measure",
  component: PlacementLive,
  args: { placement: "measure", room: "Decisions tab" },
};

/** A project with no decision page yet: Caw offers three choices to put to me. */
export const Measure = {};

/** The same project where Caw can't start: the figure, the words and New session. */
export const MeasureNoCaw = { args: { room: "Decisions, Caw can't start" } };

/** Configure › Models with no machine joined: the machines group says so in its section. */
export const MeasureSection = { args: { room: "Configure page" } };

/** Find in a conversation that matched nothing: one line in the list's room. */
export const MeasureStrip = { args: { room: "Find, no match" } };
