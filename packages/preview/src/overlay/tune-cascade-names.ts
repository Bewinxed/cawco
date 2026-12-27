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

/** What `style` shows for longhand `name`: as it computes, but the width of an outline whose style draws none is 0, as a border's computes there. The browsers give it its width all the same (`medium`, 3px, where nothing sets it), so one of 3px showed as set already. */
export const shownOf = (style: CSSStyleDeclaration, name: string): string =>
  name === "outline-width" && style.getPropertyValue("outline-style") === "none"
    ? "0px"
    : style.getPropertyValue(name);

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

/** How many copies of this reader a window's scripts have brought, in the global registry, where each counts itself in. */
const COPIES = Symbol.for("cawco.tune.copies");
const counted = window as Window & { [COPIES]?: number };
const copiesBefore = counted[COPIES] ?? 0;
counted[COPIES] = copiesBefore + 1;
/**
 * What tells this copy's names from another's in one window: nothing for the
 * first, which is the overlay's wherever the page has one, as its script runs
 * before any other; `1-` for the next, the stage's own page's (agent
 * stage-host canvas paints.ts). Each has its probes, marks and stand-ins to
 * itself: Tune's marks stand on an element from one task to another, and the
 * guides read that element between them.
 */
const COPY = copiesBefore === 0 ? "" : `${copiesBefore}-`;

/**
 * The custom-property probes registered for every document as the overlay
 * boots ({@link registerProbes}): a slot each tracked custom property is
 * given for the overlay's life. Twice the dashboard's 240 tracked names.
 * Firefox's cost grows with each registration: 1,024 took 13 to 15 ms at
 * load, 512 take 3.5 to 4.1 ms, 284 take 1.9 ms (Nightly 164).
 */
export const POOL = 512;

/** Each tracked custom property's slot, in the order builds first tracked them; kept for the overlay's life, so a probe's name never changes under a standing sheet. */
const slots = new Map<string, number>();

/** How many slots builds have given out: past {@link POOL}, a window registers more at its next install. */
export const slotsTaken = (): number => slots.size;

const slotName = (slot: number): string => `--cawco-${COPY}v${slot}`;

/** A longhand's probe property. */
const longhandProbe = (name: string): string => `--cawco-${COPY}p-${name}`;

/** A probe property's name: one per physical longhand, and a slot per tracked custom property; never two for one name. */
export function probeOf(name: string): string {
  if (!name.startsWith("--")) {
    return longhandProbe(name);
  }
  let slot = slots.get(name);
  if (slot === undefined) {
    slot = slots.size;
    slots.set(name, slot);
  }
  return slotName(slot);
}

/** What a window carries once this copy's probes are registered: how many slots it holds. A symbol of the global registry, so every realm's overlay reads one name. */
const REGISTERED = Symbol.for(`cawco.tune.probes${COPY}`);
type Registering = Window & typeof globalThis & { [REGISTERED]?: number };

/** How many pool slots `view` has registered; -1 where nothing of Tune's is (a frame the proxy did not serve, a `srcdoc`). */
export const registeredIn = (view: Window): number =>
  (view as Registering)[REGISTERED] ?? -1;

/**
 * Registers in `view` the 28 longhands' probes and the slots up to `upTo`
 * that it lacks, each `syntax: "*"` and `inherits: false`: never
 * interpolated, so no transition starts on one, and a probe never reaches a
 * child, so marking an element restyles that element alone. Every engine
 * restyles the whole document on a registration (Chromium
 * `PropertyRegistryChanged`, Gecko `invalidate_fully`, WebKit
 * `didChangeStyleSheetEnvironment`), so the overlay's entry calls it before
 * the page is first styled, and nothing else does but where a window holds
 * fewer than a build needs. Script registrations outlast every sheet
 * change, a page's own `adoptedStyleSheets` assignment included. How many
 * it registered.
 */
