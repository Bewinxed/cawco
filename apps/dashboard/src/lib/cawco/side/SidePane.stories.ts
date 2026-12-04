/**
 * The side panel (SideSurface) beside a conversation, in a frame of its own
 * (side-pane-frame): its corner against its head's glass and the pane
 * beside it. Component Story Format 3, live components.
 */
import SidePaneFrame from "./side-pane-frame.svelte";

export default {
  title: "Side/Panel beside",
  component: SidePaneFrame,
  parameters: { viewport: 1440 },
  args: { title: "Release health", subtitle: "Made by Fix tray chip overflow" },
};

/** A page open beside the conversation. */
export const PageBeside = {};
