/**
 * The page's workspace, started as the app starts it (start.ts
 * `startApp`): once a page, in the browser, before a frame draws what
 * follows the workspace's tabs (follows.svelte.ts), and never stopped.
 * Started and stopped by each frame, the last frame to go took the page's
 * tabs with it while others still drew; a frame that read a tab before any
 * start threw (`tabMachine` before the workspace registered its tabs).
 */
import { browser } from "$app/env";
import { startWorkspace } from "../workspace/workspace.svelte";

/** Whether the page's workspace is started: by the first frame that needs it. */
let started = false;

/** Starts the page's workspace, unless a frame already did. */
export function startPageWorkspace(): void {
  if (browser && !started) {
    started = true;
    startWorkspace();
  }
}
