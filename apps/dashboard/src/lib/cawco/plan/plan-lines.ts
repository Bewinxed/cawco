/**
 * The shape of a graph's lines, from what waits on what: pure sums, in CSS
 * px. Each row draws its own share of every line that passes it
 * ({@link sharesOf}, PlanLines), so a line moves with the rows it joins
 * whatever moves them. Each line has a lane of its own beside the marks. It leaves each task it waits on, turns a small corner
 * down into the lane, and turns out of it into the task that waits, with an
 * arrowhead: a line that goes down from a mark holds something up, one that
 * comes from above is waited for. The lanes stand close, the
 * outermost on the line the card's title starts on.
 */
import type { WaitLine } from "./plan-graph";

/** A line's weight: thinner than a letter's stem, so the names stay over it. */
const WEIGHT = 1.5;
/** That weight on whole device pixels, `ratio` of them to a CSS one. */
export const weightAt = (ratio: number): number =>
  Math.round(WEIGHT * ratio) / ratio;
/** A stroke's middle at `n` in a picture that stands at `from`, moved so its edges lie on whole device pixels, on which a browser starts the picture itself: one rule for the list's lines and the head's, or they part where they meet. */
export const crisp = (n: number, from: number, ratio: number): number => {
  const half = weightAt(ratio) / 2;
  const start = Math.round(from * ratio) / ratio;
  return Math.round((start + n - half) * ratio) / ratio - start + half;
};
/** From one lane to the next. */
const LANE = 5;
/** From a line's end to the name: the row's own padding, so the line ends on the edge its fill has. */
export const GAP = 8;
/** The nearest lane from the names: that, and room for its corner, its straight run and an arrowhead. */
const NEAREST = GAP + 9;
/** The gutter `lanes` take before a row's own inset, px: the outermost line stands on that inset, where the card's title and its field start; none without a line. Whole px, so a row's picture of the lines and the head's start the same part of a pixel in, wherever a browser rounds them to. */
export const gutterOf = (lanes: number): number =>
  lanes > 0 ? (lanes - 1) * LANE + NEAREST + Math.ceil(WEIGHT / 2) : 0;

/** The clear ground each side of a line that crosses over another. */
export const CLEAR = 1;
/** An arrowhead's reach back from its tip, and to each side. */
const HEAD = 3;
/** Between two lines that leave one mark, and from a line that comes in to the first that leaves. */
const APART = 7;
const IN_ABOVE = 5;
/** The most the lines that leave one mark spread over, so they stay beside it. */
const SPREAD = 14;
/** The corner a line turns in, across and down: across, it is done by the next lane, so it crosses that one straight and the crossing never looks like a turn. */
const CORNER = { across: LANE, down: 9 };
/** The straight run a line ends on, into its arrowhead. */
const STRAIGHT = 3.5;
/** A corner's handles, as a share of it: a quarter ellipse's. */
const ROUND = 0.5523;

/** The hues lines wear, by turn (theme.css `strand`). */
const STRANDS = [
  "stroke-strand-1",
  "stroke-strand-2",
  "stroke-strand-3",
  "stroke-strand-4",
];

/** The same at rest, quiet: a line answers what holds a task up, which is asked now and then, so it waits until it is. */
const STRANDS_QUIET = [
  "stroke-strand-1-quiet",
  "stroke-strand-2-quiet",
  "stroke-strand-3-quiet",
  "stroke-strand-4-quiet",
];

/** What a line of strand `strand` is drawn in: its colour in full while it is `lit` by a row pointed at, quiet while nothing is, and grey beside one that is. */
export function inkOf(strand: number, points: boolean, lit: boolean): string {
  if (!points) {
    return STRANDS_QUIET[strand];
  }
  return lit ? STRANDS[strand] : "stroke-nest";
}

/** The strand each line takes: the one it `wore`, else the one fewest beside it wear. */
export function strandsOf(
  lines: readonly WaitLine[],
  wore: ReadonlyMap<string, number>
): Map<string, number> {
  const strands = new Map<string, number>();
  for (const { of } of lines) {
    const held = wore.get(of);
    if (held !== undefined) {
      strands.set(of, held);
    }
  }
  for (const { of } of lines) {
    if (!strands.has(of)) {
      const worn = [...strands.values()];
      const uses = STRANDS.map(
        (_, n) => worn.filter((one) => one === n).length
      );
      strands.set(of, uses.indexOf(Math.min(...uses)));
    }
  }
  return strands;
}

/** Where one end of a line stands from its mark's middle, up or down. */
interface Ports {
  into: number;
  out: Map<string, number>;
}

/** Each line's ends at the marks: one that comes in stands over those that leave, and of those the outermost lane's is on top, so none cross there. */
export function portsOf(lines: readonly WaitLine[]): Map<string, Ports> {
  const ending = new Set(lines.map((line) => line.of));
  const leaving = new Map<string, typeof lines>();
  for (const line of lines) {
    for (const id of line.from) {
      leaving.set(
        id,
        [...(leaving.get(id) ?? []), line].sort((a, b) => b.lane - a.lane)
      );
    }
  }
  return new Map(
    lines.map((line) => [
      line.of,
      {
        into: leaving.has(line.of) ? -IN_ABOVE : 0,
        out: new Map(
          line.from.map((id) => {
            const all = leaving.get(id) ?? [];
            const n = all.indexOf(line);
            const under = ending.has(id);
            const apart = Math.min(
              APART,
              (under ? SPREAD / 3 : SPREAD) / Math.max(1, all.length - 1)
            );
            return [
              id,
              under ? IN_ABOVE + n * apart : (n - (all.length - 1) / 2) * apart,
            ];
          })
        ),
      },
    ])
  );
}

