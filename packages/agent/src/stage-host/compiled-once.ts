/**
 * Svelte's compiles kept on disk between stages (core made-once.ts), and
 * those of the project's default branch for every workspace of it, which the
 * agent on the host makes (agent made-store.ts). A
 * stage compiles a graph's every component and `.svelte.ts` module on its
 * one thread before its page can ask for one: 5.8 s of the 9.6 s a cold
 * stage took to the dashboard's SessionPane, and 3 s more of a fresh
 * clone's first, whose dependencies (the icons, bits-ui) Vite bundles; all
 * for source that most workspaces share and no restart changes. A compile
 * is its source, its options and its compiler alone, so what one stage
 * compiled is every later one's.
 *
 * vite-plugin-svelte has no cache of its own and calls `svelte/compiler`
 * inside its plugins' `transform`, so the stage stands in front of those
 * ({@link compiledOnce}) once Vite has resolved them: a kept answer is the
 * plugin's own, read back. Vite's import analysis, HMR and the module graph
 * run after it as they always do.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { patchFiles } from "@cawco/core/dependency-patches";
import { madeOnce } from "@cawco/core/made-once";

/** The plugin that compiles components: alone of the two, it hands the compiler the map of what ran before it. */
const COMPONENTS = "vite-plugin-svelte:compile";
/** The two that compile what a page imports: a component, and a module with runes. */
const COMPILERS = new Set([COMPONENTS, "vite-plugin-svelte:compile-module"]);
/** The two that compile what Vite bundles of the dependencies, inside its optimizer's own build. */
const BUNDLERS = new Set([
  "vite-plugin-svelte:optimize",
  "vite-plugin-svelte:optimize-module",
]);
/** The plugin that runs the project's preprocessors over each component. */
const PREPROCESSOR = "vite-plugin-svelte:preprocess";
/** Where vite-plugin-svelte shares its resolved options with its other plugins. */
const CONFIGURER = "vite-plugin-svelte:config";

/** What a compile's `transform` is run as: Vite's plugin context, as far as its answer turns on it (a bundler's is Rolldown's, and has no environment). */
interface Context {
  environment: { config: { consumer: string } };
}
type Compile = (this: Context, code: string, id: string) => Promise<unknown>;

/** A plugin Vite resolved, as far as this reads it. */
interface ResolvedPlugin {
  api?: { options?: object };
  name: string;
  /** A bundler's, which puts its `transform` on the plugin as a build starts, and none for a scan. */
  options?: (options: unknown) => unknown;
  transform?: { filter?: object; handler: Compile };
}

/** Vite's resolved config, as far as this reads it. */
export interface ResolvedConfig {
  build: { sourcemap: unknown };
  command: "build" | "serve";
  configFile?: string;
  configFileDependencies: string[];
  environments?: Record<
    string,
    {
      optimizeDeps?: { rolldownOptions?: { plugins?: unknown } };
    }
  >;
  plugins: readonly ResolvedPlugin[];
}

/** Whether `value` holds a function anywhere: what it does can't be read off it, so no compile under it is kept. */
const holdsFunction = (value: unknown): boolean =>
  typeof value === "function" ||
  (typeof value === "object" &&
    value !== null &&
    Object.values(value).some(holdsFunction));

/** The nearest of `names` at or above `dir`; undefined where there is none. */
function above(dir: string, names: readonly string[]): string | undefined {
  for (let at = dir; ; at = dirname(at)) {
    const found = names.map((name) => join(at, name)).find(existsSync);
    if (found || dirname(at) === at) {
      return found;
    }
  }
}
const LOCKFILES = [
  "bun.lock",
  "bun.lockb",
  "pnpm-lock.yaml",
  "package-lock.json",
  "npm-shrinkwrap.json",
  "yarn.lock",
];

/** The text of the file module `id` is read from; none where it can't be read. */
const fileText = (id: string): string => {
  try {
    return readFileSync(id.split("?")[0] ?? id, "utf8");
  } catch {
    return "";
  }
};

