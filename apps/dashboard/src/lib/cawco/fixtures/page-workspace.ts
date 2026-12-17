/**
 * The page's workspace, started as the app starts it (start.ts
 * `startApp`): once a page, in the browser, before a frame draws what
 * follows the workspace's tabs (follows.svelte.ts), and stopped only with
 * this module: the stage ends a story's own copy as the story unmounts.
 * Started and stopped by each frame, the last frame to go took the page's
 * tabs with it while others still drew; a frame that read a tab before any
 * start threw (`tabMachine` before the workspace registered its tabs).
 */
import { browser } from "$app/env";
import { startWorkspace } from "../workspace/workspace.svelte";

/** The stop of the page's workspace, once the first frame that needs it has started it. */
let stop: (() => void) | undefined;
if (import.meta.hot) {
  import.meta.hot.dispose(() => stop?.());
}

/** Starts the page's workspace, unless a frame already did. */
export function startPageWorkspace(): void {
  if (browser) {
    stop ??= startWorkspace();
  }
}
