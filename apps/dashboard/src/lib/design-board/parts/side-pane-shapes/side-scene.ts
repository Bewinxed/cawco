import type { SideScene } from "./side-scenario.svelte";

/**
 * A story's `beforeEach` that opens the session pane's frame
 * (side-pane-live.svelte) in `scene`, on modules of the story's own: the
 * scenario, and where the product keeps each conversation's pane (its tab,
 * whether it is put away, its toggle) and the element it stands in. Every
 * scene but the quiet one shows the same conversation, so with the page's
 * one copy of each, scenes drawn side by side all stood on the last one's
 * tab, in its frame.
 */
export const inScene = (scene: SideScene) => async (): Promise<void> => {
  await import("#lib/cawco/session-side/side-state.svelte.js");
  await import("#lib/cawco/workspace/dock.svelte.js");
  const { sideScenario } = await import("./side-scenario.svelte");
  sideScenario.scene = scene;
};
