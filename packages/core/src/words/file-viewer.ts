/**
 * What CawCo's one file view says (dashboard files/viewer/, served alone by
 * core file-viewer.ts): any file, wherever it opens (a project's folder, a
 * conversation's attachments, a task's results, a preview's frame), and
 * where a pin stands in such a file (core file-spot.ts), as a pin's title
 * and as `comment_read` and a delivery say it.
 */

/** A reason's own full stop, which the line that quotes it puts back. */
const FINAL_STOP = /\.$/u;
/** Rows of a vertical third, top to bottom. */
const ROWS = ["top", "middle", "bottom"] as const;
/** Columns of a horizontal third, left to right. */
const COLUMNS = ["left", "centre", "right"] as const;

export const fileViewerWords = {
  /** A mark's section, as a delivery and `comment_read` say it: where in the file it stands, before its words. */
  inFile: "In the file",
  /** The head's link to the file's own bytes. */
  download: "Download",
  /** The head's link to the file alone, in a tab of its own. */
  openInTab: "Open in new tab",
  /** A file the view has no drawing for, by its kind's word: under its name. */
  noViewer: (type: string) =>
    `${type} files open as a download. You can still comment on the file as a whole.`,
  /** A Word, Excel, PowerPoint or PDF file its reader refused: why, in a few words, then the way on. */
  unread: (why: string) =>
    `Couldn't open it: ${why.replace(FINAL_STOP, "")}. Download it to open it elsewhere.`,
  /** The file's bytes did not arrive: what the server said. */
  notFetched: (why: string) =>
    `Couldn't load it: ${why.replace(FINAL_STOP, "")}.`,
  /** The file is being read, said where it will stand. */
  reading: "Opening…",
  /** A text file past the most the view draws: how much it shows. */
  textCut: (shown: number) =>
    `Showing the first ${shown.toLocaleString("en")} lines. Download the file for the rest.`,
  /** A page, as a screen reader names it. */
  pageLabel: (page: number, pages: number) => `Page ${page} of ${pages}`,
  /** A document's or a PDF's pages, said under its name. */
  pages: (count: number) => (count === 1 ? "1 page" : `${count} pages`),
  /** A deck's slides, said under its name. */
  slides: (count: number) => (count === 1 ? "1 slide" : `${count} slides`),
  /** A workbook's sheets, said under its name. */
  sheets: (count: number) => (count === 1 ? "1 sheet" : `${count} sheets`),
  /** Text's lines, said under its name. */
  lines: (count: number) =>
    count === 1 ? "1 line" : `${count.toLocaleString("en")} lines`,
  /** A markdown file's two faces. */
  formatted: "Formatted",
  source: "Source",
  /** The formula bar's cell, as a screen reader names it. */
  cellLabel: "Selected cell",
  /** The formula bar with no cell selected. */
  noCell: "Select a cell to see its formula",
  /** A cell whose formula the workbook's calculation couldn't work out: its value is the file's own, or none. */
  uncalculated: "Not recalculated: shows the value saved in the file",
  /** A deck's speaker notes, headed by their slide. */
  notesOf: (slide: number) => `Notes, slide ${slide}`,
  /** A slide with no speaker notes. */
  noNotes: "No notes on this slide",
  /** A slide the deck hides when it is presented. */
  hiddenSlide: "Hidden slide",
  /** Where in a page or picture a point stands, by thirds: "the top left", "the centre". */
  region: (x: number, y: number): string => {
    // @limit measured: the last of three bands; ROWS and COLUMNS hold three words each (top, middle, bottom; left, centre, right)
    const third = (at: number) => Math.min(2, Math.max(0, Math.floor(at * 3)));
    const row = ROWS[third(y)];
    const column = COLUMNS[third(x)];
    if (row === "middle" && column === "centre") {
      return "the centre";
    }
    if (row === "middle") {
      return `the ${column}`;
    }
    return column === "centre" ? `the ${row}` : `the ${row} ${column}`;
  },
  /** A point in fractions, said as percentages across and down. */
  across: (x: number, y: number) =>
    `${Math.round(x * 100)}% across, ${Math.round(y * 100)}% down`,
  page: (page: number) => `page ${page}`,
  line: (line: number) => `line ${line}`,
  lineRange: (start: number, end: number) => `lines ${start}–${end}`,
  image: "the image",
  wholeFile: "the file as a whole",
  near: (where: string, region: string) => `${where}, near ${region}`,
};
