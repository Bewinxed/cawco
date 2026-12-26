/**
 * A design graph's build as the daemon keeps it (core stage-build.ts), in
 * two places. Its files, as its stage wrote them (stage-host host.ts
 * `buildCanvas`), stand in the stage's own `.cawco/stage/builds/<artifact>/`
 * and go with that folder. The project's own code runs there and may write
 * them, so each is read as the tree's own (own-tree.ts), and is a build's
 * only while it holds what the record says ({@link ownFile}).
 *
 * The record ({@link BuildRecord}), what the build is, keyed by content, and
 * what it was built from ({@link BuildReads}) stand in the state folder of
 * the workspace or place it was made in, where nothing of the project's
 * writes. What it was built from outlives a place's stage clone:
 * each file it read, by its place in the folder the session works in, with
 * its content's hash and its stamp, and the stage host that made it.
 *
 * So whether an edit has moved a design is read off that folder alone
 * ({@link readsMoved}), with no clone cut or brought in step for it. A file
 * whose content moved, or that was written while the build ran, makes the
 * build stale; one written again as it was doesn't.
 */

import { createHash } from "node:crypto";
import { lstat, readdir, readFile, rm, stat } from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";
import { makeFolder } from "@cawco/core/folders";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import { workspaceStateDir } from "@cawco/core/paths/workspace";
import { fileStoryRef, storyRefOf } from "@cawco/core/stage";
import {
  type BuiltSizes,
  type BuiltStories,
  type CanvasBuildOutput,
  type PagesBuildOutput,
  type StageBuilt,
  storiesSteady,
} from "@cawco/core/stage-build";
import { writeStateFile } from "@cawco/core/state-file";
import { stageBuildWords } from "@cawco/core/words/stage-build";
import type { WorkspaceRef } from "@cawco/core/workspace/controls";
import { namedAndMore } from "@cawco/providers/names";
import { z } from "zod";
import { delegateTree, readLayer } from "./layer";
import { clearOwn, inItsFolder, NotOwn, readOwn } from "./own-tree";
import type { StoryRead } from "./stage-render";

/** Where artifact `artifact`'s build is made: for the workspace or place `workspace`, at the toolchain root `root` in the tree of `boundary`, which its stage runs in. */
export interface BuildPlace {
  artifact: string;
  boundary: WorkspaceRef;
  root: string;
  workspace: string;
}

/** A build's folder under its toolchain root (host.ts `BUILDS_DIR`), and its files in it. */
const BUILDS = ".cawco/stage/builds";
const OUT = "out";

/** A build's folder as the tree has it that its stage writes: the tree's root on this machine, and the way from there. */
interface BuildFolder {
  /** Whether that is a view's own layer: what goes from there with the view still up, the view may show still. */
  isLayer: boolean;
  path: string;
  root: string;
}

/** Where the build of `place` stands: in its boundary's folder, or, where that is a view of a person's folder, in the view's own layer (layer.ts `delegateTree`), never in that person's. */
const folderOf = async ({
  artifact,
  boundary,
  root,
}: BuildPlace): Promise<BuildFolder | undefined> => {
  const path = join(relative(boundary.path, root), BUILDS, artifact);
  const layer = await readLayer(boundary.id);
  if (layer?.form !== "overlay") {
    return { isLayer: false, path, root: boundary.path };
  }
  const tree = delegateTree(layer, path);
  return tree && { isLayer: true, ...tree };
};

/** The most one file of a build may hold. Our call: past any a design draws, and read whole. */
const FILE_MOST_MB = 64;

/** What the daemon keeps of a build: the build as the hub keeps it, and the folder its files stand in ({@link stampOfOut}). */
interface BuildRecord {
  built: StageBuilt;
  out: string;
}

const RecordSchema = z.object({
  built: z.custom<StageBuilt>(
    (value) =>
      typeof value === "object" &&
      value !== null &&
      "key" in value &&
      "stories" in value
  ),
  out: z.string(),
});

/** What build `key` was built from: its states files (from the toolchain root), the stage host that made it (stage-host build.ts `stageHostKey`), and each file of the project's it read, from the folder the session works in. */
interface BuildReads {
  files: string[];
  hashes: Record<string, string>;
  host: string;
  key: string;
  stamps: Record<string, string>;
}

