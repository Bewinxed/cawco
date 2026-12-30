/**
 * The cascade read (Tune plan v3 §3.2 c), one task, no stylesheet change:
 *
 * 1. While style is clean: the element's computed values, and each chain
 *    element's flow token, with the conditions its probe rules carry
 *    decided (WebKit's containers, Firefox's and WebKit's scopes) and
 *    whether WebKit's marking rule leaves it unmarked.
 * 2. Mark the chain: each element from the picked one up its flat tree
 *    (a slotted element's slot, a shadow root's host) to below `<body>`,
 *    with the marking attribute of each key its probe rules are filed
 *    under, its flow and its conditions' tokens the value. `<html>` and
 *    `<body>` are never marked: their stand-ins carry their values.
 * 3. Read probes: the first read pays one recalculation of the marked
 *    elements; every later read on the chain or on a stand-in is free.
 * 4. Walk up per longhand: inline `!important`, then a probe naming an
 *    `!important` declaration, then inline, then the probe; a probe naming
 *    a `revert-layer` has its layer's rules left out one by one; what wins
 *    is read by its value (`inherit`, or `unset` on an inheriting name,
 *    hands on to the parent; an inline `revert-layer` takes the probe's
 *    answer; an inline `revert` is as if nothing set it); nothing there
 *    goes to the parent where the name inherits.
 * 5. Variable hops, read at the element holding the previous link.
 * 6. The guard: a value settled away from where its walk began must
 *    compute there what it computes where it settled.
 * 7. The live check: the named rule still declares the name and the holder
 *    still matches it.
 * 8. The proofs' reads (3.2 a.10, d): the slot tried on the chain, and each
 *    winning rule left out of the element in turn for its runner-up.
 * 9. Unmark.
 */

import { varOf } from "@cawco/core/css-compare";
import { FLOWS, type Flow, flowOf } from "@cawco/core/flow";
import { isA } from "@cawco/core/realm";
import { debtsOf } from "./listener-debts";
import {
  type Built,
  type Condition,
  copiedFor,
  DEBT_BOUND,
  type Declaration,
  declaredText,
  type Entry,
  flatParent,
  type Installed,
  keepMarks,
  keepStandIns,
  keysOn,
  letMarks,
  type Marks,
  probeHostOf,
  type ReadFor,
  type Root,
  standValues,
  unmarkable,
} from "./tune-cascade";
import {
  CURRENTCOLOR_INITIAL,
  inheritsLonghand,
  LONGHANDS,
  logicalNamesOf,
  offOf,
  physicalOf,
  probeOf,
  shownOf,
  TRIAL,
} from "./tune-cascade-names";
import { safeMatch, selectorHasClass } from "./tune-cascade-selectors";
import { Containers } from "./tune-container";
import type { NamesRead } from "./tune-draw";
import { CUT, finished, nextTask, type Steps, sliced } from "./tune-slices";

const BORDER_WIDTH = /^border-(top|right|bottom|left)-width$/u;
/** A scope's root named in a selector: `&` at its top, or `:scope`. */
const SCOPE_ROOT_NAME = /&|:scope/u;

/** How far a value is followed from variable to variable. Ours: past any theme's chain of aliases. */
const HOPS = 4;

/** The element's own style attribute's declaration. */
interface InlineSetter {
  declared: string;
  important: boolean;
  kind: "inline";
  value: string;
}

export type Setter = { declaration: Declaration; kind: "rule" } | InlineSetter;

/** One link of a value's chain: the name, the element that holds it, and what sets it there (null: nothing does). */
export interface Link {
  /** The declaration on the element the walk began at that hands the value to its parent (`inherit`), where one does: without it, nothing there sets the value, and the browser's own sheet may. */
  handed?: Setter;
  holder: Element | null;
  name: string;
  setter: Setter | null;
}

export type Answer =
  | { kind: "chain"; links: Link[] }
  /** The read can't name the setter: every offer for this value goes to the agent (3.2 e). */
  | { kind: "unseen"; links: Link[]; reason: string };

/** A rule that beats the slot from the weakest place it may stand at (tune-cascade.ts `Built.slot`), and may not where it is printed. */
interface Untold {
  by: Setter;
  kind: "untold";
}
/** What the slot gives a longhand on one element (3.2 g): it wins, or what beats it. */
type Trial = "slot" | Setter | Untold | null;

/** Whether a rule beats the slot's rule `token` wherever that stands among rules in no layer: an important one its normal rule, an important one in a layer its important rule. */
const beatsAnywhere = (won: Setter, token: "n" | "i"): boolean =>
  won.kind === "rule" &&
  won.declaration.important &&
  (token === "n" || won.declaration.entry.layer !== "");

/** One element's slot reads: each longhand's outcome with the slot's normal rule, and with its important one. */
interface Trials {
  important: Map<string, Trial>;
  normal: Map<string, Trial>;
}

export interface Read {
  answers: Map<string, Answer>;
  /** For each longhand whose runner-up is another rule of the winner's own class (a class of several rules): what sets it once the class is gone, every rule of it. */
  classGone: Map<string, Link>;
  /** Each chain element's flow token, from the clean read. */
  flows: Map<Element, Flow>;
  /** What sets each longhand on each chain element itself, inheritance aside: where a write on that element stands against (3.2 g). */
  owns: Map<Element, Map<string, Setter | null>>;
  /** For each longhand whose winner is a rule standing on the element: what sets it there with that rule left out (3.2 d). */
  runnersUp: Map<string, Link>;
  /** Each chain element's slot reads. */
  trials: Map<Element, Trials>;
  /** What the element computes for each longhand: as the read found it, then at rest (tune-rest.ts `readAtRestSteps`). */
  values: Map<string, string>;
  /** Custom properties a hop met that its root's closure missed: the next build tracks them. */
  wanted: { name: string; root: Root }[];
}

export interface ReadEnv {
  /** `take`'s answer as the page has `els` and what they inherit from: Tune's drawing off for it alone, of what moves the names it reads (tune-draw.ts `Drawings.atRest`). */
  asPage: <T>(els: readonly Element[], take: () => T, names: NamesRead) => T;
  /** Whether `name` computes on `el` as Tune has it now: drawn there, or eased to or from a drawing. */
  drawn: (el: Element, name: string) => boolean;
  /** Whether Tune draws anything on `el` now. */
  drawnOn: (el: Element) => boolean;
  /** An element's inline style as the page set it: where Tune drew on it (3.5a.6), the one it replaced; undefined where none stands. */
  inlineOf: (el: Element) => CSSStyleDeclaration | undefined;
  /** The probe sheet standing fresh for a root (tune-cascade.ts `Cascade.fresh`). */
  installedOf: (root: Root) => Installed | null;
}

/** The tree an element's own sheets come from. */
export const rootOf = (el: Element): Root => el.getRootNode() as Root;

/** The elements a read marks: `el` and its flat-tree ancestors below `<body>`. */
export function chainOf(el: Element): Element[] {
  const doc = el.ownerDocument;
  const chain: Element[] = [];
  for (
    let at: Element | null = el;
    at && at !== doc.body && at !== doc.documentElement;
    at = flatParent(at)
  ) {
    chain.push(at);
  }
  return chain;
}

/** Whether `el` is in an `@scope` rule's reach: under its root, not under its limit. */
function inScope(el: Element, rule: CSSScopeRule): boolean {
  try {
    const root = rule.start
      ? el.closest(rule.start)
      : el.ownerDocument.documentElement;
    if (!root) {
      return false;
    }
    if (rule.end) {
      for (
        let at: Element | null = el;
        at && at !== root.parentElement;
        at = at.parentElement
      ) {
        if (at.matches(rule.end)) {
          return false;
        }
      }
    }
    return true;
  } catch {
    return false;
  }
}

/** Whether a rule's selector, made whole, matches `el` within its scopes. */
export const stands = (el: Element, entry: Entry): boolean =>
  entry.scopes.every((scope) => inScope(el, scope)) &&
  // Under `@scope`, `:scope` and a top-level `&` mean the scope's root, which `matches()` can't be told: the scopes alone.
  ((entry.scopes.length > 0 && SCOPE_ROOT_NAME.test(entry.whole)) ||
    safeMatch(el, entry.whole));

/** The roots a selector names under `@scope` (`:scope`, `&`) read as any element, so `matches()` tests the rest of it. */
const SCOPE_ROOTS = /&|:scope\b/giu;

/** Whether a rule may match `el` as `readFor` reads it ({@link copiedFor}), said loosely where the read can't tell: by its selector alone, its scopes untested and a scope's root in it taken for any element, so over-matching is the side it errs on. */
const standsLoosely = (el: Element, entry: Entry, readFor: ReadFor): boolean =>
  safeMatch(
    el,
    copiedFor(
      readFor,
      entry.scopes.length > 0
        ? entry.whole.replace(SCOPE_ROOTS, ":where(*)")
        : entry.whole
    )
  );

