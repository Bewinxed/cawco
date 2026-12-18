/**
 * The phone's sidebar, kept in its sheet: built before its first open (Shell
 * `railBuild`), the stage each of its parts opens at and the build its lists
 * take their rows from, and what it reads held while the sheet is closed
 * (`railHeld`), handed down the rail as context. The rail's lists (wide, or
 * in the phone's sheet) and the phone home's Recent draw their first screen
 * of rows and a screen more as their scroller is scrolled near their end
 * (`ScreenRows`); the sheet builds its first screen ahead of its first open.
 */
import { createContext } from "svelte";
import type { IdleBuild } from "#lib/platform/idle-build.svelte.js";

/**
 * Each part's stage, in the order the sheet stands them: its header with
 * the first slice, then Fleet, Recent's rows, the
 * projects', the machines' and the footer, each list a row a slice from its
 * stage on.
 */
export const RAIL_STAGE = {
  places: 1,
  recent: 2,
  projects: 3,
  machines: 4,
  footer: 5,
} as const;

/** The last stage. */
export const RAIL_STAGES = RAIL_STAGE.footer;

/**
 * The rows a scroller of lists draws in its first paint, across all its
 * lists: more than a tall screen shows (a 1,440 px rail of 28 px compact rows
 * holds 51), so every row in view stands from the first paint, whatever the
 * window's height, with nothing of this browser read. Drawn whole, a fleet's
 * 200 rows of Recent and Projects were 1.9 MB of the server's HTML, every one
 * built again as the page hydrated; the phone home's Recent, drawn whole, was
 * 4,400 of a cold launch's 6,000 elements, under the ten rows a phone shows.
 */
const FIRST_SCREEN_ROWS = 56;

/** Rows a list adds as the reader nears its last: a screen of them. */
const MORE_ROWS = 48;

/**
 * How far below the scroller's bottom edge the list's last row asks for
 * more, px: ahead of a scroll by a third of a screen. The first screen
 * reaches past it, so a load builds none.
 */
const AHEAD_PX = 480;

/** The least a rail's row stands, px: 44 under a finger (DESIGN.md, The 44 Touch Rule), a compact row's 28 under a mouse. */
const TOUCH_ROW_PX = 44;
const COMPACT_ROW_PX = 28;

/**
 * Rows' worth of the sheet above its lists' first row: its header, Fleet,
 * Recent's head and its first day (176px on a phone, four rows).
 */
const ROWS_ABOVE = 4;

/**
 * The first screen of the phone's sheet: the rows that reach past where the
 * list would ask for more, in the window as it stands. The sheet is only
 * ever built in the browser, so it reads the window where a first paint
 * can't. Its size is what an open costs: WebKit styles all the sheet holds
 * anew at each open and close, about 0.09ms an element in Linux WebKit 2405
 * (1,614 elements at `FIRST_SCREEN_ROWS` 151ms, 995 at 31 rows 92ms).
 *
 * Tried and left, 2026-12-17: each row skipped on its own
 * (`content-visibility: auto`) while the sheet rests and slides in, with the
 * rest's `opacity: 0` and `pointer-events` no longer inherited. A later
 * open's longest pass halved, and the work of every open grew by a third to
 * two fifths, a first open's longest pass stood as it was and a close's
 * grew. Kept on while the sheet stands, WebKit draws a skipped row only once
 * it is in view, so a fast scroll would show it empty.
 */
export const sheetRows = (): number =>
  Math.ceil(
    (innerHeight + AHEAD_PX) /
      (matchMedia("(pointer: coarse)").matches ? TOUCH_ROW_PX : COMPACT_ROW_PX)
  ) - ROWS_ABOVE;

/**
 * The rows of the lists in one scroller (the wide rail, the phone's home
 * page), one budget for all of them (`RAIL_STAGE` order): its first screen of
 * rows from the first paint, filled from the top (each list draws what the
 * lists above it leave), and a screen more each time the scroller is scrolled
 * to near a list's last row (`more`, on the room its undrawn rows hold
 * under it, `left`), so rows nobody scrolled to are never built, and each is
 * there before it scrolls into view. The rows drawn take the room held for
 * them, so the scroller keeps its height under a moving finger: grown at
 * its end mid-flick instead, a fast flick on a phone reached the end the
 * list had then and stopped there.
 */
export class ScreenRows {
  shown: number = $state(0);
  /** Each list's whole length, by its place in the scroller. */
  readonly #lengths: Record<number, () => number> = $state({});
  /** The scroller the lists stand in, as a list's mark finds it (`closest`). */
  readonly #scroller: string;

  /** `first`: the rows of its first screen. */
  constructor(scroller: string, first = FIRST_SCREEN_ROWS) {
    this.#scroller = scroller;
    this.shown = first;
  }

  /** A list of the scroller, at its place, with its whole length: the rows it draws. */
  list(place: number, length: () => number): ListRows {
    this.#lengths[place] = length;
    return new ListRows(this, place);
  }

