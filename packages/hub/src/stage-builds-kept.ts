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

/** Where a build was made: the artifact's workspace and its states files, which say whose stage built it, so its machine's copy is found again once the artifact is gone. */
export interface BuiltAt {
  files: string[];
  workspace: string;
}

/** What the hub keeps of an artifact's build: the build, each file name of it and of the build before it, by its content's hash, and where it was made. */
export interface HeldBuild {
  /** Where it was made; none on a build kept before the hub recorded it. */
  at?: BuiltAt;
  built: StageBuilt;
  /** Each file's content hash by its name: this build's, and the one before it's, whose open frames may still load a chunk of it. */
  names: Record<string, string>;
}

const BuiltAtSchema: z.ZodType<BuiltAt> = z.object({
  files: z.array(z.string()),
  workspace: z.string(),
});

const HeldBuildSchema: z.ZodType<HeldBuild> = z.object({
  at: BuiltAtSchema.optional(),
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
    sizes: z
      .record(
        z.string(),
        z.record(
          z.string(),
          z.object({
            h: z.number(),
            w: z.number().nullable(),
          })
        )
      )
      .optional(),
    unsized: z.array(z.string()).optional(),
    widths: z
      .record(z.string(), z.record(z.string(), z.number().nullable()))
      .optional(),
  }),
  names: z.record(z.string(), z.string()),
});

/** Where each deleted artifact's machine copy waits to be removed, one record ({@link BuiltAt}) per artifact, until its machine answers. */
export const DROPPING = join(BUILDS, "dropping");

/** Where artifact `id`'s machine copy waits to be removed. */
export const droppingPath = (id: string): string =>
  join(DROPPING, `${id}.json`);

/** The record of artifact `id`'s machine copy waiting to be removed; null where none waits or it doesn't read. */
export function droppingOf(id: string): BuiltAt | null {
  try {
    return BuiltAtSchema.parse(
      JSON.parse(readFileSync(droppingPath(id), "utf8"))
    );
  } catch {
    return null;
  }
}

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
