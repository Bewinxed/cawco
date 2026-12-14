/**
 * The names Tune's cascade read tracks (tune-cascade.ts), how a logical
 * name reaches a physical longhand in each flow, and the attributes and
 * properties the probe sheet is written with.
 *
 * A flow is an element's writing mode and direction, reduced to what the
 * logical properties need: the physical side the inline axis starts on and
 * the side the block axis starts on. Six flows cover every writing mode and
 * direction; each is a two-letter token (`lt`: inline starts left, block
 * starts top, horizontal-tb ltr). The token is a marking attribute's value,
 * so a probe rule for a logical declaration can require it.
 */

/** The 28 physical longhands Tune reads (core stage-tune `TUNE_FIELDS` through `longhandOf`). */
export const LONGHANDS = [
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "row-gap",
  "column-gap",
  "border-top-left-radius",
  "border-top-right-radius",
  "border-bottom-right-radius",
  "border-bottom-left-radius",
  "font-size",
  "color",
  "background-color",
  "border-top-width",
  "border-right-width",
  "border-bottom-width",
  "border-left-width",
  "border-top-color",
  "border-right-color",
  "border-bottom-color",
  "border-left-color",
  "outline-width",
  "outline-color",
  "box-shadow",
] as const;
export type Longhand = (typeof LONGHANDS)[number];

const LONGHAND_SET: ReadonlySet<string> = new Set(LONGHANDS);
export const isLonghand = (name: string): name is Longhand =>
  LONGHAND_SET.has(name);

/** Of the 28, the ones that inherit. */
const INHERITED: ReadonlySet<string> = new Set(["color", "font-size"]);
export const inheritsLonghand = (name: string): boolean => INHERITED.has(name);

/** Of the 28, the ones whose initial value is `currentcolor`: nothing setting them, each element computes its own `color`. */
export const CURRENTCOLOR_INITIAL: ReadonlySet<string> = new Set([
  "border-top-color",
  "border-right-color",
  "border-bottom-color",
  "border-left-color",
  "outline-color",
]);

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

/** The six flows: inline-start side then block-start side. */
export const FLOWS = ["lt", "rt", "tr", "br", "tl", "bl"] as const;
export type Flow = (typeof FLOWS)[number];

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

const BOX = /^(padding|margin)-((?:inline|block)-(?:start|end))$/u;
const BORDER = /^border-((?:inline|block)-(?:start|end))-(width|color)$/u;
const CORNER = /^border-(start|end)-(start|end)-radius$/u;

/**
 * The physical longhand a logical longhand is in `flow`, or null when
 * `name` is not a logical longhand of a tracked one: padding, margin,
 * border width, border colour and radius.
 */
export function physicalOf(name: string, flow: Flow): Longhand | null {
  const sides = sidesOf(flow);
  const box = BOX.exec(name);
  if (box) {
    return `${box[1]}-${sides[box[2] ?? ""]}` as Longhand;
  }
  const border = BORDER.exec(name);
  if (border) {
    return `border-${sides[border[1] ?? ""]}-${border[2]}` as Longhand;
  }
  const corner = CORNER.exec(name);
  if (corner) {
    const block = sides[`block-${corner[1]}`] ?? "top";
    const inline = sides[`inline-${corner[2]}`] ?? "left";
    const vertical = block === "top" || block === "bottom" ? block : inline;
    const horizontal = block === "left" || block === "right" ? block : inline;
    return `border-${vertical}-${horizontal}-radius` as Longhand;
  }
  return null;
}

/** Whether `name` is a logical longhand that reaches a tracked longhand in some flow. */
export const isLogical = (name: string): boolean =>
  BOX.test(name) || BORDER.test(name) || CORNER.test(name);

const LOGICAL_LONGHANDS: readonly string[] = [
  ...["padding", "margin"].flatMap((p) =>
    ["inline-start", "inline-end", "block-start", "block-end"].map(
      (s) => `${p}-${s}`
    )
  ),
  ...["width", "color"].flatMap((w) =>
    ["inline-start", "inline-end", "block-start", "block-end"].map(
      (s) => `border-${s}-${w}`
    )
  ),
  ...["start", "end"].flatMap((b) =>
    ["start", "end"].map((i) => `border-${b}-${i}-radius`)
  ),
];

const logicalKept = new Map<string, readonly string[]>();
/** The logical longhands that are `longhand` in `flow` (the names that reach it there). */
export function logicalNamesOf(
  longhand: string,
  flow: Flow
): readonly string[] {
  const key = `${flow}\u0000${longhand}`;
  let names = logicalKept.get(key);
  if (!names) {
    names = LOGICAL_LONGHANDS.filter(
      (one) => physicalOf(one, flow) === longhand
    );
    logicalKept.set(key, names);
  }
  return names;
}

/**
 * The shorthands each longhand stands in, widest first: the CSSOM lists a
 * block's longhands only, and the name a declaration was written under is
 * the widest that serializes from the block. Logical longhands list only
 * the shorthands that really set them (`padding` sets physical sides only).
 */
