/**
 * What the file viewer (FileViewer, FileBody) is handed, whichever store the
 * file is in: a project's folder (FolderFile, its own history, restore and
 * edits), a conversation's attachments or a session's workspace (the
 * lightbox), which only read. The viewer reads nothing of a store itself;
 * its parent hands it these.
 */

import type {
  OfficeEdit,
  OfficeRevisionType,
  OfficeText,
} from "@cawco/core/office-edit";
import type { ServedFile } from "#lib/platform/hub-file.js";

/** Where a file's bytes are. */
export interface FileSource {
  /** The file itself, byte for byte: its download, and what a picture or a clip plays. */
  file: ServedFile;
  /** The file as the hub answers the viewer (hub viewed-file.ts): a workbook calculated, its own bytes named by their hash. */
  view: ServedFile;
}

/** One copy of the file: the commit that made it. */
export interface FileCopyRow {
  /** When it was saved, ISO 8601. */
  at: string;
  /** Who saved it, as the viewer names them (fileCardWords.you for the person). */
  by: string;
  sha: string;
  /** The commit's subject line. */
  subject: string;
}

/**
 * How the file as it stands is to its copies: the newest of them (`saved`);
 * in none of them yet, written last at `at`, ISO 8601 (`unsaved`: a session is
 * at work on it); or no longer there (`gone`).
 */
type FileStands =
  { kind: "saved" } | { at: string; kind: "unsaved" } | { kind: "gone" };

/** The file's copies as its store read them, newest first, and how the file as it stands is to them. */
export type FileCopies =
  | { state: "reading" }
  | {
      state: "read";
      copies: FileCopyRow[];
      more: boolean;
      stands: FileStands;
    }
  | { state: "unread"; why: string };

/** One way on a notice about the file offers (FileNotice). */
export interface NoticeAct {
  label: string;
  run: () => Promise<void> | void;
}

/** Two copies of the file kept side by side when two people changed it: the other's path, whose it is, and the ways on. */
export interface FileClash {
  by: string;
  copy: string;
  /** Leaves both as they are. */
  onkeep: () => Promise<void>;
  /** Puts the other copy in this file's place. */
  onrestore: () => Promise<void>;
}

/**
 * Makes one edit to the file through its store, `read` the hash of the file
 * it was made on (core `FILE_READ_HEADER`), resolving once the store has
 * committed it; it rejects with the store's words for why not. A viewer
 * handed none only reads.
 */
export type OnOfficeEdit = (edit: OfficeEdit, read: string) => Promise<void>;

/** {@link OnOfficeEdit} for the file on show. */
export type SendEdit = (edit: OfficeEdit) => Promise<void>;

/** The words an edit can change, as the store reads them: the very reading an edit finds its paragraph by. */
export type ReadOfficeText = () => Promise<OfficeText>;

/**
 * Where the person stands in the file, kept while it is read again (an edit
 * saved, a copy restored, an agent's change), so it opens where they were: a
 * workbook's sheet and cell, a deck's slide, a document's page, how far it is
 * zoomed, and which card stands over it.
 */
export interface FilePlace {
  cell?: string;
  page?: number;
  /** The card over a document or a deck: a slide's notes, or the words to edit. */
  rising?: "notes" | "text" | null;
  sheet?: number;
  slide?: number;
  /** How many things typed are not saved yet: above none, the file is not read again under them. */
  typing?: number;
  /** How many times its opening size a Word page or a grid stands at; none, that size. */
  zoom?: number;
}

/** A tracked change of a Word document, named as the hub finds it: its type, author and words, and which it is among the changes alike in all three. */
export interface DocChange {
  author: string | null;
  /** When it was made, as the file says; null when it does not. */
  date: string | null;
  key: string;
  kind: OfficeRevisionType;
  /** Which it is among the changes alike in type, author and words, from 1, in document order. */
  nth: number;
  /** How many changes are alike in type, author and words. */
  of: number;
  text: string;
}

/** A comment of a Word document still open: a thread's first, or a reply after what it answers. */
export interface DocNote {
  author: string | null;
  date: string | null;
  id: string;
  /** The comment it answers; null for a thread's first. */
  parentId: string | null;
  text: string;
}

/** What a Word document holds to review: its tracked changes and its open comments, in document order. */
export interface DocReview {
  changes: DocChange[];
  comments: DocNote[];
}
