/**
 * What of a drawing lies under something opaque, or under a mask that shows
 * nothing there: what a person can't see though no box clips it (guides.ts).
 *
 * A ground is found by what paints it, and whether it stands over an
 * element is the browser's own answer (`elementsFromPoint`), asked only
 * where the two meet, so a drawing with nothing laid over anything asks it
 * nothing. A picture, a video and a frame are no ground: what of one is
 * clear, no style says.
 */
import { drawnBy, styleOf as styleIn } from "@cawco/core/realm";
import {
  type Clips,
  cut,
  type Edges,
  inTopLayer,
  paddingBox,
  places,
  UNCUT,
} from "@cawco/preview/overlay/clips";
import { alphaOf } from "./ground";
import { pseudoBox } from "./paint";

/** Two boxes that share no more than this many px each way touch, and neither stands over the other: layout's sub-pixel noise. */
const TOUCH_PX = 0.5;

/** A computed list's items (a shadow's layers, a gradient's stops), split on the commas between them, never those inside a function; none for `none`. */
export function listed(value: string): string[] {
  if (value === "none") {
    return [];
  }
  const items: string[] = [];
  let depth = 0;
  let from = 0;
  for (let at = 0; at < value.length; at += 1) {
    const char = value[at];
    if (char === "(") {
      depth += 1;
    } else if (char === ")") {
      depth -= 1;
    } else if (char === "," && depth === 0) {
      items.push(value.slice(from, at).trim());
      from = at + 1;
    }
  }
  items.push(value.slice(from).trim());
  return items;
}

/* --- Where a gradient is wholly opaque, or wholly clear ------------------- */

const GRADIENT = /^linear-gradient\((?<said>.+)\)$/su;
const TURN =
  /^(?:to (?<side>top|right|bottom|left)|(?<deg>-?[\d.]+)deg)?\s*(?:in .+)?$/u;
const STOP =
  /^(?<colour>[a-z-]+\((?:[^()]|\([^()]*\))*\)|[a-z]+)(?<places>.*)$/u;
const PLACE = /calc\([^()]*\)|-?[\d.]+(?:px|%)/gu;
const LENGTH =
  /^(?:calc\()?(?<share>-?[\d.]+)%(?: (?<sign>[+-]) (?<px>[\d.]+)px\))?$/u;
/** The sides a gradient may run to along an axis, a quarter turn apart from the top. */
const TURNS = ["top", "right", "bottom", "left"] as const;
type Side = (typeof TURNS)[number];

/** A gradient's stop: how opaque, and how far along it, px; null where the gradient spaces it itself. */
interface Stop {
  alpha: number;
  at: number | null;
}

/** A computed stop's place along a gradient `length` px long; not a number where it is written in a way this doesn't read. */
function placeOf(said: string, length: number): number {
  if (said.endsWith("px")) {
    return Number.parseFloat(said);
  }
  const { px = "0", share, sign } = LENGTH.exec(said)?.groups ?? {};
  const more = Number.parseFloat(px) * (sign === "-" ? -1 : 1);
  return (Number.parseFloat(share ?? "") / 100) * length + more;
}

/** The stops of a gradient `length` px long; null where one is a hint, or written in a way this doesn't read. */
function stopsOf(said: readonly string[], length: number): Stop[] | null {
  const stops: Stop[] = [];
  for (const one of said) {
    const { colour, places: at = "" } = STOP.exec(one)?.groups ?? {};
    if (!colour) {
      return null;
    }
    const alpha = alphaOf(colour);
    const found = (at.match(PLACE) ?? []).map((each) => placeOf(each, length));
    if (found.some(Number.isNaN) || (at.trim() && found.length === 0)) {
      return null;
    }
    stops.push(
      ...(found.length > 0
        ? found.map((each) => ({ alpha, at: each }))
        : [{ alpha, at: null }])
    );
  }
  return stops;
}

