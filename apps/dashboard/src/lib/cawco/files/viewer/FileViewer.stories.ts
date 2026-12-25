/**
 * The file card (FileViewer) over a deal team's project folder, through its
 * live seam (file-viewer-live): each kind of file as it opens, its history,
 * the two copies kept of one file, and its Office edits as the store takes
 * them (a cell from the formula bar, a change or comment settled, a slide's
 * line), or refuses them.
 */
import FileViewerLive from "./file-viewer-live.svelte";

export default {
  title: "Files/File card",
  component: FileViewerLive,
  args: {
    file: "document",
    stored: false,
    clash: false,
    history: false,
    refuse: false,
    unsaved: false,
  },
};

/** The services agreement, with the reviewer's tracked changes and comment. */
export const Live = {};

/** The operating model, its results worked out now. */
export const Workbook = { args: { file: "sheet" } };

/** The operating model, its results as last saved. */
export const WorkbookAsSaved = { args: { file: "sheet", stored: true } };

/** The committee deck, its speaker notes folded at the foot. */
export const Deck = { args: { file: "deck" } };

/** The deck, both copies kept after two people changed it. */
export const DeckBothKept = { args: { file: "deck", clash: true } };

/** The returns script, its lines highlighted. */
export const Script = { args: { file: "code" } };

/** A drawing no viewer here can open. */
export const CantShow = { args: { file: "unknown" } };

/** The operating model with its copies open. */
export const History = { args: { file: "sheet", history: true } };

/** The operating model with its copies open while a session is at work on it: the file as it stands is in none of them yet. */
export const HistoryUnsaved = {
  args: { file: "sheet", history: true, unsaved: true },
};

/** The operating model, the store refusing a cell's edit as the hub refuses a locked cell. */
export const WorkbookRefused = { args: { file: "sheet", refuse: true } };

/** The committee deck, the store refusing a line's edit from Edit text because the line changed since the deck was opened. */
export const DeckRefused = { args: { file: "deck", refuse: true } };
