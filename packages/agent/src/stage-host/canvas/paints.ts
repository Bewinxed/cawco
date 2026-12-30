/**
 * The token that gives each value of a drawing, for the alignment guides
 * (guides.ts): the colours of its words, fills and borders (core
 * layout-guides.ts `PaintRead`), its paddings and its gaps. Which
 * declaration gives a value is asked of the browser's own cascade
 * (preview tune-cascade-read.ts), and that declaration's custom property is
 * followed to a token: `background: var(--row-fill)` with `--row-fill:
 * var(--color-ui)` is `--color-ui`. A colour that is `currentcolor` is the
 * ink of the element it paints, so its token is the one that gave that ink,
 * wherever it was inherited from. A `light-dark()` of two is the one the
 * element is drawn in.
 */

import type { PaintKind } from "@cawco/core/layout-guides";
import { isA, styleOf, viewOf } from "@cawco/core/realm";
import {
  type Carried,
  Cascade,
  flatParent,
  type Installed,
  keysOf,
  type Root,
  readsIn,
} from "@cawco/preview/overlay/tune-cascade";
import {
  type AskLink,
  askingOf,
  chainOf,
  type ReadEnv,
  rootOf,
  textOfRaw,
} from "@cawco/preview/overlay/tune-cascade-read";
import { inTurn } from "@cawco/preview/overlay/tune-slices";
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
/** The properties painted in the ink where nothing declares one. */
const INKED =
  /^(?:border-(?:top|right|bottom|left)|outline|text-decoration|column-rule)-color$/u;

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

/** The page's cascade, asked for the drawing as it stands: by the reader Tune asks of a pick (preview tune-cascade.ts), in this page's own copy of it. */
const cascade = new Cascade({
  readFor: "drawing",
  referenceIn: (doc) => doc.documentElement,
});
const reading = inTurn();

/** The shadow trees under `node` that hold a slot: what stands in one of them takes its ink from there. */
function* slottedUnder(node: Element | ShadowRoot): Iterable<ShadowRoot> {
  const own = "shadowRoot" in node ? node.shadowRoot : null;
  for (const root of [
    own,
    ...[...node.querySelectorAll("*")].map((el) => el.shadowRoot),
  ]) {
    if (root) {
      yield* slottedUnder(root);
      if (root.querySelector("slot")) {
        yield root;
      }
    }
  }
}

/** What a read of `within`'s elements may ask of: each, all under it, what stands in a shadow tree that takes it in, and all it stands in. */
function carriedBy(within: readonly Element[]): Carried {
  const keys = new Set<string>();
  const names = new Set<string>();
  const roots = new Set<Root>();
  const met = new Set<Element>();
  const take = (el: Element) => {
    for (let at: Element | null = el; at && !met.has(at); at = flatParent(at)) {
      met.add(at);
      roots.add(rootOf(at));
      for (const key of keysOf(at)) {
        keys.add(key);
      }
      for (const name of readsIn(at.getAttribute("style") ?? "")) {
        names.add(name);
      }
    }
  };
  for (const el of within) {
    for (const under of [el, ...el.querySelectorAll("*")]) {
      take(under);
    }
    for (const root of slottedUnder(el)) {
      for (const under of root.querySelectorAll("*")) {
        take(under);
      }
    }
  }
  return { keys, names, roots };
}

const allIn = (some: ReadonlySet<unknown>, all: ReadonlySet<unknown>) =>
  [...some].every((one) => all.has(one));

/**
 * `take`'s answer, read in one task once {@link tokensOf} can ask the cascade
 * of `within`'s elements: the probe sheets of the documents they stand in
 * built, where the page's rules are others than the last read's or theirs
 * among them. `within` is asked again once they are, since the drawing may
 * stand in another document by then, or be another. One read waits for the
 * one before it.
 */
export const cascadeAsked = <T>(
  within: () => readonly Element[],
  take: () => T
): Promise<T> =>
  reading(async () => {
    let made: Carried | null = null;
    for (
      let now = carriedBy(within());
      !(
        made &&
        allIn(now.roots, made.roots) &&
        allIn(now.keys, made.keys) &&
        allIn(now.names, made.names)
      );
      now = carriedBy(within())
    ) {
      await cascade.made(now);
      made = now;
    }
    return take();
  });

/** The page's rules were edited in place (pseudo.ts): the cascade is built of them anew before it is asked again. */
export const rulesEdited = (): void => cascade.edited();

/** What the cascade is read with: each root's probe sheet, asked for once a read, and every inline style as it stands. */
const asDrawn = (): ReadEnv => {
  const installs = new Map<Root, Installed | null>();
  return {
    asPage: (_els, take) => take(),
    drawn: () => false,
    drawnOn: () => false,
    inlineOf: (el) =>
      isA(el, "HTMLElement") || isA(el, "SVGElement") ? el.style : undefined,
    installedOf: (root) => {
      const had = installs.get(root);
      if (had !== undefined) {
        return had;
      }
      const installed = cascade.fresh(root);
      installs.set(root, installed);
      return installed;
    },
  };
};

/** A value written out, at the way's end. */
interface WrittenOut {
  /** How the value asked is built from it ({@link builtFrom}). */
  built: string | null;
  /** The custom property that holds it; null where the property asked does. */
  heldBy: string | null;
  value: string;
}