/** `stops` each at its place (CSS Images, "color stop fixup"): the ends at the gradient's own, one with no place evenly between those that have one, none before the one it follows. */
function placed(
  stops: readonly Stop[],
  length: number
): { alpha: number; at: number }[] {
  const at = stops.map((one) => one.at);
  at[0] ??= 0;
  at[at.length - 1] ??= length;
  let before = 0;
  for (const [index, one] of at.entries()) {
    if (one === null) {
      continue;
    }
    const from = at[before] ?? 0;
    const to = Math.max(one, from);
    for (let gap = before + 1; gap < index; gap += 1) {
      at[gap] = from + ((to - from) * (gap - before)) / (index - before);
    }
    at[index] = to;
    before = index;
  }
  return stops.map(({ alpha }, index) => ({ alpha, at: at[index] ?? length }));
}

/** The strips of `box` over which `image`, laid across the whole of it, is `alpha` throughout (1 opaque, 0 clear): a gradient that fades is so only past the stop it ends its fade at. None for an image that is no such linear gradient. */
function stripsAt(image: string, box: Edges, alpha: 0 | 1): Edges[] {
  const said = listed(GRADIENT.exec(image)?.groups?.said ?? "none");
  const turn = said[0] === undefined ? null : TURN.exec(said[0]);
  const deg = Number(turn?.groups?.deg ?? 180);
  const quarter = (((deg / 90) % 4) + 4) % 4;
  const side = (turn?.groups?.side as Side | undefined) ?? TURNS[quarter];
  const down = side === "top" || side === "bottom";
  const length = down ? box.bottom - box.top : box.right - box.left;
  const stops = stopsOf(turn ? said.slice(1) : said, length);
  if (!stops || stops.length === 0) {
    return [];
  }
  if (stops.every((one) => one.alpha === alpha)) {
    return [box];
  }
  // Slanted, no strip of it is one box.
  if (!side) {
    return [];
  }
  const along = placed(stops, length);
  const [first] = along;
  const last = along.at(-1);
  if (!(first && last)) {
    return [];
  }
  const run = [
    { ...first, at: Math.min(0, first.at) },
    ...along,
    { ...last, at: Math.max(length, last.at) },
  ];
  return run.flatMap((one, index) => {
    const next = run[index + 1];
    if (!next || one.alpha !== alpha || next.alpha !== alpha) {
      return [];
    }
    const from = Math.max(0, one.at);
    const to = Math.min(length, next.at);
    return to > from
      ? [
          {
            top: { ...box, top: box.bottom - to, bottom: box.bottom - from },
            right: { ...box, left: box.left + from, right: box.left + to },
            bottom: { ...box, top: box.top + from, bottom: box.top + to },
            left: { ...box, left: box.right - to, right: box.right - from },
          }[side],
        ]
      : [];
  });
}

/* --- What paints an opaque ground ----------------------------------------- */

/** An image's size that lays it across its whole box, once. */
const WHOLE = /^(?:auto|100%|100% 100%|auto auto)$/u;

const isWhole = (size: string): boolean =>
  listed(size).every((one) => WHOLE.test(one));

/** Whether what `style`'s element paints, it and all it holds, is let through or mixed with what is under it. */
const blends = (style: CSSStyleDeclaration): boolean =>
  Number(style.opacity) < 1 ||
  style.mixBlendMode !== "normal" ||
  style.filter.includes("opacity(");

/** The strips of box `box` that `style`'s mask leaves wholly there (1), or takes away whole (0); several masks laid together are read as none. */
function maskedAt(
  style: CSSStyleDeclaration,
  box: Edges,
  alpha: 0 | 1
): Edges[] {
  const masks = listed(style.maskImage);
  const [mask] = masks;
  return mask && masks.length === 1 && isWhole(style.maskSize)
    ? stripsAt(mask, box, alpha)
    : [];
}

/** The parts of border box `box` that `style`'s background paints wholly opaque. */
function groundsOf(style: CSSStyleDeclaration, box: Edges): Edges[] {
  const { backgroundClip } = style;
  if (backgroundClip.includes("text") || backgroundClip.includes("content")) {
    return [];
  }
  const inner = paddingBox(style, box);
  const area = backgroundClip.includes("padding") ? inner : box;
  if (alphaOf(style.backgroundColor) === 1) {
    return [area];
  }
  return isWhole(style.backgroundSize)
    ? listed(style.backgroundImage).flatMap((one) => stripsAt(one, inner, 1))
    : [];
}

