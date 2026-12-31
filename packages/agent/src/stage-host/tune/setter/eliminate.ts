/**
 * Which literal in a reach supplied a class the element carries (plan 3.4):
 * alone, or by elimination from facts in the page and the source, never by
 * evaluating which branch or variant applied.
 *
 * With a closed reach, some literal in reach supplied the class. So:
 * - one literal holds it: it is the setter;
 * - several hold it: one is the setter only when every other holder is
 *   proven inactive:
 *   - active: a literal holds a class the element's class attribute gave
 *     and no other literal in reach holds (C6 D1: the attribute's own
 *     classes, never the class list, which code adds to);
 *   - inactive by exclusion: it takes another branch of a choice a
 *     proven-active literal took, on every route of both;
 *   - inactive by absence: no route of it merges, and one of its classes is
 *     not on the element (where a merge stands, absence proves nothing: a
 *     merge drops classes from active literals too);
 * - otherwise the holders are named and the setter is not proven.
 *
 * "Every class of the literal is on the element" is never a proof: it fails
 * for an active literal that lost a class to a merge, and passes for an
 * inactive literal whose classes others supplied.
 */

import type { Choice } from "./values";
import {
  allHold,
  type Literal,
  type Open,
  type Passage,
  type Reach,
  type Route,
} from "./walk";

/** Why a literal was ruled in or out. */
export interface Proof {
  /** The class that is unique (active) or missing (absence), or the active literal it is excluded by. */
  by: string;
  how: "active" | "exclusion" | "absence";
  /** The literal's id. */
  literal: string;
}

/** How one class on an element was placed among its reach's literals. */
export type Placement =
  | { holders: Literal[]; kind: "open"; opens: Open[] }
  | { kind: "none" }
  | { kind: "one"; setter: Literal }
  | { kind: "eliminated"; proofs: Proof[]; setter: Literal }
  | { holders: Literal[]; kind: "several"; proofs: Proof[] }
  /** Every holder proven inactive: a proof is wrong, or the reach missed a source. */
  | { holders: Literal[]; kind: "contradiction"; proofs: Proof[] };

const holds = (literal: Literal, name: string): boolean =>
  literal.tokens.some((one) => one.name === name);

/** Whether each choice a route passes is the branch taken at this use; so with none. */
export const everyTaken = ({ choices }: Pick<Route, "choices">): boolean =>
  choices.every(({ taken }) => taken === true);

/** Whether two choices are one: made at one point, or by two conditionals on one name, which hold or don't together. */
const sameChoice = (a: Choice, b: Choice): boolean =>
  a.id === b.id || (a.test !== undefined && a.test === b.test);

/** Whether two routes take different branches of one choice. */
const conflict = (a: Route, b: Route): boolean =>
  a.choices.some((one) =>
    b.choices.some(
      (other) => sameChoice(one, other) && other.branch !== one.branch
    )
  );

/** Whether two literals exclude each other: every route of one conflicts with every route of the other. */
export const excludes = (a: Literal, b: Literal): boolean =>
  a.routes.every((one) => b.routes.every((other) => conflict(one, other)));

/** The literals proven active, each with the class on the element that only it holds. */
function activeLiterals(
  literals: Literal[],
  onElement: ReadonlySet<string>
): Map<Literal, string> {
  const holdersOf = new Map<string, number>();
  for (const literal of literals) {
    for (const name of new Set(literal.tokens.map((one) => one.name))) {
      holdersOf.set(name, (holdersOf.get(name) ?? 0) + 1);
    }
  }
  const active = new Map<Literal, string>();
  for (const literal of literals) {
    const unique = literal.tokens.find(
      (one) => onElement.has(one.name) && holdersOf.get(one.name) === 1
    );
    if (unique) {
      active.set(literal, unique.name);
    }
  }
  return active;
}

/** Holder `holder` judged against the active literals: ruled in, ruled out, or left. */
function judge(
  holder: Literal,
  active: Map<Literal, string>,
  onElement: ReadonlySet<string>,
  absence: boolean
): { kind: "in" | "out"; proof: Proof } | { kind: "left" } {
  const unique = active.get(holder);
  if (unique) {
    return {
      kind: "in",
      proof: { literal: holder.id, how: "active", by: unique },
    };
  }
  const excluder = [...active.keys()].find(
    (one) => one !== holder && excludes(holder, one)
  );
  if (excluder) {
    return {
      kind: "out",
      proof: { literal: holder.id, how: "exclusion", by: excluder.id },
    };
  }
  const missing =
    absence && holder.routes.every((one) => one.merges.length === 0)
      ? holder.tokens.find((one) => !onElement.has(one.name))
      : undefined;
  return missing
    ? {
        kind: "out",
        proof: { literal: holder.id, how: "absence", by: missing.name },
      }
    : { kind: "left" };
}

