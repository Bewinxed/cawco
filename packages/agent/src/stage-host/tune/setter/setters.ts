/**
 * Tune's setter for each longhand of a picked element (plan 3.4, 3.6;
 * Phase 3's core): the source text that supplies the winning value, named
 * only when facts in the page and the source prove it, else "not proven"
 * with every candidate and the reason.
 *
 * - A Tailwind utility the element carries: the string literal that holds
 *   the class, alone in the element's reach or by elimination
 *   (`eliminate.ts`), the reach found by one generic walk of the class
 *   expression (`walk.ts`) and closed: nothing it can't follow could
 *   supply the class.
 * - A project `@utility` the element carries: the declaration in its body
 *   the winner came from (`utility.ts`).
 * - A rule written in a stylesheet, an inline style, or nothing: not a
 *   class's; the trace's rule and inline paths place it (`not-a-class`).
 *
 * With each setter go the facts its offers are drawn from: where This line
 * can add a class (the tag's own class attribute and its call, the use-site
 * props the reach passes) and whether a class added there merges with the
 * setter; for Remove, what else the setter sets, so a token or declaration
 * that sets more than the removed property is never deleted, and whether
 * This line deletes the setter (it stands on the tag) or adds the
 * runner-up's class (the setter is shared, and nothing shared is deleted).
 *
 * The element's own place is confirmed in the file it names before any
 * walk (3.3): a tag opens there. One the page names wrongly is placed ahead
 * of it (../svelte-place.ts).
 *
 * An element a component was given to draw (the child of `<Button asChild>`,
 * whose `<Slot>` draws it) has two tags that give it classes: its own and
 * the slot's. Each is walked, and what sets a value is the one's or the
 * other's ({@link slotOf}).
 */

import { isAbsolute, relative, resolve } from "node:path";
import type { Flow } from "@cawco/core/flow";
import {
  longhandOf,
  TUNE_PROPERTIES,
  TUNE_SIDES,
  type TuneProperty,
} from "@cawco/core/stage-tune";
import { baseOf } from "@cawco/core/tailwind-class";
import { Effect } from "effect";
import type { CssParse } from "../css-source";
import { givesLonghand } from "../shorthand";
import { startTagOf } from "../since";
import { type Code, type Node, offsetAt } from "../source";
import { type Tailwind, writtenBy } from "../tailwind";
import { variantsPlaced } from "../variants";
import {
  appliesOn,
  everyTaken,
  excludes,
  type Hidden,
  hiddenIn,
  lands,
  type Proof,
  placementOf,
  writtenAt,
} from "./eliminate";
import { AT_PROPERTY, droppedFor, type Merge, setBy } from "./merged";
import { inPackages, TuneProject } from "./project";
import { packagePuts, remakes, writes } from "./round";
import type { Use } from "./scope";
import { drawnWith } from "./slot";
import {
  attributeNamed,
  classKeysOf,
  elementPathAt,
  type JsxClass,
  tagNameOf,
  tagPathAtOffset,
  touchedByCode,
} from "./tags";
import {
  isProjectUtility,
  printsWinner,
  type RuleWinner,
  ruleBodySetter,
  type UtilityRefusal,
  type UtilitySetter,
  utilitySetter,
} from "./utility";
import {
  calledAt,
  elementsNamed,
  type Literal,
  type Open,
  type Passage,
  packageNamed,
  type Reach,
  type Replacing,
  type Route,
  reachOf,
  type Start,
} from "./walk";

/* --- What is asked ---------------------------------------------------------- */

/**
 * A place as the page read it: a file (from the root, or absolute), a 1-based line and column.
 */
interface PagePlace {
  column: number;
  file: string;
  line: number;
}

/** The tag of a component round an element, and the component call sites the tag stands in, innermost first. */
interface Wrap {
  place: PagePlace;
  uses: readonly PagePlace[];
}

/** A component by its file, and the names of the props its use gives it. */
interface GivenProps {
  component: string;
  props: readonly string[];
}

/**
 * The element picked, as the page read it.
 */
export interface SetterElement {
  /** The classes its class attribute itself gave, as the framework last set it (Svelte's `class` symbol, React's `memoizedProps.className`); null where the framework keeps none. Never the class list, which code adds to (C6 D1). */
  attributeClasses: readonly string[] | null;
  /** Its class list. */
  classes: readonly string[];
  /** What each component it stands in was given where it is used, by its file (core stage-tune `TuneGiven`); absent where the page can't tell. */
  given?: readonly GivenProps[] | undefined;
  /** Its own place: Svelte's `__svelte_meta.loc`, a stamp; null where it has none. */
  place: PagePlace | null;
  /** The component call sites it stands in, innermost first. */
  uses: readonly PagePlace[];
  /** The components round it, between it and the element it stands in, innermost first (core stage-tune `TuneWrap`); absent where the page can't tell. */
  wraps?: readonly Wrap[] | undefined;
}

/**
 * What wins one longhand, as the page's cascade read it (core stage-tune `TuneDeclared`).
 */
type SetterDeclared =
  | (RuleWinner & {
      /** The element's classes the rule's selector names. */
      classes: readonly string[];
      kind: "rule";
    })
  | { kind: "inline" }
  | { kind: "default" };

/**
 * One longhand of a Tune property and what wins it on the element.
 */
export interface SetterWinner {
  declared: SetterDeclared;
  /** Which way its element's text runs: what side each logical name is (core stage-tune `TuneAsk.flow`). */
  flow: Flow;
  /** A physical longhand (`padding-left`). */
  longhand: string;
  property: TuneProperty;
}

export interface SetterAsk {
  element: SetterElement;
  /** Walk the element's class even where no winner is a rule's, for This line's places. */
  line?: boolean;
  /** The custom properties some rule of the page reads, each with the properties of the declarations that read it. */
  reads?: Readonly<Record<string, readonly string[]>>;
  /** The stylesheet that holds the page's utilities (Tailwind's entry), from the root or absolute; null where none does. */
  utilities: string | null;
  winners: readonly SetterWinner[];
}

/* --- What is answered ------------------------------------------------------- */

/**
 * A string literal, template, Svelte attribute text, class key or `class:` directive in a file, and one class in it.
 */
export interface LiteralSpan {
  /** The branches its first route takes to the element (a conditional's, a variant group's option, a class key's): the condition it applies under. */
  choices: readonly { branch: string; id: string }[];
  /** Every whole class it holds. */
  classes: string[];
  /** Every route it takes passes a condition, a choice's or an `a && b`'s: an element of its line may not have it. */
  conditional: boolean;
  end: number;
  /** A class object's key: its whole property, which goes with its last class. */
  entry?: { end: number; start: number };
  /** Its file, absolute. */
  file: string;
  /** Where text can go in so the literal gains a class; null for a name (an identifier key, a directive). */
  insertAt: number | null;
  kind: Literal["kind"];
  /** Those of its classes no merge drops for one of a literal that may apply with it: every element it applies on carries them ({@link lastingOf}). */
  lasting: string[];
  /** Its 1-based line. */
  line: number;
  /** The component that gives classes of its own in its place, by name, where its attribute is gone (`class: c = "px-4"`, `c ?? "px-4"`), or is empty too (`c || "px-4"`); null for none. */
  spares: { component: string; empty: boolean } | null;
  /** Where it stands: on the tag the walk started at, on a use-site tag up the element's chain, or elsewhere (a binding, an import, a recipe) that every line reading it draws. */
  stands: "tag" | "use" | "shared";
  start: number;
  /** The class's own span in it. */
  token: { at: number; name: string };
  /** It stands in for a prop a use of the component leaves out: another use of the line may pass classes that read the same. */
  unpassed: boolean;
}

/**
 * What Remove may do with a setter.
 */
