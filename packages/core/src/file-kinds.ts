/**
 * What a file is, the one table (tsk-587 R2): every place that tells a file
 * by its name or its media type reads it here, and nowhere else keeps an
 * extension's kind, media type or word (scripts/lint/file-kinds.grit
 * refuses another table). Its readers:
 *
 * - the one file view (dashboard files/viewer/), which draws a file by its
 *   {@link FileKind}: Word, Excel and PowerPoint by Silurus, a PDF by
 *   PDF.js, code by @pierre/diffs, markdown by the dashboard's markdown,
 *   pictures, clips and sounds as themselves, anything else as its card;
 * - a task's deliverables (deliverables.ts), which draw a post, a picture,
 *   a clip or a sound in place;
 * - the hub and the machine, which serve a file's bytes as its
 *   {@link FileType.media} type (project-folder.ts, agent fs.ts);
 * - Files' rows, which say a file's kind in a word ({@link fileKindWord}).
 *
 * A file is told by its extension; one with none (`Dockerfile`, `Makefile`)
 * by its whole name; then by the media type it was served as.
 */

/** What a file is, as the one file view draws it. */
export type FileKind =
  | "document"
  | "sheet"
  | "deck"
  | "pdf"
  | "image"
  | "video"
  | "audio"
  | "code"
  | "markdown"
  | "other";

/** One kind of file, by its extension. */
export interface FileType {
  readonly kind: FileKind;
  /** What @pierre/diffs is told code is written in (a Highlights language); none lets it guess. */
  readonly language?: string;
  /** The media type its bytes are served as. */
  readonly media: string;
  /** Its kind in a word, as a person reads it in a list: "Markdown", "PNG". */
  readonly word: string;
}

const WORD_DOC =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const EXCEL_BOOK =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const POWERPOINT_DECK =
  "application/vnd.openxmlformats-officedocument.presentationml.presentation";

const code = (word: string, language?: string, media = "text/plain") => ({
  kind: "code" as const,
  word,
  media: `${media}; charset=utf-8`,
  ...(language === undefined ? {} : { language }),
});

/**
 * Every file CawCo knows, by its extension, lower case. The office formats
 * are those Silurus draws (its docx, xlsx and pptx entries; a macro-enabled
 * file is the same package); a picture is one every engine the dashboard
 * runs in draws; a clip or a sound one its player plays.
 */
const BY_EXTENSION: Readonly<Record<string, FileType>> = {
  docx: { kind: "document", word: "Word", media: WORD_DOC },
  docm: {
    kind: "document",
    word: "Word",
    media: "application/vnd.ms-word.document.macroEnabled.12",
  },
  xlsx: { kind: "sheet", word: "Excel", media: EXCEL_BOOK },
  xlsm: {
    kind: "sheet",
    word: "Excel",
    media: "application/vnd.ms-excel.sheet.macroEnabled.12",
  },
  pptx: { kind: "deck", word: "PowerPoint", media: POWERPOINT_DECK },
  pptm: {
    kind: "deck",
    word: "PowerPoint",
    media: "application/vnd.ms-powerpoint.presentation.macroEnabled.12",
  },
  pdf: { kind: "pdf", word: "PDF", media: "application/pdf" },
  png: { kind: "image", word: "PNG", media: "image/png" },
  apng: { kind: "image", word: "PNG", media: "image/apng" },
  jpg: { kind: "image", word: "JPEG", media: "image/jpeg" },
  jpeg: { kind: "image", word: "JPEG", media: "image/jpeg" },
  gif: { kind: "image", word: "GIF", media: "image/gif" },
  webp: { kind: "image", word: "WebP", media: "image/webp" },
  avif: { kind: "image", word: "AVIF", media: "image/avif" },
  bmp: { kind: "image", word: "BMP", media: "image/bmp" },
  ico: { kind: "image", word: "Icon", media: "image/x-icon" },
  svg: { kind: "image", word: "SVG", media: "image/svg+xml" },
  mp4: { kind: "video", word: "MP4", media: "video/mp4" },
  m4v: { kind: "video", word: "MP4", media: "video/x-m4v" },
  webm: { kind: "video", word: "WebM", media: "video/webm" },
  mov: { kind: "video", word: "QuickTime", media: "video/quicktime" },
  mp3: { kind: "audio", word: "MP3", media: "audio/mpeg" },
  m4a: { kind: "audio", word: "M4A", media: "audio/mp4" },
  aac: { kind: "audio", word: "AAC", media: "audio/aac" },
  wav: { kind: "audio", word: "WAV", media: "audio/wav" },
  ogg: { kind: "audio", word: "Ogg", media: "audio/ogg" },
  oga: { kind: "audio", word: "Ogg", media: "audio/ogg" },
  opus: { kind: "audio", word: "Opus", media: "audio/ogg" },
  flac: { kind: "audio", word: "FLAC", media: "audio/flac" },
  md: {
    kind: "markdown",
    word: "Markdown",
    media: "text/markdown; charset=utf-8",
    language: "markdown",
  },
  markdown: {
    kind: "markdown",
    word: "Markdown",
    media: "text/markdown; charset=utf-8",
    language: "markdown",
  },
  txt: code("Text"),
  log: code("Log"),
  csv: code("CSV", undefined, "text/csv"),
  tsv: code("TSV", undefined, "text/tab-separated-values"),
  vtt: code("Captions", undefined, "text/vtt"),
  ts: code("TypeScript", "typescript"),
  mts: code("TypeScript", "typescript"),
  cts: code("TypeScript", "typescript"),
  tsx: code("TypeScript", "tsx"),
  js: code("JavaScript", "javascript", "text/javascript"),
  mjs: code("JavaScript", "javascript", "text/javascript"),
  cjs: code("JavaScript", "javascript", "text/javascript"),
  jsx: code("JavaScript", "jsx", "text/javascript"),
  svelte: code("Svelte", "svelte"),
  vue: code("Vue", "vue"),
  py: code("Python", "python"),
  rb: code("Ruby", "ruby"),
  go: code("Go", "go"),
  rs: code("Rust", "rust"),
  java: code("Java", "java"),
  kt: code("Kotlin", "kotlin"),
  swift: code("Swift", "swift"),
  c: code("C", "c"),
  h: code("C", "c"),
  cpp: code("C++", "cpp"),
  hpp: code("C++", "cpp"),
  cs: code("C#", "csharp"),
  php: code("PHP", "php"),
  html: code("HTML", "html", "text/html"),
  css: code("CSS", "css", "text/css"),
  scss: code("SCSS", "scss"),
  less: code("Less", "less"),
  json: code("JSON", "json", "application/json"),
  jsonc: code("JSON", "json"),
  yaml: code("YAML", "yaml"),
  yml: code("YAML", "yaml"),
  toml: code("TOML", "toml"),
  xml: code("XML", "xml", "application/xml"),
  sql: code("SQL", "sql"),
  sh: code("Shell", "bash"),
  bash: code("Shell", "bash"),
  zsh: code("Shell", "bash"),
  dockerfile: code("Dockerfile", "dockerfile"),
  woff2: { kind: "other", word: "Font", media: "font/woff2" },
  woff: { kind: "other", word: "Font", media: "font/woff" },
  ttf: { kind: "other", word: "Font", media: "font/ttf" },
  otf: { kind: "other", word: "Font", media: "font/otf" },
  wasm: { kind: "other", word: "WebAssembly", media: "application/wasm" },
  icc: {
    kind: "other",
    word: "Colour profile",
    media: "application/vnd.iccprofile",
  },
  zip: { kind: "other", word: "ZIP", media: "application/zip" },
};

