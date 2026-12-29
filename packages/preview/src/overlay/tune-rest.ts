/**
 * What an element computes at rest. The pointer that picks it stands on it,
 * so a pick state (`:hover`, `:active`) may hold on it or on what it stands
 * in, and what it computes then is the pointer's, while the read
 * (tune-cascade-read.ts) names what sets each value at rest. The value
 * shown is the one that setter gives.
 *
 * The pointer moves a value in two ways, and both are read here:
 * - a rule of a pick state sets it (`hover:bg-ui-2`);
 * - what its own declaration reads is moved: `currentcolor`, where
 *   `hover:text-tx` sets the colour (an outline or a border nothing sets is
 *   one); a length of the font (`0.5em`); a custom property, or one that
 *   reads it (`hover:shadow-md` sets `--tw-shadow`).
 *
 * Either is computed from the setter at rest, where it is held, in a box
 * like its holder (tune-outside.ts) that is handed everything the value
 * reads as it is at rest.
 *
 * The pointer comes and goes while a pick is read (Tune's own marks end the
 * hover as they land under it), so whether it moves a value is asked in the
 * very step that reads the element, never in one before: a value read under
 * the pointer and asked about once it had gone was kept as the resting one.
 *
 * What Tune draws on the element moves a value too, and is told the same
 * way: with a padding taken off for the read, an element picked again while
 * it stood drawn laid the page out and walked its every layer in one task
 * (13 to 21 ms in WebKit with 400 rows more). Only a value no box can say
 * (`auto`, a percentage, one the read didn't settle) is read off the element
 * with the drawing off.
 */

import { FLOWS } from "@cawco/core/flow";
import { styleOf } from "@cawco/core/realm";
import { type Built, type Entry, type Root, readsIn } from "./tune-cascade";
import {
  CURRENTCOLOR_INITIAL,
  inheritsLonghand,
  logicalNamesOf,
  shownOf,
} from "./tune-cascade-names";
import {
  type Answer,
  type AskLink,
  askingSteps,
  chainOf,
  type Link,
  pointedLonghands,
  pointerSets,
  type Read,
  type ReadEnv,
  rootOf,
} from "./tune-cascade-read";
import {
  boxLike,
  declareOn,
  HANDED,
  isAlike,
  measureNodeIn,
  ofPlace,
} from "./tune-outside";
import type { Steps } from "./tune-slices";

const CURRENT_COLOR = /\bcurrentcolor\b/iu;
/** A length of the element's font. */
const OF_FONT = /\d(?:em|ex|cap|ch|ic|lh)\b/u;
const LINE_WIDTH = /^(border-(?:top|right|bottom|left)|outline)-width$/u;

/** A declaration to compute for one of its longhands (a shorthand's, a logical name's). */
export interface Declared {
  declared: string;
  longhand: string;
  text: string;
}

/** Whether a longhand is the element's colour wherever its declaration names none: a line's (`border: 0 solid` sets it back to `currentcolor`), a shadow layer's. */
const takesColor = (longhand: string): boolean =>
  CURRENTCOLOR_INITIAL.has(longhand) || longhand === "box-shadow";

/** A value as what it reads is asked: its text, and the longhand it is of. */
export type RestAsk = Pick<Declared, "longhand" | "text">;

/** Each name the pointer was found to move, as it is at rest; null where no read can tell it. */
export type Handed = ReadonlyMap<string, string | null>;

/** A custom property the pointer moves that no probe reads yet: told once the next build tracks it. */
export interface Untracked {
  name: string;
  root: Root;
}

/** What a value reads of the element it stands on: its custom properties, its colour, its font's size. */
const readsOf = ({ longhand, text }: RestAsk): string[] => [
  ...readsIn(text),
  ...(takesColor(longhand) || CURRENT_COLOR.test(text) ? ["color"] : []),
  ...(OF_FONT.test(text) ? ["font-size"] : []),
];

/** Every custom property whose value `name` reaches: itself, and each that reads one it reaches. */
function madeOf(built: Built, name: string): Set<string> {
  const met = new Set([name]);
  // A set's walk reaches what is added on the way.
  for (const one of met) {
    for (const by of built.reads.get(one) ?? []) {
      if (by.startsWith("--")) {
        met.add(by);
      }
    }
  }
  return met;
}

