/**
 * One edge: the figure, the title, the why and the ways all start on the room's start edge, at its top.
 * The kit's empties (ui/empty) in their real rooms inside the app's
 * shell (placement-live): a project's Decisions tab, a Configure page with
 * other sections, and Find in a conversation. The room is a dial.
 */
import PlacementLive from "./placement-live.svelte";

export default {
  title: "Empty placement/Edge",
  component: PlacementLive,
  args: { placement: "edge", room: "Decisions tab" },
};

/** A project with no decision page yet: Caw offers three choices to put to me. */
export const Edge = {};

/** The same project where Caw can't start: the figure, the words and New session. */
export const EdgeNoCaw = { args: { room: "Decisions, Caw can't start" } };

/** Configure › Models with no machine joined: the machines group says so in its section. */
export const EdgeSection = { args: { room: "Configure page" } };

/** Find in a conversation that matched nothing: one line in the list's room. */
export const EdgeStrip = { args: { room: "Find, no match" } };
