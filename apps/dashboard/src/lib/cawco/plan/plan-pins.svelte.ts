/**
 * The tasks the plan's card pins under its title (PlanPins): those scrolled
 * away that a task further down waits on, whose lines run on past, and last
 * the one whose rows come next in the list, so what stands under a name is
 * always its own. The
 * graph says which (PlanGraph), the card draws them over its list
 * (PlanPane), so what a task waits on is named wherever the list stands
 * and no row of it moves.
 */
import { createContext } from "svelte";
import type { PlanTask } from "./plan-line";

/** One line that starts at a pinned task: its lane, the strand it wears, where it leaves the mark, and whether it keeps its colour. */
interface PinnedLine {
  at: number;
  lane: number;
  lit: boolean;
  of: string;
  strand: number;
}
export interface Pin {
  /** The rows under the pinned names are this task's. */
  heads: boolean;
  lines: PinnedLine[];
  task: PlanTask;
}

/** A pinned task's row, in px: a line of small words and its air (PlanPins `h-5`). */
export const PIN_ROW = 20;
/** How far under the card's top they start, in px: where the first row's words start at the list's top (PlanPins `top-14`). */
export const PIN_TOP = 56;
/** How far under them the list fades in, in px: their lines run over it, whole into the list's own. */
export const PIN_FADE = 16;

/** Where a task's title stands in the list, in px from its top. */
export interface TitlePlace {
  /** Where the last of its rows ends. */
  end: number;
  id: string;
  /** Where the name in it ends: how many of its to-dos are done can stand on a line under it. */
  named: number;
  /** Where the title itself ends. */
  to: number;
  /** What it waits on, by id. */
  waits: string[];
  /** Where its words start. */
  words: number;
}

/**
 * Whose names stand under the card's title with the list scrolled by `from`:
 * each task scrolled away that one still to come waits on, whose line runs
 * down past here; and last the task the rows in view belong to (`heads`), or
 * they would read as the last name's, or no one's. A title is gone once its
 * words have reached the names' foot, so its name takes over where it stood;
 * at the list's top every title stands.
 */
export function namesAt(
  titles: readonly TitlePlace[],
  from: number
): { heads: string | null; names: string[] } {
  const foot = (pins: number) => from + PIN_TOP + pins * PIN_ROW;
  const gone = (one: TitlePlace, pins: number) =>
    from > 0 && one.words < foot(pins);
  /** Rows of it still come out under `pins` names. */
  const goesOn = (one: TitlePlace, pins: number) =>
    one.end > one.to && one.end > foot(pins);
  const wanted = new Set(
    titles.flatMap((one) => (gone(one, 0) ? [] : one.waits))
  );
  const names: string[] = [];
  let last: TitlePlace | null = null;
  for (const one of titles) {
    // The title before it keeps a name's room while its rows go on.
    const kept = last && !names.includes(last.id) && goesOn(last, names.length);
    if (!gone(one, names.length + (kept ? 1 : 0))) {
      break;
    }
    if (wanted.has(one.id)) {
      names.push(one.id);
    }
    last = one;
  }
  const heads = last && goesOn(last, names.length) ? last.id : null;
  if (heads && !names.includes(heads)) {
    names.push(heads);
  }
  return { heads, names };
}

/** A task's name held under the pinned ones by the browser alone (PlanStandIns). */
export interface StandIn {
  /** Where its window starts in the list, px: past its title's name, which uncovers it as it goes under. */
  from: number;
  id: string;
  /** How long that window is, px: down to the last of its rows, or of what waits on it. */
  long: number;
}

/** How far under the pinned names a stand-in stands, px: clear of the strongest of the fade there. */
const LOWERED = 12;
/** The room over the first pinned name that is still under the head's fade, px: a stand-in is gone before it comes out there. */
const OVER = 12;

/** Each task that will be pinned once it is scrolled away, with where. Its window starts no sooner than a stand-in ends that stands while the title does: at rest none shows. */
export const standInsOf = (titles: readonly TitlePlace[]): StandIn[] =>
  titles.flatMap(({ end, id, named, words }) => {
    const from = Math.max(named, words + PIN_ROW + LOWERED);
    const last = Math.max(
      end,
      ...titles.flatMap((one) => (one.waits.includes(id) ? [one.words] : []))
    );
    const long = last - from - OVER;
    return long > 0 ? [{ from, id, long }] : [];
  });

/**
 * How far under the card's top each of `titles` stands in for its name, px:
 * a pinned one (`names`) where it is pinned, and each other one under those,
 * one still to come after as many as will be pinned before it.
 */
export function placesOf(
  titles: readonly TitlePlace[],
  names: readonly string[]
): Map<string, number> {
  const foot = (pins: number) => PIN_TOP + pins * PIN_ROW;
  const last = titles.findLastIndex((one) => names.includes(one.id));
  let next = names.length;
  return new Map(
    titles.map(({ id }, at) => {
      const pinned = names.indexOf(id);
      if (pinned >= 0) {
        return [id, foot(pinned)];
      }
      const place = foot(at < last ? names.length : next) + LOWERED;
      next += at > last && titles.some((one) => one.waits.includes(id)) ? 1 : 0;
      return [id, place];
    })
  );
}

export class PlanPinned {
  /** The gutter its lines take, px, as the list's rows have it. */
  gutter = $state(0);
  pins = $state.raw<Pin[]>([]);
  /** Where the names' edge stands: the list's own left in the window, and the edge in it (PlanGraph). */
  rail = $state.raw({ left: 0, names: 0 });
  /** A task with a line is pointed at: the lines that aren't its step back. */
  points = $state(false);
}

export const [getPlanPinned, setPlanPinned] = createContext<PlanPinned>();
