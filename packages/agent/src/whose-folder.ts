/** Whose a folder is by this machine's own records, for a refusal that finds one in its way (core words/found-folder.ts). */

import { readdir } from "node:fs/promises";
import { unlessGone } from "@cawco/core/absent";
import { createRecordOf } from "@cawco/core/object-pool";
import { workspacesDir } from "@cawco/core/paths/workspace";
import { type FolderOwner, foundWords } from "@cawco/core/words/found-folder";
import type { WorkspaceRef } from "@cawco/core/workspace/controls";
import { workspaceIdKindOf } from "@cawco/core/workspace-id";
import { hubLiveNow } from "./boundary/holding";
import { runsIn } from "./boundary/watch";
import { clonePath, ownFolderSync } from "./layer";
import { foldersAt } from "./own-folder-records";
import { errorText } from "./session-log";
import { workspaceRefs } from "./workspace-records";

/**
 * The other workspace that has its own clone or copy at `ref`'s path. Each
 * that is cut there by its id must have a record that reads: one that
 * doesn't may be the one, and {@link workspaceRefs} leaves it out, so it is
 * thrown, and what asked stops.
 */
export const otherAt = async ({
  id,
  path,
}: WorkspaceRef): Promise<WorkspaceRef | undefined> => {
  const ids = await readdir(workspacesDir()).catch(unlessGone<string[]>([]));
  for (const one of ids) {
    if (one !== id && clonePath(one, path)) {
      await createRecordOf(one).catch((error: unknown) => {
        throw new Error(foundWords.ownerUnread(path, errorText(error)), {
          cause: error,
        });
      });
    }
  }
  return (await workspaceRefs()).find(
    (one) =>
      one.id !== id &&
      one.path === path &&
      workspaceIdKindOf(one.id) === "clone" &&
      ownFolderSync(one.id, path)
  );
};

/** Whose the folder at `ref`'s path is, when it is not that workspace's; undefined when no record here names it. */
export const ownerAt = async (
  ref: WorkspaceRef
): Promise<FolderOwner | undefined> => {
  const other = await otherAt(ref);
  if (other) {
    const isAtWork =
      hubLiveNow()?.has(other.id) || (await runsIn(other)) !== undefined;
    return { id: other.id, isAtWork, kind: "workspace" };
  }
  if ((await foldersAt(ref.path)).length > 0) {
    return { kind: "session" };
  }
  return (await workspaceRefs()).some(
    (one) => one.path === ref.path && workspaceIdKindOf(one.id) === "place"
  )
    ? { kind: "place" }
    : undefined;
};
