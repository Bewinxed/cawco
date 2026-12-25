/**
 * The token that gives each value of a drawing, for the alignment guides
 * (guides.ts): the colours of its words, fills and borders (core
 * layout-guides.ts `PaintRead`), its paddings and its gaps. Which
 * declaration gives a value is asked of the browser's own cascade
 * (preview tune-cascade-read.ts), and that declaration's custom property is
 * followed to a token: `background: var(--row-fill)` with `--row-fill:
 * var(--color-ui)` is `--color-ui`.
 */

import type { LayoutBox, PaintKind } from "@cawco/core/layout-guides";
import { isA, styleOf } from "@cawco/core/realm";
import {
  Cascade,
  flatParent,
  type Installed,
  type Root,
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

/** The custom properties a value names, in its order. */
const NAMED = /var\(\s*(--[\w-]+)/gu;
/** The share a colour is mixed in at: `color-mix(in oklab, var(--color-accent) 50%, transparent)`. */
const SHARE = /^color-mix\([^,]+,\s*var\(--[\w-]+\)\s+([\d.]+%)/u;
/** A colour that is the ink of the element round it, where it is the element's own ink. */
const CURRENT = /^currentcolor$/iu;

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

/**
 * `take`'s answer, read in one task once {@link tokensOf} can ask the cascade
 * of the documents `within`'s elements stand in: their probe sheets built,
 * where the page's rules are others than the last read's. `within` is asked
 * again once they are, since the drawing may stand in another document by
 * then. One read waits for the one before it.
 */
export const cascadeAsked = <T>(
  within: () => readonly Element[],
  take: () => T
): Promise<T> =>
  reading(async () => {
    const rootsNow = () =>
      new Set(within().flatMap((el) => [rootOf(el), ...slottedUnder(el)]));
    let made = new Set<Root>();
    for (
      let roots = rootsNow();
      [...roots].some((root) => !made.has(root));
      roots = rootsNow()
    ) {
      await cascade.made(roots);
      made = roots;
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

/** A value written out, at the way's end, and the property that holds it; null for the one asked. */
interface WrittenOut {
  heldBy: string | null;
  value: string;
}

/** A value on its way to its token: what is asked of which element now. */
interface Following extends TokenAsk {
  seen: ReadonlySet<string>;
  /** The share it is mixed in at, as the value asked was declared. */
  share: string | null;
}

/**
 * One step from `value`, declared on `one`'s element, towards its token: the
 * token, where the first custom property it names is one, with the share the
 * colour is mixed in at (`--color-accent / 50%`); where that is none, what
 * to ask next, from the element the value stands on; an ink of
 * `currentcolor` is asked of the element round it. A value written out ends
 * the way; null where it names nothing set.
 */
function stepOf(
  one: Following,
  value: string,
  styleIn: (el: Element) => CSSStyleDeclaration
): Following | WrittenOut | string | null {
  if (CURRENT.test(value)) {
    const up = flatParent(one.el);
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
    return value.includes("var(")
      ? null
      : { heldBy: one.seen.size > 0 ? one.property : null, value };
  }
  const share = one.share ?? SHARE.exec(value)?.[1] ?? null;
  if (one.isToken(property)) {
    return share ? `${property} / ${share}` : property;
  }
  return {
    ...one,
    property,
    seen: new Set([...one.seen, property]),
    share,
  };
}

/** The token `ask`'s value is given by, or the value written out it comes to, a step after another ({@link stepOf}). */
function followed(
  ask: TokenAsk,
  linkOf: AskLink,
  styleIn: (el: Element) => CSSStyleDeclaration
): WrittenOut | string | null {
  let one: Following = { ...ask, seen: new Set(), share: null };
  for (;;) {
    const { holder = null, setter = null } = linkOf(one.el, one.property) ?? {};
    if (!(holder && setter)) {
      return null;
    }
    const step = stepOf(
      { ...one, el: holder },
      textOfRaw(setter).trim(),
      styleIn
    );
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
      : (asks[at]?.written?.(end.value) ?? end.heldBy)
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