interface RemoveFacts {
  /** Every use: delete the setter (a token from its literal, a declaration from its rule, a class from an `@apply`), or hand off because it sets more than the removed property. */
  every: "delete" | "agent";
  /** This line: the same deletion (the setter stands on the tag), or a class giving the runner-up's value added on the line (the setter is shared: nothing shared is deleted). */
  line: "as-every" | "runner-up";
  /** What the setter sets besides the removed property. */
  others: string[];
}

/**
 * Why no setter is proven, in words, with each candidate.
 */
interface NotProven {
  /**
   * Of `holders` where elimination left several (`several`), those proven
   * to apply on the element: under no condition on some route, or holding
   * a class on the element no other literal in reach holds. A class added
   * beside one of these moves the element; beside any other holder it may
   * not, which the page can't tell.
   */
  applying: LiteralSpan[];
  /** The literals holding the class that elimination left (every holder where the reach is open). */
  holders: LiteralSpan[];
  kind: "not-proven";
  longhand: string;
  /** Where the walk could not follow the class. */
  opens: Open[];
  reason:
    | "no-place"
    | "no-class"
    | "tailwind"
    | "open"
    | "none"
    | "several"
    | "contradiction"
    | "utility";
  /** The reason in words. */
  said: string;
  /** The class that wins it, where one does. */
  token: string | null;
  /** A project utility's declarations the winner could be (`several`). */
  utility: { file: string; start: number }[];
}

/**
 * Whether a class added at each of This line's places merges with a literal setter (a merging call covers both); null where it can't be told.
 */
export interface LineMerges {
  /** As the last argument of the tag's own call; null where the tag's class is no call. */
  call: boolean | null;
  /** At each use-site prop of `LineFacts.props`, in order; `later` where they merge and the setter stands after what the prop gives, so it is the one kept. */
  props: (boolean | "later" | null)[];
}

export type SetterAnswer =
  | {
      /** Classes of the property in the literal's own states that a merge may have dropped from the element for it: what applies again once it goes, each with every class its literal holds. */
      hides: {
        applies: Hidden["applies"];
        at: string;
        beside: string[];
        name: string;
      }[];
      kind: "literal";
      lineMerges: LineMerges;
      longhand: string;
      /** Every route from the literal to the element passes a merging call: true; none: false; some: null. */
      merges: boolean | null;
      /** Alone in reach, or by elimination, with its proofs. */
      proven: "alone" | "eliminated";
      proofs: Proof[];
      remove: RemoveFacts;
      setter: LiteralSpan;
      token: string;
    }
  | {
      kind: "utility";
      longhand: string;
      remove: RemoveFacts;
      setter: UtilitySetter;
      token: string;
    }
  | NotProven
  /** Set by a rule written in a stylesheet, an inline style, or nothing: the trace's rule and inline paths place it. */
  | { kind: "not-a-class"; longhand: string };

/**
 * Where This line can add a class to the element.
 */
export interface LineFacts {
  /** The tag's own class attribute: none, text (`class="…"`), or an expression, with the call it is when it is one. */
  attribute:
    | { kind: "none" }
    | { end: number; kind: "text"; start: number }
    | {
        call: {
          at: number;
          identity: string;
          merges: boolean | null;
          /** How it takes one more class: a last argument, or a `class` key of its props. */
          takes: "argument" | "class-key" | null;
        } | null;
        end: number;
        kind: "expression";
        start: number;
      };
  /** The classes the literals the walk met in that attribute write. */
  classes: string[];
  /** The tag the walk started at: the element's own, or its nearest project use site when a library draws it. */
  file: string;
  /** The attribute its class is written in (`class`, JSX's `className`), or a class added there is given. */
  key: string;
  /** The functions that put the element's classes together whose merging isn't in their code: one more class passed through one is its own to keep or drop. */
  mergers: Open[];
  /** What the merging calls its class passes go through: the project's own mergers, null for one that can't be called. */
  merges: (Merge | null)[];
  /** Whether the tag is the element's own; false for its nearest project use site. */
  own: boolean;
  /** The use-site props the reach passes, innermost use first: a class at that use site's attribute reaches the element. */
  props: {
    /** Its attribute on the use-site tag; null where the tag passes it by a spread or not at all. */
    attribute: { end: number; start: number } | null;
    /** The calls the walk met in that attribute, as the tag's own call is told: where one class more goes in the call its value is. */
    calls: {
      at: number;
      identity: string;
      merges: boolean | null;
      takes: "argument" | "class-key" | null;
    }[];
    /** The classes the literals the walk met in that attribute write. */
    classes: string[];
    file: string;
    key: string;
    /** The spread on that tag that can give the prop in place of one written there; null for none. */
    replaced: Replacing | null;
    /** Where the use-site tag starts in its file. */
    tag: number;
  }[];
  /** The spread on the start tag that can give its class in place of one written there; null for none. */
  replaced: Replacing | null;
  /** The use sites whose component takes a class that isn't proven to reach the element, innermost use first: it goes to another element of the component's (`no`), or may (`unsure`). */
  strays: { component: string; lands: "no" | "unsure" }[];
  tag: { end: number; start: number };
}

export interface Setters {
  /** Where This line can add a class; null where the element's place isn't confirmed or no winner is a class. */
  line: LineFacts | null;
  /** How the element's place was found: confirmed where the page read it, at its nearest project use site (a library's element), or not at all. */
  placed: "own" | "use-site" | "none";
  /** Of an element a slot was given to draw ({@link slotOf}): the slot's tag, what `line` is for one drawn there, and whether each winner's answer is that tag's; null for any other. */
  slot: {
    line: LineFacts | null;
    place: PagePlace | null;
    sets: boolean[];
  } | null;
  /** One answer per winner, in order. */
  winners: SetterAnswer[];
}

/* --- The place ---------------------------------------------------------------- */

const NODE_MODULES = "/node_modules/";

type Placed =
  | { kind: "start"; placed: "own" | "use-site"; start: Start }
  | { kind: "none"; said: string };

/** A file the place reads, or null where it can't be read. */
const readOrNull = (file: string) =>
  TuneProject.use((project) =>
    project.read(file).pipe(Effect.orElseSucceed((): Code | null => null))
  );

/** A page place's file, absolute. */
const fileOf = (root: string, { file }: Pick<PagePlace, "file">): string =>
  isAbsolute(file) ? file : resolve(root, file);

/** What the components an element stands in were given, by their files: of one it stands in twice, what either was. */
function givenBy(
  root: string,
  given: SetterElement["given"]
): NonNullable<Start["given"]> {
  const out = new Map<string, Set<string>>();
  for (const { component, props } of given ?? []) {
    const file = fileOf(root, { file: component });
    out.set(file, new Set([...(out.get(file) ?? []), ...props]));
  }
  return out;
}

/** A use site as a file and the offset its tag starts at, when the file opens a tag there. */
const useOf = Effect.fnUntraced(function* (
  root: string,
  place: PagePlace
): Effect.fn.Return<Use | null, never, TuneProject> {
  const file = fileOf(root, place);
  const code = yield* readOrNull(file);
  const offset = code ? offsetAt(code.text, place.line, place.column) : -1;
  return code && tagPathAtOffset(code, offset) ? { file, offset } : null;
});

/** The use sites of a chain whose files open a tag where the page read them, innermost first. */
const usesOf = Effect.fnUntraced(function* (
  root: string,
  places: readonly PagePlace[]
): Effect.fn.Return<Use[], never, TuneProject> {
  const uses: Use[] = [];
  for (const one of places) {
    const use = yield* useOf(root, one);
    if (use) {
      uses.push(use);
    }
  }
  return uses;
});

/**
 * The element's place confirmed in the file it names (or its nearest project use site, for a library's element), and the use sites past it: where its class is walked from.
 */
