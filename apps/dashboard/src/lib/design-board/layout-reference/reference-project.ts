/**
 * What the reference layout's project page shows (ReferenceLayout): one
 * project read whole, as its spread, its facts and its activity. The
 * fixture fills it with a project shaped like the product's
 * (reference-layout-live.svelte).
 */
import type { MarkHue } from "#lib/cawco/mark.js";

/** A picture in the page's media band: what the project made. */
interface SpreadPicture {
  alt: string;
  /** The picture drawn for the dark scheme, where it has one of its own. */
  dark?: string;
  src: string;
}

/** One fact in the row under the actions: its name and what it is. */
interface SpreadFact {
  label: string;
  value: string;
}

/** One entry of the project's activity: a change and when it landed. */
export interface SpreadChange {
  /** When it landed, as the list says it ("2 Dec 2026"). */
  at: string;
  /** Its release or commit, on its chip. */
  chip: string;
  id: string;
  /** What changed, in a line. */
  line: string;
}

/** The project the page reads. */
export interface SpreadProject {
  /** What it is for, in paragraphs: the page's first column. */
  about: string[];
  /** The project's activity, newest first: the side panel's list. */
  changes: SpreadChange[];
  facts: SpreadFact[];
  hue: MarkHue;
  id: string;
  /** What it is, in a sentence: the page's title. */
  line: string;
  name: string;
  /** What it keeps in mind, in paragraphs: the page's second column. */
  notes: string[];
  pictures: SpreadPicture[];
}
