/**
 * What CawCo's file viewer says (core file-viewer.ts): the page a preview
 * answers a frame's load of a file that is no HTML page with (a PDF, an
 * image, plain text, anything else), and where a pin stands in such a file
 * (core file-spot.ts), as a pin's title and as `comment_read` and a
 * delivery say it. The probe kit finds them by these same words.
 */

/** A reason's own full stop, which the line that quotes it puts back. */
const FINAL_STOP = /\.$/u;
/** The person, as a copy's maker. */
const YOU = "you";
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
  noViewer: (type: string) => `Can’t show ${type} files here.`,
  /** A PDF that PDF.js couldn't read: what happened, why, the way on. */
  pdfUnread: (why: string) =>
    `Couldn’t show this PDF: ${why.replace(FINAL_STOP, "")}.`,
  /** A text file past the most the viewer draws: how much it shows. */
  textCut: (shown: number) =>
    `Showing the first ${shown.toLocaleString("en")} lines. Download the file for the rest.`,
  /** A PDF's page, as a screen reader names it. */
  pageLabel: (page: number, pages: number) => `Page ${page} of ${pages}`,
  /** A PDF still being read, said where its pages will stand. */
  pdfReading: "Reading the PDF…",
  /** A PDF's pages, said under its name. */
  pages: (count: number) =>
    count === 1 ? "1 page" : `${count.toLocaleString("en")} pages`,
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
  /** The file as it stands is in no copy yet, in the title's menu. */
  changed: (when: string) => `Changed ${when}, not saved as a copy yet`,
  /** The file as it stands, in its history, while it is in no copy yet. */
  unsaved: "Not saved as a copy yet",
  /** The person, as a copy's maker. */
  you: YOU,
  /** The history's list, read out. */
  copies: "Copies of this file",
  /** The file as it stands, in its history. */
  current: "Current",
  /** Brings one copy back as the file's newest. */
  restore: "Restore",
  /** A restore under way, said on its button. */
  restoring: "Restoring…",
  /** A file with one copy: nothing to bring back. */
  noEarlier: "No earlier copies",
  /** Two copies of a file were kept, both standing: the banner's title. */
  clashTitle: "Both copies were kept",
  /** Whose the other copy is, said before its path (which the card sets as a path). */
  clashBody: (who: string) =>
    who === YOU ? "Your copy is saved as" : `${who}’s copy is saved as`,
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
  /** A Word document's review pane, and the head's button that opens it: its tracked changes and open comments. */
  review: "Review",
  /** The review pane's list of open comments. */
  comments: "Comments",
  /** The review pane's lists, when one holds nothing. */
  noChanges: "No tracked changes",
  noComments: "No open comments",
  /** A comment whose author the file does not name. */
  someone: "Someone",
  /** A document's page, as a screen reader names it. */
  pageOf: (page: number, pages: number) => `Page ${page} of ${pages}`,
  /** The page's words, each paragraph editable, read out. */
  pageText: "Text on this page",
  /** A page with no words an edit can change. */
  noPageText: "No text to edit on this page",
  /** The words an edit can change, on their way. */
  readingText: "Reading the text…",
  /** An older copy opened from History: the notice's title, and whose it is. */
  olderTitle: "An older copy",
  olderSaid: (when: string, who: string) => `Saved ${when} by ${who}.`,
  /** Goes back to the file as it stands. */
  backToCurrent: "Back to current",
  /** The file has older copies than its History lists. */
  olderCopies: "Older copies aren’t listed",
  /** What a file is, by its kind, in a sentence. */
  kindOf: (kind: string) => {
    switch (kind) {
      case "document":
        return "Word";
      case "sheet":
        return "Excel";
      case "deck":
        return "PowerPoint";
      default:
        return "PDF";
    }
  },
  /** Why a file isn’t drawn: locked, past what is drawn, not what its name says, or anything else. */
  locked: "It’s locked with a password.",
  tooLarge: "It’s too large to show here.",
  notOne: (kind: string) =>
    `It’s damaged, or isn’t ${kind === "Excel" ? "an" : "a"} ${kind} file.`,
  notPlayed: (kind: "audio" | "image" | "video") =>
    `It’s damaged, or in a format this browser can’t ${kind === "image" ? "show" : "play"}.`,
  notDrawn: "It holds something that can’t be shown here.",
  /** A file this card cannot draw: its title. */
  cantShow: "Can’t show this file",
  /** A file of a kind with no viewer, as the reason. */
  noViewer: "Unsupported file type.",
  /** The formula bar's field, read out: what the selected cell holds. */
  cellValue: "Cell value or formula",
  /** Saves an edit: the formula bar's, a line of a slide's text. */
  save: "Save",
  /** Puts an edit back as the file has it. */
  cancel: "Cancel",
  /** An edit under way. */
  saving: "Saving…",
  /** The slide bar's toggle for the slide's text, each line editable. */
  editText: "Edit text",
  /** The slide's lines of text, read out. */
  slideText: "Text on this slide",
  /** A slide with no text to edit. */
  noText: "No text on this slide",
  /** The review pane's list of tracked changes. */
  changes: "Changes",
  /** What a tracked change did, before its words. */
  changeKind: (type: string) => {
    switch (type) {
      case "insertion":
        return "Inserted";
      case "deletion":
        return "Deleted";
      default:
        return "Moved";
    }
  },
  /** Keeps a tracked change in the document. */
  accept: "Accept",
  /** Takes a tracked change back out. */
  reject: "Reject",
  /** Marks a comment's thread done. */
  resolve: "Resolve",
};

