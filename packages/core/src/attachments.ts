/**
 * What a turn carries beside its typed words, other than pictures: a text
 * the reader attached or pasted at length, folded into the prompt as quoted
 * material; or any other file, which the hub stores (`POST /api/files`) and
 * the session's machine fetches and puts on its own disk before the harness
 * sees the turn, naming its path in one line of the message.
 */
export interface TextAttachment {
  content: string;
  kind: "text";
  name: string;
}

export interface FileAttachment {
  kind: "file";
  mediaType: string;
  name: string;
  /** The hub's reference to its bytes: `/api/files/<sha256>`. */
  ref: string;
  /** Its length in bytes. */
  size: number;
}

export type SendAttachment = TextAttachment | FileAttachment;

/**
 * The pictures a turn can carry, by media type: those any provider a
 * session runs on takes.
 * - Anthropic's API (Claude Code, and OpenCode and pi on Anthropic): JPEG,
 *   PNG, GIF, WebP (`Base64ImageSource.media_type`, `@anthropic-ai/sdk`
 *   0.129.0), {@link CLAUDE_IMAGE_MEDIA_TYPES}.
 * - OpenAI's: "PNG (`.png`), JPEG (`.jpeg` or `.jpg`), WEBP (`.webp`), and
 *   non-animated GIF (`.gif`)" (developers.openai.com/api/docs/guides/images-vision).
 * - Gemini's: "PNG - `image/png`, JPEG - `image/jpeg`, WEBP - `image/webp`,
 *   HEIC - `image/heic`, HEIF - `image/heif`"
 *   (ai.google.dev/gemini-api/docs/image-understanding).
 * OpenCode and pi hand a picture on to their provider as it is; Claude Code
 * takes Anthropic's four alone, and its harness refuses the rest. A picture
 * of no type here is refused where it enters ({@link isImageMediaType}).
 */
export const IMAGE_MEDIA_TYPES = [
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/heic",
  "image/heif",
] as const;

/** One of the {@link IMAGE_MEDIA_TYPES}. */
export type ImageMediaType = (typeof IMAGE_MEDIA_TYPES)[number];

/** The pictures Claude Code takes: Anthropic's API's four ({@link IMAGE_MEDIA_TYPES}). */
export const CLAUDE_IMAGE_MEDIA_TYPES = [
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
] as const satisfies readonly ImageMediaType[];

/** One of the {@link CLAUDE_IMAGE_MEDIA_TYPES}. */
export type ClaudeImageMediaType = (typeof CLAUDE_IMAGE_MEDIA_TYPES)[number];

/** A picture a turn carries: its bytes base64, with no `data:` URI prefix, and its type. */
export interface TurnImage {
  data: string;
  mediaType: ImageMediaType;
  /** Its file's name, for the person's own eyes: a harness is handed the bytes and their type alone. */
  name?: string;
}

/** Whether `value` is a picture's media type a turn can carry ({@link IMAGE_MEDIA_TYPES}). */
export const isImageMediaType = (value: unknown): value is ImageMediaType =>
  IMAGE_MEDIA_TYPES.some((type) => type === value);

/** Whether `value` is a picture's media type Claude Code takes ({@link CLAUDE_IMAGE_MEDIA_TYPES}). */
export const isClaudeImageMediaType = (
  value: unknown
): value is ClaudeImageMediaType =>
  CLAUDE_IMAGE_MEDIA_TYPES.some((type) => type === value);

const KB = 1024;

/** "14 B", "2.3 KB", "1.2 MB", "1.0 GB": how a file's size is said everywhere. */
export function humanSize(bytes: number): string {
  if (bytes >= KB * KB * KB) {
    return `${(bytes / KB / KB / KB).toFixed(1)} GB`;
  }
  if (bytes >= KB * KB) {
    return `${(bytes / KB / KB).toFixed(1)} MB`;
  }
  if (bytes >= KB) {
    return `${(bytes / KB).toFixed(1)} KB`;
  }
  return `${bytes} B`;
}

const UNITS: Record<string, number> = { B: 1, KB, MB: KB * KB, GB: KB ** 3 };
const SIZE = /^(\d+(?:\.\d+)?) (B|KB|MB|GB)$/u;

/** A {@link humanSize} back to bytes, as near as it says. */
function sizeOf(said: string): number {
  const match = SIZE.exec(said);
  return match ? Math.round(Number(match[1]) * UNITS[match[2]]) : 0;
}

const HASH_PREFIX = /^([a-f0-9]{8}|[a-f0-9]{64})-(.+)$/u;

/** The hash of a file's bytes from a {@link FileAttachment.ref}. */
export const fileHash = (ref: string): string =>
  ref.slice(ref.lastIndexOf("/") + 1);

const FOLDERS = /[\\/]/u;

/**
 * Where a session's machine keeps an attached file, under the attachments
 * folder: the session's own folder, the first eight characters of the
 * file's hash (all of it in the hub's own record, `whole`), then its name
 * with any folders taken off.
 */
export function attachedFileName(
  sessionId: string,
  { name, ref }: Pick<FileAttachment, "name" | "ref">,
  whole = false
): string {
  const base = name.split(FOLDERS).pop()?.trim() || "file";
  const safe = base === "." || base === ".." ? "file" : base;
  const hash = fileHash(ref);
  // @limit measured: 8 hex characters are 32 bits of the file's SHA-256; the files of one session share one folder, so two collide after about 2^16 names
  return `${sessionId}/${whole ? hash : hash.slice(0, 8)}-${safe}`;
}

