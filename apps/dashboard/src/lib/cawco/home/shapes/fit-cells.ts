/**
 * Home's grid of what needs him, packed into the room its screen has: the
 * box splits into as many columns as its width takes at the cell's least
 * width (`--pack-cell`), and each cell, longest-waiting first, stands its
 * own height where its columns' feet are highest: one column, or two side
 * by side for a cell that shows a picture (`data-room="2"`, as wide as two
 * columns and their gap, `--pack-pair`), at the highest place it fits,
 * a hole beside a wider cell included. A cell pinned to the grid's end
 * (`data-pin`: Home's quiet column on a desk) stands at the last column's
 * top before any other is placed. A cell that fits no column above the box's
 * foot stands unseen at the box's top (`data-past`, `invisible`) and the cells after it go
 * on filling the room, so a small decision that waited less still shows
 * where a large one does not fit. Opened (`open`), nothing is past and
 * the box takes the height its columns need. How many stand past is
 * answered, for the category's "Show N more". A head row (`data-head`,
 * the first child) stays in the page's flow at the box's top and every
 * cell is packed under it; its tracks (`--pack-heads`) are the pack's own:
 * the cards' columns, and the last one apart where a cell is pinned there,
 * so a head stands over what it heads. Read as the box or any cell
 * changes size, in the frame's layout (frame-observer `frameObserver`), and
 * written in the frame after, never in a task of its own.
 */
import type { Attachment } from "svelte/attachments";
import { frameObserver } from "#lib/platform/frame-observer.js";

/** Half a pixel: an edge as drawn, rounded. */
const EDGE = 0.5;

interface Measure {
  asks: Ask[];
  gap: number;
  /** The head row's height and the gap under it: where the cells start. */
  head: number;
  least: number;
  room: number;
  width: number;
}

/** Where each cell stands: its first column and top, or null past the room. */
type Place = { lane: number; top: number } | null;

/** A cell's ask of the grid: its height, how many columns, and whether it is pinned to the last column's top. */
interface Ask {
  pin: boolean;
  span: number;
  tall: number;
}

/** What stands in one column so far: each placed cell's top and foot. */
type Taken = { top: number; foot: number }[];

/** Whether `top` to `top + tall` is free in every column from `lane` for `span`. */
const freeAt = (
  taken: Taken[],
  lane: number,
  span: number,
  top: number,
  tall: number
): boolean =>
  taken
    .slice(lane, lane + span)
    .every((column) =>
      column.every(
        (box) => top + tall <= box.top + EDGE || top >= box.foot - EDGE
      )
    );

/**
 * The highest place `span` columns side by side hold `tall` under `limit`,
 * the leftmost of equals: at the grid's top or on any placed cell's foot,
 * so a cell that fits a hole a wider one left beside a shorter one takes
 * it, and no hole stands while a cell after it would fit there.
 */
function placeFor(
  taken: Taken[],
  span: number,
  tall: number,
  limit: number
): Place {
  const tops = [0, ...taken.flat().map((box) => box.foot)].sort(
    (a, b) => a - b
  );
  // A cell taller than the whole room fits nowhere, yet hiding it hides
  // what waits first (a project's group of needs): it takes the first
  // columns still empty, its foot past the room, and Show more opens the rest.
  if (tall > limit + EDGE) {
    for (let lane = 0; lane + span <= taken.length; lane += 1) {
      if (taken.slice(lane, lane + span).every((column) => column.length === 0)) {
        return { lane, top: 0 };
      }
    }
    return null;
  }
  for (const top of tops) {
    if (top + tall > limit + EDGE) {
      return null;
    }
    for (let lane = 0; lane + span <= taken.length; lane += 1) {
      if (freeAt(taken, lane, span, top, tall)) {
        return { lane, top };
      }
    }
  }
  return null;
}

/** Each cell's place in `lanes` columns under `limit`, and the columns' feet. */
function pack(
  asks: Ask[],
  lanes: number,
  limit: number
): { feet: number[]; places: Place[] } {
  const taken: Taken[] = Array.from({ length: lanes }, () => []);
  const places = asks.map(({ pin, span: asked, tall }): Place => {
    const span = Math.min(asked, lanes);
    const place = pin
      ? { lane: lanes - span, top: 0 }
      : placeFor(taken, span, tall, limit);
    if (place) {
      for (const column of taken.slice(place.lane, place.lane + span)) {
        column.push({ top: place.top, foot: place.top + tall });
      }
    }
    return place;
  });
  const feet = taken.map((column) =>
    Math.max(0, ...column.map((box) => box.foot))
  );
  return { feet, places };
}

/** How many cells of `asks` stand past the room in `places`, pinned ones aside. */
const pastOf = (asks: Ask[], places: Place[]): number =>
  places.filter((place, i) => place === null && !asks[i]?.pin).length;

