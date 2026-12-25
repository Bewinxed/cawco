/**
 * A design graph frame's layout as `artifact_read` with `layout` says it to
 * an agent (hub presenters/artifacts.ts), and the labels its picture draws
 * (agent stage-host canvas guides.ts): what the read finds wrong, ranked
 * and numbered (core `findingsOf`): edges a clip cuts, paddings stacked
 * into one edge, boxes carrying what they never draw, text deep in padded
 * boxes, near-misses, spacing off the grid. Each line names its element
 * and its source, under the number its label carries on the picture. The
 * numbers in full are the read's `layout` (core layout-guides.ts).
 */
import {
  type Finding,
  type FindingKind,
  type Findings,
  findingsOf,
  type LayoutPlace,
  type LayoutRead,
  type NumberedFinding,
  type PaintRead,
  type SpacingRead,
} from "../layout-guides";

/** An element as a line names it: its selector, and its source where known. */
const placed = (one: LayoutPlace): string =>
  one.source ? `${one.el} (${one.source})` : one.el;

/** How many times the same rule stands, said after its line where more than once. */
const times = (count: number): string => (count > 1 ? `, ${count} times` : "");

const SIDE_NAMES = ["top", "right", "bottom", "left"] as const;

/** The gaps between neighbouring values, as "19" or "19, 4". */
const gapsOf = (values: readonly number[]): string =>
  values
    .slice(1)
    .map((one, at) => Math.round((one - (values[at] ?? one)) * 100) / 100)
    .join(", ");

/** How far a cut edge runs past its clip at most, px. */
const cutMost = (past: Record<(typeof SIDE_NAMES)[number], number>): number =>
  Math.max(...SIDE_NAMES.map((side) => past[side]));

/** A finding's number as its label and its line both lead with it. */
const numbered = (n: number): string => `[${n}]`;

/** Each kind's head in the words list. */
const KIND_HEADS: Record<FindingKind, string> = {
  clipped: "Edges a clip cuts",
  stacked: "Paddings stacked into one edge",
  inert: "Boxes carrying what they never draw",
  chain: "Text deep in padded boxes",
  starts: "Lines one under another starting on more than one edge",
  miss: "Near-misses",
  spacing: "Spacing off the grid",
};

/** A finding's numbers as its label on the picture says them, short enough to stand beside what it measures. */
function labelOf(one: Finding): string {
  switch (one.kind) {
    case "clipped":
      return `cut ${cutMost(one.of.past)}px`;
    case "stacked":
      return `${one.of.outer}+${one.of.inner}=${one.of.edge}`;
    case "inert":
      return `inert ${one.of.carries.filter((part) => part !== "padding").join("+")}`;
    case "chain":
      return `${one.of.chain.length} deep`;
    case "starts":
      return `${one.of.text.stacked.length} starts`;
    case "miss":
      return `${one.of.apart}px`;
    case "spacing":
      return `${one.of.px}px off`;
    default: {
      const never: never = one;
      return never;
    }
  }
}

/** A finding as its line in the words list says it, its elements named with their sources. */
function lineOf(one: Finding): string {
  switch (one.kind) {
    case "clipped": {
      const sides = SIDE_NAMES.filter((side) => one.of.past[side] > 0)
        .map((side) => `${side} ${one.of.past[side]}px`)
        .join(", ");
      return `${placed(one.of)}: its ${one.of.by.join(" and ")} cut by ${placed(one.of.clip)} (${sides} past)${one.of.padded ? `; the padding of ${placed(one.of.padded)} moves onto it` : ""}${times(one.count)}`;
    }
    case "stacked":
      return `${placed(one.of)} pads ${one.of.sides.join(", ")} ${one.of.outer}px and ${one.of.children > 1 ? `each of its ${one.of.children} children there, first` : "its child"} ${placed(one.of.child)}, ${one.of.inner}px more: one ${one.of.edge}px edge out of two${times(one.count)}`;
    case "inert":
      return `${placed(one.of)} carries ${one.of.carries.join(", ")} and draws nothing (no fill, edge, shadow or outline), holding nothing that needs it${times(one.count)}`;
    case "chain":
      return `${placed(one.of)}: ${one.of.chain.length} padded boxes between its text and its surface ${placed(one.of.surface)}: ${one.of.chain.map((link) => `${placed(link)} ${link.padding.join(" ")}`).join(" > ")}${times(one.count)}`;
    case "starts":
      return `${placed(one.of)} at ${one.of.box.x},${one.of.box.y}: starts ${one.of.text.stacked.join(", ")} (apart ${gapsOf(one.of.text.stacked)})${times(one.count)}`;
    case "miss":
      return `${one.of.kind}, ${one.of.apart}px apart (${one.of.within === "group" ? "in one group" : "across surfaces"}): ${one.of.a.at} ${placed(one.of.a)} against ${one.of.b.at} ${placed(one.of.b)}${times(one.count)}`;
    case "spacing":
      return `${one.of.kind === "gap" ? `gap ${one.of.side === "x" ? "across" : "down"}` : `padding-${one.of.side}`} ${one.of.px}px in ${placed(one.of)}${times(one.count)}`;
    default: {
      const never: never = one;
      return never;
    }
  }
}

/** One numbered finding's line. */
const findingLine = (one: NumberedFinding): string =>
  `${numbered(one.n)} ${lineOf(one)}`;

