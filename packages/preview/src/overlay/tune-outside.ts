/**
 * Where a value is computed as an element would compute it, with no node
 * put in the element. A node appended to it changes which of its children
 * is last, so a page with one `:last-child` or `:has()` rule restyles the
 * whole child before it, on the append and again on the removal: 45 to
 * 90 ms in WebKit for a rail's 1,400 elements, paid by every append. So
 * measure nodes stand in a closed shadow root of Tune's own (tune-cascade.ts
 * `outside`), which no page rule reaches and whose changes restyle nothing
 * else, in a box that has what the element hands its values: its custom
 * properties, its font, its colour, its zoom, and the size containers round
 * it. The root's host is out of sight and contained for good, so the box
 * itself is a plain block: positioned, clipped or contained, it would have
 * a render layer of its own, and WebKit walks every layer of the page each
 * time one comes, changes or goes (7 ms with 400 rows more in the rail).
 */

import { isA, styleOf, viewOf } from "@cawco/core/realm";
import { flatParent } from "./tune-cascade-read";
import { computedTogether, type Tried } from "./tune-inline";

/** A box's and a measure node's own style: a plain block, never moving between values. */
export const MEASURE_STYLE =
  "display:block!important;transition:none!important;animation:none!important";

/**
 * What a measure node holds whatever it is given to declare: a plain block
 * in its flow with no render layer of its own ({@link MEASURE_STYLE}, and
 * the rest of what gives a box one in WebKit), never moving between values.
 * A source's declarations may carry any of them (a class's `::before` its
 * `position: absolute`, an `opacity-50`), and a node with a layer of its
 * own has WebKit walk every layer of the page: 8 to 10 ms for one node with
 * the dashboard's 400 rows more. No longhand Tune measures computes
 * otherwise for them in the box's room.
 */
const HELD: readonly (readonly [string, string])[] = [
  ["display", "block"],
  ["position", "static"],
  ["z-index", "auto"],
  ["opacity", "1"],
  ["transform", "none"],
  ["translate", "none"],
  ["rotate", "none"],
  ["scale", "none"],
  ["perspective", "none"],
  ["backface-visibility", "visible"],
  ["filter", "none"],
  ["backdrop-filter", "none"],
  ["clip-path", "none"],
  ["mask", "none"],
  ["mix-blend-mode", "normal"],
  ["isolation", "auto"],
  ["will-change", "auto"],
  ["overflow", "visible"],
  ["columns", "auto"],
  ["contain", "none"],
  ["transition", "none"],
  ["animation", "none"],
];

/** Declares each of `declarations` on measure node `node`, what it holds ({@link HELD}) kept: `setProperty` would otherwise put a declaration of one in place of the important one. */
export function declareOn(
  node: HTMLElement,
  declarations: Iterable<readonly [string, string]>
): void {
  for (const [name, value] of declarations) {
    node.style.setProperty(name, value);
  }
  for (const [name, value] of HELD) {
    node.style.setProperty(name, value, "important");
  }
}

/** What an element hands a value besides its custom properties: what `em`, `ex`, `ch` and `lh` are of, what `currentcolor` and `light-dark()` give, and which side a logical name is. */
const HANDED = [
  "color",
  "color-scheme",
  "direction",
  "font-family",
  "font-feature-settings",
  "font-optical-sizing",
  "font-size",
  "font-size-adjust",
  "font-stretch",
  "font-style",
  "font-variation-settings",
  "font-weight",
  "line-height",
  "text-orientation",
  "writing-mode",
] as const;

