/**
 * What the hub keeps of each design graph's build (stage-builds.ts), read
 * by the hub and by its preview server (preview-server/serve.ts
 * `builtById`): files under the artifacts root alone, no state of the hub's.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { StageBuilt } from "@cawco/core/stage-build";
import { z } from "zod";
import { ARTIFACTS_ROOT } from "./config";

/** Where the hub keeps its builds. */
export const BUILDS = join(ARTIFACTS_ROOT, "stage-builds");
export const BLOBS = join(BUILDS, "blobs");

/** What the hub keeps of an artifact's build: the build, and each file name of it and of the build before it, by its content's hash. */
export interface HeldBuild {
  built: StageBuilt;
  /** Each file's content hash by its name: this build's, and the one before it's, whose open frames may still load a chunk of it. */
  names: Record<string, string>;
}

const HeldBuildSchema: z.ZodType<HeldBuild> = z.object({
  built: z.object({
    at: z.number(),
    document: z.string(),
    files: z.record(
      z.string(),
      z.object({ hash: z.string(), size: z.number() })
    ),
    key: z.string(),
    ms: z.number(),
    stories: z.record(z.string(), z.record(z.string(), z.string())),
  }),
  names: z.record(z.string(), z.string()),
});

/** Where artifact `id`'s build is kept. */
export const heldPath = (id: string): string => join(BUILDS, `${id}.json`);

/** Where a file of content hash `hash` is kept. */
export const builtBlob = (hash: string): string => join(BLOBS, hash);

/** Artifact `id`'s build as the hub keeps it; null where it keeps none. Read by the preview server too. */
export function heldBuild(id: string): HeldBuild | null {
  try {
    return HeldBuildSchema.parse(
      JSON.parse(readFileSync(heldPath(id), "utf8"))
    );
  } catch {
    return null;
  }
}
