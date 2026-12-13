/** biome-ignore-all lint/style/useFilenamingConvention: the spec fixes this public module name. */
import type { HarnessKind } from "@cawco/core/harness/kinds";
import { modelRun } from "@cawco/core/model-names";
import { z } from "zod";
import { HarnessKindSchema, ModelUseSchema } from "#lib/cawco/stored-shapes.js";
import { readJson, writeJson } from "#lib/platform/storage.js";
import { MODEL_STORAGE_PREFIX, models } from "../models.svelte";
import {
  deriveModelEntries,
  type ModelEntry,
  type ModelUse,
} from "./model-entries";

const KEY = `${MODEL_STORAGE_PREFIX}:use`;
const history = $state(
  readJson(KEY, z.partialRecord(HarnessKindSchema, ModelUseSchema), {})
);

export function recordModelUse(harness: HarnessKind, id: string): void {
  const now = new Date().toISOString();
  history[harness] ??= { lastUsedAt: {} };
  const use = history[harness];
  use.lastSpawnAt = now;
  if (id) {
    use.lastUsedAt[id] = now;
  }
  writeJson(KEY, history);
}

function lastSpawnAt(harness: HarnessKind): string | undefined {
  return history[harness]?.lastSpawnAt;
}

function lastUsedAt(harness: HarnessKind, id: string): string | undefined {
  return history[harness]?.lastUsedAt[id];
}

/**
 * What a model picker lists for `harness`: every model the hub knows it
 * runs (models `forHarness`, no machine bound), as entries with their use,
 * and `use` to group them by. The New Session form sizes its effort and a
 * continuation by the same entries its picker draws.
 */
export function listedModels(
  harness: HarnessKind,
  /** Ids typed in that it lists beside them, whose use counts too. */
  typed: readonly string[] = []
): {
  entries: ModelEntry[];
  use: ModelUse;
} {
  const rows = models.forHarness(harness);
  const use: ModelUse = {
    lastSpawnAt: lastSpawnAt(harness),
    lastUsedAt: Object.fromEntries(
      [...rows.map(modelRun), ...typed].flatMap((id) => {
        const used = lastUsedAt(harness, id);
        return used ? [[id, used]] : [];
      })
    ),
  };
  return { entries: deriveModelEntries(rows, use), use };
}

/** The row a pick of `model` names; with none, the harness's default. */
export const pickedModel = (
  harness: HarnessKind,
  model: string
): ModelEntry | undefined =>
  listedModels(harness).entries.find((row) =>
    model ? row.id === model : row.isDefault
  );
