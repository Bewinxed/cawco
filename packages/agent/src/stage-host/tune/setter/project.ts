/**
 * The project a setter is found in, as the stage host hands it to a trace
 * (trace.ts `TuneHost`): its root, its own Svelte, Vue and Astro compilers and PostCSS,
 * the resolver its Vite resolves imports with, and its Tailwind design
 * system loaded from the stylesheet that holds the page's utilities. Files
 * are read once and kept while their modified time holds (source.ts
 * `readCodeCached`).
 */

import { isAbsolute, join, resolve } from "node:path";
import { isMadeModule } from "@cawco/core/stage-tune";
import { Context, Effect, Layer, Option, Schema } from "effect";
import { fromPromise } from "../../../rejected";
import type { CssParse } from "../css-source";
import { type Code, codeOf, type Parsers, readCodeCached } from "../source";
import { type Tailwind, tailwindAt } from "../tailwind";
import { sourceText } from "../text";
import type { Merge } from "./merged";
import type { JsxClass } from "./tags";

/** A file the walk needs that can't be read or parsed. */
export class SourceUnreadable extends Schema.TaggedError<SourceUnreadable>()(
  "SourceUnreadable",
  { file: Schema.String, cause: Schema.Defect() }
) {
  override get message(): string {
    return this.cause instanceof Error
      ? `${this.file}: ${this.cause.message}`
      : `${this.file} can't be read`;
  }
}

/** The project's Tailwind could not be loaded from its stylesheet. */
export class TailwindUnloaded extends Schema.TaggedError<TailwindUnloaded>()(
  "TailwindUnloaded",
  { entry: Schema.String, cause: Schema.Defect() }
) {}

/** What the stage host hands a trace (structurally trace.ts `TuneHost`). */
export interface ProjectParts {
  /** A module the stage's own server makes of no file, by its name, as its plugin gives it; null for one it doesn't, or where the stage runs no server. */
  load: (name: string) => Promise<string | null>;
  /** The source of each such module the page sent, by its name (core stage-tune `TuneAsk.sources`). */
  made?: Readonly<Record<string, string>>;
  /** The project's own parsers for its component files. */
  parsers: () => Promise<Parsers>;
  postcss: () => Promise<CssParse | null>;
  resolve: (source: string, importer: string) => Promise<string | null>;
  root: string;
}

/** What Tune reads of a `package.json`: its version and the packages each section names, with their ranges. */
const PackageJson = Schema.fromJsonString(
  Schema.Struct({
    version: Schema.optional(Schema.String),
    dependencies: Schema.optional(Schema.Record(Schema.String, Schema.String)),
    devDependencies: Schema.optional(
      Schema.Record(Schema.String, Schema.String)
    ),
    peerDependencies: Schema.optional(
      Schema.Record(Schema.String, Schema.String)
    ),
  })
);
type PackageJson = typeof PackageJson.Type;
const readPackage = Schema.decodeUnknownOption(PackageJson);

/** A `package.json` read; null where there is none or it isn't one. */
const packageAt = (file: string): PackageJson | null => {
  let text: string;
  try {
    text = sourceText(file);
  } catch {
    return null;
  }
  return Option.getOrNull(readPackage(text));
};

/** The packages the root's `package.json` names, each with the range it names, in any section. */
function dependedOn(root: string): Map<string, string> {
  const pkg = packageAt(join(root, "package.json"));
  return new Map(
    [pkg?.peerDependencies, pkg?.devDependencies, pkg?.dependencies].flatMap(
      (section) => Object.entries(section ?? {})
    )
  );
}

const MAJOR = /\d+/u;

/** The major version of package `name` as installed at the root, else as its range names it; null where neither says. */
function majorOf(root: string, name: string, range: string): number | null {
  const version =
    packageAt(join(root, "node_modules", name, "package.json"))?.version ??
    range;
  const major = version.match(MAJOR)?.[0];
  return major === undefined ? null : Number(major);
}

/**
 * How the project's JSX writes an element's class, by the framework it
 * depends on: React's `className`, else the `class` Preact, Solid and Qwik
 * write; Solid 1's `classList` beside it (Solid 2's compiler refuses
 * `classList` for `class` objects and arrays).
 */
const jsxClassOf = (root: string): JsxClass => {
  const named = dependedOn(root);
  const solid = named.get("solid-js");
  const solidMajor =
    solid === undefined ? null : majorOf(root, "solid-js", solid);
  return {
    key: named.has("react") ? "className" : "class",
    list: solidMajor !== null && solidMajor < 2,
  };
};

