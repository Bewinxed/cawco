/**
 * What gives a chosen element its values, held to tell when the page gives
 * it others: the page's rules that stand on it and on each element it takes
 * a value from, at rest, and what their own styles declare. A page sets an
 * element anew by more than its class: an update draws an option again and
 * its `aria-checked` turns a moment later, an ancestor's `data-state` hands
 * down another colour, a part comes that a `:has()` tests. Each turns a rule
 * or changes nothing Tune read, so it is the rules that are compared, never
 * the attributes one by one.
 */

import { type Built, type Entry, keysOn } from "./tune-cascade";
import {
  ANY_KEY,
  inheritsLonghand,
  isLogical,
  isLonghand,
} from "./tune-cascade-names";
import { chainOf, type ReadEnv, rootOf, stands } from "./tune-cascade-read";
import { atRest, safeMatch } from "./tune-cascade-selectors";
import { type Steps, stepSpent } from "./tune-slices";

/**
 * What gives one element its values, or what it hands down: each rule that
 * stands on it, by its selector and the group rules it is in, with the
 * custom properties it gives where it gives nothing else, else null; each
 * name its own style declares, with its priority, and its value; and the
 * custom properties its root's build tracks, as a rule that gives others
 * alone is none of what was read.
 */
interface Given {
  rules: ReadonlyMap<string, readonly string[] | null>;
  style: ReadonlyMap<string, string>;
  tracked: ReadonlySet<string>;
}
/** {@link Given} by element: the chosen one, and each it may take a value from. */
export type SetBy = ReadonlyMap<Element, Given>;

/** A rule of the page's: whether it sets a value by a name that is no custom property, and one the elements inside take; the custom properties it declares, and those of them handed down. */
interface Filed {
  customs: string[];
  entry: Entry;
  handed: string[];
  passes: boolean;
  sets: boolean;
}
/** Each build's rules by the key an element carries that may match them. */
const filed = new WeakMap<Built, ReadonlyMap<string, readonly Filed[]>>();

/** Whether a value set by `name` is handed down. */
const isPassed = (name: string, built: Built): boolean =>
  name.startsWith("--")
    ? !built.nonInheriting.has(name)
    : name === "all" || inheritsLonghand(name);

function* filedSteps(
  built: Built
): Steps<ReadonlyMap<string, readonly Filed[]>> {
  const had = filed.get(built);
  if (had) {
    return had;
  }
  const by = new Map<string, Filed[]>();
  const met = new Map<Entry, Filed>();
  for (const { entry, name } of built.declarations) {
    if (stepSpent()) {
      yield;
    }
    let one = met.get(entry);
    if (!one) {
      one = { customs: [], entry, handed: [], passes: false, sets: false };
      met.set(entry, one);
      // One Tune can't copy is filed under no key: it is asked of every element.
      for (const key of entry.keys.length > 0 ? entry.keys : [ANY_KEY]) {
        const under = by.get(key) ?? [];
        under.push(one);
        by.set(key, under);
      }
    }
    if (name.startsWith("--")) {
      one.customs.push(name);
      one.handed.push(...(isPassed(name, built) ? [name] : []));
    } else {
      one.sets = true;
      one.passes ||= isPassed(name, built);
    }
  }
  filed.set(built, by);
  return by;
}

/** Whether a rule stands on `el` with the pointer away, whatever its group rules say. */
const standsAtRest = (el: Element, entry: Entry): boolean =>
  entry.scopes.length > 0
    ? stands(el, entry)
    : safeMatch(el, atRest(entry.whole));

/** What `el`'s own style declares that Tune reads (`own`), or that the elements inside it take: a custom property only where a rule reads it. */
const styleGiven = (
  style: CSSStyleDeclaration | undefined,
  built: Built,
  own: boolean
): Map<string, string> =>
  new Map(
    [...(style ?? [])]
      .filter((name) => {
        if (name.startsWith("--")) {
          return built.reads.has(name);
        }
        return own
          ? isLonghand(name) || isLogical(name)
          : isPassed(name, built);
      })
      .map((name) => [
        `${name} ${style?.getPropertyPriority(name)}`,
        style?.getPropertyValue(name) ?? "",
      ])
  );

/** The custom properties a rule gives an element (`own`), or what is inside it, where it gives nothing else; null where it does. */
const givenBy = (
  { customs, handed, passes, sets }: Filed,
  own: boolean
): readonly string[] | null => {
  if (own ? sets : passes) {
    return null;
  }
  return own ? customs : handed;
};

/** The rules that stand on `at` and give the chosen one a value ({@link Given}): the element itself (`own`), or one round it. */
function* rulesOnSteps(
  at: Element,
  built: Built,
  own: boolean
): Steps<Given["rules"]> {
  const by = yield* filedSteps(built);
  const rules = new Map<string, readonly string[] | null>();
  for (const one of keysOn(at, built.keys).flatMap(
    (key) => by.get(key) ?? []
  )) {
    if (stepSpent()) {
      yield;
    }
    const { entry } = one;
    const gives = givenBy(one, own);
    if (gives?.length !== 0 && standsAtRest(at, entry)) {
      const name = [...entry.conditions, entry.whole].join("\n");
      const had = rules.has(name) ? (rules.get(name) ?? null) : [];
      rules.set(name, had && gives ? [...had, ...gives] : null);
    }
  }
  return rules;
}

/** What gives `el` its values now ({@link SetBy}); null while the page's sheets change, when no rule can be told to stand. */
export function* setBySteps(env: ReadEnv, el: Element): Steps<SetBy | null> {
  const { body, documentElement } = el.ownerDocument;
  const out = new Map<Element, Given>();
  for (const at of new Set([...chainOf(el), body, documentElement])) {
    const built = env.installedOf(rootOf(at))?.built;
    if (!built) {
      return null;
    }
    yield;
    const rules = yield* rulesOnSteps(at, built, at === el);
    out.set(at, {
      rules,
      style: styleGiven(env.inlineOf(at), built, at === el),
      tracked: built.customs,
    });
  }
  return out;
}

const alike = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean =>
  a.size === b.size && [...a].every((one) => b.has(one));

/**
 * The rules of `given` that count against `other`, the same element at
 * another time: those that give a value by a name both builds track. A read
 * that meets a custom property its build didn't track has it built again
 * with that one, and Tailwind 3's `*, ::before, ::after`, which declares
 * every `--tw-*`, then stood on each element round the chosen one as if the
 * page had just put it there.
 */
const countedIn = (given: Given, other: Given): Set<string> =>
  new Set(
    [...given.rules].flatMap(([name, by]) =>
      by === null ||
      by.some((one) => given.tracked.has(one) && other.tracked.has(one))
        ? [name]
        : []
    )
  );

/**
 * How the page gives an element its values now (`now`), against as it was
 * (`was`): `turned`, by another rule, another name of a style or another
 * element round it; `moved`, by the same, a style's value alone another (a
 * script may write one on every frame); null, as it was.
 */
export function setAnew(now: SetBy, was: SetBy): "moved" | "turned" | null {
  let isMoved = false;
  for (const [el, given] of now) {
    const { style } = given;
    const had = was.get(el);
    if (!(
      had &&
      alike(countedIn(given, had), countedIn(had, given)) &&
      alike(new Set(style.keys()), new Set(had.style.keys()))
    )) {
      return "turned";
    }
    isMoved ||= [...style].some(
      ([name, value]) => had.style.get(name) !== value
    );
  }
  if (now.size !== was.size) {
    return "turned";
  }
  return isMoved ? "moved" : null;
}
