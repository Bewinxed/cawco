/**
 * The desk's work layout with a dial on each surface's elevation
 * (Component Story Format 3, live components): the real Shell over the
 * parts' fleet, the sidebar, the tab bar and its tabs, the conversation's
 * pane and its side pane open on Library. Each dial sets one surface among
 * the elevation settings the app already has (elevations.ts); their
 * defaults are today's. Past today, each story is one set of them to try
 * whole, every surface on a setting the app already has; the dials still
 * turn any one of them from there.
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

/** Today: the sidebar on the page, the tabs on a shelf a step under it, the conversation a step above it. */
export const Layout = { beforeEach: inScene("open") };

/** One sheet: the sidebar, the tab bar and the conversation all on the pane's ground, the side pane flush with it. */
export const OneSheet = {
  beforeEach: inScene("open"),
  args: {
    sidebar: "level-pane",
    tabBar: "level-pane",
    conversation: "level-pane",
    sidePane: "ground-here",
  },
};

/** Page and card: the sidebar and the tabs on the page, the conversation a card lifted off it. */
export const PageAndCard = {
  beforeEach: inScene("open"),
  args: {
    tabBar: "ground-here",
    conversation: "lift",
  },
};

/** Sunk chrome: the sidebar, the tab bar and the tabs set into the page, the conversation and its side pane level on top. */
export const SunkChrome = {
  beforeEach: inScene("open"),
  args: {
    sidebar: "recess",
    tabBar: "recess",
    otherTabs: "recess",
    sidePane: "ground-here",
  },
};

/** Glass chrome: the sidebar, the tab bar and the tabs in see-through glass a step up, the conversation and side pane as today. */
export const GlassChrome = {
  beforeEach: inScene("open"),
  args: {
    sidebar: "glass-ground",
    tabBar: "glass-ground",
    otherTabs: "glass-ground",
  },
};
