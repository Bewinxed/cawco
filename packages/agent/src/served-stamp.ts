/**
 * The proxy stamp (Tune plan v3 §4.1, the last row; PortBay's tiers): a
 * page a served preview's server sends as an HTML file it holds, its
 * elements stamped with their own places in that file, the way the stage
 * stamps a component's (`data-insp-path="<file>:<line>:<column>:<tag>"`,
 * the file from the root Tune's stage names places from), so a page with
 * no build is placed, traced and written as any other. The overlay reads
 * the same attribute (preview overlay tune-choose.ts `stampOf`), and the
 * host confirms each place before a trace (stage-host place-confirm.ts).
 *
 * - A page equal to a file under the root, byte for byte, is
 *   that file: every element its tags write is stamped with its own place.
 *   Its server sends the file as it is, so nothing it runs updates the
 *   page for a write (the overlay loads it again, page.ts `asWritten`).
 * - Any other page (a server that adds a script, a template it fills):
 *   an element whose `id` one element of the project's HTML files carries,
 *   with the same tag, is stamped with that element's place; else one
 *   whose `class` value is written exactly once there, with the same tag;
 *   else it has no place, and Tune hands its changes to the agent.
 *
 * Elements a page's script adds are never in the page sent, so they have
 * no place either.
 */

import { type Dirent, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { TUNE_AS_WRITTEN_DATA } from "@cawco/core/stage-tune";
import type { SentPage } from "@cawco/preview/encoding";
import {
  attributeOf,
  everyElement,
  type HtmlElement,
  htmlElements,
} from "@cawco/preview/html-places";
import type { PageAttribute, PageMarks } from "@cawco/preview/proxy";

/** Where a served preview's files are: the folder its server serves (its `serve.cwd`), and the root Tune's stage names places from, at or above it. */
export interface ServedFiles {
  folder: string;
  root: string;
}

/** Folders no page's file is in: packages, builds and tools' own. */
const SKIPPED = new Set([
  "node_modules",
  ".git",
  ".cawco",
  ".next",
  ".svelte-kit",
  ".turbo",
  "coverage",
]);
const HTML_FILE = /\.html?$/u;
/** The attribute a stamp is (code-inspector's, which the stage and Next's loader write too). */
const STAMP = "data-insp-path";

/** Every HTML file under `dir`, outside {@link SKIPPED}. */
function htmlFilesIn(dir: string, out: string[] = []): string[] {
  let entries: Dirent[];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (!SKIPPED.has(entry.name)) {
        htmlFilesIn(join(dir, entry.name), out);
      }
    } else if (entry.isFile() && HTML_FILE.test(entry.name)) {
      out.push(join(dir, entry.name));
    }
  }
  return out;
}

/** A file's text, or null where it can't be read. */
const textOf = (file: string): string | null => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
};

/** The files a request's path names first, as a static server maps it: the file, the folder's index, the name with `.html`. */
function pathFiles(folder: string, path: string): string[] {
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return [];
  }
  const at = resolve(folder, `.${decoded}`);
  if (!`${at}${sep}`.startsWith(`${folder}${sep}`)) {
    return [];
  }
  return [at, join(at, "index.html"), `${at}.html`];
}

/** The file under `files.root` whose bytes `page` is, the path's own files tried first; null for none. */
function fileOfPage(
  page: Uint8Array,
  path: string,
  files: ServedFiles
): string | null {
  const isPage = (file: string): boolean => {
    try {
      const stat = statSync(file);
      return (
        stat.isFile() &&
        stat.size === page.length &&
        readFileSync(file).equals(page)
      );
    } catch {
      return false;
    }
  };
  const named = pathFiles(files.folder, path);
  const others = htmlFilesIn(files.root).filter(
    (file) => !named.includes(file)
  );
  return [...named, ...others].find(isPage) ?? null;
}

