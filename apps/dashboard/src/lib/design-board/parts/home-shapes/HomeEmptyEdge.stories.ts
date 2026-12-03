/**
 * Home with no machine yet, its guide placed as "One left edge" (tsk-652), in the
 * app's shell (home-empty-live.svelte).
 */
import HomeEmptyLive from "./home-empty-live.svelte";

export default {
  title: "Home shapes/No machines, One left edge",
  component: HomeEmptyLive,
  args: { edge: "edge" },
  // The hub reached, every list read: four projects, and no machine.
  async beforeEach() {
    // The workspace started as the app starts it (start.ts), so the stores
    // that follow its tabs have them to follow.
    const { startWorkspace } = await import(
      "#lib/cawco/workspace/workspace.svelte.js"
    );
    startWorkspace();
    const socket = await import("#lib/cawco/hub/socket.svelte.js");
    const board = await import("#lib/cawco/stores/board.svelte.js");
    const projects = await import("#lib/cawco/stores/projects.svelte.js");
    const { projectRows } = await import("#lib/cawco/sidebar-fixture.js");
    const { page } = await import("$app/state");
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
    Object.assign(page, {
      url: new URL("/session", globalThis.location.origin),
    });
  },
};

/** The picture and the words start on one left edge. */
export const EmptyEdge = {};
