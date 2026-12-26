/**
 * A line of chips that shows as many whole chips as it has room for, the
 * rest behind "+N": the repository picker's owners, a task's labels. The
 * line is the element marked `data-fit-line`; each chip read at its own
 * width is marked `data-fit="<key>"`, a fixed first chip `data-fit-lead`,
 * the "+N" `data-fit-more`. What is read and what is shown are the site's:
 * a chip read must keep its width whether or not it is shown.
 */
import type { Attachment } from "svelte/attachments";
import { frameSize } from "#lib/platform/frame-observer.js";

/** The line as its chips stand in it, px: each chip's own width by its key, the fixed first chip's (0 without one), "+N"'s, the gap between chips, and the line's room. */
export interface FitLine {
  chips: ReadonlyMap<string, number>;
  gap: number;
  lead: number;
  more: number;
  room: number;
}

/**
 * The items whose chips fit the line, with "+N" after them while any is left
 * out, in their own order. At most `most` of them. `keep` (a key) always
 * stands: where it would not fit in its own place, it takes the line's last
 * place that fits. Before the line is read, the first `most` stand.
 */
export function fitItems<T>(
  items: readonly T[],
  keyOf: (item: T) => string,
  line: FitLine | undefined,
  { keep, most = items.length }: { keep?: string; most?: number } = {}
): { shown: T[]; hidden: T[] } {
  const rest = (shown: T[]) => ({
    shown,
    hidden: items.filter((one) => !shown.includes(one)),
  });
  if (!line) {
    return rest(items.slice(0, most));
  }
  const widthOf = (one: T) =>
    line.chips.get(keyOf(one)) ?? Number.POSITIVE_INFINITY;
  const fits = (chips: readonly T[]) => {
    const widths = chips.map(widthOf);
    if (line.lead > 0) {
      widths.push(line.lead);
    }
    if (chips.length < items.length) {
      widths.push(line.more);
    }
    const total = widths.reduce((sum, width) => sum + width, 0);
    return total + line.gap * (widths.length - 1) <= line.room;
  };
  /** The most of `from`'s first chips that fit, with `last` after them. */
  const fill = (from: readonly T[], last: T[]) => {
    for (
      let count = Math.min(from.length, most - last.length);
      count > 0;
      count -= 1
    ) {
      const chips = [...from.slice(0, count), ...last];
      if (fits(chips)) {
        return chips;
      }
    }
    return last;
  };
  const natural = fill(items, []);
  const kept = items.find((one) => keyOf(one) === keep);
  return rest(
    kept === undefined || natural.includes(kept)
      ? natural
      : fill(
          items.filter((one) => one !== kept),
          [kept]
        )
  );
}

/** The line round `node` and its chips at their own widths, off the chips themselves (each against the line's own scale, so a popover scaling in measures true). */
function lineOf(node: HTMLElement): FitLine | undefined {
  const line = node.closest<HTMLElement>("[data-fit-line]");
  const drawn = line?.getBoundingClientRect().width ?? 0;
  if (!line || drawn <= 0) {
    return;
  }
  const scale = line.offsetWidth / drawn;
  const widthOf = (element: Element | null) =>
    element ? element.getBoundingClientRect().width * scale : 0;
  const chips = new Map<string, number>();
  for (const chip of line.querySelectorAll<HTMLElement>("[data-fit]")) {
    chips.set(chip.dataset.fit ?? "", widthOf(chip));
  }
  const lead = widthOf(line.querySelector("[data-fit-lead]"));
  const more = line.querySelector("[data-fit-more]");
  return {
    chips,
    lead,
    // Before "+N" first stands, as wide as the lead: no narrower than it.
    more: more ? widthOf(more) : lead,
    gap: Number.parseFloat(getComputedStyle(line).columnGap) || 0,
    room: line.clientWidth,
  };
}

/**
 * Reads the line round the element it is put on, as that element's size
 * changes (frameSize: in the frame's delivery, every line's reads together):
 * on the line itself, its room; on a box that holds the chips at their own
 * widths, their words and faces.
 */
export const fitLine = (
  take: (line: FitLine | undefined) => void
): Attachment<HTMLElement> => frameSize(lineOf, take);
