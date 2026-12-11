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
 *
 * A store read in place on either OS (Gradle's read-only cache, mise's
 * installs, a version manager whose own files name its root) is reached at
 * the host's path and never written.
 */

import { readFileSync } from "node:fs";
import { z } from "zod";
import { workspaceStoresFile } from "./paths/workspace";
import { readRecord } from "./state-file";

/**
 * The package tools whose stores a workspace reaches, by the name its record
 * and its words give each. `cache` is the host's cache home
 * (`XDG_CACHE_HOME`), where Grype's database, Hugging Face's models and
 * Playwright's browsers are; `gradle` is Gradle's dependency cache, which
 * Gradle reads in place as its read-only cache and never writes; `uv-python`
 * is where uv installs the Pythons it manages (`uv python dir`).
 */
const PACKAGE_STORE_NAMES = [
  "cache",
  "bun",
  "uv",
  "uv-python",
  "npm",
  "pnpm",
  "yarn",
  "go",
  "cargo",
  "maven",
  "gradle",
] as const;
export type PackageStoreName = (typeof PACKAGE_STORE_NAMES)[number];

/**
 * The version managers whose roots a workspace reaches, so a command inside
 * resolves a managed tool to the version the person's own shell resolves,
 * and installs a version the host lacks into the workspace's own store
 * (agent version-managers.ts). `mise-dotnet` is the shared root mise
 * installs every .NET SDK into; `goroot` is a Go toolchain kept under the
 * home dir, read in place.
 */
const VERSION_MANAGER_NAMES = [
  "mise",
  "mise-dotnet",
  "proto",
  "aqua",
  "asdf",
  "pyenv",
  "rbenv",
  "nodenv",
  "goenv",
  "jenv",
  "sdkman",
  "volta",
  "rustup",
  "conda",
  "micromamba",
  "pixi",
  "rye",
  "homebrew",
  "ghcup",
  "goroot",
] as const;
export type VersionManagerName = (typeof VERSION_MANAGER_NAMES)[number];

const StoreNameSchema = z.enum([
  ...PACKAGE_STORE_NAMES,
  ...VERSION_MANAGER_NAMES,
]);
export type StoreName = z.infer<typeof StoreNameSchema>;

/** Whether store `name` is a version manager's root ({@link VERSION_MANAGER_NAMES}). */
export const isVersionManager = (name: StoreName): name is VersionManagerName =>
  (VERSION_MANAGER_NAMES as readonly string[]).includes(name);

/** A store the host has, and whether a workspace writes it through an overlay or clone, or only reads it in place. */
export interface HostStore {
  readonly host: string;
  readonly name: StoreName;
  /** Read in place, never written (Gradle's read-only dependency cache, mise's installs): no overlay, no clone. */
  readonly readOnly: boolean;
}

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
