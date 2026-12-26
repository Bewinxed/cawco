/**
 * The design map (`design_map`, design graph §4): a workspace's component
 * library read from its source, so it answers wherever an agent stands: a
 * workspace with nothing installed, a checkout whose lockfile is out of step
 * with its package.json, a repository with several toolchain roots. It
 * reads files and writes none: no install, no dev server, no stage clone.
 *
 * Each toolchain root's source folder (`app/` for Nuxt 4, else `src/`, else
 * the root) holds its components: every `.svelte` and `.vue` file, and every
 * `.tsx`/`.jsx` exporting a capitalised name, routes and package trees left
 * out. A component's states are the stories of the states files whose meta
 * mounts it, and of those in the mock files' folder (core ui-mocks.ts) that
 * stand for it by their path, whatever helper there they mount. A helper
 * there is listed only where its stories stand for no component, so none is
 * left out. What it is made of and used in comes from its imports
 * (imports.ts), routes counted among its users; its props, on its card, from
 * its own declaration (props.ts).
 */

import { type Dirent, existsSync, readdirSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import {
  type DesignCard,
  type DesignLink,
  type DesignMap,
  type DesignQuery,
  STORY_FILE,
  type StageToolchain,
  type Story,
} from "@cawco/core/stage";
import { UI_MOCKS_DIR } from "@cawco/core/ui-mocks";
import { foundInside, pathInside, readOwn } from "../own-tree";
import { PACKAGE_TREES } from "../package-trees";
import { readStoryFile } from "../stage-host/story-file";
import {
  aliasesOf,
  COMPONENT_FILE,
  exportsOf,
  importsOf,
  kebab,
  lineOfTag,
  resolverOf,
  scriptOf,
} from "./imports";
import { sourceProps } from "./props";

/** A toolchain root the map reads: absolute, with its toolchain. */
export interface MapRoot {
  abs: string;
  toolchain: StageToolchain;
}

/** Folders whose files are a framework's routes (spec §6): read for who uses a component, never listed as one. */
const ROUTE_DIRS: ReadonlySet<string> = new Set(["routes", "pages", "app"]);
const SVELTEKIT_CONFIG = /^svelte\.config\.[cm]?[jt]s$/u;
/** A `.tsx`/`.jsx` file's exported capitalised name: a component's. */
const CAPITAL_EXPORT =
  /export\s+(?:default\s+)?(?:const|function|class|let)\s+([A-Z][\w$]*)|export\s+default\s+([A-Z][\w$]*)/u;
const EXTENSION = /\.[^.]+$/u;
/** A component file's endings, by which a states file of its name stands for it. */
const COMPONENT_FORMS = [".svelte", ".vue", ".tsx", ".jsx"] as const;
const SINGLE_FILE = /\.(?:svelte|vue)$/u;
const DOLLAR = /\$/gu;

const fileName = (file: string): string =>
  (file.split(sep).at(-1) ?? file).replace(EXTENSION, "");

/** The most a source file is read of. Our call: past any a person writes. */
const TEXT_MOST = 4 * 1024 * 1024;

/** A file's text, kept by its size and change time between maps. */
const keptTexts = new Map<string, { stamp: string; text: string }>();

const textOf = async (top: string, file: string): Promise<string | null> => {
  // Another file of the folder where it is a link to one, and none where it leads out.
  const inside = foundInside(top, relative(top, file));
  if (!inside?.found.isFile()) {
    return null;
  }
  const { found: stat, path } = inside;
  const stamp = `${stat.ino}:${stat.size}:${stat.mtimeMs}`;
  const kept = keptTexts.get(file);
  if (kept?.stamp === stamp) {
    return kept.text;
  }
  // The folder's own: whoever works in it may have put a link anywhere on the way.
  const read = await readOwn(top, path, TEXT_MOST).catch(() => undefined);
  const text = read?.bytes.toString("utf8") ?? null;
  if (text !== null) {
    keptTexts.set(file, { stamp, text });
  }
  return text;
};

/** The files of a source folder the map reads: its components, its routes' component files, its states files. */
interface SourceFiles {
  components: string[];
  routes: string[];
  stories: string[];
}

/** What is in the folder `dir` of `top`; nothing where it can't be read, or a link there leads out of `top`. */
const entriesOf = (top: string, dir: string): Dirent[] => {
  try {
    return pathInside(top, relative(top, dir)) === undefined
      ? []
      : readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
};

/** The files the map reads in the folder `dir` of `top`. */
function sourceFiles(
  top: string,
  dir: string,
  inRoute = false,
  into?: SourceFiles
) {
  const found = into ?? { components: [], routes: [], stories: [] };
  for (const one of entriesOf(top, dir)) {
    const path = join(dir, one.name);
    if (one.isDirectory()) {
      if (!(PACKAGE_TREES.has(one.name) || one.name.startsWith("."))) {
        sourceFiles(top, path, inRoute || ROUTE_DIRS.has(one.name), found);
      }
    } else if (STORY_FILE.test(one.name)) {
      if (!inRoute) {
        found.stories.push(path);
      }
    } else if (COMPONENT_FILE.test(one.name)) {
      (inRoute ? found.routes : found.components).push(path);
    }
  }
  return found;
}

/** A states file (absolute) and its stories. */
interface Sheet {
  file: string;
  stories: Story[];
}

/** A component of one root: its name, file (absolute) and states files. */
interface Listed {
  file: string;
  name: string;
  sheets: Sheet[];
}

/** What one root's read gives: its components, and the links between its files. */
interface RootRead {
  links: Links;
  listed: Listed[];
  root: MapRoot;
}

/** Made of and used in, each by file (absolute), each link by the other file. */
interface Links {
  madeOf: Map<string, Map<string, string | null>>;
  usedIn: Map<string, Map<string, string | null>>;
}

/** A root's read under way: what links its files, by what they import. */
interface Reading {
  /** Each script module's exports, read once. */
  exported: Map<string, ReturnType<typeof exportsOf>>;
  links: Links;
  /** Each component's name, by its file. */
  names: Map<string, string>;
  resolve: ReturnType<typeof resolverOf>;
  top: string;
}

/** A root's source folder: Nuxt 4's `app/`, else `src/`, else the root itself. */
const sourceOf = (root: MapRoot): string => {
  const app = join(root.abs, "app");
  if (root.toolchain === "nuxt" && existsSync(app)) {
    return app;
  }
  const src = join(root.abs, "src");
  return existsSync(src) ? src : root.abs;
};

/** A component file's name: a single-file component's file name, a JSX file's capitalised export; none for a JSX file exporting none. */
const componentName = (file: string, text: string): string | undefined => {
  if (SINGLE_FILE.test(file)) {
    return fileName(file);
  }
  const [, declared, defaulted] = CAPITAL_EXPORT.exec(text) ?? [];
  return declared ?? defaulted;
};

/** The component file behind name `name` that `file` exports, followed through barrels. */
async function behind(
  reading: Reading,
  file: string,
  name: string,
  seen: Set<string> = new Set()
): Promise<string | null> {
  if (COMPONENT_FILE.test(file)) {
    return name === "default" || !SINGLE_FILE.test(file) ? file : null;
  }
  if (seen.has(file)) {
    return null;
  }
  seen.add(file);
  let exports = reading.exported.get(file);
  if (!exports) {
    exports = exportsOf(
      scriptOf(file, (await textOf(reading.top, file)) ?? "")
    );
    reading.exported.set(file, exports);
  }
  const one = exports.named.get(name);
  if (one) {
    const to = reading.resolve(one.source, file);
    return to ? behind(reading, to, one.imported, seen) : null;
  }
  for (const star of exports.stars) {
    const to = reading.resolve(star, file);
    const found = to ? await behind(reading, to, name, seen) : null;
    if (found) {
      return found;
    }
  }
  return null;
}

/** That `from` renders component `to`, first at `line` of `from`. */
function link(
  reading: Reading,
  from: string,
  to: string,
  line: number | null
): void {
  if (from === to || !reading.names.has(to)) {
    return;
  }
  const at = line === null ? null : `${relative(reading.top, from)}:${line}`;
  const made =
    reading.links.madeOf.get(from) ?? new Map<string, string | null>();
  made.set(to, made.get(to) ?? at);
  reading.links.madeOf.set(from, made);
  const used = reading.links.usedIn.get(to) ?? new Map<string, string | null>();
  used.set(from, used.get(from) ?? at);
  reading.links.usedIn.set(to, used);
}

/** The line of `text` whose markup first names `tag`, as written or in kebab case (Vue). */
const tagLine = (text: string, tag: string): number | null =>
  lineOfTag(text, tag) ?? lineOfTag(text, kebab(tag));

/** The members a namespace import's markup names: `<Dialog.Content>`'s `Content`. */
const membersNamed = (text: string, namespace: string): Set<string> =>
  new Set(
    [
      ...text.matchAll(
        new RegExp(`<${namespace.replace(DOLLAR, "\\$")}\\.([\\w$]+)`, "gu")
      ),
    ].map(([, member = ""]) => member)
  );

/** Each component `file` (a component or a route, its text `text`) renders, linked. */
async function linkImports(
  reading: Reading,
  file: string,
  text: string
): Promise<void> {
  for (const one of importsOf(scriptOf(file, text))) {
    const to = reading.resolve(one.source, file);
    if (!to) {
      continue;
    }
    if (one.named.size === 0 && !one.namespace) {
      link(reading, file, to, null);
    }
    for (const [imported, local] of one.named) {
      const component = await behind(reading, to, imported);
      if (component) {
        link(reading, file, component, tagLine(text, local));
      }
    }
    const space = one.namespace;
    for (const member of space ? membersNamed(text, space) : []) {
      const component = await behind(reading, to, member);
      if (component) {
        link(reading, file, component, tagLine(text, `${space}.${member}`));
      }
    }
  }
}

/** The component beside which states file `story` would stand, by its name, were it not in the mock files' folder `mocks`; none for one that isn't there, or stands for none. */
const standsFor = (
  reading: Reading,
  mocks: string,
  story: string
): string | undefined => {
  if (!story.startsWith(`${mocks}${sep}`)) {
    return;
  }
  const beside = join(
    dirname(dirname(mocks)),
    relative(mocks, story).replace(STORY_FILE, "")
  );
  return COMPONENT_FORMS.map((form) => `${beside}${form}`).find((file) =>
    reading.names.has(file)
  );
};

/** States file `story` (its text `text`) as the component it is of ({@link standsFor}, else the one its meta mounts) and its stories; none when it reads no component. */
async function sheetOf(
  reading: Reading,
  mocks: string,
  story: string,
  text: string
): Promise<{ component: string; sheet: Sheet } | null> {
  let read: ReturnType<typeof readStoryFile>;
  try {
    read = readStoryFile(story, text);
  } catch {
    return null;
  }
  const sheet: Sheet = { file: story, stories: read.stories };
  const named = standsFor(reading, mocks, story);
  if (named) {
    return { component: named, sheet };
  }
  const local = read.meta.component;
  const source = local ? read.imports.get(local) : undefined;
  const to = source ? reading.resolve(source, story) : null;
  if (!(to && local)) {
    return null;
  }
  const component =
    (await behind(reading, to, "default")) ??
    (await behind(reading, to, local));
  return component ? { component, sheet } : null;
}

/** One toolchain root's components, their links and their states files. */
async function readRoot(top: string, root: MapRoot): Promise<RootRead> {
  const source = sourceOf(root);
  const sveltekit = readdirSync(root.abs).some((one) =>
    SVELTEKIT_CONFIG.test(one)
  );
  const files = sourceFiles(top, source);
  // A project that keeps its mock files out of git has its states files there.
  const mocks = join(root.abs, UI_MOCKS_DIR);
  const mocked = sourceFiles(top, join(mocks, relative(root.abs, source)));
  files.stories.push(...mocked.stories);
  const texts = new Map(
    await Promise.all(
      [...files.components, ...files.routes, ...files.stories].map(
        async (file) => [file, (await textOf(top, file)) ?? ""] as const
      )
    )
  );
  const reading: Reading = {
    top,
    exported: new Map(),
    links: { madeOf: new Map(), usedIn: new Map() },
    names: new Map(
      files.components.flatMap((file) => {
        const name = componentName(file, texts.get(file) ?? "");
        return name ? [[file, name] as const] : [];
      })
    ),
    resolve: resolverOf(
      root.abs,
      aliasesOf(
        root.abs,
        { nuxt: root.toolchain === "nuxt", sveltekit },
        source
      )
    ),
  };
  await Promise.all(
    [...files.components, ...files.routes].map((file) =>
      linkImports(reading, file, texts.get(file) ?? "")
    )
  );
  const sheets = new Map<string, Sheet[]>();
  for (const found of await Promise.all(
    files.stories.map((story) =>
      sheetOf(reading, mocks, story, texts.get(story) ?? "")
    )
  )) {
    if (found) {
      sheets.set(found.component, [
        ...(sheets.get(found.component) ?? []),
        found.sheet,
      ]);
    }
  }
  await Promise.all(
    mocked.components
      .filter((file) => sheets.has(file))
      .map(async (file) => {
        const text = (await textOf(top, file)) ?? "";
        const name = componentName(file, text);
        if (name) {
          reading.names.set(file, name);
          await linkImports(reading, file, text);
        }
      })
  );
  const listed = [...reading.names].map(([file, name]) => ({
    file,
    name,
    sheets: (sheets.get(file) ?? []).sort((a, b) =>
      a.file.localeCompare(b.file)
    ),
  }));
  return { root, listed, links: reading.links };
}

/** Each link of one component, by the other file, from `top`. */
const linked = (
  top: string,
  of: Map<string, string | null> | undefined
): DesignLink[] =>
  [...(of ?? [])]
    .map(([file, at]) => ({
      name: fileName(file),
      file: relative(top, file),
      at,
    }))
    .sort((a, b) => a.file.localeCompare(b.file));

/** A component's card: counts, or (`detailed`) its links, states files, stories and moves, with its props when `props`. */
async function cardOf(
  top: string,
  listed: Listed,
  links: Links,
  detailed: boolean,
  props: boolean
): Promise<DesignCard> {
  const made = linked(top, links.madeOf.get(listed.file));
  const used = linked(top, links.usedIn.get(listed.file));
  const stories = listed.sheets.flatMap((sheet) => sheet.stories);
  const card: DesignCard = {
    name: listed.name,
    file: relative(top, listed.file),
    states: stories.length,
    usedIn: detailed ? used : used.length,
    madeOf: detailed ? made : made.length,
  };
  if (!detailed) {
    return card;
  }
  card.statesFiles = listed.sheets.map((sheet) => relative(top, sheet.file));
  card.stories = stories.map((story) => ({
    name: story.name,
    label: story.label,
  }));
  card.moves = stories.flatMap((story) =>
    story.from && story.play ? [{ from: story.from, to: story.name }] : []
  );
  if (props) {
    const read = sourceProps(
      listed.file,
      (await textOf(top, listed.file)) ?? "",
      listed.name
    );
    card.props = read.props;
    if (read.note) {
      card.propsNote = read.note;
    }
  }
  return card;
}

/**
 * The library of `roots` (absolute, in workspace folder `top`): the
 * components under `scope` (absolute), those whose name holds `ask.query`,
 * or `ask.component`'s card; paged. Every path it answers is from `top`.
 */
export async function readDesignMap(
  top: string,
  roots: MapRoot[],
  scope: string,
  ask: DesignQuery
): Promise<DesignMap> {
  const reads = await Promise.all(roots.map((root) => readRoot(top, root)));
  const under = (file: string) =>
    file === scope || file.startsWith(`${scope}${sep}`);
  const fromTop = (file: string) => relative(top, file);
  let found = reads.flatMap((one) =>
    one.listed
      .filter((listed) => under(listed.file))
      .map((listed) => ({ listed, links: one.links }))
  );
  if (ask.query) {
    const needle = ask.query.toLowerCase();
    found = found.filter(({ listed }) =>
      listed.name.toLowerCase().includes(needle)
    );
  }
  if (ask.component) {
    const wanted = join(top, ask.component);
    found = found.filter(({ listed }) => listed.file === wanted);
  }
  const counts = reads.map((one) => ({
    dir: fromTop(one.root.abs) || ".",
    toolchain: one.root.toolchain,
    components: found.filter(({ links }) => links === one.links).length,
  }));
  found.sort((a, b) => a.listed.file.localeCompare(b.listed.file));
  const total = found.length;
  const limit = Math.max(1, ask.limit ?? total);
  const start = Math.max(0, Number(ask.cursor ?? 0) || 0);
  const page = found.slice(start, start + limit);
  const detailed = ask.detailed || !!ask.component;
  const components = await Promise.all(
    page.map(({ listed, links }) =>
      cardOf(top, listed, links, detailed, !!ask.component)
    )
  );
  const more = start + limit < total;
  const dir = fromTop(scope) || ".";
  return {
    dir,
    roots: counts,
    components,
    total,
    has_more: more,
    next_cursor: more ? String(start + limit) : null,
    ...(more
      ? {
          steer: `${start + page.length} of ${total} under ${dir}: narrow with dir or query, or pass cursor "${start + limit}".`,
        }
      : {}),
  };
}