export function registerProbes(view: Window, upTo: number = POOL): number {
  const win = view as Registering;
  const had = registeredIn(view);
  let made = 0;
  const register = (name: string) => {
    try {
      win.CSS.registerProperty({ name, syntax: "*", inherits: false });
      made += 1;
    } catch {
      // Registered already: the overlay loaded again into one window.
    }
  };
  if (had < 0) {
    for (const one of LONGHANDS) {
      register(longhandProbe(one));
    }
  }
  const from = Math.max(had, 0);
  for (let slot = from; slot < upTo; slot += 1) {
    register(slotName(slot));
  }
  win[REGISTERED] = Math.max(from, upTo);
  return made;
}

/*
 * The attributes. None is `data-cawco-tune`, the drawings' glide marker's
 * family (tune.ts): a probe rule never tests an attribute Tune sets for
 * anything else.
 *
 * A probe rule is filed under one key of its subject, the way the engines
 * file a rule for matching (an id, else a class, else a tag, else none),
 * and tests the marking attribute of that key alone, at its top level: the
 * page's selector stands inside `:is(S, :not(*))`, which no engine looks
 * into for a key, so every engine files the rule under the mark (Firefox
 * from 164 keys an added rule by an attribute too), and an element that
 * carries no mark meets none of the probe rules. A pick sets, on each
 * element of its chain, the attribute of each key the element carries that
 * some probe rule is filed under.
 *
 * Each build of a root's probe sheet names its marks by its generation: a
 * rule of an older build, which WebKit keeps adopted until the page changes
 * a sheet itself, is filed under marks no element carries again.
 */

/** The key of a probe rule whose subject has no id, class or tag of its own. */
export const ANY_KEY = "";
const MARK_PREFIX = `data-cawco-${COPY}p`;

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

/** The marking attribute of a key (`c:row`, `t:a`, `i:main`, or {@link ANY_KEY}) in build generation `generation`. */
export const markOf = (key: string, generation: number): string =>
  key === ANY_KEY
    ? `${MARK_PREFIX}${generation}`
    : `${MARK_PREFIX}${generation}-${hashOf(key)}`;

/** The attribute `<html>`'s and `<body>`'s stand-ins carry in build generation `generation`, their element's flow (and in WebKit its conditions) its value. */
export const standOf = (generation: number): string =>
  `data-cawco-${COPY}s${generation}`;

/** The tags of `<html>`'s and `<body>`'s stand-ins, which Tune appends to `<html>` after `<body>`: their probes are read for those two, which are never marked. */
export const ROOT_STAND = "cawco-root-probe";
export const BODY_STAND = "cawco-body-probe";

/** A class's key; a tag's; an id's. */
export const classKey = (name: string): string => `c:${name}`;
export const tagKey = (name: string): string => `t:${name.toLowerCase()}`;
export const idKey = (name: string): string => `i:${name}`;

/** The attribute that leaves probe rule `n` out of a read (the runner-up, 3.2 d): one per rule, so setting it makes no engine test any other rule. */
export const offOf = (n: number): string => `data-cawco-${COPY}o${n}`;

/** The attribute that makes the slot (3.2 a.10) stand on an element: `n` its normal rule, `i` its important one. */
export const TRIAL = `data-cawco-${COPY}trial`;

/** The attribute that eases a drawing in on an element for a moment (tune.ts `glide`): its rule sets a transition alone. */
export const GLIDE = "data-cawco-tune-glide";

/** The reader's attributes on the page's elements, any copy's: a mark, a stand-in's value, a rule left out, the slot's trial, each setting probe properties alone, which no page rule reads; and Tune's glide, a transition alone. */
const MOVES_NOTHING =
  /^data-cawco-(?:(?:\d+-)?(?:p\d|s\d|o\d|trial$)|tune-glide$)/u;

/** Whether writing attribute `name` on an element is Tune's, and moves nothing the page draws ({@link MOVES_NOTHING}). */
export const movesNothing = (name: string | null): boolean =>
  name !== null && MOVES_NOTHING.test(name);
