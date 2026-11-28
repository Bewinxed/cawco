/**
 * A decision page's host bundle (Projects spec §5.8): what draws a decision
 * page's program in the page the hub serves at its artifact's route (hub
 * decision-program.ts `programHost`), the same in the panel, a tab of its
 * own and the app's web view. Its code is the dashboard's
 * `lib/cawco/decisions/host/`: the one OpenUI renderer (OpenUiRenderer.svelte)
 * with the decision library's Svelte components drawn in the house's
 * utilities, its JS bundled by Bun with Svelte's compiler (bun-plugin-svelte),
 * and its sheet (`host.css`, beside them) compiled by Tailwind through PostCSS
 * (tailwindcss.com/docs/installation/using-postcss) over the dashboard's
 * design layer, then minified and lowered by Lightning CSS (page-css.ts), as
 * the canvas host is built (canvas-host.ts): the standalone binary carries it
 * prebuilt under `decision/` (`build-binary.ts`), and a source checkout builds
 * it on first request, on a thread of its own (host-build.ts).
 *
 * Paths, on every preview origin: `/__cawco/decision/<file>`, the bundle's
 * entry (`host.js`, `host.css`), its chunks (Pele's diagram types, each
 * loaded when a page first draws one) and its files (Caw's stills);
 * `faces.css`, the house faces' rules (house-faces.ts), each face's woff2
 * pieces beside it as `face-<hash>.woff2`, linked by a program's page and
 * imported by an HTML page's `{{KIT_CSS}}`; `dials.js`, the entry an HTML
 * page's `{{DIALS}}` loads (the host's `dials.ts`: `cawcoDials` on the
 * design graph's own dial controls, drawn in a shadow root of their own),
 * and `dials.css`, `host.css` made for that shadow root (page-css.ts
 * `shadowSheet`), which the page's own document never loads; `icon.png`, the
 * plain CawCo icon the dashboard's tab wears (`tab-icon-working.png`), which
 * every decision page names, so a page in a tab of its own asks the origin
 * for no `/favicon.ico` it doesn't serve.
 */

import { readFile } from "node:fs/promises";
import { dirname, join, normalize, resolve } from "node:path";
import { readBuildInfo } from "@cawco/core/build-info";
import { refuseSchemeLowering } from "@cawco/core/bundle-css-guard";
import { bundled } from "@cawco/core/bundled";
import { unlayeredRules } from "@cawco/core/css-layers";
import { DIALS_REM, DIALS_ROOT } from "@cawco/core/dials-root";
import { servedTypeOf } from "@cawco/core/file-kinds";
import { houseFaceSheet } from "@cawco/core/house-faces";
import { embeddedFile, standalone } from "@cawco/core/runtime";
import { SveltePlugin } from "bun-plugin-svelte";
import { agentReact } from "./agent-react";
import { hostFiles, writeHostFiles } from "./host-build";
import { compileSheets, pageFiles, shadowSheet } from "./page-css";

const HOST_DIR = new URL(
  "../../../apps/dashboard/src/lib/cawco/decisions/host/",
  import.meta.url
).pathname;
/** The one file view's folder: its `file.ts` entry. */
const FILE_VIEW_DIR = new URL(
  "../../../apps/dashboard/src/lib/cawco/files/viewer/",
  import.meta.url
).pathname;
/** The host's sheet: the design layer and the `@source`s Tailwind reads. */
const HOST_CSS = join(HOST_DIR, "host.css");
/** The plain CawCo icon, the dashboard's tab's while sessions work: a decision page's icon. */
const ICON = new URL(
  "../../../apps/dashboard/src/lib/assets/brand/tab-icon-working.png",
  import.meta.url
).pathname;
/** Where the page loads the bundle's chunks and files from, on any preview origin. */
const PUBLIC_PATH = "/__cawco/decision/";

const RAW = /\?raw$/u;
const ANY = /.*/u;

/**
 * Vite's `?raw` import, which the kit's class merging reads the token theme
 * by (lib/utils.ts): the file's text as its default export, as Bun's text
 * loader gives one.
 */
const rawImports: Bun.BunPlugin = {
  name: "raw imports",
  setup(build) {
    build.onResolve({ filter: RAW }, ({ path, importer }) => ({
      path: resolve(dirname(importer), path.replace(RAW, "")),
      namespace: "raw",
    }));
    build.onLoad({ filter: ANY, namespace: "raw" }, async ({ path }) => ({
      contents: await readFile(path, "utf8"),
      loader: "text",
    }));
  },
};

