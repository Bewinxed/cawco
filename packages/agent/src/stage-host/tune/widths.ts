/**
 * What a class list gives its element at each width, worked out as the
 * browser does from what the project's own Tailwind prints: who wins each
 * property (importance, specificity, then the order Tailwind prints them
 * in), each value with the variables the list itself sets put in it.
 *
 * A write is for the widths it covers, and leaves every other as it was.
 * Its shape doesn't say whether it does: `bg-brand-700 bg-opacity-50`
 * written `bg-brand sm:bg-brand-700 bg-opacity-50` keeps the old class from
 * `sm` up, and Tailwind 3 prints it there after the opacity, which it sets
 * back to 1. So a form is offered (trace.ts `heldAt`) and a keep written
 * (write.ts) by what the whole list computes before and after.
 */

import { sameCondition } from "@cawco/core/css-compare";
import type { Flow } from "@cawco/core/flow";
import {
  compareSpecificity,
  type Specificity,
  specificityOf,
} from "@cawco/core/specificity";
import type { TuneCovers } from "@cawco/core/stage-tune";
import { givesLonghand, longhandsOf, valueOn } from "./shorthand";
import {
  classAs,
  ownVariablesIn,
  type Tailwind,
  type Written,
  writtenBy,
} from "./tailwind";

