/**
 * Elements read as they would compute with declarations they don't have
 * (Tune plan v3 §3.2 d, 3.5a): set inline with `!important`, read, and put
 * back in the same task. Their transitions are held off while they stand
 * and while they go, and one already running computes nothing over them
 * meanwhile, so the values read are the ones they settle at, and putting
 * them back eases nothing in from the values tried.
 */

import { isA, styleOf } from "@cawco/core/realm";
import { shownOf } from "./tune-cascade-names";
import { inlineOf, laidOn, lay, letGo, writes } from "./tune-laid";

type Declaration = readonly [string, string];

/** A property of a colour's, which a length of the font never moves. */
const A_COLOR = /(?:^|-)color$/u;
/** The properties `currentcolor` may stand in. */
const OF_COLOR =
  /color|shadow|fill|stroke|background|border|outline|decoration|emphasis|rule/u;

/** A line's width, which shows by the line's style. */
const LINE_WIDTH = /-width$/u;

/**
 * Whether declarations of `names` set or taken off can move `prop`, a
 * longhand or a transition's property: itself, one it is a part of or that is a part of
 * it; what a type size or a colour is read for, or a line's style; every
 * property where a custom one is among them, or where `names` is null (a
 * class).
 */
export const movedBy = (
  names: ReadonlySet<string> | null,
  prop: string
): boolean => {
  if (names === null || prop === "all") {
    return true;
  }
  const both = (name: string, other: string) =>
    writes(name, other) || writes(other, name);
  return [...names].some(
    (name) =>
      name.startsWith("--") ||
      both(name, prop) ||
      (LINE_WIDTH.test(prop) &&
        both(name, prop.replace(LINE_WIDTH, "-style"))) ||
      (name === "color" && OF_COLOR.test(prop)) ||
      ((writes(name, "font-size") || writes(name, "line-height")) &&
        !A_COLOR.test(prop))
  );
};

/** Whether `el` eases in, or is easing now, a property that declarations of `names` move ({@link movedBy}). */
const eases = (el: Element, names: ReadonlySet<string> | null): boolean => {
  const { transitionDuration, transitionProperty } = styleOf(el);
  return (
    (transitionDuration.split(",").some((one) => Number.parseFloat(one) > 0) &&
      transitionProperty
        .split(",")
        .some((prop) => movedBy(names, prop.trim()))) ||
    el
      .getAnimations()
      .some(
        (one) =>
          isA(one, "CSSTransition") && movedBy(names, one.transitionProperty)
      )
  );
};

/** `declarations` over what is laid, the last set of a name the one that stands. */
const over = (
  before: ReadonlyMap<string, string> | undefined,
  declarations: readonly Declaration[]
): ReadonlyMap<string, string> => {
  const all = new Map(before);
  for (const [name, value] of declarations) {
    all.delete(name);
    all.set(name, value);
  }
  return all;
};

/**
 * `take`'s answer with each element's declarations set on it, every element
 * at once. `moves`: the names of every declaration set or taken off
 * meanwhile, where `take` changes more than `wanted` declares (null for a
 * class, which may move any). The transitions of an element that eases none
 * of what they move are left alone: held, each is two writes more and a
 * style asked for once the declarations are back, a restyle of all that
 * inherits from it.
 */
export function withInline<T>(
  wanted: ReadonlyMap<Element, readonly Declaration[]>,
  take: () => T,
  moves: ReadonlySet<string> | null = new Set(
    [...wanted.values()].flatMap((each) => each.map(([name]) => name))
  )
): T {
  const els = [...wanted.keys()].filter((el) => inlineOf(el));
  const eased = new Set(els.filter((el) => eases(el, moves)));
  // A transition already running goes on computing its own value over what is read, whatever the element's transition says now (Chromium let a row's colour, easing after its parent's drawing, read the drawn value with the drawing off): its effect is taken off for the read, and put back after.
  const running = [...eased].flatMap((el) =>
    el
      .getAnimations()
      .filter((one) => isA(one, "CSSTransition") && one.playState === "running")
  );
  const effects = running.map((one) => one.effect);
  for (const one of running) {
    one.effect = null;
  }
  /** What was laid on each before, and with its transitions held. */
  const tried = els.flatMap((el) => {
    const declarations = wanted.get(el) ?? [];
    if (declarations.length === 0 && !eased.has(el)) {
      return [];
    }
    const before = laidOn(el);
    const held = eased.has(el)
      ? over(before, [["transition", "none"]])
      : before;
    lay(el, over(held, declarations));
    return [{ before, el, held }];
  });
  const back = (el: Element, to: ReadonlyMap<string, string> | undefined) => {
    if (to) {
      lay(el, to);
    } else {
      letGo(el);
    }
  };
  try {
    return take();
  } finally {
    for (const { el, held } of tried) {
      back(el, held);
    }
    const [first] = eased;
    if (first) {
      // Their own values computed while nothing eases: the next style they compute starts from these.
      styleOf(first).getPropertyValue("opacity");
      for (const { before, el } of tried) {
        if (eased.has(el)) {
          back(el, before);
        }
      }
    }
    for (const [at, one] of running.entries()) {
      one.effect = effects[at] ?? null;
    }
  }
}

/** One longhand of an element to compute with a declaration on it, and those that stand beside it then. */
export interface Tried {
  beside?: [string, string][];
  declaration: Declaration;
  el: Element;
  longhand: string;
}

/** Whether what `a` sets and `b` doesn't moves what `b` reads: its longhand itself, or a size or a colour it is computed from (`1em`, `currentcolor`). */
const disturbs = (a: Tried, b: Tried): boolean => {
  const own = new Map([b.declaration, ...(b.beside ?? [])]);
  return [a.declaration, ...(a.beside ?? [])].some(
    ([name, value]) =>
      own.get(name) !== value && movedBy(new Set([name]), b.longhand)
  );
};

/** Whether two tries can stand at once: on elements of their own, or where neither's declarations move what the other reads. */
const apart = (a: Tried, b: Tried): boolean =>
  a.el !== b.el || !(disturbs(a, b) || disturbs(b, a));

/** `tries` in rounds, each those that can stand at once. */
export function roundsOf<T extends Tried>(tries: readonly T[]): T[][] {
  const rounds: T[][] = [];
  for (const one of tries) {
    const round = rounds.find((each) =>
      each.every((other) => apart(one, other))
    );
    if (round) {
      round.push(one);
    } else {
      rounds.push([one]);
    }
  }
  return rounds;
}

/** What each try of one round ({@link roundsOf}) computes for its longhand with its declaration on its element, in order: every one in one recalculation. */
export function computedTogether(round: readonly Tried[]): string[] {
  const wanted = new Map<Element, Declaration[]>();
  for (const one of round) {
    wanted.set(one.el, [
      ...(wanted.get(one.el) ?? []),
      one.declaration,
      ...(one.beside ?? []),
    ]);
  }
  return withInline(wanted, () =>
    round.map((one) => shownOf(styleOf(one.el), one.longhand))
  );
}

/** {@link computedTogether} for tries that may not stand at once: what each computes, in order, a round after another in this task. */
export function computedWith(tries: readonly Tried[]): string[] {
  const out = new Map<Tried, string>();
  for (const round of roundsOf(tries)) {
    const values = computedTogether(round);
    for (const [at, one] of round.entries()) {
      out.set(one, values[at] ?? "");
    }
  }
  return tries.map((one) => out.get(one) ?? "");
}