/**
 * Whether `el` stands to an `@scope` rule as a condition says, exactly
 * (Firefox and WebKit, whose probe sheets decide a scope with a token): one
 * of its roots itself (it matches the start); or in scope below a root (an
 * ancestor matches the start, and nothing from `el` up to that root matches
 * the end, a limit being a descendant of its root).
 */
function inScopeAs(el: Element, condition: Condition): boolean {
  const { scope } = condition;
  const start = scope?.start;
  if (!start) {
    return false;
  }
  if (condition.kind === "scope-root") {
    return safeMatch(el, start);
  }
  const { end } = scope;
  for (let at: Element | null = el; at; at = at.parentElement) {
    if (at !== el && safeMatch(at, start)) {
      return true;
    }
    if (end && safeMatch(at, end)) {
      return false;
    }
  }
  return false;
}

/**
 * What a read knows of one element before it marks it: its flow; its
 * marks' value (the flow, and the token of each condition of its probe
 * rules that holds there); each condition it couldn't decide, with why;
 * and whether WebKit's marking rule leaves it unmarked ({@link unmarkable}).
 */
interface Marking {
  flow: Flow;
  /** Whether its mark pays a debt of the page's own style (tune-cascade.ts `unmarkable`): it is marked in a task of its own, first. */
  pays: boolean;
  undecided: Map<string, string>;
  unmarked: boolean;
  value: string;
}

/** The conditions the probe rules carry that a pick decides on `el`: those of every key it carries. */
function conditionsFor(el: Element, built: Built): Condition[] {
  if (built.conditionsOf.size === 0) {
    return [];
  }
  const out = new Set<Condition>();
  for (const key of keysOn(el, built.keys)) {
    for (const one of built.conditionsOf.get(key) ?? []) {
      out.add(one);
    }
  }
  return [...out];
}

/** What says which side a logical name is ({@link flowOf}). */
const FLOW_NAMES = ["direction", "writing-mode"];

/**
 * `el`'s chain as a read finds it before marking ({@link marksOf}), as the
 * page has it. Of the element itself a mark reads its flow alone: what a
 * container's condition is judged by are its ancestors, whose size a
 * drawn padding moves.
 */
const chainMarks = (
  env: ReadEnv,
  el: Element
): { chain: Element[]; marks: Map<Element, Marking> } => {
  const chain = chainOf(el);
  return {
    chain,
    marks: env.asPage(
      [el],
      () => marksOf(env, [chain]),
      (at) => (at === el ? FLOW_NAMES : null)
    ),
  };
};

/**
 * Each element of `chains`, and `<html>` and `<body>` of each document they
 * stand in, as a read finds it before marking ({@link Marking}): read clean,
 * one computed style each, with each container condition judged by
 * WebKit's rule (tune-container.ts).
 */
function marksOf(
  env: ReadEnv,
  chains: Iterable<readonly Element[]>
): Map<Element, Marking> {
  const out = new Map<Element, Marking>();
  const styles = new Map<Element, CSSStyleDeclaration>();
  const styleOf = (el: Element): CSSStyleDeclaration => {
    let style = styles.get(el);
    if (!style) {
      style = getComputedStyle(el);
      styles.set(el, style);
    }
    return style;
  };
  const judge = new Containers();
  // One marking's room for paying the page's debts (tune-cascade.ts `DEBT_BOUND`), the picked element first.
  const budget = { left: DEBT_BOUND, paid: [] as Element[] };
  const read = (
    el: Element,
    built: Built | null,
    conditions: readonly Condition[]
  ): Marking => {
    const style = styleOf(el);
    const flow = flowOf(style.writingMode, style.direction);
    const tokens: string[] = [flow];
    const undecided = new Map<string, string>();
    for (const condition of conditions) {
      if (condition.kind === "container") {
        const verdict = judge.decide(el, condition.text);
        if ("undecided" in verdict) {
          undecided.set(condition.token, verdict.undecided);
        } else if (verdict.holds) {
          tokens.push(condition.token);
        }
      } else if (inScopeAs(el, condition)) {
        tokens.push(condition.token);
      }
    }
    const unmarked = built ? unmarkable(el, built, styleOf, budget) : false;
    return {
      flow,
      pays: budget.paid.at(-1) === el,
      undecided,
      unmarked,
      value: tokens.join(" "),
    };
  };
  const docs = new Set<Document>();
  for (const chain of chains) {
    for (const el of chain) {
      if (!out.has(el)) {
        const built = env.installedOf(rootOf(el))?.built ?? null;
        out.set(el, read(el, built, built ? conditionsFor(el, built) : []));
        docs.add(el.ownerDocument);
      }
    }
  }
  for (const doc of docs) {
    const built = env.installedOf(doc)?.built ?? null;
    out.set(doc.documentElement, read(doc.documentElement, null, []));
    if (doc.body) {
      out.set(doc.body, read(doc.body, null, built?.bodyConditions ?? []));
    }
  }
  return out;
}

/** Whether a block still declares a CSSOM item: by its items, as a `var()` shorthand followed by a longhand it covers serializes as nothing (K2 finding 1). */
function declares(style: CSSStyleDeclaration, name: string): boolean {
  for (let at = 0; at < style.length; at += 1) {
    if (style.item(at) === name) {
      return true;
    }
  }
  return false;
}

/** A setter's value as declared. */
export const textOfRaw = (setter: Setter): string =>
  setter.kind === "rule" ? setter.declaration.value : setter.value;

const textOf = (setter: Setter): string =>
  (setter.kind === "rule" ? setter.declaration.value : setter.value)
    .trim()
    .toLowerCase();

/** An element's inline declaration of the last of `names` its style declares (`all` too for a longhand). */
function inlineIn(
  style: CSSStyleDeclaration | undefined,
  names: readonly string[],
  longhand: boolean
): InlineSetter | null {
  if (!style || style.length === 0) {
    return null;
  }
  let hit: string | null = null;
  for (let at = 0; at < style.length; at += 1) {
    const item = style.item(at);
    if (names.includes(item) || (longhand && item === "all")) {
      hit = item;
    }
  }
  if (!hit) {
    return null;
  }
  const { declared, value } = declaredText(style, hit);
  return {
    kind: "inline",
    declared,
    value,
    important: style.getPropertyPriority(hit) === "important",
  };
}

/**
 * Which of an element's inline declaration and its probe's rule wins there:
 * inline `!important`, a rule's `!important`, inline, the rule. An inline
 * `revert-layer` takes the rule's answer; an inline `revert` is as if
 * nothing set it there.
 */
function winnerOf(
  inline: InlineSetter | null,
  rule: Setter | null
): Setter | null {
  const ruleImportant = rule?.kind === "rule" && rule.declaration.important;
  const order = [
    inline?.important ? inline : null,
    ruleImportant ? rule : null,
    inline && !inline.important ? inline : null,
    ruleImportant ? null : rule,
  ];
  const setter =
    order.find(
      (one) =>
        one !== null &&
        !(one.kind === "inline" && textOf(one) === "revert-layer")
    ) ?? null;
  return setter?.kind === "inline" && textOf(setter) === "revert"
    ? null
    : setter;
}

/** The first entry `map` lists under any of `names` that `test` passes. */
function firstOf(
  names: readonly string[],
  map: ReadonlyMap<string, Entry[]> | undefined,
  test: (entry: Entry) => boolean
): Entry | null {
  for (const name of names) {
    const found = map?.get(name)?.find(test);
    if (found) {
      return found;
    }
  }
  return null;
}

/** How many layers a read rolls back through `revert-layer` at most. Ours: past any page's nesting of layers. */
const REVERTS = 32;

class Reader {
  private readonly styles = new Map<Element, CSSStyleDeclaration>();
  readonly wanted: { name: string; root: Root }[] = [];

  private readonly env: ReadEnv;
  private readonly marks: ReadonlyMap<Element, Marking>;

  constructor(env: ReadEnv, marks: ReadonlyMap<Element, Marking>) {
    this.env = env;
    this.marks = marks;
  }

  styleOf(el: Element): CSSStyleDeclaration {
    let style = this.styles.get(el);
    if (!style) {
      style = getComputedStyle(el);
      this.styles.set(el, style);
    }
    return style;
  }

  installed(el: Element): Installed | null {
    return this.env.installedOf(rootOf(el));
  }

  private flowAt(el: Element): Flow {
    return this.marks.get(el)?.flow ?? "lt";
  }

  /** The element a leave-out or trial attribute for `el` goes on: its stand-in for `<html>` and `<body>`; null for one Tune leaves unmarked, whose probes are never read. */
  hostOf(el: Element): Element | null {
    return this.marks.get(el)?.unmarked ? null : probeHostOf(el);
  }

  inherits(name: string, el: Element): boolean {
    return name.startsWith("--")
      ? !this.installed(el)?.built.nonInheriting.has(name)
      : inheritsLonghand(name);
  }