const ReadsSchema: z.ZodType<BuildReads> = z.object({
  files: z.array(z.string()),
  hashes: z.record(z.string(), z.string()),
  host: z.string(),
  key: z.string(),
  stamps: z.record(z.string(), z.string()),
});

/** Where what artifact `artifact`'s build read is kept, for the workspace or place `workspace` it was made in. */
const readsPath = (workspace: string, artifact: string): string =>
  join(workspaceStateDir(workspace), "design-builds", `${artifact}.json`);

/** What artifact `artifact`'s last build read, made in `workspace`; null where none is kept. */
export async function buildReads(
  workspace: string,
  artifact: string
): Promise<BuildReads | null> {
  try {
    return ReadsSchema.parse(
      JSON.parse(await readFile(readsPath(workspace, artifact), "utf8"))
    );
  } catch {
    return null;
  }
}

/** Each record's writes one after another, by its path: a read's, which adds to the record it finds, never puts an older build back over a new one's. */
const recordWrites = makeKeyedLock<string>();

const recordPath = ({ artifact, workspace }: BuildPlace): string =>
  join(workspaceStateDir(workspace), "design-builds", `${artifact}.built.json`);

/** Which folder the files of the build in `folder` stand in: another once its tree is cut again. Undefined for none. */
const stampOfOut = async (
  folder: BuildFolder | undefined
): Promise<string | undefined> => {
  const found =
    folder &&
    (await inItsFolder(
      folder.root,
      join(folder.path, OUT),
      false,
      (over, entry) => over.stat(entry)
    ).catch(() => undefined));
  return found?.isDirectory() ? `${found.ino}:${found.birthtimeNs}` : undefined;
};

/** The record of the build at `place`; null where none is kept, it doesn't read, or its files went with their tree. */
export async function buildRecord(
  place: BuildPlace
): Promise<BuildRecord | null> {
  try {
    const record = RecordSchema.parse(
      JSON.parse(await readFile(recordPath(place), "utf8"))
    );
    const out = await stampOfOut(await folderOf(place));
    return record.out === out ? record : null;
  } catch {
    return null;
  }
}

/** A stamp no file ever has: the build read it while it was being written, or it is gone. */
const MOVED = "moved";

/**
 * A file's stamp: its inode, size and times; {@link MOVED} for one gone, or
 * changed since `since` (ms since the epoch). Its change time is the one that
 * tells: a copy that keeps times, a checkout or a restore can date a file
 * before the build it came in during, and none can set that one back.
 */
async function stampOf(file: string, since?: number): Promise<string> {
  try {
    const read = await stat(file);
    return since !== undefined && Math.max(read.mtimeMs, read.ctimeMs) >= since
      ? MOVED
      : `${read.ino}:${read.size}:${read.mtimeMs}:${read.ctimeMs}`;
  } catch {
    return MOVED;
  }
}

/** The hash of what `file` holds; none for one that can't be read. */
const contentHash = async (file: string): Promise<string | undefined> => {
  try {
    return createHash("sha256")
      .update(await readFile(file))
      .digest("hex");
  } catch {
    // Gone, or no file: nothing to compare.
  }
};

/**
 * How what a build read (`reads`) stands in `folder`, the one its session
 * works in: null where it stands as it was read, the same states files and
 * every file holding what it held; else how it stands now, in a word that is
 * another once any of it moves again. A file whose stamp moved is read, and
 * one written again as it was keeps its new stamp, so the next ask reads
 * nothing.
 */
export async function readsMoved(
  workspace: string,
  artifact: string,
  folder: string,
  reads: BuildReads,
  files: string[]
): Promise<string | null> {
  const again: Record<string, string> = {};
  const moved = await Promise.all(
    Object.entries(reads.hashes).map(async ([name, held]) => {
      const file = join(folder, name);
      const stamp = await stampOf(file);
      if (stamp === reads.stamps[name] && stamp !== MOVED) {
        return [];
      }
      const now = await contentHash(file);
      if (now === held) {
        again[name] = stamp;
        return [];
      }
      return [`${name} ${now ?? MOVED}`];
    })
  );
  if (Object.keys(again).length > 0) {
    await writeReads(workspace, artifact, {
      ...reads,
      stamps: { ...reads.stamps, ...again },
    });
  }
  const said = moved.flat();
  const same =
    reads.files.length === files.length &&
    reads.files.every((one, at) => one === files[at]);
  return said.length === 0 && same ? null : hashOf(...files, ...said);
}