/**
 * What `@pierre/diffs` and `@pierre/theming` import of Shiki and the two
 * theme catalogs: the one file view draws code with the library's
 * Highlights backend and the house theme (dashboard diff-theme.svelte.ts),
 * so none of it runs, but the library picks its backend at run time and a
 * bundler emits every grammar and theme. Left out here as the dashboard's
 * build leaves it out (apps/dashboard/vite/leave-out-shiki.ts, upstream
 * pierrecomputer/pierre#1253): a module that throws if anything calls into
 * it.
 */
const SHIKI_LEFT_OUT =
  /^(?:shiki(?:\/|$)|@shikijs\/|@pierre\/theming\/themes$|@pierre\/highlights\/themes\/loader$)/u;
const PIERRE_FILE = /[\\/]@pierre[\\/](?:diffs|theming)[\\/]/u;
const SHIKI_STUB = [
  "const refuse = () => {",
  `  throw new Error("Shiki is left out of the decision host; @pierre/diffs runs on its Highlights backend (hub decision-host.ts).");`,
  "};",
  "const left = new Proxy(refuse, { get: refuse, apply: refuse, construct: refuse });",
  ...[
    "createCssVariablesTheme",
    "createHighlighterCore",
    "EncodedTokenMetadata",
    "INITIAL",
    "bundledLanguages",
    "createOnigurumaEngine",
    "createJavaScriptRegexEngine",
  ].map((name) => `export const ${name} = left;`),
  "export default left;",
].join("\n");
const leaveOutShiki: Bun.BunPlugin = {
  name: "leave out Shiki",
  setup(build) {
    build.onResolve({ filter: SHIKI_LEFT_OUT }, ({ importer }) =>
      PIERRE_FILE.test(importer)
        ? { path: "shiki-left-out", namespace: "shiki-left-out" }
        : undefined
    );
    build.onLoad({ filter: ANY, namespace: "shiki-left-out" }, () => ({
      contents: SHIKI_STUB,
      loader: "js",
    }));
  },
};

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

/** A compiled component's import of the Svelte runtime: `import 'svelte/…'` or `from 'svelte/…'`, either quote. */
const SVELTE_IMPORT = /(\bfrom |\bimport )["'](svelte\/[^"']+)["']/gu;

/** The hub package's own folder: unplugin-icons finds its icon sets (`@iconify-json/*`) from it. */
const HUB_DIR = new URL("../", import.meta.url).pathname;

/**
 * The house's icons as the dashboard names them (`~icons/<set>/<name>`,
 * unplugin-icons with its Svelte compiler, vite.config.ts), for the kit parts
 * the host draws (the button's pending check, the alert's glyph). Each icon is
 * unplugin-icons' own runes component (24.0.0, src/core/compilers/svelte.ts)
 * compiled to JS here, its `compiler` option's custom form: Bun hands a
 * plugin's module to no other plugin's loader, so bun-plugin-svelte never
 * reads the `.svelte` source the Svelte compiler option writes. Loaded on the
 * first build only.
 */
async function iconsPlugin(): Promise<Bun.BunPlugin> {
  const [{ default: icons }, { compile }] = await Promise.all([
    import("unplugin-icons"),
    import("svelte/compiler"),
  ]);
  return iconIdsOnly(
    icons.bun({
      collectionsNodeResolvePath: HUB_DIR,
      compiler: {
        extension: "js",
        compiler: (svg: string) => {
          const open = svg.indexOf(">", svg.indexOf("<svg "));
          const component = `<script>const{...p}=$props()</script>${svg.slice(0, open)} {...p}>${svg.slice(open + 1)}`;
          // A plugin's module has no folder to resolve from: its Svelte
          // imports go to the runtime the host's own components use.
          return compile(component, {
            generate: "client",
            dev: false,
          }).js.code.replace(
            SVELTE_IMPORT,
            (_, lead: string, specifier: string) =>
              `${lead}"${Bun.resolveSync(specifier, HOST_DIR)}"`
          );
        },
      },
    })
  );
}

/** bun-plugin-svelte's namespace for a component's styles: `import "bun-svelte:<name>.css"`, which it appends to the component's JS. */
const SVELTE_STYLES = "bun-svelte";

