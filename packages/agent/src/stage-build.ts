/**
 * A design graph's build as the daemon keeps it (core stage-build.ts): what
 * its stage wrote (stage-host host.ts `buildCanvas`) read back and keyed by
 * content, and what the build read, each file's stamp and content's hash as
 * it stood once the build was done, and the stage host that made it. A build
 * is asked against those as they stand now: a file whose content moved, or
 * that was written while the build ran, makes it stale; one written again as
 * it was (its folder cut again) doesn't. Another host makes it anew too, as
 * its agent next works on it, never as a person opens it. Kept beside the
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

/** What the daemon keeps of a build: the build as the hub keeps it, the states files it was built from, the stage host that made it (stage-host build.ts `stageHostKey`; none in a record kept before it was written), and each file it read with its stamp and its content's hash (none in one kept before that was). */
interface BuildRecord {
  built: StageBuilt;
  files: string[];
  hashes?: Record<string, string> | undefined;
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
  hashes: z.record(z.string(), z.string()).optional(),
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

/** The hash of what `file` holds; none for one that can't be read. */
const contentHash = async (file: string): Promise<string | undefined> => {
  try {
    return createHash("sha256")
      .update(await readFile(file))
      .digest("hex");
  } catch {
    return;
  }
};

/**
 * Whether record `record` still draws states files `files` as they are: the
 * same files, and every file it read holding what it held. A file whose
 * stamp moved is read, and one written again as it was keeps its new stamp
 * in the record, so the next ask reads nothing.
 */
export async function recordStands(
  root: string,
  artifact: string,
  record: BuildRecord,
  files: string[]
): Promise<boolean> {
  if (
    record.files.length !== files.length ||
    record.files.some((one, at) => one !== files[at])
  ) {
    return false;
  }
  const again: Record<string, string> = {};
  const now = await Promise.all(
    Object.entries(record.stamps).map(async ([file, was]) => {
      const stamp = await stampOf(file);
      if (was !== MOVED && stamp === was) {
        return true;
      }
      const held = record.hashes?.[file];
      if (
        was === MOVED ||
        held === undefined ||
        (await contentHash(file)) !== held
      ) {
        return false;
      }
      again[file] = stamp;
      return true;
    })
  );
  if (!now.every(Boolean)) {
    return false;
  }
  if (Object.keys(again).length > 0) {
    await keepStamps(root, artifact, record.built.key, again);
  }
  return true;
}

/** Build `key` of `artifact`'s record given the stamps `again` of files written again as they were; nothing where another build has taken its place. */
const keepStamps = (
  root: string,
  artifact: string,
  key: string,
  again: Record<string, string>
): Promise<void> => {
  const path = recordPath(root, artifact);
  return recordWrites.run(path, async () => {
    const record = await buildRecord(root, artifact);
    if (record?.built.key === key) {
      await writeFile(
        path,
        JSON.stringify({
          ...record,
          stamps: { ...record.stamps, ...again },
        } satisfies BuildRecord)
      );
    }
  });
};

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
 * whole build's key, and each story's (the host, the content of the files
 * every story stands on and of its own), so a story whose code didn't
 * change keeps its key and its Previews stay as they are. The page's own
 * entry names every story's file, so it is in the whole build's key alone.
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
  const hashes = Object.fromEntries(
    await Promise.all(
      output.inputs.map(
        async (file) => [file, (await contentHash(file)) ?? ""] as const
      )
    )
  );
  const path = recordPath(root, artifact);
  await recordWrites.run(path, () =>
    writeFile(
      path,
      JSON.stringify({
        built,
        files,
        hashes,
        host,
        stamps,
      } satisfies BuildRecord)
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
    const unreadable = new Set(record.built.unreadable);
    for (const { file, size, story } of stories) {
      if (size) {
        sizes[file] = { ...sizes[file], [story]: size };
      } else {
        unreadable.add(fileStoryRef(file, story));
      }
    }
    const built: StageBuilt = {
      ...record.built,
      sizes,
      unreadable: [...unreadable],
    };
    await writeFile(
      path,
      JSON.stringify({ ...record, built } satisfies BuildRecord)
    );
    return built;
  });
};
