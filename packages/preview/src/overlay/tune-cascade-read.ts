/**
 * The cascade read (Tune plan v3 §3.2 c), one task, no stylesheet change:
 *
 * 1. While style is clean: the element's computed values and each chain
 *    element's flow token.
 * 2. Mark the chain: each element from the picked one up its flat tree
 *    (a slotted element's slot, a shadow root's host) to below `<body>`,
 *    with the marking attribute of each key its probe rules are filed under.
 * 3. Read probes: the first read pays one recalculation of the marked
 *    elements; every later read on the chain or on `<html>`/`<body>` is
 *    free.
 * 4. Walk up per longhand: inline `!important`, then a probe naming an
 *    `!important` declaration, then inline, then the probe; what wins is
 *    read by its value (`inherit`, or `unset` on an inheriting name, hands
 *    on to the parent; an inline `revert-layer` takes the probe's answer; an
 *    inline `revert` is as if nothing set it); nothing there goes to the
 *    parent where the name inherits.
 * 5. Variable hops, read at the element holding the previous link.
 * 6. The guard: a value settled away from where its walk began must
 *    compute there what it computes where it settled.
 * 7. The live check: the named rule still declares the name and the holder
 *    still matches it.
 * 8. The proofs' reads (3.2 a.10, d): the slot tried on the chain, and each
 *    winning rule left out of the element in turn for its runner-up.
 * 9. Unmark.
 */

import { isA } from "@cawco/core/realm";
import {
  type Declaration,
  declaredText,
  type Entry,
  flowTokenOf,
  type Installed,
  type Root,
} from "./tune-cascade";
import {
  ANY_KEY,
  CURRENTCOLOR_INITIAL,
  classKey,
  FLOWS,
  type Flow,
  idKey,
  inheritsLonghand,
  LONGHANDS,
  logicalNamesOf,
  markOf,
  offOf,
  physicalOf,
  probeOf,
  ROOT_MARK,
  TRIAL,
  tagKey,
  varOf,
} from "./tune-cascade-names";
import { safeMatch, selectorHasClass } from "./tune-cascade-selectors";
import { CUT, type Steps } from "./tune-slices";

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

/** What the slot gives a longhand on one element (3.2 g): it wins, or what beats it. */
type Trial = "slot" | Setter | null;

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
  /** Each chain element's slot reads, where the element's root has a utilities block. */
  trials: Map<Element, Trials>;
  /** What the element computed for each longhand before it was marked. */
  values: Map<string, string>;
  /** Custom properties a hop met that its root's closure missed: the next build tracks them. */
  wanted: { name: string; root: Root }[];
}

export interface ReadEnv {
  /** Whether Tune draws `name` on `el` now. */
  drawn: (el: Element, name: string) => boolean;
  /** An element's inline style as the page set it: where Tune drew on it (3.5a.6), the one it replaced; undefined where none stands. */
  inlineOf: (el: Element) => CSSStyleDeclaration | undefined;
  /** The probe sheet standing fresh for a root (tune-cascade.ts `Cascade.fresh`). */
  installedOf: (root: Root) => Installed | null;
}

/** An element's parent in the flat tree: a slotted element's slot, a shadow root's child's host. */
export const flatParent = (el: Element): Element | null => {
  if (el.assignedSlot) {
    return el.assignedSlot;
  }
  if (el.parentElement) {
    return el.parentElement;
  }
  const up = el.parentNode;
  return up && isA(up, "ShadowRoot") ? up.host : null;
};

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
const textOfRaw = (setter: Setter): string =>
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

