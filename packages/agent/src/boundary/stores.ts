/**
 * The host's package stores as a boundary starts (core workspace-stores.ts,
 * host-stores.ts): on Linux the workspace's view laid over them and what
 * they lost since, said to the delegate; on macOS the workspace's own clones
 * of them, made once.
 */

import { appendFile } from "node:fs/promises";
import type { WorkspaceRef } from "@cawco/core/workspace/controls";
import { readWorkspaceStores } from "@cawco/core/workspace-stores";
import {
  cloneStores,
  lossWords,
  noteStoresSeen,
  storesLost,
} from "../host-stores";
import { endView, ensureView, viewIdle } from "../layer";
import { folderViewOf } from "./decisions";
import { walls } from "./outer";
import { noticeOf } from "./state";

/** Queues `line` for workspace `id`'s next session command (state.ts `noticeOf`), and says it in the log. */
const tell = async (id: string, line: string): Promise<void> => {
  console.info(`[workspace] ${id}: ${line}`);
  await appendFile(noticeOf(id), `cawco: ${line}\n`, { mode: 0o600 });
};

/**
 * Workspace `ref`'s stores, ready for its boundary's start, before its plan
 * reads them (plan.ts `overlaid`):
 *
 * - Linux: its view running, with its overlays over the host's stores. A
 *   host store that lost what the view laid over (host-stores.ts
 *   `storesLost`: a cache cleared, a package removed) leaves every link the
 *   workspace's installs made into it dangling, and the tools say nothing
 *   ("Checked 9 packages (no changes)"). So the loss is said to the
 *   delegate, and, when nothing but its holder runs in the view (no older
 *   boundary, no session of a folder's view), the view is ended and mounted
 *   again over the host's stores as they stand. A view of an older build,
 *   which lays nothing over the stores (no record of them), is mounted again
 *   the same way. One still running something is said as it is, and what it
 *   lost is not said again.
 * - macOS: its own clones of the host's stores, made at its first start
 *   (host-stores.ts `cloneStores`).
 * - Linux, inside another boundary (outer.ts): none. No view can be laid over them
 *   there, so each tool keeps to the workspace's own caches, or to the store
 *   the agent's own environment names.
 */
export const readyStores = async (ref: WorkspaceRef): Promise<void> => {
  if (process.platform === "darwin") {
    if (!(await readWorkspaceStores(ref.id))) {
      await cloneStores(ref.id);
    }
    return;
  }
  if (walls() === "outer") {
    return;
  }
  const layer = await folderViewOf(ref);
  await ensureView(ref.id, layer);
  const record = await readWorkspaceStores(ref.id);
  const lost = record ? await storesLost(ref.id, record.stores) : [];
  if (record && lost.length === 0) {
    return;
  }
  const what = lost.map(lossWords).join("; ");
  if (!viewIdle(ref.id)) {
    if (record) {
      await tell(
        ref.id,
        `${what} while this workspace used it, and its view still runs other processes, so it was not laid over the host's stores again: links an install made into what was removed stay broken until those processes end and the next boundary start lays it over again. Then remove what the install made (node_modules, .venv) and install again.`
      );
      await noteStoresSeen(ref.id, record.stores);
    } else {
      await tell(
        ref.id,
        "this workspace's view was mounted by an older build, which laid nothing over the host's package stores, and it still runs other processes, so its package managers have no store to write until those processes end and the next boundary start mounts it again"
      );
    }
    return;
  }
  await endView(ref.id);
  await ensureView(ref.id, layer);
  if (record) {
    await tell(
      ref.id,
      `${what} while this workspace used it, so its view was laid over the host's stores again: links an install made into what was removed are broken. Remove what that install made (node_modules, .venv) and install again.`
    );
  }
};
