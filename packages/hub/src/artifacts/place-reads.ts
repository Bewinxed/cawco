/**
 * A folder at a place (places.ts), as a create reads it: a design folder's
 * `dir`, each of its directions', a folder preview's. Read as the place's
 * own sessions read it (design-files.ts): inside a clone workspace's
 * boundary, on the host for a session's folder, with the reach of the
 * place's project; on a machine, as the caller reads its own.
 */
import { posix } from "node:path";
import type { InstanceRow } from "@cawco/core/protocol";
import { ElysiaStatus, problem } from "elysia";
import type { Place } from "../places";
import type { ArtifactServiceDeps } from "./deps";
import type { FolderReader } from "./design-files";

/**
 * Folder `dir` at `place` for `caller`: its absolute path on the machine it
 * is on, and the reader that reads it there. A tree's `dir` is from its
 * root or absolute, its workspace brought back first when it retired; a
 * machine's is absolute. Refused in words when the tree is gone or a
 * machine's `dir` is relative.
 */
export const folderAt = async (
  deps: Pick<ArtifactServiceDeps, "placeWhere">,
  caller: InstanceRow,
  place: Place,
  dir: string
) => {
  if (place.kind === "machine") {
    if (!posix.isAbsolute(dir)) {
      return problem(400, {
        code: "place-folder-relative",
        detail: `${dir || "dir"} is no absolute path: a folder on ${place.said} is named by its absolute path there.`,
      });
    }
    const reader: FolderReader = {
      instance: caller,
      machineId: place.machineId,
    };
    return { dir, machineId: place.machineId, reader };
  }
  const where = await deps.placeWhere(place.id);
  if (where instanceof ElysiaStatus) {
    return where;
  }
  const reader: FolderReader = {
    machineId: where.machineId,
    reach: [where.bound ? where.root : null, place.thing.projectId],
  };
  const read: { dir: string; machineId: string; reader: FolderReader } = {
    dir: posix.resolve(where.root.path, dir),
    machineId: where.machineId,
    reader,
  };
  return read;
};