/** A place as a stamp writes it: the file from the root, the element's line, column and tag. */
const stampOf = (root: string, file: string, element: HtmlElement): string =>
  `${relative(root, file).split(sep).join("/")}:${element.line}:${element.column}:${element.tag}`;

/** The places of the project's HTML files' elements, by the `id` each carries and by its `class` value as written. */
interface Index {
  byClass: Map<string, string[]>;
  byId: Map<string, string[]>;
}

/** One file's elements as the index holds them, by `id` and by `class` value, kept while its modified time holds. */
interface FileIndex {
  classes: [string, string][];
  ids: [string, string][];
  mtime: number;
}

const indexed = new Map<string, FileIndex>();

/** File `file`'s elements by `id` and by `class` value, each with its place from `root`. */
function fileIndex(root: string, file: string, mtime: number): FileIndex {
  const ids: [string, string][] = [];
  const classes: [string, string][] = [];
  for (const element of everyElement(htmlElements(textOf(file) ?? ""))) {
    const place = stampOf(root, file, element);
    const id = attributeOf(element, "id")?.value?.text;
    const named = attributeOf(element, "class")?.value?.text;
    if (id) {
      ids.push([id, place]);
    }
    if (named?.trim()) {
      classes.push([named, place]);
    }
  }
  return { ids, classes, mtime };
}

/** `entries` added to `into`, each key's places in order. */
const addTo = (
  into: Map<string, string[]>,
  entries: [string, string][]
): void => {
  for (const [key, place] of entries) {
    into.set(key, [...(into.get(key) ?? []), place]);
  }
};

/** The index of every HTML file under `root`. */
function indexOf(root: string): Index {
  const byId = new Map<string, string[]>();
  const byClass = new Map<string, string[]>();
  for (const file of htmlFilesIn(root)) {
    let mtime: number;
    try {
      mtime = statSync(file).mtimeMs;
    } catch {
      continue;
    }
    // Its places are named from the root: one file under two roots is two entries.
    const key = `${root}\0${file}`;
    let one = indexed.get(key);
    if (one?.mtime !== mtime) {
      one = fileIndex(root, file, mtime);
      indexed.set(key, one);
    }
    addTo(byId, one.ids);
    addTo(byClass, one.classes);
  }
  return { byId, byClass };
}

/** The one place in `places`, where it writes the tag `tag`; null for none, several, or another tag. */
const onlyOne = (places: string[] | undefined, tag: string): string | null => {
  const [one] = places ?? [];
  return places?.length === 1 && one?.endsWith(`:${tag}`) ? one : null;
};

/**
 * The marks `page`, sent for request path `path` by the server of `files`,
 * goes on with (preview proxy.ts `overlaidPage`): each element's place, from
 * the file the page is, else by the tiers; and, where the page is a file of
 * the project's as it stands, that it is, on the overlay's tag (core
 * `TUNE_AS_WRITTEN_DATA`).
 */
export function servedMarks(
  { bytes, text }: SentPage,
  path: string,
  files: ServedFiles
): PageMarks {
  // An element its build stamped already (a stage's, Next's) keeps that place.
  const elements = [...everyElement(htmlElements(text))].filter(
    (element) => !attributeOf(element, STAMP)
  );
  const file = fileOfPage(bytes, path, files);
  const stamps = new Map<number, PageAttribute>();
  if (file) {
    for (const element of elements) {
      const value = stampOf(files.root, file, element);
      stamps.set(element.start, { name: STAMP, value });
    }
    return { data: { [TUNE_AS_WRITTEN_DATA]: "" }, stamps };
  }
  const index = indexOf(files.root);
  for (const element of elements) {
    const id = attributeOf(element, "id")?.value?.text;
    const named = attributeOf(element, "class")?.value?.text;
    const place =
      (id ? onlyOne(index.byId.get(id), element.tag) : null) ??
      (named?.trim() ? onlyOne(index.byClass.get(named), element.tag) : null);
    if (place) {
      stamps.set(element.start, { name: STAMP, value: place });
    }
  }
  return { data: {}, stamps };
}