const PSEUDOS = ["::before", "::after"] as const;

/** The larger of a list of boxes, by area; null for none. */
const largest = (boxes: readonly Edges[]): Edges | null => {
  const area = ({ bottom, left, right, top }: Edges) =>
    (right - left) * (bottom - top);
  return boxes.reduce<Edges | null>(
    (most, one) => (most && area(most) >= area(one) ? most : one),
    null
  );
};

/** Whether `el` stands in a float of the top layer. */
const inFloat = (el: Element): boolean => {
  for (let at: Element | null = el; at; at = drawnBy(at)) {
    if (inTopLayer(at)) {
      return true;
    }
  }
  return false;
};

/** What a box is asked of: the element it is a box of, whether it is its words', and what clips let show of it. */
export interface Asked {
  box: Edges;
  clip: Edges;
  el: Element;
  /** Words of `el`'s own, which what `el` holds may stand over; a box of `el` is not hidden by its own insides. */
  words: boolean;
}

/** Something that hides what lies under it or in it. */
interface Hider {
  edges: Edges;
  hides: (asked: Asked, meet: Edges) => boolean;
}

/** How the document read stands in what asks. */
export interface OpaqueIn {
  clips: Clips;
  doc: Document;
  /** Every element that may paint a ground, or be masked. */
  elements: readonly Element[];
  /** A box of the document's viewport, in the px it is asked in; and a point back. */
  from: (point: { x: number; y: number }) => { x: number; y: number };
  styleOf: (el: Element) => CSSStyleDeclaration;
  to: (box: Edges) => Edges;
}

/** One reading of what a document's opaque grounds and masks hide; `release` once it is done. */
export class Opaque {
  readonly #hiders: Hider[] = [];
  readonly #in: OpaqueIn;
  /** The page's sheet that lets every element be hit, while a reading asks. */
  #met: HTMLStyleElement | null = null;
  readonly #solid = new Map<Element, Edges | null>();

  constructor(on: OpaqueIn) {
    this.#in = on;
    for (const el of on.elements) {
      if (
        el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      ) {
        this.#read(el);
      }
    }
  }

