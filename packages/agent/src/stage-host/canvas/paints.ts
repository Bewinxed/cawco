/**
 * The token that gives each value of a drawing, for the alignment guides
 * (guides.ts): the colours of its words, fills and borders (core
 * layout-guides.ts `PaintRead`), its paddings and its gaps. Which
 * declaration gives a value is asked of the browser's own cascade (the
 * overlay's tune-cascade.ts), and that declaration's custom property is
 * followed to a token: `background: var(--row-fill)` with `--row-fill:
 * var(--color-ui)` is `--color-ui`. A colour that is `currentcolor` is the
 * ink of the element it paints, so its token is the one that gave that ink,
 * wherever it was inherited from. A `light-dark()` of two is the one the
 * element is drawn in.
 */

import type { PaintKind } from "@cawco/core/layout-guides";
import { isA, styleOf, viewOf } from "@cawco/core/realm";
import {
  type Candidate,
  candidatesOf,
  declaredOf,
  namesOf,
  winnersBatch,
} from "@cawco/preview/overlay/tune-cascade";
import { seeThrough } from "./ground";
import { listed } from "./opaque";

/** The colours a value names, in its order: a custom property, or the ink of the element it paints. */
const NAMED = /var\(\s*(?<name>--[\w-]+)|\bcurrentcolor\b/giu;
/** A value that names a colour. */
const NAMES_ONE = /var\(|\bcurrentcolor\b/iu;
/** A mix of two colours. */
const MIX = /^color-mix\((.+)\)$/isu;
/** The first colour of a mix: a colour, and its share where it says one. */
const MIXED =
  /^(?<colour>[\w-]+\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)|[\w#-]+)(?:\s+(?<share>[\d.]+)%)?$/u;
/** The second colour of a mix that only thins the first: see-through, as written or as a build shortens it. */
const THINNED = /^(?:transparent|#0000(?:0000)?)(?:\s+(?<share>[\d.]+)%)?$/iu;
/** A colour written from another by its channels: `oklch(from var(--color-accent) l c h / 0.5)`. */
const RELATIVE = /^[\w-]+\(\s*from\s/iu;
/** A colour of two, one a scheme. */
const TWO_SIDED = /\blight-dark\(/iu;
/** A document that prefers the dark scheme, where an element takes either. */
const PREFERS_DARK = "(prefers-color-scheme: dark)";
/** What takes a property's value from the element round it, `unset` where the property is inherited. */
const HANDED = /^(?:inherit|unset)$/iu;
/** The properties painted in the ink where nothing declares one. */
const INKED =
  /^(?:border-(?:top|right|bottom|left)|outline|text-decoration|column-rule)-color$/u;
/** A layer's rule: the one condition every rule in it holds whatever the page's state. */
const LAYER = /^@layer\b/u;

/** A property asked of an element. */
interface Asking {
  el: Element;
  property: string;
}

/** A value asked for its token: `isToken` says which custom properties are one, `written` which token a value written out holds, where a build wrote it in the token's place. */
export interface TokenAsk extends Asking {
  isToken: (name: string) => boolean;
  written?: (value: string) => string | null;
}

/** What gives an element one property: the rules that match it and its inline style, by the names that reach it. */
interface Matched {
  candidates: Candidate[];
  inline: boolean;
  names: string[];
}

/** What wins each property on each element asked, as it is declared. */
class Declared {
  readonly #matched = new Map<string, Map<Element, Matched>>();
  readonly #won = new Map<string, Map<Element, string | null>>();

  /** Reads what each property is declared as on its element, in one pass of the cascade; none for those one rule alone can give. */
  read(asks: readonly Asking[]): void {
    const contested = asks.flatMap(({ el, property }) => {
      const won = own(this.#won, property);
      if (won.has(el)) {
        return [];
      }
      const { candidates, inline, names } = this.#matching(el, property);
      const [only] = candidates;
      if (
        candidates.length > 1 ||
        (only && (inline || !only.conditions.every((one) => LAYER.test(one))))
      ) {
        won.set(el, null);
        return [{ candidates, el, names, won }];
      }
      won.set(el, textOf(el, names, inline ? "inline" : (only ?? null)));
      return [];
    });
    if (contested.length === 0) {
      return;
    }
    for (const [at, { winner }] of winnersBatch(contested).entries()) {
      const ask = contested[at];
      ask?.won.set(ask.el, textOf(ask.el, ask.names, winner));
    }
  }

  of({ el, property }: Asking): string | null {
    return this.#won.get(property)?.get(el) ?? null;
  }

  /** The nearest element from `el` up that declares `property`; null where none does. */
  nearest({ el, property }: Asking): Element | null {
    let at: Element | null = el;
    while (at) {
      const { candidates, inline } = this.#matching(at, property);
      if (inline || candidates.length > 0) {
        return at;
      }
      at = at.parentElement;
    }
    return null;
  }

  #matching(el: Element, property: string): Matched {
    const matched = own(this.#matched, property);
    let one = matched.get(el);
    if (!one) {
      const names = namesOf(el, property);
      one = {
        candidates: candidatesOf(el, names).candidates,
        inline:
          (isA(el, "HTMLElement") || isA(el, "SVGElement")) &&
          names.some((name) => el.style.getPropertyValue(name) !== ""),
        names,
      };
      matched.set(el, one);
    }
    return one;
  }
}

/** The value `won` declares for `el`; null where nothing does. */
function textOf(
  el: Element,
  names: readonly string[],
  won: Candidate | "inline" | null
): string | null {
  const said = declaredOf(el, names, won);
  return said.kind === "default" ? null : said.text.trim();
}

/** `property`'s own map in `maps`, made as it is first asked. */
function own<T>(
  maps: Map<string, Map<Element, T>>,
  property: string
): Map<Element, T> {
  const one = maps.get(property) ?? new Map<Element, T>();
  maps.set(property, one);
  return one;
}

/** The element custom property `property` comes to `el` from: the furthest up it still computes as it does on `el`. One set again to the same value nearer is read as the further one's. */
function heldBy(
  { el, property }: Asking,
  styleIn: (el: Element) => CSSStyleDeclaration
): Element {
  const value = styleIn(el).getPropertyValue(property);
  let from = el;
  for (
    let up = from.parentElement;
    up && styleIn(up).getPropertyValue(property) === value;
    up = up.parentElement
  ) {
    from = up;
  }
  return from;
}

/** A value on its way to its token: what is asked of which element now, for ask `at`. */
interface Following extends TokenAsk {
  at: number;
  /** How the value asked is built from the colour now followed, where it is not that colour itself ({@link builtFrom}). */
  built: string | null;
  /** The property of its own, on its own element, the custom property now asked is read for: whose ink `currentcolor` is. */
  of: Asking;
  seen: ReadonlySet<string>;
}

/** Whether `el` is drawn dark: its used `color-scheme`, its own or that of what it stands in; where it takes both, the one its document prefers. */
function drawnDark(el: Element, style: CSSStyleDeclaration): boolean {
  const schemes = style.colorScheme.split(" ");
  return (
    schemes.includes("dark") &&
    (!schemes.includes("light") || viewOf(el).matchMedia(PREFERS_DARK).matches)
  );
}

/** `value` with each `light-dark()` in it as the side drawn. */
function sideOf(value: string, dark: boolean): string {
  const at = TWO_SIDED.exec(value);
  if (!at) {
    return value;
  }
  const from = at.index + at[0].length;
  let depth = 1;
  let end = from;
  while (depth > 0 && end < value.length) {
    if (value[end] === "(") {
      depth += 1;
    } else if (value[end] === ")") {
      depth -= 1;
    }
    end += 1;
  }
  const [light = "", night = ""] = listed(value.slice(from, end - 1));
  const side = dark ? night : light;
  return sideOf(value.slice(0, at.index) + side + value.slice(end), dark);
}

/** The first colour of a `color-mix()` and what the mix makes of it: its share (`/ 50%`) where the rest is see-through, `(mixed)` where it is another colour. Null for any other value. */
function mixOf(value: string): { built: string; first: string } | null {
  const inside = MIX.exec(value)?.[1];
  if (!inside) {
    return null;
  }
  const [, one = "", other = ""] = listed(inside);
  const { colour, share } = MIXED.exec(one)?.groups ?? {};
  const thinned = THINNED.exec(other);
  if (!(colour && thinned)) {
    return { built: "(mixed)", first: colour ?? one };
  }
  const left = Number(thinned.groups?.share ?? 50);
  return { built: `/ ${share ?? 100 - left}%`, first: colour };
}

/** How `value` is built from the first colour it names: its share of a mix, `(mixed)` with another colour, `(relative)` where its channels are worked out from it; null where it is that colour. */
const builtFrom = (value: string): string | null =>
  mixOf(value)?.built ?? (RELATIVE.test(value) ? "(relative)" : null);

/** `token` said as the value is built from it. */
const said = (token: string, built: string | null): string => {
  if (built === null) {
    return token;
  }
  return token.includes(" or ") ? `(${token}) ${built}` : `${token} ${built}`;
};

/** The token that holds a colour written out, `value` it or a mix of it; else the custom property that holds it; null where neither. */
function writtenIn(one: Following, value: string): string | null {
  if (value.includes("var(")) {
    return null;
  }
  const whole = one.written?.(value);
  if (whole) {
    return said(whole, one.built);
  }
  const mix = mixOf(value);
  const first = mix && one.written?.(mix.first);
  if (first) {
    return said(first, one.built ?? mix.built);
  }
  return one.property.startsWith("--") ? said(one.property, one.built) : null;
}

/** What `property` is where no rule gives it: the ink for an edge's colour, the element round it's for the ink itself; null for any other. */
function undeclared(property: string): string | null {
  if (property === "color") {
    return "inherit";
  }
  return INKED.test(property) ? "currentcolor" : null;
}

/** `one` asked next of what hands `property` to its element: the element round it; null at the root. */
function handedDown(
  one: Following,
  styleIn: (el: Element) => CSSStyleDeclaration
): Following | null {
  const up = one.el.parentElement;
  if (!up) {
    return null;
  }
  const { property } = one;
  return property.startsWith("--")
    ? { ...one, el: heldBy({ el: up, property }, styleIn) }
    : { ...one, el: up, of: { el: up, property } };
}

/** `one` asked next of the ink its value is painted in: its element's own `color`, or, where it is that `color`, the one round it. */
function inkOf(one: Following, built: string | null): Following | null {
  const { el, property } = one.of;
  const from = property === "color" ? el.parentElement : el;
  const ink = from && { el: from, property: "color" };
  return ink && { ...one, ...ink, built, of: ink, seen: new Set() };
}

/**
 * One step from `value`, declared for `one`, towards its token: the token,
 * where the first colour it names is one, with how the value is built from
 * it ({@link builtFrom}: `--color-accent / 50%`); where that is none, what
 * to ask next: what holds it, the ink where it is `currentcolor`, or the
 * element round it where it is handed down. A `light-dark()` that names a
 * colour is read as the side drawn, by the scheme of the element whose
 * property it is; one written out is told whole, as the token that holds
 * both its sides is. A value written out ends the way ({@link writtenIn}).
 */
function stepOf(
  one: Following,
  declared: string,
  styleIn: (el: Element) => CSSStyleDeclaration
): Following | string | null {
  const value = NAMES_ONE.test(declared)
    ? sideOf(declared, drawnDark(one.of.el, styleIn(one.of.el)))
    : declared;
  if (HANDED.test(value)) {
    const inherits =
      one.property === "color" ||
      one.property.startsWith("--") ||
      value.toLowerCase() === "inherit";
    return inherits ? handedDown(one, styleIn) : null;
  }
  // The first it names that is set: one unset leaves the value to its fallback.
  const named = [...value.matchAll(NAMED)].find(({ groups }) => {
    const name = groups?.name;
    return (
      name === undefined ||
      (!one.seen.has(name) && styleIn(one.el).getPropertyValue(name) !== "")
    );
  });
  if (!named) {
    return writtenIn(one, value);
  }
  const built = one.built ?? builtFrom(value);
  const property = named.groups?.name;
  if (property === undefined) {
    return inkOf(one, built);
  }
  if (one.isToken(property)) {
    return said(property, built);
  }
  return {
    ...one,
    built,
    el: heldBy({ el: one.el, property }, styleIn),
    property,
    seen: new Set([...one.seen, property]),
  };
}

/** The token each of `asks` is given by ({@link stepOf}); null where it names none. Every ask is taken a step in one pass of the cascade, since each pass is the page's style worked out again. */
export function tokensOf(
  asks: readonly TokenAsk[],
  styleIn: (el: Element) => CSSStyleDeclaration
): (string | null)[] {
  const found: (string | null)[] = asks.map(() => null);
  const declared = new Declared();
  let open = asks.map((ask, at): Following => ({
    ...ask,
    at,
    built: null,
    of: ask,
    seen: new Set(),
  }));
  while (open.length > 0) {
    const placed = open.flatMap((one) => {
      if (one.property !== "color") {
        return [one];
      }
      const el = declared.nearest(one);
      return el ? [{ ...one, el, of: { el, property: "color" } }] : [];
    });
    declared.read(placed);
    open = placed.flatMap((one) => {
      const value = declared.of(one) ?? undeclared(one.property);
      const step = value === null ? null : stepOf(one, value, styleIn);
      if (typeof step === "string") {
        found[one.at] = step;
      }
      return step === null || typeof step === "string" ? [] : [step];
    });
  }
  return found;
}

/**
 * The colour tokens `names` hold, by the colour written out: a build that
 * writes a token's value where a rule reads it (the dashboard's
 * vite/tokens-inlined.ts) leaves the value and no name. A colour is told by
 * what it draws in both schemes, by a probe in `host`; one several tokens
 * hold is each of them.
 */
export class ColoursWritten {
  readonly #host: Element;
  readonly #names: readonly string[];
  #tokens: Map<string, string[]> | null = null;

  constructor(host: Element, names: readonly string[]) {
    this.#host = host;
    this.#names = names;
  }

  /** The token that holds `value`. */
  readonly tokenOf = (value: string): string | null => {
    this.#tokens ??= this.#read();
    const [drawn] = this.#drawn([value]);
    const held = drawn ? this.#tokens.get(drawn) : undefined;
    return held?.join(" or ") ?? null;
  };

  #read(): Map<string, string[]> {
    const tokens = new Map<string, string[]>();
    const drawn = this.#drawn(this.#names.map((name) => `var(${name})`));
    for (const [at, name] of this.#names.entries()) {
      const key = drawn[at];
      if (key) {
        tokens.set(key, [...(tokens.get(key) ?? []), name]);
      }
    }
    return tokens;
  }

  /** What each of `values` draws, light and dark; null for one that is no colour. */
  #drawn(values: readonly string[]): (string | null)[] {
    const probe = this.#host.ownerDocument.createElement("span");
    probe.style.position = "absolute";
    probe.style.visibility = "hidden";
    this.#host.append(probe);
    const drawn = values.map((value) => {
      const [light, dark] = ["light", "dark"].map((scheme) => {
        probe.style.colorScheme = scheme;
        // A value that is no colour leaves the property at nothing: see-through.
        probe.style.backgroundColor = "";
        probe.style.backgroundColor = value;
        return styleOf(probe).backgroundColor;
      });
      return light && !(seeThrough(light) && seeThrough(dark ?? ""))
        ? `${light}|${dark}`
        : null;
    });
    probe.remove();
    return drawn;
  }
}

/** What of an element a colour paints, and the property that says it. */
export interface PaintAsk extends Asking {
  kind: PaintKind;
}

/** Each colour `elements` are painted in: their words' (or a glyph's drawn in its text colour), their fill's, and their border's on the first side drawn. */
export function paintsAsked(
  elements: Iterable<Element>,
  styleIn: (el: Element) => CSSStyleDeclaration,
  worded: (el: Element) => boolean
): PaintAsk[] {
  const asked: PaintAsk[] = [];
  for (const el of elements) {
    const style = styleIn(el);
    const glyph =
      el.localName === "svg" &&
      [...el.querySelectorAll("*")].some((one) => {
        const { fill, stroke } = styleIn(one);
        return fill === style.color || stroke === style.color;
      });
    if (worded(el) || glyph) {
      asked.push({ el, kind: "text", property: "color" });
    }
    if (!seeThrough(style.backgroundColor)) {
      asked.push({ el, kind: "fill", property: "background-color" });
    }
    const side = ["top", "right", "bottom", "left"].find(
      (one) =>
        Number.parseFloat(style.getPropertyValue(`border-${one}-width`)) > 0 &&
        !["none", "hidden"].includes(
          style.getPropertyValue(`border-${one}-style`)
        ) &&
        !seeThrough(style.getPropertyValue(`border-${one}-color`))
    );
    if (side) {
      asked.push({ el, kind: "edge", property: `border-${side}-color` });
    }
  }
  return asked;
}
