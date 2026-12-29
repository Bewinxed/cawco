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

/** What gives one element its values, or what it hands down: each rule that stands on it, by its selector and the group rules it is in; each name its own style declares, with its priority, and its value. */
interface Given {
  rules: ReadonlySet<string>;
  style: ReadonlyMap<string, string>;
}
/** {@link Given} by element: the chosen one, and each it may take a value from. */
export type SetBy = ReadonlyMap<Element, Given>;

/** A rule of the page's, and whether it sets a value the elements inside take. */
interface Filed {
  entry: Entry;
  passes: boolean;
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
      one = { entry, passes: false };
      met.set(entry, one);
      // One Tune can't copy is filed under no key: it is asked of every element.
      for (const key of entry.keys.length > 0 ? entry.keys : [ANY_KEY]) {
        const under = by.get(key) ?? [];
        under.push(one);
        by.set(key, under);
      }
    }
    one.passes ||= isPassed(name, built);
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
    const by = yield* filedSteps(built);
    const rules = new Set<string>();
    for (const key of keysOn(at, built.keys)) {
      for (const { entry, passes } of by.get(key) ?? []) {
        if (stepSpent()) {
          yield;
        }
        if ((at === el || passes) && standsAtRest(at, entry)) {
          rules.add([...entry.conditions, entry.whole].join("\n"));
        }
      }
    }
    out.set(at, {
      rules,
      style: styleGiven(env.inlineOf(at), built, at === el),
    });
  }
  return out;
}

const alike = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean =>
  a.size === b.size && [...a].every((one) => b.has(one));

/**
 * How the page gives an element its values now (`now`), against as it was
 * (`was`): `turned`, by another rule, another name of a style or another
 * element round it; `moved`, by the same, a style's value alone another (a
 * script may write one on every frame); null, as it was.
 */
export function setAnew(now: SetBy, was: SetBy): "moved" | "turned" | null {
  let isMoved = false;
  for (const [el, { rules, style }] of now) {
    const had = was.get(el);
    if (!(
      had &&
      alike(rules, had.rules) &&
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