const placeOf = Effect.fnUntraced(function* (
  element: Pick<SetterElement, "given" | "place" | "uses">
): Effect.fn.Return<Placed, never, TuneProject> {
  const { root } = yield* TuneProject;
  const given = givenBy(root, element.given);
  const uses = yield* usesOf(root, element.uses);
  const { place } = element;
  const file = place ? fileOf(root, place) : null;
  const code = file ? yield* readOrNull(file) : null;
  const path =
    place && code
      ? elementPathAt(code, offsetAt(code.text, place.line, place.column))
      : null;
  // A library's file, or none on disk (a virtual module): the element is drawn by code outside the project's files.
  const library = !(file && code) || file.includes(NODE_MODULES);
  if (path && code && !library) {
    return {
      kind: "start",
      placed: "own",
      start: { code, given, path, uses, drawnByLibrary: false },
    };
  }
  if (place && !(path || library)) {
    return {
      kind: "none",
      said: `${place.file}:${place.line}:${place.column} opens no tag`,
    };
  }
  // A library's element, or one generated code draws: walked from its nearest project use site (plan 3.1).
  const index = uses.findIndex((one) => !one.file.includes(NODE_MODULES));
  const use = uses[index];
  const there = use ? yield* readOrNull(use.file) : null;
  const at = use && there ? tagPathAtOffset(there, use.offset) : null;
  if (!(there && at)) {
    return { kind: "none", said: "it has no place in the project's files" };
  }
  return {
    kind: "start",
    placed: "use-site",
    start: {
      code: there,
      given,
      path: at,
      uses: uses.slice(index + 1),
      drawnByLibrary: true,
    },
  };
});

/** The elements the tag at a place of the project's opens by a name its file binds (walk.ts `elementsNamed`), in the use sites it is drawn from; none where it opens none. */
export const elementsAt = Effect.fnUntraced(function* (
  element: Pick<SetterElement, "place" | "uses">
): Effect.fn.Return<string[], never, TuneProject> {
  const placed = yield* placeOf(element);
  return placed.kind === "start" && placed.placed === "own"
    ? yield* elementsNamed(placed.start)
    : [];
});

/* --- Facts -------------------------------------------------------------------- */

/** Whether a declaration of `name` sets a longhand of Tune property `property`: every side of it is one, whichever way text runs. */
const setsProperty = (name: string, property: TuneProperty): boolean =>
  TUNE_SIDES[property].some((side) =>
    givesLonghand(name, longhandOf(property, side), "lt")
  );

/** What a shorthand of a Tune property's longhands sets besides them: `border` its style and colour too. */
const SHORTHAND_PARTS: Record<string, readonly string[]> = {
  border: ["border-width", "border-style", "border-color"],
  "border-top": ["border-width", "border-style", "border-color"],
  "border-right": ["border-width", "border-style", "border-color"],
  "border-bottom": ["border-width", "border-style", "border-color"],
  "border-left": ["border-width", "border-style", "border-color"],
  outline: ["outline-width", "outline-style", "outline-color"],
  font: [
    "font-size",
    "font-family",
    "font-weight",
    "font-style",
    "line-height",
  ],
  background: [
    "background-color",
    "background-image",
    "background-position",
    "background-size",
    "background-repeat",
  ],
};

/**
 * The properties declarations named `written` set besides Tune property
 * `property`'s own. A custom property counts where a declaration of
 * another property reads it on the page (`reads`): tailwind-super-corners'
 * `--sc-gap`, which `p-space-2` sets beside its padding and the concentric
 * radius of what it holds reads through `--sc-odd`. One nothing reads,
 * or only the property's own declarations read (Tailwind's `--tw-shadow`,
 * composed into `box-shadow`), goes with the property.
 */
function othersOf(
  written: readonly string[],
  property: TuneProperty,
  reads: Readonly<Record<string, readonly string[]>>
): string[] {
  const own = (name: string) => setsProperty(name, property);
  const others = new Set<string>();
  for (const name of written) {
    const readers = name.startsWith("--") ? (reads[name] ?? []) : null;
    if (AT_PROPERTY.has(name) || readers?.every(own)) {
      continue;
    }
    const parts = own(name) ? (SHORTHAND_PARTS[name] ?? []) : [name];
    for (const part of parts) {
      if (!own(part)) {
        others.add(part);
      }
    }
  }
  return [...others];
}

/** What Remove may do with a setter that sets `others` besides the property, standing where `stands` says. */
const removeOf = (
  others: string[],
  stands: LiteralSpan["stands"]
): RemoveFacts => ({
  others,
  every: others.length === 0 ? "delete" : "agent",
  line: stands === "tag" ? "as-every" : "runner-up",
});

/** What a class writes, by name. */
export const writtenNames = (tw: Tailwind, token: string): string[] =>
  (writtenBy(tw, token) ?? []).map((one) => one.property);

/** Whether all of `routes` pass `test`: true; none: false; some: null. */
const allOf = (
  routes: readonly Route[],
  test: (route: Route) => boolean
): boolean | null => {
  const passing = routes.filter(test).length;
  if (passing === routes.length) {
    return true;
  }
  return passing === 0 ? false : null;
};

/** Where a literal stands: inside the walk's start tag, inside a use-site tag of the chain, or elsewhere. */
function standsOf(
  literal: Literal,
  start: Start,
  useTags: readonly { end: number; file: string; start: number }[]
): LiteralSpan["stands"] {
  const tag = start.path.at(-1) as Node;
  const inside = (one: { end: number; file: string; start: number }) =>
    literal.file === one.file &&
    literal.start >= one.start &&
    literal.end <= one.end;
  if (inside({ file: start.code.file, start: tag.start, end: tag.end })) {
    return "tag";
  }
  return useTags.some(inside) ? "use" : "shared";
}

/** What each of the merging calls `ids` goes through; every one of the reach's, for none named. */
const mergesOf = (
  { merges }: Pick<Reach, "merges">,
  ids: readonly string[] = [...merges.keys()]
): (Merge | null)[] =>
  ids.length > 0 ? ids.map((id) => merges.get(id) ?? null) : [null];

/** Each literal's {@link LiteralSpan.lasting}, told once a walk. */
const lastingKept = new WeakMap<Literal, string[]>();
function lastingOf(tw: Tailwind, literal: Literal, reach: Reach): string[] {
  let lasting = lastingKept.get(literal);
  if (!lasting) {
    const names = literal.tokens.map((one) => one.name);
    const others = new Set(
      reach.literals.flatMap((one) =>
        one === literal || excludes(one, literal)
          ? []
          : one.tokens.map((each) => each.name)
      )
    );
    const through = literal.routes.flatMap((one) => one.merges);
    lasting =
      through.length === 0
        ? names
        : names.filter(
            (name) => !droppedFor(mergesOf(reach, through), tw, name, others)
          );
    lastingKept.set(literal, lasting);
  }
  return lasting;
}

/** The component that stands something else in for the prop a use passes `literal` by ({@link Passage.spares}); null for none. */
const sparedBy = (
  { end, file, start }: Literal,
  passages: readonly Passage[]
): LiteralSpan["spares"] => {
  const passed = passages.find(
    (one) =>
      one.spares !== null &&
      one.file === file &&
      one.attribute !== null &&
      one.attribute.start <= start &&
      end <= one.attribute.end
  );
  return passed
    ? { component: passed.component, empty: passed.spares === "empty" }
    : null;
};

/** A literal of `reach` as answered, one class of it named. */
const spanOf = (
  literal: Literal,
  reach: Reach,
  token: string,
  stands: LiteralSpan["stands"],
  lasting: string[]
): LiteralSpan => ({
  choices: literal.routes[0]?.choices ?? [],
  classes: literal.tokens.map((one) => one.name),
  conditional: literal.routes.every(
    (one) => one.choices.length > 0 || one.optional
  ),
  file: literal.file,
  start: literal.start,
  end: literal.end,
  ...(literal.entry ? { entry: literal.entry } : {}),
  line: literal.line,
  kind: literal.kind,
  insertAt: literal.insertAt,
  lasting,
  stands,
  token: literal.tokens.find((one) => one.name === token) ?? {
    at: literal.start,
    name: token,
  },
  spares: sparedBy(literal, reach.passages),
  unpassed: literal.routes.every(({ choices }) =>
    choices.some((one) => one.unpassed === true)
  ),
});

