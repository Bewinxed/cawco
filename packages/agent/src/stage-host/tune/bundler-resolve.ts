/**
 * Imports resolved as a project's own bundler resolves them, for the stage
 * of a project with no Vite toolchain (the tune-only stage, host.ts): with
 * enhanced-resolve, webpack's resolver (oxc-resolver, Rolldown's, is its
 * port, but a native addon the bundled stage host can't carry), given
 * the project's `tsconfig` (or `jsconfig`) `paths`, its packages' `exports`
 * under a browser bundle's conditions, and the aliases its bundler's own
 * config adds.
 *
 * Next's aliases are read from its config, as `next dev` loads it for the
 * development server (`turbopack.resolveAlias`, exact keys). An alias that
 * can't be read for certain (a wildcard key, a `webpack` function, which
 * may alias anything, a bundler config this doesn't read) leaves every
 * import that isn't relative unresolved: a reach through one is open
 * rather than guessed.
 */

import nodeFs, { existsSync, readdirSync } from "node:fs";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { CachedInputFileSystem, ResolverFactory } from "enhanced-resolve";

/** An import resolved to its file on disk; null where it resolves to none, or can't be resolved for certain. */
export type BundlerResolve = (
  source: string,
  importer: string
) => Promise<string | null>;

/** The extensions a bundler tries for an import that names none, a component's first. */
const EXTENSIONS = [".tsx", ".ts", ".jsx", ".js", ".mjs", ".cjs", ".json"];
/** The conditions a client bundle resolves `exports` under (Next's browser build, webpack's and Turbopack's alike). */
const CONDITIONS = ["browser", "import", "module", "development", "default"];
const MAIN_FIELDS = ["browser", "module", "main"];
/** How long a read directory or file stays in the resolver's cache, ms: a trace's own walk, not across edits. */
const CACHE_MS = 4000;

const NEXT_CONFIG = /^next\.config\.(?:[cm]?[jt]s)$/u;
/** Bundler configs that may alias imports, whose aliases this doesn't read. */
const UNREAD_CONFIG =
  /^(?:webpack|rspack|rsbuild|parcel|esbuild)\.config\.(?:[cm]?[jt]s|json)$|^\.parcelrc$/u;
const TSCONFIGS = ["tsconfig.json", "jsconfig.json"];
/** Next's name of the phase `next dev` loads its config for. */
const DEV_PHASE = "phase-development-server";
const RELATIVE = /^\.{1,2}(?:\/|$)/u;

/** A bundler config's aliases: exact import names to files or packages; or why they can't be read for certain. */
type Aliases =
  { kind: "read"; aliases: Record<string, string> } | { kind: "unread" };

/** What `next dev` loads from a Next config: the object, or what its function gives for the development server. */
async function nextConfigOf(file: string): Promise<unknown> {
  const loaded = (await import(pathToFileURL(file).href)) as {
    default?: unknown;
  };
  const config = loaded.default ?? loaded;
  return typeof config === "function"
    ? await (config as (phase: string, context: object) => unknown)(DEV_PHASE, {
        defaultConfig: {},
      })
    : config;
}

/** A Turbopack alias's target for the browser: a path or package, or a conditional one's `browser` (else `default`). */
function aliasTarget(value: unknown): string | null {
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "object" && value !== null) {
    const one = value as Record<string, unknown>;
    return aliasTarget(one.browser ?? one.default);
  }
  return null;
}

/** A Next config's aliases, read: Turbopack's `resolveAlias` with exact keys; unread where it has a `webpack` function or a key or target this can't take for certain. */
async function nextAliases(root: string, file: string): Promise<Aliases> {
  const config = (await nextConfigOf(file)) as {
    experimental?: { turbo?: { resolveAlias?: unknown } };
    turbopack?: { resolveAlias?: unknown };
    webpack?: unknown;
  } | null;
  if (typeof config?.webpack === "function") {
    return { kind: "unread" };
  }
  const declared =
    config?.turbopack?.resolveAlias ??
    config?.experimental?.turbo?.resolveAlias ??
    {};
  const aliases: Record<string, string> = {};
  for (const [key, value] of Object.entries(declared as object)) {
    const target = aliasTarget(value);
    if (key.includes("*") || target === null || target.includes("*")) {
      return { kind: "unread" };
    }
    // An exact key (`foo$`), its target a path from the root or a package's name.
    aliases[`${key}$`] = RELATIVE.test(target) ? resolve(root, target) : target;
  }
  return { kind: "read", aliases };
}

/** The aliases the bundler config in `root` adds: Next's read; none where it has none; unread for any other bundler's. */
async function aliasesAt(root: string): Promise<Aliases> {
  const names = readdirSync(root);
  if (names.some((name) => UNREAD_CONFIG.test(name))) {
    return { kind: "unread" };
  }
  const next = names.find((name) => NEXT_CONFIG.test(name));
  if (!next) {
    return { kind: "read", aliases: {} };
  }
  try {
    return await nextAliases(root, join(root, next));
  } catch {
    // A config that doesn't load here can't be read for certain.
    return { kind: "unread" };
  }
}

/** The TypeScript config nearest `dir`, from it up to `root`; null where none is. */
function tsconfigFor(root: string, dir: string): string | null {
  for (let at = dir; ; at = dirname(at)) {
    const found = TSCONFIGS.map((name) => join(at, name)).find((one) =>
      existsSync(one)
    );
    if (found) {
      return found;
    }
    if (at === root || !at.startsWith(`${root}${sep}`)) {
      return null;
    }
  }
}

/** The resolver of the project at `root`, as its bundler resolves: once per stage, its config's aliases read at its start. */
export async function bundlerResolver(root: string): Promise<BundlerResolve> {
  const aliases = await aliasesAt(root);
  const fileSystem = new CachedInputFileSystem(nodeFs, CACHE_MS);
  const make = (tsconfig: string | null) =>
    ResolverFactory.createResolver({
      fileSystem,
      useSyncFileSystemCalls: true,
      extensions: EXTENSIONS,
      conditionNames: CONDITIONS,
      mainFields: MAIN_FIELDS,
      alias: aliases.kind === "read" ? aliases.aliases : {},
      ...(tsconfig
        ? { tsconfig: { configFile: tsconfig, references: "auto" as const } }
        : {}),
    });
  const resolvers = new Map<string, ReturnType<typeof make>>();
  return (source, importer) => {
    if (
      aliases.kind === "unread" &&
      !(RELATIVE.test(source) || isAbsolute(source))
    ) {
      return Promise.resolve(null);
    }
    const dir = dirname(importer);
    const tsconfig = tsconfigFor(root, dir);
    const key = tsconfig ?? "";
    let resolver = resolvers.get(key);
    if (!resolver) {
      resolver = make(tsconfig);
      resolvers.set(key, resolver);
    }
    try {
      const found = resolver.resolveSync({}, dir, source);
      return Promise.resolve(found && existsSync(found) ? found : null);
    } catch {
      return Promise.resolve(null);
    }
  };
}
