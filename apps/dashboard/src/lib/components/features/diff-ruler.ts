/**
 * A diff's rows as the library lays them out (@pierre/diffs, layout/
 * DiffLayout.js), read off its parse alone: what DiffRuler stands in the
 * diff's place, unseen, until the library draws it. The parser comes without
 * the renderer (diff-library.ts), so the hunks, the pairs of a split and the
 * lines are the library's own from the first frame.
 */
import type { FileDiffMetadata, Hunk } from "@pierre/diffs";
import type { DiffStyle } from "./diff-layout.svelte";

/** A line's words; `cut` where the library ends it with its button for the rest. */
export interface RulerCell {
  cut: boolean;
  text: string;
}

export type RulerRow =
  /** The bar over lines left out: over the first hunk, between two, or after the last. */
  | { at: "first" | "last" | "middle"; kind: "bar" }
  /** Lines one under another in one column, each ended by its newline; only the last is cut. */
  | { cell: RulerCell; kind: "lines" }
  /** One row of a split: a line on either side, or on one. */
  | { after: RulerCell | null; before: RulerCell | null; kind: "pair" };

/** The library's own numbers (DiffHunksRenderer.js `getOptionsWithDefaults`): the longest line drawn whole, and the most unchanged lines it draws rather than put a bar over. */
const LINE_MOST = 1000;
const GAP_DRAWN = 1;
/** Its sheet's (style.js), px: how tall a bar stands, and the gap round it and round the rows. */
export const BAR = 32;
export const GAP = 8;
/** Its words under a last line that ends with no newline (constants.js `noNewlineAtEndOfFile`). */
const NO_NEWLINE: RulerCell = { cut: false, text: "No newline at end of file" };

const ENDING = /\r?\n$/u;
/** The first half of a character that takes two, which the library never cuts through (LineCuts.js). */
const HALF = /[\uD800-\uDBFF]$/u;

const cellOf = (line: string): RulerCell => {
  const text = line.replace(ENDING, "");
  return text.length > LINE_MOST
    ? { cut: true, text: text.slice(0, LINE_MOST).replace(HALF, "") }
    : { cut: false, text };
};

/** How many lines stand before a hunk on one side, and up to its end (getHunkSideBoundaries.js). */
const startOf = (start: number, count: number): number =>
  start - (count === 0 ? 0 : 1);
const endOf = (start: number, count: number): number =>
  startOf(start, count) + count;

/** Whether the library draws `diff` in two columns under `style`: a file that is new or gone has one side. */
export const isSplit = (diff: FileDiffMetadata, style: DiffStyle): boolean =>
  style === "split" && diff.type !== "new" && diff.type !== "deleted";

/** How many digits wide the library keeps its line numbers. */
export function digitsOf(diff: FileDiffMetadata): number {
  const last = diff.hunks.at(-1);
  const most = Math.max(
    last ? endOf(last.additionStart, last.additionCount) : 0,
    last ? endOf(last.deletionStart, last.deletionCount) : 0,
    diff.additionLines.length,
    diff.deletionLines.length
  );
  return `${most}`.length;
}

/** Gathers rows, until it has `most` lines. */
class Rows {
  readonly rows: RulerRow[] = [];
  #left: number;
  readonly #split: boolean;

  constructor(most: number, split: boolean) {
    this.#left = most;
    this.#split = split;
  }

  bar(at: "first" | "last" | "middle"): void {
    if (this.#left > 0) {
      this.rows.push({ at, kind: "bar" });
    }
  }

  /** Lines both sides hold. */
  shared(cells: readonly RulerCell[]): void {
    if (this.#split) {
      this.#pairs(cells, cells);
    } else {
      this.#lines(cells);
    }
  }

  /** Lines taken out and lines put in: side by side in a split, else the one after the other. */
  changed(before: readonly RulerCell[], after: readonly RulerCell[]): void {
    if (this.#split) {
      this.#pairs(before, after);
    } else {
      this.#lines(before);
      this.#lines(after);
    }
  }

  /** `count` of `lines` from `from`, no more than there is room for. */
  cells(lines: readonly string[], from: number, count: number): RulerCell[] {
    const room = Math.min(count, Math.max(this.#left, 0));
    return lines.slice(from, from + room).map(cellOf);
  }

  #pairs(before: readonly RulerCell[], after: readonly RulerCell[]): void {
    const tall = Math.min(Math.max(before.length, after.length), this.#left);
    for (let at = 0; at < tall; at += 1) {
      this.rows.push({
        after: after[at] ?? null,
        before: before[at] ?? null,
        kind: "pair",
      });
    }
    this.#left -= tall;
  }

  /** Lines of the one column, each on the end of those over it. */
  #lines(cells: readonly RulerCell[]): void {
    for (const cell of cells.slice(0, Math.max(this.#left, 0))) {
      const last = this.rows.at(-1);
      if (last?.kind === "lines" && !last.cell.cut) {
        last.cell = { cut: cell.cut, text: `${last.cell.text}\n${cell.text}` };
      } else {
        this.rows.push({ cell, kind: "lines" });
      }
    }
    this.#left -= cells.length;
  }
}

/** The library's words under a side's last line, where that side ends with no newline. */
function noNewline(into: Rows, hunk: Hunk): void {
  const { hunkContent, noEOFCRAdditions, noEOFCRDeletions } = hunk;
  const last = hunkContent.at(-1);
  if (!(last && (noEOFCRAdditions || noEOFCRDeletions))) {
    return;
  }
  if (last.type === "context") {
    into.shared([NO_NEWLINE]);
    return;
  }
  into.changed(
    last.deletions > 0 && noEOFCRDeletions ? [NO_NEWLINE] : [],
    last.additions > 0 && noEOFCRAdditions ? [NO_NEWLINE] : []
  );
}

/** `diff`'s rows in `style`, as many of them as hold its first `most` lines: a box that scrolls needs no more than fill it. */
export function rulerRows(
  diff: FileDiffMetadata,
  style: DiffStyle,
  most: number
): RulerRow[] {
  const into = new Rows(most, isSplit(diff, style));
  const { additionLines, deletionLines, hunks, isPartial } = diff;
  /** The unchanged lines of the new file from `from`: drawn where they are few and at hand, else under a bar. */
  const gap = (
    from: number,
    count: number,
    at: "first" | "last" | "middle"
  ) => {
    if (count > 0 && (isPartial || count > GAP_DRAWN)) {
      into.bar(at);
    } else if (count > 0) {
      into.shared(into.cells(additionLines, from, count));
    }
  };
  for (const [index, hunk] of hunks.entries()) {
    const { additionCount, additionStart, collapsedBefore } = hunk;
    gap(
      startOf(additionStart, additionCount) - collapsedBefore,
      collapsedBefore,
      index === 0 ? "first" : "middle"
    );
    for (const part of hunk.hunkContent) {
      if (part.type === "context") {
        into.shared(
          into.cells(additionLines, part.additionLineIndex, part.lines)
        );
      } else {
        into.changed(
          into.cells(deletionLines, part.deletionLineIndex, part.deletions),
          into.cells(additionLines, part.additionLineIndex, part.additions)
        );
      }
    }
    noNewline(into, hunk);
  }
  const last = hunks.at(-1);
  if (
    last &&
    !isPartial &&
    additionLines.length > 0 &&
    deletionLines.length > 0
  ) {
    const end = endOf(last.additionStart, last.additionCount);
    gap(end, additionLines.length - end, "last");
  }
  return into.rows;
}
