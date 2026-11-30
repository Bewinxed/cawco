/** A writing direction, as a page's root names it. */
export type PageDirection = "ltr" | "rtl";

/** Each document's direction, read the first time it is asked for. */
const read = new WeakMap<Document, PageDirection>();

/**
 * The page's writing direction, read once per document from its root's
 * `dir` attribute: right to left where it says `rtl`, else left to right.
 * An attribute, so no style is read. A component that lays out by
 * direction (sonner's toaster) is handed this, never left to ask the
 * browser for its computed `direction`, which laid the whole page out in
 * the task that mounted it (the design board's mount: 84ms at 1x, 411ms at
 * 4x of a frame already seconds long).
 */
export function pageDirection(doc: Document = document): PageDirection {
  let dir = read.get(doc);
  if (!dir) {
    dir = doc.documentElement.dir.toLowerCase() === "rtl" ? "rtl" : "ltr";
    read.set(doc, dir);
  }
  return dir;
}
