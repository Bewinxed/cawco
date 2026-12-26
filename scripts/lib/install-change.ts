/**
 * What a change of the lockfile changes, package by package, for check.ts:
 * which linter runs over everything, and which files' types may read
 * otherwise. It is read off `bun.lock` and the patches as the base and the
 * tree have them, each package by the name it is loaded by: its entries (its
 * version, its dependencies, its hash) and its patch's text.
 *
 * Every version of one name counts as one, and a dependency of any kind as
 * loaded, so what is said to be unchanged is, and the rest may be: where the
 * two lockfiles do not say (one that does not read, another layout of the
 * install), every package is changed.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { textsAt } from "../../packages/hub/scripts/git-texts";
import { INSTALL_READS } from "./installed";
import { ROOT } from "./repo-files";

const LOCKFILE = "bun.lock";
/** What an install reads that names no package it changes: how it lays them out. */
const LAYOUT = "bunfig.toml";

/** One lockfile's packages, by the name each is loaded by. */
interface Locked {
  /** Everything it says of each name, and the text of its patches. */
  content: Map<string, string>;
  /** The names each loads. */
  loads: Map<string, Set<string>>;
  /** The names each is published by, where it is loaded by another (`npm:`). */
  published: Map<string, Set<string>>;
  /** What the lockfile says apart from its packages. */
  rest: string;
}