/** Whether ways a class may come, each the choices still open on it, are every way there is: one has none open, or every branch of one choice has a way. */
function everyWay(ways: readonly Choice[][]): boolean {
  if (ways.some((way) => way.length === 0)) {
    return true;
  }
  const [choice] = ways[0] ?? [];
  if (!choice?.of) {
    return false;
  }
  return Array.from({ length: choice.of }, (_, at) => String(at)).every(
    (branch) =>
      everyWay(
        ways
          .filter((way) =>
            way.every(
              (one) => !sameChoice(one, choice) || one.branch === branch
            )
          )
          .map((way) => way.filter((one) => !sameChoice(one, choice)))
      )
  );
}

/** Whether `literal` is written in a tag's `attribute` of `file`. */
export const writtenAt = (
  literal: Pick<Literal, "end" | "file" | "start">,
  { attribute, file }: Pick<Passage, "attribute" | "file">
): boolean =>
  attribute !== null &&
  literal.file === file &&
  attribute.start <= literal.start &&
  literal.end <= attribute.end;

/**
 * Whether a class given at a use site's prop reaches the element, of the
 * `passages` the walk made through that prop: it does (`yes`) where every
 * choice on one way is the branch taken, or every branch has a way; it
 * doesn't (`no`) where each way has a branch not taken (a kit's `<Input>`
 * gives its class to the box round the field). A branch is taken where its
 * test is a constant at this use, or where a literal proven active stands
 * in it; else neither is proven (`unsure`).
 */
export function lands(
  passages: readonly Pick<
    Passage,
    "attribute" | "choices" | "file" | "optional"
  >[],
  reach: Reach,
  onElement: ReadonlySet<string> | null
): "yes" | "no" | "unsure" {
  const active = [
    ...(onElement ? activeLiterals(reach.literals, onElement) : []),
  ].map(([literal]) => literal);
  const given = active.some((literal) =>
    passages.some((passage) => writtenAt(literal, passage))
  );
  if (given) {
    return "yes";
  }
  // What an active literal's every route takes is taken.
  const facts = active.flatMap(({ routes: [first, ...rest] }) =>
    (first?.choices ?? []).filter((choice) =>
      rest.every((route) =>
        route.choices.some(
          (one) => sameChoice(one, choice) && one.branch === choice.branch
        )
      )
    )
  );
  const takes = (choice: Choice): boolean | null => {
    const fact = facts.find((one) => sameChoice(one, choice));
    return choice.taken ?? (fact ? fact.branch === choice.branch : null);
  };
  const open = passages.filter(({ choices }) =>
    choices.every((choice) => takes(choice) !== false)
  );
  if (open.length === 0) {
    return "no";
  }
  return everyWay(
    open
      .filter(({ optional }) => !optional)
      .map(({ choices }) => choices.filter((one) => takes(one) === null))
  )
    ? "yes"
    : "unsure";
}

/** A class in reach that isn't on the element, and whether its literal applies there: proven to, proven not to, or not proven. */
export interface Hidden {
  applies: "yes" | "no" | "unsure";
  literal: Literal;
  name: string;
}

/** What an element carries, as a literal is judged against it: its classes, those its attribute gave (null where they can't be read apart), whether a class it lacks proves a literal joined there inactive, and which classes one it has could have dropped. */
interface Carried {
  absence: boolean;
  droppable: (name: string) => boolean;
  listed: ReadonlySet<string>;
  onElement: ReadonlySet<string> | null;
}

/** The literals that apply on an element: those proven active, and each under no condition that it has a class of. */
function applying(
  { literals }: Reach,
  { listed, onElement }: Carried
): Map<Literal, string> {
  const active = onElement
    ? activeLiterals(literals, onElement)
    : new Map<Literal, string>();
  for (const literal of literals) {
    const held = literal.tokens.find((one) => listed.has(one.name));
    if (held && literal.routes.some(everyTaken)) {
      active.set(literal, held.name);
    }
  }
  return active;
}