const writeReads = (
  workspace: string,
  artifact: string,
  reads: BuildReads
): Promise<void> => {
  const path = readsPath(workspace, artifact);
  return recordWrites.run(path, async () => {
    await makeFolder(dirname(path));
    await writeStateFile(path, JSON.stringify(reads));
  });
};

/** A package's file, or one a tool made: no edit of a session's. */
const NOT_EDITED =
  /(?:^|\/)(?:node_modules|\.astro|\.cawco\/stage|\.nuxt|\.svelte-kit)\//u;

/**
 * What build `built` read (`inputs`, absolute, in the tree `tree` its stage
 * served from) kept for `workspace`: each file that stands in `folder`, the
 * one its session works in, as it stands there. `since` is from before the
 * tree was brought in step with the folder, so one written since then may not
 * be what the build read, and is kept as {@link MOVED}; any other is what the
 * tree was made from. The folder's own is what is kept and looked at again:
 * the tree's can differ from it for good (one git is told to skip, one it
 * ignores), and no edit of a session's makes that so.
 */
export async function keepReads(
  { workspace, artifact }: { artifact: string; workspace: string },
  { folder, tree }: { folder: string; tree: string },
  { built, files, host }: { built: StageBuilt; files: string[]; host: string },
  { inputs, since }: { inputs: string[]; since: number }
): Promise<void> {
  const read = await Promise.all(
    inputs.map(async (input) => {
      const name = relative(tree, input);
      if (name.startsWith("..") || NOT_EDITED.test(name)) {
        return [];
      }
      const file = join(folder, name);
      // Stamped before it is read: one written in between has another stamp by the next look.
      const stamp = await stampOf(file, since);
      const hash = await contentHash(file);
      // One the clone alone holds was made there, never edited here.
      return hash === undefined
        ? []
        : [{ hash: stamp === MOVED ? "" : hash, name, stamp }];
    })
  );
  const kept = read.flat();
  await writeReads(workspace, artifact, {
    files,
    hashes: Object.fromEntries(kept.map((one) => [one.name, one.hash])),
    host,
    key: built.key,
    stamps: Object.fromEntries(kept.map((one) => [one.name, one.stamp])),
  });
}

/** A build its design's code kept from being made: of which states files, why, and when it began. */
interface BuildFailure {
  files: string[];
  since: number;
  why: string;
}
const FailureSchema: z.ZodType<BuildFailure> = z.object({
  files: z.array(z.string()),
  since: z.number(),
  why: z.string(),
});

/** Where artifact `artifact`'s last failure in `workspace` is kept, until a build of it is made. */
const failurePath = (workspace: string, artifact: string): string =>
  join(
    workspaceStateDir(workspace),
    "design-builds",
    `${artifact}.failed.json`
  );

/** Keeps `failure`, artifact `artifact`'s in `workspace`. */
export const keepFailure = async (
  workspace: string,
  artifact: string,
  failure: BuildFailure
): Promise<void> => {
  const path = failurePath(workspace, artifact);
  await makeFolder(dirname(path));
  await writeStateFile(path, JSON.stringify(failure));
};

/** Forgets artifact `artifact`'s failure in `workspace`: a build of it was made, or it is gone. */
export const dropFailure = (
  workspace: string,
  artifact: string
): Promise<void> => rm(failurePath(workspace, artifact), { force: true });

/** What tools and git keep in a project: nothing written there mends a design. */
const NOT_WRITTEN = new Set([
  ".astro",
  ".git",
  ".nuxt",
  ".svelte-kit",
  "node_modules",
]);

/** Whether anything under `dir` was written, made, moved or deleted since `since` (ms since the epoch), but in what tools keep there. By each entry's change time, which a copy that keeps a file's own time moves too; a folder's is moved by what comes and goes in it. */
const writtenSince = async (dir: string, since: number): Promise<boolean> => {
  const entries = await readdir(dir, { withFileTypes: true });
  // The project's mock files stand in CawCo's own folder, beside what the stage makes there.
  const own = entries.filter(
    ({ name }) =>
      !(
        NOT_WRITTEN.has(name) ||
        (name === "stage" && basename(dir) === ".cawco")
      )
  );
  const files = own.filter((one) => !one.isDirectory());
  const times = await Promise.all(
    [dir, ...files.map((one) => join(dir, one.name))].map((path) =>
      lstat(path).then(
        (at) => at.ctimeMs,
        () => Number.POSITIVE_INFINITY
      )
    )
  );
  if (times.some((at) => at >= since)) {
    return true;
  }
  for (const one of own) {
    if (one.isDirectory() && (await writtenSince(join(dir, one.name), since))) {
      return true;
    }
  }
  return false;
};

