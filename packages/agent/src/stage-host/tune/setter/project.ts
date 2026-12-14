/**
 * The project a setter is found in, as the stage host hands it to a trace
 * (trace.ts `TuneHost`): its root, its own Svelte compiler and PostCSS,
 * the resolver its Vite resolves imports with, and its Tailwind design
 * system loaded from the stylesheet that holds the page's utilities. Files
 * are read once and kept while their modified time holds (source.ts
 * `readCodeCached`).
 */

import { isAbsolute, resolve } from "node:path";
import { Context, Effect, Layer, Schema } from "effect";
import { fromPromise } from "../../../rejected";
import type { CssParse } from "../css-source";
import { type Code, readCodeCached, type SvelteParse } from "../source";
import { type Tailwind, tailwindAt } from "../tailwind";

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
  postcss: () => Promise<CssParse | null>;
  resolve: (source: string, importer: string) => Promise<string | null>;
  root: string;
  svelte: () => Promise<SvelteParse | null>;
}

export class TuneProject extends Context.Service<
  TuneProject,
  {
    /** The project's root, absolute. */
    readonly root: string;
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
        const svelte = yield* fromPromise(parts.svelte).pipe(
          Effect.orElseSucceed(() => null)
        );
        const postcss = yield* fromPromise(parts.postcss).pipe(
          Effect.orElseSucceed(() => null)
        );
        const absolute = (file: string): string =>
          isAbsolute(file) ? file : resolve(parts.root, file);
        // One resolution per import and importer for the layer's life (one trace): a walk asks the same ones again and again.
        const resolved = new Map<string, Promise<string | null>>();
        return TuneProject.of({
          root: parts.root,
          read: (file) =>
            Effect.try({
              try: () => readCodeCached(absolute(file), svelte),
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