  /** Why a rule the probe sheet can't answer for may set `names` on `el`: one not copied of its own root, a rule under `@scope` that `<html>`'s and `<body>`'s stand-ins have no twin of, or a `:host` rule of its shadow root, or a `::slotted` rule of its slot's; null for none. */
  private uncopied(
    el: Element,
    names: readonly string[],
    longhand: boolean
  ): string | null {
    const asked = longhand ? [...names, "all"] : names;
    const built = this.installed(el)?.built;
    // Loosely: a rule that can't be copied may stand under a scope this read can't evaluate either, so over-matching is the safe side.
    const own =
      built &&
      firstOf(asked, built.notCopied, (entry) =>
        standsLoosely(el, entry, built.readFor)
      );
    if (own) {
      return own.reason;
    }
    const root =
      el === el.ownerDocument.documentElement || el === el.ownerDocument.body;
    if (
      root &&
      firstOf(asked, built?.standNotCopied, (entry) => stands(el, entry))
    ) {
      return "a rule under @scope, which the stand-ins of <html> and <body> copy none of";
    }
    for (const one of [el.shadowRoot, el.assignedSlot?.getRootNode()]) {
      const inner = isA(one, "ShadowRoot")
        ? firstOf(asked, this.env.installedOf(one)?.built.notCopied, () => true)
        : null;
      if (inner) {
        return inner.reason;
      }
    }
    return null;
  }

  /** The probe's setter of `name` on `at`, read on its stand-in for `<html>` and `<body>`: its declaration, or none. */
  private ruleAt(at: Element, probe: string): Setter | null {
    const installed = this.installed(at);
    if (!installed) {
      return null;
    }
    const raw = this.styleOf(probeHostOf(at)).getPropertyValue(probe).trim();
    const id = Number.parseInt(raw, 10);
    const declaration = id > 0 ? installed.built.declarations[id - 1] : null;
    return declaration ? { kind: "rule", declaration } : null;
  }

  /**
   * The probe's setter as the cascade has it: where it names a
   * `revert-layer`, the rules of that layer left out of `at` one by one
   * until another layer's wins, as the cascade rolls back (the probe sheet
   * has no layers to roll back through); an important one can't be read
   * so, and is `unseen`. Every rule it leaves out is put back.
   */
  private settledAt(
    at: Element,
    probe: string
  ): Setter | null | { unseen: string } {
    let setter = this.ruleAt(at, probe);
    const host = probeHostOf(at);
    const offs: string[] = [];
    try {
      for (
        let round = 0;
        round < REVERTS &&
        setter?.kind === "rule" &&
        setter.declaration.value.trim().toLowerCase() === "revert-layer";
        round += 1
      ) {
        if (setter.declaration.important) {
          return { unseen: "an important revert-layer" };
        }
        const { layer } = setter.declaration.entry;
        while (
          setter?.kind === "rule" &&
          setter.declaration.entry.layer === layer
        ) {
          const off = offOf(setter.declaration.entry.number);
          if (!host.hasAttribute(off)) {
            host.setAttribute(off, "");
            offs.push(off);
          }
          const next = this.ruleAt(at, probe);
          if (
            next?.kind === "rule" &&
            next.declaration === setter.declaration
          ) {
            break;
          }
          setter = next;
        }
      }
    } finally {
      for (const off of offs) {
        host.removeAttribute(off);
      }
    }
    return setter;
  }

  /** A condition on `at` the read couldn't decide (WebKit's containers), under which a rule declaring one of `names` stands: why. */
  private undecidedAt(
    at: Element,
    names: readonly string[],
    longhand: boolean
  ): string | null {
    const marking = this.marks.get(at);
    const built = this.installed(at)?.built;
    if (!(marking && built) || marking.undecided.size === 0) {
      return null;
    }
    const asked = longhand ? [...names, "all"] : names;
    for (const [token, why] of marking.undecided) {
      const condition = built.conditions.find((one) => one.token === token);
      for (const name of asked) {
        for (const entry of condition?.entries.get(name) ?? []) {
          if (entry.copied && standsLoosely(at, entry, built.readFor)) {
            return `a container condition Tune can't decide (${why}) may set it`;
          }
        }
      }
    }
    return null;
  }

  /** Whether a copied rule declaring one of `names` stands on `at` by its selector alone (WebKit, where `at` is left unmarked): the read can't then name the one that wins. */
  private standsBySelector(
    at: Element,
    names: readonly string[],
    longhand: boolean
  ): boolean {
    const built = this.installed(at)?.built;
    if (!built) {
      return false;
    }
    const carried = new Set(keysOn(at, built.keys));
    const asked = longhand ? [...names, "all"] : names;
    return asked.some((name) =>
      (built.byName.get(name) ?? []).some(
        (entry) =>
          entry.copied &&
          entry.keys.some((key) => carried.has(key)) &&
          standsLoosely(at, entry, built.readFor)
      )
    );
  }

  /**
   * Why a winning rule can't be named where `@scope` proximity may decide
   * (Firefox and WebKit, whose probe sheets carry a scope as a token): the
   * cascade weighs proximity below specificity and above order, which a
   * flat rule can't carry, so the read decides only where a scoped rule is
   * the one copied rule standing at the winner's layer and importance.
   */
  private proximity(
    at: Element,
    winner: Declaration,
    probe: string,
    names: readonly string[],
    longhand: boolean
  ): string | null {
    const built = this.installed(at)?.built;
    if (!built || built.scoped.size === 0) {
      return null;
    }
    const { important } = winner;
    const rankOf = (entry: Entry) =>
      important ? entry.importantRank : entry.rank;
    const rank = rankOf(winner.entry);
    const why =
      "an @scope rule and another at its layer stand: the read can't weigh their proximity";
    if (winner.entry.scoped) {
      const host = probeHostOf(at);
      const off = offOf(winner.entry.number);
      const had = host.hasAttribute(off);
      host.setAttribute(off, "");
      const next = this.ruleAt(at, probe);
      if (!had) {
        host.removeAttribute(off);
      }
      return next?.kind === "rule" &&
        next.declaration.important === important &&
        rankOf(next.declaration.entry) === rank
        ? why
        : null;
    }
    const value = this.marks.get(at)?.value.split(" ") ?? [];
    const asked = longhand ? [...names, "all"] : names;
    for (const name of asked) {
      for (const entry of built.scoped.get(name) ?? []) {
        if (
          entry.copied &&
          rankOf(entry) === rank &&
          entry.scoped?.some(
            (one) => value.includes(one.token) && safeMatch(at, one.selector)
          )
        ) {
          return why;
        }
      }
    }
    return null;
  }

  /** Step 4: the holder and setter of `name`, walking up from `from`; the elements visited, in order. */
  walk(
    name: string,
    from: Element,
    bare: Element | null = null
  ): { link: Link; path: Element[]; unseen: string | null } {
    const path: Element[] = [];
    let handed: { handed?: Setter } = {};
    const none = (unseen: string | null = null) => ({
      link: { name, holder: null, setter: null, ...handed },
      path,
      unseen,
    });
    for (let at: Element | null = from; at;) {
      path.push(at);
      const step = this.stepAt(name, at, bare);
      if (step.kind === "held") {
        return {
          link: { name, holder: at, setter: step.setter, ...handed },
          path,
          unseen: null,
        };
      }
      if (step.kind !== "up") {
        return none(step.kind === "unseen" ? step.reason : null);
      }
      if (at === from && step.by) {
        handed = { handed: step.by };
      }
      at = flatParent(at);
    }
    return none();
  }

  /** Whether `at` carries the marks its probes answer by: its own, or, for `<html>` and `<body>`, their stand-ins'. */
  private standsMarked(at: Element): boolean {
    const installed = this.installed(at);
    return !installed || probeHostOf(at) !== at || installed.marks.has(at);
  }

  /** The rule that sets a probe's name on `at`, as the walk settles it: none, or why it can't be read (a condition left undecided there, a rule standing on an element Tune leaves unmarked, an important `revert-layer`). */
  private ruleStep(
    at: Element,
    probe: string,
    names: readonly string[],
    longhand: boolean
  ): Setter | null | { unseen: string } {
    const doubt = this.undecidedAt(at, names, longhand);
    if (doubt) {
      return { unseen: doubt };
    }
    if (!this.marks.get(at)?.unmarked) {
      // With no marks on it no probe answers there: what it reads as set by nothing was never asked.
      return this.standsMarked(at)
        ? this.settledAt(at, probe)
        : { unseen: "its marks came off as it was read" };
    }
    return this.standsBySelector(at, names, longhand)
      ? {
          unseen:
            "a rule may set it on an element WebKit's marking rule leaves unmarked",
        }
      : null;
  }

