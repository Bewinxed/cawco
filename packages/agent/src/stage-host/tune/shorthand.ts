/**
 * A declaration's value read by its property's grammar (css-tree's lexer,
 * which matches a value against the CSS specs' own value definitions): the
 * components it is written in, and the longhands each one gives. A write
 * into a shorthand goes into the one component that gives exactly the
 * longhands it was offered for, and a keep is checked against every
 * longhand of every declaration it touched: anything else that would move
 * refuses it.
 *
 * Longhands are named physically, as Tune's own sides are: a logical name
 * is the side it stands for in the element's own flow (core flow.ts:
 * `padding-inline-start` is `padding-right` where its text runs right to
 * left).
 */

import { type Flow, isLogicalName, physicalIn } from "@cawco/core/flow";
import {
  type CssNode,
  lexer,
  parse,
  type SyntaxMatchNode,
  walk,
} from "css-tree/dist/csstree.esm";

/** One component of a value as written: its span in the value, its text, and the longhands it gives. */
export interface Component {
  end: number;
  longhands: string[];
  start: number;
  text: string;
}

/** A value read by its property's grammar: its components, and each longhand's value as written (`""` where the value leaves it to its initial value). */
interface ReadValue {
  components: Component[];
  longhands: Map<string, string>;
}

const SIDES = ["top", "right", "bottom", "left"] as const;
const CORNERS = [
  "border-top-left-radius",
  "border-top-right-radius",
  "border-bottom-right-radius",
  "border-bottom-left-radius",
] as const;

/** Which of one to four values gives each of four sides (CSS's box rule), and which of one or two gives each of a pair: by side, by the count written. */
const FOUR = [
  [0, 0, 0, 0],
  [0, 1, 1, 1],
  [0, 0, 2, 2],
  [0, 1, 1, 3],
] as const;
const TWO = [
  [0, 0],
  [0, 1],
] as const;

/** Whether a declaration's name is a custom property (`--card-pad`): its own one value, which a write at it replaces whole. */
export const isCustomProperty = (name: string): boolean =>
  name.startsWith("--");

/** A property's name as CSS compares it: in lower case, whatever case it is written in, a custom property's as it is. */
export const propertyName = (name: string): string =>
  isCustomProperty(name) ? name : name.toLowerCase();

/** A longhand's physical name in `flow`: its own, where it is no logical one. */
const physical = (name: string, flow: Flow): string =>
  physicalIn(name, flow) ?? name;

/** How a shorthand's value gives its longhands. */
type Grammar =
  /** One to four values (or one or two, for a pair) giving the sides by CSS's box rule. */
  | { kind: "sides"; longhands: readonly string[] }
  /** One to four corners, a second set of one to four after a `/`. */
  | { kind: "radius" }
  /** Terms in any order, each named by what it gives. */
  | {
      kind: "terms";
      longhands: readonly string[];
      termOf: (name: string) => readonly string[] | null;
    }
  /** Comma-separated layers of terms; the last may carry the colour. */
  | { kind: "background" };

const sided = (prefix: string, suffix: string, sides: readonly string[]) =>
  sides.map((side) => `${prefix}${side}${suffix}`);

const BORDER_PARTS = ["width", "style", "color"] as const;
const WIDTH = /(?:^|-)width$/u;
const STYLE = /(?:^|-)style$/u;
const COLOR = /(?:^|-)color$/u;

/** A line shorthand (`border`, `border-top`, `outline`): its width, style and colour terms over `sides`. */
const line = (
  prefix: string,
  sides: readonly string[],
  also: readonly string[] = []
): Grammar => {
  const of = (part: string) =>
    sides.length === 0
      ? [`${prefix}-${part}`]
      : sided(`${prefix}-`, `-${part}`, sides);
  return {
    kind: "terms",
    longhands: [...BORDER_PARTS.flatMap(of), ...also],
    termOf: (name) => {
      if (WIDTH.test(name)) {
        return of("width");
      }
      if (STYLE.test(name)) {
        return of("style");
      }
      return COLOR.test(name) ? of("color") : null;
    },
  };
};

