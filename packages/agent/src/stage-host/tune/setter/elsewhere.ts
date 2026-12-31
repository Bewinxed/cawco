/**
 * Whether a class written under a width would win over a class another use
 * sets the property with, read off the source alone, for the uses the page
 * doesn't draw.
 *
 * Tune writes such a step beside the class it steps (`py-2 max-sm:py-6`),
 * in a list a merge may stand after. A merge drops a class only for one of
 * the same variants: a use whose own `py-0` dropped the `py-2` keeps
 * `max-sm:py-6`, and shows it. So everything given after the class is
 * read: the recipe's variants and compounds, the conditions beside it, the
 * component props its list takes, at every place the project calls the
 * component (component-uses.ts), through any component that hands its own
 * on, and the classes of the elements such a call has the component draw
 * (a snippet's, an `asChild` child's). Where the class is itself handed to a
 * component, what that one puts round it is read too, a library's in its
 * package (library.ts). Where two lists are joined and none merges, the one
 * Tailwind prints later wins.
 *
 * What can't be read is said as that: it may hold such a class.
 */

import { relative } from "node:path";
import type { Flow } from "@cawco/core/flow";
import { baseOf } from "@cawco/core/tailwind-class";
import { Effect } from "effect";
import { givesLonghand } from "../shorthand";
import {
  attributeName,
  attributesOf,
  type Code,
  childrenOf,
  type Node,
  nameOf,
  nodeAt,
  sharedAt,
} from "../source";
import { type Tailwind, writtenAfter } from "../tailwind";
import {
  type ComponentCall,
  componentsAt,
  placeIn,
  readsImport,
  tagsOf,
  type Untold,
  usesOfComponent,
} from "./component-uses";
import {
  excludes,
  type Hidden,
  neverGiven,
  surelyGiven,
  writtenAt,
} from "./eliminate";
import { heldBy } from "./library";
import { inPackages, TuneProject } from "./project";
import type { Use } from "./scope";
import { type SetterElement, walked, writtenNames } from "./setters";
import {
  classKeysOf,
  isComponentTag,
  listAt,
  tagNameOf,
  tagPathAtOffset,
} from "./tags";
import {
  type Component,
  givenTo,
  type Literal,
  type Passage,
  type PropRead,
  type Reach,
  reachOf,
} from "./walk";

/** A class to be written beside another, under a width: where that one stands, and what of it the step sets. */
export interface BesideWrite {
  /** The offset the class goes in at, in its literal. */
  at: number;
  file: string;
  /** The flow of the element it is written from. */
  flow: Flow;
  longhands: readonly string[];
  /** The class it stands beside. */
  token: string;
}

/** A place a use sets the property itself: the class the write would win over there, null where its class can't be read; and whether the two do meet there (`sure`), or only may, by a condition or an option the source leaves open. */
export interface Elsewhere extends Untold {
  over: string | null;
  sure: boolean;
}

/** How a class given elsewhere meets the one written over: after it in a list that merges, or joined with it. */
type Meets = "after" | "joined";

/** An element the class written over is on, and the uses it stands in there, innermost first. */
interface Stand {
  code: Code;
  path: Node[];
  uses: readonly Use[];
}

/** What is still to be read of a component: what each of its uses gives it, or, where the class written over is itself given to it, what it puts round that. */
type Asked =
  | {
      /** The prop a class comes by; null for none: its uses' own elements alone. */
      key: string | null;
      /** How the class each use gives that prop meets the one written over. */
      meets: Meets;
      of: Component;
      /** The element that prop's class goes to beside it, up to the component. */
      on: Stand;
    }
  | {
      of: Component | null;
      /** The use that gives it the class, and those that one stands in as far as they are known, innermost first. */
      within: readonly Use[];
    };

/** What is found of a write as its uses are read: the first class it would win over, or what is still to be read. */
interface Found {
  asks: Asked[];
  found: Elsewhere | null;
}

