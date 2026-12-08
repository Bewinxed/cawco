/**
 * `bun build.js [--composed] [--only=index]`: the one page, built.
 *
 * 1. The cards' sheet, from the decision host's own build (hub
 *    decision-host.ts `buildHostFiles`): `dials.css`, the house's sheet made
 *    for a shadow root, and `faces.css`, the house faces with their woff2.
 * 2. The page, by apps/dashboard's own Vite: its own config with every plugin
 *    but SvelteKit's app build (as the stage builds a states file, agent
 *    stage-host host.ts `buildCanvas`), SvelteKit's client modules stood in
 *    (`$app/navigation` and its kin, as the stage stands them in), and one
 *    option set on vite-plugin-svelte (`dynamicCompileOptions`): a
 *    `*.element.svelte` file is compiled with Svelte's `customElement`.
 * 3. The preview overlay, as the hub bundles it (preview proxy.ts
 *    `bundleOverlay`). With `--composed`, its two reads of a press's target
 *    read the press's composed path instead (README, "Picks").
 *
 * Everything is written to `dist/` beside this file (git-ignored).
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { buildHostFiles } from "../../packages/hub/src/decision-host";

const HERE = import.meta.dirname;
const DASH = join(HERE, "../../apps/dashboard");
const DIST = join(HERE, "dist");
const OVERLAY_DIR = join(HERE, "../../packages/preview/src/overlay");
const composed = process.argv.includes("--composed");
/** `--only=index`: the decision page's entry alone, as a decision page would be built (the reference page and the sweep left out). */
const only = process.argv.find((arg) => arg.startsWith("--only="))?.slice(7);
/** The spike's own files name the project's modules as `$lib/…`. */
const LIB = /^\$lib\//u;
/** The overlay's two files the `--composed` build reads a press's target in. */
const PATCHED_FILE = /overlay\/(witness|pick)\.ts$/u;
const started = performance.now();
rmSync(DIST, { recursive: true, force: true });
mkdirSync(join(DIST, "__cawco/decision"), { recursive: true });
// ---- 1. The cards' sheet and the house faces -----------------------------
const host = await buildHostFiles();
const cardSheet = await host.get("dials.css")?.text();
const faces = await host.get("faces.css")?.text();
if (!(cardSheet && faces)) {
  throw new Error("The decision host built no dials.css or faces.css.");
}
for (const [name, file] of host) {
  if (name.startsWith("face-")) {
    writeFileSync(
      join(DIST, "__cawco/decision", name),
      new Uint8Array(await file.arrayBuffer())
    );
  }
}
const sheetDone = performance.now();
/**
 * Every custom property the cards' sheet declares (Tailwind's own `--tw-*`
 * aside, registered by the project's document): the names a card's shadow
 * tree sets on an ancestor of each slot, which a slotted component would
 * inherit in place of the project's.
 */