/** For each custom property, those a rule of a pick state sets that its value is made of: once for a build. */
const fedKept = new WeakMap<Built, Map<string, string[]>>();
function fedOf(built: Built): Map<string, string[]> {
  let fed = fedKept.get(built);
  if (!fed) {
    fed = new Map();
    for (const pointed of built.pointed.keys()) {
      for (const one of pointed.startsWith("--")
        ? madeOf(built, pointed)
        : []) {
        fed.set(one, [...(fed.get(one) ?? []), pointed]);
      }
    }
    fedKept.set(built, fed);
  }
  return fed;
}

/** Declarations computed as `holder` resolves them, each on a node of its own in one box like it, under the line styles it has (a width its style hides is 0): each longhand's value; `handed` what the box has otherwise than the holder has now. */
export function measuredAt(
  holder: Element,
  outside: ShadowRoot,
  asks: readonly Declared[],
  handed?: ReadonlyMap<string, string>
): Map<string, string> {
  const box = boxLike(
    holder,
    outside,
    asks.map(({ text }) => text),
    { handed }
  );
  const line = styleOf(holder);
  const nodes = asks.map(({ declared, longhand, text }) => {
    const node = measureNodeIn(box);
    declareOn(node, [[declared, text]]);
    const [, edge] = longhand.match(LINE_WIDTH) ?? [];
    if (edge) {
      const style = `${edge}-style`;
      node.style.setProperty(style, line.getPropertyValue(style));
    }
    return node;
  });
  try {
    return new Map(
      asks.map(({ longhand }, at) => [
        longhand,
        nodes[at] ? shownOf(styleOf(nodes[at]), longhand) : "",
      ])
    );
  } finally {
    box.remove();
  }
}

/** A name asked of on an element. */
type Asked = readonly [at: Element, name: string];

/** One read of values at rest: what it finds of a name on an element stands for the read. Its work is steps a slicer cuts apart: each name read of the cascade and each box measured is one, so a value made of others, read through each of them, spans tasks. */
class RestReader {
  private readonly env: ReadEnv;
  private readonly kept = new Map<Element, Map<string, string | null>>();
  /** What sets each name it read, by element ({@link linksRead}). */
  private readonly links = new Map<Element, Map<string, Link | null>>();
  private readonly outside: ShadowRoot;
  private readonly said: { el: Element; read: Read } | null;
  /** By element, whether each rule of a pick state stands on its chain, and on it alone: every name asked about in one step meets the same rules, each matched once ({@link movedNow}). */
  private readonly onChain = new Map<Element, Map<Entry, boolean>>();
  private readonly onItself = new Map<Element, Map<Entry, boolean>>();
  /** Those it met ({@link Untracked}). */
  readonly wanted: Untracked[] = [];

  constructor(
    env: ReadEnv,
    outside: ShadowRoot,
    said: { el: Element; read: Read } | null
  ) {
    this.env = env;
    this.outside = outside;
    this.said = said;
  }

  private builtAt(at: Element): Built | null {
    return this.env.installedOf(rootOf(at))?.built ?? null;
  }

  /** Of `names`, those the pointer moves on `at` as this step runs. */
  movedNow(at: Element, names: readonly string[]): string[] {
    this.onChain.clear();
    this.onItself.clear();
    return names.filter((name) => this.moves(at, name));
  }

  /** Whether the pointer moves `name` on `at` now: a rule of a pick state sets it there, or what its value is made of. */
  moves(at: Element, name: string): boolean {
    const built = this.builtAt(at);
    if (!built || built.pointed.size === 0) {
      return false;
    }
    const custom = name.startsWith("--");
    const inherits = custom
      ? !built.nonInheriting.has(name)
      : inheritsLonghand(name);
    const els = inherits ? chainOf(at) : [at];
    const kept = inherits ? this.onChain : this.onItself;
    const standing = kept.get(at) ?? new Map<Entry, boolean>();
    kept.set(at, standing);
    return custom
      ? pointerSets(built.pointed, fedOf(built).get(name) ?? [], els, standing)
      : pointerSets(
          built.pointed,
          [
            name,
            ...logicalNamesOf(name, this.said?.read.flows.get(at) ?? "lt"),
          ],
          els,
          standing
        );
  }

