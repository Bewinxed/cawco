/**
 * An artifact's files under the artifacts' root (`ARTIFACTS_ROOT/<id>/`): a
 * page's HTML (`index.html`), a design's folder (`design/`, design-folder.ts),
 * a folder preview's files (`folder/`, preview-folder.ts),
 * a decision page's program (decision-program.ts
 * `PROGRAM_FILE`) and the pictures it shows (`files/`), a canvas's or a
 * delivered page's latest picture, a page's or preview's thumbnails. The
 * artifact service reads and writes that folder through this alone; a
 * canvas's screen posts its picture through sync.ts `artifactPicture`.
 */
import { randomUUID } from "node:crypto";
import {
  cpSync,
  existsSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
} from "node:fs";
import { rm } from "node:fs/promises";
import { join, posix } from "node:path";
import { blobSha256 } from "@cawco/core/file-hash";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import { DESIGN_FOLDER, type DesignMoved } from "@cawco/core/stage";
import { parseRecord, writeStateFileSync } from "@cawco/core/state-file";
import { ArtifactThumbnailSchema } from "@cawco/core/stored-shapes";
import { folderKey } from "@cawco/preview/proxy";
import { Effect, Result } from "effect";
import {
  type BuiltProgram,
  keptImagePaths,
  PROGRAM_FILE,
} from "../decision-program";
import type { HubLifetimeShape } from "../lifetime";
import { openMedia, placeMedia } from "../media-parts";
import {
  type DesignFile,
  designFolderOf,
  writeDesignFolder,
  writeFolderInPlace,
} from "./design-folder";
import { pagePictures } from "./page-pictures";
import { previewFolderOf } from "./preview-folder";
import type { PageWas } from "./shapes";

/** Where a canvas's latest picture is kept: its folder under the artifacts' root. */
export const picturePath = (root: string, artifactId: string): string =>
  join(root, artifactId, "picture.png");

/** Where a page's or preview's latest thumbnail is kept: a PNG per scheme and `thumbnail.json` naming them. */
const thumbnailPath = (
  root: string,
  artifactId: string,
  part: "light" | "dark" | "json"
): string =>
  join(
    root,
    artifactId,
    part === "json" ? "thumbnail.json" : `thumbnail-${part}.png`
  );

/** Where a design's still for one drawing of a reply's block version is kept (core block-stills.ts `blockStillKey`), in a scheme. */
const stillPath = (
  root: string,
  artifactId: string,
  key: string,
  scheme: "light" | "dark"
): string => join(root, artifactId, "stills", `${key}-${scheme}.png`);

/** Where a page's files stand while a write copies them in, and its last revision's while they go: beside `files/`, by this and a UUID. */
const STAGED = ".files-";

/** Each folder a write left in page folder `dir` when the hub stopped mid-copy, gone: no write holds one now. */
const dropStaged = async (dir: string): Promise<void> => {
  const names = existsSync(dir) ? readdirSync(dir) : [];
  for (const name of names.filter((one) => one.startsWith(STAGED))) {
    await rm(join(dir, name), { recursive: true, force: true });
  }
};

/**
 * Each file `program` shows copied into folder `next` a part at a time
 * (media-parts.ts), by its address beside the page, with its SHA-256;
 * thrown, saying why, with `next` gone, when one can't be.
 */
const copiedIn = async (
  lifetime: Pick<HubLifetimeShape, "run">,
  next: string,
  program: BuiltProgram | undefined
): Promise<Map<string, string>> => {
  const placed = new Map<string, string>();
  for (const file of program?.files ?? []) {
    const copied = await lifetime.run(
      openMedia(file.source).pipe(
        Effect.flatMap((opened) =>
          placeMedia(opened, join(next, posix.relative("files", file.path)))
        ),
        Effect.result
      )
    );
    if (Result.isFailure(copied)) {
      await rm(next, { recursive: true, force: true });
      throw new Error(`${file.path}: ${copied.failure.detail}`);
    }
    placed.set(file.path, copied.success.sha256);
  }
  return placed;
};

