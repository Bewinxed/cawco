/**
 * A FIRST RANGE CUT BY WHAT EACH ROW HOLDS.
 *
 * virtua cuts a new list's first range at its one estimate for every row it
 * has not measured (Transcript `ROW_ESTIMATE`, 21px, the smallest row
 * there is). At the tail of a conversation never drawn in this page, that
 * made a phone's view hold 40 rows, and all of them were built, styled and
 * laid out in the pane's first build, to be let go once measured: 61 rows
 * built for the 1 to 4 a 390px view showed, 0.5s of a 4x CPU's build.
 *
 * So each settled message, the person's or the agent's, starts at a size read from its words, without
 * layout: its lines wrapped at a measure wider than any column draws, a code
 * line one line, and all of it cut by a fifth. It stays under the size the
 * row is drawn at, so the first range holds every row the view shows, and
 * only a few more; measured, the row takes its real size as it would have.
 * Every other row, and one still arriving, keeps virtua's own estimate: a
 * row guessed high at the tail is room the follow chases and virtua takes
 * back (Transcript `ROW_ESTIMATE`).
 */
import type { CacheSnapshot } from "virtua";
import type { Row } from "./rows";

/** A prose line, px: under the body's line height at any width. */
const PROSE_LINE = 22;
/** A code line, px: under a code block's line height. */
const CODE_LINE = 18;
/** A blank line between paragraphs, px. */
const GAP_LINE = 8;
/** The widest column a transcript draws, px: more room, fewer lines, a lower guess. */
const WIDEST_COLUMN = 960;
/** px a character takes at the least: wider than none of the body's glyphs on average. */
const CHARACTER = 7;
/** What the guess keeps of its sum. */
const UNDER = 0.8;

/** `content`'s height as prose and code at `perLine` characters a line, px, under what it is drawn at. */
function wordsHeight(content: string, perLine: number): number {
  let px = 0;
  let code = false;
  for (const line of content.split("\n")) {
    if (line.trimStart().startsWith("```")) {
      code = !code;
      px += CODE_LINE;
    } else if (code) {
      px += CODE_LINE;
    } else if (line.trim() === "") {
      px += GAP_LINE;
    } else {
      px += Math.ceil(line.length / perLine) * PROSE_LINE;
    }
  }
  return Math.round(px * UNDER);
}

/**
 * virtua's sizes to start a list of `rows` at, for a view `width` px wide
 * (the widest column where no window says):
 * each settled message's guess from its words, and `estimate` for every
 * other row.
 */
export function guessedSizes(
  rows: readonly Row[],
  width: number | undefined,
  estimate: number
): CacheSnapshot {
  const perLine = Math.max(
    1,
    Math.floor(Math.min(width ?? WIDEST_COLUMN, WIDEST_COLUMN) / CHARACTER)
  );
  return [
    rows.map((row) =>
      row.kind === "single" &&
      !row.streamed &&
      (row.message.type === "assistant" || row.message.type === "user")
        ? Math.max(estimate, wordsHeight(row.message.content, perLine))
        : -1
    ),
    estimate,
  ];
}
