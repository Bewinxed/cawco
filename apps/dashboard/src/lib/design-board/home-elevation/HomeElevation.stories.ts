/**
 * The desk's work layout with dials on its surfaces' elevations (Component
 * Story Format 3, live components): the real Shell over the parts' fleet,
 * the sidebar, the tab bar and its tabs, the conversation's pane and its
 * side pane open on Library. A set dial puts every surface on one set of
 * the elevation settings the app already has (elevations.ts), and each
 * surface's dial takes the set's setting until it names its own; at
 * Today, the screen as it ships.
 */
import { inScene } from "../parts/side-pane-shapes/side-scene";
import HomeElevationLive from "./home-elevation-live.svelte";

export default {
  title: "Home/Elevations",
  component: HomeElevationLive,
  parameters: { viewport: 1440 },
};

/** My work layout: the sidebar, the tabs, a conversation and Library beside it. */
export const Layout = { beforeEach: inScene("open") };
