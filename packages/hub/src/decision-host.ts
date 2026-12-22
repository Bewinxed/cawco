/**
 * A decision page's host bundle (Projects spec §5.8): what draws a decision
 * page's program in the page the hub serves at its artifact's route (hub
 * decision-program.ts `programHost`), the same in the panel, a tab of its
 * own and the app's web view. Its code is the dashboard's
 * `lib/cawco/decisions/host/`: the one OpenUI renderer (OpenUiRenderer.svelte)
 * with the decision library's Svelte components drawn in the house's
 * utilities, its JS bundled by Bun with Svelte's compiler (bun-plugin-svelte)
 * and the Vite constructs the kit is written in (`?raw` and `?url` imports,
 * eager `import.meta.glob`), and its sheet (`host.css`, beside them)
 * compiled by Tailwind through PostCSS
 * (tailwindcss.com/docs/installation/using-postcss) over the dashboard's
 * design layer, then minified and lowered by Lightning CSS (page-css.ts), as
 * the canvas host is built (canvas-host.ts): the standalone binary carries it
 * prebuilt under `decision/` (`build-binary.ts`), and a source checkout builds
 * it on first request, on a thread of its own (host-build.ts).
 *
 * Paths, on every preview origin: `/__cawco/decision/<file>`, the bundle's
 * entry (`host.js`); `cards.css`, the sheet made for the shadow root the
 * cards stand in (page-css.ts `shadowSheet`), and `host.css`, the little a
 * program's own document carries (core house-root.ts `pageSheet`), the rest
 * of it being the project's whose components the cards show; its chunks (Pele's diagram types, each
 * loaded when a page first draws one) and its files (Caw's stills);
 * `faces.css`, the house faces' rules (house-faces.ts), each face's woff2
 * pieces beside it as `face-<hash>.woff2`, linked by a program's page and
 * imported by an HTML page's `{{KIT_CSS}}`; `dials.js`, the entry an HTML
 * page's `{{DIALS}}` loads (the host's `dials.ts`: `cawcoDials` on the
 * design graph's own dial controls, drawn in a shadow root of their own on
 * `cards.css`); `icon.png`, the
 * plain CawCo icon the dashboard's tab wears (`tab-icon-working.png`), which
 * every decision page names, so a page in a tab of its own asks the origin
 * for no `/favicon.ico` it doesn't serve. A page as it is served names them
 * under the host's key, `<key>/<file>` ({@link decisionHostKey}).
 */
import { readFile } from "node:fs/promises";
import { dirname, join, normalize, relative, resolve, sep } from "node:path";
import { readBuildInfo } from "@cawco/core/build-info";
import { refuseSchemeLowering } from "@cawco/core/bundle-css-guard";
import { bundled } from "@cawco/core/bundled";
import { unlayeredRules } from "@cawco/core/css-layers";
import { houseFaceSheet } from "@cawco/core/house-faces";
import {
  HOUSE_REM,
  HOUSE_ROOT,
  PAGE_INSETS,
  pageSheet,
} from "@cawco/core/house-root";
import { ladderStepsKeyed } from "@cawco/core/ladder-steps";
import { embeddedFile, standalone } from "@cawco/core/runtime";
import { themeNamesModule } from "@cawco/core/theme-names";
import { SveltePlugin } from "bun-plugin-svelte";
import type { Argument, CallExpression, ObjectPropertyKind } from "oxc-parser";
import { agentReact } from "./agent-react";
import { hostFiles, writeHostFiles } from "./host-build";
import { compileSheets, pageFiles, shadowSheet } from "./page-css";

const HOST_DIR = new URL(
  "../../../apps/dashboard/src/lib/cawco/decisions/host/",
  import.meta.url
).pathname;
/** The host's sheet: the design layer and the `@source`s Tailwind reads. */
const HOST_CSS = join(HOST_DIR, "host.css");
/** The plain CawCo icon, the dashboard's tab's while sessions work: a decision page's icon. */
const ICON = new URL(
  "../../../apps/dashboard/src/lib/assets/brand/tab-icon-working.png",
  import.meta.url
).pathname;
/** Where the page loads the bundle's files from, on any preview origin. */
const PUBLIC_PATH = "/__cawco/decision/";

