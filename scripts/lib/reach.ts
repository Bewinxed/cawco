/**
 * What a change reaches, for check.ts: which files each kind of rule has to
 * judge again. A rule that reads a file alone judges the files that changed;
 * one that reads across the dashboard's files judges each whose verdict one of
 * those decides, whether it imports it or is imported by it
 * ({@link judgedAcross}); one that asks TypeScript for a type judges the
 * importers of each file whose types another file can now read otherwise
 * (lib/shape.ts).
 */
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { textsAt } from "../../packages/hub/scripts/git-texts";
import { ROOT } from "./repo-files";
import { AMBIENT, EVERY, type Shape, shapeOf } from "./shape";
import { fileAt, packageOf, targetOf } from "./workspace-imports";

const CODE = /\.(?:[cm]?[jt]sx?|svelte)$/u;
const STEM = /(?:\.d)?\.[cm]?[jt]sx?$/u;
const SPECIFIER =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*|<reference\s+path=)["']([^"'\n]+)["']/gu;
const DECLARATIONS = /\.d\.(?:\w+\.)?[cm]?ts$/u;

/** A route's module whose load SvelteKit types its page and every route under it by, in the `$types` it generates beside each. */
const LOADS = /\/\+(?:page|layout)(?:\.server)?\.ts$/u;
const GENERATED = "./$types";
/** Whether `reader`'s generated types are read off the route module at `path`. */
const isLoadedBy = (reader: string, path: string): boolean =>
  LOADS.test(path) && `${dirname(reader)}/`.startsWith(`${dirname(path)}/`);

/** The specifiers a file's text names. */
const specifiersIn = (text: string): string[] =>
  [...text.matchAll(SPECIFIER)].map(([, specifier]) => specifier as string);

/** A path as its importers name it: without the extension an import may leave off. */
const stemOf = (path: string): string => path.replace(STEM, "");

/** Each file's specifiers, and each file's importers, read off the tree's text. */
export interface Imports {
  importersOf: (path: string) => string[];
  specifiers: Map<string, string[]>;
}

export const importsAmong = async (
  files: readonly string[]
): Promise<Imports> => {
  const importers = new Map<string, Set<string>>();
  const specifiers = new Map<string, string[]>();
  await Promise.all(
    files
      .filter((path) => CODE.test(path))
      .map(async (file) => {
        const text = await Bun.file(join(ROOT, file))
          .text()
          .catch(() => "");
        const named = specifiersIn(text);
        for (const specifier of named) {
          const target = targetOf(file, specifier);
          if (target) {
            const stem = stemOf(target);
            const set = importers.get(stem) ?? new Set();
            set.add(file);
            importers.set(stem, set);
          }
        }
        specifiers.set(file, named);
      })
  );
  const generated = [...specifiers].flatMap(([file, named]) =>
    named.includes(GENERATED) ? [file] : []
  );
  const importersOf = (path: string): string[] => {
    const stem = stemOf(path);
    return [
      ...generated.filter((file) => isLoadedBy(file, path)),
      ...(importers.get(stem) ?? []),
      ...(basename(stem) === "index"
        ? (importers.get(dirname(stem)) ?? [])
        : []),
    ];
  };
  return { importersOf, specifiers };
};

/** `starts` and every file that imports one of them, however far up, among those `within` keeps. */
const importedBy = (
  starts: Iterable<string>,
  { importersOf }: Imports,
  within: (path: string) => boolean = () => true
): Set<string> => {
  const reached = new Set([...starts].filter(within));
  for (const path of reached) {
    for (const importer of importersOf(path)) {
      if (within(importer)) {
        reached.add(importer);
      }
    }
  }
  return reached;
};

