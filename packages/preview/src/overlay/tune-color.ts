/**
 * Whether two computed values of a longhand are one value, compared as
 * the property's value, not as text. A colour is compared as a colour: a
 * page's pipeline may write it in another space than the step's own
 * (Next's Lightning CSS lowers Tailwind's `oklch()` to `lab()`), and the
 * browser keeps each in the space it was written in. A shadow list is
 * compared by the layers it paints, and a length by its number. Read with
 * colorjs.io's tree-shaken API (the house's colour library), its spaces
 * registered once.
 */

import { styleOf } from "@cawco/core/realm";
import {
  ColorSpace,
  deltaEOK,
  getColor,
  HSL,
  HWB,
  Lab,
  LCH,
  OKLab,
  OKLCH,
  P3,
  type PlainColorObject,
  sRGB,
  sRGB_Linear,
  to,
  XYZ_D50,
  XYZ_D65,
} from "colorjs.io/fn";

for (const space of [
  XYZ_D65,
  XYZ_D50,
  sRGB_Linear,
  sRGB,
  HSL,
  HWB,
  P3,
  Lab,
  LCH,
  OKLab,
  OKLCH,
]) {
  ColorSpace.register(space);
}

/** A gap nothing sets. */
const NORMAL = "normal";
const GAP_LONGHAND = /-gap$/u;

/** The largest OK Lab distance (and alpha difference) two serialisations of one colour stand apart by: their rounding. */
const SAME = 0.001;
/** The largest difference two serialisations of one length stand apart by: an engine's rounding of a computed px. */
const SAME_LENGTH = 0.01;
const COLOR_LONGHAND = /(?:^|-)color$/u;
/** A list of shadows: layers, each a colour, lengths and `inset`, a transparent layer painting nothing. */
const SHADOW_LONGHAND = /(?:^|-)shadow$/u;
const LENGTH = /^(-?(?:\d+|\d*\.\d+)(?:e[-+]?\d+)?)([a-z%]*)$/iu;
const INSET = "inset";

/** Each colour read, by its text, in OK Lab, where two are compared: a palette's every step is compared with what each side of each field shows. */
const colors = new Map<string, PlainColorObject | null>();

/** `value` as a colour; null where it is none colorjs.io reads. */
function colorOf(value: string): PlainColorObject | null {
  const read = colors.get(value);
  if (read !== undefined) {
    return read;
  }
  let color: PlainColorObject | null = null;
  try {
    // One colour's text is one colour (an array is read only from an array).
    color = to(getColor(value) as PlainColorObject, OKLab);
  } catch {
    // Not a colour.
  }
  colors.set(value, color);
  return color;
}

/** A colour's lightness as `oklch()` and `oklab()` write it, the first of both. */
const OK_LIGHTNESS = /^okl(?:ch|ab)\((\d*\.?\d+)\s/u;
/** The functions a browser computes a colour as whose alpha is told by its text: one that writes none is opaque. */
const ALPHA_TOLD = /^(?:rgba?|okl(?:ch|ab))\(/u;
/** An alpha as written: the fourth of `rgba()`, or past a slash. */
const ALPHA = /^rgba\((?:[^,]+,){3}([^,)]+)\)$|\/([^/)]+)\)$/u;

/** A colour's alpha as its text tells it; NaN where it doesn't. */
const alphaIn = (text: string): number => {
  if (!ALPHA_TOLD.test(text)) {
    return Number.NaN;
  }
  const written = ALPHA.exec(text);
  return written ? Number(written[1] ?? written[2]) : 1;
};

/** Whether two colours' texts alone say they are two: their alpha, or their lightness (which their distance is never less than), further apart than one colour's two serialisations stand ({@link SAME}). A palette's every step is compared with the one shown, and reading each took 19 ms of a page's first pick in Chromium at 4x. */
const toldApart = (a: string, b: string): boolean =>
  Math.abs(alphaIn(a) - alphaIn(b)) > SAME ||
  Math.abs(
    Number(OK_LIGHTNESS.exec(a)?.[1]) - Number(OK_LIGHTNESS.exec(b)?.[1])
  ) > SAME;

/** Whether two colours are one: the same within their rounding, alpha with them. */
function sameColor(a: PlainColorObject, b: PlainColorObject): boolean {
  return (
    Math.abs((a.alpha ?? 1) - (b.alpha ?? 1)) <= SAME && deltaEOK(a, b) <= SAME
  );
}

