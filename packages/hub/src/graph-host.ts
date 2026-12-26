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
import {
  buildGraphCanvas,
  canvasPage,
  GRAPH_ASSETS,
  GRAPH_PAGES_SCRIPT,
  GRAPH_SCRIPT,
} from "@cawco/core/graph-canvas";
import { embeddedFile, standalone } from "@cawco/core/runtime";
import { scriptJson } from "@cawco/core/script-json";
import type { BuiltCanvas } from "@cawco/core/stage-build";
import { LISTENING } from "@cawco/core/stage-graph";
import { hostFiles, writeHostFiles } from "./host-build";

const FACE = /^[\w.-]+\.woff2$/u;
const MODULE = /\.js$/u;

/** The canvas's files for a release build, written to `outdir`. */
export async function graphHostAssets(
  outdir: string,
  filesUnder: (dir: string, prefix: string) => Promise<[string, string][]>
): Promise<[string, string][]> {
  await writeHostFiles(outdir, await buildGraphCanvas());
  return await filesUnder(outdir, "graph");
}

/** File `name` of the canvas's; null where it has none. */
const graphFile = async (name: string): Promise<Blob | null> => {
  if (!(
    name === GRAPH_SCRIPT ||
    name === GRAPH_PAGES_SCRIPT ||
    FACE.test(name)
  )) {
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
    for (const name of [GRAPH_SCRIPT, GRAPH_PAGES_SCRIPT]) {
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

/** The document of design `id`'s canvas over its build (core graph-canvas.ts `canvasPage`), its script at the key it has now. */
export const graphPage = async (
  id: string,
  canvas: BuiltCanvas,
  asked: Omit<Parameters<typeof canvasPage>[2], "script">
): Promise<string> =>
  canvasPage(id, canvas, {
    ...asked,
    script: `${GRAPH_ASSETS}${await graphKey()}/${GRAPH_SCRIPT}`,
  });

/** The document of a design folder's canvas over its built pages: a page of its own that frames them one at a time (canvas/pages.ts), running to the window's edges on the ground of the page it frames. */
export async function folderPage(): Promise<string> {
  const script = `${GRAPH_ASSETS}${await graphKey()}/${GRAPH_PAGES_SCRIPT}`;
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
