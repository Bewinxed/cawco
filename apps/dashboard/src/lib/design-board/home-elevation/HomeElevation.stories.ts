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

/** One sheet: the sidebar, the tab bar and the conversation all on one ground, no shelf under the tabs. */
export const OneSheet = {
  beforeEach: inScene("open"),
  args: {
    sidebar: "level-pane",
    tabBar: "level-pane",
    conversation: "level-pane",
    sidePane: "ground-here",
  },
};

/** Sunk chrome: the sidebar and the tab bar set a step into the page, the conversation level on top of them. */
export const SunkChrome = {
  beforeEach: inScene("open"),
  args: {
    sidebar: "recess",
    tabBar: "recess",
    otherTabs: "recess",
    sidePane: "ground-here",
  },
};

/** Cards on grey: the sidebar and the tab bar a step down, the conversation and the side pane lifted off them as cards. */
export const CardsOnGrey = {
  beforeEach: inScene("open"),
  args: {
    sidebar: "ground-below",
    tabBar: "ground-below",
    otherTabs: "ground-below",
    conversation: "lift",
    sidePane: "surface-step",
  },
};

/** Sunk work: the sidebar and the tabs on the page, the conversation set a step down into it, the side pane back up on top. */
export const SunkWork = {
  beforeEach: inScene("open"),
  args: {
    tabBar: "ground-here",
    tab: "ground-below",
    otherTabs: "ground-here",
    conversation: "recess",
    sidePane: "surface-step",
  },
};