const NODE_MODULES = "/node_modules/";
const BANG = /^!|!$/u;
/** Attributes that have a component draw the element it is given in place of its own. */
const AS_CHILD = new Set(["asChild", "as-child"]);

/** A file that reads a shared binding, and the offsets of its tags that do; none where it reads it by no tag. */
interface Reading {
  file: string;
  offsets: readonly number[];
}
/** The files that read binding `name` of `file`. */
export type Readers = (
  file: string,
  name: string
) => Effect.Effect<readonly Reading[]>;

/** One write judged against every other use of its literal. */
class Judge {
  readonly #gives: (name: string) => boolean;
  readonly #old: string;
  readonly #tw: Tailwind;
  /** The first class the write may win over: said where none is found that it does. */
  may: Elsewhere | null = null;
  /** The first place whose class can't be read: said where no use is found to lose its own. */
  untold: Untold | null = null;

  constructor(tw: Tailwind, { flow, longhands, token }: BesideWrite) {
    this.#tw = tw;
    this.#old = token;
    this.#gives = (name) =>
      longhands.some((longhand) => givesLonghand(name, longhand, flow));
  }

  /** Whether class `name` sets what the step does, in the same states, and wins where it meets the class written over so. */
  #wins(name: string, meets: Meets): boolean {
    const { base, variants } = baseOf(name);
    const old = baseOf(this.#old);
    return (
      name !== this.#old &&
      variants === old.variants &&
      BANG.test(base) === BANG.test(old.base) &&
      writtenNames(this.#tw, name).some(this.#gives) &&
      (meets === "after" || writtenAfter(this.#tw, name, this.#old))
    );
  }

  /** The first of `words` that is a class the write would win over, by its place. */
  among(words: ReadonlyMap<string, Untold>): Untold | null {
    for (const [name, at] of words) {
      if (this.#wins(name, "after")) {
        return at;
      }
    }
    return null;
  }

  /** The first class of `literals` the write wins over; one it only may, as its literal's own conditions say or as the class written over may not stand there (`stands` false), is kept as {@link may}. */
  over(
    literals: readonly Literal[],
    meets: Meets,
    stands: boolean
  ): Elsewhere | null {
    for (const literal of literals) {
      const { file, line, tokens } = literal;
      const one = tokens.find(({ name }) => this.#wins(name, meets));
      const sure = stands && surelyGiven(literal);
      const found = one && { file, line, over: one.name, sure };
      if (found?.sure) {
        return found;
      }
      this.may ??= found ?? null;
    }
    return null;
  }

  /** What stopped a walk past its literal `met`, kept as untold; a component's prop is asked of its uses instead. */
  stopped({ opens }: Pick<Reach, "opens">, met = 0): void {
    const open = opens.find((one) => !one.prop && one.met >= met);
    if (open) {
      this.untold ??= { file: open.file, line: open.line || null };
    }
  }
}

/** The literal of `reach` a write goes in. */
const literalOf = (
  { literals }: Reach,
  { at, file, token }: BesideWrite
): Literal | undefined =>
  literals.find(
    (one) =>
      one.file === file &&
      one.start <= at &&
      at <= one.end &&
      one.tokens.some(({ name }) => name === token)
  );

/** The component props a class is read from, each with the use that gives it where that is known: those of the components the element stands in, not of one that hands it props where its tag is written, which each use of the element's own component is read with. */
const propsOf = ({ passages, unplaced }: Reach): (PropRead | Passage)[] => [
  ...passages.filter((one) => one.carriesClass && !one.handed),
  ...unplaced,
];

/**
 * What stands round the class written over, `literal`, in one element's
 * class: a class it would win over, or what is still to be read. `within`
 * are the uses the walk was given, whose props it has read; null for the
 * page's own element, one of several the class may be on, where another
 * takes the options this one doesn't.
 */
function aroundIt(
  judge: Judge,
  { on, reach }: Pick<Given, "on" | "reach">,
  literal: Literal,
  within: readonly Use[] | null
): Found {
  const past = reach.literals.indexOf(literal) + 1;
  const merges = new Set(literal.routes.flatMap((route) => route.merges));
  /** How what stands after `met` literals, through merging calls `through`, meets it: null where a merge drops it for the class. */
  const meetsAt = (through: readonly string[], met: number): Meets | null => {
    if (!through.some((one) => merges.has(one))) {
      return "joined";
    }
    return met >= past ? "after" : null;
  };
  for (const [at, one] of reach.literals.entries()) {
    const meets = meetsAt(
      one.routes.flatMap((route) => route.merges),
      at
    );
    const apart =
      one === literal ||
      excludes(one, literal) ||
      (within !== null && neverGiven(one));
    const found =
      apart || !meets ? null : judge.over([one], meets, surelyGiven(literal));
    if (found) {
      return { asks: [], found };
    }
  }
  judge.stopped(reach, merges.size > 0 ? past : 0);
  const asks = propsOf(reach).flatMap((one): Asked[] => {
    const { key, merges: through, met, of } = one;
    const use = "tag" in one ? { file: one.file, offset: one.tag } : null;
    if (use && "attribute" in one && writtenAt(literal, one)) {
      // The use that gives it: what its component puts round it on every element it hands it to.
      return [{ of, within: [use] }];
    }
    if (use && within?.some((each) => isUse(each, use))) {
      return [];
    }
    const meets = meetsAt(through, met);
    const uses =
      "out" in one ? on.uses.slice(0, on.uses.length - one.out) : on.uses;
    return [
      { key: meets && key, meets: meets ?? "after", of, on: { ...on, uses } },
    ];
  });
  return { asks, found: null };
}

const isUse = (a: Use, b: Use): boolean =>
  a.file === b.file && a.offset === b.offset;
const placeOfUse = ({ file, offset }: Use): string => `${file}:${offset}`;

/** A property's key as written: a name or a string. */
const keyOf = (property: Node): unknown => {
  const key = nodeAt(property, "key");
  return nameOf(key) ?? key?.value;
};

/** The values the objects a call gives its props in hold for `key`, in `props` too (`mount(App, { props })`); null where one is spread from what can't be read. */
function valuesFor(given: readonly Node[], key: string): Node[] | null {
  const properties = given
    .filter((one) => one.type === "ObjectExpression")
    .flatMap((one) => listAt(one, "properties"));
  if (properties.some((one) => one.type === "SpreadElement")) {
    return null;
  }
  const values = (name: string) =>
    properties
      .filter((one) => keyOf(one) === name)
      .map((one) => nodeAt(one, "value"))
      .filter((one) => one !== null);
  const inside = values("props");
  const inner = inside.length > 0 ? valuesFor(inside, key) : [];
  return inner && [...values(key), ...inner];
}

/** The elements a call has its component draw with what it hands them, each as the nodes down to its tag: those of a snippet that takes a parameter (`snippet`), and the one an `asChild` or a `render` gives (`joined`). */
function handedAt({ path }: ComponentCall): {
  joined: Node[][];
  snippet: Node[][];
} {
  const out: { joined: Node[][]; snippet: Node[][] } = {
    joined: [],
    snippet: [],
  };
  const tag = path.at(-1) as Node;
  const holder = path.at(-2);
  const jsx = tag.type === "JSXOpeningElement" && holder;
  const asChild = attributesOf(tag).some((one) =>
    AS_CHILD.has(attributeName(one))
  );
  const elements = (
    from: Node,
    down: Node[],
    into: Node[][],
    deep: boolean
  ) => {
    const here = [...down, from];
    const isTag =
      from.type === "RegularElement" ||
      from.type === "SvelteElement" ||
      isComponentTag(from);
    if (isTag) {
      into.push(here);
    }
    const opening = nodeAt(from, "openingElement");
    if (opening && !deep) {
      // A JSX element's own tag: what stands inside it takes nothing.
      elements(opening, here, into, deep);
    } else if (!isTag || deep) {
      for (const child of childrenOf(from)) {
        elements(child, here, into, deep);
      }
    }
  };
  const above = jsx ? path.slice(0, -1) : path;
  const inside = childrenOf(jsx ? holder : tag).filter(
    (one) => one !== tag && one.type !== "JSXClosingElement"
  );
  for (const child of inside) {
    if (
      child.type === "SnippetBlock" &&
      listAt(child, "parameters").length > 0
    ) {
      elements(child, above, out.snippet, true);
    } else if (asChild && !attributesOf(tag).includes(child)) {
      elements(child, above, out.joined, false);
    }
  }
  const render = attributesOf(tag).find(
    (one) => attributeName(one) === "render"
  );
  if (render) {
    elements(render, path, out.joined, false);
  }
  return out;
}

/** A class as one tag gives it, where that stands (`on`): an element's own, or, by one of its attributes, a component's (`into`, the use that is). */
interface Given {
  into: Use | null;
  on: Stand;
  reach: Reach;
}

/** Whether a tag calls a component: a template's component tag, or a JSX tag of a component's name. */
const callsComponent = (code: Code, tag: Node): boolean => {
  const name = tagNameOf(code, tag);
  return (
    tag.type === "Component" ||
    (tag.type === "JSXOpeningElement" && name[0] !== name[0]?.toLowerCase())
  );
};

/** What the tag `path` ends with gives a class by, standing in uses `within`: an element's own; of a component's, each attribute, any of which may hand a class on. */
const readTag = Effect.fnUntraced(function* (
  code: Code,
  path: Node[],
  within: readonly Use[] = []
): Effect.fn.Return<Given[], never, TuneProject> {
  const tag = path.at(-1) as Node;
  const uses = [...within];
  const on = { code, path, uses };
  if (!callsComponent(code, tag)) {
    const reach = yield* reachOf({ ...on, drawnByLibrary: false });
    return [{ into: null, on, reach }];
  }
  const keys = new Set(attributesOf(tag).map(attributeName).filter(Boolean));
  const use = { file: code.file, offset: tag.start };
  return yield* Effect.forEach(keys, (key) =>
    givenTo(on, key, null).pipe(
      Effect.map((reach) => ({ into: use, on, reach }))
    )
  );
});

/** What stands round the class written over in each of `givens` that holds it, and whether any does. */
const roundIn = Effect.fnUntraced(function* (
  judge: Judge,
  code: Code,
  givens: readonly Given[],
  literal: Literal,
  within: readonly Use[] = []
): Effect.fn.Return<Found & { holds: boolean }, never, TuneProject> {
  const asks: Asked[] = [];
  let holds = false;
  for (const given of givens) {
    const { into, on, reach } = given;
    const own = reach.literals.find((one) => one.id === literal.id);
    if (!own) {
      continue;
    }
    holds = true;
    if (neverGiven(own)) {
      continue;
    }
    const round = aroundIt(judge, given, own, within);
    if (round.found) {
      return { ...round, holds };
    }
    asks.push(...round.asks);
    if (into) {
      const drawn = yield* inPackages(componentsAt(code, on.path));
      asks.push(...drawn.map((of) => ({ of, within: [into, ...within] })));
    }
  }
  return { asks, found: null, holds };
});

/** What a call gives a component's prop: its class as read, or null where its props can't be. */
const givenAt = Effect.fnUntraced(function* (
  call: ComponentCall,
  key: string
): Effect.fn.Return<Reach[] | null, never, TuneProject> {
  const { code, path } = call;
  const at = { code, path, uses: [] };
  if (!call.given) {
    return [yield* givenTo(at, key, null)];
  }
  const values = valuesFor(call.given, key);
  return (
    values &&
    (yield* Effect.forEach(values, (value) => givenTo(at, key, value)))
  );
});

/** The classes a call gives, as read: by prop, and those of the elements it has its component draw ({@link handedAt}). */
interface CallRead {
  given: Map<string, Reach[] | null>;
  joined: Reach[];
  snippet: Given[];
}

/** Each call's reads, kept as long as the call is (component-uses.ts): a pick asks of each of its parts, and every one reads the same calls. */
const callsRead = new WeakMap<ComponentCall, CallRead>();

/** The classes call `call` gives, read once: its elements', and those for prop `key`. */
const readCall = Effect.fnUntraced(function* (
  call: ComponentCall,
  key: string | null
): Effect.fn.Return<CallRead, never, TuneProject> {
  const { jsx } = yield* TuneProject;
  const { code } = call;
  let had = callsRead.get(call);
  if (!had) {
    const handed = handedAt(call);
    const snippet = yield* Effect.forEach(handed.snippet, (path) =>
      readTag(code, path)
    );
    had = {
      given: new Map(),
      joined: yield* Effect.forEach(handed.joined, (path) =>
        givenTo(
          { code, path, uses: [] },
          classKeysOf(code, path.at(-1) as Node, jsx).key,
          null
        )
      ),
      snippet: snippet.flat(),
    };
    callsRead.set(call, had);
  }
  if (key !== null && !had.given.has(key)) {
    had.given.set(key, yield* givenAt(call, key));
  }
  return had;
});

/** Whether an element standing where `on` does has the class written over, `literal`: not (`no`) where what a use on the way passes keeps it off (another size of a recipe), and neither told (`unsure`) where the source leaves that open. */
const standsOn = Effect.fnUntraced(function* (
  { code, path, uses }: Stand,
  literal: Literal
): Effect.fn.Return<Hidden["applies"], never, TuneProject> {
  const givens = yield* readTag(code, path, uses);
  const holders = givens.flatMap(({ reach }) =>
    reach.literals.filter((one) => one.id === literal.id)
  );
  if (holders.some(surelyGiven)) {
    return "yes";
  }
  return holders.length > 0 && holders.every(neverGiven) ? "no" : "unsure";
});

/** What one call of a component gives beside the class written over, on the elements that have it there. */
const atCall = Effect.fnUntraced(function* (
  call: ComponentCall,
  ask: Extract<Asked, { meets: Meets }>,
  literal: Literal,
  judge: Judge
): Effect.fn.Return<Found, never, TuneProject> {
  const { may, untold } = judge;
  const at = { file: call.code.file, offset: call.path.at(-1)?.start ?? 0 };
  if (ask.on.uses.some((one) => isUse(one, at))) {
    // A component that draws itself: this use is read already.
    return { asks: [], found: null };
  }
  const on = { ...ask.on, uses: [...ask.on.uses, at] };
  const round = yield* givenBy(call, { ...ask, on }, literal, judge);
  const isMet =
    round.found !== null || judge.may !== may || judge.untold !== untold;
  const stands = isMet ? yield* standsOn(on, literal) : "yes";
  if (stands === "no") {
    judge.may = may;
    judge.untold = untold;
    return { asks: [], found: null };
  }
  if (round.found && stands === "unsure") {
    judge.may ??= { ...round.found, sure: false };
    return { asks: round.asks, found: null };
  }
  return round;
});

/** What one call of a component gives, `on` the element that takes it there. */
const givenBy = Effect.fnUntraced(function* (
  call: ComponentCall,
  { key, meets, on }: Extract<Asked, { meets: Meets }>,
  literal: Literal,
  judge: Judge
): Effect.fn.Return<Found, never, TuneProject> {
  const { given, joined, snippet } = yield* readCall(call, key);
  const passed = key === null ? [] : given.get(key);
  if (!passed) {
    judge.untold ??= placeIn(call.code, call.path.at(-1)?.start ?? 0);
  }
  const asks: Asked[] = [];
  const reads = [
    ...(passed ?? []).map((reach) => ({ as: meets, reach })),
    ...joined.map((reach) => ({ as: "joined" as const, reach })),
  ];
  for (const { as, reach } of reads) {
    const found = judge.over(reach.literals, as, true);
    if (found) {
      return { asks, found };
    }
    judge.stopped(reach);
    asks.push(
      ...reach.unplaced.map(({ key: prop, of }) => ({
        key: prop,
        meets: as,
        of,
        on,
      }))
    );
  }
  const round = yield* roundIn(judge, call.code, snippet, literal);
  return { asks: [...asks, ...round.asks], found: round.found };
});

/** A project file read; null where it can't be. */
const codeOf = (file: string) =>
  TuneProject.use((project) =>
    project.read(file).pipe(Effect.orElseSucceed((): Code | null => null))
  );

/** Every tag that reads the binding a literal is shared by; what reads it by none is told to `judge`. */
const tagsReading = Effect.fnUntraced(function* (
  judge: Judge,
  literal: Literal,
  readers: Readers
): Effect.fn.Return<{ code: Code; path: Node[] }[], never, TuneProject> {
  const home = yield* codeOf(literal.file);
  const shared = home && sharedAt(home, literal.start);
  const out: { code: Code; path: Node[] }[] = [];
  for (const { file, offsets } of shared
    ? yield* readers(shared.file, shared.name)
    : []) {
    const code = yield* codeOf(file);
    if (
      !code ||
      (offsets.length === 0 && readsImport(code, shared?.name ?? ""))
    ) {
      judge.untold ??= { file, line: null };
      continue;
    }
    for (const offset of offsets) {
      const path = tagPathAtOffset(code, offset);
      if (path) {
        out.push({ code, path });
      } else if (file.endsWith(".vue")) {
        // A slot hands it on by names no file resolves. (A Svelte `{@render}`'s is read where its component is called.)
        judge.untold ??= placeIn(code, offset);
      }
    }
  }
  return out;
});

/** What stands round the class written over where every tag that reads the binding its literal is shared by does ({@link tagsReading}). */
const roundShared = Effect.fnUntraced(function* (
  judge: Judge,
  literal: Literal,
  readers: Readers
): Effect.fn.Return<Found, never, TuneProject> {
  const asks: Asked[] = [];
  for (const { code, path } of yield* tagsReading(judge, literal, readers)) {
    const givens = yield* readTag(code, path);
    const round = yield* roundIn(judge, code, givens, literal);
    if (round.found) {
      return round;
    }
    asks.push(...round.asks);
  }
  return { asks, found: null };
});

/** What a component puts round the class one use gives it, on each element it hands it to: `of` null for one the walk can't follow to its source. */
const insideIt = Effect.fnUntraced(function* (
  { of, within }: Extract<Asked, { within: readonly Use[] }>,
  literal: Literal,
  judge: Judge
): Effect.fn.Return<Found, never, TuneProject> {
  const none = { asks: [], found: null };
  const [use] = within;
  const code = of && (yield* codeOf(of.file));
  if (!(of && code)) {
    const at = use && (yield* codeOf(use.file));
    judge.untold ??= at ? placeIn(at, use.offset) : null;
    return none;
  }
  const isPackage = of.file.includes(NODE_MODULES);
  const { unread, words } = isPackage
    ? yield* inPackages(heldBy(of.file))
    : { unread: null, words: null };
  const may = words && (judge.among(words) ?? unread);
  if (words && !may) {
    // No string of what it runs is a class that sets what the step does.
    return none;
  }
  const { givens, round } = yield* inPackages(
    Effect.gen(function* () {
      const tags = tagsOf(code).filter(
        (path) => !of.fn || path.includes(of.fn)
      );
      const read = yield* Effect.forEach(tags, (path) =>
        readTag(code, path, within)
      );
      return {
        givens: read.flat(),
        round: yield* roundIn(judge, code, read.flat(), literal, within),
      };
    })
  );
  if (!round.holds) {
    // Handed on by code the walk doesn't follow, or to no element at all.
    for (const { reach } of givens) {
      judge.stopped(reach);
    }
    judge.untold ??= may;
  }
  return round;
});

/** What each use of a component gives beside the class written over. */
const atUses = Effect.fnUntraced(function* (
  ask: Extract<Asked, { meets: Meets }>,
  literal: Literal,
  judge: Judge
): Effect.fn.Return<Found, never, TuneProject> {
  const uses = yield* usesOfComponent(ask.of);
  if (ask.key !== null) {
    judge.untold ??= uses.untold[0] ?? null;
  }
  const asks: Asked[] = [];
  for (const call of uses.calls) {
    const at = yield* atCall(call, ask, literal, judge);
    if (at.found) {
      return at;
    }
    asks.push(...at.asks);
  }
  return { asks, found: null };
});

/** What tells one ask from another. */
const nameOfAsk = (ask: Asked): string =>
  [
    ask.of?.file ?? "",
    ask.of?.fn?.start ?? "",
    ...("within" in ask
      ? ask.within.map(placeOfUse)
      : [
          ask.key ?? "",
          ask.meets,
          ask.on.code.file,
          ask.on.path.at(-1)?.start ?? "",
          ...ask.on.uses.map(placeOfUse),
        ]),
  ].join("\0");

/** The first use a write would change of those `reach` leads to ({@link overriddenElsewhere}). */
const overriddenBy = Effect.fnUntraced(function* (
  given: Pick<Given, "on" | "reach">,
  literal: Literal,
  judge: Judge,
  readers: Readers
): Effect.fn.Return<Elsewhere | null, never, TuneProject> {
  const { root } = yield* TuneProject;
  if (relative(root, literal.file).startsWith("..")) {
    // Another package's, which others may read: only this one's files are searched.
    judge.untold = { file: literal.file, line: literal.line };
  }
  const own = aroundIt(judge, given, literal, null);
  const shared = own.found ? own : yield* roundShared(judge, literal, readers);
  if (shared.found) {
    return shared.found;
  }
  // What each answer still asks is read after it, in this same loop.
  const asks = [...own.asks, ...shared.asks];
  const asked = new Set<string>();
  for (const ask of asks) {
    const name = nameOfAsk(ask);
    if (asked.has(name)) {
      continue;
    }
    asked.add(name);
    const round = yield* "within" in ask
      ? insideIt(ask, literal, judge)
      : atUses(ask, literal, judge);
    if (round.found) {
      return round.found;
    }
    asks.push(...round.asks);
  }
  return (
    judge.may ?? (judge.untold && { ...judge.untold, over: null, sure: false })
  );
});

/**
 * For each of `writes`, a class to be written beside another in an
 * element's class: the first place another use sets the property itself
 * and the write would win over it, or may, as its class can't be read;
 * null where every use shows it as the page does. `elements` are those the
 * writes may stand on: the one picked, and the ancestors that give it a
 * value.
 */
export const overriddenElsewhere = Effect.fn("overriddenElsewhere")(function* (
  elements: readonly SetterElement[],
  utilities: string | null,
  writes: readonly BesideWrite[],
  readers: Readers
): Effect.fn.Return<(Elsewhere | null)[], never, TuneProject> {
  const walks = yield* Effect.forEach(elements, (element) =>
    walked(element, utilities, { reads: {}, rules: true }).pipe(
      Effect.map(({ own, slot }) => (slot ? [own, slot] : [own]))
    )
  );
  return yield* Effect.forEach(writes, (write) =>
    Effect.gen(function* () {
      for (const { ctx } of walks.flat()) {
        const { reach, start, tw } = ctx;
        const literal = reach && literalOf(reach, write);
        if (start && tw && literal) {
          return yield* overriddenBy(
            { on: start, reach },
            literal,
            new Judge(tw, write),
            readers
          );
        }
      }
      return { file: write.file, line: null, over: null, sure: false };
    })
  );
});
