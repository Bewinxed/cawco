/**
 * Home with no machine yet (tsk-652), in the app's shell
 * (home-empty-live.svelte), the guide placed as One measure.
 */
import HomeEmptyLive from "./home-empty-live.svelte";

export default {
  title: "Home with no machine",
  // A desk window wide, as the shell lays the screen out (Shell.stories.ts).
  parameters: { viewport: 1440 },
  component: HomeEmptyLive,
  args: { again: 0 },
  // The hub reached, every list read: four projects, and no machine.
  async beforeEach() {
    // The workspace started as the app starts it (start.ts), so the stores
    // that follow its tabs have them to follow.
    const { startWorkspace } =
      await import("#lib/cawco/workspace/workspace.svelte.js");
    startWorkspace();
    const socket = await import("#lib/cawco/hub/socket.svelte.js");
    const board = await import("#lib/cawco/stores/board.svelte.js");
    const projects = await import("#lib/cawco/stores/projects.svelte.js");
    const { projectRows } = await import("#lib/cawco/sidebar-fixture.js");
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

/** No machine has joined yet: Home shows how to add one. */
export const NoMachine = {};
