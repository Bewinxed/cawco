/**
 * What a build's stylesheets do to one another's drawings (core
 * stage-build.ts `BuiltSheets`), gathered as it is built: each stylesheet by
 * its source, as the project's own plugins and Vite compile it, and which of
 * them each story's chunks hold. Read by source and not by the files
 * written: a bundler writes one source into another file for each set of
 * stories that share it, and one source is the same in every design built of
 * the workspace.
 */
import { createHash } from "node:crypto";
import { sep } from "node:path";
import { fileStoryRef } from "@cawco/core/stage";
import type { BuiltSheet, BuiltSheets } from "@cawco/core/stage-build";
import {
  hitsAbroad,
  hitsOf,
  type Marks,
  readSheet,
  type SheetReach,
} from "./css-reach";

/** A stylesheet's module: one a build links, never one a script takes as text or an address (`?inline`, `?raw`, `?url`). */
export const SHEET_MODULE =
  /\.(?:css|less|pcss|postcss|sass|scss|sss|styl|stylus)(?:$|\?)/u;
const AS_TEXT = /[?&](?:commonjs-proxy|inline|raw|url|worker)\b/u;
const isSheet = (id: string): boolean =>
  SHEET_MODULE.test(id) && !AS_TEXT.test(id);
/** Each class and id a script says: a word between quotes or spaces, as in a class list, or one a template writes unquoted (`class=card`). */
const NAMED = /(?<=[\s"'`\\])[\w-]+(?=[\s"'`\\])|(?<=\b(?:class|id)=)[\w-]+/gu;
/** Each attribute and tag a script says: a word in markup, or a prop's name. */
const MARKUP = /(?<=[\s"'`<\\])[\w-]+(?=[\s"'`=:>/\\])/gu;
const PLAIN = /^[\w-]+$/u;
/** What a class or an id is marked by. */
const SIGIL = /^[.#]/u;

/** What {@link sheetReader} reads of a chunk. */
interface HeldChunk {
  code: string;
  dynamicImports: string[];
  facadeModuleId: string | null;
  imports: string[];
  moduleIds?: string[];
  modules?: Record<string, unknown>;
  type: "chunk";
}
type Bundle = Record<string, HeldChunk | { type: "asset" }>;

/** What a story stands on: the stylesheets its chunks hold, and the chunks themselves. */
interface Held {
  chunks: string[];
  sheets: string[];
}

/** What {@link sheetReader} gathers. */
interface SheetsRead {
  /** Each chunk's code, by its name. */
  code: Map<string, string>;
  /** What every story stands on. */
  ground: Held;
  /** What each story brings, by `file:Story`. */
  stories: Map<string, Held>;
  /** Each stylesheet's compiled text, by its module. */
  text: Map<string, string>;
}
export const noSheets = (): SheetsRead => ({
  code: new Map(),
  ground: { chunks: [], sheets: [] },
  stories: new Map(),
  text: new Map(),
});

/** Chunk `name` of `bundle`; undefined where that is no chunk. */
const chunkOf = (bundle: Bundle, name: string): HeldChunk | undefined => {
  const output = bundle[name];
  return output?.type === "chunk" ? output : undefined;
};

/** What chunk `from` holds, and each chunk it loads, at once or later on a press. */
function heldFrom(bundle: Bundle, from: string): Held {
  const seen = new Set<string>();
  const found = new Set<string>();
  const walk = (name: string) => {
    const chunk = chunkOf(bundle, name);
    if (!chunk || seen.has(name)) {
      return;
    }
    seen.add(name);
    for (const id of chunk.moduleIds ?? Object.keys(chunk.modules ?? {})) {
      if (isSheet(id)) {
        found.add(id);
      }
    }
    for (const next of [...chunk.imports, ...chunk.dynamicImports]) {
      walk(next);
    }
  };
  walk(from);
  return { chunks: [...seen], sheets: [...found] };
}

/** The chunks that `from`, and each chunk it stands on, load once they run. */
function loadedLater(bundle: Bundle, from: string): string[] {
  const seen = new Set([from]);
  // A set is walked past what is added to it on the way.
  for (const name of seen) {
    for (const next of chunkOf(bundle, name)?.imports ?? []) {
      seen.add(next);
    }
  }
  return [...seen].flatMap(
    (name) => chunkOf(bundle, name)?.dynamicImports ?? []
  );
}

/**
 * The plugin that gathers a build's stylesheets into `out`. It stands among
 * the project's plugins, after Vite's own CSS plugin has compiled a sheet and
 * before the one that writes it out; and it reads the chunks before Vite
 * lets go of those that hold nothing but a sheet (`vite:css-post`,
 * `pureCssChunks`). `storyOf` says which story a module is the section of.
 */
export function sheetReader(
  out: SheetsRead,
  storyOf: (id: string) => { file: string; story: string } | null
) {
  return {
    name: "cawco:stage-build-sheets",
    transform: {
      filter: { id: SHEET_MODULE },
      handler(code: string, id: string) {
        if (isSheet(id)) {
          out.text.set(id, code);
        }
        return null;
      },
    },
    generateBundle: {
      order: "pre" as const,
      handler(_options: unknown, bundle: Bundle) {
        const storyIn = (name: string) => {
          const facade = chunkOf(bundle, name)?.facadeModuleId;
          return facade ? storyOf(facade) : null;
        };
        for (const name of Object.keys(bundle)) {
          const chunk = chunkOf(bundle, name);
          if (chunk) {
            out.code.set(name, chunk.code);
          }
          const story = storyIn(name);
          if (story) {
            out.stories.set(
              fileStoryRef(story.file, story.story),
              heldFrom(bundle, name)
            );
          } else if (chunk?.facadeModuleId?.endsWith(`${sep}mount.js`)) {
            // What it loads for them all (the app's styles, its preview file, the framework's adapter), and never the mount's own code, which draws nothing of a story's.
            const loads = loadedLater(bundle, name)
              .filter((next) => !storyIn(next))
              .map((next) => heldFrom(bundle, next));
            out.ground = {
              chunks: [...new Set(loads.flatMap((one) => one.chunks))],
              sheets: [...new Set(loads.flatMap((one) => one.sheets))],
            };
          }
        }
      },
    },
  };
}

const hashed = (text: string): string =>
  createHash("sha256").update(text).digest("hex").slice(0, 16);

/** Which of `marks` script `code` says: a class, an id, an attribute or a tag as a word of its own; a custom property, or a class of other characters, wherever it stands. */
function said(code: string, marks: ReadonlySet<string>): Set<string> {
  const named = new Set(code.match(NAMED));
  const markup = new Set(code.match(MARKUP));
  return new Set(
    [...marks].filter((mark) => {
      const attribute = mark.startsWith("[");
      const [name = ""] = attribute
        ? mark.slice(1, -1).split("=")
        : [mark.replace(SIGIL, "")];
      if (name.startsWith("--") || !PLAIN.test(name)) {
        return code.includes(name);
      }
      return (attribute || name === mark ? markup : named).has(name);
    })
  );
}

/**
 * What {@link sheetReader} gathered of the build of `stories`. Each sheet a
 * story doesn't load is weighed against it: one of its rules hits the story
 * where the story's own code says every mark the rule needs, or a sheet of
 * the story's own speaks of them.
 */
export function builtSheets(
  read: SheetsRead,
  stories: Record<string, string[]>
): BuiltSheets {
  const sheets = new Map<string, SheetReach>();
  const sheetOf = (id: string): SheetReach => {
    const sheet = sheets.get(id) ?? readSheet(read.text.get(id) ?? "");
    sheets.set(id, sheet);
    return sheet;
  };
  const ground = read.ground.sheets.map(sheetOf);
  const own = new Map(
    [...new Set([...read.stories.values()].flatMap((one) => one.sheets))]
      .filter((id) => !read.ground.sheets.includes(id))
      .map((id) => [id, hitsOf(sheetOf(id), ground)] as const)
  );
  const wanted = new Set(
    [...own.values()].flatMap((hits) => hits.flatMap((marks) => [...marks]))
  );
  const saidIn = new Map(
    [...read.code].map(([name, code]) => [name, said(code, wanted)] as const)
  );
  const weighed = (ref: string) => {
    const { chunks, sheets: loads } = read.stories.get(ref) ?? {
      chunks: [],
      sheets: [],
    };
    const mine = loads.filter((id) => own.has(id));
    const speaks = new Set([
      ...[...read.ground.chunks, ...chunks].flatMap((name) => [
        ...(saidIn.get(name) ?? []),
      ]),
      ...mine.flatMap((id) => [...sheetOf(id).marks]),
    ]);
    const hits = (marks: Marks) => marks.isSubsetOf(speaks);
    return {
      hitBy: [...own]
        .filter(([id, rules]) => !mine.includes(id) && rules.some(hits))
        .map(([id]) => hashed(id)),
      loads: [...new Set([...read.ground.sheets, ...mine])].map(hashed),
    };
  };
  const kept = (id: string): BuiltSheet => {
    const sheet = sheetOf(id);
    return {
      hits: (own.get(id) ?? hitsAbroad(sheet)).map((marks) =>
        [...marks].toSorted()
      ),
      layers: sheet.layers,
      marks: own.has(id) ? [...sheet.marks].toSorted() : [],
      names: Object.fromEntries(
        [...sheet.names].map(([name, given]) => [
          name,
          hashed(given.join("\n")),
        ])
      ),
    };
  };
  return {
    read: Object.fromEntries(
      [...read.ground.sheets, ...own.keys()].map((id) => [hashed(id), kept(id)])
    ),
    stories: Object.fromEntries(
      Object.entries(stories).map(([file, names]) => [
        file,
        Object.fromEntries(
          names.map((name) => [name, weighed(fileStoryRef(file, name))])
        ),
      ])
    ),
  };
}
