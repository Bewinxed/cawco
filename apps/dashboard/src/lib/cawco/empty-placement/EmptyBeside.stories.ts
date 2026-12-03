/**
 * Beside: the figure leads and the words stand beside it, as a section's glyph leads its words; under it where the room is narrow.
 * The kit's empties (ui/empty) in their real rooms inside the app's
 * shell (placement-live): a project's Decisions tab, a Configure page with
 * other sections, and Find in a conversation. The room is a dial.
 */
import PlacementLive from "./placement-live.svelte";

export default {
  title: "Empty placement/Beside",
  component: PlacementLive,
  args: { placement: "beside", room: "Decisions tab" },
};

/** A project with no decision page yet: Caw offers three choices to put to me. */
export const Beside = {};

/** The same project where Caw can't start: the figure, the words and New session. */
export const BesideNoCaw = { args: { room: "Decisions, Caw can't start" } };

/** Configure › Models with no machine joined: the machines group says so in its section. */
export const BesideSection = { args: { room: "Configure page" } };

/** Find in a conversation that matched nothing: one line in the list's room. */
export const BesideStrip = { args: { room: "Find, no match" } };
