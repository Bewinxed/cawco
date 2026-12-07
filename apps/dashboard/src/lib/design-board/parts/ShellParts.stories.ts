/**
 * CawCo's shell parts as the design system builds them (Component Story
 * Format 3, live components): the sidebar, the top bar, Caw's panel, a
 * session's card and Home, each the real component mounted whole, light beside dark
 * (SchemePair; the sidebar and the top bar are the shell's own, and the
 * shell is one to a page, so each stands once, in the View's scheme), over one product-shaped
 * fleet (fleet.ts): four projects,
 * studio-mac and build-box online with nimbus-build-02 away, and a session
 * in every state. The design graph's View draws each at a desk's width and
 * a phone's.
 */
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
  parameters: { viewport: 1440 },
};

/** The sidebar on a desk, in the Shell's rail on the page's ground. */
export const Sidebar = {};

/** The sidebar on a phone, as the sheet it opens in. */
export const SidebarOnPhone = {
  args: { at: "sheet" },
  parameters: { viewport: 390 },
};

/** The sidebar put away behind its toggle: the bar's corner, hosting the tabs. */
export const SidebarAway = { args: { at: "away" } };

/** The bar across the top of the screen, a conversation open under it. */
export const TopBar = { component: TopBarPart };

/** Caw on a desk: his column beside the pane, as the Shell stands it; on a phone his panel hung from the bar's glass: an update, a failed update with its error, a page to judge, and this browser's notifications. */
export const CawPanel = { component: CawPanelPart };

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

/** The New Session dialog on a desk, open over the fleet. */
export const NewSession = { component: NewSessionPart };
