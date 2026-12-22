import { whenIdle } from "#lib/platform/idle-build.svelte.js";

/**
 * The states a preview's frame draws in its page's place, the pane's own
 * empties and every frame's down state, loaded where one is drawn: the empties' figures come with them, 568 KB of
 * drawings a page that opens never shows, which the artifact's own tab
 * loaded before its first frame.
 */
export const downStatesModule = async () => {
  const [{ EmptyState }, { default: FrameDown }] = await Promise.all([
    import("#lib/components/ui/empty/index.js"),
    import("./FrameDown.svelte"),
  ]);
  return { EmptyState, FrameDown };
};

/**
 * Loads them once the page is idle, for a frame that stands: they are what
 * says the hub is out of reach, when it can no longer send them. Failed,
 * they are loaded again where one is drawn. Returns the stop.
 */
export const downStatesAhead = (): (() => void) =>
  whenIdle(() => {
    downStatesModule().catch(() => undefined);
  });