const FONT_LONGHANDS = [
  "font-style",
  "font-variant",
  "font-weight",
  "font-stretch",
  "font-size",
  "line-height",
  "font-family",
] as const;
const FONT_TERMS: Record<string, readonly string[]> = {
  "font-style": ["font-style"],
  "font-variant-css2": ["font-variant"],
  "font-variant": ["font-variant"],
  "font-weight": ["font-weight"],
  "font-width-css3": ["font-stretch"],
  "font-stretch": ["font-stretch"],
  "font-size": ["font-size"],
  "line-height": ["line-height"],
  "font-family": ["font-family"],
  "system-family-name": FONT_LONGHANDS,
};

const BACKGROUND_LONGHANDS = [
  "background-image",
  "background-position",
  "background-size",
  "background-repeat",
  "background-attachment",
  "background-origin",
  "background-clip",
  "background-color",
] as const;
const BACKGROUND_TERMS: Record<string, string> = {
  "bg-image": "background-image",
  "bg-position": "background-position",
  "bg-size": "background-size",
  "repeat-style": "background-repeat",
  attachment: "background-attachment",
  "background-color": "background-color",
};

const box = (prefix: string, suffix = ""): Grammar => ({
  kind: "sides",
  longhands: sided(prefix, suffix, SIDES),
});
const pair = (first: string, second: string): Grammar => ({
  kind: "sides",
  longhands: [first, second],
});

/** Every shorthand Tune can reach, by name: a logical one gives logical longhands. */
const GRAMMARS: Record<string, Grammar> = {
  padding: box("padding-"),
  margin: box("margin-"),
  inset: { kind: "sides", longhands: SIDES },
  "border-width": box("border-", "-width"),
  "border-style": box("border-", "-style"),
  "border-color": box("border-", "-color"),
  "padding-inline": pair("padding-inline-start", "padding-inline-end"),
  "padding-block": pair("padding-block-start", "padding-block-end"),
  "margin-inline": pair("margin-inline-start", "margin-inline-end"),
  "margin-block": pair("margin-block-start", "margin-block-end"),
  "inset-inline": pair("inset-inline-start", "inset-inline-end"),
  "inset-block": pair("inset-block-start", "inset-block-end"),
  "border-inline-width": pair(
    "border-inline-start-width",
    "border-inline-end-width"
  ),
  "border-block-width": pair(
    "border-block-start-width",
    "border-block-end-width"
  ),
  "border-inline-style": pair(
    "border-inline-start-style",
    "border-inline-end-style"
  ),
  "border-block-style": pair(
    "border-block-start-style",
    "border-block-end-style"
  ),
  "border-inline-color": pair(
    "border-inline-start-color",
    "border-inline-end-color"
  ),
  "border-block-color": pair(
    "border-block-start-color",
    "border-block-end-color"
  ),
  gap: pair("row-gap", "column-gap"),
  "border-radius": { kind: "radius" },
  border: line("border", SIDES, ["border-image"]),
  "border-top": line("border", ["top"]),
  "border-right": line("border", ["right"]),
  "border-bottom": line("border", ["bottom"]),
  "border-left": line("border", ["left"]),
  "border-inline": line("border", ["inline-start", "inline-end"]),
  "border-block": line("border", ["block-start", "block-end"]),
  "border-inline-start": line("border", ["inline-start"]),
  "border-inline-end": line("border", ["inline-end"]),
  "border-block-start": line("border", ["block-start"]),
  "border-block-end": line("border", ["block-end"]),
  outline: line("outline", []),
  font: {
    kind: "terms",
    longhands: FONT_LONGHANDS,
    termOf: (name) => FONT_TERMS[name] ?? null,
  },
  background: { kind: "background" },
};

/** The longhands a declaration named `name` sets, by its own kind of name; a name no grammar here holds is its own longhand. */
function namesIn(name: string): readonly string[] {
  const grammar = GRAMMARS[name];
  if (!grammar) {
    return [name];
  }
  switch (grammar.kind) {
    case "sides":
    case "terms":
      return grammar.longhands;
    case "radius":
      return CORNERS;
    case "background":
      return BACKGROUND_LONGHANDS;
  }
}

