/**
 * Whether two computed values of a longhand are one value. A colour is
 * compared as a colour, not as text: a page's pipeline may write it in
 * another space than the step's own (Next's Lightning CSS lowers Tailwind's
 * `oklch()` to `lab()`), and the browser keeps each in the space it was
 * written in. Read with colorjs.io's tree-shaken API (the house's colour
 * library), its spaces registered once.
 */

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

/** The largest OK Lab distance (and alpha difference) two serialisations of one colour stand apart by: their rounding. */
const SAME = 0.001;
const COLOR_LONGHAND = /(?:^|-)color$/u;

/** `value` as a colour; null where it is none colorjs.io reads. */
function colorOf(value: string): PlainColorObject | null {
  try {
    // One colour's text is one colour (an array is read only from an array).
    return getColor(value) as PlainColorObject;
  } catch {
    return null;
  }
}

/** Whether `a` and `b`, computed values of `longhand`, are one value: the same text, or for a colour the same colour. */
export function sameValue(longhand: string, a: string, b: string): boolean {
  if (a === b) {
    return true;
  }
  if (!COLOR_LONGHAND.test(longhand)) {
    return false;
  }
  const one = colorOf(a);
  const other = colorOf(b);
  return (
    one !== null &&
    other !== null &&
    Math.abs((one.alpha ?? 1) - (other.alpha ?? 1)) <= SAME &&
    deltaEOK(one, other) <= SAME
  );
}
