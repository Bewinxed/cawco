/**
 * The stage's host bundled into one ES module (host.ts), as the preview
 * overlay and the canvas host are: the standalone binary carries it prebuilt
 * as `stage/host.mjs` (`build-binary.ts`); a source checkout bundles it on
 * the first stage it starts. It runs in the project's own runtime, `node` or
 * `bun`, so it is built for Node. code-inspector's transform is in it,
 * Babel and all (5.8 MB, the spike's measure); its MIT notice heads the file.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { binaryAssets } from "@cawco/core/binary-assets";
import { refuseSchemeLowering } from "@cawco/core/bundle-css-guard";
import { bundled } from "@cawco/core/bundled";
import { makeFolder } from "@cawco/core/folders";
import { houseFaceSheet } from "@cawco/core/house-faces";
import { embeddedFile, standalone } from "@cawco/core/runtime";
import { themeVariablesCss } from "@cawco/core/theme-css";
import { COMPILER } from "./compiler";
import { VUE_COMPILER_DOM_KEY } from "./vue-sfc";

const HOST = new URL("./host.ts", import.meta.url).pathname;

/**
 * The libraries bundled whole into the host, each with where it comes from
 * and, when the host does not import it itself, the module it is bundled
 * through: their licences head the file. Each is resolved only while the
 * host is built ({@link notice}): this module is imported by every agent,
 * and a compiled binary has no packages to resolve from.
 */
const BUNDLED: [name: string, home: string, through?: string][] = [
  ["@code-inspector/core", "https://github.com/zh-lx/code-inspector"],
  ["magic-string", "https://github.com/rich-harris/magic-string"],
  ["svelte2tsx", "https://github.com/sveltejs/language-tools"],
  ["vue-component-meta", "https://github.com/vuejs/language-tools"],
  ["react-docgen", "https://github.com/reactjs/react-docgen"],
  [
    "react-docgen-typescript",
    "https://github.com/styleguidist/react-docgen-typescript",
  ],
  ["@jridgewell/trace-mapping", "https://github.com/jridgewell/sourcemaps"],
  ["@jridgewell/remapping", "https://github.com/jridgewell/sourcemaps"],
  ["css-tree", "https://github.com/csstree/csstree"],
  ["rolldown", "https://github.com/rolldown/rolldown"],
  ["postcss", "https://github.com/postcss/postcss"],
  // The agent reaches tailwindcss only through @cawco/design-tokens, whose dependency it is.
  [
    "tailwindcss",
    "https://github.com/tailwindlabs/tailwindcss",
    "@cawco/design-tokens/tailwind-theme",
  ],
];
const LICENCE_FILES = ["LICENSE", "LICENSE.md", "license", "LICENCE"];

/** Each bundled library's licence, as its package ships it. */
const notice = async (): Promise<string> => {
  const parts = await Promise.all(
    BUNDLED.map(async ([name, home, through]) => {
      const from = through ? Bun.resolveSync(through, HOST) : HOST;
      const pkg = join(Bun.resolveSync(`${name}/package.json`, from), "..");
      const file = LICENCE_FILES.map((one) => join(pkg, one)).find(
        (one) => Bun.file(one).size > 0
      );
      if (!file) {
        throw new Error(
          `${name} ships no licence file this build knows: read its package again.`
        );
      }
      const text = await readFile(file, "utf8");
      return ` * Bundles ${name} (${home}):\n *\n${text
        .trim()
        .split("\n")
        .map((line) => ` * ${line}`.trimEnd())
        .join("\n")}`;
    })
  );
  return `/*!\n${parts.join("\n *\n")}\n */`;
};