/** The longhands a declaration named `name` sets on an element of `flow`, physical. */
export const longhandsOf = (name: string, flow: Flow): readonly string[] =>
  namesIn(name).map((one) => physical(one, flow));

/** Which of the `count` values a box shorthand named `name` is written with gives `longhand` on an element of `flow`, by CSS's rule; null where it takes no such count, or gives no such longhand. */
export function placeInBox(
  name: string,
  longhand: string,
  count: number,
  flow: Flow
): number | null {
  const all = longhandsOf(name, flow);
  const at = all.indexOf(longhand);
  if (all.length === 1) {
    return at === 0 && count === 1 ? 0 : null;
  }
  const table = all.length === 4 ? FOUR : TWO;
  return table[at]?.[count - 1] ?? null;
}

/** Whether a declaration of `name` gives `longhand` on an element of `flow`: itself, a shorthand of it, a logical name of it, or `all`, which gives every one but a custom property. */
export const givesLonghand = (
  name: string,
  longhand: string,
  flow: Flow
): boolean =>
  name === longhand ||
  longhandsOf(name, flow).includes(longhand) ||
  (name === "all" && !isCustomProperty(longhand));

/**
 * The declarations that set exactly `offered`, written beside a
 * declaration whose value can't take them: one physical shorthand that
 * sets them and nothing else (`border-color` for all four sides' colour),
 * else each longhand.
 */
export function declarationsFor(offered: readonly string[]): string[] {
  const want = new Set(offered);
  const one = Object.keys(GRAMMARS).find((name) => {
    const all = namesIn(name);
    return (
      !isLogicalName(name) &&
      all.length === want.size &&
      all.every((longhand) => want.has(longhand))
    );
  });
  return one ? [one] : [...offered];
}

/** Every logical longhand a declaration may say a side by. */
const LOGICAL_LONGHANDS = [
  ...new Set([
    ...Object.keys(GRAMMARS).filter(isLogicalName).flatMap(namesIn),
    ...["start-start", "start-end", "end-start", "end-end"].map(
      (corner) => `border-${corner}-radius`
    ),
  ]),
];

/**
 * {@link declarationsFor}, said as a declaration named `name` says its
 * sides: where that is by the text's direction (`margin-inline-start`), so
 * are these, and each element it reaches takes them on its own side.
 */
export function declarationsAs(
  name: string,
  offered: readonly string[],
  flow: Flow
): string[] {
  if (!isLogicalName(name)) {
    return declarationsFor(offered);
  }
  const one = Object.keys(GRAMMARS).find((each) => {
    const all = longhandsOf(each, flow);
    return (
      isLogicalName(each) &&
      all.length === offered.length &&
      all.every((longhand) => offered.includes(longhand))
    );
  });
  return one
    ? [one]
    : offered.map(
        (longhand) =>
          LOGICAL_LONGHANDS.find((each) => physical(each, flow) === longhand) ??
          longhand
      );
}

/**
 * What a write into the value of a declaration named `name` declares, where
 * the component it goes in gives `longhands` on an element of `flow`: the
 * declaration itself where that is all it sets, else those longhands alone,
 * by its own kind of name (`padding-inline-start` in a `padding-inline`,
 * which each element reads in its own direction). What the rest of the
 * value gives is another change's to say: a keep may move or remove it
 * beside this one.
 */
export function declaredIn(
  name: string,
  longhands: readonly string[],
  flow: Flow
): string[] {
  const own = namesIn(name);
  if (longhands.length === own.length) {
    return [name];
  }
  return isLogicalName(name)
    ? own.filter((one) => longhands.includes(physical(one, flow)))
    : declarationsFor(longhands);
}

/** Every longhand this reader knows: each one a shorthand here gives, and the two Tune writes that none does. */
const LONGHANDS = new Set([
  ...Object.keys(GRAMMARS).flatMap((name) => longhandsOf(name, "lt")),
  "color",
  "box-shadow",
]);