/** The files of every artifact under `root`, by artifact id. */
export const createPageStore = (
  root: string,
  lifetime: Pick<HubLifetimeShape, "run">
) => {
  const folder = (id: string) => join(root, id);
  /** One write of a page's revision at a time. */
  const writes = makeKeyedLock<string>();
  return {
    /** A page's HTML; thrown when it has none. */
    html: (id: string): string =>
      readFileSync(join(folder(id), "index.html"), "utf8"),

    /** A page's HTML as bytes; thrown when it has none. */
    htmlBytes: (id: string): Buffer =>
      readFileSync(join(folder(id), "index.html")),

    /** Whether the artifact has a page's HTML. */
    hasHtml: (id: string): boolean =>
      existsSync(join(folder(id), "index.html")),

    /** A decision page's program as the hub keeps it; undefined when it keeps none. */
    program: (id: string): string | undefined => {
      const file = join(folder(id), PROGRAM_FILE);
      return existsSync(file) ? readFileSync(file, "utf8") : undefined;
    },

    /** A page's files as they stand before a revision writes the next: its HTML and a decision page's program; null before its first. */
    revision: async (id: string): Promise<PageWas | null> => {
      const html = join(folder(id), "index.html");
      if (!existsSync(html)) {
        return null;
      }
      const program = join(folder(id), PROGRAM_FILE);
      // Each picture's file by its address, fingerprinted: what tells one drawn again.
      const files = new Map<string, string>();
      const pictures = join(folder(id), "files");
      if (existsSync(pictures)) {
        for (const name of readdirSync(pictures)) {
          files.set(
            `files/${name}`,
            await blobSha256(Bun.file(join(pictures, name)))
          );
        }
      }
      return {
        html: readFileSync(html, "utf8"),
        files,
        ...(existsSync(program)
          ? { program: readFileSync(program, "utf8") }
          : {}),
      };
    },

    /**
     * A page's revision written: its HTML, and a decision page's program and
     * the pictures, clips and sounds it shows, each copied a part at a time
     * (media-parts.ts), by its address beside the page with its SHA-256.
     * A page's files are its revision's alone: they are copied into a
     * folder of their own, which takes the last revision's place once
     * every one is whole; one that can't be copied leaves the page as it
     * was, and says why. One page's writes go one at a time, each whole.
     */
    write: async (
      id: string,
      html: string,
      program?: BuiltProgram
    ): Promise<Map<string, string>> =>
      writes.run(id, async () => {
        await dropStaged(folder(id));
        const files = join(folder(id), "files");
        const next = join(folder(id), `${STAGED}${randomUUID()}`);
        const placed = await copiedIn(lifetime, next, program);
        // From here on nothing waits, so no read of the page finds it half
        // written: the last revision's files swapped out, these in.
        const last = join(folder(id), `${STAGED}${randomUUID()}`);
        if (existsSync(files)) {
          renameSync(files, last);
        }
        if (existsSync(next)) {
          renameSync(next, files);
        }
        rmSync(join(folder(id), PROGRAM_FILE), { force: true });
        writeStateFileSync(join(folder(id), "index.html"), html);
        if (program) {
          writeStateFileSync(join(folder(id), PROGRAM_FILE), program.program);
        }
        await rm(last, { recursive: true, force: true });
        return placed;
      }),

    /**
     * Design tree `tree`'s files written in place in its folder
     * (design-folder.ts `writeDesignFolder`): what its stage serves, its HMR
     * carrying each change to the open panel. What it moved.
     */
    writeDesign: (tree: string, files: readonly DesignFile[]): DesignMoved =>
      writeDesignFolder(designFolderOf(root, tree), files),

    /** Design tree `tree`'s folder on this disk, absolute. */
    designFolder: (tree: string): string => designFolderOf(root, tree),

    /**
     * Folder preview `id`'s files written in place in its folder
     * (preview-folder.ts): each changed file written over, each it no
     * longer has deleted. What it moved.
     */
    writeFolder: (id: string, files: readonly DesignFile[]): DesignMoved =>
      writeFolderInPlace(previewFolderOf(root, id), files),

    /** Whether folder preview `id` has its files here. */
    hasFolder: (id: string): boolean => existsSync(previewFolderOf(root, id)),

    /**
     * The key of folder preview `id`'s files as they stand here (preview
     * proxy.ts `folderKey`, the key its served pages' files are addressed
     * at); null when it has none.
     */
    folderKey: async (id: string): Promise<string | null> =>
      existsSync(previewFolderOf(root, id))
        ? await folderKey(previewFolderOf(root, id))
        : null,

    /** The files decision page `id` keeps of what it shows, on this disk, by the name each Image of its kept program `program` gives. */
    shownPictures: (id: string, program: string): Map<string, string> => {
      const shown = new Map<string, string>();
      for (const [name, path] of keptImagePaths(program)) {
        const file = join(folder(id), path);
        if (existsSync(file)) {
          shown.set(name, file);
        }
      }
      return shown;
    },

    /** A file page `id` keeps at `path` in its folder, on this disk; null when it has none. */
    file: (id: string, path: string): string | null => {
      const file = join(folder(id), path);
      return existsSync(file) ? file : null;
    },

    /** The sizes of the pictures a page shows (page-pictures.ts). */
    pictures: (id: string) => pagePictures(folder(id)),

    /**
     * A held next version's files: a copy of `from`'s, when it has any. A
     * design's folder is not copied: the version's source names the same
     * one, which its stage serves live (core workspace-id.ts `designTreeId`).
     */
    copy: (from: string, to: string) => {
      if (existsSync(folder(from))) {
        cpSync(folder(from), folder(to), {
          recursive: true,
          filter: (source) => source !== join(folder(from), DESIGN_FOLDER),
        });
      }
    },

    /**
     * A promoted version's files over its artifact's, when it has any: a
     * page's files are its revision's alone (`write`), and so are a folder
     * preview's (`writeFolder`).
     */
    takeVersion: (version: string, id: string) => {
      if (existsSync(folder(version))) {
        rmSync(join(folder(id), "files"), { recursive: true, force: true });
        rmSync(join(folder(id), PROGRAM_FILE), { force: true });
        if (existsSync(previewFolderOf(root, version))) {
          rmSync(previewFolderOf(root, id), { recursive: true, force: true });
        }
        cpSync(folder(version), folder(id), { recursive: true, force: true });
      }
    },

    /** Every file of the artifact, gone. */
    remove: (id: string) => {
      rmSync(folder(id), { recursive: true, force: true });
    },

    /** The artifact's latest picture's bytes; thrown when it has none. */
    picture: (id: string): Buffer => readFileSync(picturePath(root, id)),

    /** Keeps `bytes` as the artifact's latest picture. */
    keepPicture: (id: string, bytes: Buffer) => {
      writeStateFileSync(picturePath(root, id), bytes);
    },

    /** A page's or preview's thumbnail record (`thumbnail.json`); thrown when it has none or it is not one. */
    thumbnailRecord: (id: string) => {
      const file = thumbnailPath(root, id, "json");
      return parseRecord(
        file,
        readFileSync(file, "utf8"),
        ArtifactThumbnailSchema
      );
    },

    /** A thumbnail's picture in `part`; thrown when it has none. */
    thumbnail: (id: string, part: "light" | "dark"): Buffer =>
      readFileSync(thumbnailPath(root, id, part)),

    /** Keeps one part of a thumbnail. */
    keepThumbnail: (
      id: string,
      part: "light" | "dark" | "json",
      bytes: Uint8Array | string
    ) => {
      writeStateFileSync(thumbnailPath(root, id, part), bytes);
    },

    /** A block version's still of a design, in `scheme`; null when none was kept. */
    still: (
      id: string,
      key: string,
      scheme: "light" | "dark"
    ): Buffer | null => {
      const file = stillPath(root, id, key, scheme);
      return existsSync(file) ? readFileSync(file) : null;
    },

    /** Whether a block version's still of a design is kept in `scheme`. */
    hasStill: (id: string, key: string, scheme: "light" | "dark"): boolean =>
      existsSync(stillPath(root, id, key, scheme)),

    /** Keeps a block version's still of a design in `scheme`. */
    keepStill: (
      id: string,
      key: string,
      scheme: "light" | "dark",
      bytes: Uint8Array
    ) => {
      writeStateFileSync(stillPath(root, id, key, scheme), bytes);
    },

    /** A thumbnail's dark picture, gone. */
    dropDark: (id: string) => {
      rmSync(thumbnailPath(root, id, "dark"), { force: true });
    },
  };
};
