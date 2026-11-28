import { frameObserver } from "#lib/platform/frame-observer.js";

/**
 * What the one file view tells Silurus (@silurus/ooxml) for every Office
 * file it draws, and how it reads Silurus's refusals.
 */

/**
 * The scroll viewers' desk: transparent over the view's own recess, pages
 * raised by the house's shadow, the gaps the house's steps (16px between
 * pages, 20px round them at a desk), fitted by {@link fitUpToPrinted}.
 */
export const OFFICE_PAGES = {
  refitOnResize: false,
  background: "transparent",
  pageShadow: "var(--shadow-raised)",
  gap: 16,
  paddingTop: 20,
  paddingBottom: 20,
  paddingLeft: 20,
  paddingRight: 20,
} as const;

/**
 * How large a sheet Silurus reads (`xlsxWorksheetLimits`): its defaults
 * (100,000 rows, 250,000 cells, 32 MiB of strings, 64 MiB of model)
 * refuse a sheet past 250,000 cells, and the bench's real 662,622-cell
 * sheet stood blank (project folder assets/5c158c10/office-bench/report.md).
 * Each budget is raised in step, so a sheet the cell count admits is not
 * refused by its strings or its model's size instead.
 */
export const WORKSHEET_LIMITS = {
  // @limit external: Excel's own most rows in a sheet (support.microsoft.com, "Excel specifications and limits")
  maxRows: 1_048_576,
  // @limit measured: the bench's largest real sheet held 662,622 cells; a million takes it with half again to spare
  maxCells: 1_000_000,
  // @limit measured: four times Silurus's 32 MiB default, as the cells are four times its 250,000
  maxOwnedUtf8Bytes: 128 * 1024 * 1024,
  // @limit measured: four times Silurus's 64 MiB default, as the cells are four times its 250,000
  maxJsonBytes: 256 * 1024 * 1024,
} as const;

/** What a scroll viewer's page fitting needs of it (`DocxScrollViewer`, `PptxScrollViewer`). */
interface Fitting {
  fitWidth: () => void;
  getScale: () => number;
  setScale: (scale: number) => void;
}

/**
 * Pages fitted to their room's width, never past their printed size: on a
 * phone a page fills the screen's width, at a desk it stands at its own
 * size with the desk round it, as a reader holds a printed page. Fitted
 * again whenever the room's width changes, read in the next frame
 * (frameObserver). Silurus's own refit, which fills any width, is off
 * (`refitOnResize: false`) where this runs.
 */
export function fitUpToPrinted(viewer: Fitting, box: HTMLElement): () => void {
  let width = 0;
  const fit = () => {
    if (box.clientWidth === width || box.clientWidth === 0) {
      return;
    }
    width = box.clientWidth;
    viewer.fitWidth();
    if (viewer.getScale() > 1) {
      viewer.setScale(1);
    }
  };
  fit();
  const sized = frameObserver(fit);
  sized.observe(box);
  return () => sized.disconnect();
}

/** What Silurus said when it refused a file, in a few words: its own message, without its stack or its code. */
export function failureOf(error: unknown): string {
  if (error instanceof Error) {
    return error.message.split("\n")[0] || error.name;
  }
  return String(error);
}
