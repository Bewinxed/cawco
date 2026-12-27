/**
 * The shape of a graph's lines (PlanLines), from where its rows stand and
 * what waits on what: pure sums, in CSS px. Each line has a lane of its own
 * beside the marks. It leaves each task it waits on, turns a small corner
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
/** A stroke's middle at `n` in a box that stands at `from`, moved so its edges lie on whole device pixels: one rule for the list's lines and the head's, or they part where they meet. */
export const crisp = (n: number, from: number, ratio: number): number => {
  const half = weightAt(ratio) / 2;
  return Math.round((from + n - half) * ratio) / ratio - from + half;
};
/** From one lane to the next. */
const LANE = 5;
/** From a line's end to the name: the row's own padding, so the line ends on the edge its fill has. */
export const GAP = 8;
/** The nearest lane from the names: that, and room for its corner, its straight run and an arrowhead. */
const NEAREST = GAP + 9;
/** The gutter `lanes` take before a row's own inset: the outermost line stands on that inset, where the card's title and its field start; none without a line. */
export const gutterOf = (lanes: number): string =>
  lanes > 0 ? `${(lanes - 1) * LANE + NEAREST + WEIGHT / 2}px` : "0px";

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

/** A line as it is placed: how far out it runs, where it ends at its mark, and each start with how much of it shows. */
export interface Placed {
  into: number;
  lane: number;
  starts: Map<string, { at: number; shown: number }>;
  strand: number;
}

/** `lines` as they stand at rest, each in the strand it wears. */
export function placed(
  lines: readonly WaitLine[],
  strands: ReadonlyMap<string, number>
): Map<string, Placed> {
  const ports = portsOf(lines);
  return new Map(
    lines.map((line) => {
      const { into = 0, out } = ports.get(line.of) ?? { out: null };
      return [
        line.of,
        {
          into,
          lane: laneAt(line.lane),
          starts: new Map(
            line.from.map((id) => [id, { at: out?.get(id) ?? 0, shown: 1 }])
          ),
          strand: strands.get(line.of) ?? 0,
        },
      ];
    })
  );
}

const mix = (a: number, b: number, share: number): number =>
  a + (b - a) * share;
/** Every key of either, once. */
const eitherOf = <T>(a?: Map<string, T>, b?: Map<string, T>): string[] => [
  ...new Set([...(a?.keys() ?? []), ...(b?.keys() ?? [])]),
];

/** The lines `share` of the way from `before` to `after`: one in both glides, one in either alone stands where it is and shows by that much. */
export function between(
  before: Map<string, Placed>,
  after: Map<string, Placed>,
  share: number
): Map<string, Placed> {
  if (share >= 1) {
    return after;
  }
  const at = new Map<string, Placed>();
  for (const of of eitherOf(before, after)) {
    const old = before.get(of);
    const next = after.get(of);
    const to = next ?? old;
    if (!to) {
      continue;
    }
    const from = old ?? to;
    const starts: Placed["starts"] = new Map();
    for (const id of eitherOf(old?.starts, next?.starts)) {
      const a = old?.starts.get(id);
      const b = next?.starts.get(id);
      starts.set(id, {
        at: mix(a?.at ?? b?.at ?? 0, b?.at ?? a?.at ?? 0, share),
        shown: mix(a?.shown ?? 0, b?.shown ?? 0, share),
      });
    }
    at.set(of, {
      into: mix(from.into, to.into, share),
      lane: mix(from.lane, to.lane, share),
      starts,
      strand: to.strand,
    });
  }
  return at;
}

const px = (n: number): string => String(Math.round(n * 1000) / 1000);

/** One line where it stands now: its lane, the task it ends in and each it starts at, from the top. */
export interface Course {
  end: number;
  /** The marks' cells' start edge. */
  marks: number;
  starts: number[];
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

/** The whole line as one path, no stretch of it drawn twice. */
export function pathOf(course: Course): string {
  const [first, ...rest] = course.starts;
  const out = leave(course, first);
  return `${out.d}${arrive(course, out.y)}${rest.map((y) => leave(course, y).d).join("")}`;
}

/** One stretch of a line: out of a start and round into the lane (`out`), or the lane on from there to the next start's join, the last into its end. */
export interface Stretch {
  d: string;
  /** The first start whose way it is on: a start's way runs over its own `out` and every lane stretch from there on. */
  from: string;
  part: "lane" | "out";
}

/** The line as its stretches, none over another: the starts' own first, the lane's over them. */
export function stretchesOf(
  course: Course,
  starts: readonly { key: string; y: number }[]
): Stretch[] {
  const outs = starts.map(({ key, y }) => ({ key, ...leave(course, y) }));
  return [
    ...outs.map(({ d, key }) => ({ d, from: key, part: "out" as const })),
    ...outs.map(({ key, y }, n) => {
      const next = outs.at(n + 1);
      return {
        d: `M${px(course.x)} ${px(y)}${next ? `V${px(Math.max(y, next.y))}` : arrive(course, y)}`,
        from: key,
        part: "lane" as const,
      };
    }),
  ];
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
