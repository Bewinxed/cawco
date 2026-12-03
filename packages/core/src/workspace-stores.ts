/**
 * The host's package stores a workspace reaches, as its record says them
 * (paths/workspace.ts `workspaceStoresFile`): written by the agent when the
 * workspace's view mounts them (Linux, agent host-stores.ts) or its clones of
 * them are made (macOS), read by its policy (workspace-policy.ts, each
 * store's `at` read back), its boundary (agent boundary/plan.ts, each mount
 * written through) and its commands' environment (agent boundary-env.ts).
 *
 * - Linux: each store is reached at the host's own path, where the
 *   workspace's view mounts a kernel overlay over it: the host's store its
 *   read-only lower layer, a private upper of the workspace's own that holds
 *   whatever the workspace adds or changes, deleted with the workspace. Each
 *   tool links to what the host holds and fetches what it lacks into the
 *   upper.
 * - macOS: Seatbelt makes no mounts, so each store is an APFS clone of the
 *   host's in the workspace's scratch dir, made as the workspace's boundary
 *   first starts, sharing its blocks with the host's until written.
 */

import { readFileSync } from "node:fs";
import { z } from "zod";
import { workspaceStoresFile } from "./paths/workspace";
import { readRecord } from "./state-file";

/**
 * The tools whose stores a workspace reaches, by the name its record and
 * its words give each. `cache` is the host's cache home (`XDG_CACHE_HOME`),
 * where Grype's database, Hugging Face's models and Playwright's browsers
 * are; `gradle` is Gradle's dependency cache, which Gradle reads in place as
 * its read-only cache and never writes.
 */
const StoreNameSchema = z.enum([
  "cache",
  "bun",
  "uv",
  "npm",
  "pnpm",
  "yarn",
  "go",
  "cargo",
  "maven",
  "gradle",
]);
export type StoreName = z.infer<typeof StoreNameSchema>;

/** One store a workspace reaches. */
const WorkspaceStoreSchema = z.object({
  /** Where the workspace reaches it: the host's own path on Linux, its clone on macOS. */
  at: z.string(),
  /** Where the host keeps it. */
  host: z.string(),
  name: StoreNameSchema,
});
export type WorkspaceStore = z.infer<typeof WorkspaceStoreSchema>;

/** One overlay of a Linux workspace's view over a host store, with its private dirs. */
const StoreMountSchema = z.object({
  /** The host's store it lies over, at its own path: the outermost of the stores it holds. */
  at: z.string(),
  upper: z.string(),
  work: z.string(),
});
export type StoreMount = z.infer<typeof StoreMountSchema>;

/** A workspace's record of the stores it reaches. */
const WorkspaceStoresSchema = z.object({
  /** When the view mounted them, or the clones were made (epoch ms). */
  made: z.number(),
  /** Linux: each overlay its view mounts; none on macOS. */
  mounts: z.array(StoreMountSchema),
  stores: z.array(WorkspaceStoreSchema),
});
export type WorkspaceStores = z.infer<typeof WorkspaceStoresSchema>;

/** Workspace `id`'s stores as its record says them; none when it has no record that reads. */
export const readWorkspaceStores = (
  id: string
): Promise<WorkspaceStores | undefined> =>
  readRecord(workspaceStoresFile(id), WorkspaceStoresSchema).catch(
    () => undefined
  );

/** {@link readWorkspaceStores}, read synchronously, for an environment written in one step. */
export const workspaceStoresSync = (
  id: string
): WorkspaceStores | undefined => {
  try {
    return WorkspaceStoresSchema.parse(
      JSON.parse(readFileSync(workspaceStoresFile(id), "utf8"))
    );
  } catch {
    // No record, or one cut short: no store on record.
  }
};