const tokens = [
  ...new Set(
    [...cardSheet.matchAll(/[{;](--[\w-]+):/gu)]
      .map((match) => match[1])
      .filter((name) => !name.startsWith("--tw-"))
  ),
].sort();
/**
 * The page's own part of the cards (sheet.js `pageSheet`): the house faces,
 * which no shadow root loads; and the inheritance a slot passes down,
 * contained: each of those names taken at the page's body, and given back
 * at each option's light-DOM root. `data-no-restore` on the root turns it
 * off, to show what it contains.
 */
const pageSheet = [
  faces,
  `body{${tokens.map((name) => `--cawco-page${name}:var(${name})`).join(";")}}`,
  `:root:not([data-no-restore]) [data-cawco-live]{${tokens.map((name) => `${name}:var(--cawco-page${name})`).join(";")}}`,
].join("\n");
// ---- 2. The page, by the project's own Vite -------------------------------
const KIT_APP_BUILD = new Set([
  "vite-plugin-sveltekit-adapter",
  "vite-plugin-sveltekit-compile",
  "vite-plugin-sveltekit-guard",
  "vite-plugin-sveltekit-service-worker",
]);
const SAYS = (name) => `console.info("[cawco] ${name} on a page does nothing")`;
const KIT_STUBS = {
  navigation: [
    ...[
      "goto",
      "invalidate",
      "invalidateAll",
      "refreshAll",
      "preloadData",
      "preloadCode",
    ].map(
      (name) =>
        `export const ${name} = () => { ${SAYS(name)}; return Promise.resolve(); };`
    ),
    ...["pushState", "replaceState"].map(
      (name) => `export const ${name} = () => { ${SAYS(name)}; };`
    ),
    ...[
      "afterNavigate",
      "beforeNavigate",
      "onNavigate",
      "disableScrollHandling",
    ].map((name) => `export const ${name} = () => {};`),
  ].join("\n"),
  state: `export const page = { url: new URL(location.href), params: {}, route: { id: null }, status: 200, error: null, data: {}, form: null, state: {}, shallow: null };
export const navigating = { from: null, to: null, type: null, willUnload: null, delta: null, complete: null };
export const updated = { current: false, check: async () => false };`,
  stores: `import { readable } from "svelte/store";
export const page = readable({ url: new URL(location.href), params: {}, route: { id: null }, status: 200, error: null, data: {}, form: null, state: {} });
export const navigating = readable(null);
export const updated = { ...readable(false), check: async () => false };
export const getStores = () => ({ page, navigating, updated });`,
  forms: `export const enhance = () => ({ destroy() {} });
export const applyAction = () => Promise.resolve();
export const deserialize = (result) => JSON.parse(result);`,
};
const VIRTUAL = {
  "cawco:card-sheet": `export default ${JSON.stringify(cardSheet)};`,
  "cawco:page-sheet": `export default ${JSON.stringify(pageSheet)};`,
  ...Object.fromEntries(
    Object.entries(KIT_STUBS).map(([name, code]) => [`cawco:kit/${name}`, code])
  ),
};
const onePage = {
  name: "cawco:one-page",
  enforce: "pre",
  config: {
    order: "post",
    handler: () => ({
      resolve: {
        alias: [
          ...Object.keys(KIT_STUBS).map((name) => ({
            find: new RegExp(`^\\$app/${name}$`, "u"),
            replacement: `cawco:kit/${name}`,
          })),
          // The spike's own files name the project's modules as its own do (`#lib`), from outside its package.
          { find: LIB, replacement: `${join(DASH, "src/lib")}/` },
        ],
      },
    }),
  },
  configResolved(resolved) {
    const svelte = resolved.plugins.find(
      (one) => one.name === "vite-plugin-svelte:config"
    );
    if (!svelte?.api?.options) {
      throw new Error("vite-plugin-svelte:config exposes no options.");
    }
    svelte.api.options.dynamicCompileOptions = ({ filename }) =>
      filename.endsWith(".element.svelte")
        ? { customElement: true }
        : undefined;
  },
  /** A virtual module; or a package the spike's own files import, found from the project's root as its own files find it. */
  resolveId(id, importer) {
    if (id in VIRTUAL) {
      return `\0${id}`;
    }
    const bare = !(
      id.startsWith(".") ||
      id.startsWith("/") ||
      id.startsWith("\0")
    );
    return bare && importer?.startsWith(HERE)
      ? this.resolve(id, join(DASH, "src/app.html"), { skipSelf: true })
      : null;
  },
  load: (id) => (id.startsWith("\0") ? (VIRTUAL[id.slice(1)] ?? null) : null),
};
const flat = async (list) => {
  const out = [];
  for (const each of await list) {
    const one = await each;
    if (Array.isArray(one)) {
      out.push(...(await flat(one)));
    } else if (one) {
      out.push(one);
    }
  }
  return out;
};
/** The page shells, under the project's root (Vite's html entries stand there), in its git-ignored `.cawco/`. */
const SHELLS = join(DASH, ".cawco/one-page");
mkdirSync(SHELLS, { recursive: true });
const shell = readFileSync(join(HERE, "page/shell.html"), "utf8");
const entries = {};
for (const [name, entry] of [
  ["index", "page/main.js"],
  ["own", "page/own.js"],
  ["sweep", "page/sweep.js"],
]) {
  const file = join(SHELLS, `${name}.html`);
  writeFileSync(
    file,
    shell.replace("%ENTRY%", relative(SHELLS, join(HERE, entry)))
  );
  if (!only || only === name) {
    entries[name] = file;
  }
}
process.chdir(DASH);
process.env.CAWCO_STAGE = "1";
process.env.NODE_ENV = "production";
const vite = await import(join(DASH, "node_modules/vite/dist/node/index.js"));
const loaded = await vite.loadConfigFromFile(
  { command: "build", mode: "production", isSsrBuild: false, isPreview: false },
  join(DASH, "vite.config.ts"),
  DASH,
  "warn"
);
const config = loaded?.config ?? {};
const own = (await flat(config.plugins ?? [])).filter(
  (one) =>
    !(
      typeof one.name === "string" &&
      (KIT_APP_BUILD.has(one.name) ||
        one.name.startsWith("vite-plugin-sveltekit-adapter"))
    )
);
console.log("plugins", own.map((one) => one.name).join(", "));
const pageStarted = performance.now();
await vite.build({
  ...config,
  configFile: false,
  root: DASH,
  base: "/",
  mode: "production",
  cacheDir: join(DASH, ".cawco/one-page/vite-cache"),
  clearScreen: false,
  logLevel: "warn",
  publicDir: false,
  plugins: [...own, onePage],
  define: {
    ...(config.define ?? {}),
    __SVELTEKIT_PAYLOAD__: "undefined",
    __SVELTEKIT_HAS_SERVER_LOAD__: "true",
    __SVELTEKIT_HAS_UNIVERSAL_LOAD__: "true",
    __SVELTEKIT_HAS_REROUTE__: "true",
  },
  build: {
    ...(config.build ?? {}),
    outDir: join(DIST, "page"),
    emptyOutDir: true,
    copyPublicDir: false,
    manifest: false,
    sourcemap: false,
    reportCompressedSize: false,
    modulePreload: { polyfill: false },
    rolldownOptions: { input: entries },
  },
});
const pageDone = performance.now();
// ---- 3. The overlay -------------------------------------------------------
/** The overlay's two reads of a press's target, read off its composed path instead: the first node it went through, inside a shadow root. */
const PATCHES = {
  "witness.ts": [
    [
      'const targetOf = getterOf(Event.prototype, "target");',
      "const { composedPath } = Event.prototype;\nconst targetOf = function (this: Event) { return call<unknown[]>(composedPath, this)[0] ?? null; };",
    ],
  ],
  "pick.ts": [
    [
      "event.target instanceof Element",
      "event.composedPath()[0] instanceof Element",
    ],
    [
      "const option = optionOf(event.target);",
      "const option = optionOf(event.composedPath()[0] as Element);",
    ],
  ],
};
const patched = {
  name: "composed path",
  setup(build) {
    build.onLoad({ filter: PATCHED_FILE }, ({ path }) => {
      let code = readFileSync(path, "utf8");
      for (const [from, to] of PATCHES[path.split("/").pop() ?? ""] ?? []) {
        if (!code.includes(from)) {
          throw new Error(`${path} no longer holds: ${from}`);
        }
        code = code.replace(from, to);
      }
      return { contents: code, loader: "ts" };
    });
  },
};
const worker = await Bun.build({
  entrypoints: [join(OVERLAY_DIR, "doc-worker.ts")],
  target: "browser",
  minify: true,
  format: "iife",
});
const overlay = await Bun.build({
  entrypoints: [join(OVERLAY_DIR, "overlay.ts")],
  target: "browser",
  minify: true,
  format: "iife",
  plugins: composed ? [patched] : [],
  define: {
    __CAWCO_DOC_WORKER__: JSON.stringify(await worker.outputs[0].text()),
  },
});
writeFileSync(
  join(DIST, "__cawco/overlay.js"),
  await overlay.outputs[0].text()
);
const done = performance.now();
writeFileSync(
  join(DIST, "build.json"),
  JSON.stringify(
    {
      composed,
      tokens: tokens.length,
      cardSheetBytes: cardSheet.length,
      pageSheetBytes: pageSheet.length,
      ms: {
        cardSheet: Math.round(sheetDone - started),
        page: Math.round(pageDone - pageStarted),
        all: Math.round(done - started),
      },
    },
    null,
    2
  )
);
console.log(readFileSync(join(DIST, "build.json"), "utf8"));
console.log("written to", relative(process.cwd(), DIST), dirname(""));