/** A value on its way to its token: what is asked of which element now. */
interface Following extends TokenAsk {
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

/** The token that holds a colour written out, the value whole or the first of a mix; else the custom property that holds it; null where neither. */
function writtenIn(
  { built, heldBy, value }: WrittenOut,
  written: TokenAsk["written"]
): string | null {
  const whole = written?.(value);
  if (whole) {
    return said(whole, built);
  }
  const mix = mixOf(value);
  const first = mix && written?.(mix.first);
  if (first) {
    return said(first, built ?? mix.built);
  }
  return heldBy && said(heldBy, built);
}

/** `one` asked next of the ink its value is painted in: its element's own `color`, or, where it is that `color`, the one round it. */
function inkOf(one: Following, built: string | null): Following | null {
  const { el, property } = one.of;
  const from = property === "color" ? flatParent(el) : el;
  const ink = from && { el: from, property: "color" };
  return ink && { ...one, ...ink, built, of: ink, seen: new Set() };
}

/**
 * One step from `declared`, on `one`'s element, towards its token: the
 * token, where the first colour it names is one, with how the value is built
 * from it ({@link builtFrom}: `--color-accent / 50%`); where that is none,
 * what to ask next: what holds it, or the ink where it is `currentcolor`. A
 * `light-dark()` that names a colour is read as the side drawn, by the
 * scheme of the element whose property it is; one written out is told whole,
 * as the token that holds both its sides is. A value written out ends the
 * way; null where it names nothing set.
 */
function stepOf(
  one: Following,
  declared: string,
  styleIn: (el: Element) => CSSStyleDeclaration
): Following | WrittenOut | string | null {
  const value = NAMES_ONE.test(declared)
    ? sideOf(declared, drawnDark(one.of.el, styleIn(one.of.el)))
    : declared;
  // The first it names that is set: one unset leaves the value to its fallback.
  const named = [...value.matchAll(NAMED)].find(({ groups }) => {
    const name = groups?.name;
    return (
      name === undefined ||
      (!one.seen.has(name) && styleIn(one.el).getPropertyValue(name) !== "")
    );
  });
  if (!named) {
    return value.includes("var(")
      ? null
      : {
          built: one.built,
          heldBy: one.property.startsWith("--") ? one.property : null,
          value,
        };
  }
  const built = one.built ?? builtFrom(value);
  const property = named.groups?.name;
  if (property === undefined) {
    return inkOf(one, built);
  }
  if (one.isToken(property)) {
    return said(property, built);
  }
  return { ...one, built, property, seen: new Set([...one.seen, property]) };
}

/** `one` as it stands on `holder`, whose value it is: the ink of a custom property's is of what reads it. */
const heldOn = (one: Following, holder: Element): Following => ({
  ...one,
  el: holder,
  of: one.property.startsWith("--")
    ? one.of
    : { el: holder, property: one.property },
});

/** The token `ask`'s value is given by, or the value written out it comes to, a step after another ({@link stepOf}). An edge's colour no rule gives is the ink. */
function followed(
  ask: TokenAsk,
  linkOf: AskLink,
  styleIn: (el: Element) => CSSStyleDeclaration
): WrittenOut | string | null {
  let one: Following = { ...ask, built: null, of: ask, seen: new Set() };
  for (;;) {
    const link = linkOf(one.el, one.property);
    const inked = link && !link.setter && INKED.test(one.property);
    const declared = link?.setter ? textOfRaw(link.setter).trim() : null;
    const value = declared ?? (inked ? "currentcolor" : null);
    if (value === null) {
      return null;
    }
    const step = stepOf(heldOn(one, link?.holder ?? one.el), value, styleIn);
    if (step === null || typeof step === "string" || "heldBy" in step) {
      return step;
    }
    one = step;
  }
}

/**
 * The token each of `asks` is given by; null where it names none, or the
 * read can't say what gives the value. Read together, once
 * {@link cascadeAsked}: what they stand in is restyled once for them all, and
 * the token that holds a value written out is looked for after, as that puts
 * a probe in the drawing and has it restyled: between two asks, in Firefox,
 * each of 850 reads that cost nothing took 4 ms, one 133.
 */
export function tokensOf(
  asks: readonly TokenAsk[],
  styleIn: (el: Element) => CSSStyleDeclaration
): (string | null)[] {
  const els = asks.map(({ el }) => el);
  const ends = cascade.standing(
    new Set(els.flatMap((el) => chainOf(el).map(rootOf))),
    () =>
      askingOf(asDrawn(), els, (linkOf) =>
        asks.map((ask) => followed(ask, linkOf, styleIn))
      )
  );
  return ends.map((end, at) =>
    end === null || typeof end === "string"
      ? end
      : writtenIn(end, asks[at]?.written)
  );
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
  /** The token of each value asked, looked for once. */
  readonly #found = new Map<string, string | null>();
  #tokens: Map<string, string[]> | null = null;

  constructor(host: Element, names: readonly string[]) {
    this.#host = host;
    this.#names = names;
  }

  /** The token that holds `value`. */
  readonly tokenOf = (value: string): string | null => {
    const had = this.#found.get(value);
    if (had !== undefined) {
      return had;
    }
    this.#tokens ??= this.#read();
    const [drawn] = this.#drawn([value]);
    const held = drawn ? this.#tokens.get(drawn) : undefined;
    const token = held?.join(" or ") ?? null;
    this.#found.set(value, token);
    return token;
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