/**
 * What the hub says of an Office edit the file card asked for (hub
 * office-edit.ts): the commit each one lands as, and why one did not.
 */
export const officeEditWords = {
  cellSubject: (sheet: string, cell: string, name: string) =>
    `Edit ${sheet}!${cell} in ${name}`,
  commentSubject: (author: string, name: string) =>
    `Resolve ${author}’s comment in ${name}`,
  revisionSubject: (
    action: "accept" | "reject",
    author: string,
    type: string,
    name: string
  ) =>
    `${action === "accept" ? "Accept" : "Reject"} ${author}’s ${type === "insertion" || type === "deletion" ? type : "move"} in ${name}`,
  slideSubject: (slide: number, name: string) =>
    `Edit the text on slide ${slide} of ${name}`,
  textSubject: (name: string) => `Edit the text of ${name}`,
  /** A comment's author the file does not name, in a commit. */
  someone: "someone",
  notOffice: (path: string, kinds: string) => `${path} isn’t a ${kinds} file.`,
  missing: (path: string) => `${path} isn’t in the project folder.`,
  pastLastCell: (cell: string) => `${cell} is past a sheet’s last cell.`,
  noSheet: (sheet: string) => `There’s no sheet named ${sheet}.`,
  merged: (cell: string) => `${cell} is inside merged cells.`,
  badFormula: "That formula isn’t complete.",
  /** A cell a pivot table is worked out from: only Excel works the table out again. */
  pivot:
    "This cell feeds a pivot table. Edit it in Excel to keep the two in step.",
  noComment: "That comment is no longer in the file.",
  noRevision: "That change is no longer in the file.",
  stale:
    "Not saved: the file changed meanwhile. Cancel to see it as it is now.",
  noSlide: (slide: number) => `There’s no slide ${slide}.`,
  noText: "That text is no longer on the slide.",
  noParagraph: "That text is no longer in the document.",
  emptyText: "Can’t edit an empty line.",
  /** Words tied to a link, a field Word fills in, or someone's tracked change. */
  tangled:
    "This text is part of a link, a field or a tracked change. Edit it in Office.",
  /** Paper declined the edit: its own words, as a sentence. */
  refused: (why: string) => `${why.charAt(0).toUpperCase()}${why.slice(1)}.`,
  failed: (why: string) => `Edit failed: ${why}.`,
  unready: (why: string) => `Can’t edit Office files: ${why}`,
  /** The hub's Office tools did not start. */
  toolsUnstarted: (why: string) => `Couldn’t start Office tools: ${why}`,
  /** The file could not be copied aside to edit. */
  uncopied: (why: string) => `Couldn’t copy the file for editing: ${why}`,
  /** The edited copy could not be read back into the folder. */
  unreadBack: (why: string) => `Couldn’t read the edited file: ${why}`,
};
