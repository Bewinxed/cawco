/**
 * What the file viewer asks of a Word, Excel or PowerPoint file's text, and
 * what the hub answers (hub office-edit.ts): the edits a person makes from
 * the viewer, and the words of a document or a deck an edit can change.
 */

/**
 * One edit the file viewer asks of a Word, Excel or PowerPoint file in a
 * project's folder (`POST /api/projects/:id/folder/office-edit`): made on
 * the hub by Paper's preserve-mode packages (`cawco office python`), a
 * workbook calculated after, and committed as the person's. Each names its
 * target the way the viewer read it:
 *
 * - `excel-cell`: a sheet by its name and a cell by its coordinate (`B7`),
 *   given what was typed: nothing clears it, `=` starts a formula, a number
 *   is a number, TRUE or FALSE a truth value, anything else words.
 * - `docx-comment`: a comment thread marked resolved, by its `w:id`.
 * - `docx-revision`: a tracked change accepted or rejected, named by its
 *   type, author and words, and which it is (`nth` of `of`) among the
 *   document's changes alike in all three, in document order.
 * - `docx-text`: one paragraph of a document, by the part it is in
 *   (`word/document.xml`, a header, a footnote) and its path there (its
 *   block, and in a table its row, its cell and its place in the cell), from the words it held (`was`) to `text`.
 * - `pptx-text`: one paragraph of a shape's text on a slide (its index from
 *   0), the shape by its id on the slide (`cNvPr`), the paragraph by its
 *   index from 0, from the words it held (`was`) to `text`.
 */
export type OfficeEdit =
  | { kind: "excel-cell"; sheet: string; cell: string; value: string }
  | { kind: "docx-comment"; action: "resolve"; comment: string }
  | {
      kind: "docx-revision";
      action: "accept" | "reject";
      revision: {
        type: OfficeRevisionType;
        author?: string;
        text: string;
        nth: number;
        of: number;
      };
    }
  | {
      kind: "docx-text";
      story: string;
      path: number[];
      was: string;
      text: string;
    }
  | {
      kind: "pptx-text";
      slide: number;
      shape: number;
      paragraph: number;
      was: string;
      text: string;
    };

/** The tracked changes an edit can accept or reject, as the file card reads their kind. */
export const OFFICE_REVISION_TYPES = [
  "insertion",
  "deletion",
  "moveFrom",
  "moveTo",
] as const;
export type OfficeRevisionType = (typeof OFFICE_REVISION_TYPES)[number];

/** The files each edit is made in, by extension. */
export const OFFICE_EDIT_EXTENSIONS: Record<
  OfficeEdit["kind"],
  readonly string[]
> = {
  "excel-cell": ["xlsx", "xlsm"],
  "docx-comment": ["docx"],
  "docx-revision": ["docx"],
  "docx-text": ["docx"],
  "pptx-text": ["pptx"],
};

/** A cell's coordinate, as an edit names it: a column's letters, then its row. */
export const OFFICE_CELL = /^[A-Z]{1,3}[1-9][0-9]{0,6}$/u;

/**
 * One line of a slide's text a `pptx-text` edit can change, as Paper reads
 * it: a paragraph of a shape the slide holds, by the shape's id and the
 * paragraph's index, with the shape's name ("Title", "TextBox 3") and its
 * words.
 */
export interface OfficeSlideLine {
  name: string;
  paragraph: number;
  shape: number;
  text: string;
}

/** One paragraph of a Word document a `docx-text` edit can change, as Paper reads it: the part it is in, its path there, and its words. */
export interface OfficeParagraph {
  path: number[];
  story: string;
  text: string;
}

/** The words an edit can change (`GET /folder/office-text`): a deck's lines slide by slide, or a document's paragraphs in its order. */
export type OfficeText =
  | { kind: "deck"; slides: OfficeSlideLine[][] }
  | { kind: "document"; paragraphs: OfficeParagraph[] };

/** An edit as it landed: the folder's commit after it, whether it changed the file, and, for a workbook, whether its results were worked out again or keep what they were. */
export interface OfficeEdited {
  changed: boolean;
  path: string;
  sha: string;
  values?: "calculated" | "stored";
}