const MEDIA = /^@media\s+/iu;
/** A bound turned round, as a page's pipeline lowers `(width < 40rem)` (core `sameCondition`). */
const NOT_BOUND = /not all and \((min|max)-width:/giu;
const AND = /\s+and\s+/iu;
const BOUND = /^\((not-)?(min|max)-width:\s*(\d*\.?\d+)(px|r?em)\)$/iu;
/** The font size a media query's `em` and `rem` are of (Media Queries 4, "Relative lengths"). */
const EM_PX = 16;
const BANG = /\s*!\s*important\s*$/iu;
const VAR_NAME = /var\(\s*(--[\w-]+)/gu;
/** The element itself, in no state. */
const PLAIN = ":scope";

/** One side of a width condition. */
interface Bound {
  holds: (px: number) => boolean;
  px: number;
}

/** The bounds of a group rule that asks the page's width and nothing else; null for any other. */
function boundsOf(condition: string): Bound[] | null {
  if (!MEDIA.test(condition)) {
    return null;
  }
  const bounds = sameCondition(condition)
    .replace(MEDIA, "")
    .replace(NOT_BOUND, (_, side: string) => `(not-${side}-width:`)
    .split(AND)
    .map((one): Bound | null => {
      const [, not, side, size, unit] = one.trim().match(BOUND) ?? [];
      if (size === undefined) {
        return null;
      }
      const px = Number(size) * (unit === "px" ? 1 : EM_PX);
      const within = (at: number) =>
        side?.toLowerCase() === "min" ? at >= px : at <= px;
      return { px, holds: not ? (at) => !within(at) : within };
    });
  return bounds.every((one) => one !== null) ? bounds : null;
}

/** One declaration of a class of the list, and where it counts. */
interface Given {
  bounds: Bound[];
  by: string;
  important: boolean;
  property: string;
  /** The class's place in the sheet; null where Tailwind doesn't say. */
  rank: bigint | null;
  specificity: Specificity | null;
  /** What it needs besides a width: its selector's state, and its other group rules. */
  state: string;
  value: string;
}

function givenBy(
  { conditions, property, selector, value }: Written,
  by: string,
  rank: bigint | null
): Given[] {
  if (selector === null) {
    return [];
  }
  const on = classAs(selector, by, PLAIN);
  if (on === null) {
    return [];
  }
  const bounds: Bound[] = [];
  const states: string[] = [];
  for (const one of conditions) {
    const asked = boundsOf(one);
    if (asked) {
      bounds.push(...asked);
    } else if (!one.startsWith("@layer")) {
      states.push(one);
    }
  }
  return [
    {
      bounds,
      by,
      important: BANG.test(value),
      property,
      rank,
      specificity: specificityOf(on),
      state: [on, ...states].join("\0"),
      value: value.replace(BANG, "").trim(),
    },
  ];
}

/** Every class of `names` as the project's Tailwind prints it, ranked in one ask: ranks of two don't compare. */
export function givenByEach(
  tw: Tailwind,
  names: Iterable<string>
): ReadonlyMap<string, Given[]> {
  const all = [...new Set(names)];
  const ranks = new Map(tw.system.getClassOrder(all));
  return new Map(
    all.map((name) => [
      name,
      (writtenBy(tw, name) ?? []).flatMap((one) =>
        givenBy(one, name, ranks.get(name) ?? null)
      ),
    ])
  );
}

/** Whether `one` wins over `had`, declared before it by the same list. */
function winsOver(one: Given, had: Given): boolean {
  if (one.important !== had.important) {
    return one.important;
  }
  const more =
    one.specificity && had.specificity
      ? compareSpecificity(one.specificity, had.specificity)
      : 0;
  if (more !== 0) {
    return more > 0;
  }
  return one.by === had.by || (one.rank ?? 0n) >= (had.rank ?? 0n);
}

/** What one class list gives at one width and in one state: what is declared last of a property, as the browser counts it. */
class Standing {
  readonly #active: Given[];
  readonly #flow: Flow;
  readonly #won = new Map<string, Given | null>();

  constructor(active: Given[], flow: Flow) {
    this.#active = active;
    this.#flow = flow;
  }

  winner(property: string): Given | null {
    let won = this.#won.get(property);
    if (won === undefined) {
      won = this.#active.reduce<Given | null>(
        (had, one) =>
          givesLonghand(one.property, property, this.#flow) &&
          (had === null || winsOver(one, had))
            ? one
            : had,
        null
      );
      this.#won.set(property, won);
    }
    return won;
  }

  /** What `property` shows as text: what the winner's declaration gives it, the variables the list sets put in it, whichever name it is said by (a side of `p-6` is `py-6`'s); the declaration itself where that can't be read. Null where the list declares none. */
  text(property: string): string | null {
    const won = this.winner(property);
    if (!won) {
      return null;
    }
    const own = new Map<string, string>();
    const put = (value: string, seen: ReadonlySet<string>): string => {
      for (const [, name = ""] of value.matchAll(VAR_NAME)) {
        const set = seen.has(name) ? null : this.winner(name);
        if (set && !own.has(name)) {
          own.set(name, put(set.value, new Set([...seen, name])));
        }
      }
      return ownVariablesIn(value, own);
    };
    const value = put(won.value, new Set([property]));
    const given =
      valueOn(won.property, value, property, this.#flow) ??
      `${won.property}: ${value}`;
    return `${given}${won.important ? " !important" : ""}`;
  }

  /** The classes what `property` shows comes from: its winner, and what sets each variable it reads. */
  from(property: string, seen: ReadonlySet<string> = new Set()): string[] {
    const won = seen.has(property) ? null : this.winner(property);
    return won
      ? [
          won.by,
          ...[...won.value.matchAll(VAR_NAME)].flatMap(([, name = ""]) =>
            this.from(name, new Set([...seen, property]))
          ),
        ]
      : [];
  }
}

const inCovers = ({ from, to }: TuneCovers, px: number): boolean =>
  (from === null || px >= from) && (to === null || px < to);

/** The widths that tell a list's `edges` apart: each, and the ones beside it. */
const widthsRound = (edges: Iterable<number>): number[] =>
  [...new Set(edges)]
    .flatMap((px) => [px - 0.5, px, px + 0.5])
    .filter((px) => px > 0);

const standingAt = (
  given: readonly Given[],
  { flow, px, state }: { flow: Flow; px: number; state: string }
): Standing =>
  new Standing(
    given.filter(
      (one) =>
        (one.state === PLAIN || one.state === state) &&
        one.bounds.every(({ holds }) => holds(px))
    ),
    flow
  );

/** The properties, longhands and variables, a change of the classes that declare `moved` may move: those, and what reads one of the variables, however far. */
function reachedBy(
  all: readonly Given[],
  moved: readonly Given[],
  flow: Flow
): Set<string> {
  const out = new Set(
    moved.flatMap(({ property }) => longhandsOf(property, flow))
  );
  let left = [...all];
  for (;;) {
    const reads = left.filter(({ value }) =>
      [...value.matchAll(VAR_NAME)].some(([, name = ""]) => out.has(name))
    );
    if (reads.length === 0) {
      return out;
    }
    left = left.filter((one) => !reads.includes(one));
    for (const { property } of reads) {
      for (const one of longhandsOf(property, flow)) {
        out.add(one);
      }
    }
  }
}

/** A change of a class list, and the widths it is for: any of several, where one write makes several changes. */
export interface ListWrite {
  after: readonly string[];
  before: readonly string[];
  covers: readonly TuneCovers[];
  flow: Flow;
  /** Classes written to leave what they give as it stands, at the widths it is for too: those of the sides a removal keeps. */
  keeps?: readonly string[];
}

/**
 * Whether a write moves what the list gives at a width it isn't for, or
 * what the classes it `keeps` give at any: the class of the list, beside
 * those it writes and takes out, that has it do so, null in it where none
 * does; null where all of that stands as it was, the element at rest and in
 * each state its classes name.
 */
export function movedElsewhere(
  given: ReadonlyMap<string, Given[]>,
  { after, before, covers, flow, keeps = [] }: ListWrite
): { by: string | null } | null {
  const changed = new Set([
    ...after.filter((one) => !before.includes(one)),
    ...before.filter((one) => !after.includes(one)),
  ]);
  const declared = (list: Iterable<string>) =>
    [...new Set(list)].flatMap((one) => given.get(one) ?? []);
  const all = declared([...before, ...after]);
  const reached = reachedBy(all, declared(changed), flow);
  const counts = all.filter(({ property }) =>
    longhandsOf(property, flow).some((one) => reached.has(one))
  );
  const edges = new Set([
    ...counts.flatMap(({ bounds }) => bounds.map(({ px }) => px)),
    ...covers.flatMap(({ from, to }) => [from ?? 0, to ?? 0]),
  ]);
  const kept = new Set(
    declared(keeps).flatMap(({ property }) => longhandsOf(property, flow))
  );
  const shown = [...reached].filter((one) => !one.startsWith("--"));
  const asks = widthsRound(edges)
    .map((px) => ({
      px,
      held: covers.some((one) => inCovers(one, px))
        ? shown.filter((one) => kept.has(one))
        : shown,
    }))
    .filter(({ held }) => held.length > 0);
  const states = new Set([PLAIN, ...counts.map(({ state }) => state)]);
  const standing = (list: readonly string[], px: number, state: string) =>
    standingAt(
      counts.filter(({ by }) => list.includes(by)),
      { flow, px, state }
    );
  for (const { held, px } of asks) {
    for (const state of states) {
      const was = standing(before, px, state);
      const now = standing(after, px, state);
      const moved = held.find((one) => was.text(one) !== now.text(one));
      if (moved) {
        const by = [...was.from(moved), ...now.from(moved)].find(
          (one) => !changed.has(one)
        );
        return { by: by ?? null };
      }
    }
  }
  return null;
}

/**
 * What class `name` of `list` loses `longhands` to at every width it is
 * for, in its own state: the class that wins there; null where it shows at
 * one of them, or sets none of them.
 */
export function losesAt(
  given: ReadonlyMap<string, Given[]>,
  list: readonly string[],
  name: string,
  {
    covers,
    flow,
    longhands,
  }: Pick<ListWrite, "covers" | "flow"> & {
    longhands: readonly string[];
  }
): string | null {
  const all = [...new Set(list)].flatMap((one) => given.get(one) ?? []);
  const own = (given.get(name) ?? []).filter(({ property }) =>
    longhands.some((one) => givesLonghand(property, one, flow))
  );
  const widths = widthsRound([
    ...all.flatMap(({ bounds }) => bounds.map(({ px }) => px)),
    ...covers.flatMap(({ from, to }) => [from ?? 0, to ?? 0]),
  ]).filter((px) => covers.some((one) => inCovers(one, px)));
  let by: string | null = null;
  for (const { property, state } of own) {
    const mine = longhands.filter((one) => givesLonghand(property, one, flow));
    for (const px of widths) {
      const standing = standingAt(all, { flow, px, state });
      const over = mine
        .map((one) => standing.winner(one)?.by)
        .find((one) => one !== name);
      if (over === undefined) {
        return null;
      }
      by ??= over;
    }
  }
  return by;
}
