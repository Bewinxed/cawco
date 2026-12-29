/**
 * What a class list's merge (`cn`, tailwind-merge) leaves of it: a class is
 * dropped for a later one that sets the same. The project's own merger says
 * (merger.ts); where that can't be called, what each class prints does.
 */

import { DIRECTIONS } from "@cawco/core/flow";
import { baseOf } from "@cawco/core/tailwind-class";
import { givesLonghand, longhandsOf } from "../shorthand";
import { classAs, printedBy, type Tailwind, type Written } from "../tailwind";

/** `@property` descriptors Tailwind prints beside a class's rule: not properties of the element. */
export const AT_PROPERTY = new Set(["syntax", "inherits", "initial-value"]);

const OWN_VALUE = /var\(\s*(--[\w-]+)/gu;

/** Whether declaration `one` of a class takes the place of declaration `had` of another, for the same elements: it sets all that one does, in both directions, and not by the other's own variable (a ring's `box-shadow` draws the shadow class's `--tw-shadow` beside its own), which `held` names. */
function takesOver(one: Sets, had: Sets, held: ReadonlySet<string>): boolean {
  return (
    one.on === had.on &&
    DIRECTIONS.every((flow) =>
      longhandsOf(had.property, flow).every((longhand) =>
        givesLonghand(one.property, longhand, flow)
      )
    ) &&
    // A type size takes the line height with it, whatever reads what.
    (one.property === "line-height" ||
      ![...one.value.matchAll(OWN_VALUE)].some(([, own = ""]) => held.has(own)))
  );
}

/** A declaration a class prints, and what its rule stands on, the class itself as `:scope`: a child of its element, for `space-y-4`. */
type Sets = Pick<Written, "property" | "value"> & { on: string | null };
export const setBy = (tw: Tailwind, name: string): Sets[] =>
  printedBy(tw, name)
    .filter(({ property }) => !AT_PROPERTY.has(property))
    .map(({ property, selector, value }) => ({
      on: classAs(selector ?? "", name, ":scope"),
      property,
      value,
    }));

/** The project's own merger, as it calls it (merger.ts). */
export interface Merge {
  /** What names it in a plan. */
  key: string;
  /** The classes of `list` it keeps; null where it fails on them. */
  of: (list: string) => string | null;
}

/** Whether a merge Tune can't call drops class `name` for `other`, given after it: one in the same states that sets everything it sets, whichever way text runs, as tailwind-merge drops. `px-2` drops `pl-4` and `ps-4`, and `ps-4` drops no `pl-4`; `rounded-tl-lg` leaves `rounded-t-lg` its other corner, so it stays. */
function printsOver(tw: Tailwind, name: string, other: string): boolean {
  const all = setBy(tw, name);
  const real = all.filter(({ property }) => !property.startsWith("--"));
  const sets = real.length > 0 ? real : all;
  if (sets.length === 0 || baseOf(other).variants !== baseOf(name).variants) {
    return false;
  }
  const written = setBy(tw, other);
  const again = new Set(written.map(({ property }) => property));
  const held = new Set(
    all
      .map(({ property }) => property)
      .filter((one) => one.startsWith("--") && !again.has(one))
  );
  return sets.every((had) => written.some((one) => takesOver(one, had, held)));
}

const SPACES = /\s+/u;

/**
 * Whether one of `merges` drops class `name` where one of `others` is
 * given after it: as the project's own merger says, or, for one that can't
 * be called (null: its config isn't told from the source), by what each
 * class prints.
 */
export const droppedFor = (
  merges: Iterable<Merge | null>,
  tw: Tailwind,
  name: string,
  others: ReadonlySet<string>
): boolean =>
  [...new Set(merges)].some((merge) =>
    [...others].some((other) => {
      const kept = merge?.of(`${name} ${other}`) ?? null;
      return kept === null
        ? printsOver(tw, name, other)
        : !kept.split(SPACES).includes(name);
    })
  );
