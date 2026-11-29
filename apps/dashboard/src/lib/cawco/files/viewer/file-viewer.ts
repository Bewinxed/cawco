/**
 * What the file card (FileViewer) is handed, whichever store the file is in:
 * a project folder's file (FolderFile, the folder's own history and restore)
 * or any other that keeps copies. The card reads nothing itself; its parent
 * reads the store and hands it these.
 */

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