/** A route's own options, which hold for every file under it. */
const ROUTE = /\/\+(?:page|layout)\.ts$/u;
/** A name a file hands on from another module. */
const HANDS_ON = /\bexport\s*(?:\*|\{[^}]*\})[^;"']*\bfrom\b/u;
/** A value a file exports by name: what an importer can read it as. */
const EXPORTS_BY_NAME = /\bexport\s+(?:const|let|(?:async\s+)?function|\{)/u;

/**
 * Every file whose verdict a rule that reads other files (lint/design) may
 * give otherwise once `changed` differ from `base`, among those `within`
 * keeps. Such a rule judges a file by what it reads of others, in two ways:
 *
 * - by what the file imports, however far down: so each importer of a changed
 *   file is judged, however far up. A route's options reach what stands under
 *   it, which imports nothing of them;
 * - by how its own importers read what it exports (a class list one lays on
 *   an element, a context one provides), through any module that hands the
 *   name on. What an importer does with a name follows from what it imports in
 *   turn. So each file one of those judged imports is judged too, where it
 *   exports a value by name, and so is one a changed file imported at `base`,
 *   as its last reader may be what the change took away.
 */
export const judgedAcross = (
  base: string,
  changed: readonly string[],
  files: readonly string[],
  imports: Imports,
  within: (path: string) => boolean
): Set<string> => {
  const present = new Set(files);
  const before = textsAt(
    ROOT,
    changed.filter(within).map((path) => `${base}:${path}`)
  );
  const importedFrom = (path: string): string[] =>
    [
      ...(imports.specifiers.get(path) ?? []),
      ...specifiersIn(before.get(`${base}:${path}`) ?? ""),
    ].flatMap((specifier) => {
      const target = targetOf(path, specifier);
      const file = target && fileAt(target, present);
      return file && within(file) ? [file] : [];
    });
  const under = changed
    .filter((path) => ROUTE.test(path))
    .map((path) => `${dirname(path)}/`);
  const judged = importedBy(
    [
      ...changed,
      ...files.filter((path) =>
        under.some((folder) => path.startsWith(folder))
      ),
    ],
    imports,
    within
  );
  const read = new Set([...judged].flatMap(importedFrom));
  // A set hands on what is added to it as it is walked.
  for (const path of read) {
    const text = textNow(path) ?? "";
    if (HANDS_ON.test(text)) {
      for (const further of importedFrom(path)) {
        read.add(further);
      }
    }
    if (EXPORTS_BY_NAME.test(text)) {
      judged.add(path);
    }
  }
  return judged;
};

const textNow = (path: string): string | undefined =>
  existsSync(join(ROOT, path))
    ? readFileSync(join(ROOT, path), "utf8")
    : undefined;
const shapes = new Map<string, Shape | undefined>();
/** The shape of the file at `path`, read once a run. */
const shapeNow = (path: string): Shape | undefined => {
  if (!shapes.has(path)) {
    const text = textNow(path);
    shapes.set(path, text === undefined ? undefined : shapeOf(path, text));
  }
  return shapes.get(path);
};

/** The stem of the file each specifier of each folder names. */
const stems = new Map<string, string | undefined>();
/** Whether `specifier`, written in `importer`, names the file at `path`. */
const lands = (importer: string, specifier: string, path: string): boolean => {
  if (specifier === GENERATED) {
    return isLoadedBy(importer, path);
  }
  const stem = stemOf(path);
  const key = `${dirname(importer)}\0${specifier}`;
  if (!stems.has(key)) {
    const at = targetOf(importer, specifier);
    stems.set(key, at === undefined ? undefined : stemOf(at));
  }
  const named = stems.get(key);
  return named !== undefined && (named === stem || `${named}/index` === stem);
};

/** Whether a text says one of `words`, each as a word of its own. */
const saying = (words: readonly string[]): ((text: string) => boolean) => {
  const any = new RegExp(
    `(?<![\\w$])(?:${words.map((word) => RegExp.escape(word)).join("|")})(?![\\w$])`,
    "u"
  );
  return (text) => any.test(text);
};

/** Whether `names` holds one of `moved`: either may be every name at once. */
const meets = (names: readonly string[], moved: ReadonlySet<string>): boolean =>
  moved.size > 0 &&
  (moved.has(EVERY) || names.some((name) => name === EVERY || moved.has(name)));

/** The names whose type `is` may give otherwise than `was` did: added, gone or of another text. */
const movedNames = (
  was: Shape | undefined,
  is: Shape | undefined
): Set<string> => {
  const names = [was, is].flatMap((shape) => Object.keys(shape?.names ?? {}));
  return new Set([
    // Another `export *`, and any name at all may be another's.
    ...(was?.stars.join() === is?.stars.join() ? [] : [EVERY]),
    ...names.filter((name) => was?.names[name]?.text !== is?.names[name]?.text),
  ]);
};

/** The names of the file at `path` whose types follow from a module `isMoved` says moved. */
const namesReading = (
  path: string,
  isMoved: (specifier: string) => boolean
): Set<string> => {
  const { names, stars } = shapeNow(path) ?? { names: {}, stars: [EVERY] };
  return new Set([
    ...Object.entries(names).flatMap(([name, { uses }]) =>
      Object.keys(uses).some(isMoved) ? [name] : []
    ),
    // Which names a module handed on whole has is not known here.
    ...(stars.some((star) => star === EVERY || isMoved(star)) ? [EVERY] : []),
  ]);
};

/** What `reader` reads of a file whose `names` moved: whether it reads any, and its own names whose types follow from one. */
const readBy = (
  reader: string,
  path: string,
  names: ReadonlySet<string>
): { names: ReadonlySet<string>; reads: boolean } => {
  const shape = shapeNow(reader);
  if (!shape) {
    return { names: new Set([EVERY]), reads: true };
  }
  const reads = (uses: Record<string, string[]>): boolean =>
    Object.entries(uses).some(
      ([specifier, used]) =>
        lands(reader, specifier, path) &&
        // Its generated types are named by SvelteKit, after no name of the module's.
        (specifier === GENERATED || meets(used, names))
    );
  return {
    names: new Set([
      ...Object.entries(shape.names).flatMap(([name, { uses }]) =>
        reads(uses) ? [name] : []
      ),
      ...(shape.stars.some((star) => lands(reader, star, path)) ? names : []),
    ]),
    reads: reads(shape.imports),
  };
};

/** Those of `files` that say one of `words`, each with its own names that do. */
const readersOf = (
  words: readonly string[],
  files: readonly string[]
): [string, ReadonlySet<string>][] => {
  const says = saying(words);
  return files
    .filter((path) => CODE.test(path) && says(textNow(path) ?? ""))
    .map((path) => [
      path,
      new Set(
        Object.entries(shapeNow(path)?.names ?? {}).flatMap(
          ([name, { text }]) => (says(text) ? [name] : [])
        )
      ),
    ]);
};

/** Each of `changed` with its names whose types moved since `base`. */
const movedSince = (
  base: string,
  changed: readonly string[]
): [string, ReadonlySet<string>][] => {
  const at = (path: string): string => `${base}:${path}`;
  const before = textsAt(
    ROOT,
    changed.filter((path) => CODE.test(path)).map(at)
  );
  return changed.map((path) => {
    if (!CODE.test(path)) {
      return [path, new Set([EVERY])];
    }
    const was = before.get(at(path));
    return [
      path,
      movedNames(
        was === undefined ? undefined : shapeOf(path, was),
        shapeNow(path)
      ),
    ];
  });
};

/**
 * Every file whose own types may read otherwise than at `base`: each of
 * `changed`, and each one that reads a name whose type moved, from an
 * installed package `isMoved` says did, from a file whose text moved it or
 * from one that hands it on, however far up. Every file when `changed` changed what is declared for files that do not import
 * it.
 */
export const retyped = (
  base: string,
  changed: readonly string[],
  files: readonly string[],
  imports: Imports,
  isMoved: (specifier: string) => boolean
): Set<string> | "everything" => {
  const reached = new Set(changed);
  const moved = new Map<string, Set<string>>();
  const queue: string[] = [];
  const move = (path: string, names: ReadonlySet<string>): void => {
    const known = moved.get(path) ?? new Set();
    if ([...names].some((name) => !known.has(name))) {
      moved.set(path, new Set([...known, ...names]));
      queue.push(path);
    }
  };
  /** The files whose programs hold what `path` declares for every file: its package's, and those of each package that imports it. */
  const seeing = (path: string): string[] => {
    const packages = new Set(
      [path, ...importedBy([path], imports)].map((file) => packageOf(file).dir)
    );
    return files.filter((file) => packages.has(packageOf(file).dir));
  };
  for (const [path, names] of movedSince(base, changed)) {
    if (names.size > 0 && DECLARATIONS.test(path)) {
      return "everything";
    }
    move(path, names);
  }
  for (const [path, named] of imports.specifiers) {
    if (named.some(isMoved)) {
      reached.add(path);
      move(path, namesReading(path, isMoved));
    }
  }
  for (let path = queue.pop(); path !== undefined; path = queue.pop()) {
    const names = moved.get(path) as Set<string>;
    // What it declares for every file is read by a file that says it.
    const words = [...names].flatMap((name) =>
      name.startsWith(AMBIENT) ? [name.slice(AMBIENT.length)] : []
    );
    if (words.includes(EVERY)) {
      return "everything";
    }
    for (const [reader, own] of readersOf(
      words,
      words.length > 0 ? seeing(path) : []
    )) {
      reached.add(reader);
      move(reader, own);
    }
    for (const importer of imports.importersOf(path)) {
      const read = readBy(importer, path, names);
      if (read.reads) {
        reached.add(importer);
      }
      move(importer, read.names);
    }
  }
  return reached;
};
