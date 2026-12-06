/**
 * Home's grid of what needs him, packed into the room its screen has: the
 * box splits into as many columns as its width takes at the cell's least
 * width (`--pack-cell`, design.css), and each cell, longest-waiting first,
 * stands in the column whose foot is highest, its own height, so no column
 * holds a hole while more wait. A cell that fits no column above the box's
 * foot stands unseen (`data-past`, `invisible`) and the cells after it go
 * on filling the room, so a small decision that waited less still shows
 * where a large one does not fit. Opened (`open`), nothing is past and
 * the box takes the height its columns need. How many stand past is
 * answered, for the category's "Show N more". Read as the box or any cell
 * changes size, in the frame's layout (frame-observer `frameObserver`), and
 * written in the frame after, never in a task of its own.
 */
import type { Attachment } from "svelte/attachments";
import { frameObserver } from "#lib/platform/frame-observer.js";

/** Half a pixel: an edge as drawn, rounded. */
const EDGE = 0.5;

interface Measure {
  gap: number;
  heights: number[];
  least: number;
  room: number;
  width: number;
}

/** Where each cell stands: its column and top, or null past the room. */
type Place = { lane: number; top: number } | null;

/** The column whose foot is highest that still holds `tall` under `limit`, or -1. */
function laneFor(feet: number[], tall: number, limit: number): number {
  let at = -1;
  feet.forEach((foot, i) => {
    const fits = foot + tall <= limit + EDGE;
    if (fits && (at < 0 || foot < (feet[at] ?? 0))) {
      at = i;
    }
  });
  return at;
}

/** Each cell's place in `lanes` columns under `limit`, and the columns' feet. */
function pack(
  heights: number[],
  lanes: number,
  limit: number
): { feet: number[]; places: Place[] } {
  const feet = new Array<number>(lanes).fill(0);
  const places = heights.map((tall): Place => {
    const lane = laneFor(feet, tall, limit);
    if (lane < 0) {
      return null;
    }
    const top = feet[lane] ?? 0;
    feet[lane] = top + tall;
    return { lane, top };
  });
  return { feet, places };
}

export function fitCells(
  past: (count: number) => void,
  open: () => boolean
): Attachment<HTMLElement> {
  return (grid) => {
    let read: Measure | null = null;
    const cellsOf = () =>
      [...grid.children].filter(
        (cell): cell is HTMLElement => cell instanceof HTMLElement
      );
    const watch = frameObserver(
      () => {
        if (!read) {
          return;
        }
        const { gap, heights, least, room, width } = read;
        const lanes = Math.max(1, Math.floor((width + gap) / (least + gap)));
        const lane = (width - gap * (lanes - 1)) / lanes;
        const limit = open() ? Number.POSITIVE_INFINITY : room;
        const { feet, places } = pack(heights, lanes, limit);
        cellsOf().forEach((cell, i) => {
          const place = places[i] ?? null;
          cell.toggleAttribute("data-past", place === null);
          if (place) {
            cell.style.translate = `${place.lane * (lane + gap)}px ${place.top}px`;
          }
        });
        grid.style.setProperty("--pack-lane", `${lane}px`);
        grid.style.setProperty(
          "--pack-height",
          open() ? `${Math.max(...feet)}px` : "auto"
        );
        // Until the first pack the cells stand in the page's flow, one under
        // another; packed, each stands where its column puts it.
        grid.toggleAttribute("data-packed", true);
        past(places.filter((place) => place === null).length);
      },
      {
        read: () => {
          const style = getComputedStyle(grid);
          read = {
            width: grid.clientWidth,
            room: grid.clientHeight,
            gap: Number.parseFloat(style.columnGap) || 0,
            least:
              Number.parseFloat(style.getPropertyValue("--pack-cell")) || 1,
            heights: cellsOf().map((cell) => cell.offsetHeight),
          };
        },
      }
    );
    watch.observe(grid);
    watch.observeChildren(grid);
    return () => watch.disconnect();
  };
}