/** Whether a declaration of `name` sets longhands this reader can't tell apart: a name that is neither a shorthand here nor a longhand it knows (`flex`, `transition`, `grid-area`). */
const unreadShorthand = (name: string): boolean =>
  !(
    GRAMMARS[name] ||
    isCustomProperty(name) ||
    LONGHANDS.has(physical(name, "lt"))
  );

/** A node of the lexer's match: a term of the grammar with its own terms, or a token of the value. */
type MatchNode = SyntaxMatchNode & { token?: string };

/** Whether a match node is a delimiter between terms (`/`, `,`). */
const isDelimiter = (node: MatchNode): boolean =>
  !node.match && (node.token === "/" || node.token === ",");

/** A match node's span in the value: from its first token's start to its last token's end. */
function spanOf(node: MatchNode): { end: number; start: number } | null {
  let start = Number.POSITIVE_INFINITY;
  let end = -1;
  const visit = (one: MatchNode) => {
    const loc = one.node?.loc;
    if (loc && !one.match) {
      start = Math.min(start, loc.start.offset);
      end = Math.max(end, loc.end.offset);
    }
    for (const child of one.match ?? []) {
      visit(child);
    }
  };
  visit(node);
  return end === -1 ? null : { start, end };
}

const SPACES = /\s+/gu;
const said = (text: string): string => text.replace(SPACES, " ").trim();

/** A value's terms, read: each component for `longhands` from `node`, merged with one already giving the same longhands (a font's families). */
class Reading {
  readonly components: Component[] = [];
  readonly value: string;
  constructor(value: string) {
    this.value = value;
  }

  add(node: MatchNode, longhands: readonly string[], merge: boolean) {
    const span = spanOf(node);
    if (!span) {
      throw new Unreadable();
    }
    return this.at(span, longhands, merge);
  }

  at(
    span: { end: number; start: number },
    longhands: readonly string[],
    merge: boolean
  ): Component {
    const same = merge
      ? this.components.find((one) => one.longhands.join() === longhands.join())
      : undefined;
    if (same) {
      same.start = Math.min(same.start, span.start);
      same.end = Math.max(same.end, span.end);
      same.text = this.value.slice(same.start, same.end);
      return same;
    }
    const made = {
      ...span,
      longhands: [...longhands],
      text: this.value.slice(span.start, span.end),
    };
    this.components.push(made);
    return made;
  }

  /** Each longhand's value: its components' texts, in order. */
  longhands(all: readonly string[]): Map<string, string> {
    return new Map(
      all.map((longhand) => [
        longhand,
        this.components
          .filter((one) => one.longhands.includes(longhand))
          .map((one) => said(one.text))
          .join(" "),
      ])
    );
  }
}

/** A value this reader can't hold by its grammar. */
class Unreadable extends Error {}

/** One to four (or one or two) values giving sides by CSS's box rule. */
function readSides(
  reading: Reading,
  terms: MatchNode[],
  longhands: readonly string[]
): void {
  const table = longhands.length === 4 ? FOUR : TWO;
  const count = terms.length;
  if (count < 1 || count > longhands.length) {
    throw new Unreadable();
  }
  for (const [place, term] of terms.entries()) {
    const gives = longhands.filter(
      (_, side) => table[side]?.[count - 1] === place
    );
    reading.add(term, gives, false);
  }
}

/** Terms named by what they give: a wrapper term no name tells is read through to its own terms. */
function readTerms(
  reading: Reading,
  node: MatchNode,
  termOf: (name: string) => readonly string[] | null
): void {
  const name = node.syntax?.name ?? "";
  const gives = name ? termOf(name) : null;
  if (gives) {
    reading.add(node, gives, true);
    return;
  }
  if (!(node.match && node.match.length > 0)) {
    throw new Unreadable();
  }
  for (const child of node.match) {
    if (!isDelimiter(child)) {
      readTerms(reading, child, termOf);
    }
  }
}

