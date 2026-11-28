/**
 * The readers the one file view draws with, loaded as their makers publish
 * them from the hub's own copy (core file-viewer.ts `fileViewerFile`), at
 * their version, kept for good: PDF.js for a PDF, Silurus (@silurus/ooxml)
 * for Word, Excel and PowerPoint. Each loads its own workers, WebAssembly
 * and fonts from beside itself (`new URL(…, import.meta.url)`), which a
 * bundle that moves the module breaks; served whole at one address, every
 * one of those lands. Neither is loaded until a file of its kind opens.
 *
 * Where they stand: under `/api/file-viewer/` in the dashboard (its routes
 * relay `/api` to the hub), under `/__cawco/file/` on a preview's origin,
 * where the view stands alone (file.ts says so with {@link readersAt}).
 * Their folders, which name their versions, the hub says once
 * (`libraries.json`), or the page that holds the view.
 */
import type * as PdfJs from "pdfjs-dist";
import { z } from "zod";

/** Each reader's folder under the base, its version in its name: `pdfjs-6.5.438/`. */
export const ReaderFoldersShape = z.object({
  pdfjs: z.string(),
  silurus: z.string(),
});
type ReaderFolders = z.infer<typeof ReaderFoldersShape>;

/** The dashboard's: the hub's copies, relayed. */
const DASHBOARD_BASE = "/api/file-viewer/";

let base = DASHBOARD_BASE;
let folders: Promise<ReaderFolders> | undefined;

/** The view stands alone on a preview's origin: its readers are at `at`, in `named` folders. */
export function readersAt(at: string, named: ReaderFolders): void {
  base = at;
  folders = Promise.resolve(named);
}

/** The folders, asked of the hub once per tab; a failed ask is asked again next time. */
function readerFolders(): Promise<ReaderFolders> {
  folders ??= fetch(`${base}libraries.json`).then(
    async (answer) => {
      if (!answer.ok) {
        throw new Error(`the hub answered ${answer.status}`);
      }
      return ReaderFoldersShape.parse(await answer.json());
    },
    (error: unknown) => {
      folders = undefined;
      throw error;
    }
  );
  return folders;
}

/** The address of `path` in `reader`'s published files, absolute. */
export async function readerUrl(
  reader: keyof ReaderFolders,
  path: string
): Promise<string> {
  const named = await readerFolders();
  return new URL(`${base}${named[reader]}${path}`, location.href).href;
}

/** PDF.js, with its worker set: loaded on the first PDF. */
let pdfjs: Promise<typeof PdfJs> | undefined;
export function loadPdfJs(): Promise<typeof PdfJs> {
  pdfjs ??= (async () => {
    const module: typeof PdfJs = await import(
      /* @vite-ignore */ await readerUrl("pdfjs", "build/pdf.min.mjs")
    );
    module.GlobalWorkerOptions.workerSrc = await readerUrl(
      "pdfjs",
      "build/pdf.worker.min.mjs"
    );
    return module;
  })().catch((error: unknown) => {
    pdfjs = undefined;
    throw error;
  });
  return pdfjs;
}

/** Where PDF.js reads a PDF's character maps, fonts, image decoders and colour profiles from. */
export async function pdfjsFiles(): Promise<{
  cMapUrl: string;
  iccUrl: string;
  standardFontDataUrl: string;
  wasmUrl: string;
}> {
  const [cMapUrl, standardFontDataUrl, wasmUrl, iccUrl] = await Promise.all(
    ["cmaps/", "standard_fonts/", "wasm/", "iccs/"].map((dir) =>
      readerUrl("pdfjs", dir)
    )
  );
  return { cMapUrl, standardFontDataUrl, wasmUrl, iccUrl };
}

/** One of Silurus's format entries. */
type SilurusEntry = "docx" | "xlsx" | "pptx";

/**
 * Where a stage with no hub takes Silurus from: its own bundler's copy of
 * the same published package (the design graph's states, file-view-live).
 */
let silurusOnStage: ((entry: SilurusEntry) => Promise<unknown>) | undefined;
export function silurusFrom(
  load: (entry: SilurusEntry) => Promise<unknown>
): void {
  silurusOnStage = load;
}

/** One of Silurus's format entries, as published: `docx.mjs`, `xlsx.mjs`, `pptx.mjs`. */
export async function loadSilurus<M>(entry: SilurusEntry) {
  if (silurusOnStage) {
    return (await silurusOnStage(entry)) as M;
  }
  return (await import(
    /* @vite-ignore */ await readerUrl("silurus", `${entry}.mjs`)
  )) as M;
}