/** The keys an element carries that some probe rule of its root is filed under. */
function keysOn(el: Element, keys: ReadonlySet<string>): string[] {
  const out = [ANY_KEY];
  const tag = tagKey(el.localName);
  if (keys.has(tag)) {
    out.push(tag);
  }
  if (el.id && keys.has(idKey(el.id))) {
    out.push(idKey(el.id));
  }
  for (const one of el.classList) {
    const key = classKey(one);
    if (keys.has(key)) {
      out.push(key);
    }
  }
  return out;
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

class Reader {
  private readonly styles = new Map<Element, CSSStyleDeclaration>();
  readonly wanted: { name: string; root: Root }[] = [];

  private readonly env: ReadEnv;
  private readonly flows: Map<Element, Flow>;

  constructor(env: ReadEnv, flows: Map<Element, Flow>) {
    this.env = env;
    this.flows = flows;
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
    return this.flows.get(el) ?? "lt";
  }

  inherits(name: string, el: Element): boolean {
    return name.startsWith("--")
      ? !this.installed(el)?.built.nonInheriting.has(name)
      : inheritsLonghand(name);
  }

  /** A rule that could not be copied and that may set `names` on `el`: of its own root, or a `:host` rule of its shadow root, or a `::slotted` rule of its slot's. */
  private uncopied(
    el: Element,
    names: readonly string[],
    longhand: boolean
  ): Entry | null {
    const asked = longhand ? [...names, "all"] : names;
    const own = this.installed(el)?.built.notCopied;
    for (const name of asked) {
      for (const entry of own?.get(name) ?? []) {
        // Its selector alone, scopes not tested: a rule that can't be copied may stand under a scope this
        // read can't evaluate either, so over-matching is the safe side.
        if (entry.whole.includes(":scope") || safeMatch(el, entry.whole)) {
          return entry;
        }
      }
    }
    const inner = [el.shadowRoot, el.assignedSlot?.getRootNode()]
      .filter(
        (one): one is ShadowRoot => Boolean(one) && isA(one, "ShadowRoot")
      )
      .map((one) => this.env.installedOf(one)?.built.notCopied);
    for (const map of inner) {
      for (const name of asked) {
        const found = map?.get(name)?.[0];
        if (found) {
          return found;
        }
      }
    }
    return null;
  }

  /** The probe's setter of `name` on `at`: its declaration, or none. */
  private ruleAt(at: Element, probe: string): Setter | null {
    const installed = this.installed(at);
    if (!installed) {
      return null;
    }
    const raw = this.styleOf(at).getPropertyValue(probe).trim();
    const id = Number.parseInt(raw, 10);
    const declaration = id > 0 ? installed.built.declarations[id - 1] : null;
    return declaration ? { kind: "rule", declaration } : null;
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
    if (lost) {
      return {
        kind: "unseen",
        reason: `a rule not copied (${lost.reason}) may set it`,
      };
    }
    const inline =
      at === bare ? null : inlineIn(this.env.inlineOf(at), names, !custom);
    const setter = winnerOf(inline, this.ruleAt(at, probeOf(name)));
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
   * walk, the comparison starts above the highest one drawn (3.5a.6).
   */
  guard(start: Element, link: Link, path: Element[], before?: string): boolean {
    return (
      link.holder === start ||
      this.computesSame(start, link, path, before) ||
      this.pointerOn(start, link.name, path)
    );
  }

  /** Whether `link`'s value computes at `start` (above the highest element drawn on) what it computes where it settled. */
  private computesSame(
    start: Element,
    link: Link,
    path: Element[],
    before?: string
  ): boolean {
    let from = start;
    let clean = before;
    const drawnAt = path.findLastIndex((one) => this.env.drawn(one, link.name));
    if (drawnAt >= 0) {
      const above = path[drawnAt + 1] ?? null;
      if (!above || above === link.holder) {
        return true;
      }
      from = above;
      clean = undefined;
    }
    const installed = this.installed(start);
    if (!installed) {
      return false;
    }
    const doc = start.ownerDocument;
    const here = (
      clean ?? this.styleOf(from).getPropertyValue(link.name)
    ).trim();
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
  answer(el: Element, longhand: string, before: string | undefined): Answer {
    const links: Link[] = [];
    let start = el;
    let { link, path, unseen } = this.walk(longhand, el);
    for (let hop = 0; ; hop += 1) {
      const why = unseen ?? this.doubt(el, start, link, path, hop, before);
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

  /** Why a link the walk settled can't be trusted (steps 6, 7, a cross-origin sheet); null for none. */
  private doubt(
    el: Element,
    start: Element,
    link: Link,
    path: Element[],
    hop: number,
    before: string | undefined
  ): string | null {
    if (!this.guard(start, link, path, hop === 0 ? before : undefined)) {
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
        winnerOf(
          inlineIn(style, names, true),
          this.ruleAt(el, probeOf(longhand))
        )
      );
    }
    return out;
  }

  /** The slot's outcome for each longhand on `el`, with `TRIAL` set to `token` there (3.2 g). */
  trial(el: Element, token: "n" | "i"): Map<string, Trial> {
    const out = new Map<string, Trial>();
    const style = this.env.inlineOf(el);
    for (const longhand of LONGHANDS) {
      const won = this.ruleAt(el, probeOf(longhand));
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

/** Each element of `chains` with its flow, read clean: before it is marked. */
function flowsOf(chains: Iterable<readonly Element[]>): Map<Element, Flow> {
  const flows = new Map<Element, Flow>();
  for (const chain of chains) {
    for (const at of chain) {
      if (!flows.has(at)) {
        flows.set(at, flowTokenOf(at));
      }
    }
  }
  return flows;
}

/** Marks `els`' chains, each element with its own root's keys, after the clean reads of their flow; what unmarks them. */
function mark(
  env: ReadEnv,
  els: readonly Element[]
): {
  chains: Map<Element, Element[]>;
  flows: Map<Element, Flow>;
  unmark: () => void;
} {
  const chains = new Map(els.map((el) => [el, chainOf(el)] as const));
  const flows = flowsOf(chains.values());
  return { chains, flows, unmark: markAt(env, flows) };
}

/** Marks each element of `flows` with its own root's keys, at its flow; what unmarks them. */
function markAt(env: ReadEnv, flows: ReadonlyMap<Element, Flow>): () => void {
  const marked: [Element, string][] = [];
  for (const [at, flow] of flows) {
    const installed = env.installedOf(rootOf(at));
    // An element with the root mark (`<html>`, `<body>`, a pinned size container) has every probe on already.
    if (!installed || at.hasAttribute(ROOT_MARK)) {
      continue;
    }
    for (const key of keysOn(at, installed.built.keys)) {
      const name = markOf(key);
      at.setAttribute(name, flow);
      marked.push([at, name]);
    }
  }
  return () => {
    for (const [at, name] of marked) {
      at.removeAttribute(name);
    }
  };
}

/**
 * The restyle the marks cause, paid by a read of `el`'s style in a step of
 * its own: the reads of the marked chain go on in the steps after it, which
 * a slicer may put in the next task (a fresh page's first pick in WebKit
 * with 400 rows more paid the marking, its restyle and the first answer in
 * one step of 10 to 12 ms).
 */
function* restyled(reader: Reader, el: Element): Steps<void> {
  reader.styleOf(el).getPropertyValue("display");
  yield;
}

/**
 * Every longhand's answer for `el` (steps 1 to 7, 9), as steps a slicer
 * cuts apart: the clean reads, where the page's own pending style is paid;
 * each chain element's flow; then, in a task of their own, the marking and
 * its restyle ({@link restyled}), then the answers, one longhand a step. A
 * mark may stand while the answers go on in the next task: it sets only
 * the probes' custom properties, which nothing of the page reads, and the
 * steps unmark wherever they end, a newer pick's included. What sets each
 * on each element of its chain itself ({@link ownSteps}) and the proofs'
 * reads (step 8, {@link proofSteps}) are tasks of their own.
 */
export function* readSteps(env: ReadEnv, el: Element): Steps<Read> {
  const answers = new Map<string, Answer>();
  // 1. Clean reads: the element's values at rest; the read began once no transition or animation that ends ran on its chain (tune-settled.ts `untilAtRest`).
  const clean = getComputedStyle(el);
  const before = new Map(
    LONGHANDS.map((one) => [one, clean.getPropertyValue(one)])
  );
  yield;
  // Each chain element's flow, read clean.
  const flows = flowsOf([chainOf(el)]);
  // The marking restyles what it marks, and the answers read it: a task of their own.
  yield CUT;
  // 2. Mark.
  const unmark = markAt(env, flows);
  const reader = new Reader(env, flows);
  try {
    yield* restyled(reader, el);
    for (const longhand of LONGHANDS) {
      answers.set(longhand, reader.answer(el, longhand, before.get(longhand)));
      yield;
    }
  } finally {
    // 9. Unmark.
    unmark();
  }
  return {
    answers,
    classGone: new Map(),
    flows,
    owns: new Map(),
    runnersUp: new Map(),
    trials: new Map(),
    values: before,
    wanted: reader.wanted,
  };
}

/** What sets each longhand on each element of `el`'s chain itself, after the read, as steps a slicer cuts apart: each chain element's flow read clean, then, in a task of their own, the marking and its restyle ({@link restyled}), then one element's owns a step; into `said`. The marks come off wherever the steps end. */
export function* ownSteps(env: ReadEnv, el: Element, said: Read): Steps<void> {
  const chain = chainOf(el);
  const flows = flowsOf([chain]);
  // The marking restyles what it marks, and the reads that follow read it: a task of their own.
  yield CUT;
  const unmark = markAt(env, flows);
  const reader = new Reader(env, flows);
  try {
    yield* restyled(reader, el);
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
  const chain = chainOf(el);
  const flows = flowsOf([chain]);
  // The marking restyles what it marks, and the reads that follow read it: a task of their own.
  yield CUT;
  const unmark = markAt(env, flows);
  const reader = new Reader(env, flows);
  try {
    yield* restyled(reader, el);
    const holders = new Set<Element>([el]);
    for (const answer of said.answers.values()) {
      for (const link of answer.links) {
        if (link.holder) {
          holders.add(link.holder);
        }
      }
    }
    // Its normal rule only: a step whose class is `!important` is tried on a read of its own (readMany), rarely needed.
    trialsOn(
      reader,
      env,
      chain.filter((at) => holders.has(at)),
      said.trials,
      ["n"]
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
  trials: Trials | null;
}

/**
 * Many elements read at once (a drawing's gate, 3.5a.1): every chain marked
 * in one go, so the batch pays one recalculation; with `trial`, the slot
 * tried on each; with `off`, those rules left out of each for its
 * runner-up, and with `gone`, every rule of that class.
 */
export function readMany(
  env: ReadEnv,
  els: readonly Element[],
  longhands: readonly string[],
  options: {
    gone?: string | null;
    off: readonly Entry[] | null;
    trial: boolean;
  }
): Map<Element, Reached> {
  const out = new Map<Element, Reached>();
  const { flows, unmark } = mark(env, els);
  const reader = new Reader(env, flows);
  try {
    for (const el of els) {
      const answers = new Map<string, Answer>();
      for (const longhand of longhands) {
        answers.set(longhand, reader.answer(el, longhand, undefined));
      }
      out.set(el, {
        answers,
        owns: reader.own(el),
        runnersUp: new Map(),
        trials: null,
      });
    }
    if (options.trial) {
      const trials = new Map<Element, Trials>();
      trialsOn(reader, env, els, trials, ["n", "i"]);
      for (const [el, one] of trials) {
        const reached = out.get(el);
        if (reached) {
          reached.trials = one;
        }
      }
    }
    if (options.off !== null) {
      runnersUpOff(reader, out, longhands, options.off, options.gone ?? null);
    }
  } finally {
    unmark();
  }
  return out;
}

/** Each read element's runner-up for `longhands`, with rules `entries` left out of every one of them at once, and past the other rules the one that wins on it goes with: those Tailwind prints beside it, or every one of class `gone` ({@link pastOwnClass}). */
function runnersUpOff(
  reader: Reader,
  out: Map<Element, Reached>,
  longhands: readonly string[],
  entries: readonly Entry[],
  gone: string | null
): void {
  const offs = entries.map(({ number }) => offOf(number));
  for (const el of out.keys()) {
    for (const off of offs) {
      el.setAttribute(off, "");
    }
  }
  const winnerOn = ({ owns }: Reached, longhand: string): Entry | undefined => {
    const own = owns.get(longhand);
    return (
      entries.find(
        (one) => own?.kind === "rule" && own.declaration.entry === one
      ) ?? entries[0]
    );
  };
  reader.fresh();
  for (const [el, reached] of out) {
    for (const longhand of longhands) {
      keepRunnerUp(reader, el, longhand, null, reached.runnersUp);
    }
  }
  pastOwnClass(
    reader,
    [...out].flatMap(([el, reached]) =>
      longhands.flatMap((longhand) => {
        const winner = winnerOn(reached, longhand);
        return winner
          ? [{ el, longhand, runnersUp: reached.runnersUp, winner }]
          : [];
      })
    ),
    gone ? (_, other) => ofClass(gone, other) : oneRule
  );
  for (const el of out.keys()) {
    for (const off of offs) {
      el.removeAttribute(off);
    }
  }
}

/** Step 8a: the slot tried on each of `els` whose root has one, with each of its rules `tokens` names. */
function trialsOn(
  reader: Reader,
  env: ReadEnv,
  els: readonly Element[],
  trials: Map<Element, Trials>,
  tokens: readonly ("n" | "i")[]
): void {
  const slotted = els.filter((at) =>
    Boolean(env.installedOf(rootOf(at))?.built.slot)
  );
  if (slotted.length === 0) {
    return;
  }
  for (const token of tokens) {
    for (const at of slotted) {
      at.setAttribute(TRIAL, token);
    }
    reader.fresh();
    for (const at of slotted) {
      const had = trials.get(at) ?? { normal: new Map(), important: new Map() };
      had[token === "n" ? "normal" : "important"] = reader.trial(at, token);
      trials.set(at, had);
    }
  }
  for (const at of slotted) {
    at.removeAttribute(TRIAL);
  }
  reader.fresh();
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
  for (const pass of passesOf(byRule)) {
    for (const number of pass) {
      el.setAttribute(offOf(number), "");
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
    pastOwnClass(reader, asks, oneRule);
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
    pastOwnClass(reader, whole, (winner, other) => {
      const name = classOf(winner);
      return name !== null && ofClass(name, other);
    });
    for (const number of pass) {
      el.removeAttribute(offOf(number));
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
    ask.el.setAttribute(offOf(number), "");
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
 * once (one recalculation a round), until each runner-up is another's: the
 * rules Tailwind printed beside it ({@link oneRule}) where a declaration
 * goes, so a project utility's other declarations (its body's other
 * classes, each under its own variants) are runner-ups, and every rule of
 * the class ({@link ofClass}) where the class itself does.
 */
function pastOwnClass(
  reader: Reader,
  asks: readonly OwnAsk[],
  goes: (winner: Entry, other: Entry) => boolean
): void {
  const passed = new Map<Element, Set<number>>();
  let open = [...asks];
  for (let round = 0; round < OWN_RULES && open.length > 0; round += 1) {
    const next = open.filter((ask) => leftOut(ask, passed, goes));
    if (next.length > 0) {
      reader.fresh();
      for (const ask of next) {
        ask.runnersUp.delete(ask.longhand);
        keepRunnerUp(reader, ask.el, ask.longhand, null, ask.runnersUp);
      }
    }
    open = next;
  }
  for (const [el, numbers] of passed) {
    for (const number of numbers) {
      el.removeAttribute(offOf(number));
    }
  }
  if (passed.size > 0) {
    reader.fresh();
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