  /** What sets `name` on `at` at rest where no marking is needed to tell: what this read found, or the pick's own; null where none can; undefined for one still to read. */
  private toldOf(at: Element, name: string): Link | null | undefined {
    const had = this.links.get(at)?.get(name);
    if (had !== undefined) {
      return had;
    }
    if (name.startsWith("--") && !this.builtAt(at)?.customs.has(name)) {
      const root = rootOf(at);
      if (!this.wanted.some((one) => one.name === name && one.root === root)) {
        this.wanted.push({ name, root });
      }
      return null;
    }
    const answer =
      at === this.said?.el ? this.said.read.answers.get(name) : undefined;
    if (answer === undefined) {
      return;
    }
    return answer.kind === "chain" ? (answer.links[0] ?? null) : null;
  }

  /** What sets each of `asked` where that is told already, and, put after it, each name its value is made of that the pointer moves, where it is held; those still to read are returned. */
  private unreadOf(asked: Asked[]): Asked[] {
    const unread: Asked[] = [];
    // A list's walk reaches what is added on the way.
    for (const one of asked) {
      const link = this.toldOf(...one);
      if (link === undefined) {
        unread.push(one);
      } else {
        this.madeFrom(asked, one, link);
      }
    }
    return unread;
  }

  /** Put in `asked`: what the value `link` gives a name is made of, as far as the pointer moves it now. */
  private madeFrom(asked: Asked[], [at, name]: Asked, link: Link | null) {
    const ask = link && declaredAtRest(name, link);
    const holder = link?.holder ?? at;
    for (const one of ask ? readsOf(ask) : []) {
      if (
        this.moves(holder, one) &&
        !asked.some(([el, had]) => el === holder && had === one)
      ) {
        asked.push([holder, one]);
      }
    }
  }

  /**
   * What sets each of `names` on `at`, and each name their values are made
   * of that the pointer moves, read in one marking of the chain. Each
   * marking, and its taking off, waits for a frame, 57 to 82 ms on the
   * dashboard's New Session in WebKit: with a marking for each name, a pick
   * of its machine chip made 67, 7.8 s of the 12.4 it took.
   */
  private *linksRead(at: Element, names: readonly string[]): Steps<void> {
    const unread = this.unreadOf(names.map((name): Asked => [at, name]));
    if (unread.length > 0) {
      yield* askingSteps(this.env, at, (linkOf) =>
        this.linksFrom(unread, linkOf)
      );
    }
  }

  /** {@link linksRead}'s reads while the chain stands marked, a name a step. */
  private *linksFrom(asked: Asked[], linkOf: AskLink): Steps<void> {
    for (const one of asked) {
      const [at, name] = one;
      const told = this.toldOf(at, name);
      const link = told === undefined ? linkOf(at, name) : told;
      const kept = this.links.get(at) ?? new Map<string, Link | null>();
      this.links.set(at, kept.set(name, link));
      this.madeFrom(asked, one, link);
      yield;
    }
  }

  /** What `name` computes on `at` at rest; null where the read can't tell. */
  *value(at: Element, name: string): Steps<string | null> {
    let kept = this.kept.get(at);
    if (!kept) {
      kept = new Map();
      this.kept.set(at, kept);
    }
    const had = kept.get(name);
    if (had !== undefined) {
      return had;
    }
    // Met again on its own way (a custom property that names itself): nothing it can be told by.
    kept.set(name, null);
    yield* this.linksRead(at, [name]);
    const link = this.toldOf(at, name) ?? null;
    const ask = link ? declaredAtRest(name, link) : null;
    const holder = link?.holder ?? at;
    const value = ask
      ? ((yield* this.measured(holder, [ask])).get(name) ?? null)
      : null;
    kept.set(name, value);
    return value;
  }