/** The build of the dependencies a live stage's address asks at (`?v=`), which no compile reads and every start of a new clone writes anew. */
const BUNDLED_AT = /([?&])v=[\w.-]+&?/u;
/** What {@link BUNDLED_AT} leaves of a query it was the end of. */
const QUERY_END = /[?&]$/u;

/** The form of a kept compile's name and content: one more with each change to what {@link kept} writes or names it by, so the agent makes a project's again. */
export const COMPILE_FORM = 2;

/** A kept answer without its maps, which a build that writes none reads for nothing: over half of what is kept, read back and handed on for each component. */
const withoutMaps = (name: string, value: unknown): unknown =>
  name === "map" ? null : value;

/** What stands for the clone's own path in a kept compile, so a clone at another path reads it as its own. */
const CLONE = "\u0000cawco:clone\u0000";
/** The same where Svelte writes a place for a person to read: each of its slashes with a space of no width after it, so the line may break there (svelte src/utils.js `sanitize_location`). */
const CLONE_SAID = "\u0000cawco:clone said\u0000";
const saidPlace = (path: string): string => path.replaceAll("/", "/\u200b");

/**
 * `compile` behind the disk: its answer for a source read back where one was
 * made of the same `said`, source and id before, wherever clone `clone`
 * stood then; without its maps where `mapped` is false.
 */
function kept(
  clone: string,
  compile: Compile,
  said: (this: Context, id: string) => string[],
  mapped = true
): Compile {
  const cloneSaid = saidPlace(clone);
  const away = (text: string) =>
    text.replaceAll(clone, CLONE).replaceAll(cloneSaid, CLONE_SAID);
  return async function handler(code, id) {
    const bytes = await madeOnce(
      "svelte",
      [
        ...said.call(this, id).map(away),
        away(id.replace(BUNDLED_AT, "$1").replace(QUERY_END, "")),
        code,
        // A source that writes the clone's path out is this clone's alone.
        code.includes(clone) ? clone : "",
      ],
      async () =>
        Buffer.from(
          away(
            JSON.stringify(
              (await compile.call(this, code, id)) ?? null,
              mapped ? undefined : withoutMaps
            )
          )
        )
    );
    const answer: unknown = JSON.parse(
      Buffer.from(bytes)
        .toString("utf8")
        .replaceAll(CLONE, clone)
        .replaceAll(CLONE_SAID, cloneSaid)
    );
    return answer ?? undefined;
  };
}

/** Puts the disk in front of what Vite compiles as it bundles the dependencies of `config`, in clone `clone`, each named by `said` and its plugin. */
function keepBundled(
  config: ResolvedConfig,
  clone: string,
  said: string[]
): void {
  for (const [environment, { optimizeDeps }] of Object.entries(
    config.environments ?? {}
  )) {
    const plugins = [optimizeDeps?.rolldownOptions?.plugins].flat(
      Number.POSITIVE_INFINITY
    ) as (ResolvedPlugin | null | undefined)[];
    for (const plugin of plugins) {
      if (!(plugin?.options && BUNDLERS.has(plugin.name))) {
        continue;
      }
      const begin = plugin.options;
      plugin.options = function optionsHook(given) {
        const answer = begin.call(this, given);
        if (plugin.transform) {
          plugin.transform.handler = kept(
            clone,
            plugin.transform.handler,
            () => [...said, plugin.name, environment]
          );
        }
        return answer;
      };
    }
  }
}

/**
 * Puts the disk in front of every Svelte compile of `config`, the toolchain
 * at `root`; `tools` names what compiles, at its versions. None where the
 * project has no Svelte or no lockfile, or writes compiler options that are
 * code (`dynamicCompileOptions`, a `cssHash`).
 */