/** The expression a class attribute holds (`class={…}`, `className={…}`); null for text or a JSX string. */
function expressionOf(attribute: Node): Node | null {
  const value = attribute.value as unknown;
  const one = (
    Array.isArray(value) && value.length === 1 ? value[0] : value
  ) as Node | null;
  if (one?.type === "ExpressionTag" || one?.type === "JSXExpressionContainer") {
    return (one.expression as Node | undefined) ?? null;
  }
  return null;
}

/** The classes the literals the walk met in `attribute` of `file` write. */
const classesIn = (
  { literals }: Reach,
  file: string,
  attribute: Passage["attribute"]
): string[] =>
  attribute
    ? [
        ...new Set(
          literals
            .filter((one) => writtenAt(one, { attribute, file }))
            .flatMap(({ tokens }) => tokens.map(({ name }) => name))
        ),
      ]
    : [];

/** Where This line can add a class to the walk's start tag, and the use-site props the reach passes whose value reaches its class. */
function lineFacts(
  start: Start,
  reach: Reach,
  jsx: JsxClass,
  onElement: ReadonlySet<string> | null
): LineFacts {
  const tag = start.path.at(-1) as Node;
  const { code } = start;
  const { key } = classKeysOf(code, tag, jsx);
  const named = attributeNamed(tag, key);
  const expression = named ? expressionOf(named) : null;
  let attribute: LineFacts["attribute"] = { kind: "none" };
  if (named && expression) {
    const call =
      expression.type === "CallExpression"
        ? reach.calls.find(
            (one) => one.file === code.file && one.at === expression.start
          )
        : undefined;
    attribute = {
      kind: "expression",
      start: named.start,
      end: named.end,
      call: call
        ? {
            at: call.at,
            identity: call.identity,
            merges: call.merges,
            takes: call.takes,
          }
        : null,
    };
  } else if (named) {
    attribute = { kind: "text", start: named.start, end: named.end };
  }
  const props: LineFacts["props"] = [];
  const strays: LineFacts["strays"] = [];
  // A use-site prop is a place for a class only where its value is what reaches the element's class, by every way its component takes there ({@link lands}); a prop the tag spreads as an object passes keys, and a class written there reaches nothing. The use of a component that only hands the element its props is no line of the element's.
  const carrying = reach.passages.filter(
    (each) => each.carriesClass && !each.handed
  );
  const met = new Set<string>();
  for (const one of carrying) {
    const keyed = (each: typeof one) => `${each.file}:${each.tag}:${each.key}`;
    if (met.has(keyed(one))) {
      continue;
    }
    met.add(keyed(one));
    const landing = lands(
      carrying.filter((each) => keyed(each) === keyed(one)),
      reach,
      onElement
    );
    if (landing === "yes") {
      const span = one.attribute;
      props.push({
        classes: classesIn(reach, one.file, span),
        file: one.file,
        tag: one.tag,
        key: one.key,
        replaced: one.replaced,
        attribute: span,
        calls: span
          ? reach.calls
              .filter(
                (call) =>
                  call.file === one.file &&
                  span.start <= call.at &&
                  call.at < span.end
              )
              .map(({ at, identity, merges, takes }) => ({
                at,
                identity,
                merges,
                takes,
              }))
          : [],
      });
    } else {
      strays.push({ component: one.component, lands: landing });
    }
  }
  return {
    classes: classesIn(
      reach,
      code.file,
      attribute.kind === "none" ? null : attribute
    ),
    file: code.file,
    key,
    mergers: reach.opens.filter((one) => one.merger),
    merges: mergesOf(reach),
    own: !start.drawnByLibrary,
    tag: { start: tag.start, end: tag.end },
    attribute,
    props,
    replaced: reach.replaced,
    strays,
  };
}

/** The literals that stand after what `passage` gives in a call that merges both: of two classes that set one thing in the same states, the merge keeps theirs. */
const keptOver = (passage: Passage, { literals }: Reach): Literal[] =>
  literals.filter(
    (one, at) =>
      at >= passage.met &&
      !writtenAt(one, passage) &&
      one.routes.some((route) =>
        route.merges.some((id) => passage.merges.includes(id))
      )
  );

/** Whether a class added at each This-line place merges with literal setter `setter`: a merging call that covers both. */
function lineMergesOf(
  setter: Literal,
  reach: Reach,
  line: LineFacts
): LineMerges {
  const call =
    line.attribute.kind === "expression" ? line.attribute.call : null;
  let atCall: boolean | null = null;
  if (call && call.merges !== true) {
    atCall = call.merges;
  } else if (call) {
    // The call merges itself (`|merge:` at its place) or through a function's body (`>` its place, then the merge inside).
    const own = `|merge:${line.file}:${call.at}`;
    const through = `>${line.file}:${call.at}`;
    atCall = allOf(setter.routes, (route) =>
      route.merges.some((id) => id === own || id.startsWith(through))
    );
  }
  return {
    call: atCall,
    props: line.props.map((prop) => {
      const passage = reach.passages.find(
        (one) =>
          one.file === prop.file && one.tag === prop.tag && one.key === prop.key
      );
      if (!passage) {
        return null;
      }
      const covers = allOf(setter.routes, (route) =>
        route.merges.some((id) => passage.merges.includes(id))
      );
      return covers && keptOver(passage, reach).includes(setter)
        ? "later"
        : covers;
    }),
  };
}

/* --- One winner --------------------------------------------------------------- */

interface Context {
  css: CssParse | null;
  entry: string | null;
  jsx: JsxClass;
  /** The element's class list. */
  listed: ReadonlySet<string>;
  /** The classes the active and absence proofs read; null where none can be. */
  onElement: ReadonlySet<string> | null;
  reach: Reach | null;
  /** The custom properties some rule of the page reads ({@link SetterAsk}). */
  reads: Readonly<Record<string, readonly string[]>>;
  /** The toolchain root. */
  root: string;
  start: Start | null;
  startSaid: string;
  tw: Tailwind | null;
  twSaid: string | null;
  useTags: { end: number; file: string; start: number }[];
}

const notProven = (
  longhand: string,
  token: string | null,
  reason: NotProven["reason"],
  said: string,
  more: Partial<
    Pick<NotProven, "applying" | "holders" | "opens" | "utility">
  > = {}
): NotProven => ({
  kind: "not-proven",
  longhand,
  token,
  reason,
  said,
  applying: more.applying ?? [],
  holders: more.holders ?? [],
  opens: more.opens ?? [],
  utility: more.utility ?? [],
});

/** The classes among the rule's whose own rule the winner is: Tailwind prints the longhand for it at the winner's place (without PostCSS to read the print, any class Tailwind writes the longhand with). */
const classesWriting = (
  tw: Tailwind,
  css: CssParse | null,
  declared: RuleWinner & { classes: readonly string[] },
  asked: Pick<SetterWinner, "flow" | "longhand">
): string[] =>
  declared.classes.filter((one) =>
    css
      ? printsWinner(tw, css, one, declared, asked)
      : (writtenBy(tw, one) ?? []).some((each) =>
          givesLonghand(each.property, asked.longhand, asked.flow)
        )
  );

/** A class from a project utility: its body's declaration. */
const utilityAnswer = Effect.fnUntraced(function* (
  ctx: Context & { css: CssParse; entry: string; tw: Tailwind },
  winner: SetterWinner & { declared: { kind: "rule" } },
  token: string
): Effect.fn.Return<SetterAnswer> {
  const found = yield* utilitySetter({
    entry: ctx.entry,
    flow: winner.flow,
    longhand: winner.longhand,
    parse: ctx.css,
    token,
    tw: ctx.tw,
    winner: winner.declared,
  });
  return utilityAnswered(ctx, winner, token, found);
});