  /** What one element of the walk does with `name`: holds it by a setter, hands it to its parent, sets nothing, or can't be read (step 4). */
  private stepAt(
    name: string,
    at: Element,
    bare: Element | null
  ):
    | { kind: "held"; setter: Setter }
    | { kind: "up"; by?: Setter }
    | { kind: "none" }
    | { kind: "unseen"; reason: string } {
    if (!this.installed(at)) {
      return {
        kind: "unseen",
        reason: "its tree's probe sheet is not in place",
      };
    }
    const custom = name.startsWith("--");
    const names = custom
      ? [name]
      : [name, ...logicalNamesOf(name, this.flowAt(at))];
    const lost = this.uncopied(at, names, !custom);
    if (lost !== null) {
      return {
        kind: "unseen",
        reason: `a rule not copied (${lost}) may set it`,
      };
    }
    const probe = probeOf(name);
    const rule = this.ruleStep(at, probe, names, !custom);
    if (rule && "unseen" in rule) {
      return { kind: "unseen", reason: rule.unseen };
    }
    const inline =
      at === bare ? null : inlineIn(this.env.inlineOf(at), names, !custom);
    const setter = winnerOf(inline, rule);
    const near =
      setter?.kind === "rule"
        ? this.proximity(at, setter.declaration, probe, names, !custom)
        : null;
    if (near) {
      return { kind: "unseen", reason: near };
    }
    const inherits = this.inherits(name, at);
    if (setter) {
      const value = textOf(setter);
      if (!(value === "inherit" || (value === "unset" && inherits))) {
        return { kind: "held", setter };
      }
      return { kind: "up", by: setter };
    }
    return inherits ? { kind: "up" } : { kind: "none" };
  }

  /**
   * Step 6: a value settled away from `start` must compute at `start` what
   * it computes where it settled. Where Tune draws on an element of the
   * walk, the comparison starts above the highest one drawn (3.5a.6). Both
   * asked as this step finds the element: a value read before the marks went
   * on, under a pointer that has gone since, computed otherwise than its
   * setter with nothing of the pointer's left to say why, and a shadow the
   * read had settled was the agent's.
   */
  guard(start: Element, link: Link, path: Element[]): boolean {
    return (
      link.holder === start ||
      this.computesSame(start, link, path) ||
      this.pointerOn(start, link.name, path)
    );
  }

  /** Whether `link`'s value computes at `start` (above the highest element drawn on) what it computes where it settled. */
  private computesSame(start: Element, link: Link, path: Element[]): boolean {
    let from = start;
    const drawnAt = path.findLastIndex((one) => this.env.drawn(one, link.name));
    if (drawnAt >= 0) {
      const above = path[drawnAt + 1] ?? null;
      if (!above || above === link.holder) {
        return true;
      }
      from = above;
    }
    const installed = this.installed(start);
    if (!installed) {
      return false;
    }
    const doc = start.ownerDocument;
    const here = this.styleOf(from).getPropertyValue(link.name).trim();
    if (!link.holder) {
      const side = BORDER_WIDTH.exec(link.name)?.[1];
      if (side) {
        // A border width nothing sets computes from the side's style: 0 where it is none or hidden, else the
        // initial `medium`, which the reference element shows as its outline width (outline width is not zeroed).
        const style = this.styleOf(from)
          .getPropertyValue(`border-${side}-style`)
          .trim();
        const width =
          style === "none" || style === "hidden"
            ? "0px"
            : this.styleOf(installed.initial).getPropertyValue("outline-width");
        return here === width.trim();
      }
      if (CURRENTCOLOR_INITIAL.has(link.name)) {
        // `currentcolor` nothing overrides: each element's own colour (K2 finding 2).
        return here === this.styleOf(from).getPropertyValue("color").trim();
      }
    }
    const ref =
      link.holder ??
      (this.inherits(link.name, start)
        ? doc.documentElement
        : installed.initial);
    return here === this.styleOf(ref).getPropertyValue(link.name).trim();
  }

  /**
   * Whether a rule of a pick state (`:hover`) that declares `name` is in
   * effect on the walk now: the page computes the pointer's value there,
   * which the read, made at rest, never names, so a computed value can't
   * check it. Asked only where the computed values differ.
   */
  private pointerOn(start: Element, name: string, path: Element[]): boolean {
    const pointed = this.installed(start)?.built.pointed;
    if (!pointed || pointed.size === 0) {
      return false;
    }
    return pointerSets(
      pointed,
      [name, ...logicalNamesOf(name, this.flowAt(start))],
      [start, ...path]
    );
  }

  /** Step 7: the named rule still declares the name and still matches its holder. */
  live(link: Link): boolean {
    if (link.setter?.kind !== "rule" || !link.holder) {
      return true;
    }
    const { entry, name } = link.setter.declaration;
    return (
      entry.rule !== null &&
      declares(entry.rule.style, name) &&
      stands(link.holder, entry)
    );
  }

  /** One longhand's chain from `el`: the walk, then each variable hop at the element holding the link before it. */
  answer(el: Element, longhand: string): Answer {
    const links: Link[] = [];
    let start = el;
    let { link, path, unseen } = this.walk(longhand, el);
    for (let hop = 0; ; hop += 1) {
      const why = unseen ?? this.doubt(el, start, link, path, hop);
      if (why) {
        return { kind: "unseen", reason: why, links };
      }
      if (hop === 0 || link.setter) {
        links.push(link);
      }
      const next = hop === HOPS ? null : this.hop(link);
      if (next === null) {
        break;
      }
      if (next.kind === "untracked") {
        return {
          kind: "unseen",
          reason: `${next.token} is not tracked yet`,
          links,
        };
      }
      start = next.holder;
      ({ link, path, unseen } = this.walk(next.token, start));
    }
    return { kind: "chain", links };
  }

  /** What sets `name` on `el`, or on what hands it down: the walk alone, no variable followed; null where the read can't say. */
  link(el: Element, name: string): Link | null {
    const { link, path, unseen } = this.walk(name, el);
    return (unseen ?? this.doubt(el, el, link, path, 0)) ? null : link;
  }

  /** Why a link the walk settled can't be trusted (steps 6, 7, a cross-origin sheet); null for none. */
  private doubt(
    el: Element,
    start: Element,
    link: Link,
    path: Element[],
    hop: number
  ): string | null {
    if (!this.guard(start, link, path)) {
      return `${link.name} computes otherwise at ${hop === 0 ? "the element" : "the link"} than where the read settled it`;
    }
    if (!this.live(link)) {
      const installed = this.installed(start);
      if (installed) {
        installed.stale = true;
      }
      return "the named rule changed since the probe sheet was built";
    }
    const unread = this.installed(el)?.built.unread.length ?? 0;
    return hop === 0 && !link.setter && unread > 0 ? "cross-origin" : null;
  }

  /** Step 5: the variable a link's value is (one `var()`), to be read at the link's holder; null where its value is none; untracked where the probe sheet has no probe of it yet. */
  private hop(
    link: Link
  ):
    | { holder: Element; kind: "next"; token: string }
    | { kind: "untracked"; token: string }
    | null {
    const { holder, setter } = link;
    const token = setter && holder ? varOf(textOfRaw(setter)) : null;
    if (!(token && holder)) {
      return null;
    }
    if (!this.installed(holder)?.built.customs.has(token)) {
      this.wanted.push({ name: token, root: rootOf(holder) });
      return { kind: "untracked", token };
    }
    return { holder, kind: "next", token };
  }

  /** What sets each longhand on `el` itself, by the same order as the walk, inheritance aside. */
  own(el: Element): Map<string, Setter | null> {
    const out = new Map<string, Setter | null>();
    const style = this.env.inlineOf(el);
    for (const longhand of LONGHANDS) {
      const names = [longhand, ...logicalNamesOf(longhand, this.flowAt(el))];
      out.set(
        longhand,
        winnerOf(inlineIn(style, names, true), this.ruleOn(el, longhand))
      );
    }
    return out;
  }

  /** The rule that sets `longhand` on `el` itself, as the walk settles it; none on an element Tune leaves unmarked, or where the read can't say. */
  private ruleOn(el: Element, longhand: string): Setter | null {
    if (this.marks.get(el)?.unmarked) {
      return null;
    }
    const settled = this.settledAt(el, probeOf(longhand));
    return settled && "unseen" in settled ? null : settled;
  }

  /** The slot's outcome for each longhand on `el`, with `TRIAL` set to `token` there (3.2 g). */
  trial(el: Element, token: "n" | "i"): Map<string, Trial> {
    const out = new Map<string, Trial>();
    const style = this.env.inlineOf(el);
    const placed = this.env.installedOf(rootOf(el))?.built.slot?.placed;
    for (const longhand of LONGHANDS) {
      const won = this.ruleOn(el, longhand);
      const names = [longhand, ...logicalNamesOf(longhand, this.flowAt(el))];
      const inline = inlineIn(style, names, true);
      const slotted =
        won?.kind === "rule" && won.declaration.slot !== null
          ? won.declaration.slot
          : null;
      // An inline declaration beats a class's normal rule, and an important one beats every rule.
      if (inline?.kind === "inline" && (inline.important || token === "n")) {
        out.set(longhand, inline);
      } else if (slotted) {
        out.set(longhand, "slot");
      } else if (won && !(placed || beatsAnywhere(won, token))) {
        out.set(longhand, { by: won, kind: "untold" });
      } else {
        out.set(longhand, won);
      }
    }
    return out;
  }