/** The attachments folder, as the hub's record writes it (it knows no machine's home). */
export const ATTACHMENTS_HOME = "~/.cawco/attachments";

/** The line a turn carries for one attached file. */
export const attachedFileLine = (
  path: string,
  { size, mediaType }: Pick<FileAttachment, "size" | "mediaType">
): string => `Attached file: ${path} (${humanSize(size)}, ${mediaType})`;

const ATTACHED_FILE =
  /\n*^Attached file: (\S.*?) \(([^,()\n]+), ([^()\n]+)\)$/gmu;

/** A file a sent turn names, as its transcript row shows it. */
export interface ShownFile {
  kind: "file";
  mediaType: string;
  name: string;
  /** Present when the line named the whole hash (the hub's own record). */
  ref?: string;
  size: number;
}

/**
 * A user turn split into its words and the files its {@link attachedFileLine}s
 * name. The hub's record of a send names each file by its whole hash, so its
 * row can open it; a harness's stored copy names the first eight characters
 * only, and shows the file without a way to open it.
 */
export function attachedFiles(text: string): {
  typed: string;
  files?: ShownFile[];
} {
  const files: ShownFile[] = [];
  const typed = text.replace(
    ATTACHED_FILE,
    (line, path: string, size: string, mediaType: string) => {
      const base = path.slice(path.lastIndexOf("/") + 1);
      const named = HASH_PREFIX.exec(base);
      if (!named) {
        return line;
      }
      const [, hash, name] = named;
      files.push({
        kind: "file",
        name,
        mediaType,
        size: sizeOf(size),
        ...(hash.length === 64 ? { ref: `/api/files/${hash}` } : {}),
      });
      return "";
    }
  );
  return files.length ? { typed: typed.trimEnd(), files } : { typed: text };
}

/** How many hex characters of a picture's hash its name keeps: plenty to tell one session's pictures apart. */
// @limit measured: 12 hex characters are 48 bits of the picture's SHA-256; one session's pictures share one name space, so two collide after about 2^24 names
const PICTURE_HASH_CHARS = 12;

const PICTURE_NAME = /^picture-([a-f0-9]{12})\.(png|jpg|gif|webp)$/u;

/**
 * A picture's name as a session is told it and hands it on by (hub
 * handed-inputs.ts `{ attachment }`): `picture-<its hash>.<ext>`, from the
 * hub's media store name for its bytes (hub media.ts, `<sha256>.<ext>`).
 */
export const pictureName = (mediaName: string): string =>
  `picture-${mediaName.slice(0, PICTURE_HASH_CHARS)}${mediaName.slice(mediaName.lastIndexOf("."))}`;

/** A {@link pictureName}: the start of its hash and its extension, or null for any other string. */
export const pictureNamed = (
  name: string
): { hash: string; extension: string } | null => {
  const match = PICTURE_NAME.exec(name.trim().toLowerCase());
  return match ? { hash: match[1], extension: match[2] } : null;
};

/**
 * The line a turn carries for each picture it carries, after its words and
 * its files' lines: the one name the session reads it by, and hands it on
 * by as `{ attachment: "<name>" }`.
 */
export const attachedPictureLine = (name: string): string =>
  `Attached picture: ${name}`;

const ATTACHED_PICTURE =
  /\n*^Attached picture: picture-[a-f0-9]{12}\.(?:png|jpg|gif|webp)$/gmu;

/** What a comment's or a note's own line says it carries (comments/deliver.ts `attachedLines`), each of its three kinds by how it ends. */
const SAID_ATTACHED =
  /\n*^- I attached: .+(?: \(picture \d+ of this message, .+\)|, its words below in <pasted-text name=".*">|, its "Attached file" line below)$/gmu;

/** The name {@link SAID_ATTACHED} says, in one line of it. */
const SAID_NAME =
  /^- I attached: (.+?)(?: \((?:picture \d+ of this message|[\d.]+ [KMG]?B), .+|, its words below in <pasted-text name=".*">)$/u;

/** What an entry of the person's says in a message, read back: their words, and the name of each thing its lines say it carries. */
export const saidWithNames = (
  text: string
): { names: string[]; words: string } => {
  const names: string[] = [];
  const words = text.split("\n").filter((line) => {
    const name = SAID_NAME.exec(line)?.[1];
    if (name) {
      names.push(name);
    }
    return !name;
  });
  return { names, words: words.join("\n").trim() };
};

/** A user turn's words without the lines that name its pictures and files to the session: each shows as itself. */
export const withoutPictureLines = (text: string): string => {
  const typed = text.replace(ATTACHED_PICTURE, "").replace(SAID_ATTACHED, "");
  return typed === text ? text : typed.trimEnd();
};

/** The clips a machine's file reader serves (agent fs.ts `MEDIA_TYPES`). */
export const VIDEO_FILE = /\.(mp4|mov|webm)$/iu;

/** A video's captions: the `.vtt` of the same name beside it. */
export const sidecarOf = (path: string): string =>
  path.replace(VIDEO_FILE, ".vtt");

/** A picture as a message's image block carries it: base64, its type its media type. */
export const imageBlockOf = <M extends string>({
  data,
  mediaType,
}: {
  data: string;
  mediaType: M;
}) => ({
  type: "image" as const,
  source: { type: "base64" as const, media_type: mediaType, data },
});
