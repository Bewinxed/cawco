/**
 * A design graph's draws, once kept in its doc's `meta.drawn`, moved out
 * to the store beside it (db artifact-draws.ts) and the key deleted, as the
 * hub's own write: each new draw set the whole record again, and a value
 * set in a Yjs doc stays in its update log until the log is compacted, so
 * 72653e85's 291 updates held 214 MB for 2.4 MB of doc (2026-12-10). Run
 * on every doc the hub loads (docs.ts `load`) and on each log its store
 * compacts (stored-logs.ts), so the key is gone from every doc read again.
 */
import type { DrawnKept } from "@cawco/core/stage";
import {
  PageErrorSchema,
  RenderedBySchema,
  SectionRenderSchema,
} from "@cawco/core/stored-shapes";
import type { Doc } from "yjs";
import { z } from "zod";
import type { ArtifactDraws } from "../db/artifact-draws";

/** The key the draws were kept under in the doc's `meta`. */
const DRAWN = "drawn";

const DrawnKeptSchema = z.object({
  at: z.string(),
  by: RenderedBySchema,
  errors: z.array(PageErrorSchema),
  section: SectionRenderSchema,
});

/** Each states file's draw `value` held that reads as one; one that doesn't is a reading the stage makes again. */
const drawsIn = (value: unknown): Record<string, DrawnKept> => {
  if (typeof value !== "object" || value === null) {
    return {};
  }
  const kept: Record<string, DrawnKept> = {};
  for (const [file, draw] of Object.entries(value)) {
    const read = DrawnKeptSchema.safeParse(draw);
    if (read.success) {
      kept[file] = read.data;
    }
  }
  return kept;
};

/**
 * Artifact `id`'s `meta.drawn` moved out of `doc` into `draws`, where it
 * holds none yet (a draw kept there is newer), and deleted from the doc in
 * a transaction made by `origin`. Whether the doc held it.
 */
export const drawsOut = (
  id: string,
  doc: Doc,
  draws: ArtifactDraws,
  origin: unknown
): boolean => {
  const meta = doc.getMap<unknown>("meta");
  if (!meta.has(DRAWN)) {
    return false;
  }
  if (!draws.has(id)) {
    draws.keep(id, drawsIn(meta.get(DRAWN)));
  }
  doc.transact(() => meta.delete(DRAWN), origin);
  return true;
};
