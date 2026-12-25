/**
 * A declaration's value read by its property's grammar (css-tree's lexer,
 * which matches a value against the CSS specs' own value definitions): the
 * components it is written in, and the longhands each one gives. A write
 * into a shorthand goes into the one component that gives exactly the
 * longhands it was offered for, and a keep is checked against every
 * longhand of every declaration it touched: anything else that would move
 * refuses it.
 *
 * Longhands are named physically, a logical name mapped as a horizontal,
 * left-to-right writing mode gives it (`padding-inline-start` is
 * `padding-left`), as Tune's own sides are (tailwind.ts `reaches`).
 */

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

/** A logical longhand's physical one, across and left to right. */
const PHYSICAL: Record<string, string> = {
  "inline-start": "left",
  "inline-end": "right",
  "block-start": "top",
  "block-end": "bottom",
};
const LOGICAL_SIDE = /-(inline|block)-(start|end)(?=-|$)/u;
const LOGICAL_CORNER: Record<string, string> = {
  "border-start-start-radius": "border-top-left-radius",
  "border-start-end-radius": "border-top-right-radius",
  "border-end-end-radius": "border-bottom-right-radius",
  "border-end-start-radius": "border-bottom-left-radius",
};

/** Whether a declaration's name is a custom property (`--card-pad`): its own one value, which a write at it replaces whole. */
export const isCustomProperty = (name: string): boolean =>
  name.startsWith("--");

/** A longhand's physical name: `padding-inline-start` is `padding-left`, `inset-block-start` is `top`. */
const physical = (name: string): string => {
  if (isCustomProperty(name)) {
    return name;
  }
  const corner = LOGICAL_CORNER[name];
  if (corner) {
    return corner;
  }
  const side = LOGICAL_SIDE.exec(name);
  if (!side) {
    return name;
  }
  const to = PHYSICAL[`${side[1]}-${side[2]}`] ?? "";
  return name.startsWith("inset-") ? to : name.replace(LOGICAL_SIDE, `-${to}`);
};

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

/** Every shorthand Tune can reach, by name. */
const GRAMMARS: Record<string, Grammar> = {
  padding: box("padding-"),
  margin: box("margin-"),
  inset: { kind: "sides", longhands: SIDES },
  "border-width": box("border-", "-width"),
  "border-style": box("border-", "-style"),
  "border-color": box("border-", "-color"),
  "padding-inline": pair("padding-left", "padding-right"),
  "padding-block": pair("padding-top", "padding-bottom"),
  "margin-inline": pair("margin-left", "margin-right"),
  "margin-block": pair("margin-top", "margin-bottom"),
  "inset-inline": pair("left", "right"),
  "inset-block": pair("top", "bottom"),
  "border-inline-width": pair("border-left-width", "border-right-width"),
  "border-block-width": pair("border-top-width", "border-bottom-width"),
  "border-inline-style": pair("border-left-style", "border-right-style"),
  "border-block-style": pair("border-top-style", "border-bottom-style"),
  "border-inline-color": pair("border-left-color", "border-right-color"),
  "border-block-color": pair("border-top-color", "border-bottom-color"),
  gap: pair("row-gap", "column-gap"),
  "border-radius": { kind: "radius" },
  border: line("border", SIDES, ["border-image"]),
  "border-top": line("border", ["top"]),
  "border-right": line("border", ["right"]),
  "border-bottom": line("border", ["bottom"]),
  "border-left": line("border", ["left"]),
  "border-inline": line("border", ["left", "right"]),
  "border-block": line("border", ["top", "bottom"]),
  "border-inline-start": line("border", ["left"]),
  "border-inline-end": line("border", ["right"]),
  "border-block-start": line("border", ["top"]),
  "border-block-end": line("border", ["bottom"]),
  outline: line("outline", []),
  font: {
    kind: "terms",
    longhands: FONT_LONGHANDS,
    termOf: (name) => FONT_TERMS[name] ?? null,
  },
  background: { kind: "background" },
};

