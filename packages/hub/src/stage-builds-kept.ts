/**
 * What the hub keeps of each design graph's build (stage-builds.ts), read
 * by the hub and by its preview server (preview-server/serve.ts
 * `builtById`): files under the artifacts root alone, no state of the hub's.
 */
import {
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { StageBuiltSchema } from "@cawco/core/control-replies";
import { makeFolderSync } from "@cawco/core/folders";
import {
  type BuiltCanvas,
  CANVAS_CONTRACT,
  type StageBuilt,
  storiesSteady,
} from "@cawco/core/stage-build";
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
  built: StageBuiltSchema,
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

/** What a design graph is drawn from: its states files' canvas, or a design folder's pages. */
export type HeldGraph =
  | {
      canvas: BuiltCanvas;
      key: string;
      /** The stories that may follow one another in one document, each as `file:Story`. */
      steady: string[];
    }
  | { pages: Readonly<Record<string, string>> };

/** What build `built` draws a graph from; null for one with nothing this CawCo's canvas draws. */
const graphIn = ({
  canvas,
  key,
  pages,
  steady,
}: StageBuilt): HeldGraph | null => {
  if (pages) {
    return { pages };
  }
  return canvas?.contract === CANVAS_CONTRACT
    ? { canvas, key, steady: storiesSteady(steady) }
    : null;
};

/** The files (from the toolchain root) `graph` draws. */
const drawnBy = (graph: HeldGraph | null): string[] => {
  if (!graph) {
    return [];
  }
  return Object.keys("pages" in graph ? graph.pages : graph.canvas.plans);
};

/** What design `id`'s graph is drawn from, for a canvas of `files` (from the toolchain root); null where the build the hub keeps has none this CawCo draws, or lacks one of them. */
export const graphHeld = (
  id: string,
  files: readonly string[]
): HeldGraph | null => {
  const built = heldBuild(id)?.built;
  const graph = built ? graphIn(built) : null;
  const drawn = drawnBy(graph);
  return files.length > 0 && files.every((file) => drawn.includes(file))
    ? graph
    : null;
};

/** What each build's record said of its graph, while the record stands as it was read: asked with every frame of a panel, where the whole record is read as its page is served. */
const graphs = new Map<
  string,
  { files: ReadonlySet<string>; key: string; stamp: string }
>();

/** The key of the build that draws design `id`'s graph of states files `files`, as {@link graphHeld} finds it; null where none does. */
export function graphKeyOf(
  id: string,
  files: readonly string[]
): string | null {
  const kept = statSync(heldPath(id), { throwIfNoEntry: false });
  if (!kept) {
    graphs.delete(id);
    return null;
  }
  const stamp = `${kept.ino}:${kept.size}:${kept.mtimeMs}`;
  let read = graphs.get(id);
  if (read?.stamp !== stamp) {
    const built = heldBuild(id)?.built;
    read = {
      stamp,
      key: built?.key ?? "",
      files: new Set(drawnBy(built ? graphIn(built) : null)),
    };
    graphs.set(id, read);
  }
  const { files: drawn, key } = read;
  return files.length > 0 && files.every((file) => drawn.has(file))
    ? key
    : null;
}

/** Where each design with an edit still to be built is kept, an empty file each, named by its artifact. */
const EDITS = join(BUILDS, "edits");

/** The designs with an edit found under an open view and not built yet (stage-builds.ts `edits`), as the hub that found them left them. */
export function editsKept(): string[] {
  makeFolderSync(EDITS);
  return readdirSync(EDITS);
}

/** Whether design `id` has an edit still to be built, kept so a hub started again asks for it. */
export function keepEdit(id: string, stands: boolean): void {
  if (stands) {
    writeFileSync(join(EDITS, id), "");
  } else {
    rmSync(join(EDITS, id), { force: true });
  }
}

/** Where each design no build is asked of any more is kept, a file each, by its artifact. */
const UNBUILDABLE = join(BUILDS, "unbuildable");
const unbuildablePath = (id: string): string => join(UNBUILDABLE, `${id}.json`);

/** Why no build of a design is asked any more: its code or its version, in the words its view says it by. */
interface Unbuildable {
  why: string;
}

/** One kept before 2026-12-27 says no `at`, so it doesn't read and the design is built once more: many were given up for faults of CawCo's own, its pages gone before a project's plugins read them, a plugin of the project's that looked for its app in a design. */
const UnbuildableSchema: z.ZodType<Unbuildable> = z.object({
  at: z.number(),
  why: z.string(),
});

/** Why no build of design `id` is asked any more (design-backfill.ts); null for one never found so. */
export function unbuildable(id: string): Unbuildable | null {
  try {
    return UnbuildableSchema.parse(
      JSON.parse(readFileSync(unbuildablePath(id), "utf8"))
    );
  } catch {
    return null;
  }
}

/** Why no build of design `id` is asked any more kept, or (null) let go: it has been built since, or is gone. */
export function keepUnbuildable(id: string, said: Unbuildable | null): void {
  if (said === null) {
    rmSync(unbuildablePath(id), { force: true });
    return;
  }
  makeFolderSync(UNBUILDABLE);
  writeFileSync(
    `${unbuildablePath(id)}.part`,
    JSON.stringify({ ...said, at: Date.now() })
  );
  renameSync(`${unbuildablePath(id)}.part`, unbuildablePath(id));
}