/** A utility body's reading as the winner's answer: its `@apply`ed class or declaration, or why it isn't proven. */
function utilityAnswered(
  ctx: Context & { tw: Tailwind },
  winner: SetterWinner,
  token: string,
  found: UtilitySetter | UtilityRefusal
): SetterAnswer {
  const { longhand, property } = winner;
  switch (found.kind) {
    case "functional":
      return notProven(
        longhand,
        token,
        "utility",
        `\`${found.utility}\` is a functional @utility`
      );
    case "unmatched":
      return notProven(
        longhand,
        token,
        "utility",
        `@utility ${found.utility}: ${found.why}`
      );
    case "several":
      return notProven(
        longhand,
        token,
        "utility",
        `@utility ${found.utility} writes it in several places alike`,
        { utility: found.candidates }
      );
    case "applied":
      return {
        kind: "utility",
        longhand,
        token,
        setter: found,
        remove: removeOf(
          othersOf(
            writtenNames(ctx.tw, found.applied.name),
            property,
            ctx.reads
          ),
          "shared"
        ),
      };
    case "declaration":
      return {
        kind: "utility",
        longhand,
        token,
        setter: found,
        remove: removeOf(
          othersOf([found.found.property], property, ctx.reads),
          "shared"
        ),
      };
  }
}

/** A rule the project writes that sets the winner by a class its `@apply` lists (`body { @apply text-tx; }`): that class, as a utility's `@apply` gives it; not a class's where no `@apply` does. */
const appliedRuleAnswer = Effect.fnUntraced(function* (
  ctx: Context & { css: CssParse; entry: string; tw: Tailwind },
  winner: SetterWinner & { declared: { kind: "rule" } }
): Effect.fn.Return<SetterAnswer> {
  const found = yield* ruleBodySetter({
    entry: ctx.entry,
    flow: winner.flow,
    longhand: winner.longhand,
    parse: ctx.css,
    tw: ctx.tw,
    winner: winner.declared,
  });
  if (!found) {
    return { kind: "not-a-class", longhand: winner.longhand };
  }
  // The class the rule applies; where it is a project utility followed into its own body, that utility.
  let token: string;
  if (found.kind === "applied") {
    token = found.applied.name;
  } else if (found.kind === "declaration") {
    token = found.through.at(-1) ?? "";
  } else {
    token = found.utility;
  }
  return utilityAnswered(ctx, winner, token, found);
});

/** The classes of `property` written under `token`'s own variants that a merge may have dropped from the element for it ({@link hiddenIn}), each with its place. */
function hidesOf(
  ctx: Context & { tw: Tailwind },
  reach: Reach,
  property: TuneProperty,
  setter: { literal: Literal; token: string }
): Extract<SetterAnswer, { kind: "literal" }>["hides"] {
  const { token } = setter;
  const { variants } = baseOf(token);
  const hides = (name: string): boolean =>
    name !== token &&
    baseOf(name).variants === variants &&
    setBy(ctx.tw, name).some((one) => setsProperty(one.property, property));
  return hiddenIn(
    reach,
    setter,
    hides,
    (name) => droppedFor(mergesOf(reach), ctx.tw, name, ctx.listed),
    ctx.listed,
    ctx.onElement
  ).map((one) => ({
    applies: one.applies,
    at: `${relative(ctx.root, one.literal.file)}:${one.literal.line}`,
    beside: one.literal.tokens.map((each) => each.name),
    name: one.name,
  }));
}

/** A Tailwind utility the element carries: the literal that holds it. */
function literalAnswer(
  ctx: Context & { tw: Tailwind },
  start: Start,
  reach: Reach,
  winner: SetterWinner,
  token: string
): SetterAnswer {
  const { longhand, property } = winner;
  // A library's element: its own merge may drop a class, which no route shows, so absence proves nothing.
  const placement = placementOf(
    reach,
    token,
    ctx.onElement,
    !start.drawnByLibrary
  );
  const span = (one: Literal) =>
    spanOf(
      one,
      reach,
      token,
      standsOf(one, start, ctx.useTags),
      lastingOf(ctx.tw, one, reach)
    );
  switch (placement.kind) {
    case "open":
      return notProven(
        longhand,
        token,
        "open",
        "its class expression has parts the walk can't follow",
        { holders: placement.holders.map(span), opens: placement.opens }
      );
    case "none":
      return notProven(
        longhand,
        token,
        "none",
        `\`${token}\` is in no literal the class expression reaches`
      );
    case "several": {
      const active = new Set(
        placement.proofs.flatMap((one) =>
          one.how === "active" ? [one.literal] : []
        )
      );
      const holders = placement.holders.map((one) => ({
        literal: one,
        span: span(one),
      }));
      return notProven(
        longhand,
        token,
        "several",
        `\`${token}\` is in ${placement.holders.length} literals the page's classes don't tell apart`,
        {
          holders: holders.map((one) => one.span),
          applying: holders.flatMap((one) =>
            active.has(one.literal.id) ||
            one.literal.routes.some(
              (route) => !route.optional && everyTaken(route)
            )
              ? [one.span]
              : []
          ),
        }
      );
    }
    case "contradiction":
      return notProven(
        longhand,
        token,
        "contradiction",
        `every literal holding \`${token}\` is proven inactive`,
        { holders: placement.holders.map(span) }
      );
    case "eliminated":
    case "one": {
      const setter = span(placement.setter);
      return {
        kind: "literal",
        hides: hidesOf(ctx, reach, property, {
          literal: placement.setter,
          token,
        }),
        longhand,
        token,
        setter,
        proven: placement.kind === "one" ? "alone" : "eliminated",
        proofs: placement.kind === "eliminated" ? placement.proofs : [],
        merges: allOf(
          placement.setter.routes,
          (route) => route.merges.length > 0
        ),
        remove: removeOf(
          othersOf(writtenNames(ctx.tw, token), property, ctx.reads),
          setter.stands
        ),
        lineMerges: lineMergesOf(
          placement.setter,
          reach,
          lineFacts(start, reach, ctx.jsx, ctx.onElement)
        ),
      };
    }
  }
}

/** The setter of one winner. */
const answerOf = Effect.fnUntraced(function* (
  ctx: Context,
  winner: SetterWinner
): Effect.fn.Return<SetterAnswer> {
  const { longhand, declared } = winner;
  const { tw, entry, css } = ctx;
  if (declared.kind !== "rule" || !entry) {
    return { kind: "not-a-class", longhand };
  }
  if (!tw) {
    return ctx.twSaid
      ? notProven(longhand, null, "tailwind", ctx.twSaid)
      : { kind: "not-a-class", longhand };
  }
  const writing = classesWriting(tw, css, declared, winner);
  const [token] = writing;
  if (!token) {
    // A rule of the project's that names no class of the element may still set it by a class it applies, read as a utility's body is.
    return css
      ? yield* appliedRuleAnswer(
          { ...ctx, css, entry, tw },
          { ...winner, declared }
        )
      : { kind: "not-a-class", longhand };
  }
  if (writing.length > 1) {
    return notProven(
      longhand,
      null,
      "no-class",
      `${writing.join(", ")} each write ${longhand} in the winning rule`
    );
  }
  if (css && isProjectUtility(css, entry, token)) {
    return yield* utilityAnswer(
      { ...ctx, css, entry, tw },
      { ...winner, declared },
      token
    );
  }
  if (!(ctx.start && ctx.reach)) {
    return notProven(longhand, token, "no-place", ctx.startSaid);
  }
  return literalAnswer({ ...ctx, tw }, ctx.start, ctx.reach, winner, token);
});

/**
 * The classes the active and absence proofs read: the attribute's own (with
 * the `class:` directives the element carries); else the class list, where
 * the element's own tag is the start and no code can reach it to add one;
 * else none.
 */
