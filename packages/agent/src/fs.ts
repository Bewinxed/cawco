/**
 * The `fs` verb (NEW.md §6): directory listings for the cwd picker, small
 * text reads/writes for editing a repo's markdown, and the parts of a
 * picture, video or sound an agent names, one part a frame ({@link media}).
 * No other file travels this tunnel.
 */

import { lstat, readdir, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { extname, join, resolve } from "node:path";
import {
  claudeHome,
  fleetAgentsDir,
  userLayerPath,
} from "@cawco/core/paths/claude";
import type { FsEntry, FsMedia, FsPayload } from "@cawco/core/protocol";
import { MEDIA_PART_BYTES } from "@cawco/core/protocol";
import { writeStateFile } from "@cawco/core/state-file";
import { unhandled } from "@cawco/core/unhandled";
import type { FolderState } from "@cawco/core/workspace/controls";

/**
 * `~` is the shell's, not a path: anything handed a literal `~` — a spawn's
 * working directory, a probe for a binary an installer left in a home
 * directory — is pointed at somewhere that does not exist.
 */
export const expandHome = (path: string): string => {
  if (path === "~") {
    return homedir();
  }
  return path.startsWith("~/") ? join(homedir(), path.slice(2)) : path;
};

/** A read past this is a file transfer, which this verb is not for. */
const MAX_READ_BYTES = 512 * 1024;

/**
 * CawCo is a single-user tool on a trusted network (NEW.md §6), so this is a
 * guard against a mistyped path reaching kernel and system state, not an
 * attacker: the whole rest of the machine is deliberately reachable.
 */
const FORBIDDEN_ROOTS = ["/proc", "/sys", "/etc"];

/** Resolves traversal first — `/home/x/../../etc/shadow` is `/etc/shadow`. */
const safePath = (path: string): string => {
  if (!path.startsWith("/")) {
    throw new Error(`fs paths must be absolute, got ${path}`);
  }
  const resolved = resolve(path);
  if (
    FORBIDDEN_ROOTS.some(
      (root) => resolved === root || resolved.startsWith(`${root}/`)
    )
  ) {
    throw new Error(`${resolved} is off limits`);
  }
  return resolved;
};

/** What a new session's folder is to its start (core `CONTROL_FOLDER_STATE`). */
export const folderState = (path: string): Promise<FolderState> =>
  readdir(path).then(
    (): FolderState => "listed",
    (cause: NodeJS.ErrnoException): FolderState =>
      cause.code === "ENOENT" ? "missing" : "unreadable"
  );

const list = async (path: string): Promise<FsEntry[]> => {
  const names = await readdir(path);
  const entries = await Promise.all(
    names.map(async (name): Promise<FsEntry> => {
      const stat = await lstat(join(path, name));
      if (!stat.isDirectory()) {
        return { name, kind: "file", size: stat.size };
      }
      // A checkout's `.git` is a folder, or a worktree's file naming one.
      const git = await lstat(join(path, name, ".git")).then(
        () => true,
        () => false
      );
      return git
        ? { name, kind: "dir", size: 0, git: true }
        : { name, kind: "dir", size: 0 };
    })
  );
  return entries.sort((a, b) => {
    if (a.kind !== b.kind) {
      return a.kind === "dir" ? -1 : 1;
    }
    return a.name.localeCompare(b.name);
  });
};

/**
 * A file that is not there, coded as the system codes one (`ENOENT`), so its
 * refusal is typed `missing` where it is sent (session.ts `#fs`).
 */
const notThere = (path: string): NodeJS.ErrnoException =>
  Object.assign(new Error(`${path} does not exist`), { code: "ENOENT" });

const read = async (path: string): Promise<string> => {
  const file = Bun.file(path);
  if (!(await file.exists())) {
    throw notThere(path);
  }
  if (file.size > MAX_READ_BYTES) {
    throw new Error(
      `${path} is ${file.size} bytes; fs read stops at ${MAX_READ_BYTES}`
    );
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  // A NUL byte means this is not text, and shipping it as a string would only
  // hand the browser mojibake to render.
  if (bytes.includes(0)) {
    throw new Error(`${path} is a binary file`);
  }
  return new TextDecoder().decode(bytes);
};

/**
 * By extension, not by sniffing — a `.png` that is not one just fails to
 * render. No SVG: opened as a document it is script on the dashboard's origin.
 * A picture, a video or a sound is the one file the tunnel does carry, a
 * part at a time: a screenshot, a screen recording or a narration an agent
 * made is worth nothing as a path. A video's captions travel the same way:
 * the `.vtt` beside it.
 */
const MEDIA_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".bmp": "image/bmp",
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".oga": "audio/ogg",
  ".flac": "audio/flac",
  ".aac": "audio/aac",
  ".vtt": "text/vtt",
};

const megabytes = (bytes: number): string =>
  `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

/**
 * The part of a picture, video or sound `range` asks for, cut at one part
 * ({@link MEDIA_PART_BYTES}) and at the file's end, with the file's size:
 * the asker reads on from where a part stops. With no range, the file
 * whole, which only a file of one part is: a larger one has no answer that
 * says which of its bytes it holds.
 */
const media = async (
  path: string,
  range: FsPayload["range"]
): Promise<FsMedia> => {
  const mediaType = MEDIA_TYPES[extname(path).toLowerCase()];
  if (!mediaType) {
    throw new Error(
      `${path} is not an image, video, sound or captions file (${Object.keys(MEDIA_TYPES).join(", ")})`
    );
  }
  const file = Bun.file(path);
  if (!(await file.exists())) {
    throw notThere(path);
  }
  const { size } = file;
  if (!range && size > MEDIA_PART_BYTES) {
    throw new Error(
      `${path} is ${megabytes(size)}; a file over ${megabytes(MEDIA_PART_BYTES)} is read a part at a time, by range`
    );
  }
  const start = range?.start ?? 0;
  const end = Math.min(range?.end ?? size - 1, start + MEDIA_PART_BYTES - 1);
  return {
    mediaType,
    base64: Buffer.from(
      await file.slice(start, end + 1).arrayBuffer()
    ).toString("base64"),
    size,
  };
};

/** Reconnect sync resends definitions; identical bytes are not written again. */
const write = async (
  path: string,
  content: string
): Promise<{ bytes: number }> => {
  const next = Buffer.from(content);
  const file = Bun.file(path);
  if (
    (await file.exists()) &&
    Buffer.from(await file.arrayBuffer()).equals(next)
  ) {
    return { bytes: next.byteLength };
  }
  await writeStateFile(path, next);
  return { bytes: next.byteLength };
};

/** A path under `root`, kept inside it. */
const under = (root: string, path: string): string => {
  const target = resolve(root, path);
  if (target !== root && !target.startsWith(`${root}/`)) {
    throw new Error(`${path} is not under ${root}`);
  }
  return target;
};

/**
 * A fleet subagent written into the fleet's own dir, and the copy an earlier
 * version wrote of it into the person's user layer (`agents/<path>`) taken
 * back out while it still holds exactly these bytes: the hub writes the same
 * file it wrote there, so a copy that differs is the person's own edit, or an
 * older version of the fleet's, and stays.
 */
const writeFleetAgent = async (
  path: string,
  content: string
): Promise<{ bytes: number }> => {
  const written = await write(under(fleetAgentsDir(), path), content);
  const earlier = userLayerPath("agents", path);
  const file = Bun.file(earlier);
  if (
    resolve(earlier).startsWith(`${userLayerPath("agents")}/`) &&
    (await file.exists()) &&
    (await file.text()) === content
  ) {
    await rm(earlier, { force: true });
  }
  return written;
};

/** `path` as `root` places it on this machine ({@link FsPayload.root}). */
const rootedPath = (root: FsPayload["root"], path: string): string => {
  switch (root) {
    case "claude-home":
      return under(claudeHome(), path);
    case "fleet-agents":
      return under(fleetAgentsDir(), path);
    case undefined:
      return safePath(expandHome(path));
    default:
      return unhandled("root", root);
  }
};

export const runFs = async ({
  op,
  path,
  content,
  range,
  root,
}: FsPayload): Promise<unknown> => {
  const target = rootedPath(root, path);
  switch (op) {
    case "list":
      return await list(target);
    case "read":
      return await read(target);
    case "write":
      if (root === "claude-home") {
        throw new Error(
          `${target} is the person's own Claude Code config: CawCo lists and reads it, and writes nothing there`
        );
      }
      return root === "fleet-agents"
        ? await writeFleetAgent(path, content ?? "")
        : await write(target, content ?? "");
    case "media":
      return await media(target, range);
    default:
      throw new Error(`unknown fs op: ${op}`);
  }
};