/** A custom property a value reads, and whether the value says what stands for one not set. */
const READ = /var\(\s*(--[\w-]+)\s*(,?)/gu;
/** A length of a size container's (`2cqi`). */
const OF_CONTAINER = /\dcq(?:[whib]|min|max)\b/iu;
/** A `container-type` whose inline size is queried, and one whose block size is too. */
const SIZED = /size/u;
const SIZED_BOTH = /(?:^|\s)size/u;

/**
 * The custom properties `values` read, as `style` has them. The browser
 * says "" of one set to nothing (Tailwind's `--tw-ring-inset`) as of one
 * not set: it is taken as not set where a value says what stands for it
 * then, else as nothing.
 */
function customsIn(
  style: CSSStyleDeclaration,
  values: readonly string[]
): Map<string, string> {
  const spared = new Map<string, boolean>();
  for (const value of values) {
    for (const [, name = "", spare] of value.matchAll(READ)) {
      spared.set(name, Boolean(spare) || spared.get(name) === true);
    }
  }
  return new Map(
    [...spared].map(([name, spare]) => [
      name,
      style.getPropertyValue(name) || (spare ? "initial" : " "),
    ])
  );
}

/** An element's own box inside its padding, px. */
function contentBox(el: Element): { block: number; inline: number } {
  const style = styleOf(el);
  const px = (name: string) =>
    Number.parseFloat(style.getPropertyValue(name)) || 0;
  return {
    block: el.clientHeight - px("padding-top") - px("padding-bottom"),
    inline: el.clientWidth - px("padding-left") - px("padding-right"),
  };
}

/** The box as a size container as large as those round `el`: the nearest, and for heights the nearest that has one. */
function contain(box: HTMLElement, el: Element): void {
  const round: Element[] = [];
  for (let at = flatParent(el); at; at = flatParent(at)) {
    round.push(at);
  }
  const typed = (types: RegExp) =>
    round.find((at) => types.test(styleOf(at).containerType));
  const wide = typed(SIZED);
  const tall = typed(SIZED_BOTH);
  if (wide) {
    box.style.setProperty("width", `${contentBox(wide).inline}px`, "important");
    if (tall) {
      const { block } = contentBox(tall);
      box.style.setProperty("height", `${block}px`, "important");
    }
    box.style.setProperty("container-type", tall ? "size" : "inline-size");
  }
}

/** The zoom `el` is drawn at: its own and each one's it stands in. */
function drawnAt(el: Element): number {
  let zoom = 1;
  for (let at: Element | null = el; at; at = flatParent(at)) {
    zoom *= Number.parseFloat(styleOf(at).getPropertyValue("zoom")) || 1;
  }
  return zoom;
}

/** The zoom a box standing in `outside` takes to be drawn as `el` is: the overlay undoes the document's root's (top-layer.ts), so `outside` may stand at another than the page. */
function zoomOf(el: Element, outside: ShadowRoot): number {
  const zoom = drawnAt(el) / drawnAt(outside.host);
  // What undoing a zoom leaves of its rounding is none.
  return Math.abs(zoom - 1) < 0.001 ? 1 : zoom;
}

/** A hidden box standing in `outside` in which `values` compute as they do on `el`, but for what it is `handed` in place of the element's own now (its colour at rest, tune-rest.ts): the measure nodes are appended to it, and it is removed once they are read. */
export function boxLike(
  el: Element,
  outside: ShadowRoot,
  values: readonly string[],
  {
    handed,
    tag = "cawco-tune-measure",
  }: { handed?: ReadonlyMap<string, string>; tag?: string } = {}
): HTMLElement {
  const box = el.ownerDocument.createElement(tag);
  box.style.cssText = MEASURE_STYLE;
  const style = styleOf(el);
  for (const name of HANDED) {
    box.style.setProperty(name, style.getPropertyValue(name), "important");
  }
  const customs = customsIn(style, values);
  for (const [name, value] of customs) {
    box.style.setProperty(name, value);
  }
  for (const [name, value] of handed ?? []) {
    box.style.setProperty(name, value, "important");
  }
  const zoom = zoomOf(el, outside);
  if (zoom !== 1) {
    box.style.setProperty("zoom", String(zoom));
  }
  if ([...values, ...customs.values()].some((one) => OF_CONTAINER.test(one))) {
    contain(box, el);
  }
  outside.append(box);
  return box;
}

/**
 * A measure node in `box`: it carries each custom property the box is
 * given, since one registered as not inheriting (Tailwind's
 * `--tw-ring-shadow`, `--tw-shadow`) reads its initial value on a child, and
 * a shadow composed of them would compute as none.
 */
export function measureNodeIn(box: HTMLElement): HTMLElement {
  const node = box.ownerDocument.createElement("cawco-tune-measure");
  node.style.cssText = MEASURE_STYLE;
  for (const name of box.style) {
    if (name.startsWith("--")) {
      node.style.setProperty(
        name,
        box.style.getPropertyValue(name),
        box.style.getPropertyPriority(name)
      );
    }
  }
  box.append(node);
  return node;
}

/** Each outside root's sheet of the container queries asked of it ({@link containerHolds}), with the key each one's rule tests. */
const queried = new WeakMap<
  ShadowRoot,
  { keys: Map<string, number>; sheet: CSSStyleSheet }
>();

/** The key query `query`'s rule in `outside`'s sheet tests, its rule added the first time it is asked; null for one the browser can't read. */
function queryKey(outside: ShadowRoot, query: string): number | null {
  let asked = queried.get(outside);
  if (!asked) {
    asked = { keys: new Map(), sheet: new (viewOf(outside).CSSStyleSheet)() };
    outside.adoptedStyleSheets = [...outside.adoptedStyleSheets, asked.sheet];
    queried.set(outside, asked);
  }
  const had = asked.keys.get(query);
  if (had !== undefined) {
    return had;
  }
  const key = asked.keys.size;
  try {
    asked.sheet.insertRule(
      `@container ${query} { cawco-tune-holds[data-k="${key}"] { --cawco-holds: 1; } }`,
      asked.sheet.cssRules.length
    );
  } catch {
    return null;
  }
  asked.keys.set(query, key);
  return key;
}

/**
 * Whether container query `query` (an `@container`'s prelude) holds for
 * `el` as the page has it: the query containers it may ask stood up in
 * `outside`, one in another as they stand, and the browser asked of a node
 * inside them. Each box takes its element's container name and type, its
 * custom properties (a style query reads them), and a size container's
 * writing mode and content size. They are the element's parent, which a
 * style query with no name asks (every element is a style container), and
 * each element further out that is a container by its type or its name.
 */
export function containerHolds(
  el: Element,
  outside: ShadowRoot,
  query: string
): boolean {
  const key = queryKey(outside, query);
  if (key === null) {
    return false;
  }
  // Innermost first: each box is put round the one before.
  const parent = flatParent(el);
  const round: Element[] = [];
  for (let at = parent; at; at = flatParent(at)) {
    const style = styleOf(at);
    if (
      at === parent ||
      style.containerType !== "normal" ||
      style.containerName !== "none"
    ) {
      round.push(at);
    }
  }
  const doc = el.ownerDocument;
  const test = doc.createElement("cawco-tune-holds");
  test.dataset.k = String(key);
  let top: Element = test;
  for (const at of round) {
    top = containerLike(at, top);
  }
  outside.append(top);
  try {
    return styleOf(test).getPropertyValue("--cawco-holds").trim() === "1";
  } finally {
    top.remove();
  }
}

/** A box that answers a container query as `at` does, round `inner`: its container name and type, its custom properties, and for a size container its writing mode and content size. */
function containerLike(at: Element, inner: Element): Element {
  const style = styleOf(at);
  const box = at.ownerDocument.createElement("cawco-tune-measure");
  box.style.cssText = `${MEASURE_STYLE};position:static!important;padding:0;border:0;container-type:${style.containerType};container-name:${style.containerName}`;
  if (style.containerType !== "normal") {
    const { block, inline } = contentBox(at);
    box.style.setProperty("width", `${inline}px`);
    box.style.setProperty("height", `${block}px`);
    box.style.setProperty("writing-mode", style.writingMode);
    box.style.setProperty("direction", style.direction);
  }
  for (const name of style) {
    if (name.startsWith("--")) {
      box.style.setProperty(name, style.getPropertyValue(name));
    }
  }
  box.append(inner);
  return box;
}

/** Tags whose node, made, loads or runs something: a frame's document, a plugin. */
const LOADS = new Set(["embed", "frame", "iframe", "object", "portal"]);
/** The attributes the browser's own sheet reads of an element whose inherited values it sets (`a:link`, `input[type]`). */
const SHEET_READS = ["href", "type"] as const;

/**
 * Whether the browser's own sheet gives `el` a value of the inheriting
 * `longhand` other than its parent's (`small { font-size: smaller }`,
 * `button { color: buttontext }`): a node of its tag, with the attributes
 * that sheet reads, in a box like its parent computes another. No page rule
 * reaches the box. A custom element's tag the sheet never styles, and one
 * whose node would load something is said to, so its own is computed.
 */
export function sheetSets(
  el: Element,
  outside: ShadowRoot,
  longhand: string
): boolean {
  const parent = flatParent(el);
  if (el.localName.includes("-")) {
    return false;
  }
  if (!parent || LOADS.has(el.localName)) {
    return true;
  }
  const box = boxLike(parent, outside, []);
  const node = el.ownerDocument.createElementNS(el.namespaceURI, el.localName);
  for (const name of SHEET_READS) {
    const value = el.getAttribute(name);
    if (value !== null) {
      node.setAttribute(name, value);
    }
  }
  box.append(node);
  try {
    return (
      styleOf(node).getPropertyValue(longhand) !==
      styleOf(box).getPropertyValue(longhand)
    );
  } finally {
    box.remove();
  }
}

/** The elements no browser's own sheet gives an inset, a line, a ground or a shadow: `revert` is the initial value on them, as on a measure node. */
const BARE = new Set([
  "a",
  "article",
  "aside",
  "div",
  "footer",
  "header",
  "label",
  "li",
  "main",
  "nav",
  "section",
  "span",
]);
/** Those it gives some, by the tag alone, whatever they stand in: `revert` is the same on another of the tag. */
const BY_TAG = new Set([
  "blockquote",
  "figure",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "p",
  "pre",
]);
/** A value only the element itself can say: another element's, its own attributes', its place among its siblings', an anchor's. */
const OWN_ONLY =
  /\b(?:inherit|revert-layer|attr|anchor|anchor-size)\b|\bsibling-/u;
/** A length of the element's font, and one of its lines. */
const OF_FONT = /\d(?:em|ex|cap|ch|ic)\b/u;
const OF_LINE = /\dr?lh\b/u;
/** A size the browser writes shorter than it has it (`13.3333px`), which the box then has as written. */
const CUT_SHORT = /\.\d{3}/u;
/** A length of the box the element stands in, where a longhand's value is the used one. */
const OF_PLACE = /%|\bauto\b/u;
const USED = /^(?:padding|margin)-/u;
const REVERT = /\brevert\b/u;
/** What a line's width shows with: hidden, it computes to 0. */
const LINE_STYLES = [
  "border-top-style",
  "border-right-style",
  "border-bottom-style",
  "border-left-style",
  "outline-style",
] as const;

/** Whether a box says what a browser's own sheet gives `el` for `longhand`: any element has its ring while it is focused. */
const revertsAlike = (el: Element, longhand: string): boolean =>
  isA(el, "HTMLElement") &&
  (BARE.has(el.localName) || BY_TAG.has(el.localName)) &&
  !(longhand.startsWith("outline-") && el.matches(":focus-visible"));

/** Whether `one` computes on a box like its element ({@link boxLike}) as on the element. */
function isAlike(
  { beside, declaration, el, longhand }: Tried,
  outside: ShadowRoot
): boolean {
  const written = [declaration[1], ...(beside ?? []).map(([, value]) => value)];
  const values = [...written, ...customsIn(styleOf(el), written).values()];
  // One the browser refuses leaves the element's own standing; and Firefox writes a registered length as zoomed, to be zoomed again in the box.
  if (!CSS.supports(...declaration) || zoomOf(el, outside) !== 1) {
    return false;
  }
  const cut = CUT_SHORT.test(styleOf(el).fontSize);
  return values.every(
    (value) =>
      !(
        OWN_ONLY.test(value) ||
        // The box's container is the box, which none of its own lengths are of.
        OF_CONTAINER.test(value) ||
        OF_LINE.test(value) ||
        (cut && OF_FONT.test(value)) ||
        (USED.test(longhand) && OF_PLACE.test(value)) ||
        (REVERT.test(value) && !revertsAlike(el, longhand))
      )
  );
}

/**
 * What each try of one round on `el` (tune-inline.ts `roundsOf`) computes
 * for its longhand, as {@link computedTogether} says it, what it reads of
 * the element `handed` as it is at rest, with the element left as it
 * stands wherever a box like it says the same: an inset or a
 * line set on the element lays the page out again (22 ms in WebKit with
 * 400 rows more in the rail), and again once it is put back.
 */
export function computedApart(
  el: Element,
  outside: ShadowRoot,
  round: readonly Tried[],
  handed: ReadonlyMap<string, string>
): string[] {
  const alike = round.filter((one) => isAlike(one, outside));
  const said = new Map<Tried, string>();
  if (alike.length > 0) {
    const declared = alike.flatMap((one) => [
      one.declaration,
      ...(one.beside ?? []),
    ]);
    const box = boxLike(
      el,
      outside,
      declared.map(([, value]) => value),
      { handed, tag: BY_TAG.has(el.localName) ? el.localName : undefined }
    );
    const style = styleOf(el);
    if (style.display === "inline") {
      // WebKit rounds a block's margins to what it lays out, an inline's not.
      box.style.setProperty("display", "inline", "important");
    }
    for (const name of LINE_STYLES) {
      box.style.setProperty(name, style.getPropertyValue(name));
    }
    for (const [name, value] of declared) {
      box.style.setProperty(name, value, "important");
    }
    const computed = styleOf(box);
    for (const one of alike) {
      said.set(one, computed.getPropertyValue(one.longhand));
    }
    box.remove();
  }
  const rest = round.filter((one) => !said.has(one));
  const tried = rest.map((one) => ({
    ...one,
    beside: [...(one.beside ?? []), ...handed],
  }));
  for (const [at, value] of (tried.length > 0
    ? computedTogether(tried)
    : []
  ).entries()) {
    const one = rest[at];
    if (one) {
      said.set(one, value);
    }
  }
  return round.map((one) => said.get(one) ?? "");
}