/** A background's layers: each term per layer, a lone box giving the origin and the clip. */
function readBackground(
  reading: Reading,
  layers: MatchNode[]
): Map<string, string> {
  const perLayer = layers.map((layer) => {
    const given = new Map<string, Component>();
    const boxes: MatchNode[] = [];
    for (const term of layer.match ?? []) {
      if (isDelimiter(term)) {
        continue;
      }
      const name = term.syntax?.name ?? "";
      if (name === "visual-box") {
        boxes.push(term);
        continue;
      }
      const longhand = BACKGROUND_TERMS[name];
      if (!longhand) {
        throw new Unreadable();
      }
      given.set(longhand, reading.add(term, [longhand], false));
    }
    const [origin, clip] = boxes;
    if (origin && !clip) {
      const both = reading.add(
        origin,
        ["background-origin", "background-clip"],
        false
      );
      given.set("background-origin", both).set("background-clip", both);
    } else if (origin && clip) {
      given.set(
        "background-origin",
        reading.add(origin, ["background-origin"], false)
      );
      given.set(
        "background-clip",
        reading.add(clip, ["background-clip"], false)
      );
    }
    return given;
  });
  return new Map(
    BACKGROUND_LONGHANDS.map((longhand) => [
      longhand,
      perLayer.map((layer) => said(layer.get(longhand)?.text ?? "")).join(","),
    ])
  );
}

/** One to four corners, and a second one to four after a `/`. */
function readRadius(reading: Reading, terms: MatchNode[]): void {
  const slash = terms.findIndex(isDelimiter);
  const across = slash === -1 ? terms : terms.slice(0, slash);
  const down = slash === -1 ? [] : terms.slice(slash + 1);
  readSides(reading, across, CORNERS);
  if (slash !== -1) {
    readSides(reading, down, CORNERS);
  }
}

const CSS_WIDE = new Set([
  "inherit",
  "initial",
  "unset",
  "revert",
  "revert-layer",
]);

/** The functions that work out one number, length or percentage of whatever stands in them (CSS Values 4 and 5, "Mathematical Expressions"), Tailwind's own `--spacing()` with them. */
const MATH = new Set([
  "calc",
  "min",
  "max",
  "clamp",
  "round",
  "mod",
  "rem",
  "sin",
  "cos",
  "tan",
  "asin",
  "acos",
  "atan",
  "atan2",
  "pow",
  "sqrt",
  "hypot",
  "log",
  "exp",
  "abs",
  "sign",
  "progress",
  "anchor-size",
  "--spacing",
]);
/** The functions that are one colour (CSS Color 4 to 6), Tailwind's own `--alpha()` with them. */
const COLOUR =
  /^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark|contrast-color|device-cmyk|--alpha)$/u;
/** The functions that are one image (CSS Images 4). */
const IMAGE =
  /^(?:(?:repeating-)?(?:linear|radial|conic)-gradient|image|image-set|cross-fade|element)$/u;

/** A function of `kind` the lexer takes for one value whatever stood in it. */
const STANDING = {
  number: "calc(0)",
  colour: "rgb(0 0 0)",
  image: "linear-gradient(red, red)",
} as const;

const standsAs = (name: string): keyof typeof STANDING | null => {
  if (MATH.has(name)) {
    return "number";
  }
  if (COLOUR.test(name)) {
    return "colour";
  }
  return IMAGE.test(name) ? "image" : null;
};

/**
 * `value` parsed, each function that is one value whatever stands in it
 * (`calc(var(--spacing) * 0.5)`, `color-mix(in oklab, var(--color-brand)
 * 50%, transparent)`) as a plain one of its kind in its place: the lexer
 * matches no value with a `var()` anywhere, nor every colour a browser
 * reads. A `var()` that stands by itself is left, since it may stand for
 * any number of values. Null for a value that doesn't parse.
 */
