/**
 * Elements read as they would compute with declarations they don't have
 * (Tune plan v3 §3.2 d, 3.5a): set inline with `!important`, read, and put
 * back in the same task. Their transitions are held off while they stand
 * and while they go, and one already running computes nothing over them
 * meanwhile, so the values read are the ones they settle at, and putting
 * them back eases nothing in from the values tried.
 */

import { isA, styleOf } from "@cawco/core/realm";
import { FLOWS, logicalNamesOf, shorthandsOf } from "./tune-cascade-names";

type Declaration = readonly [string, string];

/** What an element's style said of a name before it was tried. */
type Was = readonly [name: string, value: string, priority: string];

/** An element's inline style, where it has one. */
const inlineOf = (el: Element): CSSStyleDeclaration | undefined =>
  (el as HTMLElement).style as CSSStyleDeclaration | undefined;

const putBack = (
  style: CSSStyleDeclaration,
  [name, was, priority]: Was
): void => {
  if (was === "") {
    style.removeProperty(name);
  } else {
    style.setProperty(name, was, priority);
  }
};

/** A property of a colour's, which a length of the font never moves. */
const A_COLOR = /(?:^|-)color$/u;
/** The properties `currentcolor` may stand in. */
const OF_COLOR =
  /color|shadow|fill|stroke|background|border|outline|decoration|emphasis|rule/u;

/**
 * Whether declarations of `names` set or taken off can move `prop`, a
 * longhand or a transition's property: itself, one it is a part of or that is a part of
 * it; what a type size or a colour is read for; every property where a
 * custom one is among them, or where `names` is null (a class).
 */
export const movedBy = (
  names: ReadonlySet<string> | null,
  prop: string
): boolean => {
  if (names === null || prop === "all") {
    return true;
  }
  return [...names].some(
    (name) =>
      name.startsWith("--") ||
      setsLonghand(name, prop) ||
      setsLonghand(prop, name) ||
      (name === "color" && OF_COLOR.test(prop)) ||
      ((name === "font-size" || name === "line-height") && !A_COLOR.test(prop))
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
  const eased = els.filter((el) => eases(el, moves));
  const set = (el: Element, name: string, value: string): Was => {
    const style = inlineOf(el) as CSSStyleDeclaration;
    const was: Was = [
      name,
      style.getPropertyValue(name),
      style.getPropertyPriority(name),
    ];
    style.setProperty(name, value, "important");
    return was;
  };
  // A transition already running goes on computing its own value over what is read, whatever the element's transition says now (Chromium let a row's colour, easing after its parent's drawing, read the drawn value with the drawing off): its effect is taken off for the read, and put back after.
  const running = eased.flatMap((el) =>
    el
      .getAnimations()
      .filter((one) => isA(one, "CSSTransition") && one.playState === "running")
  );
  const effects = running.map((one) => one.effect);
  for (const one of running) {
    one.effect = null;
  }
  const still = eased.map((el) => [el, set(el, "transition", "none")] as const);
  const tried = els.map(
    (el) =>
      [
        el,
        (wanted.get(el) ?? []).map(([name, value]) => set(el, name, value)),
      ] as const
  );
  try {
    return take();
  } finally {
    for (const [el, was] of tried) {
      // The last set first: a name set twice goes back to what stood before either.
      for (const one of [...was].reverse()) {
        putBack(inlineOf(el) as CSSStyleDeclaration, one);
      }
    }
    const [first] = eased;
    if (first) {
      // Their own values computed while nothing eases: the next style they compute starts from these.
      styleOf(first).getPropertyValue("opacity");
      for (const [el, was] of still) {
        putBack(inlineOf(el) as CSSStyleDeclaration, was);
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

/** Whether a declaration named `name` sets `longhand`: itself, a shorthand of it, or a logical name that is it in some flow (or that name's shorthand). */
const setsLonghand = (name: string, longhand: string): boolean =>
  name === longhand ||
  shorthandsOf(longhand).includes(name) ||
  FLOWS.some((flow) =>
    logicalNamesOf(longhand, flow).some(
      (one) => one === name || shorthandsOf(one).includes(name)
    )
  );

/** Each declaration's name with every longhand it writes, as the browser expands it (`font` resets `font-variant-numeric`, which it can't name), asked once. */
const partsKept = new Map<string, ReadonlySet<string>>();
const partsOf = (name: string): ReadonlySet<string> => {
  let parts = partsKept.get(name);
  if (!parts) {
    const { style } = document.createElement("div");
    style.setProperty(name, "initial");
    parts = new Set([name, ...style]);
    partsKept.set(name, parts);
  }
  return parts;
};

/** Whether a declaration named `name` writes `longhand`, by its own name, as a shorthand that covers it, or by a logical name of it. */
export const writes = (name: string, longhand: string): boolean =>
  setsLonghand(name, longhand) || partsOf(name).has(longhand);

/** Whether declarations of two names write over one another: one set or taken away changes what the other says. */
export const overlap = (a: string, b: string): boolean => {
  const parts = partsOf(b);
  return (
    [...partsOf(a)].some((one) => parts.has(one)) ||
    setsLonghand(a, b) ||
    setsLonghand(b, a)
  );
};

/** Whether two tries can stand at once: on elements of their own, as one declaration, or where neither's declaration sets the other's longhand. */
const apart = (a: Tried, b: Tried): boolean =>
  a.el !== b.el ||
  (a.declaration[0] === b.declaration[0] &&
    a.declaration[1] === b.declaration[1]) ||
  !(
    setsLonghand(a.declaration[0], b.longhand) ||
    setsLonghand(b.declaration[0], a.longhand)
  );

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
    round.map((one) => styleOf(one.el).getPropertyValue(one.longhand))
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
