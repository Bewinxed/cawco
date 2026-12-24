/** A machine artifact's row: one a machine serves (a port), never a page or a folder preview the hub serves itself. */
import type { MachineSource } from "@cawco/core/preview/upstream";
import { designOf, designPages } from "@cawco/core/stage";
import type { ArtifactRow } from "./db/artifacts";

export type MachineRow = ArtifactRow & {
  machineId: string;
  source: MachineSource;
};

/** Whether a machine serves artifact `row` ({@link MachineRow}). */
export const servedByMachine = (row: ArtifactRow): row is MachineRow =>
  row.machineId !== null && "port" in row.source;

/** A folder preview's row: its files kept and served by the hub (artifacts/preview-folder.ts). */
export type FolderRow = ArtifactRow & {
  source: Extract<ArtifactRow["source"], { dir: string }>;
};

/** Whether artifact `row` is a folder preview ({@link FolderRow}). */
export const isFolderRow = (row: ArtifactRow): row is FolderRow =>
  "dir" in row.source;

/**
 * Whether each load of artifact `row` stands on an origin of its own
 * (db/previews.ts `loadOrigin`), asked for by the frame that loads it: a
 * page and a folder preview. No frame loads one where its row is told to be.
 */
export const loadsAlone = (row: ArtifactRow): boolean =>
  row.kind === "page" || isFolderRow(row);

/**
 * Whether artifact `row` is served on an origin of its own (schema.ts
 * `artifacts.origin`): a machine's preview, relayed to its machine, or a
 * folder preview, its files served by the hub's preview server.
 */
export const hasOwnOrigin = (row: ArtifactRow): boolean =>
  servedByMachine(row) || isFolderRow(row);

/**
 * Where artifact `row` opens in a browser of its own, a path on the origin
 * that serves it: a page or a canvas at its own place there, a design
 * folder at its first page (core stage.ts `designPages`: its graph's shell
 * shows a page only when a graph reaches it), a machine's component or
 * preview at the page its agent named, else its root. A session's
 * `artifact_browse` opens it here, and a person's tab found here goes to
 * the artifact's own tab (preview-server/serve.ts `sentRound`).
 */
export const ownPlace = (row: ArtifactRow): string => {
  if (row.kind === "page" || row.kind === "canvas") {
    return `/__cawco/${row.kind}/${row.id}/`;
  }
  const design = designOf(row);
  if (design) {
    return designPages(design).path;
  }
  return ("path" in row.source ? row.source.path : undefined) ?? "/";
};