function parsed(value: string): CssNode | null {
  let ast: CssNode;
  try {
    ast = parse(value, { context: "value", positions: true });
  } catch {
    return null;
  }
  if (ast.type === "Value") {
    for (const node of ast.children.toArray()) {
      const kind =
        node.type === "Function" ? standsAs(node.name.toLowerCase()) : null;
      if (node.type !== "Function" || !kind) {
        continue;
      }
      const stand = parse(STANDING[kind], { context: "value" });
      const [one] = stand.type === "Value" ? stand.children.toArray() : [];
      if (one?.type === "Function") {
        node.name = one.name;
        node.children = one.children;
      }
    }
  }
  return ast;
}

/** Whether `value` is one substitution (`var(--space-4)`) and nothing else: what it stands for isn't told by it. */
export function isSubstituted(value: string): boolean {
  const ast = parsed(value.trim());
  const [only, more] = ast?.type === "Value" ? ast.children.toArray() : [];
  return only?.type === "Function" && !more && !standsAs(only.name);
}

/**
 * `value` read by the grammar of a declaration named `name`: each
 * component and the longhands it gives. Null where it can't be read with
 * certainty: a `var()` or other substitution that stands by itself in it
 * (which may stand for any number of components; one inside a `calc()` or
 * a colour doesn't, {@link parsed}), a value its grammar doesn't match, or
 * a shorthand this reader holds no grammar for.
 */
function readValue(name: string, value: string, flow: Flow): ReadValue | null {
  const grammar = GRAMMARS[name];
  if (!grammar) {
    if (unreadShorthand(name)) {
      return null;
    }
    const start = value.length - value.trimStart().length;
    const end = value.trimEnd().length;
    const longhand = physical(name, flow);
    return {
      components: [
        { start, end, text: value.slice(start, end), longhands: [longhand] },
      ],
      longhands: new Map([[longhand, said(value)]]),
    };
  }
  const ast = parsed(value);
  if (!ast) {
    return null;
  }
  const all = longhandsOf(name, flow);
  const reading = new Reading(value);
  if (CSS_WIDE.has(said(value).toLowerCase())) {
    const start = value.length - value.trimStart().length;
    reading.at({ start, end: value.trimEnd().length }, all, false);
    return {
      components: reading.components,
      longhands: reading.longhands(all),
    };
  }
  const matched = lexer.matchProperty(name, ast);
  const root = matched.error ? null : matched.matched;
  if (!root?.match) {
    return null;
  }
  try {
    switch (grammar.kind) {
      case "sides":
        readSides(
          reading,
          root.match.filter((one) => !isDelimiter(one)),
          all
        );
        return {
          components: reading.components,
          longhands: reading.longhands(all),
        };
      case "radius":
        readRadius(reading, root.match);
        return {
          components: reading.components,
          longhands: reading.longhands(all),
        };
      case "terms":
        for (const term of root.match) {
          if (!isDelimiter(term)) {
            readTerms(
              reading,
              term,
              (one) =>
                grammar.termOf(one)?.map((each) => physical(each, flow)) ?? null
            );
          }
        }
        return {
          components: reading.components,
          longhands: reading.longhands(all),
        };
      case "background": {
        const layers = root.match.filter((one) => !isDelimiter(one));
        return {
          components: reading.components,
          longhands: readBackground(reading, layers),
        };
      }
    }
  } catch (error) {
    if (error instanceof Unreadable) {
      return null;
    }
    throw error;
  }
}

/**
 * What a declaration a class prints, named `name` with value `value`, gives
 * `longhand`, as it is written: all of it, or the component that gives that
 * side; null where that can't be read. So `padding: 24px` and
 * `padding-block: 24px` give one top. A theme's own value for a box's sides
 * or corners (`var(--radius-lg)`) is one length, as each utility that takes
 * it for fewer of them reads it.
 */
export function valueOn(
  name: string,
  value: string,
  longhand: string,
  flow: Flow
): string | null {
  const [only, more] = longhandsOf(name, flow);
  const isWhole = only === longhand && more === undefined;
  const kind = GRAMMARS[name]?.kind;
  return isWhole ||
    ((kind === "sides" || kind === "radius") && isSubstituted(value))
    ? value.trim()
    : (readValue(name, value, flow)?.components.find(({ longhands }) =>
        longhands.includes(longhand)
      )?.text ?? null);
}

