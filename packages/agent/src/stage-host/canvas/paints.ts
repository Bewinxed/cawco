/**
 * The token that gives each value of a drawing, for the alignment guides
 * (guides.ts): the colours of its words, fills and borders (core
 * layout-guides.ts `PaintRead`), its paddings and its gaps. Which
 * declaration gives a value is asked of the browser's own cascade (the
 * overlay's tune-cascade.ts), and that declaration's custom property is
 * followed to a token: `background: var(--row-fill)` with `--row-fill:
 * var(--color-ui)` is `--color-ui`.
 */

import type { LayoutBox, PaintKind } from "@cawco/core/layout-guides";
import { isA, styleOf } from "@cawco/core/realm";
import {
  type Candidate,
  candidatesOf,
  declaredOf,
  namesOf,
  winnersBatch,
} from "@cawco/preview/overlay/tune-cascade";
import { seeThrough } from "./ground";

/** The custom properties a value names, in its order. */
const NAMED = /var\(\s*(--[\w-]+)/gu;
/** The share a colour is mixed in at: `color-mix(in oklab, var(--color-accent) 50%, transparent)`. */
const SHARE = /^color-mix\([^,]+,\s*var\(--[\w-]+\)\s+([\d.]+%)/u;
/** What hands a colour down from the element round it. */
const HANDED = /^(?:inherit|unset|currentcolor)$/iu;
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
  seen: ReadonlySet<string>;
  /** The share it is mixed in at, as the value asked was declared. */
  share: string | null;
}

/**
 * One step from `value`, declared for `one`, towards its token: the token,
 * where the first custom property it names is one, with the share the
 * colour is mixed in at (`--color-accent / 50%`); where that is none, what
 * to ask next, what holds it; a colour handed down is asked of the element
 * round it. A value written out ends the way: the token that holds it, else
 * the property that does; null where neither.
 */
function stepOf(
  one: Following,
  value: string,
  styleIn: (el: Element) => CSSStyleDeclaration
): Following | string | null {
  if (HANDED.test(value)) {
    const up = one.el.parentElement;
    return one.property === "color" && up ? { ...one, el: up } : null;
  }
  // The first it names that is set: one unset leaves the value to its fallback.
  const property = [...value.matchAll(NAMED)]
    .map(([, name]) => name)
    .find(
      (name) =>
        name !== undefined &&
        !one.seen.has(name) &&
        styleIn(one.el).getPropertyValue(name) !== ""
    );
  if (property === undefined) {
    const held = one.seen.size > 0 ? one.property : null;
    return value.includes("var(") ? null : (one.written?.(value) ?? held);
  }
  const share = one.share ?? SHARE.exec(value)?.[1] ?? null;
  if (one.isToken(property)) {
    return share ? `${property} / ${share}` : property;
  }
  return {
    ...one,
    el: heldBy({ el: one.el, property }, styleIn),
    property,
    seen: new Set([...one.seen, property]),
    share,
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
    seen: new Set(),
    share: null,
  }));
  while (open.length > 0) {
    const placed = open.flatMap((one) => {
      const el = one.property === "color" ? declared.nearest(one) : one.el;
      return el ? [{ ...one, el }] : [];
    });
    declared.read(placed);
    open = placed.flatMap((one) => {
      const value = declared.of(one);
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

/** Each colour `boxes`' elements are painted in: their words' (or a glyph's drawn in its text colour), their fill's, and their border's on the first side drawn. */
export function paintsAsked(
  boxes: ReadonlyMap<Element, LayoutBox>,
  styleIn: (el: Element) => CSSStyleDeclaration,
  worded: (el: Element) => boolean
): PaintAsk[] {
  const asked: PaintAsk[] = [];
  for (const el of boxes.keys()) {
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
