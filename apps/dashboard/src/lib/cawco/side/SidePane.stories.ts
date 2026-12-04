/**
 * The side panel (SideSurface) in a frame of its own (side-pane-frame):
 * beside a conversation, its corner against its head's glass and the pane
 * beside it; and as a phone's preview sheet, the sheet's top corners with
 * the card in them. Component Story Format 3, live components.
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

/** The same page in a phone's preview sheet. */
export const SheetOnPhone = {
  args: { place: "sheet" },
  parameters: { viewport: 390 },
};