/** `text` split at `by` (a space or a comma) where no parenthesis is open: `rgb(0 0 0 / 0.25) 0px 1px` is three. */
export function topLevel(text: string, by: " " | ","): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let at = 0; at < text.length; at += 1) {
    const c = text[at];
    if (c === "(") {
      depth += 1;
    } else if (c === ")") {
      depth -= 1;
    } else if (
      depth === 0 &&
      (by === " " ? c === " " || c === "\t" : c === by)
    ) {
      out.push(text.slice(from, at));
      from = at + 1;
    }
  }
  out.push(text.slice(from));
  return out.map((one) => one.trim()).filter(Boolean);
}

/** Whether two components of a value are one: lengths by their number within rounding, colours as colours, anything else as text. */
function sameComponent(a: string, b: string): boolean {
  if (a === b) {
    return true;
  }
  const la = a.match(LENGTH);
  const lb = b.match(LENGTH);
  if (la && lb) {
    const zero = Number(la[1]) === 0 && Number(lb[1]) === 0;
    return (
      zero ||
      (la[2]?.toLowerCase() === lb[2]?.toLowerCase() &&
        Math.abs(Number(la[1]) - Number(lb[1])) <= SAME_LENGTH)
    );
  }
  const ca = colorOf(a);
  const cb = colorOf(b);
  return ca !== null && cb !== null && sameColor(ca, cb);
}

/** One shadow layer read: its colour, its four lengths (blur and spread 0 where left out), and whether it is inset. */
interface Layer {
  color: PlainColorObject | null;
  inset: boolean;
  lengths: string[];
}

/** A shadow list's layers that paint: `none` has none, and a layer whose colour is fully transparent paints nothing (Tailwind composes its ring and inset layers so). */
function paintedLayers(value: string): Layer[] | null {
  if (value.trim().toLowerCase() === "none") {
    return [];
  }
  const layers: Layer[] = [];
  for (const text of topLevel(value, ",")) {
    const layer: Layer = { color: null, inset: false, lengths: [] };
    for (const part of topLevel(text, " ")) {
      if (part.toLowerCase() === INSET) {
        layer.inset = true;
      } else if (LENGTH.test(part)) {
        layer.lengths.push(part);
      } else {
        layer.color = colorOf(part);
        if (!layer.color) {
          return null;
        }
      }
    }
    while (layer.lengths.length < 4) {
      layer.lengths.push("0px");
    }
    if ((layer.color?.alpha ?? 1) > SAME) {
      layers.push(layer);
    }
  }
  return layers;
}

/** Whether two shadow lists paint the same layers in the same order. */
function sameShadows(a: string, b: string): boolean {
  const one = paintedLayers(a);
  const other = paintedLayers(b);
  return (
    one !== null &&
    other !== null &&
    one.length === other.length &&
    one.every((layer, at) => {
      const that = other[at] as Layer;
      return (
        layer.inset === that.inset &&
        layer.lengths.every((length, i) =>
          sameComponent(length, that.lengths[i] ?? "0px")
        ) &&
        (layer.color === null || that.color === null
          ? layer.color === that.color
          : sameColor(layer.color, that.color))
      );
    })
  );
}

/**
 * Whether `a` and `b`, computed values of `longhand`, are one value, read
 * as the property's value and not as text: a colour as a colour, a shadow
 * list by the layers it paints (Tailwind composes a written shadow with
 * transparent layers before it), and any other value component by
 * component, each length by its number and each colour as a colour.
 */
function sameValue(longhand: string, a: string, b: string): boolean {
  if (a === b) {
    return true;
  }
  if (COLOR_LONGHAND.test(longhand)) {
    if (toldApart(a, b)) {
      return false;
    }
    const one = colorOf(a);
    const other = colorOf(b);
    return one !== null && other !== null && sameColor(one, other);
  }
  if (SHADOW_LONGHAND.test(longhand)) {
    return sameShadows(a, b);
  }
  const one = topLevel(a, " ");
  const other = topLevel(b, " ");
  return (
    one.length === other.length &&
    one.every((part, at) => sameComponent(part, other[at] ?? ""))
  );
}

/** A gap as `el` uses it: `normal` is no gap between flex and grid items, and one em between the columns of a multi-column box. */
function usedGap(el: Element, longhand: string, value: string): string {
  if (value !== NORMAL) {
    return value;
  }
  const style = styleOf(el);
  const columns = style.columnCount !== "auto" || style.columnWidth !== "auto";
  return longhand === "column-gap" && columns ? style.fontSize : "0px";
}

/** Whether `a` and `b` are one value of `longhand` on `el` ({@link sameValue}), a gap compared as the element uses it. */
export const sameOn = (
  el: Element,
  longhand: string,
  a: string,
  b: string
): boolean =>
  GAP_LONGHAND.test(longhand)
    ? sameValue(longhand, usedGap(el, longhand, a), usedGap(el, longhand, b))
    : sameValue(longhand, a, b);