  /** Of what `asks` read on `at`, each thing the pointer moves, as it is at rest, with what `had` says already: whole for the step it returns in, where the pointer moves nothing it leaves out. */
  *handed(
    at: Element,
    asks: readonly RestAsk[],
    had: Handed = new Map()
  ): Steps<Handed> {
    const names = [...new Set(asks.flatMap(readsOf))];
    const out = new Map(had);
    for (;;) {
      const due = this.movedNow(at, names).filter((name) => !out.has(name));
      if (due.length === 0) {
        return out;
      }
      yield* this.linksRead(at, due);
      for (const name of due) {
        out.set(name, yield* this.value(at, name));
      }
    }
  }

  /** `asks` computed in a box like `at`, handed what they read as it is at rest; the box's making and reads a step. */
  *measured(
    at: Element,
    asks: readonly Declared[]
  ): Steps<Map<string, string>> {
    const handed = yield* this.handed(at, asks);
    const values = measuredAt(at, this.outside, asks, handedTo(handed, asks));
    yield;
    return values;
  }
}

/** What gives `name` its value at rest, as a declaration: its setter's; nothing setting it, the initial value (`currentcolor` for a line's colour); null for a custom property nothing sets, and for a declaration whose text the page doesn't say (tune-cascade.ts `declaredText`). */
function declaredAtRest(name: string, { setter }: Link): Declared | null {
  if (setter) {
    const { declared, value } =
      setter.kind === "rule" ? setter.declaration : setter;
    return value === "" ? null : { declared, longhand: name, text: value };
  }
  if (name.startsWith("--")) {
    return null;
  }
  return {
    declared: name,
    longhand: name,
    text: CURRENTCOLOR_INITIAL.has(name) ? "currentcolor" : "initial",
  };
}

/** What the element hands on: Tune's drawing of it is off all through a read. */
const HANDS_ON: ReadonlySet<string> = new Set(HANDED);

/** Whether no box says `longhand`'s value on `el`, set at rest by `ask`, while Tune draws on its chain: one drawn on it that a box like it computes otherwise, or one its place gives. */
const onlyUndrawn = (
  env: ReadEnv,
  el: Element,
  longhand: string,
  ask: Declared | null,
  outside: ShadowRoot
): boolean =>
  env.drawn(el, longhand)
    ? !(
        ask &&
        isAlike(
          { declaration: [ask.declared, ask.text], el, longhand },
          outside
        )
      )
    : ofPlace(longhand, ask?.text ?? null);

/**
 * What `el` computes with nothing drawn for those of `names` Tune draws on
 * it, told from the `answers` of a read made while they stand, each in a box
 * like it; left out where the pointer's state sets one, which the answers
 * leave aside, or no box says it.
 */
export function drawnAtRest(
  env: ReadEnv,
  el: Element,
  outside: ShadowRoot,
  answers: ReadonlyMap<string, Answer>,
  names: readonly string[]
): Map<string, string> {
  const pointed = env.installedOf(rootOf(el))?.built.pointed;
  const asks = names.flatMap((name) => {
    const answer = answers.get(name);
    const [link] = answer?.kind === "chain" ? answer.links : [];
    const ask =
      link && (link.holder ?? el) === el ? declaredAtRest(name, link) : null;
    return ask &&
      env.drawn(el, name) &&
      !onlyUndrawn(env, el, name, ask, outside) &&
      !(
        pointed &&
        FLOWS.some((flow) =>
          pointerSets(pointed, [name, ...logicalNamesOf(name, flow)], [el])
        )
      )
      ? [ask]
      : [];
  });
  return asks.length > 0
    ? env.asPage([el], () => measuredAt(el, outside, asks), HANDED)
    : new Map();
}

