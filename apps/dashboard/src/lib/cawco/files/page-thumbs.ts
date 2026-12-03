/**
 * Files' pages that no pane has taken a thumbnail of yet (made before Files
 * kept them, or never shown in a dashboard) are drawn by the hub, in both
 * schemes, in its machine's Chromium (hub artifacts `drawThumbnail`); the
 * list is read again once the queue is done, so the cards take them. This
 * browser never loads a page to draw it.
 *
 * One page at a time, each asked once per tab: a page the hub can't draw
 * stays its kind's glyph. Nothing here shows an artifact or says it was
 * seen. A preview or a component runs a server to be drawn, so it is drawn
 * by the pane alone.
 */

import type { ArtifactSummary } from "@cawco/core/protocol";
import { drawThumbnail } from "../artifact-api";
import { readArtifacts } from "./files.svelte";

/** Pages asked for in this tab, drawn or not: never asked again. */
const tried = new Set<string>();
/** Each session's queue, while one runs. */
const running = new Set<string>();

/**
 * Draws the session's pages that have no picture, one at a time, once
 * each per tab; the list is read again when any was kept.
 */
export function drawMissingPages(
  instanceId: string,
  artifacts: readonly ArtifactSummary[]
): void {
  if (running.has(instanceId)) {
    return;
  }
  const missing = artifacts.filter(
    (artifact) =>
      artifact.kind === "page" &&
      artifact.thumbnail === null &&
      !tried.has(artifact.id)
  );
  if (missing.length === 0) {
    return;
  }
  running.add(instanceId);
  (async () => {
    let kept = false;
    for (const artifact of missing) {
      tried.add(artifact.id);
      kept =
        (await drawThumbnail(instanceId, artifact.id).then(
          () => true,
          () => false
        )) || kept;
    }
    running.delete(instanceId);
    if (kept) {
      await readArtifacts(instanceId);
    }
  })();
}
