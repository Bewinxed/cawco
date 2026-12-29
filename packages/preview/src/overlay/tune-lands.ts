/**
 * Whether a class a write adds wins on an element it lands on, as the build
 * will print it: who the write moves is drawn from this, one element at a
 * time. The chosen element's own proof (tune-proofs.ts `itWins`) asks
 * another question, whether the class wins from the weakest or the usual
 * place it may stand at; answered so for the others, those whose own class
 * the new one beats only by its place were left undrawn.
 *
 * The cascade is one order, so a class wins an element where it wins over
 * what sets the value there now. The two are compared as the cascade
 * compares them: importance, layer, specificity, then where they stand in
 * the sheet, which Tailwind alone says of its classes (core
 * `TunePlacedAsk`). A rule of the project's own stands where Tailwind can't
 * say: that the change wins over it can't be told, and it is named.
 */

import {
  compareSpecificity,
  type Specificity,
  specificityAmong,
} from "@cawco/core/specificity";
import type { TuneClassPlace } from "@cawco/core/stage-tune";
import type { Entry } from "./tune-cascade";
import type { Reached, Setter } from "./tune-cascade-read";
import {
  ancestorClassesOf,
  atRest,
  matchingOn,
  wholeOf,
  withoutClass,
} from "./tune-cascade-selectors";
import { Containers } from "./tune-container";
import { bareOf, selectorClasses } from "./tune-proofs";

/** How the added class stands to each class asked of, by the class; one that isn't there is none of Tailwind's. */
export type ClassPlaces = ReadonlyMap<string, TuneClassPlace>;

/** A class a write adds, by the rule it is printed as. */
export interface AddedClass {
  /** What the rule stands in and its selectors, outermost first. */
  frames: readonly string[];
  important: boolean;
  /** The class, as its rule's selector names it. */
  name: string;
  places: ClassPlaces;
}

/** Why it can't be told whether a change wins on an element: over `by`, null where what sets the value isn't known; `steps` where it does at some steps and not at others. */
export interface Doubt {
  by: Setter | null;
  steps: boolean;
}
/** Whether a change wins on an element, or why that can't be told. */
export type Wins = Doubt | boolean;

export const isDoubt = (wins: Wins): wins is Doubt => typeof wins === "object";
/** Whether a change wins on an element where nothing says over what. */
export const UNTOLD: Doubt = { by: null, steps: false };

/** Whether the class's rule styles what stands under the element that carries it (`:where(.space-y-4 > :not(:last-child))`), not that one. */
export const isBorne = ({ frames, name }: AddedClass): boolean =>
  frames.some(
    (frame) => !frame.startsWith("@") && ancestorClassesOf(frame).includes(name)
  );

/** How an added class's rule stands on an element that carries it: whether it applies there now (null: that can't be told), and how specific it is. */
interface Landing {
  applies: boolean | null;
  specificity: Specificity | null;
}
const landings = new WeakMap<AddedClass, WeakMap<Element, Landing>>();

/** The added class's rule read on `el` as if it carried the class: its width and support conditions, the containers it stands in, and its state at rest. */
function readLanding({ frames, name }: AddedClass, el: Element): Landing {
  const bare = bareOf(
    frames.filter((frame) => !frame.startsWith("@layer")),
    el
  );
  if (bare === null) {
    return { applies: false, specificity: null };
  }
  const judge = new Containers();
  let holds: boolean | null = true;
  let whole: string | null = null;
  for (const frame of bare) {
    if (frame.startsWith("@container")) {
      const verdict = judge.decide(el, frame.slice("@container".length).trim());
      if ("undecided" in verdict) {
        holds &&= null;
      } else if (!verdict.holds) {
        holds = false;
      }
    } else if (frame.startsWith("@")) {
      holds &&= null;
    } else {
      whole = wholeOf(frame, whole);
    }
  }
  const met =
    whole === null
      ? []
      : matchingOn(el, atRest(whole), (one) => withoutClass(one, name));
  return {
    applies: met.length === 0 ? false : holds,
    specificity: specificityAmong(met),
  };
}

function landingOf(added: AddedClass, el: Element): Landing {
  const kept = landings.get(added) ?? new WeakMap<Element, Landing>();
  landings.set(added, kept);
  let landing = kept.get(el);
  if (!landing) {
    landing = readLanding(added, el);
    kept.set(el, landing);
  }
  return landing;
}

/** How the added class stands to the rule of `entry`: to the class that rule is printed for; null where it is none of Tailwind's. */
function placeOf(entry: Entry, places: ClassPlaces): TuneClassPlace {
  const told = new Set(
    selectorClasses(entry.whole).flatMap((name) => {
      const place = places.get(name) ?? null;
      return place === null ? [] : [place];
    })
  );
  const [first = null] = told;
  return told.size === 1 ? first : null;
}

/** Whether the added class wins over `by`, a rule that sets the value on `el`, of the same importance as it. */
function winsOver(
  added: AddedClass,
  specificity: Specificity,
  el: Element,
  by: Extract<Setter, { kind: "rule" }>,
  slot: NonNullable<Reached["slot"]>
): Wins {
  const { entry } = by.declaration;
  const rankOf = (one: Entry): number =>
    added.important ? one.importantRank : one.rank;
  const own = rankOf(entry);
  const mine = rankOf(slot.normal.entry);
  if (own !== mine) {
    return own < mine;
  }
  const theirs = specificityAmong(matchingOn(el, entry.whole));
  if (theirs === null) {
    return { by, steps: false };
  }
  const more = compareSpecificity(specificity, theirs);
  if (more !== 0) {
    return more > 0;
  }
  // Nearer its scope than one in none, which counts before the order.
  if (entry.scopes.length > 0) {
    return false;
  }
  const place = placeOf(entry, added.places);
  return typeof place === "boolean" ? place : { by, steps: place === "steps" };
}

/** What sets `name` on `el` itself, by its reading: null where nothing does, undefined where the read can't say. */
function ownOn(
  el: Element,
  { answers, owns }: Reached,
  name: string
): Setter | null | undefined {
  const answer = answers.get(name);
  const first = answer?.links[0];
  const own = name.startsWith("--")
    ? ((first?.holder === el ? first.setter : null) ?? null)
    : (owns.get(name) ?? null);
  return own ?? (answer?.kind === "unseen" ? undefined : null);
}

/** Whether the class a write adds is what sets `name`, a longhand or a custom property it declares, on `el` once it carries it. */
export function classWins(
  added: AddedClass,
  el: Element,
  reading: Reached,
  name: string
): Wins {
  const { applies, specificity } = landingOf(added, el);
  if (applies === false) {
    return false;
  }
  const own = ownOn(el, reading, name);
  if (own === undefined || applies === null || !specificity) {
    return UNTOLD;
  }
  if (own === null) {
    return true;
  }
  if (own.kind === "inline") {
    return !own.important && added.important;
  }
  if (own.declaration.important !== added.important) {
    return added.important;
  }
  return reading.slot
    ? winsOver(added, specificity, el, own, reading.slot)
    : { by: own, steps: false };
}
