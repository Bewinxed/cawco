/**
 * The phone's sidebar, kept in its sheet: built before its first open (Shell
 * `railBuild`), the stage each of its parts opens at and the build its lists
 * take their rows from, and what it reads held while the sheet is closed
 * (`railHeld`), handed down the rail as context.
 */
import { createContext } from "svelte";
import { frameSize } from "#lib/platform/frame-observer.js";
import type { IdleBuild } from "#lib/platform/idle-build.svelte.js";
import { keepPrefs, RAIL_ROWS_PREF } from "#lib/platform/prefs.js";

/**
 * Each part's stage, in the order the sheet stands them: its header with
 * the first slice, then Search, Files and Fleet, Recent's rows, the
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
 * The rows the wide rail draws in its first paint, across all its lists,
 * when this browser has not kept its rail's height yet: more than a tall
 * screen shows (a 1,440 px rail of 28 px compact rows holds 51), so every
 * row in view stands from the first paint. Drawn whole, a fleet's 200 rows
 * of Recent and Projects were 1.9 MB of the server's HTML, every one built
 * again as the page hydrated.
 */
const FIRST_SCREEN_ROWS = 56;

/** Rows a list adds as the reader nears its last: a screen of them. */
const DESK_MORE = 48;

/**
 * How far below the rail's bottom edge the list's last row asks for more,
 * px: ahead of a scroll by a third of a screen. The first screen reaches
 * past it, so a load builds none.
 */
const DESK_AHEAD_PX = 480;

/** The shortest row the rail draws, px (`--spacing-row-compact`). */
const ROW_PX = 28;

/** The rows a rail this tall draws first: its height and the reach ahead, in its shortest rows, and one more. */
const rowsFor = (height: number): number =>
  Math.ceil((height + DESK_AHEAD_PX) / ROW_PX) + 1;

/**
 * The wide rail's rows, one budget for all its lists (`RAIL_STAGE` order):
 * its first screen of rows from the first paint, filled from the top (each
 * list draws what the lists above it leave), and a screen more each time the
 * rail is scrolled to near a list's last row (`more`, on a mark after it),
 * so rows nobody scrolled to are never built, and each is there before it
 * scrolls into view. The first screen is sized by the rail's height as this
 * browser last measured it (`RAIL_ROWS_PREF`), read by the server, so a
 * short window draws no rows past its reach. The lists grow below the rail's
 * bottom edge, where nothing moves that anyone sees.
 */
export class DeskScreen {
  shown: number = $state(FIRST_SCREEN_ROWS);
  /** Each list's whole length, by its place in the rail. */
  readonly #lengths: Record<number, () => number> = $state({});
  /** The rows the rail's height took, as last kept. */
  #kept: number;

  constructor(first: number | null) {
    this.#kept = first ?? 0;
    this.shown = first ?? FIRST_SCREEN_ROWS;
  }

  /** A list of the rail, at its place, with its whole length: the rows it draws. */
  list(place: number, length: () => number): DeskRows {
    this.#lengths[place] = length;
    return new DeskRows(this, place);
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

  /** The mark after a list's last row: in reach, the rail draws more. */
  more = (mark: HTMLElement) => {
    const scroller = mark.closest<HTMLElement>('[data-sidebar="content"]');
    const near = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          this.shown += DESK_MORE;
          // Still in reach once those are drawn (a fast scroll): asked again.
          near.unobserve(mark);
          requestAnimationFrame(() => near.observe(mark));
        }
      },
      { root: scroller, rootMargin: `0px 0px ${DESK_AHEAD_PX}px 0px` }
    );
    near.observe(mark);
    return () => near.disconnect();
  };

  /**
   * On the rail's scroller: its height, kept for the next server render
   * as the rows it holds, written only when that count changes.
   */
  measure = frameSize<HTMLElement, number>(
    (node) => node.clientHeight,
    (height) => {
      const rows = rowsFor(height);
      if (height > 0 && rows !== this.#kept) {
        this.#kept = rows;
        keepPrefs({ [RAIL_ROWS_PREF]: String(rows) });
      }
    }
  );
}

/** One list of the wide rail: what the rail's one budget leaves it ({@link DeskScreen}). */
export class DeskRows {
  readonly #screen: DeskScreen;
  readonly #place: number;

  constructor(screen: DeskScreen, place: number) {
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

  /** The mark after the list's last row: in reach, the rail draws more. */
  get more(): (mark: HTMLElement) => () => void {
    return this.#screen.more;
  }
}

const [deskRail, setDeskRail, hasDeskRail] = createContext<DeskScreen>();

export { setDeskRail };

/** A list of the wide rail draws its rows from the rail's one budget ({@link DeskScreen}); elsewhere, none. */
export const deskRows = (
  place: number,
  length: () => number
): DeskRows | undefined =>
  hasDeskRail() ? deskRail().list(place, length) : undefined;

/** The kept sheet's rail, as its parts read it. */
export interface KeptRail {
  /** The build its parts and lists are drawn by. */
  readonly build: IdleBuild;
  /** Counts the rail's refreshes while closed (Sidebar): each reads what is held again. */
  readonly fresh: number;
  /** The sheet is closed: nobody sees the rail. */
  readonly held: boolean;
}

const [keptRail, setKeptRail, hasKeptRail] = createContext<KeptRail>();

export { setKeptRail };

/** The kept sheet's rail, where it is; none elsewhere (the wide rail, the home page's Recent). */
export const railKept = (): KeptRail | undefined =>
  hasKeptRail() ? keptRail() : undefined;

/**
 * `read`, derived, held at its last value while the kept sheet is closed,
 * read again at each refresh the rail asks for while closed (`fresh`) and
 * as it opens; elsewhere, derived as it is.
 *
 * A closed sheet's rail is still built, so every list in it was derived
 * again at each change of the board, and each row it touched re-rendered,
 * for a rail nobody sees: one live tick, the board re-adopted with one
 * session's times moved, took 37ms through its flush at 4x CPU in Chromium
 * with the rail kept and 20ms without it (sidebar-lab tick, one tab). Held,
 * the derivation reads only `held` and `fresh` while the sheet is closed, so
 * nothing it read before wakes it, and the rows it handed out are the ones
 * the rail holds. Held from one open to the next, the open took in all
 * that changed between, in the tap: a later open after 20s closed came
 * 622-872ms after the tap at 29 tabs in WebKit, against 250ms 2.5s after
 * (sidebar-lab sheet); so the rail reads it again while closed, in idle
 * time once something it is read from has changed, at most a second
 * apart (Sidebar `refreshHeld`), and an open takes in a second's changes
 * at most. The open reads it once, in the tap's flush, while the sheet's
 * content still stands skipped: rows that came or went meanwhile are simply
 * there or gone (motion/rows `skippedAt`), as they were when each change
 * reached a closed rail.
 */
export function railHeld<T>(read: () => T): () => T {
  const kept = railKept();
  if (!kept) {
    const value = $derived.by(read);
    return () => value;
  }
  let last: { value: T; fresh: number } | null = null;
  const value = $derived.by(() => {
    if (last && kept.held && last.fresh === kept.fresh) {
      return last.value;
    }
    last = { value: read(), fresh: kept.fresh };
    return last.value;
  });
  return () => value;
}
