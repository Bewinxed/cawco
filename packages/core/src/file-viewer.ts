/**
 * The one file view standing alone (tsk-587 R1): what a preview answers a
 * frame's load of a file that is no HTML page with (a Word, Excel or
 * PowerPoint file, a PDF, a picture, code, anything else), in place of the
 * bare file, so the overlay reaches it as it reaches any page
 * (preview-proxy.ts `injectOverlay`): Comment, Draw, the pins and the hello
 * work over it by the same code, each mark standing on one of the view's
 * spots (file-spot.ts).
 *
 * The page is a shell: the dashboard's own file view (dashboard
 * files/viewer/FileView.svelte, the one every surface of the dashboard
 * shows a file in) is mounted in it by the decision host's bundle, its
 * `file.js` entry (dashboard files/viewer/file.ts, built and served by the
 * hub's decision-host.ts under `/__cawco/decision/`), over the host's sheet.
 * The file's name, address, size and type ride on the mount's data.
 *
 * Only a frame's load is answered so ({@link opensAsFile}: `Sec-Fetch-Dest:
 * iframe`, which the panel's frame and a decision page's Preview send): the
 * file alone in a tab of its own (`document`), a download (`empty`), an
 * `<img>`, an `<embed>` or the view's own fetch of the bytes still get the
 * file itself.
 *
 * The readers the view draws with are served as their makers publish them,
 * at their version, kept for good ({@link fileViewerFile}): PDF.js
 * (pdfjs-dist) and Silurus (@silurus/ooxml), each loading its own workers,
 * WebAssembly and fonts from beside itself. They stand under
 * {@link FILE_VIEWER_ASSETS} on every preview origin and under
 * `/api/file-viewer/` on the hub's own (hub server.ts), where the dashboard
 * reads them; `libraries.json` names their folders. The standalone binary
 * carries them ({@link fileViewerAssets}).
 */

import { dirname, join, normalize } from "node:path";
import silurusPackage from "@silurus/ooxml/package.json" with { type: "json" };
import pdfjsPackage from "pdfjs-dist/package.json" with { type: "json" };
import { fileKindOf, mediaOf, servedTypeOf } from "./file-kinds";
import { FILE_LOADING_ATTR, FILE_VIEWER_ATTR } from "./file-spot-marks";
import { FILE_VIEW_MOUNT_ID } from "./file-view-wire";
import { embeddedFile, standalone } from "./runtime";

/** Where the readers stand on every preview origin. */
export const FILE_VIEWER_ASSETS = "/__cawco/file/";
/** The decision host's files on every preview origin, the file view's bundle and sheet among them (hub decision-program.ts `DECISION_ASSETS`). */
const HOST_ASSETS = "/__cawco/decision/";

/** Each reader's folder, at its version: a new version is a new address, so each is kept for good. */
const READERS = {
  pdfjs: `pdfjs-${pdfjsPackage.version}/`,
  silurus: `silurus-${silurusPackage.version}/`,
} as const;

/** A page's own media types: a frame loads these as themselves. */
const htmlTypes = new Set(["text/html", "application/xhtml+xml"]);

/**
 * Whether `request` answered `status` with `type` loads a file into the
 * panel's frame: a frame's load (`Sec-Fetch-Dest: iframe`) of anything that
 * is no HTML page, answered whole. A tab's load, a download, an `<img>` or a
 * fetch of the same address gets the file itself.
 */
export const opensAsFile = (
  request: Request,
  status: number,
  type: string | null
): boolean =>
  request.method === "GET" &&
  request.headers.get("sec-fetch-mode") === "navigate" &&
  request.headers.get("sec-fetch-dest") === "iframe" &&
  status >= 200 &&
  status < 300 &&
  status !== 204 &&
  status !== 205 &&
  !htmlTypes.has(mediaOf(type));

const esc = (text: string): string => Bun.escapeHTML(text);

/**
 * The view's page for `file`: its name, `src` (the address of its own
 * bytes, the same as the page's), media `type` and `size` in bytes when
 * known. Plain HTML: the overlay goes in it as in any page. Its root says
 * the view's spots are still being laid out until the view says they stand
 * (dashboard files/viewer/file.ts takes {@link FILE_LOADING_ATTR} off).
 */
export function fileViewerPage(file: {
  name: string;
  size: number | null;
  src: string;
  type: string | null;
}): string {
  const data = {
    name: file.name,
    src: file.src,
    size: file.size === null ? "" : String(file.size),
    type: file.type ?? "",
    base: FILE_VIEWER_ASSETS,
    readers: JSON.stringify(READERS),
  };
  const attributes = Object.entries(data)
    .map(([key, value]) => `data-${key}="${esc(value)}"`)
    .join(" ");
  return `<!doctype html><html lang="en" ${FILE_VIEWER_ATTR}="${esc(fileKindOf(file.name, file.type))}" ${FILE_LOADING_ATTR}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><title>${esc(file.name)}</title><link rel="stylesheet" href="${HOST_ASSETS}faces.css"><link rel="stylesheet" href="${HOST_ASSETS}host.css"><script type="module" src="${HOST_ASSETS}file.js"></script></head><body><div id="${FILE_VIEW_MOUNT_ID}" ${attributes}></div></body></html>`;
}

