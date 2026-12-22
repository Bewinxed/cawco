/**
 * Files' pages that no pane has taken a thumbnail of yet (made before Files
 * kept them, or never shown in a dashboard) are drawn by the hub, in both
 * schemes, in its machine's Chromium (hub artifacts `drawThumbnail`); the
 * list is read again as each is kept, so its card takes it. This browser
 * never loads a page to draw it.
 *
 * One page at a time, each answered once per tab: a page the hub can't draw
 * stays its kind's glyph. An ask the hub never answered (it restarted) is
 * made again ({@link UNANSWERED_REST_MS}) once its link is up, and one whose
 * machine is away once that machine is back ({@link MachineWait}). Nothing
 * here shows an artifact or says it was seen. A preview or a component runs a
 * server to be drawn, so it is drawn by the pane alone.
 */

import type { ArtifactSummary } from "@cawco/core/protocol";
import { untrack } from "svelte";
import { unreachable } from "#lib/platform/hub-read.js";
import { drawThumbnail } from "../artifact-api";
import { connectionStore } from "../hub/socket.svelte";
import { MachineWait } from "../machine-wait.svelte";
import { readArtifacts } from "./files.svelte";

/**
 * How long an ask that got no answer rests before it is made again: the
 * request fails as the hub goes, often before the socket has said so, and
 * one made again at once would only fail alike.
 */
const UNANSWERED_REST_MS = 2000;

/** Pages the hub answered for in this tab, drawn or not: never asked again. */
const answered = new Set<string>();

/**
 * While its component stands and the hub's link is up, draws the pages of
 * the session `shown` names that have no picture, one at a time. Made while a component starts.
 */
export function drawMissingPages(
  shown: () => {
    artifacts: readonly ArtifactSummary[] | null;
    instanceId: string;
  }
): void {
  const waits = new MachineWait();
  /** Each session's queue, while one runs. */
  const running = new Set<string>();
  /** An ask got no answer: none is made until its rest is over. */
  let resting = $state(false);
  let rest: ReturnType<typeof setTimeout> | undefined;
  $effect(() => () => clearTimeout(rest));
  const draw = async (instanceId: string, missing: ArtifactSummary[]) => {
    for (const { id } of missing) {
      try {
        await waits.run(instanceId, () => drawThumbnail(instanceId, id));
        await readArtifacts(instanceId);
      } catch (error) {
        if (unreachable(error)) {
          resting = true;
          clearTimeout(rest);
          rest = setTimeout(() => {
            resting = false;
          }, UNANSWERED_REST_MS);
          break;
        }
      }
      answered.add(id);
    }
    running.delete(instanceId);
  };
  $effect(() => {
    const { artifacts, instanceId } = shown();
    if (
      resting ||
      connectionStore.hub !== "connected" ||
      running.has(instanceId)
    ) {
      return;
    }
    const missing = (artifacts ?? []).filter(
      (artifact) =>
        artifact.kind === "page" &&
        artifact.thumbnail === null &&
        !answered.has(artifact.id)
    );
    if (missing.length > 0) {
      running.add(instanceId);
      untrack(() => draw(instanceId, missing));
    }
  });
}
