/**
 * The desk's work layout with a dial on each surface's elevation
 * (Component Story Format 3, live components): the real Shell over the
 * parts' fleet, the sidebar, the tab bar and its tabs, the conversation's
 * pane and its side pane open on Library. Each dial sets one surface among
 * the elevation settings the app already has (elevations.ts); their
 * defaults are today's.
 */
import { inScene } from "../parts/side-pane-shapes/side-scene";
import HomeElevationLive from "./home-elevation-live.svelte";

export default {
  title: "Home/Elevations",
  component: HomeElevationLive,
  parameters: { viewport: 1440 },
  // Each surface at the setting it stands at today.
  args: {
    sidebar: "ground-here",
    tabBar: "shelf-hairline",
    tab: "ground-here",
    otherTabs: "ground-below",
    conversation: "level-pane",
    sidePane: "surface-step",
  },
};

/** My work layout: the sidebar, the tabs, a conversation and Library beside it. */
export const Layout = { beforeEach: inScene("open") };