/**
 * `asks` packed in the order that leaves the fewest past the room: the
 * order they wait in first, then, while one stands past, each cell tried
 * at each other place in the order, an order kept only where fewer stand
 * past. So the longest-waiting lead wherever every one fits as they wait,
 * and a cell moves only where that brings one more into the room without
 * pushing out one that already stood in it.
 * Pinned cells are placed before any other in every order. The places
 * answer in `asks`' own order, as the cells stand in the page.
 */
function arrange(
  asks: Ask[],
  lanes: number,
  limit: number
): { feet: number[]; places: Place[] } {
  const run = (order: number[]) => {
    const pinned = [
      ...order.filter((i) => asks[i]?.pin),
      ...order.filter((i) => !asks[i]?.pin),
    ];
    const packed = pack(
      pinned.map((i) => asks[i] as Ask),
      lanes,
      limit
    );
    const places: Place[] = new Array<Place>(asks.length).fill(null);
    pinned.forEach((i, at) => {
      places[i] = packed.places[at] ?? null;
    });
    return { order, feet: packed.feet, places, past: pastOf(asks, places) };
  };
  let best = run(asks.map((_, i) => i));
  let moved = true;
  while (best.past > 0 && moved) {
    moved = false;
    const { order } = best;
    for (let from = 0; from < order.length && !moved; from += 1) {
      for (let to = 0; to < order.length && !moved; to += 1) {
        if (to === from) {
          continue;
        }
        const rest = order.filter((_, at) => at !== from);
        const tried = run([
          ...rest.slice(0, to),
          order[from] as number,
          ...rest.slice(to),
        ]);
        // A move may bring one more into the room, never push out one that
        // stood: what waits first stays on the first screen.
        const keeps = best.places.every(
          (place, i) => place === null || tried.places[i] !== null
        );
        if (keeps && tried.past < best.past) {
          best = tried;
          moved = true;
        }
      }
    }
  }
  return { feet: best.feet, places: best.places };
}

export function fitCells(
  past: (count: number) => void,
  open: () => boolean
): Attachment<HTMLElement> {
  return (grid) => {
    let read: Measure | null = null;
    const cellsOf = () =>
      [...grid.children].filter(
        (cell): cell is HTMLElement =>
          cell instanceof HTMLElement && !cell.hasAttribute("data-head")
      );
    const headOf = () =>
      grid.querySelector<HTMLElement>(":scope > [data-head]");
    const watch = frameObserver(
      () => {
        if (!read) {
          return;
        }
        const { asks, gap, head, least, room, width } = read;
        const lanes = Math.max(1, Math.floor((width + gap) / (least + gap)));
        const lane = (width - gap * (lanes - 1)) / lanes;
        const limit = open() ? Number.POSITIVE_INFINITY : room - head;
        const { feet, places } = arrange(asks, lanes, limit);
        cellsOf().forEach((cell, i) => {
          const place = places[i] ?? null;
          cell.toggleAttribute("data-past", place === null);
          // A cell past the room waits unseen at the box's top, inside it,
          // so the box needs no clip (which would cut the edge cards' rings).
          cell.style.translate = place
            ? `${place.lane * (lane + gap)}px ${head + place.top}px`
            : "0px 0px";
        });
        grid.style.setProperty("--pack-lane", `${lane}px`);
        grid.style.setProperty(
          "--pack-pair",
          `${lanes > 1 ? lane * 2 + gap : lane}px`
        );
        grid.style.setProperty(
          "--pack-heads",
          lanes > 1 && asks.some((ask) => ask.pin)
            ? `minmax(0, 1fr) ${lane}px`
            : "minmax(0, 1fr)"
        );
        grid.style.setProperty(
          "--pack-height",
          open() ? `${head + Math.max(...feet)}px` : "auto"
        );
        // Until the first pack the cells stand in the page's flow, one under
        // another; packed, each stands where its column puts it.
        grid.toggleAttribute("data-packed", true);
        past(pastOf(asks, places));
      },
      {
        read: () => {
          const style = getComputedStyle(grid);
          read = {
            width: grid.clientWidth,
            room: grid.clientHeight,
            gap: Number.parseFloat(style.columnGap) || 0,
            head: headOf()?.offsetHeight ?? 0,
            least:
              Number.parseFloat(style.getPropertyValue("--pack-cell")) || 1,
            asks: cellsOf().map((cell) => ({
              tall: cell.offsetHeight,
              span: Number(cell.dataset.room) || 1,
              pin: cell.hasAttribute("data-pin"),
            })),
          };
        },
      }
    );
    watch.observe(grid);
    watch.observeChildren(grid);
    return () => watch.disconnect();
  };
}
