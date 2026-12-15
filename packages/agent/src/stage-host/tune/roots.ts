/**
 * Tailwind's utility roots by the sides they write (`px` writes padding
 * across): what a class for a side set is named, read by the trace and by
 * the keep that joins two sides' classes into one.
 */

import {
  TUNE_SIDES,
  type TuneProperty,
  type TuneSide,
} from "@cawco/core/stage-tune";

/**
 * The utility roots Tailwind names a side set by, for each property with
 * sides: the root for a set of sides (by the sides joined, in the order
 * TUNE_SIDES writes them).
 */
export const ROOTS: Partial<Record<TuneProperty, Record<string, string>>> = {
  padding: {
    "top,right,bottom,left": "p",
    "right,left": "px",
    "top,bottom": "py",
    top: "pt",
    right: "pr",
    bottom: "pb",
    left: "pl",
  },
  margin: {
    "top,right,bottom,left": "m",
    "right,left": "mx",
    "top,bottom": "my",
    top: "mt",
    right: "mr",
    bottom: "mb",
    left: "ml",
  },
  gap: { "row,column": "gap", column: "gap-x", row: "gap-y" },
  radius: {
    "top-left,top-right,bottom-right,bottom-left": "rounded",
    "top-left,top-right": "rounded-t",
    "bottom-right,bottom-left": "rounded-b",
    "top-left,bottom-left": "rounded-l",
    "top-right,bottom-right": "rounded-r",
    "top-left": "rounded-tl",
    "top-right": "rounded-tr",
    "bottom-right": "rounded-br",
    "bottom-left": "rounded-bl",
  },
  "background-color": { all: "bg" },
  "border-width": {
    "top,right,bottom,left": "border",
    "right,left": "border-x",
    "top,bottom": "border-y",
    top: "border-t",
    right: "border-r",
    bottom: "border-b",
    left: "border-l",
  },
  "border-color": {
    "top,right,bottom,left": "border",
    "right,left": "border-x",
    "top,bottom": "border-y",
    top: "border-t",
    right: "border-r",
    bottom: "border-b",
    left: "border-l",
  },
  "outline-width": { all: "outline" },
  "outline-color": { all: "outline" },
  "box-shadow": { all: "shadow" },
};

/** The utility root that writes exactly `sides` of `property` (`px` for padding across); a type size and a colour are `text`. */
export function utilityRoot(
  property: TuneProperty,
  sides: TuneSide[]
): string | null {
  const roots = ROOTS[property];
  if (!roots) {
    return "text";
  }
  const order = TUNE_SIDES[property] as readonly TuneSide[];
  const key = order.filter((side) => sides.includes(side)).join(",");
  return Object.hasOwn(roots, key) ? (roots[key] ?? null) : null;
}