/**
 * code-inspector's core as the stamp uses it (stamp.ts), pinned to the
 * version it was read in: another version that reads otherwise fails the
 * build here, never a stage at its start or a project's compile.
 *
 * - It reads its browser client (`client.umd.js`, `client.iife.js`, 745 KB)
 *   from beside itself as it loads, for the full plugin to put into pages.
 *   The stamp uses the transform alone and no client, and the bundle has no
 *   files beside it: both reads become empty strings.
 * - Its `transformCode` catches any error of a transform and hands the
 *   source back unstamped, which no caller can tell from a file with no
 *   element: the catch throws the error on instead, for the stamp to serve
 *   the file as written and say why (stamp.ts `stampedModule`). Its options
 *   take no Babel parser plugins to fix the error itself (2.0.9's
 *   `transformJsx` parses with its own fixed list).
 * - Its Vue transform imports `@vue/compiler-dom` by a bare name at run
 *   time, which resolves from the bundle's own file, outside the project:
 *   the import takes the project's own copy where the stamp names it
 *   (vue-sfc.ts `VUE_COMPILER_DOM_KEY`).
 */
const CORE_DIST = /@code-inspector[/\\]core[/\\]dist[/\\]index\.mjs$/u;
const CLIENT_READ =
  /(\w+) = (\w+)\.resolve\(\w+, "\.\/client\.(?:umd|iife)\.js"\), (\w+) = \w+\.readFileSync\(\1, "utf-8"\)/gu;
