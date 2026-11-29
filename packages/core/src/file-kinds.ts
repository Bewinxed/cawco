/**
 * What a project file is, by its name: the one table every surface that
 * draws a file reads (the dashboard's file viewer, a task's deliverables,
 * the hub's serving of a workbook), so a `.pptx` is a deck everywhere.
 *
 * - `document`, `sheet`, `deck`: Word, Excel and PowerPoint files, drawn
 *   from their bytes (the dashboard's Office viewer);
 * - `pdf`: drawn page by page from its bytes;
 * - `image`, `video`, `audio`: shown by the platform's own elements;
 * - `markdown`: its words drawn;
 * - `code`: text of a known kind, shown with its lines;
 * - `other`: anything else, read as text when it is text, else offered as
 *   a download.
 */

export type FileKind =
  | "document"
  | "sheet"
  | "deck"
  | "pdf"
  | "image"
  | "video"
  | "audio"
  | "markdown"
  | "code"
  | "other";

const BY_EXTENSION: Record<string, FileKind> = {
  docx: "document",
  xlsx: "sheet",
  xlsm: "sheet",
  pptx: "deck",
  pdf: "pdf",
  png: "image",
  jpg: "image",
  jpeg: "image",
  gif: "image",
  webp: "image",
  avif: "image",
  svg: "image",
  mp4: "video",
  webm: "video",
  mov: "video",
  m4v: "video",
  mp3: "audio",
  m4a: "audio",
  wav: "audio",
  ogg: "audio",
  oga: "audio",
  flac: "audio",
  aac: "audio",
  md: "markdown",
  markdown: "markdown",
};

/** Text files people and agents keep in a project, by extension: shown with their lines. */
const CODE_EXTENSIONS = [
  "ts",
  "tsx",
  "mts",
  "cts",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "svelte",
  "vue",
  "py",
  "rb",
  "go",
  "rs",
  "java",
  "kt",
  "swift",
  "c",
  "cpp",
  "h",
  "hpp",
  "cs",
  "php",
  "html",
  "css",
  "scss",
  "less",
  "json",
  "jsonl",
  "yaml",
  "yml",
  "toml",
  "xml",
  "sql",
  "sh",
  "bash",
  "zsh",
  "txt",
  "csv",
  "tsv",
  "log",
  "ini",
  "conf",
  "env",
  "lock",
];

for (const extension of CODE_EXTENSIONS) {
  BY_EXTENSION[extension] = "code";
}

/** Files known by their whole name rather than an extension. */
const BY_NAME: Record<string, FileKind> = {
  dockerfile: "code",
  makefile: "code",
  license: "code",
  ".gitignore": "code",
  ".gitattributes": "code",
};

/** A path's extension, lowercase, without its dot (`docx`); empty when none. */
const extensionOf = (name: string): string => {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
};

/** What the file at `path` is, by its name. */
export const fileKind = (path: string): FileKind => {
  const name = (path.split("/").pop() ?? path).toLowerCase();
  return BY_NAME[name] ?? BY_EXTENSION[extensionOf(name)] ?? "other";
};

/** Drawn from the file's bytes rather than read as text. */
export const drawnFromBytes = (kind: FileKind): boolean =>
  kind !== "markdown" && kind !== "code" && kind !== "other";

/**
 * The header the hub's `/folder/raw` answers a workbook with: `calculated`
 * when it served the workbook's calculated copy (hub office-copy.ts), its
 * results worked out now; `stored` when it could not, and served the file
 * with the results it was saved with.
 */
export const WORKBOOK_VALUES_HEADER = "x-cawco-workbook-values";
