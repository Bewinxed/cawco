/**
 * A project's own copy of a package, found the way its own toolchain would
 * load it: the stage host's (host.ts) and a CawCo-started preview's
 * (preview-host/host.ts), each loading the project's Vite, Astro, Nuxt,
 * Rsbuild or Vue compiler rather than one of CawCo's.
 */
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

/** An export map entry's file for an ES import: a string, or its `import` (then `default`) condition's. */
const importOf = (entry: unknown): string | undefined => {
  if (typeof entry === "string") {
    return entry;
  }
  if (typeof entry !== "object" || entry === null) {
    return undefined;
  }
  const imported = "import" in entry ? entry.import : undefined;
  const fallback = "default" in entry ? entry.default : undefined;
  return importOf(imported ?? fallback);
};

/** An export map's entry for `subpath`; undefined where the map is none. */
const exportedAs = (exports: unknown, subpath: string): unknown =>
  typeof exports === "object" && exports !== null
    ? Reflect.get(exports, subpath)
    : undefined;

/** A package's file for an ES import of its `subpath`, by its manifest's export map, else its `module` or `main` for its root. */
export function entryOf(
  manifest: { exports?: unknown; main?: string; module?: string },
  subpath: string
): string | undefined {
  const { exports } = manifest;
  // `"exports": "./x.js"` or a conditions object: sugar for `".": …`.
  const sugar =
    typeof exports === "string" ||
    (exports &&
      !Object.keys(exports).some((key: string) => key.startsWith(".")));
  if (subpath !== ".") {
    return sugar ? undefined : importOf(exportedAs(exports, subpath));
  }
  return (
    importOf(sugar ? exports : exportedAs(exports, ".")) ??
    manifest.module ??
    manifest.main
  );
}

/** A project's own copy of a package: the file an ES import of it loads, and its version. */
export interface ProjectPackage {
  href: string;
  version: string;
}

/** Package `name`'s folder as code in `from` finds it, its links followed, so what it imports is found beside it: from there up, as Node walks (a workspace's packages hoist; Node takes `import.meta.resolve`'s parent only behind a flag). */
export function packageFolder(from: string, name: string): string {
  for (let dir = from; ; dir = dirname(dir)) {
    const folder = join(dir, "node_modules", name);
    if (existsSync(join(folder, "package.json"))) {
      return realpathSync(folder);
    }
    if (dirname(dir) === dir) {
      throw new Error(`${name} is not installed under ${from}`);
    }
  }
}

/** What an ES import of the package in `folder` (its `subpath` export: `nuxt/kit` is `nuxt`'s `./kit`) loads, and its version. */
export function packageEntry(folder: string, subpath = "."): ProjectPackage {
  const manifest = JSON.parse(
    readFileSync(join(folder, "package.json"), "utf8")
  );
  const entry = entryOf(manifest, subpath);
  if (!entry) {
    throw new Error(`${manifest.name} exports no ${subpath} in ${folder}`);
  }
  return {
    href: pathToFileURL(join(folder, entry)).href,
    version: String(manifest.version),
  };
}

/** The copy of `name` (its `subpath` export) a project at `root` imports. */
export const projectPackageFrom = (
  root: string,
  name: string,
  subpath?: string
): ProjectPackage => packageEntry(packageFolder(root, name), subpath);
