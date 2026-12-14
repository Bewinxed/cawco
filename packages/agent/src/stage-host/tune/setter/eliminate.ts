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

import type { Literal, Open, Reach, Route } from "./walk";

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

/** Whether two routes take different branches of one choice. */
const conflict = (a: Route, b: Route): boolean =>
  a.choices.some((one) =>
    b.choices.some(
      (other) => other.id === one.id && other.branch !== one.branch
    )
  );

/** Whether two literals exclude each other: every route of one conflicts with every route of the other. */
const excludes = (a: Literal, b: Literal): boolean =>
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
