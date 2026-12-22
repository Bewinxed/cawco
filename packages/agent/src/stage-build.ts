/**
 * A design graph's build as the daemon keeps it (core stage-build.ts): what
 * its stage wrote (stage-host host.ts `buildCanvas`) read back and keyed by
 * content, and what the build read, each file's stamp as it stood once the
 * build was done, and the stage host that made it. A look at a build
 * compares those with the files and the host as they stand now: a file that
 * moved, or that was written while the build ran, or another host (its
 * canvas draws in every build it makes), makes the build stale, and the
 * next build makes it anew. Kept beside the
 * build in the stage's own `.cawco/stage/builds/<artifact>/`, so a look needs
 * no running stage and outlives the daemon.
 */

import { createHash } from "node:crypto";
import { readFile, rm, stat, writeFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import { fileStoryRef } from "@cawco/core/stage";
import type {
  BuiltSize,
  BuiltSizes,
  BuiltStories,
  CanvasBuildOutput,
  StageBuilt,
} from "@cawco/core/stage-build";
import { z } from "zod";

/** A build's folder under its toolchain root (host.ts `BUILDS_DIR`). */
export const buildFolderOf = (root: string, artifact: string): string =>
  join(root, ".cawco/stage/builds", artifact);

/** What the daemon keeps of a build: the build as the hub keeps it, the states files it was built from, the stage host that made it (stage-host build.ts `stageHostKey`; none in a record kept before it was written), and each file it read with its stamp. */
interface BuildRecord {
  built: StageBuilt;
  files: string[];
  host?: string | undefined;
  stamps: Record<string, string>;
}

const RecordSchema = z.object({
  built: z.custom<StageBuilt>(
    (value) =>
      typeof value === "object" &&
      value !== null &&
      "key" in value &&
      "stories" in value
  ),
  files: z.array(z.string()),
  host: z.string().optional(),
  stamps: z.record(z.string(), z.string()),
});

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

/** A file's stamp: its inode, size and modification time; {@link MOVED} for one gone, or changed since `since` (ms since the epoch). */
async function stampOf(file: string, since?: number): Promise<string> {
  try {
    const read = await stat(file);
    return since !== undefined && read.mtimeMs >= since
      ? MOVED
      : `${read.ino}:${read.size}:${read.mtimeMs}`;
  } catch {
    return MOVED;
  }
}

/** Whether record `record` still stands for states files `files` on stage host `host`: the same files and host, and every file it read as it was. */
export async function recordStands(
  record: BuildRecord,
  files: string[],
  host: string
): Promise<boolean> {
  if (
    record.host !== host ||
    record.files.length !== files.length ||
    record.files.some((one, at) => one !== files[at])
  ) {
    return false;
  }
  const now = await Promise.all(
    Object.entries(record.stamps).map(
      async ([file, was]) => was !== MOVED && (await stampOf(file)) === was
    )
  );
  return now.every(Boolean);
}

/** The import map a page carries (Vite's `chunkImportMap`): each chunk's name by its own, which a story's key leaves out ({@link keepBuild}). */
const IMPORT_MAP = /<script type="importmap"[^>]*>[\s\S]*?<\/script>/u;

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

/**
 * The build its stage, of host `host`, answered (`output`, written into
 * `folder`'s `out/` since `startedAt`), keyed by content and kept with what it read: the
 * whole build's key, and each story's (the page's but its import map, the
 * entry's files' and its own files' content), so a story whose code didn't
 * change keeps its key and its Previews stay as they are.
 */
export async function keepBuild(
  root: string,
  artifact: string,
  files: string[],
  host: string,
  output: CanvasBuildOutput,
  startedAt: number,
  ms: number,
  /** The build this one takes the place of: a story whose key didn't move keeps its size. */
  before: StageBuilt | undefined
): Promise<StageBuilt> {
  const out = join(buildFolderOf(root, artifact), "out");
  const hashed = Object.fromEntries(
    await Promise.all(
      output.files.map(async (name) => {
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
  const contentOf = (names: string[]): string[] =>
    names.map((name) => `${name} ${hashed[name]?.hash ?? ""}`);
  // The page less its import map, which names every chunk of the build: a story's key moves with its own chunks' content, never another's.
  const page = hashOf(
    output.document.replace(IMPORT_MAP, ""),
    ...contentOf(output.entry)
  );
  const stories: BuiltStories = Object.fromEntries(
    Object.entries(output.stories).map(([file, own]) => [
      file,
      Object.fromEntries(
        Object.entries(own).map(([story, names]) => [
          story,
          hashOf(page, file, story, ...contentOf(names)).slice(0, 16),
        ])
      ),
    ])
  );
  const built: StageBuilt = {
    at: Date.now(),
    document: output.document,
    files: hashed,
    key: hashOf(page, ...contentOf(output.files)).slice(0, 16),
    ms,
    sizes: sizesKept(stories, before),
    stories,
    widths: output.widths,
  };
  const stamps = Object.fromEntries(
    await Promise.all(
      output.inputs.map(
        async (file) => [file, await stampOf(file, startedAt)] as const
      )
    )
  );
  const path = recordPath(root, artifact);
  await recordWrites.run(path, () =>
    writeFile(
      path,
      JSON.stringify({ built, files, host, stamps } satisfies BuildRecord)
    )
  );
  return built;
}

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

/** Build `key` of `artifact`'s record given what the read of `stories` (`file:Story`) came to, each one's size or none: the build as the hub keeps it from now on; null where another build took its place while they were read. */
export const keepRead = (
  root: string,
  artifact: string,
  key: string,
  stories: readonly { file: string; size: BuiltSize | null; story: string }[]
): Promise<StageBuilt | null> => {
  const path = recordPath(root, artifact);
  return recordWrites.run(path, async () => {
    const record = await buildRecord(root, artifact);
    if (record?.built.key !== key) {
      return null;
    }
    const sizes: BuiltSizes = structuredClone(record.built.sizes ?? {});
    const unsized = new Set(record.built.unsized);
    for (const { file, size, story } of stories) {
      if (size) {
        sizes[file] = { ...sizes[file], [story]: size };
      } else {
        unsized.add(fileStoryRef(file, story));
      }
    }
    const built: StageBuilt = { ...record.built, sizes, unsized: [...unsized] };
    await writeFile(
      path,
      JSON.stringify({ ...record, built } satisfies BuildRecord)
    );
    return built;
  });
};