function classesOn(
  element: SetterElement,
  start: Start | null,
  reach: Reach | null
): ReadonlySet<string> | null {
  const listed = new Set(element.classes);
  if (element.attributeClasses) {
    const directives = (reach?.literals ?? [])
      .filter((one) => one.kind === "directive")
      .flatMap((one) => one.tokens.map((each) => each.name));
    return new Set([
      ...element.attributeClasses,
      ...directives.filter((one) => listed.has(one)),
    ]);
  }
  const tag = start?.path.at(-1);
  return tag && start && !start.drawnByLibrary && !touchedByCode(tag)
    ? listed
    : null;
}

/** The project's Tailwind from the utilities' stylesheet, or why it didn't load. */
const tailwindFor = (entry: string | null) =>
  Effect.gen(function* () {
    if (!entry) {
      return { tw: null, said: null };
    }
    const project = yield* TuneProject;
    return yield* project.tailwind(entry).pipe(
      Effect.map((tw) => ({ tw, said: null })),
      Effect.catchTag("TailwindUnloaded", (error) =>
        Effect.succeed({
          tw: null,
          said: `the project's Tailwind didn't load from ${error.entry}: ${String(error.cause)}`,
        })
      )
    );
  });

/** What a component round an element was given to draw: the element itself, a library's component that draws it, or one of the project's. */
type Given = "element" | "library" | "component";

const sameTag = (a: Start, b: Start): boolean =>
  a.code.file === b.code.file && a.path.at(-1)?.start === b.path.at(-1)?.start;

/** Whether the class the tag of `start` gives is on `element`, whose component was given it, or a library's component that draws it: the one puts it on what it is given, beside that one's own (slot.ts), and the other draws the element with it, as the classes there say ({@link landsOn}). */
const slotLands = Effect.fnUntraced(function* (
  start: Start,
  given: Given,
  element: SetterElement
): Effect.fn.Return<boolean, never, TuneProject> {
  const by = given === "component" ? null : yield* packageNamed(start);
  if (!(by && (yield* drawnWith(by)).joins)) {
    return false;
  }
  if (given === "element") {
    return true;
  }
  const reach = yield* reachOf(start);
  const listed = new Set(element.classes);
  const on = { listed, onElement: classesOn(element, start, reach), tw: null };
  return (yield* landsOn(element, start, reach, on)) === "yes";
});

/** What the component the tag of `start` calls does with `inner`, the tag it draws: writes it, puts the tag's class on the element it was given beside its own (`slot`), puts none on it, or may. */
const putsOn = Effect.fnUntraced(function* (
  start: Start,
  {
    element,
    given,
    inner,
  }: { element: SetterElement; given: Given; inner: Start },
  tuned: readonly string[]
): Effect.fn.Return<
  "may" | "none" | "slot" | "unknown" | "writes",
  never,
  TuneProject
> {
  const called = yield* inPackages(calledAt(start));
  if (writes(called, inner)) {
    return "writes";
  }
  if (yield* slotLands(start, given, element)) {
    return "slot";
  }
  const [one, ...others] = called;
  if (!one || others.length > 0) {
    return "unknown";
  }
  if (one.file.includes(NODE_MODULES)) {
    return yield* packagePuts(start, one, tuned);
  }
  return (yield* remakes(one)) ? "may" : "none";
});

/** What the components round an element put on it ({@link slotOf}). */
interface Slotted {
  /** Whether a class given the library's component that draws the element is on it: the slot's is, which that one was given. */
  lands: boolean;
  round: Start["round"];
  slot: { at: SetterElement; given: Given; placed: Placed } | null;
}

/**
 * What the components round `element` put on it
 * ({@link SetterElement.wraps}). Each either writes what it draws, or was
 * given it: a slot. `slot` is the one whose class is on the element beside
 * its own ({@link slotLands}), as the element would be drawn at that tag;
 * null for none. `round` is told where no other gives it a class, by its
 * tag or of its own, and the tag of one that may: one given a component of
 * the project's hands its class to that one, whose code then puts it where
 * it may.
 */
const slotOf = Effect.fnUntraced(function* (
  element: SetterElement,
  own: Placed,
  tw: Tailwind | null
): Effect.fn.Return<Slotted, never, TuneProject> {
  const { wraps, ...bare } = element;
  const untold: Slotted = { lands: false, round: undefined, slot: null };
  if (!(wraps && own.kind === "start")) {
    return untold;
  }
  const tuned = element.classes.filter(
    (one) =>
      !tw ||
      writtenNames(tw, one).some((name) =>
        TUNE_PROPERTIES.some((property) => setsProperty(name, property))
      )
  );
  let inner = own.start;
  let given: Given = inner.drawnByLibrary ? "library" : "element";
  let slot: Slotted["slot"] = null;
  for (const { place, uses } of wraps) {
    const at = { ...bare, place, uses };
    const placed = yield* placeOf(at);
    if (placed.kind !== "start" || placed.placed !== "own") {
      return untold;
    }
    const start: Start = { ...placed.start, round: "told" };
    // The tag a library's element is walked from is what draws it.
    if (sameTag(start, inner)) {
      continue;
    }
    const puts = yield* putsOn(start, { element, given, inner }, tuned);
    if (puts === "unknown") {
      return untold;
    }
    if (puts === "may") {
      return { lands: false, round: { by: start }, slot: null };
    }
    if (puts === "slot") {
      const drawnByLibrary = given === "library";
      slot = {
        at,
        given,
        placed: { ...placed, start: { ...start, drawnByLibrary } },
      };
    }
    inner = start;
    given = "component";
  }
  // The slot's class is on the element by the library's component it gave it to: so is any other given there.
  return {
    lands: slot?.given === "library",
    round: "told",
    slot,
  };
});

/** An element's class walked, and, of one a slot was given to draw, the class the slot's tag gives it ({@link slotOf}). */
export const walked = Effect.fnUntraced(function* (
  element: SetterElement,
  utilities: string | null,
  asked: { reads: Context["reads"]; rules: boolean }
) {
  const { root } = yield* TuneProject;
  const placed = yield* placeOf(element);
  const { tw } = yield* tailwindFor(utilities && resolve(root, utilities));
  const { lands: landed, round, slot } = yield* slotOf(element, placed, tw);
  return {
    own: yield* walkedAt(element, placed, utilities, asked, {
      lands: landed,
      round,
    }),
    slot:
      slot &&
      (yield* walkedAt(slot.at, slot.placed, utilities, asked, {
        lands: true,
        round: "told",
      })),
  };
});

/** An element's class walked from its place: where the walk started, its reach (null for one not asked for, or where it started nowhere), and what the answers read of the element. `lands` says a class given there is known to be on it, where a library draws it ({@link landsOn}). */
const walkedAt = Effect.fnUntraced(function* (
  element: SetterElement,
  placed: Placed,
  utilities: string | null,
  { reads, rules }: { reads: Context["reads"]; rules: boolean },
  { lands: landed, round }: { lands: boolean; round: Start["round"] }
) {
  const project = yield* TuneProject;
  const start = placed.kind === "start" ? { ...placed.start, round } : null;
  const entry = utilities ? resolve(project.root, utilities) : null;
  const tailwind = yield* tailwindFor(entry);
  const reach = start && rules ? yield* reachOf(start) : null;
  const useTags: Context["useTags"] = [];
  for (const use of start?.uses ?? []) {
    const code = yield* readOrNull(use.file);
    const tag = code ? tagPathAtOffset(code, use.offset)?.at(-1) : undefined;
    if (tag) {
      useTags.push({ file: use.file, start: tag.start, end: tag.end });
    }
  }
  const parse = yield* project.postcss;
  const ctx: Context = {
    css: parse && tailwind.tw ? variantsPlaced(parse, tailwind.tw) : parse,
    entry,
    jsx: project.jsx,
    listed: new Set(element.classes),
    root: project.root,
    reads,
    onElement: classesOn(element, start, reach),
    reach,
    start,
    startSaid: placed.kind === "none" ? placed.said : "",
    tw: tailwind.tw,
    twSaid: tailwind.said,
    useTags,
  };
  return { ctx, element, landed, placed };
});
type Walked = Effect.Success<ReturnType<typeof walkedAt>>;