/** Whether `literal` applies, `active` the literals that do: as they rule it in or out; else not where one of its classes is missing that nothing on the element could have dropped. */
function appliesBeside(
  literal: Literal,
  active: Map<Literal, string>,
  { absence, droppable, listed }: Carried
): Hidden["applies"] {
  const judged = judge(literal, active, listed, absence);
  if (judged.kind !== "left") {
    return judged.kind === "in" ? "yes" : "no";
  }
  return literal.tokens.some(
    (one) => !(listed.has(one.name) || droppable(one.name))
  )
    ? "no"
    : "unsure";
}

/** Whether a route gives its literal, by the tests that are constants at this use: null where one of its conditions may change while the page runs. */
const routeHolds = ({ choices, held }: Route): boolean | null =>
  allHold([held, ...choices.map(({ taken }) => taken ?? null)]);

/** Whether no route gives a literal at this use, by the tests that are constants there: each takes a branch it doesn't, or an option its call doesn't pick. */
export const neverGiven = ({ routes }: Pick<Literal, "routes">): boolean =>
  routes.every((route) => routeHolds(route) === false);

/** Whether a route gives a literal at this use for certain: by it, every branch is the one taken there, and every option the one its call picks. */
export const surelyGiven = ({ routes }: Pick<Literal, "routes">): boolean =>
  routes.some((route) => routeHolds(route) === true);

/** Whether `literal`, one of `reach`'s, applies on the element: as the conditions it stands under say at this use, else by what is proven of the others ({@link appliesBeside}). */
export function appliesOn(
  reach: Reach,
  literal: Literal,
  on: Carried
): Hidden["applies"] {
  const said = literal.routes.map(routeHolds);
  if (said.includes(true)) {
    return "yes";
  }
  return said.includes(null)
    ? appliesBeside(literal, applying(reach, on), on)
    : "no";
}

/**
 * The classes a merge may have dropped from the element for another, which
 * come back once that one goes: each class `hides` names, in a literal a
 * merge stands after, that the element doesn't carry (`listed`, its class
 * list). `setter` is the one that goes, and its literal. A literal an
 * active one rules out never applied on this element, though it may on
 * another the same source draws; nor did one with a class missing that no
 * class on the element could have dropped (`droppable`). One that `setter`'s
 * literal rules out applies on no element that one gives the class to, and
 * hides nothing.
 */
export function hiddenIn(
  reach: Reach,
  setter: { literal: Literal; token: string },
  hides: (name: string) => boolean,
  droppable: (name: string) => boolean,
  listed: ReadonlySet<string>,
  onElement: ReadonlySet<string> | null
): Hidden[] {
  const on: Carried = { absence: false, droppable, listed, onElement };
  // The literal of the one that goes applies: it was proven to supply it. So does one under no condition.
  const active = applying(reach, on);
  active.set(setter.literal, setter.token);
  return reach.literals.flatMap((literal) => {
    if (
      literal.routes.every((one) => one.merges.length === 0) ||
      excludes(literal, setter.literal)
    ) {
      return [];
    }
    const applies = appliesBeside(literal, active, on);
    return literal.tokens
      .filter((one) => !listed.has(one.name) && hides(one.name))
      .map((one) => ({ applies, literal, name: one.name }));
  });
}

/**
 * The setter of class `token` among `reach`'s literals, given the classes
 * the element's class attribute gave (`onElement`; null where they can't be
 * read apart from classes code added, so no literal is proven active or
 * absent). `absence` false: a merge no route shows may stand between the
 * literals and the element (a library's own), so no literal is proven
 * inactive by a class it lacks.
 */
export function placementOf(
  reach: Reach,
  token: string,
  onElement: ReadonlySet<string> | null,
  absence: boolean
): Placement {
  const holders = reach.literals.filter((one) => holds(one, token));
  if (reach.opens.length > 0) {
    return { kind: "open", opens: reach.opens, holders };
  }
  const [only] = holders;
  if (!only) {
    return { kind: "none" };
  }
  if (holders.length === 1) {
    return { kind: "one", setter: only };
  }
  const active = onElement
    ? activeLiterals(reach.literals, onElement)
    : new Map<Literal, string>();
  const proofs: Proof[] = [];
  const remaining: Literal[] = [];
  for (const holder of holders) {
    const judged = onElement
      ? judge(holder, active, onElement, absence)
      : ({ kind: "left" } as const);
    if (judged.kind !== "left") {
      proofs.push(judged.proof);
    }
    if (judged.kind !== "out") {
      remaining.push(holder);
    }
  }
  const [setter] = remaining;
  if (setter && remaining.length === 1) {
    return { kind: "eliminated", setter, proofs };
  }
  return remaining.length === 0
    ? { kind: "contradiction", holders, proofs }
    : { kind: "several", holders: remaining, proofs };
}