  /** Forgets every element's computed style object: the next read of each recalculates what an attribute change dirtied. */
  fresh(): void {
    this.styles.clear();
  }
}

/** Each marked element's flow. */
const flowsIn = (marks: ReadonlyMap<Element, Marking>): Map<Element, Flow> =>
  new Map([...marks].map(([el, marking]) => [el, marking.flow]));

/** Marks `els`' chains, each element with its own root's keys, after the clean reads; what unmarks them. */
function mark(
  env: ReadEnv,
  els: readonly Element[]
): {
  chains: Map<Element, Element[]>;
  marks: Map<Element, Marking>;
  unmark: () => void;
} {
  const chains = new Map(els.map((el) => [el, chainOf(el)] as const));
  const marks = marksOf(env, chains.values());
  return { chains, marks, unmark: markAt(env, marks) };
}

/** An element a read marked, the install whose marks it carries, and the marks, given back once the read is over. */
interface Marked {
  el: Element;
  installed: Installed;
  marks: Marks;
}

/**
 * Marks each element of `marks` with its own root's keys in its build's
 * generation, its value the marking's: not `<html>` and `<body>`, whose
 * values go on their stand-ins (put back in place first), and not one
 * WebKit's rule leaves unmarked. Those another read marked are shared with
 * it (tune-cascade.ts `keepMarks`). What unmarks them; `marked` takes each
 * as it is marked.
 */
function markAt(
  env: ReadEnv,
  marks: ReadonlyMap<Element, Marking>,
  which: (marking: Marking) => boolean = () => true,
  marked: Marked[] = []
): () => void {
  const docs = new Set<Document>();
  for (const [at, marking] of marks) {
    const doc = at.ownerDocument;
    if (at === doc.documentElement || at === doc.body) {
      docs.add(doc);
    } else if (which(marking) && !marking.unmarked) {
      const installed = env.installedOf(rootOf(at));
      if (installed) {
        const kept = keepMarks(installed, at, marking.value);
        marked.push({ el: at, installed, marks: kept });
      }
    }
  }
  for (const doc of docs) {
    const installed = env.installedOf(doc);
    if (installed) {
      keepStandIns(doc);
      standValues(
        doc,
        installed.built.generation,
        marks.get(doc.documentElement)?.value ?? "lt",
        (doc.body && marks.get(doc.body)?.value) ?? "lt"
      );
    }
  }
  return () => {
    for (const { el, installed, marks: kept } of marked) {
      letMarks(installed, el, kept);
    }
  };
}

/**
 * The restyle the marks cause, left to the page: a cut, whose turn (the
 * slicer's: the chain at rest, and in WebKit the page's next frame, which
 * has heard the marks) styles them before the reads of the marked chain go
 * on, so no step of Tune's pays it. Paid by a read of the element in a step
 * of its own, it was 10.5 ms of a task in WebKit, the context menu's pick
 * with 400 rows more in dev; in the marking's own step before that, 10 to
 * 12 ms on a fresh page's first pick.
 */
function* restyled(): Steps<void> {
  yield CUT;
}

/**
 * Every longhand's answer for `el` (steps 1 to 7, 9), as steps a slicer
 * cuts apart: the clean reads, where the page's own pending style is paid;
 * each chain element's flow; then, in a task of their own, the marking and
 * its restyle ({@link restyled}), then the answers, one longhand a step. A
 * mark may stand while the answers go on in the next task: it sets only
 * the probes' custom properties, which nothing of the page reads, and the
 * steps unmark wherever they end, a newer pick's included. What Tune draws on
 * the element may stand: the answers read which rules win, which it doesn't
 * move, and compare a name's value only above what is drawn of it
 * ({@link Reader.guard}); the value of a name drawn is read at rest after
 * them (tune-rest.ts `readAtRestSteps`). What sets each
 * on each element of its chain itself ({@link ownSteps}) and the proofs'
 * reads (step 8, {@link proofSteps}) are tasks of their own.
 */
export function* readSteps(env: ReadEnv, el: Element): Steps<Read> {
  const answers = new Map<string, Answer>();
  // 1. Clean reads: the element's values at rest; the read began once no transition or animation that ends ran on its chain (tune-settled.ts `untilAtRest`).
  const clean = getComputedStyle(el);
  const values = new Map(LONGHANDS.map((one) => [one, shownOf(clean, one)]));
  yield;
  // Each chain element's flow and conditions, read clean.
  const { marks } = chainMarks(env, el);
  const flows = flowsIn(marks);
  // The marking restyles what it marks, and the answers read it: a task of their own.
  yield CUT;
  // 2. Mark: first, in a task of its own, the elements whose marks pay a debt of the page's own style (their subtrees resolved,
  // at most DEBT_BOUND elements), so the marking's own task never holds it; then the rest.
  const paying = [...marks.values()].some((one) => one.pays);
  const unpay = paying
    ? markAt(env, marks, (one) => one.pays)
    : () => undefined;
  let unmark = (): void => undefined;
  const reader = new Reader(env, marks);
  try {
    if (paying) {
      yield* restyled();
      paidAll(marks);
      yield CUT;
      reader.fresh();
    }
    unmark = markAt(env, marks, (one) => !one.pays);
    yield* restyled();
    for (const longhand of LONGHANDS) {
      answers.set(longhand, reader.answer(el, longhand));
      yield;
    }
  } finally {
    // 9. Unmark.
    unmark();
    unpay();
  }
  return {
    answers,
    classGone: new Map(),
    flows,
    owns: new Map(),
    runnersUp: new Map(),
    trials: new Map(),
    values,
    wanted: reader.wanted,
  };
}

/** What sets each longhand on each element of `el`'s chain itself, after the read, as steps a slicer cuts apart: each chain element's flow read clean, then, in a task of their own, the marking and its restyle ({@link restyled}), then one element's owns a step; into `said`. The marks come off wherever the steps end. */
export function* ownSteps(env: ReadEnv, el: Element, said: Read): Steps<void> {
  const { chain, marks } = chainMarks(env, el);
  // The marking restyles what it marks, and the reads that follow read it: a task of their own.
  yield CUT;
  const unmark = markAt(env, marks);
  const reader = new Reader(env, marks);
  try {
    yield* restyled();
    for (const at of chain) {
      if (env.installedOf(rootOf(at))) {
        said.owns.set(at, reader.own(at));
        yield;
      }
    }
  } finally {
    unmark();
  }
}

/**
 * Step 8, after the read, before the host is asked, as steps a slicer cuts
 * apart: each chain element's flow, read clean; then, in a task of their
 * own, the marking and its restyle ({@link restyled}), the slot's normal
 * rule tried where a write can stand (the element, and each element its
 * answers name as a holder), and each declaration that wins on the element
 * taken away for its runner-up, a pass a step; into `said`. What it sets
 * stands only on the probes' custom properties, and comes off wherever the
 * steps end.
 */
export function* proofSteps(
  env: ReadEnv,
  el: Element,
  said: Read
): Steps<void> {
  const { chain, marks } = chainMarks(env, el);
  // The marking restyles what it marks, and the reads that follow read it: a task of their own.
  yield CUT;
  const unmark = markAt(env, marks);
  const reader = new Reader(env, marks);
  try {
    yield* restyled();
    const holders = new Set<Element>([el]);
    for (const answer of said.answers.values()) {
      for (const link of answer.links) {
        if (link.holder) {
          holders.add(link.holder);
        }
      }
    }
    // Its normal rule only: a step whose class is `!important` is tried on a read of its own (readMany), rarely needed.
    finished(
      trialsSteps(
        reader,
        env,
        chain.filter((at) => holders.has(at)),
        said.trials,
        ["n"]
      )
    );
    yield;
    yield* runnersUpSteps(reader, el, said);
  } finally {
    unmark();
  }
}

/**
 * The longhands a rule of a pick state (`:hover`, `:active`) sets on the
 * element's walk now (the element, and where the longhand inherits, each
 * ancestor up to its holder): their computed values are the pointer's,
 * while the read, made at rest, names the setter at rest.
 */
export function pointedLonghands(
  env: ReadEnv,
  el: Element,
  said: Read
): string[] {
  const pointed = env.installedOf(rootOf(el))?.built.pointed;
  if (!pointed || pointed.size === 0) {
    return [];
  }
  const chain = chainOf(el);
  const flow = said.flows.get(el) ?? "lt";
  return [...said.answers].flatMap(([longhand, answer]) => {
    const names = [longhand, ...logicalNamesOf(longhand, flow)];
    if (!names.some((one) => pointed.has(one))) {
      return [];
    }
    const holder = answer.links[0]?.holder ?? null;
    const reach = inheritsLonghand(longhand)
      ? chain.slice(
          0,
          holder && chain.includes(holder)
            ? chain.indexOf(holder) + 1
            : chain.length
        )
      : [el];
    return pointerSets(pointed, names, reach) ? [longhand] : [];
  });
}