interface Entry {
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

interface Lockfile {
  packages: Record<string, (Entry | string)[]>;
  patchedDependencies?: Record<string, string>;
}

/** The last package a lockfile's key names (`vite/@types/node`: the one `vite` loads). */
const LOADED_AS = /(?:^|\/)((?:@[^/]+\/)?[^/@][^/]*)$/u;
/** The package an entry is (`@scope/name@1.2.3`). */
const PUBLISHED = /^((?:@[^/]+\/)?[^@]+)@(?!workspace:)/u;

const lockedAt = (
  text: string | undefined,
  patchText: (path: string) => string | undefined
): Locked | undefined => {
  if (text === undefined) {
    return;
  }
  const {
    packages,
    patchedDependencies = {},
    ...rest
  } = Bun.JSONC.parse(text) as Lockfile & Record<string, unknown>;
  const locked: Locked = {
    content: new Map(),
    loads: new Map(),
    published: new Map(),
    // What a workspace asks for and an override replaces show in the packages.
    rest: JSON.stringify({ ...rest, overrides: null, workspaces: null }),
  };
  for (const [key, entry] of Object.entries(packages).sort()) {
    const as = LOADED_AS.exec(key)?.[1];
    const ident = String(entry[0]);
    const published = PUBLISHED.exec(ident)?.[1];
    if (!(as && published)) {
      // One of the repository's own.
      continue;
    }
    const patch = patchedDependencies[ident];
    locked.content.set(
      as,
      [
        locked.content.get(as) ?? "",
        key,
        JSON.stringify(entry),
        patch ? (patchText(patch) ?? "gone") : "",
      ].join("\n")
    );
    const loads = locked.loads.get(as) ?? new Set();
    const said = entry.find((part): part is Entry => typeof part === "object");
    for (const name of [
      ...Object.keys(said?.dependencies ?? {}),
      ...Object.keys(said?.optionalDependencies ?? {}),
      ...Object.keys(said?.peerDependencies ?? {}),
    ]) {
      loads.add(name);
    }
    locked.loads.set(as, loads);
    locked.published.set(
      as,
      (locked.published.get(as) ?? new Set()).add(published)
    );
  }
  return locked;
};

/** What the change did to the installed packages. */
export interface InstallChange {
  /** The packages whose own entries or patches differ. */
  changed: ReadonlySet<string>;
  /** Those, and each package that loads one of them, however far up. */
  moved: ReadonlySet<string>;
  /** Whether `name` is a package of either lockfile. */
  names: (name: string) => boolean;
  /** The names `name` is published by. */
  published: (name: string) => readonly string[];
  /** `names` and every package they load, however far down. */
  withLoaded: (names: Iterable<string>) => Set<string>;
}

const UNCHANGED: InstallChange = {
  changed: new Set(),
  moved: new Set(),
  names: () => false,
  published: () => [],
  withLoaded: (names) => new Set(names),
};

/** Whether an install reads `path`. */
const isInstallRead = (path: string): boolean =>
  path === LAYOUT ||
  INSTALL_READS.some((read) =>
    read.endsWith("/") ? path.startsWith(read) : path === read
  );

/** What `changed` did to the installed packages since `base`; "everything" where that can't be told. */
export const installChange = (
  base: string,
  changed: readonly string[]
): InstallChange | "everything" => {
  const reads = changed.filter(isInstallRead);
  if (reads.length === 0) {
    return UNCHANGED;
  }
  const at = (path: string): string => `${base}:${path}`;
  const before = textsAt(ROOT, [LOCKFILE, ...reads].map(at));
  const textNow = (path: string): string | undefined =>
    existsSync(join(ROOT, path))
      ? readFileSync(join(ROOT, path), "utf8")
      : undefined;
  // A patch the change left alone is the tree's in both.
  const was = lockedAt(before.get(at(LOCKFILE)), (path) =>
    before.has(at(path)) ? before.get(at(path)) : textNow(path)
  );
  const is = lockedAt(textNow(LOCKFILE), textNow);
  if (!(was && is) || was.rest !== is.rest || reads.includes(LAYOUT)) {
    return "everything";
  }
  const all = new Set([...was.content.keys(), ...is.content.keys()]);
  const differ = new Set(
    [...all].filter((name) => was.content.get(name) !== is.content.get(name))
  );
  const loadsOf = (name: string): string[] => [
    ...(was.loads.get(name) ?? []),
    ...(is.loads.get(name) ?? []),
  ];
  const withLoaded = (names: Iterable<string>): Set<string> => {
    const loaded = new Set(names);
    // A set hands on what is added to it as it is walked.
    for (const name of loaded) {
      for (const further of loadsOf(name)) {
        loaded.add(further);
      }
    }
    return loaded;
  };
  const loadedBy = new Map<string, string[]>();
  for (const name of all) {
    for (const loaded of loadsOf(name)) {
      loadedBy.set(loaded, [...(loadedBy.get(loaded) ?? []), name]);
    }
  }
  const moved = new Set(differ);
  for (const name of moved) {
    for (const holder of loadedBy.get(name) ?? []) {
      moved.add(holder);
    }
  }
  return {
    changed: differ,
    moved,
    names: (name) => all.has(name),
    published: (name) => [
      ...new Set([
        ...(was.published.get(name) ?? []),
        ...(is.published.get(name) ?? []),
      ]),
    ],
    withLoaded,
  };
};

/** The package a specifier names (`svelte/compiler`: `svelte`), whatever stands before it as a path into `node_modules`. */
const PACKAGE = /^(?:.*node_modules\/)?((?:@[\w.-]+\/)?[\w.-]+)(?:\/.*)?$/u;
export const packageNamed = (specifier: string): string | undefined =>
  PACKAGE.exec(specifier)?.[1];

const LITERAL = /(["'`])((?:(?!\1)[^\\\n])+)\1/gu;
/** What a stylesheet loads: an at-rule's own string. */
const LOADED_BY_SHEET =
  /@(?:config|import|plugin|reference|source)\s+(?:url\()?(["'])([^"'\n]+)\1/gu;
const SHEET = /\.css$/u;
/**
 * Every package of `install` the file at `path` may load: in a stylesheet,
 * what its at-rules name; in a script, any string that is one's name or a
 * path into it, as one can be imported, resolved or opened by a name worked
 * out from it.
 */
export const packagesLoadedBy = (
  path: string,
  install: InstallChange
): string[] =>
  [
    ...readFileSync(join(ROOT, path), "utf8").matchAll(
      SHEET.test(path) ? LOADED_BY_SHEET : LITERAL
    ),
  ].flatMap(([, , said]) => {
    const name = packageNamed(said as string);
    return name && install.names(name) ? [name] : [];
  });

/* ---------------------------------------------------------- their types */

/** The packages whose types a file reads and imports none of: what svelte2tsx and SvelteKit write into it, and the compiler's own. */
const WRITTEN_IN = ["@sveltejs/kit", "svelte", "typescript", "vite"];
/** Where the isolated install keeps each package, its slash a `+`. */
const STORE = join(ROOT, "node_modules/.bun");
const DECLARES_FOR_ALL = /\bdeclare\s+(?:global|module)\b/u;

/** Whether an installed package published as `name` declares anything for files that do not import it; one not installed here declares nothing. */
const declaresForAll = (name: string): boolean => {
  const declarations = new Bun.Glob(
    `${name.replace("/", "+")}@*/node_modules/${name}/**/*.d.{ts,mts,cts}`
  );
  for (const file of declarations.scanSync({
    cwd: STORE,
    followSymlinks: true,
  })) {
    if (DECLARES_FOR_ALL.test(readFileSync(join(STORE, file), "utf8"))) {
      return true;
    }
  }
  return false;
};

const TSCONFIG = /(?:^|\/)tsconfig[^/]*\.json$/u;
const CODE = /\.(?:[cm]?tsx?|svelte)$/u;
const REFERENCED = /^\/\/\/\s*<reference\s+types=["']([^"']+)["']/gmu;

/** The packages `files` name for their types alone: a `tsconfig.json`'s `types`, and a `<reference types>`. */
const namedForTypes = (files: readonly string[]): string[] =>
  files
    .filter((path) => TSCONFIG.test(path) || CODE.test(path))
    .flatMap((path) => {
      const text = readFileSync(join(ROOT, path), "utf8");
      return TSCONFIG.test(path)
        ? ((Bun.JSONC.parse(text) as { compilerOptions?: { types?: string[] } })
            .compilerOptions?.types ?? [])
        : [...text.matchAll(REFERENCED)].map(([, name]) => name as string);
    })
    .flatMap((specifier) => packageNamed(specifier) ?? []);

/**
 * Whether a package `install` moved types files that do not import it.
 * `imported` names the packages the code imports, and `files` are the tree's.
 */
export const typesEveryFile = (
  install: InstallChange,
  imported: readonly (string | undefined)[],
  files: readonly string[]
): boolean => {
  if (install.moved.size === 0) {
    return false;
  }
  if (!existsSync(STORE)) {
    return true;
  }
  const forAll = new Set([...WRITTEN_IN, ...namedForTypes(files)]);
  const inPrograms = install.withLoaded([
    ...imported.filter((name) => name !== undefined),
    ...forAll,
  ]);
  return [...install.moved].some(
    (name) =>
      forAll.has(name) ||
      name.startsWith("@types/") ||
      (inPrograms.has(name) && install.published(name).some(declaresForAll))
  );
};

/* ---------------------------------------------------------- a manifest */

/** The fields that name the packages a workspace asks for: what each installs is the lockfile's to say. */
const ASKS = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
  "peerDependencies",
] as const;
/** The fields the lockfile holds too, and those that decide no file's meaning. */
const LOCKED_TOO = [
  "overrides",
  "patchedDependencies",
  "scripts",
  "trustedDependencies",
  "version",
];

type Manifest = Record<string, unknown>;

/** How a workspace's manifest differs from its own at the base. */
export interface ManifestChange {
  /** The packages it names: what its files may import. */
  asks: boolean;
  /** Anything else of it: its exports, its imports, its name. */
  itself: boolean;
}

export const manifestChange = (base: string, path: string): ManifestChange => {
  const before = textsAt(ROOT, [`${base}:${path}`]).get(`${base}:${path}`);
  if (before === undefined || !existsSync(join(ROOT, path))) {
    return { asks: true, itself: true };
  }
  const was = JSON.parse(before) as Manifest;
  const is = JSON.parse(readFileSync(join(ROOT, path), "utf8")) as Manifest;
  const asked = (manifest: Manifest): string =>
    JSON.stringify(
      ASKS.map((field) => Object.keys(manifest[field] ?? {}).sort())
    );
  const own = (manifest: Manifest): string =>
    JSON.stringify(
      Object.entries(manifest).filter(
        ([field]) => ![...ASKS, ...LOCKED_TOO].includes(field)
      )
    );
  return { asks: asked(was) !== asked(is), itself: own(was) !== own(is) };
};
