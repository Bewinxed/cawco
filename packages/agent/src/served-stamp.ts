/**
 * The proxy stamp (Tune plan v3 §4.1, the last three rows; PortBay's tiers):
 * a page a served preview's server sends, its elements stamped with their
 * own places in the project's files, the way the stage stamps a
 * component's (`data-insp-path="<file>:<line>:<column>:<tag>"`, the file
 * from the root Tune's stage names places from), so a page with no build,
 * and a server's templates (Django, Jinja, Rails' ERB, Blade, WordPress,
 * Twig, Liquid, Hugo, Jekyll, Eleventy), are placed, traced and written as
 * any other. The overlay reads the same attribute (preview overlay
 * tune-choose.ts `stampOf`), and the host confirms each place before a
 * trace (stage-host place-confirm.ts).
 *
 * - A page equal to a file under the root, character for character, is
 *   that file: every element its tags write is stamped with its own place.
 * - Any other page (a server that adds a script, a template it fills),
 *   element by element:
 *   - an element PortBay's stamper placed (`data-pb-loc="<file>:<line>:
 *     <column>"`, its file from the project's own root: Django's
 *     `BASE_DIR`, `Rails.root`, Laravel's base path) has that place;
 *   - else one whose `id` one element of the project's templates carries,
 *     with the same tag, that element's place;
 *   - else one whose `class` value is written as it stands at exactly one
 *     element of the same tag there, that element's; written so at several
 *     (and nowhere else), each of them ({@link TUNE_PLACES_ATTRIBUTE}),
 *     which the host offers as places;
 *   - else one whose `class` only one template's class could have filled
 *     in (its text round the template's syntax), that element's: the host
 *     then says the template fills it in;
 *   - else no place, and Tune hands its changes to the agent.
 *
 * The project's templates are its HTML files and its template engines'
 * files (preview html-places.ts `HTML_FILE`), as ripgrep lists them: what
 * the project's ignore files leave out (a build's output, a package's
 * files) is no template of its own, and neither is a site generator's
 * output folder.
 *
 * The overlay's tag says two things of the page: nothing updates it for a
 * write (core `TUNE_AS_WRITTEN_DATA`: a file sent as it is, or a page whose
 * project runs no dev server of a build that would), so a keep loads it
 * again; and a Django, Rails or Laravel page none of whose elements
 * PortBay's stamper placed names its engine (`TUNE_STAMPER_DATA`), so every
 * brief Tune hands the agent says how the stamper goes in, the person
 * asked first.
 *
 * Elements a page's script adds are never in the page sent, so they have
 * no place either.
 */

import { execFile } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import {
  TUNE_AS_WRITTEN_DATA,
  TUNE_PLACES_ATTRIBUTE,
  TUNE_STAMPER_DATA,
  TUNE_UNSTAMPED_DATA,
} from "@cawco/core/stage-tune";
import type { TuneStamperEngine } from "@cawco/core/words/tune";
import {
  attributeOf,
  everyElement,
  HTML_FILE,
  type HtmlElement,
  htmlElements,
} from "@cawco/preview/html-places";
import { injectOverlay } from "@cawco/preview/proxy";
import { ripgrep } from "./boundary/runner";

/** Where a served preview's files are: the folder its server serves (its `serve.cwd`), the root Tune's stage names places from, at or above it, and whether a dev server of a build updates its pages for a write. */
export interface ServedFiles {
  folder: string;
  /** A Vite, Astro, Nuxt, Next, Angular or webpack dev toolchain runs the project: its own updates reach the page. */
  rebuilt: boolean;
  root: string;
  /** Why the server runs with no stamp (preview-stamp.ts), as Tune's panel says it; null where it stamps. */
  unstamped: string | null;
}

/** A page as stamped: its HTML, whether it is a file of the project's as it stands, and whether PortBay's stamper placed any element of it. */
interface StampedPage {
  asWritten: boolean;
  html: string;
  stamped: boolean;
}

