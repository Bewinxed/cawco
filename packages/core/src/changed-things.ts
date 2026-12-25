/**
 * What an update changed, in the two words its chip shows (references.ts
 * `changeLink`): the kind of thing it is, and what happened to it. The hub
 * reads both off the page or the canvas as it works the change out
 * (artifacts/page-changes.ts) and writes them into the chip's own link, so
 * a chip says them for as long as its message is kept.
 */

/**
 * The kinds of thing an update changes: the `whole` artifact; a `component`
 * (a button, a section, a table: what holds more than words); words, by how
 * many there are, a `heading`, a `sentence` or a `paragraph` of several; a
 * `picture`; a decision `card`; a canvas's `shape`.
 */
export const CHANGED_THINGS = [
  "whole",
  "component",
  "heading",
  "sentence",
  "paragraph",
  "picture",
  "card",
  "shape",
] as const;
export type ChangedThing = (typeof CHANGED_THINGS)[number];

/** What an update did to a thing: put it in, changed it where it stood (its place among them), took it out. */
export const CHANGED_HOWS = ["new", "updated", "gone"] as const;
export type ChangedHow = (typeof CHANGED_HOWS)[number];

/** A change as its chip shows it. */
export interface Changed {
  how: ChangedHow;
  thing: ChangedThing;
}
