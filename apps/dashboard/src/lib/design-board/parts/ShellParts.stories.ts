/**
 * CawCo's shell parts as the design system builds them (Component Story
 * Format 3, live components): the sidebar, the top bar, Caw's panel, a
 * session's card and Home, each the real component mounted whole, light beside dark
 * (SchemePair; the top bar is the shell's own, and the shell is one to a
 * page, so it stands once, in the View's scheme), over one product-shaped
 * fleet (fleet.ts): four projects,
 * studio-mac and build-box online with nimbus-build-02 away, and a session
 * in every state. The design graph's View draws each at a desk's width and
 * a phone's.
 */
import CardsPart from "./cards-part.svelte";
import CawPanelPart from "./caw-panel-part.svelte";
import HomeEmptyPart from "./home-empty-part.svelte";
import HomePart from "./home-part.svelte";
import SidebarFlatPart from "./sidebar-flat-part.svelte";
import SidebarFloatingPart from "./sidebar-floating-part.svelte";
import SidebarPart from "./sidebar-part.svelte";
import TopBarPart from "./top-bar-part.svelte";

export default {
  title: "Parts/Shell",
  component: SidebarPart,
};

/** The sidebar on a desk, put away behind its toggle, and as the phone's sheet. */
export const Sidebar = {};

/** Two directions for the desk's sidebar: today's on the screen's edge, and the same sidebar floating as a card with rounded corners. */
export const SidebarFloating = {
  component: SidebarFloatingPart,
  parameters: { viewport: 1440 },
};

/** The desk's sidebar flat beside today's: days as small labels, projects as quiet headings, no nesting lines, and the limits a line per account. */
export const SidebarFlat = {
  component: SidebarFlatPart,
  parameters: { viewport: 1440 },
};

/** The bar across the top of the screen, a conversation open under it. */
export const TopBar = {
  component: TopBarPart,
  parameters: { viewport: 1440 },
};

/** Caw's panel hung from the top bar's glass: an update, a failed update with its error, a page to judge, and this browser's notifications. */
export const CawPanel = {
  component: CawPanelPart,
  parameters: { viewport: 1440 },
};

/** A session's card when I rest on its row: working, idle, away, needing me, and failed. */
export const SessionCards = { component: CardsPart };

/** Home with my sessions in it. */
export const Home = { component: HomePart };

/** Home when no machine is connected yet. */
export const HomeNoMachines = {
  component: HomeEmptyPart,
  async beforeEach() {
    const socket = await import("#lib/cawco/hub/socket.svelte.js");
    const board = await import("#lib/cawco/stores/board.svelte.js");
    const projects = await import("#lib/cawco/stores/projects.svelte.js");
    const { projectRows } = await import("#lib/cawco/sidebar-fixture.js");
    // The hub reached, every list read: four projects, and no machine.
    socket.standSocket({
      control: () => null,
      hub: () => undefined,
      spawn: null,
    });
    board.holdMachines([]);
    board.boardState.fleetRead = true;
    board.boardState.liveRead = true;
    projects.projectsState.projects = projectRows(Date.now());
    projects.projectsState.projectsRead = true;
  },
};