/** Whether a rule of a pick state declaring any of `names` stands on any of `els` now; `standing` keeps each rule's answer for these `els`, for a caller that asks of them again by other names. */
export const pointerSets = (
  pointed: ReadonlyMap<string, Entry[]>,
  names: readonly string[],
  els: readonly Element[],
  standing?: Map<Entry, boolean>
): boolean =>
  names.some((name) =>
    (pointed.get(name) ?? []).some((entry) => {
      const had = standing?.get(entry);
      if (had !== undefined) {
        return had;
      }
      const now = els.some((at) => stands(at, entry));
      standing?.set(entry, now);
      return now;
    })
  );

/** The slot's important rule tried on each element `said` tried its normal rule on (a step whose class is `!important`), in a task of its own; into `said`. */
export function readImportant(env: ReadEnv, said: Read): void {
  const targets = [...said.trials.keys()];
  for (const [at, reached] of readMany(env, targets, [], {
    off: null,
    trial: true,
  })) {
    const had = said.trials.get(at);
    if (had && reached.trials) {
      had.important = reached.trials.important;
    }
  }
}

/** One reach element read (3.5a.1, 4): its answers for the longhands asked, its own setters, its slot reads, its runner-up with rule `off` left out. */
export interface Reached {
  answers: Map<string, Answer>;
  owns: Map<string, Setter | null>;
  runnersUp: Map<string, Link>;
  /** Where a class is printed in the element's root, as its probe build stands (tune-cascade.ts `Built.slot`); null where it has no place told. */
  slot: Built["slot"];
  trials: Trials | null;
}

/** The page's debts a marking paid, once its restyle resolved them, told to their windows' trackers (listener-debts.ts): a later marking counts none of them. */
function paidAll(marks: ReadonlyMap<Element, Marking>): void {
  for (const [el, marking] of marks) {
    if (marking.pays) {
      debtsOf(el.ownerDocument.defaultView ?? window)?.paid(el);
    }
  }
}

/** How many groups of debts are paid in one frame of the page's ({@link payDebts}): each resolves 47 elements at most, 3 ms at WebKit's measured rate (tune-cascade.ts `DEBT_MS_PER_ELEMENT`), so three leave the frame room for its own drawing. */
const DEBT_GROUPS = 3;

/**
 * The page's debts that marking `els` would pay (tune-cascade.ts
 * `unmarkable`), paid ahead of a reading of them all at once (a drawing's
 * gate): each element of their chains that holds one marked, in groups
 * whose subtrees each fit one marking's {@link DEBT_BOUND}, {@link DEBT_GROUPS}
 * a turn: marked as those before them are unmarked, the restyle both cause
 * left to the page's next frame (the `turn` gives it), then each debt told
 * paid. One marking pays what fits its bound and leaves the rest unmarked,
 * so a gate's reading of many elements left most of them unread (WebKit's
 * dashboard: 59 of 102 `mark-box` buttons hold a late `pointerenter`
 * listener's debt, four elements each). One whose own subtree passes the
 * bound is left as any marking leaves it. False once `live` says no.
 */
export async function payDebts(
  env: ReadEnv,
  els: readonly Element[],
  live: () => boolean,
  turn: () => Promise<void> = nextTask
): Promise<boolean> {
  const groups = await sliced(debtGroupsSteps(env, els), live);
  if (groups === null) {
    return false;
  }
  let unmark = (): void => undefined;
  try {
    for (let at = 0; at < groups.length; at += DEBT_GROUPS) {
      if (!live()) {
        return false;
      }
      // Read before the last ones' marks come off, with the page's style clean; a group at a time, as one marking pays what fits its bound.
      const marks = new Map(
        groups
          .slice(at, at + DEBT_GROUPS)
          .flatMap((group) => [...marksOf(env, [group])])
      );
      unmark();
      unmark = markAt(env, marks, (one) => one.pays);
      // The marking's restyle, which resolves each debt's subtree, is the page's next frame's to style (the turn gives it the frame where it has changed): paid there, not read for in a task of Tune's. A read for it here was a restyle of 25 to 56 ms in WebKit, the context menu's every-use gate with 400 rows more in dev, a session row's mark each.
      await turn();
      paidAll(marks);
    }
  } finally {
    unmark();
  }
  if (groups.length > 0) {
    await turn();
  }
  return live();
}

/** The elements of `els`' chains that hold a debt marking them would pay ({@link payDebts}), in groups whose subtrees each fit one marking's {@link DEBT_BOUND}, as steps a slicer cuts apart: an element a step, each read of its style and its subtree's count, which a gate's batch of hundreds of elements made a task of 25 to 51 ms of in WebKit. */
function* debtGroupsSteps(
  env: ReadEnv,
  els: readonly Element[]
): Steps<Element[][]> {
  const groups: Element[][] = [];
  let left = 0;
  for (const el of new Set(els.flatMap(chainOf))) {
    yield;
    const doc = el.ownerDocument;
    // `<html>` and `<body>` are never marked: their stand-ins are.
    if (el === doc.documentElement || el === doc.body) {
      continue;
    }
    const built = env.installedOf(rootOf(el))?.built;
    const budget = { left: DEBT_BOUND, paid: [] as Element[] };
    if (!built || unmarkable(el, built, getComputedStyle, budget)) {
      continue;
    }
    const cost = DEBT_BOUND - budget.left;
    if (budget.paid.length === 0) {
      continue;
    }
    if (groups.length === 0 || cost > left) {
      groups.push([]);
      left = DEBT_BOUND;
    }
    groups.at(-1)?.push(el);
    left -= cost;
  }
  return groups;
}

/** Those of `els` WebKit's marking rule leaves unmarked once {@link payDebts} has paid what fits (tune-cascade.ts `unmarkable`): a debt whose own subtree passes the bound, or a frame whose listeners nothing of Tune's heard. A read answers for them from the selectors alone, or not at all. As steps a slicer cuts apart, an element a step. */
export function* unmarkedSteps(
  env: ReadEnv,
  els: readonly Element[]
): Steps<Element[]> {
  const out: Element[] = [];
  for (const el of els) {
    yield;
    const built = env.installedOf(rootOf(el))?.built;
    if (
      built &&
      unmarkable(el, built, getComputedStyle, { left: DEBT_BOUND })
    ) {
      out.push(el);
    }
  }
  return out;
}

/**
 * The marks a gate's batches hold from one to the next (a drawing's gate,
 * 3.5a.1): the chains of a write's reach share most of their elements (the
 * context menu's 109 rows, chains of about 20, mark 79 to 89 elements for
 * every 32 rows), and each mark costs its restyle (0.4 ms in WebKit), so a
 * batch marks only the elements no batch before it held, and they stand
 * until the gate lets the hold go ({@link releaseHold}). A read meanwhile
 * shares them (tune-cascade.ts `keepMarks`), and leaves them as it ends. A
 * rebuild of its root's sheets makes other marks, and a batch after it
 * marks that element again.
 */
export interface MarkHold {
  /** Each element held, with its marking, the install whose marks it carries, and those; none for one looked at that takes none. */
  readonly held: Map<
    Element,
    { installed: Installed; marking: Marking; marks: Marks | null }
  >;
}

/** A hold with nothing in it yet. */
export const newHold = (): MarkHold => ({ held: new Map() });

/** Whether the hold's marks stand on `el` now, put there under its root's install as it stands, or it was looked at under it and takes none. */
const inHold = (env: ReadEnv, hold: MarkHold, el: Element): boolean => {
  const one = hold.held.get(el);
  return one !== undefined && one.installed === env.installedOf(rootOf(el));
};

/**
 * `els`' chains marked and held ahead of a gate's reading of them in
 * batches (readMany with `hold`), `room` elements a turn: the page's next
 * frame, which the `turn` gives it, styles the marks, so no batch has any of
 * the marking to restyle. Marked in a batch's own task, their restyle was
 * 6.8 to 11 ms of it in WebKit with 400 rows more in dev. False once `live`
 * says no.
 */
export async function holdMarks(
  env: () => ReadEnv,
  els: readonly Element[],
  hold: MarkHold,
  room: number,
  live: () => boolean,
  turn: () => Promise<void>
): Promise<boolean> {
  const now = env();
  const all = [...new Set(els.flatMap(chainOf))].filter(
    (el) => !inHold(now, hold, el)
  );
  for (let at = 0; at < all.length; at += room) {
    markHeld(env(), all.slice(at, at + room), hold);
    await turn();
    if (!live()) {
      return false;
    }
  }
  return true;
}

/** Those of `els` the hold doesn't hold yet marked and held; each marked one's marking. */
function markHeld(
  env: ReadEnv,
  els: readonly Element[],
  hold: MarkHold
): Map<Element, Marking> {
  const fresh = marksOf(env, [els.filter((el) => !inHold(env, hold, el))]);
  const marked: Marked[] = [];
  markAt(env, fresh, () => true, marked);
  const byEl = new Map(marked.map((one) => [one.el, one.marks]));
  for (const [el, marking] of fresh) {
    const installed = env.installedOf(rootOf(el));
    if (!installed) {
      continue;
    }
    // Held under an install since rebuilt: its marks given back, these its own now.
    const had = hold.held.get(el);
    if (had?.marks) {
      letMarks(had.installed, el, had.marks);
    }
    hold.held.set(el, { installed, marking, marks: byEl.get(el) ?? null });
  }
  return fresh;
}