/** Where a write goes: into a literal at offset `at`, a class put there, or the one there taken out (`gone`, the property it sets); or, for a class added at a use site (`use`), into prop `key` of the tag that starts at `tag`: `adds`, any one of its steps' classes. */
export interface WritePlace {
  at: number;
  file: string;
  gone: TuneProperty | null;
  use: { adds: string; key: string; tag: number } | null;
}

/** Whether the element walked takes a class added at a use site, by the `passages` it was walked through that prop by: the prop reaches its class, and no merge on the way drops the class for one that stands after it ({@link keptOver}), or for one of the element's no literal is known to give, which may. */
function takesAdded(
  passages: readonly Passage[],
  adds: string,
  { listed, onElement }: Pick<Context, "listed" | "onElement">,
  reach: Reach,
  tw: Tailwind
): Hidden["applies"] {
  const landing = lands(passages, reach, onElement);
  if (
    landing !== "yes" ||
    passages.every(({ merges }) => merges.length === 0)
  ) {
    return landing;
  }
  const through = mergesOf(
    reach,
    passages.flatMap(({ merges }) => merges)
  );
  const drops = (names: Iterable<string>): boolean =>
    droppedFor(
      through,
      tw,
      adds,
      new Set([...names].filter((name) => listed.has(name)))
    );
  const after = passages.map((passage) => keptOver(passage, reach));
  const known = new Set(
    reach.literals.flatMap(({ tokens }) => tokens.map(({ name }) => name))
  );
  if (
    after.every((literals) =>
      literals.some(({ tokens }) => {
        const names = tokens.map(({ name }) => name);
        return names.every((name) => listed.has(name)) && drops(names);
      })
    )
  ) {
    return "no";
  }
  return drops(
    after.flatMap((literals) =>
      literals.flatMap(({ tokens }) => tokens.map(({ name }) => name))
    )
  ) || drops([...listed].filter((name) => !known.has(name)))
    ? "unsure"
    : "yes";
}

/** Whether the element walked takes a write at `place`: into a literal that gives it its classes, whether or not it has them all (a merge may have dropped one for another, and another literal may have given it the same), or into a use site's prop ({@link takesAdded}). */
function takesAt(
  { at, file, use }: WritePlace,
  { listed, onElement }: Pick<Context, "listed" | "onElement">,
  start: Start,
  reach: Reach,
  tw: Tailwind
): Hidden["applies"] {
  const passages = use
    ? reach.passages.filter(
        (one) =>
          one.carriesClass &&
          one.file === file &&
          one.tag === use.tag &&
          one.key === use.key
      )
    : [];
  if (use && passages.length > 0) {
    return takesAdded(passages, use.adds, { listed, onElement }, reach, tw);
  }
  const given = reach.literals.filter(
    (one) => one.file === file && one.start <= at && at <= one.end
  );
  if (given.length === 0) {
    // A class attribute put on the tag the walk starts at: the element's own, or, for a library's, the one that uses it.
    const { code, path } = start;
    const own = startTagOf(code, path.at(-1) as Node);
    if (code.file === file && own.start <= at && at <= own.end) {
      return "yes";
    }
    return reach.opens.length > 0 ? "unsure" : "no";
  }
  const applies = given.map((literal) =>
    appliesOn(reach, literal, {
      absence: !start.drawnByLibrary,
      droppable: (name) => droppedFor(mergesOf(reach), tw, name, listed),
      listed,
      onElement,
    })
  );
  return anyApplies(applies);
}

/** Whether one of `applies` does: proven to, proven that none does, or neither. */
const anyApplies = (
  applies: readonly Hidden["applies"][]
): Hidden["applies"] => {
  if (applies.includes("yes")) {
    return "yes";
  }
  return applies.includes("unsure") ? "unsure" : "no";
};

/** Whether the class taken out at `place` brings back on the element walked one that a merge dropped for it, or may ({@link hidesOf}). */
const bringsBack = (
  { at, file, gone }: WritePlace,
  ctx: Context & { tw: Tailwind },
  reach: Reach
): boolean =>
  gone !== null &&
  reach.literals.some((literal) => {
    const token = literal.tokens.find(
      (one) => one.at <= at && at < one.at + one.name.length
    );
    return (
      literal.file === file &&
      token !== undefined &&
      hidesOf(ctx, reach, gone, { literal, token: token.name }).some(
        ({ applies }) => applies !== "no"
      )
    );
  });

/**
 * The class of a library's element as its own component gives it: walked in
 * the source it is written in, a package's file or one a plugin makes, up
 * to the project's use site at `use`. Null where that can't be read, or no
 * tag opens at the element's place there.
 */
const insideLibrary = Effect.fnUntraced(function* (
  { place, uses }: SetterElement,
  use: Use
): Effect.fn.Return<Reach | null, never, TuneProject> {
  if (!place) {
    return null;
  }
  const project = yield* TuneProject;
  const { root } = project;
  const file = fileOf(root, place);
  const code =
    (yield* project.made(place.file)) ??
    (file.includes(NODE_MODULES) ? yield* readOrNull(file) : null);
  const path =
    code && elementPathAt(code, offsetAt(code.text, place.line, place.column));
  const within: Use[] = [];
  for (const each of uses) {
    const one = yield* useOf(root, each);
    if (!one) {
      return null;
    }
    if (one.file === use.file && one.offset === use.offset) {
      return code && path
        ? yield* inPackages(
            reachOf({ code, drawnByLibrary: false, path, uses: within })
          )
        : null;
    }
    within.push(one);
  }
  return null;
});

/** Whether the component a library's element is drawn by at `start`, its nearest project use site, puts a class given there on it, as the component says drawn alone (slot.ts): of the outermost element it draws alone, which no other of the page's stands between. */
const takesAtUse = Effect.fnUntraced(function* (
  { wraps }: SetterElement,
  start: Start
): Effect.fn.Return<boolean, never, TuneProject> {
  const { root } = yield* TuneProject;
  const [round] = wraps ?? [];
  const use = round && (yield* useOf(root, round.place));
  if (
    use?.file !== start.code.file ||
    use.offset !== start.path.at(-1)?.start
  ) {
    return false;
  }
  const by = yield* packageNamed(start);
  return by !== null && (yield* drawnWith(by)).takes;
});

/**
 * Whether the class given at the nearest project use site of a library's
 * element is put on that element: its component gives it to one of those it
 * draws (an icon to its `<svg>`, not to the `<path>` in it). Told by the
 * component's own source ({@link insideLibrary}); where that can't be read,
 * by the classes the use gives now, which the element that takes them
 * carries; and where the use gives none, or something on the element may
 * have dropped them in a merge, by the component drawn alone, for the
 * outermost element it draws ({@link takesAtUse}). Neither (`unsure`) where
 * that doesn't say it.
 */
const landsOn = Effect.fnUntraced(function* (
  element: SetterElement,
  start: Start,
  reach: Reach,
  { listed, onElement, tw }: Pick<Context, "listed" | "onElement" | "tw">
): Effect.fn.Return<Hidden["applies"], never, TuneProject> {
  const { code, path } = start;
  const { jsx } = yield* TuneProject;
  const tag = path.at(-1) as Node;
  const inside = yield* insideLibrary(element, {
    file: code.file,
    offset: tag.start,
  });
  if (inside) {
    const { key } = classKeysOf(code, tag, jsx);
    const given = inside.unplaced.filter((one) => one.key === key);
    const landing = lands(
      given.map((one) => ({ ...one, attribute: null, file: "" })),
      inside,
      onElement
    );
    if (landing === "yes" || inside.opens.every((one) => one.prop)) {
      return landing;
    }
  }
  const given = reach.literals
    .filter(({ routes }) =>
      routes.some((route) => !route.optional && everyTaken(route))
    )
    .flatMap(({ tokens }) => tokens.map(({ name }) => name));
  const missing = given.filter((name) => !listed.has(name));
  if (given.length > 0 && missing.length === 0) {
    return "yes";
  }
  const dropped =
    tw !== null &&
    missing.every((name) => droppedFor(mergesOf(reach), tw, name, listed));
  if (given.length > 0 && !dropped) {
    return "no";
  }
  return (yield* takesAtUse(element, start)) ? "yes" : "unsure";
});