/** A finding's words as an earlier read said them: what `since` compares and names where it went. */
export interface FindingSaid {
  key: string;
  line: string;
}

/** What changed among the findings since an earlier read of the same frame: their keys and lines then. */
export interface FindingsSince {
  /** The earlier read's findings; null when no earlier read of this frame is held. */
  before: FindingSaid[] | null;
}

/** The findings of `read`, each as its key and its line: what a later read with `since` is compared against. */
export const findingsSaid = (read: LayoutRead): FindingSaid[] =>
  findingsOf(read).numbered.map((one) => ({
    key: one.key,
    line: lineOf(one),
  }));

/**
 * What paints or spaces each value, a line per token: the kinds of value it
 * gives, each with the first element it stands on and in how many places;
 * then each colour no token gives. A recipe's paddings are no token's.
 */
function tokenLines(read: LayoutRead): string[] {
  if (!read.paints) {
    return [];
  }
  const byToken = new Map<
    string,
    Map<string, { count: number; of: LayoutPlace }>
  >();
  for (const one of [...read.paints, ...read.spacing]) {
    // A spacing off the grid is a finding above, and one a recipe works out has no token.
    if ("px" in one && !one.token?.startsWith("--")) {
      continue;
    }
    const name =
      one.token ?? ("colour" in one ? `${one.colour}, no token` : "");
    const kinds = byToken.get(name) ?? new Map();
    byToken.set(name, kinds);
    const had = kinds.get(one.kind);
    if (had) {
      had.count += one.count;
    } else {
      kinds.set(one.kind, { count: one.count, of: one });
    }
  }
  if (byToken.size === 0) {
    return [];
  }
  return [
    "The token each value has, and the first place it stands:",
    ...[...byToken].map(
      ([name, kinds]) =>
        `- ${name}: ${[...kinds]
          .map(
            ([kind, { count, of }]) =>
              `${kind} in ${placed(of)}${count > 1 ? `, ${count} places` : ""}`
          )
          .join("; ")}`
    ),
  ];
}

/** The lines of every kind's findings, under their heads, with how many more stand past each list. */
function findingLines(found: Findings): string[] {
  const lines: string[] = [];
  for (const kind of Object.keys(KIND_HEADS) as FindingKind[]) {
    const ofKind = found.numbered.filter((one) => one.kind === kind);
    const more = found.more[kind] ?? 0;
    if (ofKind.length === 0) {
      continue;
    }
    lines.push(
      `${KIND_HEADS[kind]} (${ofKind.length + more}):`,
      ...ofKind.map(findingLine),
      ...(more > 0
        ? [`- ${more} more: response_format detailed lists every one.`]
        : [])
    );
  }
  return lines;
}

export const layoutWords = {
  /** A finding's label on the picture: its number, then its numbers. */
  label: (one: NumberedFinding): string => `${numbered(one.n)} ${labelOf(one)}`,
  /** A value's token as its label on the picture says it: a spacing's px before it, a colour with no token by itself. */
  token: (one: PaintRead | SpacingRead): string =>
    "px" in one ? `${one.px} ${one.token}` : (one.token ?? one.colour),
  /**
   * The read's lines: its head, then what is wrong, ranked and numbered as
   * its picture's labels are. With `since`, only the findings that came or
   * went since the earlier read of the same frame.
   */
  lines: (read: LayoutRead, since?: FindingsSince): string[] => {
    const found = findingsOf(read);
    const tokens = Object.keys(read.tokens).length;
    const head = [
      `Layout, as the alignment guides read it (drawing ${read.width}×${read.height} px). Its picture draws what is wrong, each labelled with its number below.`,
      tokens > 0
        ? `Spacing is matched against the page's ${tokens} spacing tokens; a control's padding worked out by its mark-h recipe is on the grid, and so is padding that gives back a text trim (mark-line).`
        : "The page declares no spacing tokens, so every written padding and gap is off the grid.",
    ];
    const leftOut = read.leftOut
      ? [
          `Left out past the read's caps: ${Object.entries(read.leftOut)
            .map(([what, count]) => `${count} ${what}`)
            .join(", ")}.`,
        ]
      : [];
    const tail = [
      "Every group's edges and baselines, each spacing and colour with its token, the tokens themselves and every finding past the lists: response_format detailed.",
    ];
    if (since?.before) {
      const now = new Set(found.numbered.map((one) => one.key));
      const was = new Set(since.before.map((one) => one.key));
      const came = found.numbered.filter((one) => !was.has(one.key));
      const went = since.before.filter((one) => !now.has(one.key));
      return [
        ...head,
        came.length === 0 && went.length === 0
          ? "Since the last read of this frame, no finding came or went."
          : `Since the last read of this frame, ${came.length} came and ${went.length} went:`,
        ...came.map((one) => `- came: ${findingLine(one)}`),
        ...went.map((one) => `- went: ${one.line}`),
        ...leftOut,
        ...tail,
      ];
    }
    const lines = findingLines(found);
    return [
      ...head,
      ...(since && !since.before
        ? ["No earlier read of this frame is held, so every finding is said."]
        : []),
      ...(lines.length > 0
        ? lines
        : [
            "Nothing is cut, stacked, inert or deep, lines one under another share their start, and no edge misses or spacing sits off the grid.",
          ]),
      ...tokenLines(read),
      ...leftOut,
      ...tail,
    ];
  },
};