const ANY = /.*/u;

/**
 * Vite's import queries the kit writes, each with the loader that gives its
 * default export as Vite does: `?raw`, the file's text; `?url`, the file's
 * address, Bun's file loader writing it beside the bundle at its hashed
 * name under {@link PUBLIC_PATH}. Bun's bundler resolves no query of its
 * own (bun.com/docs/runtime/module-resolution, "Import suffixes").
 */
const QUERY_LOADERS = { raw: "text", url: "file" } as const satisfies Record<
  string,
  Bun.Loader
>;
type Query = keyof typeof QUERY_LOADERS;
const QUERY = /\?(raw|url)$/u;
const isQuery = (value: string | undefined): value is Query =>
  value !== undefined && Object.hasOwn(QUERY_LOADERS, value);

const queryImports: Bun.BunPlugin = {
  name: "query imports",
  setup(build) {
    build.onResolve({ filter: QUERY }, ({ path, importer }) => ({
      path: Bun.resolveSync(path.replace(QUERY, ""), dirname(importer)),
      namespace: QUERY.exec(path)?.[1],
    }));
    for (const [namespace, loader] of Object.entries(QUERY_LOADERS)) {
      build.onLoad({ filter: ANY, namespace }, async ({ path }) => ({
        contents: await readFile(path),
        loader,
      }));
    }
  },
};

/**
 * A token sheet's names (`theme.css?names`, the kit's class merging, lib/utils.ts):
 * core theme-names.ts's module of them, as the dashboard's vite/theme-names.ts
 * gives it.
 */
const NAMES = /\?names$/u;
const themeNamesImports: Bun.BunPlugin = {
  name: "theme names imports",
  setup(build) {
    build.onResolve({ filter: NAMES }, ({ path, importer }) => ({
      path: Bun.resolveSync(path.replace(NAMES, ""), dirname(importer)),
      namespace: "theme-names",
    }));
    build.onLoad(
      { filter: ANY, namespace: "theme-names" },
      async ({ path }) => ({
        contents: themeNamesModule(await readFile(path, "utf8")),
        loader: "js",
      })
    );
  },
};

/**
 * The sheets a kit part imports beside its code (the agent mark's strips,
 * ui/agent-mark; PhotoSwipe's own, lightbox/photoswipe.ts): host.css `@import`s each, so it is compiled with the rest
 * of the page's sheet (page-css.ts), and Bun gets an empty module in its
 * place, its CSS bundler never reached.
 */