/** Folders no template of the project's is in, wherever they stand: packages, builds, tools' and environments' own. */
const SKIPPED = [
  "node_modules",
  ".git",
  ".cawco",
  ".next",
  ".svelte-kit",
  ".turbo",
  "coverage",
  "vendor",
  "venv",
  "site-packages",
  "__pycache__",
  "_site",
];
/** A site generator's output folder at the root, by the file that marks the generator: Hugo writes `public` and `resources`. */
const OUTPUTS: [RegExp, string[]][] = [
  [/^(?:hugo|config)\.(?:toml|ya?ml|json)$/u, ["public", "resources"]],
];
/** The engines PortBay ships a stamper for, by the file at the project's root that marks each. */
const ENGINES: [string, TuneStamperEngine][] = [
  ["manage.py", "django"],
  ["config/application.rb", "rails"],
  ["artisan", "laravel"],
];
/** The attribute a stamp is (code-inspector's, which the stage and Next's loader write too). */
const STAMP = "data-insp-path";
/** PortBay's stampers' attribute (`<file>:<line>:<column>`). */
const PORTBAY_STAMP = "data-pb-loc";
const PORTBAY_PLACE = /^(.+):(\d+):(\d+)$/u;
const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  '"': "&quot;",
  "<": "&lt;",
};
const ESCAPED = /[&"<]/gu;
const SPACE_RUN = /\s+/gu;
const REGEX_SPECIAL = /[.*+?^${}()|[\]\\]/gu;

const execute = promisify(execFile);

/** Every template under `root` (preview html-places.ts `HTML_FILE`), as ripgrep lists them past the project's ignore files and the folders no template is in. */
async function templatesIn(root: string): Promise<string[]> {
  let names: string[];
  try {
    names = readdirSync(root);
  } catch {
    return [];
  }
  const outputs = OUTPUTS.flatMap(([marks, folders]) =>
    names.some((name) => marks.test(name)) ? folders : []
  );
  try {
    const listed = await execute(
      ripgrep(),
      [
        "--files",
        "--no-require-git",
        "--no-messages",
        ...SKIPPED.flatMap((name) => ["--glob", `!**/${name}/**`]),
        ...outputs.flatMap((name) => ["--glob", `!/${name}/**`]),
        ".",
      ],
      { cwd: root, maxBuffer: 64 * 1024 * 1024 }
    );
    return templatesOf(root, listed.stdout);
  } catch (error) {
    // ripgrep exits 1 when it lists nothing.
    const out = (error as { stdout?: unknown }).stdout;
    return typeof out === "string" ? templatesOf(root, out) : [];
  }
}

/** The templates of ripgrep's list, each absolute, in order. */
const templatesOf = (root: string, listed: string): string[] =>
  listed
    .split("\n")
    .filter((line) => HTML_FILE.test(line))
    .map((line) => resolve(root, line))
    // ripgrep lists in no fixed order: a page's places stand in one.
    .sort();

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

/** The file under `files.root` whose text `page` is, the path's own files tried first; null for none. */
function fileOfPage(
  page: string,
  path: string,
  files: ServedFiles,
  templates: readonly string[]
): string | null {
  const size = Buffer.byteLength(page);
  const sameSize = (file: string): boolean => {
    try {
      const stat = statSync(file);
      return stat.isFile() && stat.size === size;
    } catch {
      return false;
    }
  };
  const named = pathFiles(files.folder, path);
  const others = templates.filter((file) => !named.includes(file));
  return (
    [...named, ...others].find(
      (file) => sameSize(file) && textOf(file) === page
    ) ?? null
  );
}

/** A place as a stamp writes it: the file from the root, the element's line, column and tag. */
const placeOf = (
  root: string,
  file: string,
  at: { column: number; line: number },
  tag: string
): string =>
  `${relative(root, file).split(sep).join("/")}:${at.line}:${at.column}:${tag}`;

/** `html` with each element's attributes put in after its tag's name (`stamps`: an element's offset in `html`, its attributes as written). */
function withStamps(html: string, stamps: Map<number, string>): string {
  const at = [...stamps.keys()].sort((a, b) => a - b);
  let out = "";
  let from = 0;
  for (const offset of at) {
    out += `${html.slice(from, offset)}${stamps.get(offset) ?? ""}`;
    from = offset;
  }
  return out + html.slice(from);
}

/** An attribute as a stamp writes it, its value escaped. */
const attribute = (name: string, value: string): string =>
  ` ${name}="${value.replaceAll(ESCAPED, (char) => ESCAPES[char] ?? char)}"`;

/** One element of the project's templates as the index holds it: its place and tag. */
interface Placed {
  place: string;
  tag: string;
}

/** A `class` value a template fills in in part: what it can come to (its text round the template's syntax), at its place. */
interface Filled extends Placed {
  pattern: RegExp;
}

/** The places of the project's templates' elements: by the `id` each carries, by its `class` value as written, and the classes a template fills in. */
interface Index {
  byClass: Map<string, Placed[]>;
  byId: Map<string, Placed[]>;
  filled: Filled[];
}

/** One file's elements as the index holds them, kept while its modified time holds. */
interface FileIndex {
  classes: [string, Placed][];
  filled: Filled[];
  ids: [string, Placed][];
  mtime: number;
}

const indexed = new Map<string, FileIndex>();

/**
 * What a `class` value a template fills in in part can come to: its text
 * before the first construct and after the last as written (its classes
 * apart, white space beside the syntax or none), and anything between,
 * since a text run between two constructs may stand inside a conditional
 * or a loop.
 */
function patternOf(
  text: string,
  templates: readonly { end: number; start: number }[],
  from: number
): RegExp {
  const [first] = templates;
  const last = templates.at(-1);
  const before = first ? text.slice(0, first.start - from) : text;
  const after = last ? text.slice(last.end - from) : "";
  return new RegExp(
    `^\\s*${literal(before)}[\\s\\S]*${literal(after)}\\s*$`,
    "u"
  );
}

/** A text run of a class as a pattern: its classes as written, white space between them. */
const literal = (run: string): string =>
  run
    .split(SPACE_RUN)
    .filter(Boolean)
    .map((part) => part.replaceAll(REGEX_SPECIAL, "\\$&"))
    .join("\\s+");

/** File `file`'s elements by `id`, by `class` value and by the class a template fills in, each with its place from `root`. */
function fileIndex(root: string, file: string, mtime: number): FileIndex {
  const ids: [string, Placed][] = [];
  const classes: [string, Placed][] = [];
  const filled: Filled[] = [];
  for (const element of everyElement(htmlElements(textOf(file) ?? ""))) {
    const placed = {
      place: placeOf(root, file, element, element.tag),
      tag: element.tag,
    };
    const id = attributeOf(element, "id")?.value;
    const named = attributeOf(element, "class")?.value;
    if (id?.text && id.templates.length === 0) {
      ids.push([id.text, placed]);
    }
    if (named?.text.trim() && named.templates.length === 0) {
      classes.push([named.text, placed]);
    } else if (named?.text.trim()) {
      filled.push({
        ...placed,
        pattern: patternOf(named.text, named.templates, named.start),
      });
    }
  }
  return { ids, classes, filled, mtime };
}

/** `entries` added to `into`, each key's places in order. */
const addTo = (
  into: Map<string, Placed[]>,
  entries: [string, Placed][]
): void => {
  for (const [key, placed] of entries) {
    into.set(key, [...(into.get(key) ?? []), placed]);
  }
};

/** The index of `templates`, each place named from `root`. */
function indexOf(root: string, templates: readonly string[]): Index {
  const byId = new Map<string, Placed[]>();
  const byClass = new Map<string, Placed[]>();
  const filled: Filled[] = [];
  for (const file of templates) {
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
    filled.push(...one.filled);
  }
  return { byId, byClass, filled };
}

/** The places of `placed` that write the tag `tag`. */
const ofTag = (placed: readonly Placed[] | undefined, tag: string): string[] =>
  (placed ?? []).filter((one) => one.tag === tag).map((one) => one.place);

/** The place PortBay's stamp names (its file from the served folder or the root, which must hold it), with the element's tag; null where no file of the root stands there. */
function portbayPlace(
  stamp: string,
  tag: string,
  files: ServedFiles
): string | null {
  const [, file, line, column] = stamp.match(PORTBAY_PLACE) ?? [];
  if (file === undefined) {
    return null;
  }
  const abs = [files.folder, files.root]
    .map((base) => (isAbsolute(file) ? file : resolve(base, file)))
    .find((one) => one.startsWith(`${files.root}${sep}`) && existsSync(one));
  return abs
    ? placeOf(
        files.root,
        abs,
        { line: Number(line), column: Number(column) },
        tag
      )
    : null;
}

/** What the proxy stamps on one element of a page no file is: its place's attribute, its places' where it has several, or nothing. */
function tierStamp(
  element: HtmlElement,
  index: Index,
  files: ServedFiles
): string {
  const portbay = attributeOf(element, PORTBAY_STAMP)?.value?.text;
  const stamped = portbay ? portbayPlace(portbay, element.tag, files) : null;
  if (stamped) {
    return attribute(STAMP, stamped);
  }
  const id = attributeOf(element, "id")?.value?.text;
  const [byId, ...moreIds] = id ? ofTag(index.byId.get(id), element.tag) : [];
  if (byId && moreIds.length === 0) {
    return attribute(STAMP, byId);
  }
  const named = attributeOf(element, "class")?.value?.text;
  if (!named?.trim()) {
    return "";
  }
  const written = ofTag(index.byClass.get(named), element.tag);
  const [once] = written;
  if (once && written.length === 1) {
    return attribute(STAMP, once);
  }
  if (written.length > 1) {
    return attribute(TUNE_PLACES_ATTRIBUTE, JSON.stringify(written));
  }
  const filled = index.filled.filter(
    (one) => one.tag === element.tag && one.pattern.test(named)
  );
  const [only] = filled;
  return only && filled.length === 1 ? attribute(STAMP, only.place) : "";
}

/** The engine PortBay ships a stamper for that the project's folder or root runs; null for none. */
const engineOf = (files: ServedFiles): TuneStamperEngine | null =>
  ENGINES.find(([mark]) =>
    [files.folder, files.root].some((dir) => existsSync(join(dir, mark)))
  )?.[1] ?? null;

/**
 * Page `html`, sent for request path `path` by the server of `files`,
 * stamped: from the file it is, else element by element by the tiers; and
 * whether it is a file of the project's as it stands, and whether
 * PortBay's stamper placed any element.
 */
async function stampServed(
  html: string,
  path: string,
  files: ServedFiles
): Promise<StampedPage> {
  // An element its build stamped already (a stage's, Next's) keeps that place.
  const elements = [...everyElement(htmlElements(html))].filter(
    (element) => !attributeOf(element, STAMP)
  );
  const portbay = elements.some((element) =>
    attributeOf(element, PORTBAY_STAMP)
  );
  const templates = await templatesIn(files.root);
  const file = portbay ? null : fileOfPage(html, path, files, templates);
  const stamps = new Map<number, string>();
  if (file) {
    for (const element of elements) {
      stamps.set(
        element.nameEnd,
        attribute(STAMP, placeOf(files.root, file, element, element.tag))
      );
    }
    return {
      html: withStamps(html, stamps),
      asWritten: true,
      stamped: false,
    };
  }
  const index = indexOf(files.root, templates);
  for (const element of elements) {
    const stamp = tierStamp(element, index, files);
    if (stamp) {
      stamps.set(element.nameEnd, stamp);
    }
  }
  return {
    html: withStamps(html, stamps),
    asWritten: false,
    stamped: portbay,
  };
}

/**
 * Page `html`, sent for request path `path` by the server of `files`, as
 * the preview listener sends it on: stamped, with the overlay's tag in it,
 * which says where nothing updates the page for a write (core
 * `TUNE_AS_WRITTEN_DATA`), the engine whose stamper the project lacks
 * (`TUNE_STAMPER_DATA`), and why a build's dev server runs with no stamp
 * (`TUNE_UNSTAMPED_DATA`).
 */
export async function servedPage(
  html: string,
  path: string,
  files: ServedFiles
): Promise<string> {
  const stamped = await stampServed(html, path, files);
  const engine = stamped.stamped ? null : engineOf(files);
  return injectOverlay(stamped.html, {
    ...(stamped.asWritten || !files.rebuilt
      ? { [TUNE_AS_WRITTEN_DATA]: "" }
      : {}),
    ...(engine ? { [TUNE_STAMPER_DATA]: engine } : {}),
    // A server of templates places its elements by its templates, not by a build's stamp.
    ...(files.rebuilt && files.unstamped
      ? { [TUNE_UNSTAMPED_DATA]: files.unstamped }
      : {}),
  });
}