/**
 * Where a write of exactly `offered` longhands goes in a declaration named
 * `name` whose value is `value`: the whole value where the declaration
 * sets those longhands and no other, else the one component that gives
 * them all and nothing else. Null where no component does (a value read
 * with no certainty, a part that gives another side too, a part not
 * written): the longhands go in a declaration of their own.
 */
export function componentOf(
  name: string,
  value: string,
  offered: readonly string[],
  flow: Flow
): Component | null {
  const want = new Set(offered);
  const all = longhandsOf(name, flow);
  const trimmed = value.trim();
  if (
    !unreadShorthand(name) &&
    all.length === want.size &&
    all.every((one) => want.has(one))
  ) {
    const start = value.length - value.trimStart().length;
    return {
      start,
      end: start + trimmed.length,
      text: trimmed,
      longhands: [...all],
    };
  }
  const read = readValue(name, value, flow);
  if (!read) {
    return null;
  }
  const holders = read.components.filter((one) =>
    one.longhands.some((longhand) => want.has(longhand))
  );
  const [only] = holders;
  return holders.length === 1 &&
    only &&
    only.longhands.length === want.size &&
    only.longhands.every((one) => want.has(one))
    ? only
    : null;
}

/**
 * The longhands a declaration named `name` whose value is `value` takes
 * from variable `variable` (`padding: var(--card-pad) 4px` takes top and
 * bottom from `--card-pad: 8px`): the variable's value `given` put in place
 * of each `var()` of it, and the components that come from it read by the
 * declaration's grammar. Every longhand where the `var()` is the whole
 * value; null where it can't be told (another substitution left in it).
 */
export function fedBy(
  name: string,
  value: string,
  variable: string,
  given: string,
  flow: Flow
): string[] | null {
  let ast: CssNode;
  try {
    ast = parse(value, { context: "value", positions: true });
  } catch {
    return null;
  }
  const spans: { end: number; start: number }[] = [];
  walk(ast, (node) => {
    const [first] = node.type === "Function" ? node.children.toArray() : [];
    const { loc } = node;
    if (
      node.type === "Function" &&
      node.name === "var" &&
      first?.type === "Identifier" &&
      first.name === variable &&
      loc
    ) {
      spans.push({ start: loc.start.offset, end: loc.end.offset });
    }
  });
  if (spans.length === 0) {
    return null;
  }
  const [only] = spans;
  if (
    spans.length === 1 &&
    only &&
    value.slice(only.start, only.end) === value.trim()
  ) {
    return [...longhandsOf(name, flow)];
  }
  // The variable's value in each place, its spans in the value it makes.
  let made = "";
  let from = 0;
  const placed: { end: number; start: number }[] = [];
  for (const span of [...spans].sort((a, b) => a.start - b.start)) {
    made += value.slice(from, span.start);
    placed.push({ start: made.length, end: made.length + given.length });
    made += given;
    from = span.end;
  }
  made += value.slice(from);
  const read = readValue(name, made, flow);
  if (!read) {
    return null;
  }
  return [
    ...new Set(
      read.components
        .filter((one) =>
          placed.some((span) => one.start < span.end && span.start < one.end)
        )
        .flatMap((one) => one.longhands)
    ),
  ];
}

/**
 * The longhands outside `offered` whose value a declaration named `name`
 * changes from `before` to `after`; null where either value can't be read
 * by its grammar, so what changes can't be told.
 */
export function movedBeside(
  name: string,
  before: string,
  after: string,
  offered: readonly string[],
  flow: Flow
): string[] | null {
  const want = new Set(offered);
  const all = longhandsOf(name, flow);
  if (!unreadShorthand(name) && all.every((one) => want.has(one))) {
    return [];
  }
  const was = readValue(name, before, flow);
  const now = readValue(name, after, flow);
  if (!(was && now)) {
    return null;
  }
  return all.filter(
    (longhand) =>
      !want.has(longhand) &&
      (was.longhands.get(longhand) ?? "") !==
        (now.longhands.get(longhand) ?? "")
  );
}