/** How far a line's lane runs from the marks' cell. */
export const laneAt = (lane: number): number => NEAREST + lane * LANE;

const px = (n: number): string => String(Math.round(n * 1000) / 1000);

/** A line where it stands: its lane, and the task it ends in. */
interface Course {
  end: number;
  /** The marks' cells' start edge. */
  marks: number;
  x: number;
}

/** The dot a line starts from, solid in the line's own stroke, so where one starts and where one ends are never taken for each other. */
const dotAt = (x: number, y: number): string =>
  [1, 2]
    .map(
      (r) =>
        `M${px(x - r)} ${px(y)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`
    )
    .join("");
/** Its middle, before the line's own start. */
const DOT_IN = 2;

/** Out of a mark at `y` and round the corner down into the lane; and where it meets it. */
function leave({ end, marks, x }: Course, y: number): { d: string; y: number } {
  const from = marks - GAP;
  const across = Math.min(CORNER.across, from - DOT_IN - x);
  const down = Math.max(0, Math.min(CORNER.down, (end - y) / 2));
  return {
    d: `${dotAt(from - DOT_IN, y)}M${px(from - DOT_IN)} ${px(y)}H${px(x + across)}C${px(x + across * (1 - ROUND))} ${px(y)} ${px(x)} ${px(y + down * (1 - ROUND))} ${px(x)} ${px(y + down)}`,
    y: y + down,
  };
}

/** From the lane at `y`, down it and round the corner into the task that waits. */
function arrive({ end, marks, x }: Course, y: number): string {
  const tip = marks - GAP;
  const across = Math.min(CORNER.across, tip - STRAIGHT - x);
  const down = Math.max(0, Math.min(CORNER.down, end - y));
  return `V${px(end - down)}C${px(x)} ${px(end - down * (1 - ROUND))} ${px(x + across * (1 - ROUND))} ${px(end)} ${px(x + across)} ${px(end)}H${px(tip)}M${px(tip - HEAD)} ${px(end - HEAD)}L${px(tip)} ${px(end)}L${px(tip - HEAD)} ${px(end + HEAD)}`;
}

/** One start alone, down to where the line it joins begins (`to`), or into its end. */
export function joinOf(
  course: Course,
  start: number,
  to: number | null
): string {
  const out = leave(course, start);
  return `${out.d}${to === null ? arrive(course, out.y) : `V${px(Math.max(out.y, to))}`}`;
}

/** A row's share of one line: what of it is drawn beside that row. */
export interface LineShare {
  /** The lane comes in from the rows above, on the way of this start; null where the line starts here. */
  above: string | null;
  /** The lane goes on to the rows below, on the way of this start; null where the line ends here. */
  below: string | null;
  /** The line starts at this row, or joins here. */
  joins: boolean;
  lane: number;
  /** The task that waits, whose line it is. */
  of: string;
}

/** Each row's shares of `lines`, `rows` in the order they stand: the outer lanes last, whose curves cross over the others. */
export function sharesOf(
  rows: readonly string[],
  lines: readonly WaitLine[]
): Map<string, LineShare[]> {
  const shares = new Map<string, LineShare[]>(rows.map((row) => [row, []]));
  for (const { from, lane, of } of lines.toSorted((a, b) => a.lane - b.lane)) {
    let way: string | null = null;
    for (const row of rows) {
      if (row === of) {
        shares
          .get(row)
          ?.push({ above: way, below: null, joins: false, lane, of });
        break;
      }
      const joins = from.includes(row);
      const above = way;
      way = joins ? row : way;
      if (way !== null) {
        shares.get(row)?.push({ above, below: way, joins, lane, of });
      }
    }
  }
  return shares;
}

/** Whether the stretch of line `of` on the way of its start `way` leads into the row pointed at, or out of it: a start's way runs down over every later one's. */
export const onWay = (
  line: WaitLine,
  rows: readonly string[],
  way: string,
  on: string | null
): boolean =>
  line.of === on ||
  (on !== null &&
    line.from.includes(on) &&
    rows.indexOf(on) <= rows.indexOf(way));

/** How far over a row's mark its own curves reach, px: from there up its lanes are straight. */
export const REACH = 14;

/** A line's curves at one row, from {@link REACH} over its mark, whose cell starts at 0: the way out of the mark into the lane, and the way out of the lane into it. */
export const joinAt = (x: number, at: number): { d: string; y: number } =>
  leave({ end: Number.POSITIVE_INFINITY, marks: 0, x }, REACH + at);
export const endAt = (x: number, at: number): string =>
  `M${px(x)} 0${arrive({ end: REACH + at, marks: 0, x }, 0)}`;
/** The clear ground a curve at `at` keeps over the lanes it crosses; null where it crosses none. */
export const clearAt = (x: number, lane: number, at: number): string | null =>
  lane > 0
    ? `M${px(x + LANE / 2)} ${px(REACH + at)}H${px(-laneAt(0) + LANE / 2)}`
    : null;