export function compiledOnce(
  config: ResolvedConfig,
  root: string,
  tools: string
): void {
  const options = config.plugins.find((one) => one.name === CONFIGURER)?.api
    ?.options;
  if (!options || "dynamicCompileOptions" in options) {
    return;
  }
  // Each option by its name but what no compile reads: the server it is handed, and what runs before it (its output is the code compiled).
  const {
    server: _server,
    preprocess: _preprocess,
    root: _root,
    configFile: _configFile,
    stats: _stats,
    ...own
  } = options as Record<string, unknown>;
  if (holdsFunction(own)) {
    return;
  }
  // A live stage's are read by the browser's inspector and by a pin's place.
  const mapped = config.command === "serve" || Boolean(config.build.sourcemap);
  const said = [
    String(COMPILE_FORM),
    tools,
    JSON.stringify(own),
    mapped ? "mapped" : "",
  ];
  const git = above(root, [".git"]);
  const clone = git ? dirname(git) : root;
  const lockfile = above(root, LOCKFILES);
  if (!lockfile) {
    return;
  }
  // What runs before a compile (its preprocessors, the project's own plugins) is the project's config with what its lockfile installs. Hashed once: each of some 2,000 compiles is named by it.
  const project = createHash("sha256");
  for (const file of [
    lockfile,
    ...(config.configFile ? [config.configFile] : []),
    ...config.configFileDependencies,
    // A lockfile names a patch and never its content, and one may be the compiler's own.
    ...patchFiles(dirname(lockfile)),
  ]) {
    project.update(readFileSync(file)).update("\0");
  }
  const projectSaid = project.digest("hex");
  for (const { name, transform } of config.plugins) {
    if (transform && COMPILERS.has(name)) {
      transform.handler = kept(
        clone,
        transform.handler,
        function inputs(id) {
          return [
            ...said,
            projectSaid,
            name,
            this.environment.config.consumer,
            // What ran before it (the preprocessors, the project's own plugins) made the code it compiles and the map it hands the compiler: the file they were run on, and the project they are, decide both, so a kept compile asks Vite for no map.
            name === COMPONENTS ? fileText(id) : "",
          ];
        },
        mapped
      );
    }
  }
  keepBundled(config, clone, [...said, projectSaid]);
}

/** A preprocessor, as far as this reads it: its name, and a hook for each thing it takes. */
type Preprocessor = { name?: string } & Record<string, unknown>;

/** The preprocessor SvelteKit adds to the project's own, which warns of what its `+page` and `+layout` files may not hold and changes nothing (Kit 3.5 `warning_preprocessor`): no component of a design's is one. */
const WARNS_OF_PAGES = "sveltekit:warnings";

/** The tag each of a preprocessor's hooks is handed. */
const TAKEN: readonly [hook: string, tag: RegExp][] = [
  ["script", /<script[\s>]/iu],
  ["style", /<style[\s>]/iu],
];

/**
 * A component's preprocessors run only over one that has what they take.
 * vite-plugin-svelte runs them over every component, and Svelte then maps
 * each line of it to itself: over a second of a build of the dashboard's
 * designs, where one component of 1,151 has a `<style>` and the preprocessor
 * takes nothing else. One of the project's that takes a component whole
 * (`markup`) still gets each.
 */
export function preprocessedWhereTaken(config: ResolvedConfig): void {
  const transform = config.plugins.find(
    (one) => one.name === PREPROCESSOR
  )?.transform;
  const options = config.plugins.find((one) => one.name === CONFIGURER)?.api
    ?.options as { preprocess?: Preprocessor | Preprocessor[] } | undefined;
  const groups = [options?.preprocess ?? []]
    .flat()
    .filter(({ name }) => name !== WARNS_OF_PAGES);
  const code = TAKEN.filter(([hook]) =>
    groups.some((group) => hook in group)
  ).map(([, tag]) => tag);
  const isWhole = groups.some((group) => "markup" in group);
  if (transform && code.length > 0 && !isWhole) {
    transform.filter = { ...transform.filter, code };
  }
}
