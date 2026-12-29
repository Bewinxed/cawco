/**
 * Imports and exports: an imported name followed, with the project's own
 * resolver, to the binding that defines it in a project file, or to a
 * package's export. A package is named by the `name` in its own
 * package.json (an alias such as `"tailwind-merge": "npm:cn"` is the
 * package it really is) and the subpath of its `exports` the file stands
 * under, never by the local name a file imports it as (plan 3.4, C8).
 *
 * On a stage, Vite's resolver answers a package with the file its
 * dependency optimizer prebundled (`<cacheDir>/deps/clsx.js`), which no
 * package.json names; it is mapped back to the file it was built from by
 * the optimizer's `_metadata.json` beside it (C6 D6).
 */

import { existsSync, statSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { COMPONENT_FILE } from "@cawco/core/tune-files";
import { Effect, Option, Schema } from "effect";
import { type Code, type Node, nameOf, nodeAt, nodesAt } from "../source";
import { sourceText } from "../text";
import { TuneProject } from "./project";
import { callKindOf } from "./tables";

/** A package's export: the package as it names itself, the subpath, the export's name. */
export interface PackageExport {
  /** The file of the installed package an import of it loads, absolute. */
  file: string;
  name: string;
  package: string;
  /** `.` for the package's main entry, else `./lite`, `./config`. */
  subpath: string;
}

/** What an imported name is. */
export type Exported =
  /** A binding a project file defines (`default` for its default export). */
  | { code: Code; kind: "binding"; name: string }
  /** A component file's default: a `.svelte`, `.vue` or `.astro` file's. */
  | { code: Code; kind: "component" }
  /** A module's namespace (`import * as ns`). */
  | { code: Code; kind: "module" }
  | { kind: "package"; of: PackageExport }
  /** What the walk can't follow, and why. */
  | { kind: "unresolved"; why: string };

/** How deep re-exports are followed before a name is called unresolved: past any barrel a project writes. */
const REEXPORT_DEPTH = 12;

const NODE_MODULES = "/node_modules/";
/** A file whose default export is the component it writes: Svelte's, Vue's, Astro's. */
const OPTIMIZER_METADATA = "_metadata.json";

/** Vite's optimizer metadata, by its deps dir: each prebundled file's source, kept while the file's modified time holds. */
const optimizerKept = new Map<
  string,
  { mtime: number; sources: Map<string, string> }
>();

/** What the walk reads of Vite's `_metadata.json`: each prebundled file and the file it was built from. */
const OptimizerMetadata = Schema.Struct({
  optimized: Schema.optional(
    Schema.Record(
      Schema.String,
      Schema.Struct({
        file: Schema.optional(Schema.String),
        src: Schema.optional(Schema.String),
      })
    )
  ),
});
const decodeMetadata = Schema.decodeUnknownOption(
  Schema.fromJsonString(OptimizerMetadata)
);

/** What the walk reads of a package.json: its name and its `exports`. */
const Manifest = Schema.Struct({
  name: Schema.optional(Schema.String),
  exports: Schema.optional(Schema.Unknown),
});
const decodeManifest = Schema.decodeUnknownOption(
  Schema.fromJsonString(Manifest)
);

/** The prebundled files of a deps dir by name, each with the file it was built from, read from its `_metadata.json`. */
function sourcesIn(deps: string, metadata: string): Map<string, string> {
  const read = Option.getOrNull(decodeMetadata(sourceText(metadata)));
  const sources = new Map<string, string>();
  for (const one of Object.values(read?.optimized ?? {})) {
    if (one.file && one.src) {
      sources.set(one.file, resolve(deps, one.src));
    }
  }
  return sources;
}

/**
 * The file a prebundled dependency was built from (its `_metadata.json`'s
 * `optimized[*].src`); the file itself when it is no prebundle; null for a
 * prebundle the metadata doesn't name (the optimizer's run still going).
 */
function unbundled(file: string): string | null {
  const deps = dirname(file);
  const metadata = join(deps, OPTIMIZER_METADATA);
  if (!existsSync(metadata)) {
    return file;
  }
  const mtime = statSync(metadata).mtimeMs;
  let kept = optimizerKept.get(deps);
  if (kept?.mtime !== mtime) {
    kept = { mtime, sources: sourcesIn(deps, metadata) };
    optimizerKept.set(deps, kept);
  }
  return kept.sources.get(basename(file)) ?? null;
}

/** The subpath a bare specifier names (`tailwind-variants/lite` is `./lite`). */
function specifierSubpath(specifier: string): string {
  const parts = specifier.split("/");
  const skip = specifier.startsWith("@") ? 2 : 1;
  const rest = parts.slice(skip).join("/");
  return rest ? `./${rest}` : ".";
}

/** Every file path an `exports` value maps to, under any condition. */
const targetsOf = (value: unknown): string[] => {
  if (typeof value === "string") {
    return [value];
  }
  return value && typeof value === "object"
    ? Object.values(value).flatMap(targetsOf)
    : [];
};

/** The `exports` key whose target (under any condition) is `own`; null when none is. */
function subpathOf(exports: unknown, own: string): string | null {
  if (!exports || typeof exports !== "object") {
    return null;
  }
  const entries = Object.entries(exports as Record<string, unknown>);
  if (!entries.every(([key]) => key.startsWith("."))) {
    return targetsOf(exports).includes(own) ? "." : null;
  }
  for (const [key, value] of entries) {
    if (targetsOf(value).includes(own)) {
      return key;
    }
  }
  return null;
}

/** The package a resolved file belongs to: its package.json's name, and the export subpath that maps to the file. */
function packageOf(
  file: string,
  specifier: string
): Omit<PackageExport, "file" | "name"> | null {
  if (!file.includes(NODE_MODULES)) {
    return null;
  }
  for (let dir = dirname(file); dir.includes(NODE_MODULES);) {
    const manifest = join(dir, "package.json");
    const pkg = existsSync(manifest)
      ? Option.getOrNull(decodeManifest(sourceText(manifest)))
      : null;
    if (pkg?.name) {
      return {
        package: pkg.name,
        subpath:
          subpathOf(pkg.exports, `./${relative(dir, file)}`) ??
          specifierSubpath(specifier),
      };
    }
    dir = dirname(dir);
  }
  return null;
}

/** The name an import specifier imports: its own, `default`, or `*` for a namespace. */
export function importedName(specifier: Node): string {
  if (specifier.type === "ImportNamespaceSpecifier") {
    return "*";
  }
  const imported = nodeAt(specifier, "imported");
  return specifier.type === "ImportSpecifier"
    ? (nameOf(imported) ?? String(imported?.value))
    : "default";
}

/** The files a module's imports and re-exports name, a type's aside: what it runs with. */
export const importsOfModule = Effect.fnUntraced(function* (
  code: Code
): Effect.fn.Return<string[], never, TuneProject> {
  const project = yield* TuneProject;
  const sources = code.programs
    .flatMap((program) => nodesAt(program, "body"))
    .filter(
      (one) =>
        (one.type.startsWith("Import") || one.type.startsWith("Export")) &&
        one.importKind !== "type" &&
        one.exportKind !== "type"
    )
    .map((one) => nodeAt(one, "source")?.value)
    .filter((one) => typeof one === "string");
  const found = yield* Effect.forEach(new Set(sources), (source) =>
    project.resolve(source, code.file)
  );
  return found.flatMap((one) => (one && unbundled(one)) ?? []);
});

/** An import of `name` among a file's imports: its source, and the name it imports (`default`, `*` for a namespace). */
export function importOf(
  code: Code,
  name: string
): { imported: string; source: string } | null {
  for (const program of code.programs) {
    for (const statement of nodesAt(program, "body")) {
      if (statement.type !== "ImportDeclaration") {
        continue;
      }
      const specifier = nodesAt(statement, "specifiers").find(
        (one) => nameOf(nodeAt(one, "local")) === name
      );
      if (specifier) {
        return {
          source: String(nodeAt(statement, "source")?.value),
          imported: importedName(specifier),
        };
      }
    }
  }
  return null;
}

/** The names a declaration statement declares (`export const a = …, b = …`, `export function f`). */
const declaredNames = (declaration: Node): (string | null)[] =>
  declaration.type === "VariableDeclaration"
    ? nodesAt(declaration, "declarations").map((one) =>
        nameOf(nodeAt(one, "id"))
      )
    : [nameOf(nodeAt(declaration, "id"))];

/** What `source`'s export `name`, imported from file `importer`, is. */
export const imported = Effect.fnUntraced(function* (
  source: string,
  name: string,
  importer: string,
  depth = 0
): Effect.fn.Return<Exported, never, TuneProject> {
  if (depth > REEXPORT_DEPTH) {
    return { kind: "unresolved", why: `\`${name}\` is re-exported too deep` };
  }
  const project = yield* TuneProject;
  const found = yield* project.resolve(source, importer);
  if (!found) {
    return { kind: "unresolved", why: `"${source}" doesn't resolve` };
  }
  const target = unbundled(found);
  if (!target) {
    return {
      kind: "unresolved",
      why: `"${source}" is a prebundle Vite's optimizer hasn't named yet`,
    };
  }
  const pkg = packageOf(target, source);
  if (pkg && !(project.packages && callKindOf({ ...pkg, name }) === null)) {
    return { kind: "package", of: { ...pkg, file: target, name } };
  }
  const code = yield* project.read(target).pipe(
    Effect.map((read): Code | string => read),
    Effect.catchTag("SourceUnreadable", (error) =>
      Effect.succeed(error.message)
    )
  );
  if (typeof code === "string") {
    return { kind: "unresolved", why: code };
  }
  if (name === "*") {
    return { kind: "module", code };
  }
  return yield* exported(code, name, depth + 1);
});

/** What module `code` exports as `name`, following its re-exports. */
export const exported = Effect.fnUntraced(function* (
  code: Code,
  name: string,
  depth = 0
): Effect.fn.Return<Exported, never, TuneProject> {
  if (name === "default" && COMPONENT_FILE.test(code.file)) {
    return { kind: "component", code };
  }
  for (const program of code.programs) {
    for (const statement of nodesAt(program, "body")) {
      const hit = yield* inStatement(code, statement, name, depth);
      if (hit) {
        return hit;
      }
    }
  }
  return {
    kind: "unresolved",
    why: `${code.file} doesn't export \`${name}\``,
  };
});

/** Export `name` as an `export { … }` statement of `code` names it (re-exported `from` a module, or a local binding); null when it doesn't. */
const namedExport = Effect.fnUntraced(function* (
  code: Code,
  statement: Node,
  name: string,
  depth: number
): Effect.fn.Return<Exported | null, never, TuneProject> {
  const specifier = nodesAt(statement, "specifiers").find((one) => {
    const named = nodeAt(one, "exported");
    return (nameOf(named) ?? named?.value) === name;
  });
  if (!specifier) {
    return null;
  }
  const local = nodeAt(specifier, "local");
  const localName = nameOf(local) ?? String(local?.value);
  const source = nodeAt(statement, "source");
  if (typeof source?.value === "string") {
    return yield* imported(source.value, localName, code.file, depth);
  }
  const own = importOf(code, localName);
  return own
    ? yield* imported(own.source, own.imported, code.file, depth)
    : { kind: "binding", code, name: localName };
});

/** Export `name` as one top-level statement of `code` gives it; null when the statement doesn't export it. */
const inStatement = Effect.fnUntraced(function* (
  code: Code,
  statement: Node,
  name: string,
  depth: number
): Effect.fn.Return<Exported | null, never, TuneProject> {
  const source = nodeAt(statement, "source");
  if (statement.type === "ExportAllDeclaration") {
    const hit =
      typeof source?.value === "string" && !statement.exported
        ? yield* imported(source.value, name, code.file, depth)
        : null;
    // `export *` holds the name only when the module it re-exports does.
    return hit?.kind === "unresolved" ? null : hit;
  }
  if (statement.type === "ExportDefaultDeclaration") {
    return name === "default" ? { kind: "binding", code, name } : null;
  }
  if (statement.type !== "ExportNamedDeclaration") {
    return null;
  }
  const declaration = nodeAt(statement, "declaration");
  if (!declaration) {
    return yield* namedExport(code, statement, name, depth);
  }
  return declaredNames(declaration).includes(name)
    ? { kind: "binding", code, name }
    : null;
});
