/**
 * CawCo's shell parts as the design system builds them (Component Story
 * Format 3, live components): the sidebar, the top bar, Caw's panel, a
 * session's card and Home, each the real component mounted whole and drawn
 * once, over one product-shaped fleet (fleet.ts): four projects,
 * studio-mac and build-box online with nimbus-build-02 away, and a session
 * in every state. The design graph's width selector draws each on a desk or
 * a phone, in the app's own form for that width, and its scheme selector
 * light or dark.
 */

import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import { partsHub } from "#lib/design-board/parts/fleet.js";
import { withTypeDial } from "../type-dial";
import CardsPart from "./cards-part.svelte";
import CawPanelPart from "./caw-panel-part.svelte";
import HomeEmptyPart from "./home-empty-part.svelte";
import HomePart from "./home-part.svelte";
import NewSessionPart from "./new-session-part.svelte";
import SidebarPart from "./sidebar-part.svelte";
import TopBarPart from "./top-bar-part.svelte";

export default {
  title: "Parts/Shell",
  component: SidebarPart,
  // Each part is drawn as the pane holds it, at a desk's width.
  // The body-size dial (type-dial.ts): the desk's body, 16 as the
  // product sets it, every role and row following its turn.
  args: { bodySize: 16 },
  decorators: [withTypeDial],
  parameters: { viewport: 1440 },
  // The parts' hub (fleet.ts): each read a part makes answered, every other read in flight.
  async beforeEach() {
    await standHub(partsHub);
  },
};

/** The sidebar: the Shell's rail on a desk, the sheet opened over the page on a phone. */
export const Sidebar = {};

/** The sidebar put away behind its toggle: the bar's corner, hosting the tabs. */
export const SidebarAway = { args: { away: true } };

/** The bar across the top of the screen, a conversation open under it. */
export const TopBar = { component: TopBarPart };

/** Caw: on a desk his column beside the pane, as the Shell stands it; on a phone his panel under the bar's glass, pressed open from his head. */
export const CawPanel = {
  component: CawPanelPart,
  // Which of the shell's cards stands is the page's one store (bar-glass),
  // which every Shell on the page reads: held in this story's own runner,
  // his panel opens in this story's frames alone.
  async beforeEach() {
    await import("#lib/cawco/bar-glass.svelte.js");
  },
};

/** A session's card when I rest on its row: working, idle, away, needing me, and failed. */
export const SessionCards = { component: CardsPart };

/** Home: on a desk the fleet beside the sidebar, on a phone my sessions over Start session. */
export const Home = { component: HomePart };

/** Home when no machine is connected yet. */
export const HomeNoMachines = {
  component: HomeEmptyPart,
  async beforeEach() {
    const board = await import("#lib/cawco/stores/board.svelte.js");
    const projects = await import("#lib/cawco/stores/projects.svelte.js");
    const { projectRows } = await import("#lib/cawco/sidebar-fixture.js");
    // The parts' hub reached, every list read: four projects, and no machine.
    await standHub(partsHub);
    board.holdMachines([]);
    board.boardState.fleetRead = true;
    board.boardState.liveRead = true;
    projects.projectsState.projects = projectRows(Date.now());
    projects.projectsState.projectsRead = true;
  },
};

/** The New Session dialog open over the fleet: a popover on a desk, a bottom sheet on a phone. */
export const NewSession = { component: NewSessionPart };