  /** The rows the lists above `place` leave it. */
  roomAt(place: number): number {
    let left = this.shown;
    for (const [at, length] of Object.entries(this.#lengths)) {
      if (Number(at) < place) {
        left -= Math.min(left, length());
      }
    }
    return left;
  }

  /** The mark after a list's last row: in reach, the scroller draws more. */
  more = (mark: HTMLElement) => {
    const scroller = mark.closest<HTMLElement>(this.#scroller);
    const near = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          this.shown += MORE_ROWS;
          // Still in reach once those are drawn (a fast scroll): asked again.
          near.unobserve(mark);
          requestAnimationFrame(() => near.observe(mark));
        }
      },
      { root: scroller, rootMargin: `0px 0px ${AHEAD_PX}px 0px` }
    );
    near.observe(mark);
    return () => near.disconnect();
  };
}

/** One list of a scroller: what the scroller's one budget leaves it ({@link ScreenRows}). */
export class ListRows {
  readonly #screen: ScreenRows;
  readonly #place: number;

  constructor(screen: ScreenRows, place: number) {
    this.#screen = screen;
    this.#place = place;
  }

  /** Of the list's rows, those it draws now. */
  of<T>(rows: readonly T[]): readonly T[] {
    const room = this.#screen.roomAt(this.#place);
    return rows.length > room ? rows.slice(0, room) : rows;
  }

  /** Whether rows of the list are still to be drawn. */
  cut(rows: readonly unknown[]): boolean {
    return rows.length > this.#screen.roomAt(this.#place);
  }

  /**
   * How many of the list's rows are still to be drawn: their room stands
   * under the drawn ones (`rows-left`, design.css), so the list is as tall
   * from its first screen as it will be once whole.
   */
  left(rows: readonly unknown[]): number {
    return Math.max(0, rows.length - this.#screen.roomAt(this.#place));
  }

  /** The mark after the list's last row: in reach, the scroller draws more. */
  get more(): (mark: HTMLElement) => () => void {
    return this.#screen.more;
  }
}

const [screenOf, setScreenRows, hasScreenRows] = createContext<ScreenRows>();

export { setScreenRows };

/** A list draws its rows from its scroller's one budget ({@link ScreenRows}) where one is set; elsewhere, none. */
export const screenRows = (
  place: number,
  length: () => number
): ListRows | undefined =>
  hasScreenRows() ? screenOf().list(place, length) : undefined;

/**
 * Lists kept built where nobody sees them, as their parts read it: the
 * phone's kept sheet while it is closed, and the phone's board while a
 * conversation stands over it (SessionSurface).
 */
export interface KeptRail {
  /** The build its parts and lists are drawn by: the sheet's; none for the board. */
  readonly build?: IdleBuild;
  /** Nobody sees the lists: the sheet is closed, the board put away. */
  readonly held: boolean;
}

const [keptRail, setKeptRail, hasKeptRail] = createContext<KeptRail>();

export { setKeptRail };

/** The kept lists' hold, where one is set; none elsewhere (the wide rail, the board in front). */
export const railKept = (): KeptRail | undefined =>
  hasKeptRail() ? keptRail() : undefined;

/**
 * `read`, derived, held at its last value while the kept lists are unseen
 * (the sheet closed, the board put away), read again as they show;
 * elsewhere, derived as it is.
 *
 * A closed sheet's rail is still built, so every list in it was derived
 * again at each change of the board, and each row it touched re-rendered,
 * for a rail nobody sees: one live tick, the board re-adopted with one
 * session's times moved, took 37ms through its flush at 4x CPU in Chromium
 * with the rail kept and 20ms without it (sidebar-lab tick, one tab). Held,
 * the derivation reads only `held` while the lists are unseen, so nothing it
 * read before wakes it, and the rows it handed out are the ones the rail
 * holds. Nothing in them is drawn again until they show (the owner, on a
 * phone: what he is not looking at does no work): the open, or the board's
 * return, reads it once, in its own flush, while the sheet's content still
 * stands skipped, and takes in all that changed meanwhile: rows that came
 * or went are simply there or gone (motion/rows `skippedAt`).
 */
export function railHeld<T>(read: () => T): () => T {
  const kept = railKept();
  if (!kept) {
    const value = $derived.by(read);
    return () => value;
  }
  let last: { value: T } | null = null;
  const value = $derived.by(() => {
    if (last && kept.held) {
      return last.value;
    }
    last = { value: read() };
    return last.value;
  });
  return () => value;
}

/**
 * A time label of the kept lists (a row's age) by its row's key: its words
 * held while the lists are unseen, with no wake-up taken for them, and read
 * again, the time now, as they show (`railHeld`). Elsewhere, read as it is.
 */
export function railHeldText(): (key: string, read: () => string) => string {
  const kept = railKept();
  if (!kept) {
    return (_key, read) => read();
  }
  const said = new Map<string, string>();
  return (key, read) => {
    const was = said.get(key);
    if (kept.held && was !== undefined) {
      return was;
    }
    const now = read();
    said.set(key, now);
    return now;
  };
}
