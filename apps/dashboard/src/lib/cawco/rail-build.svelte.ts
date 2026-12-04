/**
 * The phone's sidebar, kept in its sheet: built before its first open (Shell
 * `railBuild`), the stage each of its parts opens at and the build its lists
 * take their rows from, and what it reads held while the sheet is closed
 * (`railHeld`), handed down the rail as context.
 */
import { createContext } from "svelte";
import type { IdleBuild } from "#lib/platform/idle-build.svelte.js";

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
 * The rows each of the wide rail's lists draws in the first paint: more than
 * its tallest screen shows (a 1,440 px rail of 28 px compact rows holds 51),
 * so every row in view stands from the first paint. Drawn whole, a fleet's
 * 200 rows of Recent and Projects were 1.9 MB of the server's HTML, every
 * one built again as the page hydrated.
 */
const FIRST_SCREEN_ROWS = 56;

/** Rows a list adds as the reader nears its last: a screen of them. */
const DESK_MORE = 48;

/**
 * How far below the rail's bottom edge the list's last row asks for more,
 * px: past what the first screen of rows reaches on a load at the top, so a
 * load builds none, and ahead of a scroll by a third of a screen.
 */
const DESK_AHEAD = "0px 0px 480px 0px";

/**
 * One of the wide rail's lists: its first screen of rows from the first
 * paint, and a screen more each time the rail is scrolled to near its
 * last row (`more`, on a mark after it), so rows nobody scrolled to are
 * never built, and each is there before it scrolls into view. The list's height grows below the rail's bottom edge, where
 * nothing moves that anyone sees.
 */
export class DeskRows {
  shown = $state(FIRST_SCREEN_ROWS);

  /** Of the list's rows, those it draws now. */
  of<T>(rows: readonly T[]): readonly T[] {
    return rows.length > this.shown ? rows.slice(0, this.shown) : rows;
  }

  /** The mark after the list's last row: in reach, the list draws more. */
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
      { root: scroller, rootMargin: DESK_AHEAD }
    );
    near.observe(mark);
    return () => near.disconnect();
  };
}

const [deskRail, setDeskRail, hasDeskRail] = createContext<true>();

export { setDeskRail };

/** A list of the wide rail draws its rows a screen at a time ({@link DeskRows}); elsewhere, none. */
export const deskRows = (): DeskRows | undefined =>
  hasDeskRail() && deskRail() ? new DeskRows() : undefined;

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
