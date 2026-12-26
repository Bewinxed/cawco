/**
 * A design graph's build as the daemon keeps it (core stage-build.ts), in
 * two places. The build itself, what its stage wrote (stage-host host.ts
 * `buildCanvas`) read back and keyed by content, stands in the stage's own
 * `.cawco/stage/builds/<artifact>/` and goes with that folder. What it was
 * built from ({@link BuildReads}) stands in the state folder of the
 * workspace or place it was made in, and outlives a place's stage clone:
 * each file it read, by its place in the folder the session works in, with
 * its content's hash and its stamp, and the stage host that made it.
 *
 * So whether an edit has moved a design is read off that folder alone
 * ({@link readsMoved}), with no clone cut or brought in step for it. A file
 * whose content moved, or that was written while the build ran, makes the
 * build stale; one written again as it was doesn't.
 */

import { createHash } from "node:crypto";
import {
  lstat,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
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
import { z } from "zod";
import type { StoryRead } from "./stage-render";

/** A build's folder under its toolchain root (host.ts `BUILDS_DIR`). */
export const buildFolderOf = (root: string, artifact: string): string =>
  join(root, ".cawco/stage/builds", artifact);

/** What the daemon keeps beside a build's files: the build as the hub keeps it. */
interface BuildRecord {
  built: StageBuilt;
}

const RecordSchema = z.object({
  built: z.custom<StageBuilt>(
    (value) =>
      typeof value === "object" &&
      value !== null &&
      "key" in value &&
      "stories" in value
  ),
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

const recordPath = (root: string, artifact: string): string =>
  join(buildFolderOf(root, artifact), "record.json");

/** The record of artifact `artifact`'s build at toolchain root `root`; null where none is kept or it doesn't read. */
export async function buildRecord(
  root: string,
  artifact: string
): Promise<BuildRecord | null> {
  try {
    return RecordSchema.parse(
      JSON.parse(await readFile(recordPath(root, artifact), "utf8"))
    );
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
  root: string,
  artifact: string,
  host: string,
  output: CanvasBuildOutput,
  ms: number,
  /** The build this one takes the place of: a story whose key didn't move keeps its size, and what is known of it. */
  before: StageBuilt | undefined
): Promise<StageBuilt> {
  const hashed = await hashedFiles(root, artifact, output.files);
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
  await keepRecord(root, artifact, built);
  return built;
}

/** A design folder's build its stage answered (`output`), kept as {@link keepBuild} keeps states files': no story is in it. */
export async function keepPages(
  root: string,
  artifact: string,
  host: string,
  output: PagesBuildOutput,
  ms: number
): Promise<StageBuilt> {
  const hashed = await hashedFiles(root, artifact, output.files);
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
  await keepRecord(root, artifact, built);
  return built;
}

/** Each of `files` the build of `artifact` wrote, with its content's hash and size. */
const hashedFiles = async (
  root: string,
  artifact: string,
  files: string[]
): Promise<StageBuilt["files"]> => {
  const out = join(buildFolderOf(root, artifact), "out");
  return Object.fromEntries(
    await Promise.all(
      files.map(async (name) => {
        const bytes = await readFile(join(out, name));
        return [
          name,
          {
            hash: createHash("sha256").update(bytes).digest("hex"),
            size: bytes.length,
          },
        ] as const;
      })
    )
  );
};

/** `built` kept beside its files as artifact `artifact`'s build at `root`. */
const keepRecord = (
  root: string,
  artifact: string,
  built: StageBuilt
): Promise<void> => {
  const path = recordPath(root, artifact);
  return recordWrites.run(path, () =>
    writeFile(path, JSON.stringify({ built } satisfies BuildRecord))
  );
};

/** Files `names` of the build at `root` whose key is `key`, each base64; none of a build that moved on, nor of a name outside its output. */
export async function builtFiles(
  root: string,
  artifact: string,
  key: string,
  names: string[]
): Promise<Record<string, string>> {
  const record = await buildRecord(root, artifact);
  if (record?.built.key !== key) {
    return {};
  }
  const out = join(buildFolderOf(root, artifact), "out");
  const read = await Promise.all(
    names.map(async (name) => {
      const file = resolve(out, name);
      const inside = relative(out, file);
      if (
        !record.built.files[name] ||
        inside.startsWith(`..${sep}`) ||
        inside === ".."
      ) {
        return [];
      }
      return [[name, (await readFile(file)).toString("base64")] as const];
    })
  );
  return Object.fromEntries(read.flat());
}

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

/** Artifact `artifact`'s build at toolchain root `root` removed, its record with it; whether one stood. */
export async function dropBuild(
  root: string,
  artifact: string
): Promise<boolean> {
  if (!BUILD_NAME.test(artifact)) {
    return false;
  }
  const folder = buildFolderOf(root, artifact);
  const stood = await stat(folder).then(
    () => true,
    () => false
  );
  await rm(folder, { recursive: true, force: true });
  return stood;
}

/** Build `key` of `artifact`'s record as `now` has it from what it was, kept: the build as the hub keeps it from now on; null where another build took its place meanwhile. */
const amended = (
  root: string,
  artifact: string,
  key: string,
  now: (built: StageBuilt) => StageBuilt
): Promise<StageBuilt | null> => {
  const path = recordPath(root, artifact);
  return recordWrites.run(path, async () => {
    const record = await buildRecord(root, artifact);
    if (record?.built.key !== key) {
      return null;
    }
    const built = now(record.built);
    await writeFile(
      path,
      JSON.stringify({ ...record, built } satisfies BuildRecord)
    );
    return built;
  });
};

/** Build `key` of `artifact` with what the read of `stories` (`file:Story`) came to, each one's size, what it threw, or neither ({@link amended}). */
export const keepRead = (
  root: string,
  artifact: string,
  key: string,
  stories: readonly { file: string; read: StoryRead | null; story: string }[]
): Promise<StageBuilt | null> =>
  amended(root, artifact, key, (built) => {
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

/** Build `key` of `artifact` with which of its stories were `found` steady ({@link amended}). */
export const keepSteady = (
  root: string,
  artifact: string,
  key: string,
  found: NonNullable<StageBuilt["steady"]>
): Promise<StageBuilt | null> =>
  amended(root, artifact, key, (built) => ({
    ...built,
    steady: { ...built.steady, ...found },
  }));

/** Whether build `key` of `artifact` is still the one kept, asked as often as its asker likes: its record is read again only once it was written. */
export const buildStands = (
  root: string,
  artifact: string,
  key: string
): (() => Promise<boolean>) => {
  let read = Number.NaN;
  let stands = Promise.resolve(false);
  return async () => {
    const written = await stat(recordPath(root, artifact)).then(
      ({ mtimeMs }) => mtimeMs,
      () => 0
    );
    if (written !== read) {
      read = written;
      stands = buildRecord(root, artifact).then(
        (record) => record?.built.key === key
      );
    }
    return await stands;
  };
};
