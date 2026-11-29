/**
 * What the file card (FileViewer) is handed, whichever store the file is in:
 * a project folder's file (FolderFile, the folder's own history and restore)
 * or any other that keeps copies. The card reads nothing itself; its parent
 * reads the store and hands it these.
 */

import type { OfficeEdit, OfficeSlideLine } from "@cawco/core/file-viewer";

/** One copy of the file: the commit that made it. */
export interface FileCopyRow {
  /** When it was saved, ISO 8601. */
  at: string;
  /** Who saved it, as the card names them (fileCardWords.you for the person). */
  by: string;
  sha: string;
  /** The commit's subject line. */
  subject: string;
}

/** The file's copies as its store read them, newest first: the first is the file as it stands. */
export type FileCopies =
  | { state: "reading" }
  | { state: "read"; copies: FileCopyRow[] }
  | { state: "unread"; why: string };

/** Two copies of the file kept side by side: the other copy's path and whose it is. */
export interface FileClash {
  by: string;
  copy: string;
  /** Leaves both as they are. */
  onkeep: () => Promise<void>;
  /** Puts the other copy in this file's place. */
  onrestore: () => Promise<void>;
}

/** The file's words, when it is text: null when it is not text. */
export type ReadText = () => Promise<string | null>;

/**
 * Makes one edit to the file through its store (a project folder's, Paper's
 * packages on the hub), resolving once the store has committed it; it
 * rejects with the store's words for why not. A card handed none is read
 * only.
 */
export type OnOfficeEdit = (edit: OfficeEdit) => Promise<void>;

/**
 * A deck's editable lines, each slide's in order, as the store reads them
 * (a project folder's: Paper's `inspect_text` on the hub), the reading a
 * slide's line edit finds its paragraph by.
 */
export type ReadSlideText = () => Promise<OfficeSlideLine[][]>;

/**
 * Where the person stands in the file, kept by the card while the file is
 * read again (an edit saved, a copy restored), so it opens where they
 * were: a workbook's sheet and selected cell, a deck's slide, and which of
 * its bands stand open.
 */
export interface FilePlace {
  cell?: string;
  /** The deck's Edit text band stands open. */
  editing?: boolean;
  /** The deck's speaker notes stand open. */
  notes?: boolean;
  sheet?: number;
  slide?: number;
}