/** The longhands a declaration named `name` sets, physical; a name no grammar here holds is its own longhand. */
export function longhandsOf(name: string): readonly string[] {
  const grammar = GRAMMARS[name];
  if (!grammar) {
    return [physical(name)];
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

/** Whether a declaration of `name` gives `longhand`: itself, a shorthand of it, a logical name of it, or `all`, which gives every one but a custom property. */
export const givesLonghand = (name: string, longhand: string): boolean =>
  longhandsOf(name).includes(longhand) ||
  (name === "all" && !isCustomProperty(longhand));

const LOGICAL_NAME = /-(?:inline|block)(?:-|$)/u;

/**
 * The declarations that set exactly `offered`, written beside a
 * declaration whose value can't take them: one physical shorthand that
 * sets them and nothing else (`border-color` for all four sides' colour),
 * else each longhand.
 */
export function declarationsFor(offered: readonly string[]): string[] {
  const want = new Set(offered);
  const one = Object.keys(GRAMMARS).find((name) => {
    const all = longhandsOf(name);
    return (
      !LOGICAL_NAME.test(name) &&
      all.length === want.size &&
      all.every((longhand) => want.has(longhand))
    );
  });
  return one ? [one] : [...offered];
}

/** Every longhand this reader knows: each one a shorthand here gives, and the two Tune writes that none does. */
const LONGHANDS = new Set([
  ...Object.keys(GRAMMARS).flatMap((name) => longhandsOf(name)),
  "color",
  "box-shadow",
]);

/** Whether a declaration of `name` sets longhands this reader can't tell apart: a name that is neither a shorthand here nor a longhand it knows (`flex`, `transition`, `grid-area`). */
const unreadShorthand = (name: string): boolean =>
  !(GRAMMARS[name] || isCustomProperty(name) || LONGHANDS.has(physical(name)));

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

/**
 * `value` read by the grammar of a declaration named `name`: each
 * component and the longhands it gives. Null where it can't be read with
 * certainty: a `var()` or other substitution in it (which may stand for
 * any number of components), a value its grammar doesn't match, or a
 * shorthand this reader holds no grammar for.
 */
function readValue(name: string, value: string): ReadValue | null {
  const grammar = GRAMMARS[name];
  if (!grammar) {
    if (unreadShorthand(name)) {
      return null;
    }
    const start = value.length - value.trimStart().length;
    const end = value.trimEnd().length;
    const longhand = physical(name);
    return {
      components: [
        { start, end, text: value.slice(start, end), longhands: [longhand] },
      ],
      longhands: new Map([[longhand, said(value)]]),
    };
  }
  let ast: CssNode;
  try {
    ast = parse(value, { context: "value", positions: true });
  } catch {
    return null;
  }
  const all = longhandsOf(name);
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
          grammar.longhands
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
            readTerms(reading, term, grammar.termOf);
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
  offered: readonly string[]
): Component | null {
  const want = new Set(offered);
  const all = longhandsOf(name);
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
  const read = readValue(name, value);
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
  given: string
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
    return [...longhandsOf(name)];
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
  const read = readValue(name, made);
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
  offered: readonly string[]
): string[] | null {
  const want = new Set(offered);
  const all = longhandsOf(name);
  if (!unreadShorthand(name) && all.every((one) => want.has(one))) {
    return [];
  }
  const was = readValue(name, before);
  const now = readValue(name, after);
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

/**
 * The names of the declarations a stretch of CSS writes (a rule of its
 * own, or declarations after a `;`), in order; null where any of it isn't
 * a declaration. A declaration's own value is never read here (css-tree
 * keeps a custom property's as raw text); an at-rule's block css-tree
 * keeps raw (`@media … { font-size: … }`, nested in a style rule) is read
 * again as declarations.
 */
export function declaredIn(css: string): string[] | null {
  const text = css.trim();
  const rule = text.includes("{");
  return declarationsOf(
    rule ? text : text.replace(LEADING_SEMI, ""),
    rule ? "stylesheet" : "declarationList"
  );
}
const LEADING_SEMI = /^;/u;

function declarationsOf(
  text: string,
  context: "stylesheet" | "declarationList"
): string[] | null {
  let ast: CssNode;
  try {
    ast = parse(text, { context });
  } catch {
    return null;
  }
  const names: string[] = [];
  let unread = false;
  walk(ast, function visit(node) {
    if (node.type === "Declaration") {
      names.push(node.property);
      return;
    }
    if (node.type !== "Raw" || this.declaration || node.value.trim() === "") {
      return;
    }
    const inner = this.atrule
      ? declarationsOf(node.value, "declarationList")
      : null;
    if (inner) {
      names.push(...inner);
    } else {
      unread = true;
    }
  });
  return unread ? null : names;
}
