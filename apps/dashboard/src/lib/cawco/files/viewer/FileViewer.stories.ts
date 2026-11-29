/**
 * The file card (FileViewer) over a deal team's project folder, through its
 * live seam (file-viewer-live): each kind of file as it opens, its history,
 * and the two copies kept of one file.
 */
import FileViewerLive from "./file-viewer-live.svelte";

export default {
  title: "Files/File card",
  component: FileViewerLive,
  args: { file: "document", stored: false, clash: false, history: false },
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