/** A reader's published package, where a source checkout has it installed. */
const packageRoot = (name: string): string =>
  dirname(Bun.resolveSync(`${name}/package.json`, import.meta.dir));

/** The parts of PDF.js the view loads: its module and worker, its text layer's sheet, and the files a PDF may ask for (character maps, the standard fonts, image decoders, a colour profile). */
const PDFJS_FILES = [
  "build/pdf.min.mjs",
  "build/pdf.worker.min.mjs",
  "web/pdf_viewer.css",
];
const PDFJS_DIRS = ["cmaps", "standard_fonts", "wasm", "iccs"];
/** Silurus's published files: its `dist/` whole, the entries, their chunks, workers and WebAssembly, and its `assets/`. */
const SILURUS_DIR = "dist";

/** The readers' files for a release build, each with its name under `file/`. */
export async function fileViewerAssets(
  filesUnder: (dir: string, prefix: string) => Promise<[string, string][]>
): Promise<[string, string][]> {
  const pdfjsRoot = packageRoot("pdfjs-dist");
  const pdfjs = `file/${READERS.pdfjs.slice(0, -1)}`;
  return [
    ...PDFJS_FILES.map((name): [string, string] => [
      `${pdfjs}/${name}`,
      join(pdfjsRoot, name),
    ]),
    ...(
      await Promise.all(
        PDFJS_DIRS.map((dir) =>
          filesUnder(join(pdfjsRoot, dir), `${pdfjs}/${dir}`)
        )
      )
    ).flat(),
    ...(await filesUnder(
      join(packageRoot("@silurus/ooxml"), SILURUS_DIR),
      `file/${READERS.silurus.slice(0, -1)}`
    )),
  ];
}

const LEADING_SLASHES = /^\/+/u;
/** Where PDF.js's files may be asked from: its listed files and its folders' files, never a path out of them. */
const PDFJS_PATH =
  /^(?:build\/pdf(?:\.worker)?\.min\.mjs|web\/pdf_viewer\.css|(?:cmaps|standard_fonts|wasm|iccs)\/[\w.+-]+)$/u;
/** Where Silurus's files may be asked from: a file of its `dist/`, or of a folder in it, never a path out of it. */
const SILURUS_PATH = /^(?:[\w-]+\/)?[\w.+-]+\.(?:mjs|js|wasm|json|woff2|ttf)$/u;

/** A file of the view's readers as it is served: its bytes and its headers. */
export interface ServedReaderFile {
  body: Blob;
  headers: Record<string, string>;
}

/** One reader's file at `inside` its folder, from the binary or the installed package; null when there is none. */
async function readerFile(
  folder: string,
  inside: string,
  root: () => string
): Promise<ServedReaderFile | null> {
  const file = standalone
    ? (() => {
        try {
          return Bun.file(embeddedFile(`file/${folder}${inside}`));
        } catch {
          return null;
        }
      })()
    : Bun.file(join(root(), inside));
  return file && (await file.exists())
    ? {
        body: file,
        headers: {
          "content-type": servedTypeOf(inside),
          "cache-control": "public, max-age=31536000, immutable",
        },
      }
    : null;
}

/**
 * One of the readers' files by its path under {@link FILE_VIEWER_ASSETS}
 * (or the hub's `/api/file-viewer/`), each at its version, kept for good;
 * `libraries.json`, the folders they stand in, read again each time. Null
 * when there is none.
 */
export async function fileViewerFile(
  path: string
): Promise<ServedReaderFile | null> {
  const name = normalize(path).replace(LEADING_SLASHES, "");
  if (name.startsWith("..")) {
    return null;
  }
  if (name === "libraries.json") {
    return {
      body: new Blob([JSON.stringify(READERS)]),
      headers: {
        "content-type": "application/json",
        "cache-control": "no-cache",
      },
    };
  }
  if (name.startsWith(READERS.pdfjs)) {
    const inside = name.slice(READERS.pdfjs.length);
    return PDFJS_PATH.test(inside)
      ? await readerFile(READERS.pdfjs, inside, () => packageRoot("pdfjs-dist"))
      : null;
  }
  if (name.startsWith(READERS.silurus)) {
    const inside = name.slice(READERS.silurus.length);
    return SILURUS_PATH.test(inside)
      ? await readerFile(READERS.silurus, inside, () =>
          join(packageRoot("@silurus/ooxml"), SILURUS_DIR)
        )
      : null;
  }
  return null;
}