/**
 * Why artifact `artifact`'s last build in `workspace` failed, where a build
 * of `files` would fail so again: nothing was written in `folder`, the one
 * its session works in, since it began. Anything written there may mend it,
 * a file an import found missing among them, so it is not only what the
 * build read that counts. Null where it is to be tried.
 */
export async function failureStands(
  workspace: string,
  artifact: string,
  folder: string,
  files: string[]
): Promise<string | null> {
  let kept: BuildFailure;
  try {
    kept = FailureSchema.parse(
      JSON.parse(await readFile(failurePath(workspace, artifact), "utf8"))
    );
  } catch {
    // None kept, or one that doesn't read: it is tried.
    return null;
  }
  const same =
    kept.files.length === files.length &&
    kept.files.every((one, at) => one === files[at]);
  return same && !(await writtenSince(folder, kept.since).catch(() => true))
    ? kept.why
    : null;
}

/** sha256 of `parts`, hex: the first 16 characters name a key, enough for a build's files. */
const hashOf = (...parts: string[]): string => {
  const hash = createHash("sha256");
  for (const part of parts) {
    hash.update(part);
    hash.update("\n");
  }
  return hash.digest("hex");
};

/** The size of each of `stories` whose key build `before` holds it by: drawn from the same content, it draws at the same size. */
const sizesKept = (
  stories: BuiltStories,
  before: StageBuilt | undefined
): BuiltSizes =>
  Object.fromEntries(
    Object.entries(stories).map(([file, own]) => [
      file,
      Object.fromEntries(
        Object.entries(own).flatMap(([story, key]) => {
          const was =
            before?.stories[file]?.[story] === key
              ? before.sizes?.[file]?.[story]
              : undefined;
          return was ? [[story, was] as const] : [];
        })
      ),
    ])
  );

/** The stories found steady in build `before` whose key it holds still, which are steady among themselves in this one. One found not to be may be now: what it met may have been changed. */
const steadyKept = (
  stories: BuiltStories,
  before: StageBuilt | undefined
): NonNullable<StageBuilt["steady"]> =>
  Object.fromEntries(
    storiesSteady(before?.steady)
      .filter((ref) => {
        const { file = "", story } = storyRefOf(ref);
        const key = stories[file]?.[story];
        return key !== undefined && before?.stories[file]?.[story] === key;
      })
      .map((ref) => [ref, true as const])
  );

/**
 * The build its stage, of host `host`, answered (`output`, written into
 * `folder`'s `out/`), keyed by content and kept: the
 * whole build's key, and each story's (the host, the content of the files
 * every story stands on and of its own), so a story whose code didn't
 * change keeps its key and its Previews stay as they are. The page's own
 * entry names every story's file, so it is in the whole build's key alone.
 */
export async function keepBuild(
  place: BuildPlace,
  host: string,
  output: CanvasBuildOutput,
  ms: number,
  /** The build this one takes the place of: a story whose key didn't move keeps its size, and what is known of it. */
  before: StageBuilt | undefined
): Promise<StageBuilt> {
  const hashed = await hashedFiles(place, output.files);
  const contentOf = (names: string[]): string[] =>
    names.map((name) => `${name} ${hashed[name]?.hash ?? ""}`);
  const ground = hashOf(host, ...contentOf(output.shared));
  const stories: BuiltStories = Object.fromEntries(
    Object.entries(output.stories).map(([file, own]) => [
      file,
      Object.fromEntries(
        Object.entries(own).map(([story, names]) => [
          story,
          hashOf(ground, file, story, ...contentOf(names)).slice(0, 16),
        ])
      ),
    ])
  );
  const built: StageBuilt = {
    at: Date.now(),
    canvas: output.canvas,
    document: output.document,
    files: hashed,
    // The host too: one that says more of a build whose files stand is another build to whoever holds the last.
    key: hashOf(
      host,
      output.document,
      output.canvas.document,
      ...contentOf(output.files)
    ).slice(0, 16),
    ms,
    sizes: sizesKept(stories, before),
    page: output.page,
    sheets: output.sheets,
    steady: steadyKept(stories, before),
    stories,
    widths: output.widths,
  };
  await keepRecord(place, built);
  return built;
}