/**
 * bun-plugin-svelte, with each component's styles kept out of Bun's CSS
 * bundler and put in `styles` instead, Bun getting an empty module in their
 * place. The host's components and the kit's draw in utilities and carry
 * none (the cutover's style checks hold them to it); what arrives is a
 * library's own sheet (bits-ui's, reached through the kit's checkbox), which
 * the host's sheet puts in the libraries' layer, as the dashboard's build
 * does (vite.config.ts `vendorComponentSheets`). Pinned to the plugin
 * version it was read in (0.0.6, src/index.ts); one that loads them
 * otherwise fails the build here.
 */
function svelteStylesApart(styles: string[]): Bun.BunPlugin {
  const plugin = SveltePlugin({ development: false });
  return {
    name: `${plugin.name}, styles apart`,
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
                target.onLoad(options, load);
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
 * generated for each class its `@source`s name. Lightning CSS minifies and
 * lowers it after (`optimize: false`). Loaded on the first build, as
 * Lightning CSS is: the standalone binary carries the sheet prebuilt.
 */
async function tailwindHostSheet(): Promise<string> {
  const [{ default: postcss }, { default: tailwindcss }] = await Promise.all([
    import("postcss"),
    import("@tailwindcss/postcss"),
  ]);
  const { css } = await postcss([
    tailwindcss({ base: HOST_DIR, optimize: false }),
  ]).process(await readFile(HOST_CSS, "utf8"), { from: HOST_CSS });
  return css;
}

/**
 * Builds the host's files, by name: Bun's bundle of its JS, Svelte
 * compiled for the browser in production mode, and `host.css`: the house's
 * sheet, then the libraries' component styles in their layer. Every style
 * rule in it stands in a layer, or the build fails.
 */
export async function buildDecisionHost(): Promise<Map<string, Blob>> {
  const vendor: string[] = [];
  // The commit the host is built from, which its error reports name
  // (host.ts `CAWCO_HOST_BUILD`), as the dashboard's name its own.
  const { commit } = await readBuildInfo(async () => "");
  const result = await bundled("The decision host", {
    entrypoints: [
      join(HOST_DIR, "host.ts"),
      join(HOST_DIR, "dials.ts"),
      // The one file view, alone on a preview's origin (core file-viewer.ts).
      join(FILE_VIEW_DIR, "file.ts"),
    ],
    target: "browser",
    format: "esm",
    splitting: true,
    minify: true,
    conditions: ["browser", "production"],
    plugins: [
      appEnv,
      rawImports,
      leaveOutShiki,
      await iconsPlugin(),
      svelteStylesApart(vendor),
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
  const files = pageFiles("The decision host", result.outputs, css);
  files.set(
    "dials.css",
    new Blob([await shadowSheet(css, DIALS_ROOT, DIALS_REM)], {
      type: "text/css",
    })
  );
  return files;
}

/**
 * The house faces (house-faces.ts) as the host serves them: each face's
 * woff2 pieces at `face-<its content's hash>.woff2`, kept for good, and
 * `faces.css`, a rule per piece pointing there.
 */
async function faceFiles(): Promise<Map<string, Blob>> {
  const { css, files } = await houseFaceSheet(PUBLIC_PATH);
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

/** Names that are their content's hash, kept for good: chunks, files and faces. */
const HASHED = /^(chunk|asset|face)-/u;

/**
 * One of the host's files, by its path under `/__cawco/decision/`; null
 * when there is none. A chunk's, a file's or a face's name is its hash,
 * kept for good; the entries and `faces.css` are named the
 * same build after build, so never kept.
 */
export async function decisionHostFile(path: string): Promise<Response | null> {
  const name = normalize(path).replace(LEADING_SLASHES, "");
  if (name.startsWith("..") || name.includes("/")) {
    return null;
  }
  const cache = HASHED.test(name)
    ? "public, max-age=31536000, immutable"
    : "no-store";
  if (standalone) {
    try {
      return new Response(Bun.file(embeddedFile(`decision/${name}`)), {
        headers: { "content-type": servedTypeOf(name), "cache-control": cache },
      });
    } catch {
      return null;
    }
  }
  const output = (await hostFiles("decision")).get(name);
  return output
    ? new Response(output, {
        headers: { "content-type": servedTypeOf(name), "cache-control": cache },
      })
    : null;
}
