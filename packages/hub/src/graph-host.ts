/**
 * The design graph's canvas as the hub serves it: the page a panel frames
 * for a design drawn from its build (core stage-build.ts `BuiltCanvas`),
 * with no stage, workspace or machine asked. Its code is the agent's own
 * canvas (stage-host/canvas/built.ts), bundled here as CawCo's other page
 * hosts are: the standalone binary carries it prebuilt under `graph/`
 * (`build-binary.ts`), and a source checkout builds it on first request, on
 * a thread of its own (host-build.ts).
 *
 * The page names its script at the script's own content's key
 * ({@link GRAPH_ASSETS}), kept by the browser for good, and asks at once for
 * the files the build's first states file needs, so the width's document it
 * opens finds them on their way instead of asking for each as the one
 * before it runs.
 */
import { refuseSchemeLowering } from "@cawco/core/bundle-css-guard";
import { bundled } from "@cawco/core/bundled";
import { houseFaceSheet } from "@cawco/core/house-faces";
import { embeddedFile, standalone } from "@cawco/core/runtime";
import { CANVAS_PLAN_ID, WIDTH_DOCUMENT_PARAM } from "@cawco/core/stage";
import { type BuiltCanvas, builtFilesBase } from "@cawco/core/stage-build";
import { LISTENING } from "@cawco/core/stage-graph";
import { themeVariablesCss } from "@cawco/core/theme-css";
import { scriptJson } from "./decision-program";
import { hostFiles, writeHostFiles } from "./host-build";

/** Where the canvas's script and faces are served on every preview origin, at its key. */
export const GRAPH_ASSETS = "/__cawco/graph/";
const SCRIPT = "graph.js";
/** A design folder's canvas (canvas/pages.ts). */
const PAGES_SCRIPT = "pages.js";
const FACE = /^[\w.-]+\.woff2$/u;
const SHEET = /\.css$/u;
const MODULE = /\.js$/u;

const CANVAS_DIR = new URL(
  "../../agent/src/stage-host/canvas/",
  import.meta.url
).pathname;

/** The canvas entry `entry` bundled, one browser module. */
async function canvasScript(
  entry: string,
  define: Record<string, string> = {}
): Promise<Blob> {
  const what = `The design graph's ${entry}`;
  const result = await bundled(what, {
    entrypoints: [`${CANVAS_DIR}${entry}`],
    target: "browser",
    format: "esm",
    minify: true,
    define,
  });
  await refuseSchemeLowering(what, result.outputs);
  const [script] = result.outputs;
  if (!script) {
    throw new Error(`${what} built no file.`);
  }
  return script;
}

/** The canvas's files, by name: its script, CawCo's tokens and the faces' rules in it, and the faces beside it. */
export async function buildGraphHost(): Promise<Map<string, Blob>> {
  const { css, files } = await houseFaceSheet("");
  const [script, pages] = await Promise.all([
    canvasScript("built.ts", {
      __CANVAS_FACES__: JSON.stringify(css),
      __CANVAS_TOKENS__: JSON.stringify(themeVariablesCss()),
    }),
    canvasScript("pages.ts"),
  ]);
  return new Map<string, Blob>([
    [SCRIPT, script],
    [PAGES_SCRIPT, pages],
    ...files.map(([name, bytes]) => [name, new Blob([bytes])] as const),
  ]);
}

/** The canvas's files for a release build, written to `outdir`. */
export async function graphHostAssets(
  outdir: string,
  filesUnder: (dir: string, prefix: string) => Promise<[string, string][]>
): Promise<[string, string][]> {
  await writeHostFiles(outdir, await buildGraphHost());
  return await filesUnder(outdir, "graph");
}

/** File `name` of the canvas's; null where it has none. */
const graphFile = async (name: string): Promise<Blob | null> => {
  if (!(name === SCRIPT || name === PAGES_SCRIPT || FACE.test(name))) {
    return null;
  }
  if (standalone) {
    try {
      return Bun.file(embeddedFile(`graph/${name}`));
    } catch {
      return null;
    }
  }
  return (await hostFiles("graph")).get(name) ?? null;
};