/** A design folder's build its stage answered (`output`), kept as {@link keepBuild} keeps states files': no story is in it. */
export async function keepPages(
  place: BuildPlace,
  host: string,
  output: PagesBuildOutput,
  ms: number
): Promise<StageBuilt> {
  const hashed = await hashedFiles(place, output.files);
  const built: StageBuilt = {
    at: Date.now(),
    document: "",
    files: hashed,
    key: hashOf(
      host,
      ...Object.values(output.pages),
      ...Object.entries(hashed).map(([name, { hash }]) => `${name} ${hash}`)
    ).slice(0, 16),
    ms,
    pages: output.pages,
    stories: {},
  };
  await keepRecord(place, built);
  return built;
}

/** What file `name` of the build in `folder` holds, read as its tree's own. Throws a NotOwn for one that leads elsewhere or holds too much, and for a name that is none in it. */
const fileIn = async (
  { path, root }: BuildFolder,
  name: string
): Promise<Buffer | undefined> =>
  (await readOwn(root, join(path, OUT, name), FILE_MOST_MB * 1024 * 1024))
    ?.bytes;

const sha256 = (bytes: Buffer): string =>
  createHash("sha256").update(bytes).digest("hex");

/** Each of `files`, which its stage says it wrote, with its content's hash and size. One that can't be read as the build's own keeps the build from being one. */
const hashedFiles = async (
  place: BuildPlace,
  files: string[]
): Promise<StageBuilt["files"]> => {
  const folder = await folderOf(place);
  return Object.fromEntries(
    await Promise.all(
      files.map(async (name) => {
        // It names them from where the project's own code runs.
        if (name.split("/").includes("..")) {
          throw new Error(stageBuildWords.outside(name));
        }
        const bytes = await (folder && fileIn(folder, name))?.catch(
          (error: unknown) => {
            throw error instanceof NotOwn
              ? new Error(
                  error.why === "large"
                    ? stageBuildWords.large(name, FILE_MOST_MB)
                    : stageBuildWords.unread(name, error.reason),
                  { cause: error }
                )
              : error;
          }
        );
        if (!bytes) {
          throw new Error(stageBuildWords.none(name));
        }
        return [name, { hash: sha256(bytes), size: bytes.length }] as const;
      })
    )
  );
};

/** `built` kept as the build at `place`. */
const keepRecord = (place: BuildPlace, built: StageBuilt): Promise<void> => {
  const path = recordPath(place);
  return recordWrites.run(path, async () => {
    const out = await stampOfOut(await folderOf(place));
    if (out === undefined) {
      throw new Error(stageBuildWords.gone);
    }
    await makeFolder(dirname(path));
    await writeStateFile(
      path,
      JSON.stringify({ built, out } satisfies BuildRecord)
    );
  });
};

/** File `name` of the build in `folder`, one of its record's `files`, while it holds what that says; undefined for any other, and for one that was changed since. */
const ownFile = async (
  folder: BuildFolder,
  files: StageBuilt["files"],
  name: string
): Promise<Buffer | undefined> => {
  if (!Object.hasOwn(files, name)) {
    return;
  }
  const bytes = await fileIn(folder, name).catch(() => undefined);
  return bytes && sha256(bytes) === files[name]?.hash ? bytes : undefined;
};

/** Files `names` of the build at `place` whose key is `key`, each base64; none of a build that moved on, nor of a name its record hasn't. One that isn't as it was built is not given, and the build is made anew when it is asked for again. */
export async function builtFiles(
  place: BuildPlace,
  key: string,
  names: string[]
): Promise<Record<string, string>> {
  const record = await buildRecord(place);
  const folder = await folderOf(place);
  if (!folder || record?.built.key !== key) {
    return {};
  }
  const { files } = record.built;
  const read = await Promise.all(
    names
      .filter((name) => Object.hasOwn(files, name))
      .map(async (name) => ({
        bytes: await ownFile(folder, files, name),
        name,
      }))
  );
  const other = read.filter(({ bytes }) => !bytes).map(({ name }) => name);
  if (other.length > 0) {
    console.warn(
      `[stage] ${namedAndMore(other)} of the build of ${place.artifact} is not as it was built, so it is not used and the build is made again`
    );
    await dropRecord(place);
  }
  return Object.fromEntries(
    read.flatMap(({ bytes, name }) =>
      bytes ? [[name, bytes.toString("base64")] as const] : []
    )
  );
}