export class TuneProject extends Context.Service<
  TuneProject,
  {
    /** Module `name` that the page's server makes of no file, parsed: by the source the page sent, else as the stage's own server loads it; null for one of neither, or a file's. */
    readonly made: (name: string) => Effect.Effect<Code | null>;
    /** Each merger of the project's read so far, by what tells it from another (merger.ts), for the layer's life (one trace): null for one that can't be called. */
    readonly mergers: Map<string, Merge | null>;
    /** Whether a package's files are read as the project's own are (walk.ts `Component`): what a library's component does with a class it is given. The packages whose functions put classes together stay named (tables.ts). */
    readonly packages: boolean;
    /** The project's root, absolute. */
    readonly root: string;
    /** How its JSX writes an element's class. */
    readonly jsx: JsxClass;
    /** File `file` (absolute, or from the root) read and parsed with the project's parsers. */
    readonly read: (file: string) => Effect.Effect<Code, SourceUnreadable>;
    /** Import `source` of file `importer` as the project's Vite resolves it: a file on disk, else null. */
    readonly resolve: (
      source: string,
      importer: string
    ) => Effect.Effect<string | null>;
    /** The project's PostCSS `parse`; null where it has none. */
    readonly postcss: Effect.Effect<CssParse | null>;
    /** The project's design system as stylesheet `entry` declares it; null where it has no Tailwind 4. */
    readonly tailwind: (
      entry: string
    ) => Effect.Effect<Tailwind | null, TailwindUnloaded>;
  }
>()("cawco/agent/stage-host/tune/setter/TuneProject") {
  /** The project as `parts` give it; its Svelte compiler and PostCSS loaded once, with the layer. */
  static readonly layer = (parts: ProjectParts) =>
    Layer.effect(TuneProject)(
      Effect.gen(function* () {
        const parsers = yield* fromPromise(parts.parsers).pipe(
          Effect.orElseSucceed((): Parsers => ({
            svelte: null,
            vue: null,
            astro: null,
          }))
        );
        const postcss = yield* fromPromise(parts.postcss).pipe(
          Effect.orElseSucceed(() => null)
        );
        const absolute = (file: string): string =>
          isAbsolute(file) ? file : resolve(parts.root, file);
        // One resolution per import and importer for the layer's life (one trace): a walk asks the same ones again and again.
        const resolved = new Map<string, Promise<string | null>>();
        // As one load per made module: each icon of a list is asked of apart.
        const loaded = new Map<string, Promise<string | null>>();
        const loadedOf = (name: string): Promise<string | null> => {
          const load = loaded.get(name) ?? parts.load(name);
          loaded.set(name, load);
          return load;
        };
        return TuneProject.of({
          made: (name) =>
            fromPromise(async () => {
              const text =
                parts.made?.[name] ??
                (isMadeModule(name) ? await loadedOf(name) : null);
              return text === null ? null : codeOf(name, text, parsers);
            }).pipe(Effect.orElseSucceed(() => null)),
          mergers: new Map(),
          packages: false,
          root: parts.root,
          jsx: jsxClassOf(parts.root),
          read: (file) =>
            Effect.try({
              try: () => readCodeCached(absolute(file), parsers),
              catch: (cause) =>
                new SourceUnreadable({ file: absolute(file), cause }),
            }),
          resolve: (source, importer) =>
            fromPromise(() => {
              const key = `${importer}\0${source}`;
              let found = resolved.get(key);
              if (!found) {
                found = parts.resolve(source, importer);
                resolved.set(key, found);
              }
              return found;
            }).pipe(Effect.orElseSucceed(() => null)),
          postcss: Effect.succeed(postcss),
          tailwind: (entry) =>
            Effect.tryPromise({
              try: () => tailwindAt(parts.root, absolute(entry)),
              catch: (cause) =>
                new TailwindUnloaded({ entry: absolute(entry), cause }),
            }),
        });
      })
    );
}

/** `reads` with every package's files read as the project's own are ({@link TuneProject.packages}). */
export const inPackages = <A>(
  reads: Effect.Effect<A, never, TuneProject>
): Effect.Effect<A, never, TuneProject> =>
  Effect.flatMap(TuneProject, (project) =>
    Effect.provideService(reads, TuneProject, { ...project, packages: true })
  );