let keyed: Promise<string> | undefined;
/** The canvas's key: its scripts' content, hashed once a process. */
const graphKey = (): Promise<string> => {
  keyed ??= (async () => {
    const hash = new Bun.CryptoHasher("sha256");
    for (const name of [SCRIPT, PAGES_SCRIPT]) {
      const script = await graphFile(name);
      if (!script) {
        throw new Error(`The design graph's canvas has no ${name}.`);
      }
      hash.update(await script.arrayBuffer());
    }
    return hash.digest("hex").slice(0, 16);
  })().catch((error: unknown) => {
    keyed = undefined;
    throw error;
  });
  return keyed;
};

/** The file at `path` under {@link GRAPH_ASSETS}, kept for good at the key the canvas has now; null for none. */
export async function graphHostFile(path: string): Promise<Response | null> {
  const [key = "", name = ""] = path.split("/");
  const file = await graphFile(name);
  return (
    file &&
    new Response(file, {
      headers: {
        "content-type": MODULE.test(name)
          ? "text/javascript; charset=utf-8"
          : "font/woff2",
        "cache-control":
          key === (await graphKey())
            ? "public, max-age=31536000, immutable"
            : "no-store",
      },
    })
  );
}

/** The tags asking for `files` of a build under `base` at once: its scripts and its sheets. */
const preloads = (base: string, files: readonly string[]): string =>
  files
    .flatMap((file) => {
      if (MODULE.test(file)) {
        return [`<link rel="modulepreload" href="${base}${file}">`];
      }
      return SHEET.test(file)
        ? [`<link rel="preload" as="style" href="${base}${file}">`]
        : [];
    })
    .join("");

/** The files a canvas opened on states file `front` draws its first state from. */
const firstLoads = ({ loads }: BuiltCanvas, front: string): string[] => [
  ...new Set([...loads.ground, ...(loads.sections[front] ?? [])]),
];

const HEAD_END = "</head>";

/**
 * The document of design `id`'s canvas `canvas`, asked at `query`: the page
 * itself, over the states files the address names; or, where it asks for a
 * width's document, the build's own.
 */
export async function graphPage(
  id: string,
  canvas: BuiltCanvas,
  {
    files,
    key,
    query,
  }: {
    files: readonly string[];
    /** Its build's key, which a story's throw is told with. */
    key: string;
    query: URLSearchParams;
  }
): Promise<string> {
  const base = builtFilesBase(id);
  const [front = ""] = files;
  const ahead = preloads(base, firstLoads(canvas, front));
  const said = {
    root: canvas.root,
    built: {
      key,
      sheets: Object.fromEntries(
        Object.entries(canvas.sheets).map(([file, name]) => [
          file,
          `${base}${name}`,
        ])
      ),
    },
  };
  if (query.has(WIDTH_DOCUMENT_PARAM)) {
    return canvas.document.replace(
      HEAD_END,
      () => `${ahead}${scriptJson("cawco-built", said)}${HEAD_END}`
    );
  }
  const script = `${GRAPH_ASSETS}${await graphKey()}/${SCRIPT}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="data:,">
<link rel="modulepreload" href="${script}">${ahead}
${scriptJson(CANVAS_PLAN_ID, canvas.plans)}${scriptJson("cawco-built", said)}
</head>
<body>
<main id="cawco-canvas" class="cawco-canvas"></main>
<script type="module">window.${LISTENING}=import(${JSON.stringify(script)})</script>
</body>
</html>
`;
}

/** The document of a design folder's canvas over its built pages: a page of its own that frames them one at a time (canvas/pages.ts), running to the window's edges on the ground of the page it frames. */
export async function folderPage(): Promise<string> {
  const script = `${GRAPH_ASSETS}${await graphKey()}/${PAGES_SCRIPT}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<link rel="icon" href="data:,">
<link rel="modulepreload" href="${script}">
<style>
html,body{margin:0;block-size:100%}
body{box-sizing:border-box;overflow:auto;background:Canvas;color:CanvasText}
[data-slot="design-holder"]{margin-inline:auto;overflow:clip}
iframe{display:block;border:0;transform-origin:0 0}
</style>
${scriptJson("cawco-built", {})}
</head>
<body>
<script type="module">window.${LISTENING}=import(${JSON.stringify(script)})</script>
</body>
</html>
`;
}
