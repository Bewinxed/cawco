/**
 * Which framework draws a story, by its component's own file: the one rule
 * of the live stage and of a build (host.ts `storyMounts`), since a project
 * may have several (Astro's integrations). A `.svelte` or `.vue` file says it
 * itself. A JSX file is the one JSX framework's the project has; where it has
 * several, the one it is compiled for, which the project's config decides
 * (each integration's `include` in astro.config, each plugin's in
 * vite.config) and its compiled code names, in the JSX runtime it imports.
 * Any other script (an index that hands a component on, the project's
 * preview file) is the framework's whose components it reaches, where they
 * are all one's.
 */
import { isAbsolute, sep } from "node:path";
import type { StageFramework } from "@cawco/core/stage";
import { stageRenderWords } from "@cawco/core/words/stage-render";
import { importLiterals } from "./import-literals";

export const JSX_FILE = /\.[jt]sx$/u;

/** Each JSX framework, by the module its compiled JSX is imported from: React's and Preact's automatic runtimes, and Solid's DOM one, moved to `@solidjs/web` in Solid 2. */
const JSX_RUNTIMES = [
  ["react", /^react\/jsx-(?:dev-)?runtime$/u],
  ["preact", /^preact\/jsx-(?:dev-)?runtime$/u],
  ["solid", /^(?:solid-js\/web|@solidjs\/web)$/u],
] as const satisfies readonly (readonly [StageFramework, RegExp])[];

/** A script of the project's, a JSX file or not. */
const SCRIPT_FILE = /\.[cm]?[jt]sx?$/u;
const SFC_FILE = /\.(?:svelte|vue)$/u;
const ownScript = (file: string): boolean =>
  isAbsolute(file) &&
  SCRIPT_FILE.test(file) &&
  !file.includes(`${sep}node_modules${sep}`);

/** Each script of the project's compiled so far, by its path: what it imports from, and, of a JSX file, the frameworks whose plugin compiled it. */
const compiled = new Map<string, { from: string[]; jsx: StageFramework[] }>();

/** What {@link compiledRead} uses of the project's Vite. */
interface ViteFilters {
  createFilter: (include: unknown, exclude: unknown) => (id: string) => boolean;
}

/** What it reads of the resolved config: the files `@vitejs/plugin-react` is given, as it hands them to Vite 8's compiler. */
interface JsxConfig {
  oxc?: { jsxRefreshExclude?: unknown; jsxRefreshInclude?: unknown } | false;
}

/**
 * Reads each of the project's scripts off its compiled code
 * ({@link compiled}), where the project has `several` frameworks to tell
 * apart: after the framework's own plugin has compiled it, before Vite writes its
 * imports as addresses. React's is also what Vite compiles JSX for where no
 * plugin takes the file, so a file is React's only where React's plugin
 * includes it. `vite`: where the project's Vite is imported from.
 */
export function compiledRead(vite: string, several: boolean) {
  let reacts = (_file: string): boolean => true;
  return {
    name: "cawco:stage-frameworks",
    enforce: "post" as const,
    async configResolved({ oxc }: JsxConfig) {
      if (oxc && (oxc.jsxRefreshInclude || oxc.jsxRefreshExclude)) {
        const { createFilter }: ViteFilters = await import(vite);
        reacts = createFilter(oxc.jsxRefreshInclude, oxc.jsxRefreshExclude);
      }
    },
    // None at all where there is one framework: a hook is called for every module.
    ...(several
      ? {
          transform(code: string, id: string) {
            if (ownScript(id)) {
              const from = importLiterals(code).map(({ value }) => value);
              const jsx = JSX_RUNTIMES.flatMap(([framework, runtime]) =>
                JSX_FILE.test(id) &&
                from.some((source) => runtime.test(source)) &&
                (framework !== "react" || reacts(id))
                  ? [framework]
                  : []
              );
              compiled.set(id, { from, jsx });
            }
            return null;
          },
        }
      : {}),
  };
}

/** What {@link frameworkOf} asks of the stage. */
export interface FrameworkAsk {
  /** Compiles file `file` as the page is served it, so {@link compiledRead} has read it. */
  compile: (file: string) => Promise<unknown>;
  /** The project's config file, as a person names it. */
  config: string;
  /** Every framework the project has. */
  frameworks: readonly StageFramework[];
  /** File `file` as a person names it. */
  named: (file: string) => string;
  /** An import of file `importer` resolved to a file on disk; null for none. */
  resolve: (source: string, importer: string) => Promise<string | null>;
}

/** The framework of file `file` (absolute): a component's, or a script's that reaches components; throws, in words the person can act on, where nothing settles it. */
export async function frameworkOf(
  file: string,
  ask: FrameworkAsk
): Promise<StageFramework> {
  if (file.endsWith(".svelte")) {
    return "svelte";
  }
  if (file.endsWith(".vue")) {
    return "vue";
  }
  const jsx = JSX_FILE.test(file)
    ? ask.frameworks.filter((one) =>
        JSX_RUNTIMES.some(([name]) => name === one)
      )
    : [];
  const among = jsx.length > 0 ? jsx : ask.frameworks;
  const [only, ...others] = among;
  if (only && others.length === 0) {
    return only;
  }
  await ask.compile(file);
  const found =
    jsx.length > 0
      ? (compiled.get(file)?.jsx ?? []).filter((one) => jsx.includes(one))
      : await reached(file, ask);
  const [own, ...more] = found;
  if (own && more.length === 0) {
    return own;
  }
  throw new Error(
    jsx.length > 0
      ? stageRenderWords.jsxUnsaid(ask.named(file), jsx, ask.config)
      : stageRenderWords.frameworkUnsaid(ask.named(file), among)
  );
}

/** The frameworks of every component script `file` reaches through the project's other scripts. */
async function reached(
  file: string,
  ask: FrameworkAsk
): Promise<StageFramework[]> {
  const found = new Set<StageFramework>();
  const seen = new Set([file]);
  // A set's iterator reaches what is added while it runs.
  for (const script of seen) {
    await ask.compile(script);
    const targets = await Promise.all(
      (compiled.get(script)?.from ?? []).map((source) =>
        ask.resolve(source, script)
      )
    );
    for (const target of targets) {
      if (target && (SFC_FILE.test(target) || JSX_FILE.test(target))) {
        found.add(await frameworkOf(target, ask));
      } else if (target && ownScript(target)) {
        seen.add(target);
      }
    }
  }
  return [...found];
}