/** Whether an element takes a write, as {@link takesWrite} answers it. */
type Takes = boolean | "hides" | null;

/** Whether the class taken out at one of `places` stays on the element all the same: another literal of its walks gives it too (a use that passes the class its component has). */
function staysOn(
  places: readonly WritePlace[],
  walks: readonly Walked[]
): Hidden["applies"] {
  const given = walks.flatMap(({ ctx }) =>
    (ctx.reach?.literals ?? []).map((literal) => ({ ctx, literal }))
  );
  const applies = places.flatMap(({ at, file, gone }) => {
    if (gone === null) {
      return [];
    }
    const stands = ({ end, file: of, start }: Literal) =>
      of === file && start <= at && at <= end;
    const out = given
      .filter(({ literal }) => stands(literal))
      .flatMap(({ literal }) => literal.tokens)
      .find((one) => one.at <= at && at < one.at + one.name.length);
    return given.flatMap(({ ctx, literal }) =>
      ctx.reach &&
      !stands(literal) &&
      literal.tokens.some(({ name }) => name === out?.name)
        ? [
            appliesOn(ctx.reach, literal, {
              absence: false,
              droppable: () => true,
              listed: ctx.listed,
              onElement: ctx.onElement,
            }),
          ]
        : []
    );
  });
  return anyApplies(applies);
}

/**
 * Whether `element` takes a write at one of `places` ({@link takesAt}), and
 * for a library's, whether its component puts what its use gives on it
 * ({@link landsOn});
 * `hides` where it does, and a class taken out there brings back one the
 * page can't name ({@link bringsBack}). Told by the element's own walk, and
 * by its slot's where it is drawn through one ({@link walked});
 * null where one doesn't start or end, or a branch the place stands in isn't
 * proven. One that keeps a class taken out, given it by another literal too
 * ({@link staysOn}), takes nothing.
 */
export const takesWrite = Effect.fn("takesWrite")(function* (
  places: readonly WritePlace[],
  element: SetterElement,
  utilities: string | null
): Effect.fn.Return<Takes, never, TuneProject> {
  const { own, slot } = yield* walked(element, utilities, {
    reads: {},
    rules: true,
  });
  const walks = slot ? [own, slot] : [own];
  const takes: Takes[] = [];
  for (const one of walks) {
    takes.push(yield* takenBy(places, one));
  }
  const taken = takes.find((one) => one === true || one === "hides");
  if (taken === undefined) {
    return takes.includes(null) ? null : false;
  }
  const stays = staysOn(places, walks);
  if (stays === "no") {
    return taken;
  }
  return stays === "yes" ? false : null;
});

/** Whether an element walked takes a write at one of `places`, by that walk ({@link takesWrite}). */
const takenBy = Effect.fnUntraced(function* (
  places: readonly WritePlace[],
  { ctx, element, landed }: Walked
): Effect.fn.Return<Takes, never, TuneProject> {
  const { reach, start, tw } = ctx;
  if (!(reach && start && tw)) {
    return null;
  }
  const taken = anyApplies(
    places.map((place) => takesAt(place, ctx, start, reach, tw))
  );
  const landing =
    taken !== "no" && start.drawnByLibrary && !landed
      ? yield* landsOn(element, start, reach, ctx)
      : "yes";
  if (taken === "no" || landing === "no") {
    return false;
  }
  if (taken === "unsure" || landing === "unsure") {
    return null;
  }
  return places.some((place) => bringsBack(place, { ...ctx, tw }, reach))
    ? "hides"
    : true;
});

/**
 * The setter of each winner of a picked element, with the facts its offers
 * are drawn from. The element's class is walked once, when a winner is a
 * rule; and its slot's, where it is drawn through one ({@link walked}).
 */
export const settersOf = Effect.fn("settersOf")(function* (
  ask: SetterAsk
): Effect.fn.Return<Setters, never, TuneProject> {
  const { own, slot } = yield* walked(ask.element, ask.utilities, {
    reads: ask.reads ?? {},
    rules:
      ask.line === true ||
      ask.winners.some((one) => one.declared.kind === "rule"),
  });
  const setters = yield* settersIn(own, ask.winners);
  if (!slot) {
    return { ...setters, slot: null };
  }
  const given = yield* settersIn(slot, ask.winners);
  const standing = setters.winners.map((one, at) =>
    ofBoth(
      { of: one, reach: own.ctx.reach },
      {
        of: given.winners[at] ?? one,
        reach: slot.ctx.reach,
      }
    )
  );
  return {
    ...setters,
    slot: {
      line: given.line,
      place: slot.element.place,
      sets: standing.map((one) => one.slot),
    },
    winners: standing.map((one) => one.answer),
  };
});

/** A winner's answer by one of an element's two walks, with that walk's reach. */
interface Said {
  of: SetterAnswer;
  reach: Reach | null;
}

/** Whether the class a walk's answer is of may be one that walk's literals give. */
const mayGive = ({ of, reach }: Said): boolean => {
  switch (of.kind) {
    case "literal":
      return true;
    case "utility":
      return (
        reach !== null &&
        (reach.opens.length > 0 ||
          reach.literals.some(({ tokens }) =>
            tokens.some(({ name }) => name === of.token)
          ))
      );
    case "not-proven":
      return of.reason !== "none";
    case "not-a-class":
      return false;
  }
};

/** The answer that stands of a winner of an element drawn through a slot, and whether it is the slot's: the walk's whose class it may be; where both may give it, the one that isn't proven, else neither. */
function ofBoth(
  own: Said,
  slot: Said
): { answer: SetterAnswer; slot: boolean } {
  if (!mayGive(slot)) {
    return { answer: own.of, slot: false };
  }
  if (!mayGive(own)) {
    return { answer: slot.of, slot: true };
  }
  if (own.of.kind === "literal" && slot.of.kind === "literal") {
    const { longhand, token } = own.of;
    return {
      answer: notProven(
        longhand,
        token,
        "several",
        `\`${token}\` is in 2 literals the page's classes don't tell apart`,
        { holders: [own.of.setter, slot.of.setter] }
      ),
      slot: false,
    };
  }
  return own.of.kind === "literal"
    ? { answer: slot.of, slot: true }
    : { answer: own.of, slot: false };
}

/** The setters of `winners` by one walk of the element's class. */
const settersIn = Effect.fnUntraced(function* (
  { ctx, element, landed, placed }: Walked,
  asked: SetterAsk["winners"]
): Effect.fn.Return<Omit<Setters, "slot">, never, TuneProject> {
  const project = yield* TuneProject;
  const { reach, start } = ctx;
  const winners: SetterAnswer[] = [];
  for (const winner of asked) {
    winners.push(yield* answerOf(ctx, winner));
  }
  const line =
    start && reach ? lineFacts(start, reach, project.jsx, ctx.onElement) : null;
  if (line && start?.drawnByLibrary && reach && !landed) {
    const landing = yield* landsOn(element, start, reach, ctx);
    if (landing !== "yes") {
      // The library's component puts a class written at the use on another element, or nothing says it puts it on this one: no place to write it for this one.
      const component = tagNameOf(start.code, start.path.at(-1) as Node);
      line.props = [];
      line.strays = [{ component, lands: landing }];
    }
  }
  return {
    placed: placed.kind === "start" ? placed.placed : "none",
    line,
    winners,
  };
});
