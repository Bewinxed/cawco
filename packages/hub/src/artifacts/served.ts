/**
 * Where an artifact's source is served, read off its row: a workspace
 * preview's server ({@link servedOf}) and a component sheet's place on its
 * workspace's stage ({@link sheetOf}). Both are served live from what
 * their workspace or place runs: a sheet from its stage with Vite's HMR
 * (the owner's pick on 2026-11-22, "Full hot reload"), a served preview
 * from the one server its author runs, its edits reaching the open page
 * through that server's own reload (the owner's pick on 2026-11-22, "The
 * agent's live app"). A folder preview's files are the hub's own,
 * written over in place by each update (preview-folder.ts).
 */

import { join } from "node:path";
import type { PreviewSource } from "@cawco/core/preview/protocol";
import { type CanvasSpec, canvasOf } from "@cawco/core/stage";
import type { ArtifactRow } from "../db/artifacts";
import type { StageRef } from "../machine-stages";
import { graphKeyOf } from "../stage-builds-kept";

/**
 * A served preview's server (core `ServeSpec`) as its source names it:
 * the workspace or place it runs in and its port, the one stage the
 * person and its author are both served (agent stage.ts `ensureServed`);
 * null for any other source.
 */
export const serverOf = (
  source: PreviewSource
): { port: number; workspace: string } | null =>
  "port" in source && source.serve && source.workspace && !source.stage
    ? { port: source.port, workspace: source.workspace }
    : null;

/** A workspace preview's server ({@link serverOf}); null for any other artifact. */
export const servedOf = (
  row: Pick<ArtifactRow, "kind" | "source">
): { port: number; workspace: string } | null =>
  row.kind === "preview" ? serverOf(row.source) : null;

/** A sheet's place on its workspace's stage (core `PreviewSource`); null for any other artifact. */
export const sheetOf = (
  row: ArtifactRow
): {
  dir: string;
  file: string;
  /** Every states file of the canvas, from the clone's root: a section each. */
  files: string[];
  spec: CanvasSpec;
  workspace: string;
} | null => {
  if (!(
    row.kind === "component" &&
    "port" in row.source &&
    row.source.stage &&
    row.source.workspace
  )) {
    return null;
  }
  const { stage } = row.source;
  const { files, spec } = canvasOf(row.source.path ?? "");
  return {
    ...stage,
    files: (files.length > 0 ? files : [stage.file]).map((one) =>
      join(stage.dir, one)
    ),
    spec,
    workspace: row.source.workspace,
  };
};

/** The stage that serves artifact `row`: a sheet's, by its toolchain root, or a served preview's server, by its port; null for any other. */
export const stageRefOf = (row: ArtifactRow): StageRef | null => {
  const sheet = sheetOf(row);
  return sheet ? { workspace: sheet.workspace, dir: sheet.dir } : servedOf(row);
};

/** The key of the build the hub draws design graph `row` from (stage-builds-kept.ts), its stage and machine left as they are; null for one only its stage draws, and for any other kind. */
export const graphBuildOf = (
  row: Pick<ArtifactRow, "id" | "kind" | "source">
): string | null =>
  row.kind === "component" && "port" in row.source
    ? graphKeyOf(row.id, canvasOf(row.source.path ?? "").files)
    : null;