/** The markings of `els`' chains for a batch of a gate: those the hold holds, and any it doesn't (a rebuild of its root's sheets let them go) marked now and held. */
function heldMarks(
  env: ReadEnv,
  els: readonly Element[],
  hold: MarkHold
): Map<Element, Marking> {
  const chain = [...new Set(els.flatMap(chainOf))];
  const marks = markHeld(env, chain, hold);
  for (const el of chain) {
    const one = hold.held.get(el);
    if (!marks.has(el) && one) {
      marks.set(el, one.marking);
    }
  }
  return marks;
}

/** A gate's hold let go, `room` elements a turn: its need of each one's marks over, the restyle of those that come off paid in the `turn` after them. */
export async function releaseHold(
  hold: MarkHold,
  room: number,
  turn: () => Promise<void>
): Promise<void> {
  const all = [...hold.held].flatMap(([el, { installed, marks }]) =>
    marks ? [{ el, installed, marks }] : []
  );
  hold.held.clear();
  for (let at = 0; at < all.length; at += Math.max(1, room)) {
    for (const { el, installed, marks } of all.slice(at, at + room)) {
      letMarks(installed, el, marks);
    }
    await turn();
  }
}

/**
 * Many elements read in one task: every chain marked in one go, so the read
 * pays one recalculation; with `trial`, the slot tried on each; with `off`,
 * those rules left out of each for its runner-up, and with `gone`, every
 * rule of that class.
 */
export function readMany(
  env: ReadEnv,
  els: readonly Element[],
  longhands: readonly string[],
  options: ManyOptions
): Map<Element, Reached> {
  const { marks, unmark } = mark(env, els);
  try {
    return finished(readMarkedSteps(env, els, longhands, options, marks));
  } finally {
    unmark();
  }
}

/** What sets a longhand or a custom property on an element ({@link Reader.link}). */
export type AskLink = (el: Element, name: string) => Link | null;

/** `take`'s answer with `els`' chains marked in one go, a restyle whatever it asks: of any of `els`, or of what they stand in, by a cascade read for a drawing, which holds every rule and custom property they may lead to. */
export function askingOf<T>(
  env: ReadEnv,
  els: Iterable<Element>,
  take: (linkOf: AskLink) => T
): T {
  const { marks, unmark } = mark(env, [...new Set(els)]);
  const reader = new Reader(env, marks);
  try {
    return take((el, name) => reader.link(el, name));
  } finally {
    unmark();
  }
}

/** {@link readMany} for a batch of a gate's reach whose chains `hold` holds marked ({@link holdMarks}), as steps a slicer cuts apart: an element a step, and each round of attributes put on the elements cut from the reads after it, so its restyle is the page's next frame's ({@link restyled}). */
export const readHeldSteps = (
  env: ReadEnv,
  els: readonly Element[],
  longhands: readonly string[],
  options: ManyOptions,
  hold: MarkHold
): Steps<Map<Element, Reached>> =>
  readMarkedSteps(env, els, longhands, options, heldMarks(env, els, hold));

/** What a read of many elements is asked besides their answers ({@link readMany}). */
interface ManyOptions {
  /** The classes that go: past every rule of each. */
  gone?: readonly string[];
  off: readonly Entry[] | null;
  /** Whether the slot is tried on each. */
  trial?: boolean;
}

/** {@link askingOf} as steps a slicer cuts apart, of `el` and what it stands in: its chain marked, the marking's restyle left to the slicer's turn ({@link restyled}), then `take`'s, the marks taken off wherever the steps end. */
export function* askingSteps(
  env: ReadEnv,
  el: Element,
  take: (linkOf: AskLink) => Steps<void>
): Steps<void> {
  const { marks, unmark } = mark(env, [el]);
  try {
    yield* restyled();
    const reader = new Reader(env, marks);
    yield* take((at, name) => reader.link(at, name));
  } finally {
    unmark();
  }
  // The marks' taking off restyles the chain too: left to the turn, as the marking's was. Read on in the same step, a box measured after it paid that restyle, 18 to 40 ms in WebKit with 400 rows more in dev.
  yield* restyled();
}

/** Every element of `els` read with its chain's `marks` standing: each longhand's answer and what it owns, its debts told paid, then the slot tried on each and the runner-ups past `off`, where asked. An element a step; what a round puts on the elements comes off wherever the steps end. */
function* readMarkedSteps(
  env: ReadEnv,
  els: readonly Element[],
  longhands: readonly string[],
  options: ManyOptions,
  marks: ReadonlyMap<Element, Marking>
): Steps<Map<Element, Reached>> {
  const out = new Map<Element, Reached>();
  const reader = new Reader(env, marks);
  for (const el of els) {
    const answers = new Map<string, Answer>();
    for (const longhand of longhands) {
      answers.set(longhand, reader.answer(el, longhand));
    }
    out.set(el, {
      answers,
      owns: reader.own(el),
      runnersUp: new Map(),
      slot: env.installedOf(rootOf(el))?.built.slot ?? null,
      trials: null,
    });
    yield;
  }
  paidAll(marks);
  if (options.trial) {
    const trials = new Map<Element, Trials>();
    yield* trialsSteps(reader, env, els, trials, ["n", "i"]);
    for (const [el, one] of trials) {
      const reached = out.get(el);
      if (reached) {
        reached.trials = one;
      }
    }
  }
  if (options.off !== null) {
    yield* runnersUpOffSteps(
      reader,
      out,
      longhands,
      options.off,
      options.gone ?? []
    );
  }
  return out;
}

/** Each read element's runner-up for `longhands`, with rules `entries` left out of every one of them at once, and past the other rules the one that wins on it goes with: those Tailwind prints beside it, or every one of the classes `gone` ({@link pastOwnClassSteps}). */
function* runnersUpOffSteps(
  reader: Reader,
  out: Map<Element, Reached>,
  longhands: readonly string[],
  entries: readonly Entry[],
  gone: readonly string[]
): Steps<void> {
  const offs = entries.map(({ number }) => offOf(number));
  const winnerOn = ({ owns }: Reached, longhand: string): Entry | undefined => {
    const own = owns.get(longhand);
    return (
      entries.find(
        (one) => own?.kind === "rule" && own.declaration.entry === one
      ) ?? entries[0]
    );
  };
  try {
    for (const el of out.keys()) {
      for (const off of offs) {
        reader.hostOf(el)?.setAttribute(off, "");
      }
    }
    reader.fresh();
    yield* restyled();
    for (const [el, reached] of out) {
      for (const longhand of longhands) {
        keepRunnerUp(reader, el, longhand, null, reached.runnersUp);
      }
      yield;
    }
    yield* pastOwnClassSteps(
      reader,
      [...out].flatMap(([el, reached]) =>
        longhands.flatMap((longhand) => {
          const winner = winnerOn(reached, longhand);
          return winner
            ? [{ el, longhand, runnersUp: reached.runnersUp, winner }]
            : [];
        })
      ),
      (winner, other) =>
        gone.some((name) => ofClass(name, other)) || oneRule(winner, other)
    );
  } finally {
    for (const el of out.keys()) {
      for (const off of offs) {
        reader.hostOf(el)?.removeAttribute(off);
      }
    }
  }
}

/** Step 8a: the slot tried on each of `els` whose root has one, with each of its rules `tokens` names. */
function* trialsSteps(
  reader: Reader,
  env: ReadEnv,
  els: readonly Element[],
  trials: Map<Element, Trials>,
  tokens: readonly ("n" | "i")[]
): Steps<void> {
  const slotted = els.filter((at) =>
    Boolean(env.installedOf(rootOf(at))?.built.slot)
  );
  if (slotted.length === 0) {
    return;
  }
  try {
    for (const token of tokens) {
      for (const at of slotted) {
        reader.hostOf(at)?.setAttribute(TRIAL, token);
      }
      reader.fresh();
      yield* restyled();
      for (const at of slotted) {
        const had = trials.get(at) ?? {
          normal: new Map(),
          important: new Map(),
        };
        had[token === "n" ? "normal" : "important"] = reader.trial(at, token);
        trials.set(at, had);
        yield;
      }
    }
  } finally {
    for (const at of slotted) {
      reader.hostOf(at)?.removeAttribute(TRIAL);
    }
    reader.fresh();
  }
}

/**
 * Step 8b: each declaration that wins on `el` itself, taken away: a rule
 * left out of the element by its number, the element's style left out of
 * the walk. Rules share one pass where none of them declares a longhand
 * another of them wins (it could be that one's runner-up), so a pick pays
 * one recalculation of the element for most of them.
 */
