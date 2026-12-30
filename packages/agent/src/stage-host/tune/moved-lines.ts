/**
 * Where a component file has its tags now, against where the page's code
 * says they are. A dev server sends the page no update for an edit that
 * moves lines and changes nothing that runs, so the page's elements go on
 * naming the lines of the text before it: a pick was written at the line its
 * element used to stand on, on whatever tag stands there now.
 *
 * - Svelte (vite-plugin-svelte hot-update.js `normalize`, which leaves
 *   `$.add_locations`' numbers out): a comment or a blank line anywhere. A
 *   file whose component calls or blocks would name a line as well is always
 *   sent, so one held back has nothing in it but elements, each drawn: the
 *   page's places and the file's tags are one list, in one order.
 * - Vue (`@vitejs/plugin-vue` `handleHotUpdate`, which compares the blocks'
 *   text and the script's syntax): a comment or a blank line in the script,
 *   or between the blocks. The template is the same text as many lines
 *   further on, or back.
 */

import { existsSync, statSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import type { TuneDrawn, TuneMoved } from "@cawco/core/stage-tune";
import { tuneWords as words } from "@cawco/core/words/tune";
import { StoryRefusal } from "../story-file";
import { elementsIn, tagNameOf } from "./setter/tags";
import { type Code, lineAt, type Reader } from "./source";
import { sourceText } from "./text";

const SVELTE_FILE = /\.svelte$/u;
/** A tag's name as written where it opens. */
const OPENING = /^<([\w$.:-]+)/u;

type Place = Pick<TuneDrawn, "column" | "line">;

const isTag = (written: string | null, tag: string): boolean =>
  written === null || written.toLowerCase() === tag.toLowerCase();

/** Where each of `drawn`, in the file's order, stands among all the elements a Svelte file writes; null where the two aren't one list. */
function listed(code: Code, drawn: readonly TuneDrawn[]): Place[] | null {
  const tags = elementsIn(code).map((tag) => ({
    column: tag.start - code.text.lastIndexOf("\n", tag.start - 1),
    line: lineAt(code.text, tag.start),
    name: tag.type === "SvelteElement" ? null : tagNameOf(code, tag),
  }));
  return tags.length === drawn.length &&
    drawn.every((one, at) => isTag(tags[at]?.name ?? null, one.tag))
    ? tags.map(({ column, line }) => ({ column, line }))
    : null;
}

/** Whether a tag of `one`'s name opens `by` lines on from its place in `lines`. */
const opens = (
  lines: readonly string[],
  { column, line, tag }: TuneDrawn,
  by: number
): boolean => {
  const [, written] =
    (lines[line - 1 + by] ?? "").slice(column - 1).match(OPENING) ?? [];
  return (
    written !== undefined &&
    isTag(written === "svelte:element" ? null : written, tag)
  );
};

/** Where each of `drawn` stands where the whole of what they are written in moved as many lines; null where no one number, or more than one, puts them all on their tags. */
function shifted(
  lines: readonly string[],
  drawn: readonly TuneDrawn[]
): Place[] | null {
  const [first] = drawn;
  const fits = lines.flatMap((_, at) => {
    const by = first ? at + 1 - first.line : 0;
    return drawn.every((one) => opens(lines, one, by)) ? [by] : [];
  });
  const [by = 0] = fits;
  return fits.length === 1
    ? drawn.map(({ column, line }) => ({ column, line: line + by }))
    : null;
}

/** Where the places the page draws elements of `file` from stand in it now; null where each opens its tag as it is. Refused where that can't be told: which of its tags the page's element is isn't known. */
export function movedIn(
  root: string,
  file: string,
  drawn: readonly TuneDrawn[],
  reader: Pick<Reader, "read">
): TuneMoved | null {
  const abs = isAbsolute(file) ? file : resolve(root, file);
  if (!existsSync(abs)) {
    // A module a plugin of the page's server makes (`~icons/logos/claude-icon.svelte`): no one edits it.
    return null;
  }
  const lines = sourceText(abs).split("\n");
  if (drawn.every((one) => opens(lines, one, 0))) {
    return null;
  }
  const places = [...drawn].sort(
    (a, b) => a.line - b.line || a.column - b.column
  );
  const now = SVELTE_FILE.test(file)
    ? listed(reader.read(abs), places)
    : shifted(lines, places);
  if (!now) {
    throw new StoryRefusal({ message: words.placeOld(file) });
  }
  return {
    at: statSync(abs).mtimeMs,
    file,
    places: places.flatMap(({ column, line }, at) => {
      const to = now[at];
      return to ? [{ from: { column, line }, to }] : [];
    }),
  };
}