/** What a page of the build at `place`, whose record's files are `files`, is served by the name `name` under the build's address: undefined for all but what its record names, as it was built. */
export const builtServer = (
  place: BuildPlace,
  files: StageBuilt["files"]
): ((name: string) => Promise<Response | undefined>) => {
  const folder = folderOf(place);
  return async (name) => {
    const at = await folder;
    const bytes = at && (await ownFile(at, files, name));
    return (
      bytes &&
      new Response(bytes, { headers: { "content-type": Bun.file(name).type } })
    );
  };
};

/** A build's folder name, as the stage takes one (host.ts `BUILD_NAME`): an artifact's id, nothing that leaves the builds folder. */
const BUILD_NAME = /^[\w-]{1,64}$/u;

/** What artifact `artifact`'s build read let go, made in `workspace`. */
export async function dropReads(
  workspace: string,
  artifact: string
): Promise<void> {
  if (BUILD_NAME.test(artifact)) {
    await rm(readsPath(workspace, artifact), { force: true });
    await dropFailure(workspace, artifact);
  }
}

const dropRecord = (place: BuildPlace): Promise<void> => {
  const path = recordPath(place);
  return recordWrites.run(path, () => rm(path, { force: true }));
};

/** The build at `place` removed, its record first; whether one stood. In a view its files go with that. */
export async function dropBuild(place: BuildPlace): Promise<boolean> {
  if (!BUILD_NAME.test(place.artifact)) {
    return false;
  }
  const folder = await folderOf(place);
  const stood = (await stampOfOut(folder)) !== undefined;
  await dropRecord(place);
  if (folder && !folder.isLayer) {
    await clearOwn(folder.root, folder.path);
  }
  return stood;
}

/** Build `key`'s record at `place` as `now` has it from what it was, kept: the build as the hub keeps it from now on; null where another build took its place meanwhile. */
const amended = (
  place: BuildPlace,
  key: string,
  now: (built: StageBuilt) => StageBuilt
): Promise<StageBuilt | null> => {
  const path = recordPath(place);
  return recordWrites.run(path, async () => {
    const record = await buildRecord(place);
    if (record?.built.key !== key) {
      return null;
    }
    const built = now(record.built);
    await writeStateFile(
      path,
      JSON.stringify({ ...record, built } satisfies BuildRecord)
    );
    return built;
  });
};

/** Build `key` at `place` with what the read of `stories` (`file:Story`) came to, each one's size, what it threw, or neither ({@link amended}). */
export const keepRead = (
  place: BuildPlace,
  key: string,
  stories: readonly { file: string; read: StoryRead | null; story: string }[]
): Promise<StageBuilt | null> =>
  amended(place, key, (built) => {
    const sizes: BuiltSizes = structuredClone(built.sizes ?? {});
    const unreadable = new Set(built.unreadable);
    const threw = new Map(Object.entries(built.threw ?? {}));
    for (const { file, read, story } of stories) {
      const ref = fileStoryRef(file, story);
      unreadable.delete(ref);
      threw.delete(ref);
      if (read && "threw" in read) {
        threw.set(ref, read.threw);
      } else if (read) {
        sizes[file] = { ...sizes[file], [story]: read };
      } else {
        unreadable.add(ref);
      }
    }
    return {
      ...built,
      sizes,
      threw: Object.fromEntries(threw),
      unreadable: [...unreadable],
    };
  });

/** Build `key` at `place` with which of its stories were `found` steady ({@link amended}). */
export const keepSteady = (
  place: BuildPlace,
  key: string,
  found: NonNullable<StageBuilt["steady"]>
): Promise<StageBuilt | null> =>
  amended(place, key, (built) => ({
    ...built,
    steady: { ...built.steady, ...found },
  }));

/** Whether build `key` at `place` is still the one kept, asked as often as its asker likes: its record is read again only once it was written. */
export const buildStands = (
  place: BuildPlace,
  key: string
): (() => Promise<boolean>) => {
  let read = Number.NaN;
  let stands = Promise.resolve(false);
  return async () => {
    const written = await stat(recordPath(place)).then(
      ({ mtimeMs }) => mtimeMs,
      () => 0
    );
    if (written !== read) {
      read = written;
      stands = buildRecord(place).then((record) => record?.built.key === key);
    }
    return await stands;
  };
};
