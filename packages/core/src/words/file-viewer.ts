/**
 * What CawCo's file viewer says (core file-viewer.ts): the page a preview
 * answers a frame's load of a file that is no HTML page with (a PDF, an
 * image, plain text, anything else), and where a pin stands in such a file
 * (core file-spot.ts), as a pin's title and as `comment_read` and a
 * delivery say it. The probe kit finds them by these same words.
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
  /** The viewer's foot link to the file's own bytes. */
  download: "Download",
  /** What a file with no viewer is, by its type: under its name. */
  noViewer: (type: string) =>
    `CawCo can't draw a ${type} file here. Download it to open it, or comment on the file as a whole.`,
  /** A PDF that PDF.js couldn't read: what happened, why, the way on. */
  pdfUnread: (why: string) =>
    `This PDF couldn't be drawn: ${why.replace(FINAL_STOP, "")}. Download it to open it in a reader.`,
  /** A text file past the most the viewer draws: how much it shows. */
  textCut: (shown: number) =>
    `Showing the first ${shown.toLocaleString("en")} lines. Download the file for the rest.`,
  /** A PDF's page, as a screen reader names it. */
  pageLabel: (page: number, pages: number) => `Page ${page} of ${pages}`,
  /** A PDF still being read, said where its pages will stand. */
  pdfReading: "Reading the PDF…",
  /** A PDF's pages, said under its name. */
  pages: (count: number) => (count === 1 ? "1 page" : `${count} pages`),
  /** Text's lines, said under its name. */
  lines: (count: number) =>
    count === 1 ? "1 line" : `${count.toLocaleString("en")} lines`,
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

/**
 * What the dashboard's file card says (apps/dashboard files/viewer/): a
 * project file opened beside the page or as its own page, drawn as what it
 * is (core file-kinds.ts), with its copies and who saved it.
 */
export const fileCardWords = {
  /** What the card is, read out. */
  label: "A project file",
  /** The head's History toggle; its count is the file's copies. */
  history: "History",
  /** The head's link to the file's bytes. */
  download: "Download",
  /** Who saved the copy on show, and when, under the head. */
  saved: (when: string, who: string) => `Saved ${when} by ${who}`,
  /** The person, as a copy's maker. */
  you: "you",
  /** The history's list, read out. */
  copies: "Copies of this file",
  /** The newest copy, which is the file as it stands. */
  current: "Current",
  /** Brings one copy back as the file's newest. */
  restore: "Restore",
  /** A restore under way, said on its button. */
  restoring: "Restoring…",
  /** A file with one copy: nothing to bring back. */
  noEarlier: "No earlier copies",
  /** The history could not be read. */
  historyUnread: (why: string) => `Copies couldn’t be read: ${why}`,
  /** A restore the hub refused. */
  restoreFailed: (why: string) => `Not restored: ${why}`,
  /** Two copies of a file were kept, both standing: the banner's title. */
  clashTitle: "Both copies were kept",
  /** Whose the other copy is, said before its path (which the card sets as a path). */
  clashBody: (who: string) => `${who}’s copy is saved as`,
  /** Leaves both files as they are. */
  keepBoth: "Keep both",
  /** Puts the other copy back in this file's place. */
  restoreCopy: "Restore that copy",
  /** A workbook whose results could not be worked out again: shown as last saved. */
  storedValues: "Values as last saved",
  /** The sheet tabs, read out. */
  sheets: "Sheets",
  /** A deck's slide, as its switcher says it. */
  slideOf: (slide: number, slides: number) => `Slide ${slide} of ${slides}`,
  previousSlide: "Previous slide",
  nextSlide: "Next slide",
  /** A slide left out of the slideshow. */
  hidden: "Hidden",
  /** The speaker notes band's toggle. */
  notes: "Speaker notes",
  /** A slide with no speaker notes. */
  noNotes: "No notes on this slide",
  /** A document's comments, listed under its pages where the card is too narrow for its margin. */
  comments: "Comments",
  /** A comment whose author the file does not name. */
  someone: "Someone",
  /** A document's page, as a screen reader names it. */
  pageOf: (page: number, pages: number) => `Page ${page} of ${pages}`,
  /** A file this card cannot draw: its title. */
  cantShow: "This file can’t be shown here",
  /** A file of a kind with no viewer, as the reason. */
  noViewer: "There’s no viewer for this kind of file.",
};
