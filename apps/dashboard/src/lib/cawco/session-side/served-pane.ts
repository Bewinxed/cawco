/**
 * What a conversation's own pane has to show, as the session page's server
 * load read it with the first screen ((app)/session/[[id]]/+page.server.ts,
 * core `PaneHolds`). The pane opens by itself on an artifact, so the server draws the
 * conversation beside its pane from the first paint: read only once the page
 * was up, the pane opened then, and the composer stood 177px along (1440, a
 * conversation with a canvas, 0.4 to 0.6 s into the load). The pane's own
 * reads take over, each as it answers (side-data.svelte.ts).
 */
import type { PaneHolds } from "@cawco/core/protocol";
import { page } from "$app/state";

export interface ServedPane extends PaneHolds {
  viewId: string;
}

/** What `viewId`'s pane holds as this page's server load read it; none where it read nothing. */
export const servedPaneOf = (viewId: string): ServedPane | undefined =>
  page.data.panes?.find((pane) => pane.viewId === viewId);