/** `el`'s values its computed style doesn't say at rest: by the element that holds it, each to compute from its setter ({@link Declared}); and the ones to read with Tune's drawing off. */
function restAsks(
  env: ReadEnv,
  el: Element,
  said: Read,
  reader: RestReader,
  outside: ShadowRoot
): { byHolder: Map<Element, Declared[]>; undrawn: string[] } {
  const pointed = new Set(pointedLonghands(env, el, said));
  const drawnOn = chainOf(el).some(env.drawnOn);
  const byHolder = new Map<Element, Declared[]>();
  const undrawn: string[] = [];
  for (const [longhand, answer] of said.answers) {
    const [link] = answer.kind === "chain" ? answer.links : [];
    const ask = link ? declaredAtRest(longhand, link) : null;
    const holder = link?.holder ?? el;
    const moved =
      pointed.has(longhand) ||
      (ask && readsOf(ask).some((name) => reader.moves(holder, name)));
    const drawn = drawnOn && !HANDS_ON.has(longhand);
    if (ask && moved) {
      byHolder.set(holder, [...(byHolder.get(holder) ?? []), ask]);
    } else if (drawn && onlyUndrawn(env, el, longhand, ask, outside)) {
      undrawn.push(longhand);
    } else if (drawn && ask && env.drawn(el, longhand)) {
      byHolder.set(holder, [...(byHolder.get(holder) ?? []), ask]);
    }
  }
  return { byHolder, undrawn };
}

/**
 * The element's values at rest, into `said.values`, which the parts and
 * their winners read: each one the pointer or Tune's drawing moves, computed
 * from its setter at rest where that is held, as steps a slicer cuts apart;
 * and those no box says, read with the drawing off. The others are read
 * anew in the step that asks what the pointer moves. The custom properties
 * it met that no probe reads yet go in `met`: tracked by the next build, it
 * is read again.
 */
export function* readAtRestSteps(
  env: ReadEnv,
  el: Element,
  said: Read,
  outside: ShadowRoot,
  met: Untracked[]
): Steps<true> {
  const reader = new RestReader(env, outside, { el, read: said });
  const now = styleOf(el);
  for (const longhand of said.values.keys()) {
    said.values.set(longhand, shownOf(now, longhand));
  }
  const { byHolder, undrawn } = restAsks(env, el, said, reader, outside);
  if (undrawn.length > 0) {
    const values = env.asPage(
      [el],
      () => {
        const style = styleOf(el);
        return undrawn.map((name) => shownOf(style, name));
      },
      null
    );
    for (const [at, longhand] of undrawn.entries()) {
      said.values.set(longhand, values[at] ?? "");
    }
    yield;
  }
  for (const [holder, asks] of byHolder) {
    for (const [longhand, value] of yield* reader.measured(holder, asks)) {
      if (value) {
        said.values.set(longhand, value);
      }
    }
  }
  met.push(...reader.wanted);
  return true;
}

/** What a read of an element at rest is made with: what was read of it, what its asks were `had` told before, and where the names it met that no probe reads yet go. */
export interface RestOf {
  had?: Handed;
  met: Untracked[];
  read: Read;
}

/** What `asks` read of `el` that the pointer moves now, each as it is at rest: what a box like the element is handed in the step this returns in, so a step, a typed value or a fallback computes as it will at rest. As steps a slicer cuts apart. */
export function* handedAtRestSteps(
  env: ReadEnv,
  el: Element,
  outside: ShadowRoot,
  asks: readonly RestAsk[],
  { had, met, read }: RestOf
): Steps<Handed> {
  const reader = new RestReader(env, outside, { el, read });
  const handed = yield* reader.handed(el, asks, had);
  met.push(...reader.wanted);
  return handed;
}

/** Of what is `handed` to several asks ({@link handedAtRestSteps}), what `asks` read. */
export const handedTo = (
  handed: Handed,
  asks: readonly RestAsk[]
): Map<string, string> => {
  const names = new Set(asks.flatMap(readsOf));
  return new Map(
    [...handed].flatMap(([name, value]) =>
      value !== null && names.has(name) ? [[name, value] as const] : []
    )
  );
};

/** What `el` computes for each of `longhands` at rest: as it does now, where the pointer doesn't move it. As steps a slicer cuts apart. */
export function* valuesAtRestSteps(
  env: ReadEnv,
  el: Element,
  outside: ShadowRoot,
  longhands: readonly string[],
  met: Untracked[]
): Steps<Map<string, string>> {
  const reader = new RestReader(env, outside, null);
  const values = new Map<string, string>();
  for (const longhand of longhands) {
    const value =
      reader.movedNow(el, [longhand]).length > 0
        ? yield* reader.value(el, longhand)
        : null;
    values.set(longhand, value ?? shownOf(styleOf(el), longhand));
    yield;
  }
  met.push(...reader.wanted);
  return values;
}