const SHORTHANDS: Record<string, string[]> = {
  "padding-top": ["padding"],
  "padding-bottom": ["padding"],
  "padding-left": ["padding"],
  "padding-right": ["padding"],
  "padding-block-start": ["padding-block"],
  "padding-block-end": ["padding-block"],
  "padding-inline-start": ["padding-inline"],
  "padding-inline-end": ["padding-inline"],
  "margin-top": ["margin"],
  "margin-bottom": ["margin"],
  "margin-left": ["margin"],
  "margin-right": ["margin"],
  "margin-block-start": ["margin-block"],
  "margin-block-end": ["margin-block"],
  "margin-inline-start": ["margin-inline"],
  "margin-inline-end": ["margin-inline"],
  "row-gap": ["gap"],
  "column-gap": ["gap"],
  "border-top-left-radius": ["border-radius"],
  "border-top-right-radius": ["border-radius"],
  "border-bottom-right-radius": ["border-radius"],
  "border-bottom-left-radius": ["border-radius"],
  "font-size": ["font"],
  "background-color": ["background"],
  "border-top-width": ["border", "border-width", "border-top"],
  "border-right-width": ["border", "border-width", "border-right"],
  "border-bottom-width": ["border", "border-width", "border-bottom"],
  "border-left-width": ["border", "border-width", "border-left"],
  "border-top-color": ["border", "border-color", "border-top"],
  "border-right-color": ["border", "border-color", "border-right"],
  "border-bottom-color": ["border", "border-color", "border-bottom"],
  "border-left-color": ["border", "border-color", "border-left"],
  "border-inline-start-width": [
    "border-inline",
    "border-inline-width",
    "border-inline-start",
  ],
  "border-inline-end-width": [
    "border-inline",
    "border-inline-width",
    "border-inline-end",
  ],
  "border-block-start-width": [
    "border-block",
    "border-block-width",
    "border-block-start",
  ],
  "border-block-end-width": [
    "border-block",
    "border-block-width",
    "border-block-end",
  ],
  "border-inline-start-color": [
    "border-inline",
    "border-inline-color",
    "border-inline-start",
  ],
  "border-inline-end-color": [
    "border-inline",
    "border-inline-color",
    "border-inline-end",
  ],
  "border-block-start-color": [
    "border-block",
    "border-block-color",
    "border-block-start",
  ],
  "border-block-end-color": [
    "border-block",
    "border-block-color",
    "border-block-end",
  ],
  "outline-width": ["outline"],
  "outline-color": ["outline"],
};

/** The shorthands a longhand stands in, widest first. */
export const shorthandsOf = (longhand: string): readonly string[] =>
  SHORTHANDS[longhand] ?? [];

/** The name a longhand of a block was written under: the widest shorthand of it the block serializes. */
export const writtenName = (
  style: CSSStyleDeclaration,
  longhand: string
): string =>
  shorthandsOf(longhand).find((one) => style.getPropertyValue(one) !== "") ??
  longhand;

/** A value that is exactly one `var()`: its custom property's name. */
const VAR_ONLY = /^var\(\s*(--[^\s,()]+)\s*(?:,[\s\S]*)?\)$/u;
export const varOf = (text: string): string | null =>
  text.trim().match(VAR_ONLY)?.[1] ?? null;

/** A probe property's name: one per physical longhand and one per tracked custom property; never two for one name. */
export const probeOf = (name: string): string =>
  name.startsWith("--") ? `--cawco-pv-${name.slice(2)}` : `--cawco-p-${name}`;

/*
 * The attributes. None is `data-cawco-tune`, the drawings' glide marker's
 * family (tune.ts): a probe rule never tests an attribute Tune sets for
 * anything else.
 *
 * A probe rule is filed under one key of its subject, the way the engines
 * file a rule for matching (an id, else a class, else a tag, else none),
 * and tests the marking attribute of that key alone. A pick sets, on each
 * element of its chain, the attribute of each key the element carries that
 * some probe rule is filed under. An attribute change makes Gecko test
 * every selector that names the attribute (K2: the cost grew with the 9,736
 * probe selectors that tested one attribute); a key's attribute is named by
 * the rules filed under that key alone, so a pick's marking costs what the
 * element's own rules cost, however large the sheet.
 */

/** The attribute `<html>` and `<body>` carry while the probe sheet stands, their flow token its value: every probe rule tests it beside its key's. */
export const ROOT_MARK = "data-cawco-root";
/** The key of a probe rule whose subject has no id, class or tag of its own. */
export const ANY_KEY = "";
const MARK_PREFIX = "data-cawco-p";

/** A prime past 2³⁰: a key's hash stays an exact integer under it. */
const HASH_PRIME = 2_147_483_629;

/** A key as an attribute name's tail: a polynomial hash of its characters, in base 36. Two keys of one hash only mark more than needed, never less. */
const hashOf = (text: string): string => {
  let hash = 7;
  for (let at = 0; at < text.length; at += 1) {
    hash = (hash * 131 + text.charCodeAt(at)) % HASH_PRIME;
  }
  return hash.toString(36);
};

/** The marking attribute of a key (`c:row`, `t:a`, `i:main`, or {@link ANY_KEY}). */
export const markOf = (key: string): string =>
  key === ANY_KEY ? MARK_PREFIX : `${MARK_PREFIX}-${hashOf(key)}`;

/** A class's key; a tag's; an id's. */
export const classKey = (name: string): string => `c:${name}`;
export const tagKey = (name: string): string => `t:${name.toLowerCase()}`;
export const idKey = (name: string): string => `i:${name}`;

/** The attribute that leaves probe rule `n` out of a read (the runner-up, 3.2 d): one per rule, so setting it makes no engine test any other rule. */
export const offOf = (n: number): string => `data-cawco-o${n}`;

/** The attribute that makes the slot (3.2 a.10) stand on an element: `n` its normal rule, `i` its important one. */
export const TRIAL = "data-cawco-trial";