const SWALLOWED =
  /(try \{\n\s*return \w+ === "vue" \? yield [\s\S]*?\} catch \((\w+)\) \{\n\s*)return \w+;/gu;
const VUE_COMPILER_IMPORT =
  /(const (\w+) = "@vue\/compiler-dom";[\s\S]*?)import\(\s*\/\* @vite-ignore \*\/\s*\2\s*\)/gu;
const codeInspectorAsUsed: Bun.BunPlugin = {
  name: "code-inspector-as-used",
  setup(build) {
    build.onLoad({ filter: CORE_DIST }, async ({ path }) => {
      const source = await readFile(path, "utf8");
      const reads = source.match(CLIENT_READ)?.length ?? 0;
      const swallows = source.match(SWALLOWED)?.length ?? 0;
      const vueImports = source.match(VUE_COMPILER_IMPORT)?.length ?? 0;
      if (reads !== 2 || swallows !== 1 || vueImports !== 1) {
        throw new Error(
          `@code-inspector/core reads its client in ${reads} places, swallows a transform's error in ${swallows} and imports @vue/compiler-dom by name in ${vueImports}, where this build knows 2, 1 and 1: read its dist/index.mjs again.`
        );
      }
      return {
        contents: source
          .replace(CLIENT_READ, '$1 = "", $3 = ""')
          .replace(SWALLOWED, "$1throw $2;")
          .replace(
            VUE_COMPILER_IMPORT,
            `$1import(globalThis[Symbol.for(${JSON.stringify(VUE_COMPILER_DOM_KEY)})] ?? $2)`
          ),
        loader: "js",
      };
    });
  },
};

/**
 * The docgen tools' peer (docgen.ts), the project's own: left out of the
 * bundle, so each tool's `require` of it is the project's copy, resolved
 * from where the host is written (the toolchain root's `.cawco/stage/`) as Node
 * resolves it, and only when a file of that framework is read.
 */
const PEERS = ["svelte/compiler"];

/** Each bundled tool's `typescript` is the one the props' readers run on (compiler.ts), chosen as the first of them loads it. */
const oneCompiler: Bun.BunPlugin = {
  name: "one-compiler",
  setup(build) {
    const namespace = "one-compiler";
    build.onResolve({ filter: TYPESCRIPT }, ({ path }) => ({
      path,
      namespace,
    }));
    build.onLoad({ filter: TYPESCRIPT, namespace }, () => ({
      contents: `module.exports = require(${JSON.stringify(COMPILER_CHOICE)}).compiler();`,
      loader: "js",
    }));
  },
};
const TYPESCRIPT = /^typescript$/u;
const COMPILER_CHOICE = new URL("./compiler.ts", import.meta.url).pathname;

/** svelte2tsx's shims for the code it writes, which the checker reads beside it; the bundle has no files beside it. */
const svelteShims = async (): Promise<string> =>
  await readFile(
    join(
      Bun.resolveSync("svelte2tsx/package.json", HOST),
      "..",
      "svelte-shims-v4.d.ts"
    ),
    "utf8"
  );

const CANVAS = new URL("./canvas/runtime.ts", import.meta.url).pathname;
const READER = new URL("./canvas/reader.ts", import.meta.url).pathname;
const STORY = new URL("./canvas/story.ts", import.meta.url).pathname;
const PAGES = new URL("./canvas/pages.ts", import.meta.url).pathname;

/**
 * The house faces the canvas page's own style is set in (DESIGN.md's type), as every
 * surface serves them (core house-faces.ts): a rule per woff2 piece, pointed
 * at `faces/<file>` beside the canvas page (the host serves them there), and
 * each piece's bytes in base64.
 */
async function canvasFaces(): Promise<{
  css: string;
  files: Record<string, string>;
}> {
  const { css, files } = await houseFaceSheet("faces/");
  return {
    css,
    files: Object.fromEntries(
      files.map(([name, bytes]) => [
        name,
        Buffer.from(bytes).toString("base64"),
      ])
    ),
  };
}

/** The text of a bundle's one output file. */
const outputText = (
  what: string,
  outputs: Bun.BuildArtifact[]
): Promise<string> => {
  const [built] = outputs;
  if (!built) {
    throw new Error(`${what} built no file.`);
  }
  return built.text();
};

/**
 * A canvas page's browser runtime, bundled: an ES module the stage serves
 * as `cawco:stage/<served>`. `canvas/runtime.ts` for every page a person
 * uses (`runtime.js`), `canvas/reader.ts` for the stage's own page, which
 * reads the report (`reader.js`), `canvas/story.ts` for a build
 * (`story.js`): each bundle carries only what its entry imports, so no page
 * a person uses carries the reader, and no build the canvas page.
 */
async function canvasRuntime(entry: string, what: string): Promise<string> {
  const result = await bundled(what, {
    entrypoints: [entry],
    target: "browser",
    format: "esm",
    minify: true,
  });
  await refuseSchemeLowering(what, result.outputs);
  return await outputText(what, result.outputs);
}

/** A script a document the stage serves carries inline, bundled: a browser IIFE. A design folder's canvas (canvas/pages.ts, host.ts `servePages`). */
async function inlineScript(entry: string, what: string): Promise<string> {
  const result = await bundled(what, {
    entrypoints: [entry],
    target: "browser",
    format: "iife",
    minify: true,
  });
  await refuseSchemeLowering(what, result.outputs);
  return await outputText(what, result.outputs);
}

/** The host, bundled: its text. */
export async function buildStageHost(): Promise<string> {
  const [runtime, reader, story, pages, tokens, faces] = await Promise.all([
    canvasRuntime(CANVAS, "The canvas runtime"),
    canvasRuntime(READER, "The stage's reading runtime"),
    canvasRuntime(STORY, "A build's mount"),
    inlineScript(PAGES, "A design's canvas"),
    themeVariablesCss(),
    canvasFaces(),
  ]);
  const result = await bundled("The stage host", {
    entrypoints: [HOST],
    target: "node",
    format: "esm",
    minify: true,
    banner: await notice(),
    plugins: [codeInspectorAsUsed, oneCompiler],
    external: [...PEERS, `${LINKER_BINDING}*`],
    define: {
      __SVELTE_SHIMS__: JSON.stringify(await svelteShims()),
      __CANVAS_RUNTIME__: JSON.stringify(runtime),
      __CANVAS_READER__: JSON.stringify(reader),
      __CANVAS_STORY__: JSON.stringify(story),
      __PAGES_STAGE__: JSON.stringify(pages),
      __CANVAS_TOKENS__: JSON.stringify(tokens),
      __CANVAS_FACES__: JSON.stringify(faces.css),
      __CANVAS_FACE_FILES__: JSON.stringify(faces.files),
    },
  });
  await refuseSchemeLowering("The stage host", result.outputs);
  return await outputText("The stage host", result.outputs);
}

/**
 * The environment the host's bun runs with, past the stage's own words.
 *
 * `BUN_JSC_heapGrowthMaxIncrease`: how far JavaScriptCore lets its heap grow
 * past what the last full collection left before it collects the old space
 * again. Bun sets each `BUN_JSC_<option>` with `JSC::Options::setOption` as
 * it starts (its `JSCInitialize`, src/jsc/bindings/ZigGlobalObject.cpp). On
 * a machine of 16 GB or more the limit is `(3 · e^(−2 · heap/RAM) + 1) ·
 * heap` (WebKit heap/Heap.cpp `proportionalHeapSize`, OptionsList.h
 * `heapGrowthMaxIncrease` 3): about 4× for a 1 GB stage on build-box's RAM.
 * An edit's work (its compile, its props' checker, its section read again)
 * outlives the eden collections run while it does, so a stage climbed some
 * 30 to 50 MB of heap a round of edits, 0.9 GB to 1.5 GB and RSS 1.2 GB to
 * 2.2 GB over 13, freed only when the limit was reached. At 0.3 the old
 * space is collected at 1.3× instead, as the edits come: across the same
 * 13 rounds the heap held at 0.9–1.0 GB and RSS within 250 MB of idle.
 */
export const HOST_RUNTIME_ENV: Record<string, string> = {
  BUN_JSC_heapGrowthMaxIncrease: "0.3",
};

let built: Promise<string> | undefined;

/**
 * The host's text: the binary's own copy, or built once per process from
 * the checkout. A failed build is not kept, so the next stage tries again.
 */
function stageHost(): Promise<string> {
  built ??= (
    standalone
      ? Bun.file(embeddedFile("stage/host.mjs")).text()
      : buildStageHost()
  ).catch((error: unknown) => {
    built = undefined;
    throw error;
  });
  return built;
}

/** The packages Rolldown (link.ts) takes its native half from, one a platform: asked for as it links, never in the host's text. */
const LINKER_BINDING = "@rolldown/binding-";
/** Where a package stands under the host's folder, for the host to resolve it before any of the project's. */
const PACKAGES = "node_modules";

/** The binding of Rolldown's for `target` (`linux-x64`) installed where `from` finds it, none where this machine isn't of that kind: each file by its place under the host's folder, its manifest last. A Linux machine has one for its libc. */
export function linkerBinding(
  target: string,
  from: string
): [name: string, file: string][] {
  const rolldown = Bun.resolveSync("rolldown", from);
  return ["", "-gnu", "-musl"].flatMap((libc) => {
    const name = `${LINKER_BINDING}${target}${libc}`;
    let manifest: string;
    try {
      manifest = Bun.resolveSync(`${name}/package.json`, rolldown);
    } catch {
      return [];
    }
    const { main } = JSON.parse(readFileSync(manifest, "utf8"));
    return [main, "package.json"].map((file): [string, string] => [
      `${PACKAGES}/${name}/${file}`,
      join(manifest, "..", file),
    ]);
  });
}

/** What the readers' compiler reads of TypeScript's package: itself, the library's types beside it, and its licences. */
const COMPILER_FILE =
  /^(?:package\.json|LICENSE\.txt|ThirdPartyNoticeText\.txt|lib\/(?:typescript\.js|lib\.(?:.+\.)?d\.ts))$/u;

/**
 * TypeScript 6 as `from` has it, which the props of a project whose own has
 * no JavaScript API are read with (compiler.ts): each file by its place
 * under the host's folder. The package this repository installs as
 * `typescript` is Microsoft's name for it beside TypeScript 7, one line that
 * requires the compiler's own (`@typescript/old`).
 */
export function compilerFiles(from: string): [name: string, file: string][] {
  const folder = dirname(
    Bun.resolveSync(
      "@typescript/old/package.json",
      Bun.resolveSync("typescript", from)
    )
  );
  return readdirSync(folder, { recursive: true, encoding: "utf8" })
    .filter((file) => COMPILER_FILE.test(file))
    .map((file) => [`${PACKAGES}/${COMPILER}/${file}`, join(folder, file)]);
}

/** What stands beside the host for it to load: its linker's native half and its readers' compiler, the binary's own copies or the checkout's. */
const besideHost = (): [name: string, file: string][] =>
  standalone
    ? Object.keys(binaryAssets)
        .filter((name) => name.startsWith(`stage/${PACKAGES}/`))
        .map((name) => [name.slice("stage/".length), embeddedFile(name)])
    : [
        ...linkerBinding(`${process.platform}-${process.arch}`, HOST),
        ...compilerFiles(HOST),
      ];

/** `bytes` at `path`, whole or not at all: a stage that runs keeps the file it opened. */
async function place(path: string, bytes: Uint8Array | string): Promise<void> {
  const part = `${path}.${crypto.randomUUID()}`;
  await writeFile(part, bytes);
  await rename(part, path);
}

/** A package's manifest, by the end of its name. */
const MANIFEST = "package.json";

/** The host written into `folder` as `file`, with what it loads from beside it; each file only where it isn't there already. */
export async function writeStageHost(
  folder: string,
  file: string
): Promise<void> {
  await makeFolder(folder);
  const files = besideHost();
  // A package's manifest, which names its version, is written after its other files: one that stands as this build's says they do too.
  for (const [name, source] of files) {
    if (!name.endsWith(MANIFEST)) {
      continue;
    }
    const manifest = await Bun.file(source).text();
    const stands = await readFile(join(folder, name), "utf8").catch(() => null);
    if (stands !== manifest) {
      const inPackage = name.slice(0, -MANIFEST.length);
      await Promise.all(
        files
          .filter(([one]) => one !== name && one.startsWith(inPackage))
          .map(async ([one, from]) => {
            const path = join(folder, one);
            await makeFolder(dirname(path));
            await place(path, await Bun.file(from).bytes());
          })
      );
      await place(join(folder, name), manifest);
    }
  }
  const text = await stageHost();
  const path = join(folder, file);
  if ((await readFile(path, "utf8").catch(() => null)) !== text) {
    await place(path, text);
  }
}

let hostKey: { key: string; text: string } | undefined;

/** The host's content, hashed: what a build it made was drawn by (stage-build.ts `recordStands`). */
export async function stageHostKey(): Promise<string> {
  const text = await stageHost();
  if (hostKey?.text !== text) {
    const key = createHash("sha256").update(text).digest("hex").slice(0, 16);
    hostKey = { key, text };
  }
  return hostKey.key;
}

const NEXT_STAMP = new URL("../next-stamp/", import.meta.url).pathname;
const PREVIEW_HOST = new URL("../preview-host/host.ts", import.meta.url)
  .pathname;

const STAMP = new URL("./stamp.ts", import.meta.url).pathname;

/** The stamp's file in a preview's stamp folder, which the loader and the preview host each load from beside them. */
const STAMP_FILE = "stamp.cjs";
const STAMP_IMPORT = /\/stamp$/u;

/**
 * The stamp (stamp.ts) left out of a bundle and loaded from its own file
 * beside it ({@link STAMP_FILE}): code-inspector's transform, Babel and all,
 * is 5.8 MB, and the loader and the preview host both stamp with it.
 */
const stampBeside: Bun.BunPlugin = {
  name: "stamp-beside",
  setup(build) {
    build.onResolve({ filter: STAMP_IMPORT }, ({ importer, path }) =>
      Bun.resolveSync(path, dirname(importer)) === STAMP
        ? { path: `./${STAMP_FILE}`, external: true }
        : undefined
    );
  },
};

/**
 * The stamp the loader and the preview host load ({@link stampBeside}),
 * bundled for Node into one CommonJS file with code-inspector's transform
 * and its notice: its text. The loader is CommonJS and requires it; the
 * preview host is an ES module and imports it by name, and Node reads a
 * CommonJS file's names from its text, so its last line says them in the
 * form Node knows, as esbuild's CommonJS output does.
 */
async function buildStamp(): Promise<string> {
  const { exports } = new Bun.Transpiler({ loader: "ts" }).scan(
    await readFile(STAMP, "utf8")
  );
  const result = await bundled("The stamp", {
    entrypoints: [STAMP],
    target: "node",
    format: "cjs",
    minify: true,
    banner: await notice(),
    footer: `0 && (module.exports = { ${exports.join(", ")} });`,
    plugins: [codeInspectorAsUsed],
  });
  return await outputText("The stamp", result.outputs);
}

/**
 * The stamp's webpack loader (next-stamp/loader.ts), which Next's own Node
 * and a CawCo-started Rsbuild load by path, bundled for Node into one
 * CommonJS file beside the stamp it requires: its text.
 */
async function buildNextStampLoader(): Promise<string> {
  const result = await bundled("The stamp loader", {
    entrypoints: [join(NEXT_STAMP, "loader.ts")],
    target: "node",
    format: "cjs",
    minify: true,
    plugins: [stampBeside],
  });
  return await outputText("The stamp loader", result.outputs);
}

/**
 * The host of a preview CawCo starts (preview-host/host.ts), bundled for
 * Node into one ES module beside the stamp it imports, run by the project's
 * own runtime: its text.
 */
async function buildPreviewHost(): Promise<string> {
  const result = await bundled("The preview host", {
    entrypoints: [PREVIEW_HOST],
    target: "node",
    format: "esm",
    minify: true,
    plugins: [stampBeside],
  });
  return await outputText("The preview host", result.outputs);
}

/** The config of CawCo's Nuxt layer (`nuxt dev --extends`, preview-host/host.ts): the stamp among its Vite's plugins. */
const NUXT_LAYER_CONFIG = `import { cawcoStamp } from "../preview.mjs";

export default { vite: { plugins: [cawcoStamp()] } };
`;

/** The Next stamp's files as written, shipped as they are: Next's Node requires them from beside the loader. */
const NEXT_STAMP_SOURCES = ["adapter.cjs", "preload.cjs", "rules.cjs"] as const;

/**
 * The files of a preview's stamp, each by its path in the folder they are
 * written to together (agent preview-stamp.ts): Next's adapter, preload and
 * their rules, the stamp, its loader, the preview host, and its Nuxt layer.
 */
export type PreviewStampFiles = Record<string, string>;

let previewBuilt: Promise<PreviewStampFiles> | undefined;

/** The texts of the files built from the checkout, by name. */
const builtFromCheckout = async (): Promise<PreviewStampFiles> => ({
  ...Object.fromEntries(
    await Promise.all(
      NEXT_STAMP_SOURCES.map(
        async (name) =>
          [name, await Bun.file(join(NEXT_STAMP, name)).text()] as const
      )
    )
  ),
  [STAMP_FILE]: await buildStamp(),
  "loader.cjs": await buildNextStampLoader(),
  "preview.mjs": await buildPreviewHost(),
});

/** The built files' names, as the binary embeds them under `stage/preview-stamp/` (scripts/build-binary.ts). */
export const PREVIEW_STAMP_BUILT = [
  ...NEXT_STAMP_SOURCES,
  STAMP_FILE,
  "loader.cjs",
  "preview.mjs",
] as const;

/**
 * A preview's stamp files: the binary's own copies, or built once per
 * process from the checkout. A failed build is not kept, so the next
 * preview tries again.
 */
export function previewStampFiles(): Promise<PreviewStampFiles> {
  previewBuilt ??= (
    standalone
      ? Promise.all(
          PREVIEW_STAMP_BUILT.map(
            async (name) =>
              [
                name,
                await Bun.file(
                  embeddedFile(`stage/preview-stamp/${name}`)
                ).text(),
              ] as const
          )
        ).then(Object.fromEntries)
      : builtFromCheckout()
  ).then(
    (files: PreviewStampFiles) => ({
      ...files,
      "nuxt/nuxt.config.mjs": NUXT_LAYER_CONFIG,
    }),
    (error: unknown) => {
      previewBuilt = undefined;
      throw error;
    }
  );
  return previewBuilt;
}