/** Files told by their whole name, lower case, having no extension. */
const BY_NAME: Readonly<Record<string, FileType>> = {
  dockerfile: code("Dockerfile", "dockerfile"),
  makefile: code("Makefile", "make"),
  readme: code("Text"),
  license: code("Text"),
  licence: code("Text"),
  notice: code("Text"),
  changelog: code("Text"),
};

/** A file of no known kind: drawn as its card, served as bytes. */
const OTHER: FileType = {
  kind: "other",
  word: "File",
  media: "application/octet-stream",
};

/** A media type's family read as a kind, for a file whose name says none. */
const BY_FAMILY: Readonly<Record<string, FileKind>> = {
  image: "image",
  video: "video",
  audio: "audio",
  text: "code",
};

/** The media type alone, lower case: `text/plain; charset=utf-8` → `text/plain`. */
export const mediaOf = (type: string | null | undefined): string =>
  (type ?? "").split(";")[0].trim().toLowerCase();

/** An address's query or fragment, which no file's name holds. */
const QUERY_OR_FRAGMENT = /[?#].*$/su;

/** The file name a path or an address ends in. */
const nameOf = (path: string): string => {
  const end = path.replace(QUERY_OR_FRAGMENT, "");
  return end.slice(end.lastIndexOf("/") + 1);
};

/** A path's extension, lower case, without its dot (`png`); empty when it has none. */
export const extensionOf = (path: string): string => {
  const name = nameOf(path);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
};

/** The kind of file `path` names, by its extension or its name; undefined when neither is known. */
export const knownFileType = (path: string): FileType | undefined =>
  BY_EXTENSION[extensionOf(path)] ?? BY_NAME[nameOf(path).toLowerCase()];

/**
 * What `path` is: by its extension or its name, else by the media type it
 * was served as (`text/*` is code, an image, video or audio type its
 * family), else other.
 */
export function fileTypeOf(path: string, served?: string | null): FileType {
  const known = knownFileType(path);
  if (known) {
    return known;
  }
  const media = mediaOf(served);
  const byMedia = Object.values(BY_EXTENSION).find(
    (type) => mediaOf(type.media) === media
  );
  if (byMedia) {
    return byMedia;
  }
  const family = BY_FAMILY[media.split("/")[0]];
  return family ? { kind: family, word: OTHER.word, media } : OTHER;
}

/** What `path` is, as the one file view draws it. */
export const fileKindOf = (path: string, served?: string | null): FileKind =>
  fileTypeOf(path, served).kind;

/** The media type `path`'s bytes are served as: its kind's, else bytes. */
export const servedTypeOf = (path: string): string =>
  knownFileType(path)?.media ?? OTHER.media;

/**
 * A file's kind in a word, as a list says it: its kind's word ("Markdown",
 * "PNG"), else its extension in capitals, else its media type's subtype.
 */
export function fileKindWord(path: string, served?: string | null): string {
  const known = knownFileType(path);
  if (known) {
    return known.word;
  }
  const extension = extensionOf(path);
  // @limit external: a file extension is a short dot suffix; a tail over 8 characters is part of a name, not a kind
  if (extension && extension.length <= 8) {
    return extension.toUpperCase();
  }
  const sub = mediaOf(served).split("/")[1]?.split("+")[0];
  return sub ? sub.toUpperCase() : OTHER.word;
}

/** The language @pierre/diffs highlights `path` as; undefined lets it guess. */
export const codeLanguageOf = (path: string): string | undefined =>
  knownFileType(path)?.language;
