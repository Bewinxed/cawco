/**
 * The design graph's canvas over a design's build (core stage-build.ts
 * `BuiltCanvas`), as the two that draw one make it: the hub, which serves it
 * to a person's panel (hub graph-host.ts), and a machine's agent, which
 * walks between a build's stories on it (agent stage-steady.ts). Its page,
 * and its code, the agent's own canvas (stage-host/canvas/built.ts), bundled.
 */
import { refuseSchemeLowering } from "./bundle-css-guard";
import { bundled } from "./bundled";
import { houseFaceSheet } from "./house-faces";
import { intoHead } from "./html-head";
import { scriptJson } from "./script-json";
import { CANVAS_PLAN_ID, WIDTH_DOCUMENT_PARAM } from "./stage";
import { type BuiltCanvas, builtFilesBase } from "./stage-build";
import { LISTENING } from "./stage-graph";
import { themeVariablesCss } from "./theme-css";

/** Where the canvas's script and faces are served on every preview origin, at its key. */
export const GRAPH_ASSETS = "/__cawco/graph/";
/** The canvas's script, by its name beside its faces. */
export const GRAPH_SCRIPT = "graph.js";
/** A design folder's canvas (canvas/pages.ts). */
export const GRAPH_PAGES_SCRIPT = "pages.js";
const MODULE = /\.js$/u;
const SHEET = /\.css$/u;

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
export async function buildGraphCanvas(): Promise<Map<string, Blob>> {
  const { css, files } = await houseFaceSheet("");
  const [script, pages] = await Promise.all([
    canvasScript("built.ts", {
      __CANVAS_FACES__: JSON.stringify(css),
      __CANVAS_TOKENS__: JSON.stringify(themeVariablesCss()),
    }),
    canvasScript("pages.ts"),
  ]);
  return new Map<string, Blob>([
    [GRAPH_SCRIPT, script],
    [GRAPH_PAGES_SCRIPT, pages],
    ...files.map(([name, bytes]) => [name, new Blob([bytes])] as const),
  ]);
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

/**
 * The document of design `id`'s canvas `canvas`, asked at `query`: the page
 * itself, over the states files the address names; or, where it asks for a
 * width's document, the build's own.
 */
export function canvasPage(
  id: string,
  canvas: BuiltCanvas,
  {
    files,
    key,
    query,
    script,
    steady,
  }: {
    files: readonly string[];
    /** Its build's key, which a story's throw is told with. */
    key: string;
    query: URLSearchParams;
    /** Where the canvas's own script is served ({@link GRAPH_SCRIPT}). */
    script: string;
    /** The stories that may follow one another in one document (core stage-build.ts `StageBuilt.steady`), each as `file:Story`. */
    steady: readonly string[];
  }
): string {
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
      steady,
    },
  };
  if (query.has(WIDTH_DOCUMENT_PARAM)) {
    return intoHead(
      canvas.document,
      `${ahead}${scriptJson("cawco-built", said)}`
    );
  }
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