  #read(el: Element): void {
    const { clips, styleOf, to } = this.#in;
    const style = styleOf(el);
    const box = el.getBoundingClientRect();
    for (const strip of maskedAt(style, box, 0)) {
      this.#hiders.push({
        edges: to(strip),
        hides: (asked) => el.contains(asked.el),
      });
    }
    const grounds = groundsOf(style, box).map((one) => cut(one, clips.on(el)));
    // What a pseudo-element placed `absolute` paints stands against its element only where that places it.
    if (places(style)) {
      for (const pseudo of PSEUDOS) {
        const own = styleIn(el, pseudo);
        const at = pseudoBox(own, { box, el, spills: false });
        if (
          at &&
          !blends(own) &&
          own.maskImage === "none" &&
          own.clipPath === "none"
        ) {
          grounds.push(
            ...groundsOf(own, at).map((one) => cut(one, clips.within(el)))
          );
        }
      }
    }
    const solid = grounds.length > 0 ? this.#solidIn(el) : null;
    if (!solid) {
      return;
    }
    for (const ground of grounds) {
      this.#hiders.push({
        edges: to(cut(ground, solid)),
        hides: (asked, meet) => this.#standsOver(el, asked, meet),
      });
    }
  }

  /** Where what `el` paints opaque stays so, through its own opacity, blend and mask and those of all it stands in; null where nowhere. */
  #solidIn(el: Element | null): Edges | null {
    if (!el) {
      return UNCUT;
    }
    let solid = this.#solid.get(el);
    if (solid === undefined) {
      const style = this.#in.styleOf(el);
      // A float in the top layer is painted with none of what holds it.
      const held = inTopLayer(el) ? UNCUT : this.#solidIn(drawnBy(el));
      solid = held && !blends(style) ? held : null;
      if (solid && style.maskImage !== "none") {
        const left = largest(maskedAt(style, el.getBoundingClientRect(), 1));
        solid = left && cut(solid, left);
      }
      this.#solid.set(el, solid);
    }
    return solid;
  }

  /** The elements at a point asked, topmost first, one that takes no press among them. */
  #at(point: { x: number; y: number }): Element[] {
    const { doc, from } = this.#in;
    this.#met ??= everyElementMet(doc);
    const { x, y } = from(point);
    return doc.elementsFromPoint(x, y);
  }

  /** Whether `cover` stands over the element asked, at the middle of where they meet and of each of its sides (a round corner leaves the corners alone). */
  #standsOver(cover: Element, { el, words }: Asked, meet: Edges): boolean {
    if (cover.contains(el) || (!words && el.contains(cover))) {
      return false;
    }
    const x = (meet.left + meet.right) / 2;
    const y = (meet.top + meet.bottom) / 2;
    const inset = TOUCH_PX / 2;
    return [
      { x, y },
      { x: meet.left + inset, y },
      { x: meet.right - inset, y },
      { x, y: meet.top + inset },
      { x, y: meet.bottom - inset },
    ].every((point) => {
      const hits = this.#at(point);
      const over = hits.indexOf(cover);
      const under = hits.indexOf(el);
      // Nothing inert is hit, as all a modal dialog stands over is: a float of the top layer is over it.
      return (
        over !== -1 &&
        (under === -1 ? inFloat(cover) && !inFloat(el) : over < under)
      );
    });
  }

  /**
   * What is left in view of what is asked: its `clip`, brought in on each
   * side where a ground hides the box from that side in, all the way
   * across. A ground over a corner or the middle leaves every edge standing
   * in part, and takes nothing. The clip itself where nothing hides it.
   */
  leaves(asked: Asked): Edges {
    let { clip } = asked;
    let left = cut(asked.box, clip);
    for (let again = true; again;) {
      again = false;
      for (const { edges, hides } of this.#hiders) {
        if (!crosses(left, edges)) {
          continue;
        }
        const meet = cut(left, edges);
        const side = hiddenFrom(left, meet);
        if (side && hides(asked, meet)) {
          clip = cut(clip, { ...UNCUT, ...side });
          left = cut(left, clip);
          again = true;
        }
      }
    }
    return clip;
  }

  release(): void {
    this.#met?.remove();
    this.#met = null;
  }
}

/** Whether two boxes share more than a touch. */
const crosses = (a: Edges, b: Edges): boolean =>
  Math.min(a.right, b.right) - Math.max(a.left, b.left) > TOUCH_PX &&
  Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > TOUCH_PX;

/** Where `box` now ends, `meet` of it hidden: the side `meet` reaches from, all the way across; null where it reaches from none so. */
function hiddenFrom(box: Edges, meet: Edges): Partial<Edges> | null {
  const near = (a: number, b: number) => Math.abs(a - b) <= TOUCH_PX;
  const reaches = {
    left: near(meet.left, box.left),
    top: near(meet.top, box.top),
    right: near(meet.right, box.right),
    bottom: near(meet.bottom, box.bottom),
  };
  if (reaches.left && reaches.right) {
    if (reaches.top) {
      return { top: meet.bottom };
    }
    return reaches.bottom ? { bottom: meet.top } : null;
  }
  if (reaches.top && reaches.bottom) {
    if (reaches.left) {
      return { left: meet.right };
    }
    return reaches.right ? { right: meet.left } : null;
  }
  return null;
}

/** Every element of `doc` hit where it stands, one that lets a press through too, until the style answered is removed: the canvas's own (runtime.ts `canvasOwned`), so nothing is laid out again for it. */
export function everyElementMet(doc: Document): HTMLStyleElement {
  const met = doc.createElement("style");
  met.dataset.cawcoCanvas = "";
  met.textContent = "* { pointer-events: auto !important; }";
  doc.head.append(met);
  return met;
}
