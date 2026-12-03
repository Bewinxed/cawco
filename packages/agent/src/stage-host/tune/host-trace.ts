/**
 * Tune on the stage host: a trace answered with the project's own parsers
 * and resolver (host.ts hands them in), and the design system let go when
 * a stylesheet or the design manifest changes.
 */

import type { TuneAsk, TuneTraced } from "@cawco/core/stage-tune";
import { forgetCallers } from "./callers";
import { type CssParse, projectPostcss } from "./css-source";
import type { SvelteParse } from "./source";
import { forgetTailwind } from "./tailwind";
import { traced } from "./trace";

/** What the host hands a trace: Vite's resolver, and where the project's own packages are. */
export interface HostParts {
  package: (name: string, subpath?: string) => { href: string };
  resolve: (source: string, importer: string) => Promise<string | null>;
}

let svelteKept: Promise<SvelteParse | null> | undefined;
let postcssKept: Promise<CssParse | null> | undefined;

/** The project's own Svelte compiler's `parse`; null where it has none. */
const svelteOf = (parts: HostParts): Promise<SvelteParse | null> => {
  svelteKept ??= (async () => {
    try {
      const { href } = parts.package("svelte", "./compiler");
      const compiler = (await import(href)) as { parse?: SvelteParse };
      return compiler.parse ?? null;
    } catch {
      return null;
    }
  })();
  return svelteKept;
};

const CHANGED = /\.(?:css|pcss|postcss)$|[/\\]design[/\\]manifest\.json$/u;
const SOURCE_CHANGED = /\.(?:svelte|[cm]?[jt]sx?)$/u;

/** A file the dev server saw change: a stylesheet or manifest drops Tailwind; a source file drops callers. */
export const tuneMoved = (file: string): void => {
  if (CHANGED.test(file)) {
    forgetTailwind();
  }
  if (SOURCE_CHANGED.test(file)) {
    forgetCallers(file);
  }
};

/** The host's trace of one clicked element (core stage-tune `TuneAsk`). */
export function tuneTraced(
  root: string,
  ask: TuneAsk,
  parts: HostParts
): Promise<TuneTraced> {
  return traced(
    {
      root,
      resolve: parts.resolve,
      svelte: () => svelteOf(parts),
      postcss: () => {
        postcssKept ??= projectPostcss(root);
        return postcssKept;
      },
    },
    ask
  );
}
