/**
 * Which way an element's text and lines run, and the physical side each
 * logical name is there (`padding-inline-start` is the right side where
 * text runs right to left). The page reads an element's flow and the stage
 * host reads its project's code by the same map, so a side means one thing
 * to both (Tune's traces and writes).
 *
 * A flow is an element's writing mode and direction, reduced to what the
 * logical properties need: the physical side the inline axis starts on and
 * the side the block axis starts on. Six flows cover every writing mode and
 * direction; each is a two-letter token (`lt`: inline starts left, block
 * starts top, horizontal-tb ltr).
 */

/** The six flows: inline-start side then block-start side. */
export const FLOWS = ["lt", "rt", "tr", "br", "tl", "bl"] as const;
export type Flow = (typeof FLOWS)[number];

/** The two ways text runs across: what a class or a declaration means whichever way an element's text runs is what it means in both. */
export const DIRECTIONS = ["lt", "rt"] as const satisfies readonly Flow[];

type Side = "top" | "right" | "bottom" | "left";
const OPPOSITE: Record<Side, Side> = {
  top: "bottom",
  bottom: "top",
  left: "right",
  right: "left",
};
const LETTER: Record<Side, string> = {
  top: "t",
  right: "r",
  bottom: "b",
  left: "l",
};
const SIDE_OF: Record<string, Side> = {
  t: "top",
  r: "right",
  b: "bottom",
  l: "left",
};

/** An element's flow from its computed writing mode and direction. */
export function flowOf(writingMode: string, direction: string): Flow {
  const rtl = direction === "rtl";
  let inline: Side;
  let block: Side;
  switch (writingMode) {
    case "vertical-rl":
    case "sideways-rl":
    case "tb-rl":
    case "tb":
      inline = rtl ? "bottom" : "top";
      block = "right";
      break;
    case "vertical-lr":
      inline = rtl ? "bottom" : "top";
      block = "left";
      break;
    case "sideways-lr":
      inline = rtl ? "top" : "bottom";
      block = "left";
      break;
    default:
      inline = rtl ? "right" : "left";
      block = "top";
  }
  return `${LETTER[inline]}${LETTER[block]}` as Flow;
}

/** The physical side of each logical one in `flow`: `inline-start`, `inline-end`, `block-start`, `block-end`. */
const sidesOf = (flow: Flow): Record<string, Side> => {
  const inlineStart = SIDE_OF[flow[0] ?? "l"] ?? "left";
  const blockStart = SIDE_OF[flow[1] ?? "t"] ?? "top";
  return {
    "inline-start": inlineStart,
    "inline-end": OPPOSITE[inlineStart],
    "block-start": blockStart,
    "block-end": OPPOSITE[blockStart],
  };
};

const LOGICAL_SIDE = /-((?:inline|block)-(?:start|end))(?=-|$)/u;
const LOGICAL_CORNER = /^border-(start|end)-(start|end)-radius$/u;

/** The physical longhand a logical longhand is in `flow` (`border-inline-start-width`, `border-start-end-radius`); null when `name` is no logical longhand. */
export function physicalIn(name: string, flow: Flow): string | null {
  const sides = sidesOf(flow);
  const corner = LOGICAL_CORNER.exec(name);
  if (corner) {
    const block = sides[`block-${corner[1]}`] ?? "top";
    const inline = sides[`inline-${corner[2]}`] ?? "left";
    const vertical = block === "top" || block === "bottom" ? block : inline;
    const horizontal = block === "left" || block === "right" ? block : inline;
    return `border-${vertical}-${horizontal}-radius`;
  }
  const side = LOGICAL_SIDE.exec(name);
  if (!side) {
    return null;
  }
  const to = sides[side[1] ?? ""] ?? "";
  return name.startsWith("inset-") ? to : name.replace(LOGICAL_SIDE, `-${to}`);
}

const LOGICAL_NAME = /-(?:inline|block)(?:-|$)|^border-(?:start|end)-/u;

/** Whether a declaration's name says its sides by the text's direction (`padding-inline`, `border-start-end-radius`): each element reads them in its own. */
export const isLogicalName = (name: string): boolean =>
  !name.startsWith("--") && LOGICAL_NAME.test(name);