const PART_SHEETS =
  /^(?:#lib\/tokens\/agent-mark\.css|photoswipe\/style\.css)$/u;
const partSheets: Bun.BunPlugin = {
  name: "part sheets in host.css",
  setup(build) {
    build.onResolve({ filter: PART_SHEETS }, ({ path }) => ({
      path,
      namespace: "part-sheet",
    }));
    build.onLoad({ filter: ANY, namespace: "part-sheet" }, () => ({
      contents: "",
      loader: "js",
    }));
  },
};

/** oxc-parser, which reads a module's `import.meta.glob` calls: loaded on the first build only. */
type Oxc = typeof import("oxc-parser");

/** One eager `import.meta.glob` as the kit writes it: its call's span, its patterns, the export each match gives (null: the module whole) and its query. */
interface EagerGlob {
  end: number;
  name: string | null;
  patterns: string[];
  query: Query | null;
  start: number;
}

/** A path segment that matches by pattern: a glob from it on is matched in the folder its segments before it name. */
const PATTERN_SEGMENT = /[*?[{]/u;
/** An export name an `import { name as … }` can take. */
const EXPORT_NAME = /^[A-Za-z_$][\w$]*$/u;
const RELATIVE = /^\.\.?\//u;
/** A glob's `query` option: one of {@link QUERY_LOADERS}'s, as Vite writes it. */
const QUERY_OPTION = /^\?(raw|url)$/u;
const NODE_MODULES = /[\\/]node_modules[\\/]/u;

/** A literal's value; undefined for any other node. */
const literalOf = (
  node: { type: string; value?: unknown } | null | undefined
): unknown => (node?.type === "Literal" ? node.value : undefined);

/** A glob's first argument as the literal strings it is, one or an array of them. */
const patternsOf = (first: Argument | undefined): unknown[] => {
  if (first?.type === "ArrayExpression") {
    return first.elements.map(literalOf);
  }
  return first ? [literalOf(first)] : [];
};

/** An options object's property as its name and literal value; no name for a computed, spread or method one. */
const optionOf = (property: ObjectPropertyKind): [unknown, unknown] => {
  if (property.type !== "Property" || property.computed) {
    return [undefined, undefined];
  }
  const { key, value } = property;
  return [
    key.type === "Identifier" ? key.name : literalOf(key),
    literalOf(value),
  ];
};

/**
 * `call`'s patterns and options, the forms the kit writes alone: an eager
 * glob of literal patterns relative to the module, its `import` an export's
 * name and its `query` "?raw" or "?url". Any other form is refused by
 * `where` (file and line), so the build fails on it instead of the page.
 */
function eagerGlob(call: CallExpression, where: string): EagerGlob {
  const refused = (what: string) =>
    new Error(
      `${where}: import.meta.glob ${what}; the decision host's build (hub decision-host.ts \`globImports\`) expands an eager glob of literal "./" or "../" patterns, its \`import\` an export's name and its \`query\` "?raw" or "?url"`
    );
  const [first, options, ...rest] = call.arguments;
  const patterns = patternsOf(first);
  if (
    patterns.length === 0 ||
    !patterns.every(
      (one): one is string => typeof one === "string" && RELATIVE.test(one)
    )
  ) {
    throw refused('is given a pattern that is no literal "./" or "../" path');
  }
  if (options?.type !== "ObjectExpression" || rest.length > 0) {
    throw refused("is given no options object, or more than one");
  }
  const glob: EagerGlob = {
    start: call.start,
    end: call.end,
    patterns,
    name: null,
    query: null,
  };
  let eager = false;
  for (const [key, value] of options.properties.map(optionOf)) {
    const query = QUERY_OPTION.exec(String(value))?.[1];
    if (key === "eager" && value === true) {
      eager = true;
    } else if (
      key === "import" &&
      typeof value === "string" &&
      EXPORT_NAME.test(value)
    ) {
      glob.name = value;
    } else if (key === "query" && isQuery(query)) {
      glob.query = query;
    } else {
      throw refused(`is given an option it reads no way: ${String(key)}`);
    }
  }
  if (!eager) {
    throw refused("is lazy (no `eager: true`)");
  }
  return glob;
}

/**
 * The files `patterns` match from `file`'s folder, by the key Vite gives
 * each (its path from that folder, "./" before one inside it), in Vite's
 * order: `file` itself, dotfiles and node_modules left out, as Vite leaves
 * them.
 */
function globbed(file: string, patterns: string[]): Map<string, string> {
  const dir = dirname(file);
  const found = new Map<string, string>();
  for (const pattern of patterns) {
    const segments = pattern.split("/");
    const at = segments.findIndex((segment) => PATTERN_SEGMENT.test(segment));
    const split = at === -1 ? segments.length - 1 : at;
    const base = resolve(dir, segments.slice(0, split).join("/"));
    const rest = segments.slice(split).join("/");
    for (const match of new Bun.Glob(rest).scanSync({
      cwd: base,
      onlyFiles: true,
    })) {
      const path = join(base, match);
      if (path === file || NODE_MODULES.test(path)) {
        continue;
      }
      const key = relative(dir, path).split(sep).join("/");
      found.set(key.startsWith("../") ? key : `./${key}`, path);
    }
  }
  // Vite's order: by the file's path, code point by code point.
  return new Map([...found].sort(([, a], [, b]) => (a < b ? -1 : 1)));
}

/**
 * `code` (the module `file`, or what Svelte compiled it to) with each eager
 * `import.meta.glob` call written out as Vite writes it: an import of each
 * file it matches, ahead of the module's own, and the call an object of
 * them by key. Undefined when it calls none. Bun 1.4.5's bundler leaves the
 * call as written, which throws in the browser ("(intermediate
 * value).glob is not a function") and stops the whole page; Bun's own
 * expansion (oven-sh/bun#6060) is on its main branch and in no release yet.
 */
function expandGlobs(oxc: Oxc, code: string, file: string): string | undefined {
  if (!code.includes("import.meta.glob")) {
    return undefined;
  }
  const parsed = oxc.parseSync(file, code, {
    lang: "ts",
    sourceType: "module",
  });
  const [error] = parsed.errors;
  if (error) {
    throw new Error(`${file}: ${error.message}`);
  }
  const globs: EagerGlob[] = [];
  new oxc.Visitor({
    CallExpression(call) {
      const { callee } = call;
      if (
        callee.type === "MemberExpression" &&
        !callee.computed &&
        callee.property.type === "Identifier" &&
        callee.property.name === "glob" &&
        callee.object.type === "MetaProperty" &&
        callee.object.meta.name === "import" &&
        callee.object.property.name === "meta"
      ) {
        const line = code.slice(0, call.start).split("\n").length;
        globs.push(eagerGlob(call, `${file}:${line}`));
      }
    },
  }).visit(parsed.program);
  if (globs.length === 0) {
    return undefined;
  }
  const imports: string[] = [];
  let expanded = code;
  // From the last call back, so each span still stands where the parser read it.
  for (const [index, glob] of [...globs.entries()].reverse()) {
    const entries = [...globbed(file, glob.patterns)].map(([key, path], at) => {
      const local = `__cawcoGlob${index}_${at}`;
      const from = JSON.stringify(glob.query ? `${path}?${glob.query}` : path);
      imports.push(
        glob.name === null
          ? `import * as ${local} from ${from};`
          : `import { ${glob.name} as ${local} } from ${from};`
      );
      return `${JSON.stringify(key)}: ${local}`;
    });
    expanded = `${expanded.slice(0, glob.start)}({${entries.join(", ")}})${expanded.slice(glob.end)}`;
  }
  return `${imports.reverse().join("\n")}\n${expanded}`;
}

/** A script, by the loader Bun gives its extension. */
const SCRIPT = /\.[cm]?([jt]sx?)$/u;
const SCRIPT_LOADERS: Record<string, Bun.Loader> = {
  js: "js",
  jsx: "jsx",
  ts: "ts",
  tsx: "tsx",
};
/** A Svelte module: bun-plugin-svelte compiles it, and {@link svelteForHost} expands its output. */
const SVELTE_MODULE = /\.svelte\.[cm]?[jt]s$/u;

/**
 * Vite's eager `import.meta.glob` ({@link expandGlobs}) in each of the
 * kit's scripts; one that calls none, and every installed package's, the
 * bundler loads as ever.
 */
const globImports = (oxc: Oxc): Bun.BunPlugin => ({
  name: "glob imports",
  setup(build) {
    build.onLoad({ filter: SCRIPT }, async ({ path }) => {
      if (NODE_MODULES.test(path) || SVELTE_MODULE.test(path)) {
        return;
      }
      const contents = expandGlobs(oxc, await readFile(path, "utf8"), path);
      return contents === undefined
        ? undefined
        : { contents, loader: SCRIPT_LOADERS[SCRIPT.exec(path)?.[1] ?? "js"] };
    });
  },
});

/** SvelteKit's `$app/env`, which the kit's menus and popovers read `browser` from. */
const APP_ENV = /^\$app\/env$/u;
/**
 * `$app/env` in the host: the page is always drawn in a browser
 * (host/app-env.ts), so the kit's menus mount as in the dashboard.
 */
const appEnv: Bun.BunPlugin = {
  name: "app env",
  setup(build) {
    build.onResolve({ filter: APP_ENV }, () => ({
      path: join(HOST_DIR, "app-env.ts"),
    }));
  },
};

/** A compiled component's import of the Svelte runtime: `import 'svelte/…'` or `from 'svelte'` (a Solar icon's context), either quote. */
const SVELTE_IMPORT = /(\bfrom |\bimport )["'](svelte(?:\/[^"']+)?)["']/gu;

/** The hub package's own folder: unplugin-icons finds its icon sets (`@iconify-json/*`) from it. */
const HUB_DIR = new URL("../", import.meta.url).pathname;

/** The package conditions the host's bundle resolves by, beside the ESM `import`. */
const CONDITIONS = ["browser", "production"];

/**
 * The house's icons as the dashboard names them (`~icons/<set>/<name>`,
 * unplugin-icons with the house's compiler, vite.config.ts), for the kit parts
 * the host draws (the button's pending check, the alert's glyph). Each icon is
 * the house's component (@cawco/icons/compiler: a Solar duotone with its
 * linear twin, drawn by where it stands) compiled to JS here, its `compiler`
 * option's custom form: Bun hands a plugin's module to no other plugin's
 * loader, so bun-plugin-svelte never reads the `.svelte` source the compiler
 * writes. Loaded on the first build only.
 */
async function iconsPlugin(): Promise<Bun.BunPlugin> {
  const [
    { default: icons },
    { compile },
    { placedIconComponent },
    { exports: exportsOf },
    svelte,
  ] = await Promise.all([
    import("unplugin-icons"),
    import("svelte/compiler"),
    import("@cawco/icons/compiler"),
    import("resolve.exports"),
    readFile(Bun.resolveSync("svelte/package.json", HOST_DIR), "utf8"),
  ]);
  const svelteDir = dirname(Bun.resolveSync("svelte/package.json", HOST_DIR));
  const manifest: unknown = JSON.parse(svelte);
  /**
   * The Svelte module `specifier` names in the bundle, by the package's
   * exports under the bundle's conditions, as Bun resolves the host's own
   * components' imports. `Bun.resolveSync` resolves by the server's
   * (`svelte` itself to index-server.js), whose `getContext` reads a
   * component context the browser's runtime never sets: every icon threw
   * `lifecycle_outside_component` and stopped the page.
   */
  const svelteModule = (specifier: string): string => {
    const [entry] =
      exportsOf(manifest, specifier, {
        browser: true,
        conditions: CONDITIONS,
      }) ?? [];
    if (entry === undefined) {
      throw new Error(
        `svelte's package exports no ${specifier} to the browser`
      );
    }
    return join(svelteDir, entry);
  };
  return iconIdsOnly(
    icons.bun({
      collectionsNodeResolvePath: HUB_DIR,
      compiler: {
        extension: "js",
        compiler: (svg: string, collection: string, icon: string) => {
          const component = placedIconComponent(svg, collection, icon);
          // A plugin's module has no folder to resolve from: its Svelte
          // imports go to the runtime the host's own components use.
          return compile(component, {
            generate: "client",
            dev: false,
          }).js.code.replace(
            SVELTE_IMPORT,
            (_, lead: string, specifier: string) =>
              `${lead}"${svelteModule(specifier)}"`
          );
        },
      },
    })
  );
}

/** bun-plugin-svelte's namespace for a component's styles: `import "bun-svelte:<name>.css"`, which it appends to the component's JS. */
const SVELTE_STYLES = "bun-svelte";

/**
 * bun-plugin-svelte, each component's and module's compiled JS with its
 * eager globs expanded ({@link expandGlobs}: Bun hands a plugin's module to
 * no other plugin's loader), and each component's styles kept out of Bun's CSS
 * bundler and put in `styles` instead, Bun getting an empty module in their
 * place. The host's components and the kit's draw in utilities and carry
 * none (the cutover's style checks hold them to it); what arrives is a
 * library's own sheet (bits-ui's, reached through the kit's checkbox), which
 * the host's sheet puts in the libraries' layer, as the dashboard's build
 * does (vite.config.ts `vendorComponentSheets`). Pinned to the plugin
 * version it was read in (0.0.6, src/index.ts); one that loads them
 * otherwise fails the build here.
 */
function svelteForHost(oxc: Oxc, styles: string[]): Bun.BunPlugin {
  const plugin = SveltePlugin({ development: false });
  return {
    name: `${plugin.name}, for the decision host`,
    setup(build) {
      let taken = false;
      const builder: Bun.PluginBuilder = new Proxy(build, {
        get(target, key, receiver) {
          if (key === "onLoad") {
            return (
              options: Bun.PluginConstraints,
              load: Parameters<Bun.PluginBuilder["onLoad"]>[1]
            ) => {
              if (options.namespace !== SVELTE_STYLES) {
                target.onLoad(options, async (args) => {
                  const loaded = await load(args);
                  const expanded =
                    loaded &&
                    "contents" in loaded &&
                    typeof loaded.contents === "string"
                      ? expandGlobs(oxc, loaded.contents, args.path)
                      : undefined;
                  return expanded === undefined
                    ? loaded
                    : { ...loaded, contents: expanded };
                });
                return builder;
              }
              taken = true;
              target.onLoad(options, async (args) => {
                const loaded = await load(args);
                if (
                  !(loaded && "contents" in loaded) ||
                  typeof loaded.contents !== "string"
                ) {
                  throw new Error(
                    `bun-plugin-svelte loaded ${args.path} without its CSS as text: read its src/index.ts again`
                  );
                }
                styles.push(loaded.contents);
                return { contents: "", loader: "js" };
              });
              return builder;
            };
          }
          const value = Reflect.get(target, key, receiver);
          return typeof value === "function"
            ? (...args: unknown[]) => {
                const returned = value.apply(target, args);
                return returned === target ? builder : returned;
              }
            : value;
        },
      });
      plugin.setup(builder);
      if (!taken) {
        throw new Error(
          `bun-plugin-svelte registered no loader in the "${SVELTE_STYLES}" namespace: read its src/index.ts again`
        );
      }
    },
  };
}

/** The module ids unplugin-icons answers: `~icons/<set>/<name>` (and its `virtual:` form). */
const ICON_ID = /^(?:~|virtual:)icons\//u;

/**
 * unplugin's Bun adapter (3.4.0, `getBunPlugin`) hears every module: it
 * registers `onResolve` and a `file`-namespace `onLoad` with `filter: /.*\/`
 * whatever its plugin answers, and Bun 1.4.3 panics ("index out of bounds:
 * the len is 0 but the index is 0") once such an `onLoad` meets a file it
 * loads as a file (a Caw still, `.webp`). unplugin-icons resolves its own ids
 * alone and loads them in its own namespace, so its resolver is registered
 * for those ids and its `file` loader, which loads nothing, is left out.
 */
function iconIdsOnly(plugin: Bun.BunPlugin): Bun.BunPlugin {
  return {
    name: plugin.name,
    setup(build) {
      const narrowed: Bun.PluginBuilder = new Proxy(build, {
        get(target, key, receiver) {
          if (key === "onResolve") {
            return (
              options: Bun.PluginConstraints,
              answer: Parameters<Bun.PluginBuilder["onResolve"]>[1]
            ) => {
              target.onResolve({ ...options, filter: ICON_ID }, answer);
              return narrowed;
            };
          }
          if (key === "onLoad") {
            return (
              options: Bun.PluginConstraints,
              load: Parameters<Bun.PluginBuilder["onLoad"]>[1]
            ) => {
              if ((options.namespace ?? "file") !== "file") {
                target.onLoad(options, load);
              }
              return narrowed;
            };
          }
          const value = Reflect.get(target, key, receiver);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
      return plugin.setup(narrowed);
    },
  };
}

/**
 * host.css compiled by Tailwind (`@tailwindcss/postcss`, its options `base`,
 * `optimize` and `transformAssetUrls`): every `@import` inlined and a utility
 * generated for each class its `@source`s name, then the surface ladder's
 * rules keyed to the rules that step in it (core ladder-steps.ts), as the
 * dashboard's Vite config keys its own. Lightning CSS minifies and lowers it
 * after (`optimize: false`). Loaded on the first build, as Lightning CSS is:
 * the standalone binary carries the sheet prebuilt.
 */
async function tailwindHostSheet(): Promise<string> {
  const [{ default: postcss }, { default: tailwindcss }] = await Promise.all([
    import("postcss"),
    import("@tailwindcss/postcss"),
  ]);
  const { css } = await postcss([
    tailwindcss({ base: HOST_DIR, optimize: false }),
  ]).process(await readFile(HOST_CSS, "utf8"), { from: HOST_CSS });
  return (await ladderStepsKeyed(css, HOST_CSS)).css;
}

/**
 * Builds the host's files, by name: Bun's bundle of its JS, Svelte
 * compiled for the browser in production mode, and `cards.css`: the house's
 * sheet, then the libraries' component styles in their layer. Every style
 * rule in it stands in a layer, or the build fails.
 */
async function buildDecisionHost(): Promise<Map<string, Blob>> {
  const vendor: string[] = [];
  const oxc = await import("oxc-parser");
  // The commit the host is built from, which its error reports name
  // (host.ts `CAWCO_HOST_BUILD`), as the dashboard's name its own.
  const { commit } = await readBuildInfo(async () => "");
  const result = await bundled("The decision host", {
    entrypoints: [join(HOST_DIR, "host.ts"), join(HOST_DIR, "dials.ts")],
    target: "browser",
    format: "esm",
    splitting: true,
    minify: true,
    conditions: CONDITIONS,
    plugins: [
      appEnv,
      partSheets,
      queryImports,
      themeNamesImports,
      globImports(oxc),
      await iconsPlugin(),
      svelteForHost(oxc, vendor),
      agentReact,
    ],
    define: {
      "process.env.NODE_ENV": '"production"',
      CAWCO_HOST_BUILD: JSON.stringify(commit ?? "unknown"),
    },
    publicPath: PUBLIC_PATH,
    // Stills as files of their own, kept for good at their hashed names.
    loader: { ".webp": "file" },
    naming: {
      entry: "[name].[ext]",
      chunk: "chunk-[hash].[ext]",
      asset: "asset-[hash].[ext]",
    },
  });
  await refuseSchemeLowering("The decision host", result.outputs);
  const css = await compileSheets([
    { name: HOST_CSS, css: await tailwindHostSheet() },
    {
      name: "cawco:vendor-components.css",
      css: `@layer vendor {\n${vendor.join("\n")}\n}\n`,
    },
  ]);
  const unlayered = await unlayeredRules(css);
  if (unlayered.length > 0) {
    throw new Error(
      `css layers: host.css has ${unlayered.length} unlayered style rule(s); a house rule moves into its layer:\n${unlayered.join("\n")}`
    );
  }
  console.log("css layers: host.css, 0 unlayered rules");
  const cards = await shadowSheet(
    css,
    HOUSE_ROOT,
    HOUSE_REM,
    Object.values(PAGE_INSETS)
  );
  const files = pageFiles(
    "The decision host",
    result.outputs,
    pageSheet(cards)
  );
  files.set("cards.css", new Blob([cards], { type: "text/css" }));
  // Bun names a chunk by the public path; by its place beside the file that imports it, it is found under whatever address served that (decisionHostFile).
  for (const [name, file] of files) {
    if (name.endsWith(".js")) {
      const text = await file.text();
      files.set(
        name,
        new Blob([text.replaceAll(`"${PUBLIC_PATH}chunk-`, '"./chunk-')], {
          type: file.type,
        })
      );
    }
  }
  return files;
}

/**
 * The house faces (house-faces.ts) as the host serves them: each face's
 * woff2 pieces at `face-<its content's hash>.woff2`, kept for good, and
 * `faces.css`, a rule per piece pointing there.
 */
async function faceFiles(): Promise<Map<string, Blob>> {
  const { css, files } = await houseFaceSheet("");
  return new Map([
    ...files.map(([name, bytes]) => [name, new Blob([bytes])] as const),
    ["faces.css", new Blob([css])],
  ]);
}

/** The page's icon, `icon.png`. */
const iconFiles = async (): Promise<Map<string, Blob>> =>
  new Map([["icon.png", new Blob([await readFile(ICON)])]]);

/** The host's files for a release build: the bundle's outputs (`outdir`), the faces and the icon. */
export async function decisionHostAssets(
  outdir: string,
  filesUnder: (dir: string, prefix: string) => Promise<[string, string][]>
): Promise<[string, string][]> {
  await writeHostFiles(outdir, await buildHostFiles());
  return filesUnder(outdir, "decision");
}

const LEADING_SLASHES = /^\/+/u;

/** The host's files, the faces and the icon, by name: what a source checkout serves (host-build.ts builds them on a thread of its own). */
export async function buildHostFiles(): Promise<Map<string, Blob>> {
  const [files, faces, icon] = await Promise.all([
    buildDecisionHost(),
    faceFiles(),
    iconFiles(),
  ]);
  return new Map<string, Blob>([...files, ...faces, ...icon]);
}

const TYPES: Record<string, string> = {
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  png: "image/png",
  webp: "image/webp",
  woff2: "font/woff2",
};

const typeOf = (name: string) =>
  TYPES[name.slice(name.lastIndexOf(".") + 1)] ?? "application/octet-stream";

/** Names that are their content's hash, kept for good: chunks, files and faces. */
const HASHED = /^(chunk|asset|face)-/u;

/** The files whose names say nothing of their content, which the host's key is made of. */
const NAMED = ["cards.css", "dials.js", "faces.css", "host.css", "host.js"];

/** File `name` of the host as it is now; null when there is none. */
async function hostFile(name: string): Promise<Blob | null> {
  if (!standalone) {
    return (await hostFiles("decision")).get(name) ?? null;
  }
  try {
    return Bun.file(embeddedFile(`decision/${name}`));
  } catch {
    return null;
  }
}

let keyed: { key: string; of: (Blob | null)[] } | undefined;
/** The key of the host's files as they are now: their content's hash, made anew when a source checkout builds them anew. */
export async function decisionHostKey(): Promise<string> {
  const of = await Promise.all(NAMED.map(hostFile));
  if (
    !keyed ||
    (!standalone && of.some((file, at) => file !== keyed?.of[at]))
  ) {
    const hash = new Bun.CryptoHasher("sha256");
    for (const file of of) {
      hash.update((await file?.bytes()) ?? "");
    }
    keyed = { key: hash.digest("hex").slice(0, 16), of };
  }
  return keyed.key;
}

/**
 * One of the host's files, by its path under `/__cawco/decision/`: its name,
 * or `<key>/<name>` ({@link decisionHostKey}), what it loads beside itself
 * found under the same key; null when there is none. A chunk's, a file's or
 * a face's name is its hash, and any name at the key now is one file's, kept
 * for good; at another address the entries and the sheets, named the same
 * build after build, are never kept. CawCo's own, the same for everyone and
 * said to anyone, as the dashboard's are: any page may read them.
 */
export async function decisionHostFile(path: string): Promise<Response | null> {
  const [name = "", key, ...more] = normalize(path)
    .replace(LEADING_SLASHES, "")
    .split("/")
    .toReversed();
  if (name.startsWith("..") || more.length > 0) {
    return null;
  }
  const file = await hostFile(name);
  if (!file) {
    return null;
  }
  const kept =
    HASHED.test(name) ||
    (key !== undefined && key === (await decisionHostKey()));
  return new Response(file, {
    headers: {
      "access-control-allow-origin": "*",
      "cache-control": kept
        ? "public, max-age=31536000, immutable"
        : "no-store",
      "content-type": typeOf(name),
    },
  });
}
