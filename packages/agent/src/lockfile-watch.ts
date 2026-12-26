/**
 * Each live Linux workspace's lockfiles watched from the host, so a lockfile
 * a session changes (`bun add`, `uv add`, a branch with new packages) fills
 * the host's stores (host-store-fill.ts `fillFromFolder`) a moment after,
 * and what that session's install made in its own layer is on the host too:
 * the clone resolves on the host as it does inside its view.
 *
 * A workspace is watched as its boundary starts (boundary/ensure.ts), every
 * workspace on this machine as the agent starts (a boundary outlives the
 * agent), and watched no more once it closes for good (boundary/stop.ts).
 * A clone's and a place's folder are the host's own files; a folder's view
 * writes into its upper, which the host does not read, and is not watched.
 * The watch is of the folder's root, where each tool keeps its lockfile;
 * each change waits {@link SETTLE_MS} for the next, so an install that
 * writes its lockfile in steps fills once. Watching starts with a fill of
 * what the folder holds now.
 */

import { type FSWatcher, watch } from "node:fs";
import { basename } from "node:path";
import type { WorkspaceRef } from "@cawco/core/workspace/controls";
import { workspaceIdKindOf } from "@cawco/core/workspace-id";
import { Effect, Fiber } from "effect";
import { writeInstallSettings } from "./boundary/package-managers";
import { runFork } from "./daemon-runtime";
import { FILLED_LOCKFILES, fillFromFolder } from "./host-store-fill";
import { overlaySync } from "./layer";
import { fromPromise } from "./rejected";
import { workspaceRecords } from "./workspace-records";

/** How long a lockfile's change waits for the next before it fills: an install's own writes come within it. */
const SETTLE_MS = 2000;

interface Watched {
  /** The fill waiting out {@link SETTLE_MS}, or running. */
  fill?: Fiber.Fiber<void>;
  readonly watcher: FSWatcher;
}

/** Each watched workspace, by id. */
const watched = new Map<string, Watched>();

/**
 * What workspace `ref`'s folder installs now made ready for: its own install
 * settings, which follow its manifests (boundary/package-managers.ts
 * `writeInstallSettings`), and the host's stores.
 */
const readyFor = async (ref: WorkspaceRef): Promise<void> => {
  await writeInstallSettings(ref);
  await fillFromFolder(ref.path);
};

/** Workspace `ref`'s folder filled from ({@link readyFor}), once its lockfiles stand still for {@link SETTLE_MS}. */
const fillSoon = (ref: WorkspaceRef, one: Watched): void => {
  if (one.fill) {
    runFork(Fiber.interrupt(one.fill));
  }
  one.fill = runFork(
    Effect.sleep(SETTLE_MS).pipe(
      Effect.andThen(fromPromise(() => readyFor(ref))),
      Effect.catchTag("Rejected", (error) =>
        Effect.sync(() =>
          console.warn(
            `[stores] ${ref.id}: its install settings and the host's stores were not brought in step with ${ref.path}: ${error.message}`
          )
        )
      )
    )
  );
};

/**
 * Watches workspace `ref`'s lockfiles ({@link FILLED_LOCKFILES}) and fills
 * from what it holds now; nothing when it is watched already, is not a
 * clone or place on Linux, or its folder is not there.
 */
export const watchLockfiles = (ref: WorkspaceRef): void => {
  const kind = workspaceIdKindOf(ref.id);
  if (
    process.platform !== "linux" ||
    watched.has(ref.id) ||
    !(kind === "clone" || kind === "place") ||
    overlaySync(ref.id)
  ) {
    return;
  }
  let watcher: FSWatcher;
  try {
    watcher = watch(ref.path, (_event, name) => {
      const one = watched.get(ref.id);
      if (one && name && FILLED_LOCKFILES.includes(basename(name))) {
        fillSoon(ref, one);
      }
    });
  } catch {
    // Its folder is not there: nothing of it installs.
    return;
  }
  watcher.unref();
  const one: Watched = { watcher };
  watcher.on("error", () => unwatchLockfiles(ref.id));
  watched.set(ref.id, one);
  fillSoon(ref, one);
};

/** Workspace `id`'s lockfiles watched no more, its fill let go. */
export const unwatchLockfiles = (id: string): void => {
  const one = watched.get(id);
  if (!one) {
    return;
  }
  watched.delete(id);
  one.watcher.close();
  if (one.fill) {
    runFork(Fiber.interrupt(one.fill));
  }
};

/** Every workspace on this machine watched ({@link watchLockfiles}), as the agent starts. */
export const watchEveryWorkspace = async (): Promise<void> => {
  const { refs } = await workspaceRecords();
  for (const ref of refs) {
    watchLockfiles(ref);
  }
};
