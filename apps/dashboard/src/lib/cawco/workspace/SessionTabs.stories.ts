/**
 * The session tab strip (PaneTabs) in a frame of its own (SessionTabsFrame):
 * the real strip over the pane it opens onto, on placeholder sessions. The
 * first tab is chosen; Component Story Format 3, live components.
 */
import SessionTabsFrame from "./fixtures/SessionTabsFrame.svelte";

export default {
  title: "Workspace/Session tabs",
  component: SessionTabsFrame,
  parameters: { viewport: 1440 },
  args: {
    titles: [
      "Fix tray chip overflow",
      "Audit chip colours for contrast",
      "Move the sign-in for stored transcripts onto the hub",
      "Release notes for 0.42",
    ],
  },
};

/** The chosen tab joined to its pane; one waiting on you, the rest at rest. */
export const ChosenWaiting = {
  args: {
    waiting: "Move the sign-in for stored transcripts onto the hub",
  },
};