function* runnersUpSteps(reader: Reader, el: Element, said: Read): Steps<void> {
  const { answers, classGone, runnersUp } = said;
  const byRule = new Map<number, { declares: Set<string>; wins: string[] }>();
  for (const [longhand, answer] of answers) {
    const [first] = answer.links;
    const setter =
      answer.kind === "chain" && first?.holder === el ? first.setter : null;
    if (setter?.kind === "inline") {
      keepRunnerUp(reader, el, longhand, el, runnersUp);
    } else if (setter) {
      const { entry } = setter.declaration;
      const had = byRule.get(entry.number) ?? {
        declares: declaredLonghands(entry),
        wins: [],
      };
      had.wins.push(longhand);
      byRule.set(entry.number, had);
    }
  }
  const host = reader.hostOf(el);
  for (const pass of passesOf(byRule)) {
    for (const number of pass) {
      host?.setAttribute(offOf(number), "");
    }
    reader.fresh();
    for (const number of pass) {
      for (const longhand of byRule.get(number)?.wins ?? []) {
        keepRunnerUp(reader, el, longhand, null, runnersUp);
      }
    }
    const asks = pass.flatMap((number) =>
      (byRule.get(number)?.wins ?? []).flatMap((longhand): OwnAsk[] => {
        const winner = answers.get(longhand)?.links[0]?.setter;
        return winner?.kind === "rule"
          ? [{ el, longhand, runnersUp, winner: winner.declaration.entry }]
          : [];
      })
    );
    finished(pastOwnClassSteps(reader, asks, oneRule));
    // A class of several rules (a plugin's, each under its own condition): what stands once the class is gone, past every one.
    const whole = asks.flatMap((ask): OwnAsk[] => {
      const next = runnersUp.get(ask.longhand);
      const name = classOf(ask.winner);
      if (!(
        name &&
        next?.setter?.kind === "rule" &&
        next.holder === el &&
        ofClass(name, next.setter.declaration.entry)
      )) {
        return [];
      }
      classGone.set(ask.longhand, next);
      return [{ ...ask, runnersUp: classGone }];
    });
    finished(
      pastOwnClassSteps(reader, whole, (winner, other) => {
        const name = classOf(winner);
        return name !== null && ofClass(name, other);
      })
    );
    for (const number of pass) {
      host?.removeAttribute(offOf(number));
    }
    yield;
  }
  reader.fresh();
}

/** One element's longhand whose runner-up is read past its winner's class. */
interface OwnAsk {
  el: Element;
  longhand: string;
  runnersUp: Map<string, Link>;
  winner: Entry;
}

/** Whether an ask's runner-up goes with its winner (`goes`): that rule left out of the element (once, though several of its longhands meet it), to read again. */
function leftOut(
  reader: Reader,
  ask: OwnAsk,
  passed: Map<Element, Set<number>>,
  goes: (winner: Entry, other: Entry) => boolean
): boolean {
  const link = ask.runnersUp.get(ask.longhand);
  const setter = link?.holder === ask.el ? link.setter : null;
  if (!(
    setter?.kind === "rule" && goes(ask.winner, setter.declaration.entry)
  )) {
    return false;
  }
  const { number } = setter.declaration.entry;
  const off = passed.get(ask.el) ?? new Set<number>();
  if (!off.has(number)) {
    off.add(number);
    passed.set(ask.el, off);
    reader.hostOf(ask.el)?.setAttribute(offOf(number), "");
  }
  return true;
}

/** How many more of one class's rules a runner-up read passes, at most. */
const OWN_RULES = 8;

const UTILITIES_LAYER = /^@layer\s+utilities$/u;
/** The class a selector begins with, as written. */
const LEAD_CLASS = /^\s*\.((?:\\.|[^\s.:#[\]>+~,()\\])+)/u;
const ESCAPED = /\\(.)/gu;

/** The class of a rule in Tailwind's utilities: the one its selector begins with, as the element carries it; null for any other rule. */
function classOf(entry: Entry): string | null {
  if (!entry.conditions.some((one) => UTILITIES_LAYER.test(one.trim()))) {
    return null;
  }
  const [, name] = (entry.nested[0] ?? entry.selector).match(LEAD_CLASS) ?? [];
  return name ? name.replace(ESCAPED, "$1") : null;
}

/** Whether a rule is of class `name`: its selector names it, so it goes with the class. */
const ofClass = (name: string, entry: Entry): boolean =>
  selectorHasClass(entry.whole, name);

/** Where a rule's declarations stand, outermost first, its own selector last. */
const standsIn = (entry: Entry): string[] =>
  entry.kind === "style" ? [...entry.path, entry.selector] : entry.path;

/** The group rule a build wraps a `color-mix()` in, after the plain value it prints for a browser without it (Tailwind's and Lightning CSS's polyfill). */
const COLOR_MIX_POLYFILL =
  /^@supports\s*\(\s*color:\s*color-mix\(in lab,\s*red,\s*red\)\s*\)$/u;

/** Whether two rules are one declaration as a build prints it: `a` its `color-mix()`, `b` the plain value printed before it. */
const polyfilled = (a: Entry, b: Entry): boolean => {
  const within = standsIn(a);
  const plain = within.filter((one) => !COLOR_MIX_POLYFILL.test(one.trim()));
  return (
    plain.length < within.length && plain.join("\0") === standsIn(b).join("\0")
  );
};

/** Two rules of one utility class, printed apart: in Tailwind's utilities, at the same place (the same selector made whole, in the same group rules), or a value and its polyfill ({@link polyfilled}), wherever they stand. */
const oneRule = (a: Entry, b: Entry): boolean =>
  polyfilled(a, b) ||
  (a.conditions.some((one) => UTILITIES_LAYER.test(one.trim())) &&
    a.whole === b.whole &&
    a.path.join("\0") === b.path.join("\0"));

/**
 * A class's runner-up is past every rule of the class: a plugin prints its
 * own rule for a class beside Tailwind core's (`.p-space-2` as
 * super-corners' `calc(var(--spacing) * 2)` and core's
 * `var(--spacing-space-2)`, two rules in the utilities layer with one
 * selector), and one of them taken away leaves the other. Each further
 * rule that goes with the winner is left out in turn, on every element at
 * once (one recalculation a round, left to the page's frame where the steps are cut), until each runner-up is another's: the
 * rules Tailwind printed beside it ({@link oneRule}) where a declaration
 * goes, so a project utility's other declarations (its body's other
 * classes, each under its own variants) are runner-ups, and every rule of
 * the class ({@link ofClass}) where the class itself does.
 */
function* pastOwnClassSteps(
  reader: Reader,
  asks: readonly OwnAsk[],
  goes: (winner: Entry, other: Entry) => boolean
): Steps<void> {
  const passed = new Map<Element, Set<number>>();
  let open = [...asks];
  try {
    for (let round = 0; round < OWN_RULES && open.length > 0; round += 1) {
      const next = open.filter((ask) => leftOut(reader, ask, passed, goes));
      if (next.length > 0) {
        reader.fresh();
        yield* restyled();
        for (const ask of next) {
          ask.runnersUp.delete(ask.longhand);
          keepRunnerUp(reader, ask.el, ask.longhand, null, ask.runnersUp);
          yield;
        }
      }
      open = next;
    }
  } finally {
    for (const [el, numbers] of passed) {
      for (const number of numbers) {
        reader.hostOf(el)?.removeAttribute(offOf(number));
      }
    }
    if (passed.size > 0) {
      reader.fresh();
    }
  }
}

/** `longhand`'s runner-up on `el` as the walk finds it now, kept where it is seen; `bare`'s style left out. */
function keepRunnerUp(
  reader: Reader,
  el: Element,
  longhand: string,
  bare: Element | null,
  runnersUp: Map<string, Link>
): void {
  const { link, unseen } = reader.walk(longhand, el, bare);
  if (!unseen) {
    runnersUp.set(longhand, link);
  }
}

/** The winning rules grouped into passes: rules share one where none declares a longhand another of them wins. */
function passesOf(
  byRule: Map<number, { declares: Set<string>; wins: string[] }>
): number[][] {
  const apart = (a: number, b: number): boolean => {
    const one = byRule.get(a);
    const two = byRule.get(b);
    return (
      one !== undefined &&
      two !== undefined &&
      !one.wins.some((longhand) => two.declares.has(longhand)) &&
      !two.wins.some((longhand) => one.declares.has(longhand))
    );
  };
  const passes: number[][] = [];
  for (const number of byRule.keys()) {
    const pass = passes.find((one) =>
      one.every((other) => apart(number, other))
    );
    if (pass) {
      pass.push(number);
    } else {
      passes.push([number]);
    }
  }
  return passes;
}

/** The physical longhands a rule's declarations reach in some flow (`all` reaches every one). */
function declaredLonghands(entry: Entry): Set<string> {
  const out = new Set<string>();
  const style = entry.rule?.style;
  for (let at = 0; style && at < style.length; at += 1) {
    const name = style.item(at);
    if (name === "all") {
      return new Set(LONGHANDS);
    }
    for (const flow of FLOWS) {
      const physical = physicalOf(name, flow) ?? name;
      out.add(physical);
    }
  }
  return out;
}
