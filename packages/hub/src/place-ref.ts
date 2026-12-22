/** The place id of a folder on a machine (core workspace-id.ts `place`), which every stage run from that folder shares. */
import { createHash } from "node:crypto";
import type { WorkspaceRef } from "@cawco/core/workspace/controls";
import { placeIdOf } from "@cawco/core/workspace-id";

/**
 * The place over folder `path` (absolute) on machine `machineId`: its id a
 * hash of the two, so every session staging from that folder shares one
 * stage clone.
 */
export const placeRefOf = (machineId: string, path: string): WorkspaceRef => ({
  id: placeIdOf(
    createHash("sha256").update(`${machineId}\0${path}`).digest("hex")
  ),
  path,
});
