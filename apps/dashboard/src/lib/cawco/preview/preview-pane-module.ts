import { whenIdle } from "#lib/platform/idle-build.svelte.js";
import { designGraphModule } from "../graph/design-graph-module";

/**
 * The artifact pane's module, loaded where a pane first draws one (the
 * panel beside a conversation, a project's conversation, a task's stage):
 * the design graph, its dials and gestures and the pin canvas come with it,
 * 2.2 MB of source a conversation without an open artifact never runs,
 * which the session page loaded before its first frame. Each place awaits
 * it in its template, so the server draws a pane that stands open in its
 * HTML, and the page keeps that while the module loads.
 */
export const previewPaneModule = () => import("./PreviewPane.svelte");

/** How long after the page starts its panes' code is fetched, ms: past its first seconds, which are its load's (idle-build `START_MS`). Our call. */
const AHEAD_MS = 5000;

/**
 * Both modules loaded ahead of the first artifact opened, each once the page
 * is idle: loaded by the open, the graph's was asked for only once the
 * pane's had come and drawn, two waits on the network one after the other
 * before the artifact's own page was asked for. One that fails to load is
 * loaded again by the open, which says so. Returns the stop.
 */
export function loadPanesAhead(): () => void {
  let live = true;
  let cancel: (() => void) | undefined;
  const next = (load: () => Promise<unknown>, then?: () => void) => {
    cancel = whenIdle(() => {
      load().then(
        () => {
          if (live) {
            then?.();
          }
        },
        () => undefined
      );
    });
  };
  const wait = setTimeout(
    () => next(previewPaneModule, () => next(designGraphModule)),
    AHEAD_MS
  );
  return () => {
    live = false;
    clearTimeout(wait);
    cancel?.();
  };
}
